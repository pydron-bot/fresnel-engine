/**
 * The original's shared shader helpers (`render/shaderLib.ts` UB_COMMON) in TSL, for the island builders ported 1:1
 * from its `render/island/*` GLSL: the PCG lattice hash, the noise texture's value noise and fBm, the
 * anti-aliased band and line, the cloud shadows, the sun glint, plus the world uniforms those shaders read that the
 * engine's `worldLight` doesn't carry (sun direction, wetness, rain, snow cover). One set for every material, set
 * each frame by `setIslandEnv` (no compiles: uniforms).
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
// TSL's typings fight a shader this size (int/float/bool unions): checked by building it on both backends.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const {
  abs, cameraPosition, cos, dot, float, Fn, fract, If, ivec2, max, min, mix, normalize, pow, reflect, select, sin,
  smoothstep, step, texture, uint, uniform, uvec2, vec2, vec3,
} = TSL as any;
import { worldFbm, worldLight, worldNoise } from '../../../src/kits/urban/index';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type N = any;

/** The world uniforms the island shaders read beyond `worldLight` (`uSunDir`, `uWetness`, `uRain`, `uSnow`). */
export const islandEnv = {
  cloudShape: uniform(new THREE.Vector4(.54, 1.15, 1.35, .76)),
  cloudPlane: uniform(new THREE.Vector4(0, 0, 135, .015)),
  sunDir: uniform(new THREE.Vector3(0.45, 0.78, 0.42).normalize()),
  /** Toward what lights the ground: the sun, at night the moon. */
  lightDir: uniform(new THREE.Vector3(0.45, 0.78, 0.42).normalize()),
  wetness: uniform(0),
  rain: uniform(0),
  snow: uniform(0),
  /** Extra storm swash climb up the beach sand, m (keeps calm beaches unchanged at 0). */
  stormSurge: uniform(0),
  /** Patchy street drying toggle (0 = uniform wetness, 1 = tire tracks dry first, puddles last). */
  patchyDryOn: uniform(1),
  /** Job 360: hot-road mirage heat (0..1), opt-in toggle (?shimmer=1, default 0), and up to 2 mirrored cars ahead. */
  roadHeat: uniform(0),
  roadShimmerOn: uniform(0),
  miragePos: [uniform(new THREE.Vector4(0, 0, 1, 0)), uniform(new THREE.Vector4(0, 0, 1, 0))],
  mirageCol: [uniform(new THREE.Vector4(1, 0.25, 0.2, 0)), uniform(new THREE.Vector4(0.95, 0.9, 0.8, 0))],
};

/** A low sun's band along the horizon. */
export const LOW_SUN = [1, 0.42, 0.12] as const;

/**
 * Where the sea ends, for the sea (`islandGround.ts`): the sky's own colour at the horizon this frame, away from and
 * toward a low sun, as the ground has to draw it to come out the same (`sky.ts` sets it with the fog's range and
 * colour), so the two meet without a line. `reach` 0: no fog.
 */
export const seaHorizon = {
  away: uniform(new THREE.Color()),
  toward: uniform(new THREE.Color()),
  sun: uniform(new THREE.Vector2(0, 1)),
  /** Toward the sun, or the moon at night, where the sky draws it. */
  light: uniform(new THREE.Vector3(0, 1, 0)),
  land: uniform(new THREE.Color()),
  /** How much of a low sun's band (`LOW_SUN`) lies over what the land ends in, 0 … 1. */
  low: uniform(0),
  near: uniform(0),
  reach: uniform(0),
  /** How far the skyline over the water shows, 0 (mist) … 1. */
  clear: uniform(0),
};

/**
 * The bridge between two places is one road on both their maps, but its patches and stains are painted by where they
 * lie on each. Past the cut (`cut`: a point of the road, and the way out) they are looked up `shift` further on: the
 * ones under the car stay there when the road goes over to the other map (`travel/deck.ts`). None by default.
 */
export const bridgeDeck = {
  cut: uniform(new THREE.Vector4()),
  shift: uniform(new THREE.Vector2()),
};

/** Where on the map the bridge deck at `w` has its patches from. */
export const deckAt = (w: N): N => w.add(bridgeDeck.shift.mul(step(1e-3, dot(w.sub(bridgeDeck.cut.xy), bridgeDeck.cut.zw))));
/** A calm 1×1 wake (half float, as `WaterDisturbers`' field) until a map's disturbers are in. */
function calmWake(): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint16Array(4), 1, 1, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function calmFoam(): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array(2), 1, 1, THREE.RGFormat);
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * The bodies' wake on the island's sea and lakes (`WaterDisturbers`, Phase 6): its height field (r), the field's centre and span (m), one texel in uv, and whether anything moves in it. Set by
 * {@link useIslandWake} and each frame by the disturbers; the ground's water reads it (no compiles: uniforms).
 */
const CALM_WAKE = calmWake();
/** Two numbers a texel, as `FoamField` has: a stand-in of another kind makes a second shader of the same ground. */
const CALM_FOAM = calmFoam();

export const islandWake = {
  tex: texture(CALM_WAKE) as N,
  center: uniform(new THREE.Vector2()),
  span: uniform(48),
  texel: uniform(1),
  on: uniform(0),
  /** The foam bodies leave (`WaterWakes`: r how white, g the air under it), stored by world position. */
  foam: texture(CALM_FOAM) as N,
  foamCenter: uniform(new THREE.Vector2()),
  foamSpan: uniform(48),
  foamOn: uniform(0),
};

/** Point the water at a disturbers' field (`WaterDisturbers.texture`, its span in m and resolution). */
export function useIslandWake(tex: THREE.Texture, span: number, res: number): void {
  islandWake.tex.value = tex;
  islandWake.span.value = span;
  islandWake.texel.value = 1 / res;
}

/** Point the water at the foam of the bodies on it (`WaterWakes.field`). */
export function useIslandFoam(tex: THREE.Texture, span: number): void {
  islandWake.foam.value = tex;
  islandWake.foamSpan.value = span;
}

/** Release `tex` from the shared island wake slot if it is still bound, restoring the calm 1×1 wake. */
export function resetIslandWake(tex: THREE.Texture): void {
  if (islandWake.tex.value === tex) {
    islandWake.tex.value = CALM_WAKE;
    islandWake.on.value = 0;
  }
}

/** Release `tex` from the shared island foam slot if it is still bound, restoring the calm 1×1 foam field. */
export function resetIslandFoam(tex: THREE.Texture): void {
  if (islandWake.foam.value === tex) {
    islandWake.foam.value = CALM_FOAM;
    islandWake.foamOn.value = 0;
  }
}

/**
 * Each frame: the sun (toward it), rain 0..1, snow cover 0..1 and how wet the ground is (the weather cycle's
 * `wetness`: it lags the rain and dries slowly; `rain` when not given).
 */
export function setIslandEnv(sunDir: THREE.Vector3, rain: number, snow: number, wetness = rain, lightDir = sunDir): void {
  islandEnv.sunDir.value.copy(sunDir).normalize();
  islandEnv.lightDir.value.copy(lightDir).normalize();
  islandEnv.rain.value = rain;
  islandEnv.wetness.value = wetness;
  islandEnv.snow.value = snow;
}

/** An sRGB colour as linear (the original's `srgb(r, g, b)`: `pow(c, 2.2)`), folded at build. */
export const srgb = (r: number, g: number, b: number): N => vec3(r ** 2.2, g ** 2.2, b ** 2.2);

/**
 * How high in its picture a row of a sheet of names lies: a canvas with `rows` equal rows, the first at the top, `up`
 * from the row's foot (0) to its head (1). A canvas texture is turned over on its way to the GPU (`flipY`), on WebGL 2
 * and on WebGPU, so v runs up the canvas and the first row ends at 1. Without that a sheet reads upside down, and from
 * its last row.
 */
export const sheetV = (row: N, up: N, rows: N): N => row.add(1).sub(up).div(rows).oneMinus();

/** `ubHash`: a floored lattice point through one PCG round, 0..1. */
export const ubHash = Fn(([p]: [N]) => {
  const q = uvec2(ivec2(p).add(ivec2(1048576, 1048576))).toVar();
  const v = q.x.mul(uint(1597334677)).bitXor(q.y.mul(uint(3812015801)));
  const state = v.mul(uint(747796405)).add(uint(2891336453)).toVar();
  const word = state.shiftRight(state.shiftRight(uint(28)).add(uint(4))).bitXor(state).mul(uint(277803737)).toVar();
  return float(word.shiftRight(uint(22)).bitXor(word)).mul(1 / 4294967296);
}).setLayout({ name: 'islHash', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] });

/** `ubNoise`: smooth value noise, 0..1. */
export const ubNoise = (p: N): N => worldNoise(p);
/** `ubFbm`: three octaves. */
export const ubFbm = (p: N): N => worldFbm(p);

const ubBandFn = Fn(([x, a, b, w]: [N, N, N, N]) => {
  return smoothstep(a.sub(w), a.add(w), x).sub(smoothstep(b.sub(w), b.add(w), x));
}).setLayout({
  name: 'islBand',
  type: 'float',
  inputs: [
    { name: 'x', type: 'float' },
    { name: 'a', type: 'float' },
    { name: 'b', type: 'float' },
    { name: 'w', type: 'float' },
  ],
});

/** `ubBand`: 1 inside [a, b], anti-aliased over width w. */
export function ubBand(x: N, a: N, b: N, w: N): N {
  return ubBandFn(float(x), float(a), float(b), float(w));
}

const ubLineFn = Fn(([x, r, w]: [N, N, N]) => {
  return float(1).sub(smoothstep(r.sub(w), r.add(w), abs(x)));
}).setLayout({
  name: 'islLine',
  type: 'float',
  inputs: [
    { name: 'x', type: 'float' },
    { name: 'r', type: 'float' },
    { name: 'w', type: 'float' },
  ],
});

/** `ubLine`: 1 where |x| < r, anti-aliased. */
export function ubLine(x: N, r: N, w: N): N {
  return ubLineFn(float(x), float(r), float(w));
}

/**
 * What's flying over by day (`worldFx.ts` Flyovers, the original's `uFlyer`): x, z, heading (0 = +Z) and kind
 * (0 nothing, 1 plane, 2 blimp, 3 water-bomber).
 */
export const islandFlyer = uniform(new THREE.Vector4(0, 0, 0, 0));

/**
 * The flyer's shadow at xz, 0..1 (`ubCloudShade`'s flyer branch): a plane or water-bomber is a fuselage, swept wings
 * and a tail, and a plane trails a faint widening contrail shadow; a blimp is an ellipse with its gondola.
 */
// Inline, not a laid-out `Fn` (`setLayout`): as a laid-out function reading `islandFlyer`, the island shaders failed
// to compile on both backends (WGSL: "cannot index into expression of type 'mat4x4<f32>'").
function flyerShadow(xz: N): N {
  const f = islandFlyer;
  const d = xz.sub(f.xy);
  const sh = sin(f.z), ch = cos(f.z);
  const along = d.x.mul(sh).add(d.y.mul(ch));
  const across = d.x.mul(ch).sub(d.y.mul(sh));
  const ax = abs(across);
  const fuselage = float(1).sub(smoothstep(0.9, 1.4, ax)).mul(float(1).sub(smoothstep(11.0, 12.0, abs(along))));
  const wing = float(1).sub(smoothstep(12.5, 13.5, ax)).mul(float(1).sub(smoothstep(1.2, 1.8, abs(along.sub(1.0).add(ax.mul(0.22))))));
  const tail = float(1).sub(smoothstep(4.0, 4.6, ax)).mul(float(1).sub(smoothstep(0.6, 1.1, abs(along.add(10.0).sub(ax.mul(0.15))))));
  const trail = float(1).sub(smoothstep(float(0.4).sub(along.mul(0.012)), float(0.9).sub(along.mul(0.012)), ax))
    .mul(select(along.lessThanEqual(-12.0), float(1), float(0)))
    .mul(float(1).sub(smoothstep(40.0, 260.0, along.negate())))
    .mul(0.3)
    .mul(select(f.w.lessThanEqual(1.5), float(1), float(0)));
  const plane = max(max(fuselage, wing), max(tail, trail));
  const body = TSL.length(vec2(across.div(4.6), along.div(17.0)));
  const blimp = max(float(1).sub(smoothstep(0.92, 1.05, body)), float(1).sub(smoothstep(0.9, 1.2, ax)).mul(float(1).sub(smoothstep(2.5, 3.0, abs(along)))));
  const m = select(f.w.lessThan(1.5).or(f.w.greaterThan(2.5)), plane, blimp);
  return select(f.w.greaterThan(0.5), m, float(0));
}

// The dome and daytime shadows sample the same moving sheet in world metres.
export function cloudColumn(xz: N, direction: N): N {
  const plane = islandEnv.cloudPlane;
  const ray = direction.xz.div(max(0, direction.y).mul(0.93).add(0.07));
  return ubFbm(xz.add(ray.mul(plane.z)).add(plane.xy).mul(plane.w));
}

/** Optional additive WebGPU `high`/`ultra` hooks (remain `null` on `phone`/`low`/`medium`/WebGL 2 so those shaders never change). */
let cloudShadow3dHook: ((xz: N) => N) | null = null;
let puddleSkyHook: ((reflectDir: N) => N) | null = null;

export function setCloudShadow3dHook(fn: ((xz: N) => N) | null): void {
  cloudShadow3dHook = fn;
}

export function setPuddleSkyHook(fn: ((reflectDir: N) => N) | null): void {
  puddleSkyHook = fn;
}

export function getPuddleSkyHook(): ((reflectDir: N) => N) | null {
  return puddleSkyHook;
}

/** `ubCloudShade`: drifting cloud shadows by day, and a flyover's, a multiplier for a surface's base colour. */
export function ubCloudShade(xz: N): N {
  return Fn(() => {
    const out = float(1).toVar();
    const day = float(1).sub(worldLight.night).toVar();
    If(day.greaterThanEqual(0.02), () => {
      const cover = islandEnv.cloudShape.x;
      const c = smoothstep(cover, cover.add(0.135), cloudColumn(xz, islandEnv.sunDir));
      const dry = day.mul(float(1).sub(islandEnv.wetness.mul(0.8))).toVar();
      out.assign(float(1).sub(float(0.30).mul(c).mul(dry)));
      if (cloudShadow3dHook) {
        const s = cloudShadow3dHook(xz).toVar(); // (transmittance, insideWeight)
        out.assign(mix(out, mix(float(1), s.x, dry), s.y));
      }
      If(islandFlyer.w.greaterThan(0.5), () => {
        out.mulAssign(float(1).sub(float(0.46).mul(flyerShadow(xz)).mul(day)));
      });
    });
    return out;
  })();
}

/** `ubGlint`: a tight sun highlight where the reflection points at the eye, by day only. */
export function ubGlint(wp: N, n: N, sharp: number): N {
  const v = normalize(cameraPosition.sub(wp));
  const s = max(dot(reflect(islandEnv.sunDir.negate(), n), v), 0);
  return pow(s, sharp).mul(float(1).sub(worldLight.night));
}

/** `ubMist` and its colour, with the valley's weight. */
export function ubMist(xz: N, y: N, dw: number): N {
  const q = xz.mul(0.03).add(worldLight.time.mul(vec2(0.021, 0.008)));
  const n = smoothstep(0.35, 0.7, ubFbm(q));
  return min(worldLight.mist.mul(dw).mul(n.mul(0.85).add(0.15)), 1).mul(float(1).sub(smoothstep(0, 5, y)));
}
export const ubMistColour = (): N => mix(vec3(0.6, 0.62, 0.66), worldLight.skyTint, 0.22);

/** A 2×2 rotation of p by the rows (a, b; c, d) as GLSL's `mat2(a, b, c, d) * p` (column-major). */
export const mat2mul = (a: number, b: number, c: number, d: number, p: N): N => vec2(p.x.mul(a).add(p.y.mul(c)), p.x.mul(b).add(p.y.mul(d)));

export { abs, cos, fract, sin };
