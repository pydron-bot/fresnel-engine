/**
 * The world's analytic night lighting on TSL — 1:1 port of Original Curbside's shared world shading
 * (`render/shaderLib.ts`: `worldUniforms`, `ubStreetLight` / `ubLampTerm`, `ubSirenWash`, `ubBlastFlash`, `ubNoise` /
 * `ubFbm` / `ubMist` / `ubMistColour`; `world/cityMesh.ts`' living windows).
 *
 * - `worldLight`: one set of uniforms shared by reference across every material (`night`, `late`, `mist`, `time`,
 *   lamp colour, sky tint, the light bars and blasts near the view, the lamp table), so the time of day updates them
 *   once per frame with no recompiles. Nothing here swaps a material or a texture mid-game.
 * - `addWorldLight(material)`: a `shaderfx` feature adding the street lamps' light (the map's `LampField` read from
 *   the `uLampGrid` float texture, 8 heads per 12 m cell), and optionally the police light bars' red / blue wash
 *   (`sirens`, 4 slots, ~20 m) and explosions' orange flash (`blasts`, 2 slots, ~30 m) to the material's emission:
 *   `emissive += albedo × (lamps + sirens + blasts)`. No lights, no draws.
 * - `addLivingWindows(material)`: per-window staggered night lights (each lit window has its own bedtime, `late`
 *   puts them out 20:00–04:00, some flicker like a TV).
 * - `addMorningMist(material, weight)`: the dawn mist (05:00–08:15) lying low in the streets.
 * - CPU side: `useLampField` (the table's texture), `setLampsOut` (knocked-down lamps, `uOutLamps`), `SirenSlots`
 *   (the nearest light bars), `BlastFlashes` (the flashes' slots and fade), `setPowerCut` (a district going dark block
 *   by block: lamps, windows, neon and traffic lights).
 */
import * as THREE from 'three/webgpu';
import {
  dot, float, floor, Fn, fract, If, inverseSqrt, ivec2, Loop, Break, max, min, mix, normalWorld, normalWorldGeometry, positionWorld,
  select, smoothstep, sqrt, step, texture, uniform, uniformArray, uv, vec2, vec3, vec4, diffuseColor, sin,
} from 'three/tsl';
import { fx, fxHash } from '../webgpu/core/shaderfx';
import { standingPosition } from './worldLift';
import { LAMP_FAR, LAMP_FIELD_CELL, LAMP_FIELD_SLOTS, LAMP_HEIGHT, LAMP_REACH2, type LampField } from './lampField';

/** TSL node graphs mix many node types; typed loosely, checked by building them on both backends. */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Light bars that wash the walls at once (original `vehicleBatch.ts` SIREN_SLOTS). */
export const SIREN_SLOTS = 4;
/** Blasts whose flash lights the walls at once (original `effects.ts` BLAST_SLOTS). */
export const BLAST_SLOTS = 2;
/** Lamp heads whose posts a car knocked down that the shaders put out at once (original `shaderLib.ts` OUT_LAMP_SLOTS). */
export const OUT_LAMP_SLOTS = 8;
/** The shared value-noise texture's side (original `shaderLib.ts` NOISE_SIZE). */
export const NOISE_SIZE = 256;

/** 256×256 tileable noise texture (one bilinear fetch replaces 4 PCG hashes): the original's bytes exactly. */
export function makeWorldNoiseTexture(): THREE.DataTexture {
  const data = new Uint8Array(NOISE_SIZE * NOISE_SIZE);
  for (let y = 0; y < NOISE_SIZE; y++) {
    for (let x = 0; x < NOISE_SIZE; x++) {
      let state = (Math.imul(x + 1048576, 1597334677) ^ Math.imul(y + 1048576, 3812015801)) >>> 0;
      state = (Math.imul(state, 747796405) + 2891336453) >>> 0;
      const word = Math.imul((state >>> ((state >>> 28) + 4)) ^ state, 277803737) >>> 0;
      data[y * NOISE_SIZE + x] = (((word >>> 22) ^ word) >>> 24) & 255;
    }
  }
  const tex = new THREE.DataTexture(data, NOISE_SIZE, NOISE_SIZE, THREE.RedFormat, THREE.UnsignedByteType);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/** An empty 1×1 lamp table (every slot far away) until a map's field is in. */
function emptyLampGrid(): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Float32Array(4).fill(LAMP_FAR), 1, 1, THREE.RGBAFormat, THREE.FloatType);
  tex.minFilter = tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

const sirenValues = Array.from({ length: SIREN_SLOTS }, () => new THREE.Vector4());
const blastValues = Array.from({ length: BLAST_SLOTS }, () => new THREE.Vector4());
const outLampValues = Array.from({ length: OUT_LAMP_SLOTS / 2 }, () => new THREE.Vector4(LAMP_FAR, LAMP_FAR, LAMP_FAR, LAMP_FAR));

/**
 * The shared world uniforms (original `worldUniforms`). Set `.value`; `sirens` / `blasts` through `SirenSlots` /
 * `BlastFlashes` (or `sirenValues` / `blastValues`), the lamp table through `useLampField`.
 */
export const worldLight = {
  /** Seconds since start (the light bars' strobe, the mist's drift, TV flicker). */
  time: uniform(0),
  /** 0 by day, 1 at night. */
  night: uniform(0),
  /** How far into the night it is: 0 until 20:00, rising to 1 by 04:00, back to 0 at dawn (windows go out). */
  late: uniform(0),
  /** Morning mist, 0..1 (`morningMist`). */
  mist: uniform(0),
  /** Street lamp colour (linear). */
  lampColor: uniform(new THREE.Color('#ffb866')),
  /** Sky colour (linear), for the mist's tint. */
  skyTint: uniform(new THREE.Color('#bcd2ff')),
  /** Up to four police light bars near the view (x, z, strength 0..1, unused), washing walls and road. */
  sirens: uniformArray(sirenValues, 'vec4'),
  sirenValues,
  /** The last two explosions' flashes (x, z, strength fading from 1, unused), lighting walls and road. */
  blasts: uniformArray(blastValues, 'vec4'),
  blastValues,
  /** Lamp heads whose posts a car knocked down (x, z, x, z; `setLampsOut`): their light is out (`uOutLamps`). */
  outLamps: uniformArray(outLampValues, 'vec4'),
  outLampValues,
  /** How many of `outLamps`' heads are in use (0: every lamp lit, and the check is skipped): `uOutCount`. */
  outCount: uniform(0, 'int'),
  /** A power cut (`setPowerCut`): its middle (x, z) and how far it has spread, m; 0, and the lights are on. */
  powerCut: uniform(new THREE.Vector4(0, 0, 0, 0)),
  /** The map's lamp table (`LampField`): per cell, LAMP_FIELD_SLOTS heads as RGBA (x, z, x, z) texels. */
  lampGrid: texture(emptyLampGrid()) as N,
  /** The table's origin (x, z) and size in cells (cols, rows). */
  lampGridInfo: uniform(new THREE.Vector4(0, 0, 1, 1)),
  /** Shared tileable value-noise texture read by `worldNoise`. */
  noise: texture(makeWorldNoiseTexture()) as N,
};

/** Light the world from the map's lamp table (the shaders' texture). Call before the first frame. */
export function useLampField(field: LampField): THREE.DataTexture {
  const tex = new THREE.DataTexture(field.slots, field.cols * (LAMP_FIELD_SLOTS / 2), field.rows, THREE.RGBAFormat, THREE.FloatType);
  tex.minFilter = tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  const old = worldLight.lampGrid.value as THREE.DataTexture;
  worldLight.lampGrid.value = tex;
  worldLight.lampGridInfo.value.set(field.minX, field.minZ, field.cols, field.rows);
  if (old !== tex) old.dispose();
  return tex;
}

/**
 * Put out the lamps with these heads (x, z pairs, the first `n` of them, at most OUT_LAMP_SLOTS): their posts were
 * knocked down (original `setLampsOut`). A uniform, so nothing compiles.
 */
export function setLampsOut(heads: ArrayLike<number>, n: number): void {
  const count = Math.min(n, OUT_LAMP_SLOTS);
  for (let i = 0; i < OUT_LAMP_SLOTS; i++) {
    const v = outLampValues[i >> 1];
    const x = i < count ? heads[i * 2] : LAMP_FAR;
    const z = i < count ? heads[i * 2 + 1] : LAMP_FAR;
    if (i & 1) {
      v.z = x;
      v.w = z;
    } else {
      v.x = x;
      v.y = z;
    }
  }
  worldLight.outCount.value = count;
}

/** A power cut puts out squares of the town this wide, one after another, m. */
export const POWER_CELL = 46;
/** The last of the way to a square, m, over which its lights stutter. */
const POWER_FLICKER = 9;

/** The power is out as far as `radius` m round (x, z): grow it and the town goes dark block by block. 0: all lit. */
export function setPowerCut(x: number, z: number, radius: number): void {
  (worldLight.powerCut.value as THREE.Vector4).set(x, z, Math.max(0, radius), 0);
}

/** Is there power at (x, z)? What the shaders ask, for traffic signals and shop fronts. */
export function hasPower(x: number, z: number): boolean {
  const c = worldLight.powerCut.value as THREE.Vector4;
  if (c.z <= 0) return true;
  const i = Math.floor(x / POWER_CELL), k = Math.floor(z / POWER_CELL);
  const h = i * 0.754877 + k * 0.56984;
  return Math.hypot((i + 0.5) * POWER_CELL - c.x, (k + 0.5) * POWER_CELL - c.y) + (h - Math.floor(h)) * 30 > c.z;
}

// ---- Shared TSL (original UB_COMMON / UB_STREET_LIGHT) ----

/** 1 where there is power, 0 in a power cut, stuttering as it reaches a square (`hasPower`). Inline: it reads uniforms. */
export function powerAt(xz: N): N {
  return Fn(() => {
    const on = float(1).toVar();
    const c = worldLight.powerCut as N;
    If(c.z.greaterThan(0), () => {
      const cell = floor(vec2(xz).mul(1 / POWER_CELL)).toVar();
      const h = fract(cell.x.mul(0.754877).add(cell.y.mul(0.56984))).toVar();
      const to = cell.add(0.5).mul(POWER_CELL).sub(c.xy).toVar();
      const left = sqrt(dot(to, to)).add(h.mul(30)).sub(c.z).toVar();
      const stutter = step(0.45, fract(sin(floor(worldLight.time.mul(11)).add(h.mul(50))).mul(43.7)));
      on.assign(select(left.lessThanEqual(0), float(0), select(left.lessThan(POWER_FLICKER), stutter, float(1))));
    });
    return on;
  })();
}

/** A material's own glow goes out with the power where it stands (lamp bulbs, neon). */
export function addPowerCut(material: THREE.NodeMaterial): void {
  fx(material).add({ id: 'power-cut', slots: { emissive: (prev) => (prev as N).mul(powerAt(positionWorld.xz)) } });
}

/** Smoothstepped tileable UV for `worldNoise` (laid-out function so every `ubNoise` call adds 3 nodes instead of 16). */
const worldNoiseUvFn = Fn(([p]: [N]) => {
  const i = floor(p);
  const f = fract(p).toVar();
  const u = f.mul(f).mul(float(3).sub(f.mul(2)));
  return i.add(u).add(0.5).mul(1 / NOISE_SIZE);
}).setLayout({ name: 'feWorldNoiseUv', type: 'vec2', inputs: [{ name: 'p', type: 'vec2' }] });

/** Smooth value noise, 0..1 (tileable 256×256 bilinear fetch with cubic smoothstep): `ubNoise`. */
export function worldNoise(p: N): N {
  return worldLight.noise.sample(worldNoiseUvFn(vec2(p))).level(0).r;
}

const worldFbmFn = Fn(([p]: [N]) => {
  const q = p.toVar();
  return worldNoise(q).mul(0.6).add(worldNoise(q.mul(2.13).add(17)).mul(0.28)).add(worldNoise(q.mul(4.37).add(41)).mul(0.12));
});

/** `ubFbm`: three octaves of `worldNoise`. */
export function worldFbm(p: N): N {
  return worldFbmFn(p);
}

/**
 * Morning mist at a point y m up, where the district weight is `dw` (1 in the old town and the residential streets):
 * drifting patches of low haze, thickest on the ground and gone by 5 m. 0 outside the dawn hours (`ubMist`).
 */
export function worldMist(xz: N, y: N, dw: N): N {
  const q = xz.mul(0.03).add(worldLight.time.mul(vec2(0.021, 0.008)));
  const n = smoothstep(0.35, 0.7, worldFbm(q));
  const m = min(worldLight.mist.mul(dw).mul(n.mul(0.85).add(0.15)), 1).mul(float(1).sub(smoothstep(0, 5, y)));
  return select(worldLight.mist.lessThan(0.01), float(0), m);
}

/** The mist's colour: pale, warmed by the dawn sky (`ubMistColour`). */
export function worldMistColour(): N {
  return mix(vec3(0.6, 0.62, 0.66), worldLight.skyTint, 0.22);
}

const UB_LAMP_H = LAMP_HEIGHT - 0.25;

/**
 * Is the lamp with head position `lamp` one whose post a car knocked down (`ubLampOut`)? 1 if so, else 0. Inline
 * (no `setLayout`): it reads uniforms, and a layout function's code is cached across materials, whose uniforms are
 * named differently.
 */
const lampOut = Fn(([lamp]: [N]) => {
  const out = float(0).toVar();
  Loop(OUT_LAMP_SLOTS / 2, ({ i }: { i: N }) => {
    If(i.mul(2).greaterThanEqual(worldLight.outCount), () => {
      Break();
    });
    const o = (worldLight.outLamps.element(i) as N).toVar();
    const a = lamp.sub(o.xy);
    const b = lamp.sub(o.zw);
    If(dot(a, a).lessThan(0.25).or(dot(b, b).lessThan(0.25)), () => {
      out.assign(1);
      Break();
    });
  });
  return out;
});

/** One lamp's light at wp with normal n (`ubLampTerm`; a knocked-down lamp's is zeroed by the caller). */
const lampTerm = Fn(([wp, n, lamp]: [N, N, N]) => {
  const L = vec3(lamp.x, UB_LAMP_H, lamp.y).sub(wp).toVar();
  const d2 = dot(L, L).toVar();
  const reach = max(float(1).sub(d2.div(LAMP_REACH2)), 0);
  const ndl = max(dot(n, L).mul(inverseSqrt(d2)), 0);
  return ndl.mul(reach).mul(reach).mul(float(34).div(d2.add(7)));
}).setLayout({ name: 'feLampTerm', type: 'float', inputs: [{ name: 'wp', type: 'vec3' }, { name: 'n', type: 'vec3' }, { name: 'lamp', type: 'vec2' }] });

/** Irradiance from nearby street lamps at world position wp with unit normal n (0 by day): `ubStreetLight`. */
export function streetLight(wpIn: N, nIn: N): N {
  return Fn(() => {
    // Built here, outside the branches: a normal first built inside an `If` would leave the material's shared
    // `normalView` / `normalWorld` unset on the paths that skip it (the sun would light nothing by day).
    const wp = vec3(wpIn).toVar();
    const n = vec3(nIn).toVar();
    const info = worldLight.lampGridInfo;
    const sum = float(0).toVar();
    If(worldLight.night.greaterThanEqual(0.01), () => {
      const c = (floor(wp.xz.sub(info.xy).mul(1 / LAMP_FIELD_CELL)) as N).toVar();
      If(c.x.greaterThanEqual(0).and(c.y.greaterThanEqual(0)).and(c.x.lessThan(info.z)).and(c.y.lessThan(info.w)), () => {
        const ci = (ivec2(c) as N).toVar();
        Loop(LAMP_FIELD_SLOTS / 2, ({ i }: { i: N }) => {
          const h = worldLight.lampGrid.load(ivec2(ci.x.mul(LAMP_FIELD_SLOTS / 2).add(i), ci.y)).toVar();
          If(h.x.greaterThan(9.0e4), () => {
            Break();
          });
          // Knocked-down lamps (`uOutLamps`) give none; looked up in a single loop while any is out.
          const out0 = float(0).toVar();
          const out1 = float(0).toVar();
          If(worldLight.outCount.greaterThan(0), () => {
            Loop(OUT_LAMP_SLOTS / 2, ({ i: oi }: { i: N }) => {
              If(oi.mul(2).greaterThanEqual(worldLight.outCount), () => {
                Break();
              });
              const o = (worldLight.outLamps.element(oi) as N).toVar();
              const a0 = h.xy.sub(o.xy);
              const b0 = h.xy.sub(o.zw);
              If(dot(a0, a0).lessThan(0.25).or(dot(b0, b0).lessThan(0.25)), () => {
                out0.assign(1);
              });
              const a1 = h.zw.sub(o.xy);
              const b1 = h.zw.sub(o.zw);
              If(dot(a1, a1).lessThan(0.25).or(dot(b1, b1).lessThan(0.25)), () => {
                out1.assign(1);
              });
            });
          });
          sum.addAssign(lampTerm(wp, n, h.xy).mul(float(1).sub(out0)).mul(powerAt(h.xy)));
          If(h.z.lessThan(9.0e4), () => {
            sum.addAssign(lampTerm(wp, n, h.zw).mul(float(1).sub(out1)).mul(powerAt(h.zw)));
          });
        });
      });
    });
    return worldLight.lampColor.mul(sum.mul(worldLight.night));
  })();
}

/** One siren light bar's contribution at wp with normal n (`ubSirenWash` inner term). */
const sirenTermFn = Fn(([wp, n, s]: [N, N, N]) => {
  const L = vec3(s.x, 1.8, s.y).sub(wp).toVar();
  const d2 = dot(L, L).toVar();
  const ndl = max(dot(n, L).mul(inverseSqrt(d2.add(1e-4))), 0);
  const reach = max(float(1).sub(d2.div(420)), 0);
  return ndl.mul(reach).mul(reach).mul(s.z).mul(float(14).div(d2.add(10)));
}).setLayout({
  name: 'feSirenTerm',
  type: 'float',
  inputs: [
    { name: 'wp', type: 'vec3' },
    { name: 'n', type: 'vec3' },
    { name: 's', type: 'vec4' },
  ],
});

/** Strobe colour and intensity for `sirenWash`. */
const sirenShadeFn = Fn(([sum, time, night]: [N, N, N]) => {
  const phase = fract(time.mul(2.5)).toVar();
  const half = fract(phase.mul(2)).toVar();
  const strobe = smoothstep(0, 0.06, half).mul(float(1).sub(smoothstep(0.55, 0.85, half)));
  const col = select(phase.lessThan(0.5), vec3(0.12, 0.28, 1.0), vec3(1.0, 0.07, 0.05));
  return col.mul(sum).mul(strobe).mul(night.mul(0.7).add(0.3));
}).setLayout({
  name: 'feSirenShade',
  type: 'vec3',
  inputs: [
    { name: 'sum', type: 'float' },
    { name: 'time', type: 'float' },
    { name: 'night', type: 'float' },
  ],
});

/**
 * Police light bars washing what's round them red and blue (`ubSirenWash`), on the cars' own strobe (blue the first
 * half of each 0.4 s, red the second), fading out over about 20 m; brighter at night.
 */
export function sirenWash(wpIn: N, nIn: N): N {
  return Fn(() => {
    // Built here, outside the branches: a normal first built inside an `If` would leave the material's shared
    // `normalView` / `normalWorld` unset on the paths that skip it (the sun would light nothing by day).
    const wp = vec3(wpIn).toVar();
    const n = vec3(nIn).toVar();
    const sum = float(0).toVar();
    // The slots fill from 0: skip the loop when none is active.
    If((worldLight.sirens.element(0) as N).z.greaterThan(0), () => {
      Loop(SIREN_SLOTS, ({ i }: { i: N }) => {
        const s = (worldLight.sirens.element(i) as N).toVar();
        If(s.z.greaterThan(0), () => {
          sum.addAssign(sirenTermFn(wp, n, s));
        });
      });
    });
    return sirenShadeFn(sum, worldLight.time, worldLight.night);
  })();
}

/** One explosion flash's contribution at wp with normal n (`ubBlastFlash` inner term). */
const blastTermFn = Fn(([wp, n, b]: [N, N, N]) => {
  const L = vec3(b.x, 2.2, b.y).sub(wp).toVar();
  const d2 = dot(L, L).toVar();
  const ndl = max(dot(n, L).mul(inverseSqrt(d2.add(1e-4))), 0);
  const reach = max(float(1).sub(d2.div(900)), 0);
  return ndl.mul(reach).mul(b.z).mul(float(40).div(d2.add(12)));
}).setLayout({
  name: 'feBlastTerm',
  type: 'float',
  inputs: [
    { name: 'wp', type: 'vec3' },
    { name: 'n', type: 'vec3' },
    { name: 'b', type: 'vec4' },
  ],
});

/** An explosion's flash on what's round it (`ubBlastFlash`): hot orange-white, out to about 30 m. */
export function blastFlash(wpIn: N, nIn: N): N {
  return Fn(() => {
    // Built here, outside the branches: a normal first built inside an `If` would leave the material's shared
    // `normalView` / `normalWorld` unset on the paths that skip it (the sun would light nothing by day).
    const wp = vec3(wpIn).toVar();
    const n = vec3(nIn).toVar();
    const sum = float(0).toVar();
    If((worldLight.blasts.element(0) as N).z.greaterThan(0).or((worldLight.blasts.element(1) as N).z.greaterThan(0)), () => {
      Loop(BLAST_SLOTS, ({ i }: { i: N }) => {
        const b = (worldLight.blasts.element(i) as N).toVar();
        If(b.z.greaterThan(0), () => {
          sum.addAssign(blastTermFn(wp, n, b));
        });
      });
    });
    return vec3(1.0, 0.62, 0.3).mul(sum);
  })();
}

export interface WorldLightOptions {
  /** The police light bars' wash (walls and road only in the original: default false). */
  sirens?: boolean;
  /** Explosions' flashes (walls and road only in the original: default false). */
  blasts?: boolean;
}

/** The feature id `addWorldLight` adds (once per material). */
export const WORLD_LIGHT_FEATURE = 'world-light';

/**
 * Light `material` by the street lamps (and optionally the light bars and blasts) at night:
 * `emissive += albedo × light`, as the original's `totalEmissiveRadiance += diffuseColor.rgb * ubStreetLight(...)`.
 * Add before the material first compiles. Idempotent.
 */
export function addWorldLight(material: THREE.NodeMaterial, opts: WorldLightOptions = {}): void {
  const set = fx(material);
  if (set.has(WORLD_LIGHT_FEATURE)) return;
  // Marked so a `material.clone()` (which keeps the composed nodes, and copies `userData`) isn't lit twice.
  material.userData.worldLight = true;
  set.add({
    id: WORLD_LIGHT_FEATURE,
    slots: {
      emissive: (prev) => {
        const wp = standingPosition;
        const n = normalWorld;
        let light: N = streetLight(wp, n);
        if (opts.sirens) light = light.add(sirenWash(wp, n));
        if (opts.blasts) light = light.add(blastFlash(wp, n));
        return (prev as N).add((diffuseColor as N).rgb.mul(light));
      },
    },
  });
}

/**
 * Living windows on a facade material whose `emissiveMap` holds a window per `cellsPerTile`² cell of its UV tile:
 * each window is lit by `night` on its own threshold and goes out on its own bedtime as `late` grows (original
 * `cityMesh.ts`: `lit = step(h, 0.1 + 0.32·uNight) · step(uLate·0.85, fract(h·57))`); 13 % are someone watching TV
 * (a cold flicker). The glow follows `night` (none by day). The per-window hash takes the face's plane and normal so
 * neighbouring buildings differ.
 */
export function addLivingWindows(material: THREE.NodeMaterial, cellsPerTile = 16): void {
  fx(material).add({
    id: 'living-windows',
    slots: {
      emissive: (prev) => {
        const cell = floor(uv().mul(cellsPerTile));
        const ng = normalWorldGeometry;
        // Quantize wall plane with a wide 4 m bucket + offset away from integer/half-integer lot coordinates
        // so interpolated `positionWorld` never chatters across a `floor()` boundary and stipples windows at night!
        const plane = floor(dot(positionWorld.xz, ng.xz).mul(0.25).add(0.37));
        const face = plane.mul(0.618).add(floor(ng.x.add(0.5)).mul(3.1)).add(floor(ng.z.add(0.5)).mul(7.7));
        const h = fxHash(vec2(cell.x.add(face.mul(17.0)), cell.y.add(face.mul(5.3)))).toVar();
        const lit = step(h, worldLight.night.mul(0.32).add(0.1)).mul(step(worldLight.late.mul(0.85), fract(h.mul(57))));
        const kind = fract(h.mul(91));
        const t = worldLight.time;
        const tv = sin(t.mul(9).add(h.mul(40))).mul(sin(t.mul(3.7).add(h.mul(11)))).mul(0.35).add(0.45)
          .add(step(0.92, fract(t.mul(0.7).add(h.mul(5)))).mul(0.2));
        const p = prev as N;
        const lum = dot(p, vec3(0.2126, 0.7152, 0.0722));
        const glow = select(kind.lessThan(0.13), vec3(0.45, 0.62, 1.0).mul(lum).mul(tv).mul(1.6), p);
        return glow.mul(lit).mul(worldLight.night).mul(powerAt(positionWorld.xz));
      },
    },
  });
}

/**
 * The dawn mist on a material (original `cityMesh.ts` buildings: albedo toward the mist colour by 0.42 × mist, plus
 * a faint glow), `weight` the district weight (1 in the old town and the residential streets, 0.2 elsewhere).
 */
export function addMorningMist(material: THREE.NodeMaterial, weight: number): void {
  const m = (): N => worldMist(positionWorld.xz, standingPosition.y, float(weight));
  fx(material).add({
    id: 'morning-mist',
    slots: {
      color: (prev) => vec4(mix((prev as N).rgb, worldMistColour(), m().mul(0.42)), (prev as N).a),
      emissive: (prev) => (prev as N).add(worldMistColour().mul(m()).mul(0.06)),
    },
  });
}

// ---- CPU side ----

/**
 * The light bars nearest the view's middle, for the wash on walls and road (original `CarBatch.flush`): `begin`
 * with the view, `offer` every car with its light bar going, `end` to clear the slots left empty.
 */
export class SirenSlots {
  private readonly d2 = new Float64Array(SIREN_SLOTS);
  private vx = 0;
  private vz = 0;
  private reach2 = 0;

  begin(view: { minX: number; minZ: number; maxX: number; maxZ: number }): void {
    this.vx = (view.minX + view.maxX) / 2;
    this.vz = (view.minZ + view.maxZ) / 2;
    this.reach2 = ((view.maxX - view.minX) / 2 + 20) ** 2 + ((view.maxZ - view.minZ) / 2 + 20) ** 2;
    this.d2.fill(Infinity);
  }

  /** A car at (x, z) with its light bar going, washing at `strength` (the LOOK panel's `sirenWash`, 1). */
  offer(x: number, z: number, strength = 1): void {
    const d2 = (x - this.vx) ** 2 + (z - this.vz) ** 2;
    if (d2 >= this.reach2) return;
    // Keep the nearest SIREN_SLOTS: replace the farthest held.
    let worst = 0;
    for (let k = 1; k < SIREN_SLOTS; k++) if (this.d2[k] > this.d2[worst]) worst = k;
    if (d2 < this.d2[worst]) {
      this.d2[worst] = d2;
      sirenValues[worst].set(x, z, strength, 0);
    }
  }

  end(): void {
    for (let k = 0; k < SIREN_SLOTS; k++) if (this.d2[k] === Infinity) sirenValues[k].z = 0;
  }
}

/**
 * The explosions' flashes on the walls and road (original `Effects.explode` / `update`): a blast takes the dimmest
 * slot at `1 / max(1, recent booms)` (a chain settles on deep orange instead of summing to white); they fade in a
 * fifth of a second.
 */
export class BlastFlashes {
  private readonly x = new Float64Array(BLAST_SLOTS);
  private readonly z = new Float64Array(BLAST_SLOTS);
  private readonly k = new Float64Array(BLAST_SLOTS);
  /** Blasts in the last moments (decays 4 / s). */
  recentBooms = 0;

  flash(x: number, z: number): void {
    this.recentBooms += 1;
    const glow = 1 / Math.max(1, this.recentBooms);
    let slot = 0;
    for (let s = 1; s < BLAST_SLOTS; s++) if (this.k[s] < this.k[slot]) slot = s;
    this.x[slot] = x;
    this.z[slot] = z;
    this.k[slot] = Math.max(this.k[slot], glow);
  }

  step(dt: number): void {
    this.recentBooms = Math.max(0, this.recentBooms - dt * 4);
    for (let s = 0; s < BLAST_SLOTS; s++) {
      this.k[s] *= Math.exp(-dt / 0.2);
      if (this.k[s] < 0.01) this.k[s] = 0;
      blastValues[s].set(this.x[s], this.z[s], this.k[s], 0);
    }
  }

  strength(slot: number): number {
    return this.k[slot];
  }
}

/** Lit surface materials (`addWorldLightTo` takes these; unlit, sprite and point materials are left alone). */
function isLitNodeMaterial(m: THREE.Material): m is THREE.NodeMaterial {
  const t = m as THREE.Material & Record<string, boolean | undefined>;
  return !!t.isNodeMaterial && !!(t.isMeshStandardNodeMaterial || t.isMeshPhysicalNodeMaterial || t.isMeshLambertNodeMaterial || t.isMeshPhongNodeMaterial);
}

/**
 * `addWorldLight` on every lit node material under `root` that hasn't got it (a material's `userData.noWorldLight`
 * opts it out). Run before the materials first compile (or behind a loading screen): adding a feature rebuilds a
 * material's shader. Returns how many materials it added the light to.
 */
export function addWorldLightTo(root: THREE.Object3D, opts: WorldLightOptions = {}): number {
  let n = 0;
  root.traverse((o) => {
    const mat = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    if (!mat || !(o as THREE.Mesh).isMesh) return;
    for (const m of Array.isArray(mat) ? mat : [mat]) {
      if (!isLitNodeMaterial(m) || m.userData.noWorldLight || m.userData.worldLight || fx(m).has(WORLD_LIGHT_FEATURE)) continue;
      addWorldLight(m, opts);
      n++;
    }
  });
  return n;
}
