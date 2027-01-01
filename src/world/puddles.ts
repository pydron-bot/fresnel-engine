/**
 * `src/world/puddles.ts` — Standalone 1:1 port of Curbside's gutter puddle mask, Lagarde rain
 * ripple rings, Fresnel sky/lamp/sun specular, and tyre spray rate (`islandPaving.ts` & `fxDriving.ts`).
 *
 * Includes both pure CPU evaluators (for 1:1 unit tests and gameplay wet-traction queries) and a
 * reusable WebGPU/TSL surface helper (`createPuddleUniforms`, `puddleOverlayNode`).
 */
import * as THREE from 'three/webgpu';
import { clamp, dot, float, floor, Fn, fract, If, length, max, mix, normalize, pow, reflect, sin, smoothstep, step, uniform, vec2, vec3 } from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

// ---------------------------------------------------------------------------
// Patchy road drying (single shared local wetness per place)
// ---------------------------------------------------------------------------

/**
 * Drying thresholds for global wetness (0 dry .. 1 soaked):
 *  - High threshold (`tire`: 0.82) dries **first** as global wetness falls and wets **last** as rain begins.
 *  - Low threshold (`puddle`: 0.16) dries **last** and wets **first**.
 * With half-width 0.14, every threshold sits inside `[0.14, 0.86]`, so `wet = 0` is strictly 0 and `wet = 1` is strictly 1.
 */
export const PATCHY_DRY_THRESHOLD = {
  tire: 0.82,
  openRoad: 0.62,
  shade: 0.48,
  gutter: 0.32,
  puddle: 0.16,
} as const;

export const PATCHY_DRY_HALF_WIDTH = 0.14;

export interface PatchyPlaceInput {
  /** 0..1 wheel-track mask (1 in tire lines: dries first, wets last). */
  tire?: number;
  /** 0..1 shade mask (e.g. cloud / building / canopy shade: dries after open road). */
  shade?: number;
  /** 0..1 gutter mask (1 near kerb: dries after shade). */
  gutter?: number;
  /** 0..1 standing puddle mask (1 in pooled depression: dries last, wets first). */
  puddle?: number;
  /** 0..1 low-frequency patch noise (reuses caller's existing noise; zero extra fetches). */
  noise?: number;
}

/** Pure CPU drying threshold for a point on a street (0.14..0.86). */
export function evalDryingThresholdCpu(place: PatchyPlaceInput): number {
  const { tire = 0, shade = 0, gutter = 0, puddle = 0, noise = 0.5 } = place;
  const c01 = (v: number) => Math.min(1, Math.max(0, v));
  let t: number = PATCHY_DRY_THRESHOLD.openRoad;
  // Blend outward in drying priority order: open road -> tire (first), shade -> gutter -> puddle (last).
  t = t + (PATCHY_DRY_THRESHOLD.tire - t) * c01(tire);
  t = t + (PATCHY_DRY_THRESHOLD.shade - t) * c01(shade);
  t = t + (PATCHY_DRY_THRESHOLD.gutter - t) * c01(gutter);
  t = t + (PATCHY_DRY_THRESHOLD.puddle - t) * c01(puddle);
  t += (c01(noise) - 0.5) * 0.08;
  return Math.min(0.86, Math.max(0.14, t));
}

/**
 * Single local wetness value (0..1) for a place on a drying/wetting road.
 * Reverses identically when wetting (`globalWet` rising 0 -> 1) vs drying (1 -> 0).
 */
export function evalPatchyWetnessCpu(
  globalWet: number,
  place: PatchyPlaceInput,
  halfWidth = PATCHY_DRY_HALF_WIDTH,
): number {
  const w = Math.min(1, Math.max(0, globalWet));
  if (w <= 0) return 0;
  if (w >= 1) return 1;
  const thresh = evalDryingThresholdCpu(place);
  return ss(thresh - halfWidth, thresh + halfWidth, w);
}

/**
 * TSL twin of `evalPatchyWetnessCpu`. ALU-only: reuses caller's existing `noise` / `gutter` / `tire` / `shade` /
 * `puddle` nodes with zero extra texture fetches. Feed the returned single scalar into darkening, roughness, normals,
 * Fresnel sky sheen, lamp glints, and SSR so every surface response agrees.
 */
export function patchyWetnessNode(
  globalWet: N,
  place: { tire?: N; shade?: N; gutter?: N; puddle?: N; noise?: N } = {},
  halfWidth = PATCHY_DRY_HALF_WIDTH,
): N {
  let thresh: N = float(PATCHY_DRY_THRESHOLD.openRoad);
  if (place.tire) thresh = mix(thresh, float(PATCHY_DRY_THRESHOLD.tire), clamp(place.tire, 0.0, 1.0));
  if (place.shade) thresh = mix(thresh, float(PATCHY_DRY_THRESHOLD.shade), clamp(place.shade, 0.0, 1.0));
  if (place.gutter) thresh = mix(thresh, float(PATCHY_DRY_THRESHOLD.gutter), clamp(place.gutter, 0.0, 1.0));
  if (place.puddle) thresh = mix(thresh, float(PATCHY_DRY_THRESHOLD.puddle), clamp(place.puddle, 0.0, 1.0));
  if (place.noise) thresh = thresh.add(clamp(place.noise, 0.0, 1.0).sub(0.5).mul(0.08));
  thresh = clamp(thresh, float(0.14), float(0.86));
  return smoothstep(thresh.sub(halfWidth), thresh.add(halfWidth), clamp(globalWet, 0.0, 1.0));
}

export interface PuddlePatchyOptions {
  /** Optional 0..1 tire-track node (dries first, wets last). */
  tire?: N;
  /** Optional 0..1 shade node (dries after open road). */
  shade?: N;
  /** Optional 0..1 runtime toggle (0 = uniform global wetness, 1 = patchy drying). */
  enabled?: N;
}

export const TYRE_SPRAY_MIN_WETNESS = 0.15;
export const TYRE_SPRAY_MIN_SPEED = 6;
export const TYRE_SPRAY_TINT = [0.62, 0.67, 0.74] as const;

function ss(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** Gutter pooling factor from distance to kerb `kerb = halfWidth - abs(u)` (`islandPaving.ts:732`). */
export function cityGutterMask(kerbDist: number): number {
  return 0.45 + (1.0 - 0.45) * (1.0 - ss(0.6, 3.0, kerbDist));
}

/** One PCG round of a lattice point (the original's `ubPcg` over `ivec2(p) + 1048576`), as a 32-bit word. */
function pcgWord(ix: number, iz: number): number {
  const v = (Math.imul((ix + 1048576) >>> 0, 1597334677) ^ Math.imul((iz + 1048576) >>> 0, 3812015801)) >>> 0;
  const state = (Math.imul(v, 747796405) + 2891336453) >>> 0;
  const word = Math.imul((state >>> ((state >>> 28) + 4)) ^ state, 277803737) >>> 0;
  return ((word >>> 22) ^ word) >>> 0;
}

/**
 * Pure CPU `ubHash(p)` (`shaderLib.ts`): the lattice point `ivec2(p)` through one PCG round, 0..1. (6.10.x: was a
 * `fract(sin(dot(p, …)))` hash the original doesn't use.)
 */
export function puddleHashCpu(px: number, pz: number): number {
  return pcgWord(Math.trunc(px), Math.trunc(pz)) / 4294967296;
}

/** The shared 256² noise texture's byte at lattice (x, z), 0..1 (`makeWorldNoiseTexture`, wrapped). */
function noiseTexel(x: number, z: number): number {
  const ix = ((x % 256) + 256) % 256;
  const iz = ((z % 256) + 256) % 256;
  return ((pcgWord(ix, iz) >>> 24) & 255) / 255;
}

/** Pure CPU `ubNoise(p)`: the noise texture read bilinearly at the smoothstepped cell position. */
export function puddleNoiseCpu(px: number, pz: number): number {
  const ix = Math.floor(px);
  const iz = Math.floor(pz);
  const fx = px - ix;
  const fz = pz - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = noiseTexel(ix, iz);
  const b = noiseTexel(ix + 1, iz);
  const c = noiseTexel(ix, iz + 1);
  const d = noiseTexel(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

/** `ubFbm(p)`: three octaves (0.6, 0.28, 0.12; ×2.13 + 17, ×4.37 + 41). */
export function puddleFbmCpu(px: number, pz: number): number {
  return (
    puddleNoiseCpu(px, pz) * 0.6 +
    puddleNoiseCpu(px * 2.13 + 17, pz * 2.13 + 17) * 0.28 +
    puddleNoiseCpu(px * 4.37 + 41, pz * 4.37 + 41) * 0.12
  );
}

/**
 * Evaluate 1:1 Curbside puddle mask at world `(wx, wz)` (`islandPaving.ts:628`).
 * `gutter`: `cityGutterMask(kerb)` on streets, `0.45` on junctions, `0.2` on sidewalks.
 */
export function evalPuddleMaskCpu(wx: number, wz: number, wetness: number, gutter = 1): number {
  if (wetness <= 0) return 0;
  const fbm = puddleFbmCpu(wx * 0.35 + 20, wz * 0.35 + 20);
  return ss(0.7 - 0.12 * wetness, 0.84 - 0.12 * wetness, fbm) * wetness * gutter;
}

/** Evaluate 1:1 Lagarde rain ripple ring intensity & normal slope at `(wx, wz, time, rain)`. */
export function evalLagardeRippleCpu(
  wx: number,
  wz: number,
  time: number,
  rain: number,
): { ring: number; slopeX: number; slopeZ: number } {
  if (rain <= 0.02) return { ring: 0, slopeX: 0, slopeZ: 0 };
  const cx = Math.floor(wx / 0.9);
  const cz = Math.floor(wz / 0.9);
  const ax = (cx + 0.25 + 0.5 * puddleHashCpu(cx, cz)) * 0.9;
  const az = (cz + 0.25 + 0.5 * puddleHashCpu(cx + 7, cz + 7)) * 0.9;
  const tRaw = time * 0.9 + puddleHashCpu(cx + 3, cz + 3);
  const t = tRaw - Math.floor(tRaw);
  const dx = wx - ax;
  const dz = wz - az;
  const dLen = Math.hypot(dx, dz) + 1e-4;
  const band = 1 - ss(0, 0.04, Math.abs(dLen - t * 0.42));
  const active = puddleHashCpu(cx + 11, cz + 11) <= rain ? 1 : 0;
  const ring = band * (1 - t) * active;
  const wave = Math.sin((dLen - t * 0.42) * 38.0) * ring * 0.24;
  return { ring, slopeX: (dx / dLen) * wave, slopeZ: (dz / dLen) * wave };
}

/** 1:1 rear-wheel tyre spray emission rate (particles/s) (`fxDriving.ts:401-404`). */
export function tyreSprayRate(speedMs: number, wetness: number, scale = 1): number {
  if (wetness <= TYRE_SPRAY_MIN_WETNESS || speedMs <= TYRE_SPRAY_MIN_SPEED) return 0;
  return Math.min(26, (speedMs - TYRE_SPRAY_MIN_SPEED) * 1.1) * wetness * scale;
}

export interface PuddleUniforms {
  readonly uWetness: ReturnType<typeof uniform<'float'>>;
  readonly uRain: ReturnType<typeof uniform<'float'>>;
  readonly uNight: ReturnType<typeof uniform<'float'>>;
  readonly uTime: ReturnType<typeof uniform<'float'>>;
  readonly uSunDir: ReturnType<typeof uniform<'vec3'>>;
  readonly uSkyTint: ReturnType<typeof uniform<'vec3'>>;
  readonly uLampColor: ReturnType<typeof uniform<'vec3'>>;
}

export function createPuddleUniforms(): PuddleUniforms {
  return {
    uWetness: uniform(0),
    uRain: uniform(0),
    uNight: uniform(0),
    uTime: uniform(0),
    uSunDir: uniform(new THREE.Vector3(0.4, 0.6, 0.5).normalize()),
    uSkyTint: uniform(new THREE.Vector3(0.7, 0.8, 0.95)),
    uLampColor: uniform(new THREE.Vector3(1.0, 0.82, 0.55)),
  };
}

/** The lattice hash and fBm the puddles are read with (the original's `ubHash` / `ubFbm`, e.g. `worldFbm`). */
export interface PuddleNoise {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  hash: (p: any) => any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  fbm: (p: any) => any;
}

const puddleRippleFn = Fn(([w, cell, h0, h7, h3, h11, time, rain]: [any, any, any, any, any, any, any, any]) => {
  const at = cell.add(0.25).add(vec2(h0, h7).mul(0.5)).mul(0.9).toVar();
  const t = fract(time.mul(0.9).add(h3)).toVar();
  const dVec = w.sub(at).toVar();
  const dLen = length(dVec).add(1e-4).toVar();
  const waveArg = dLen.sub(t.mul(0.42)).toVar();
  const ring = float(1.0).sub(smoothstep(0.0, 0.04, waveArg.abs()));
  const rainOn = step(0.02, rain);
  const rippleRing = ring.mul(float(1.0).sub(t)).mul(step(h11, rain)).mul(rainOn).toVar();
  const ripSlope = dVec.div(dLen).mul(sin(waveArg.mul(38.0))).mul(rippleRing).mul(0.24);
  return vec3(ripSlope.x, ripSlope.y, rippleRing);
}).setLayout({
  name: 'fePuddleRipple',
  type: 'vec3',
  inputs: [
    { name: 'w', type: 'vec2' },
    { name: 'cell', type: 'vec2' },
    { name: 'h0', type: 'float' },
    { name: 'h7', type: 'float' },
    { name: 'h3', type: 'float' },
    { name: 'h11', type: 'float' },
    { name: 'time', type: 'float' },
    { name: 'rain', type: 'float' },
  ],
});

const puddleSpecFn = Fn(([ripSlope, viewDir, sunDir, skyTint, lampColor, night, rippleRing, puddle, street]: [any, any, any, any, any, any, any, any, any]) => {
  const pN = normalize(vec3(ripSlope.x, 1.0, ripSlope.y)).toVar();
  const pv = normalize(viewDir).toVar();
  const pFres = float(0.04).add(pow(float(1.0).sub(clamp(dot(pN, pv), 0.0, 1.0)), 4.0).mul(0.96)).toVar();
  const pHalf = normalize(pv.add(normalize(sunDir)));
  const pSunSpec = pow(max(dot(pN, pHalf), 0.0), 72.0).mul(float(1.0).sub(night)).mul(max(sunDir.y, 0.0));
  // `street`: the share of open sky the puddle mirrors here, and the lit windows in the walls below it.
  const wall = float(1.0).sub(street.x);
  const dayTerm = mix(skyTint.mul(vec3(0.24, 0.27, 0.34)), skyTint, street.x).mul(float(0.05).add(pFres.mul(0.42))).mul(float(1.0).sub(night));
  const glow = mix(lampColor, vec3(0.95, 0.35, 0.75), street.z).mul(street.y).mul(wall);
  const nightTerm = mix(vec3(0.05, 0.05, 0.10), vec3(0.10, 0.13, 0.22), street.x)
    .mul(float(0.08).add(pFres.mul(0.3)))
    .add(glow.mul(pFres.mul(0.5).add(0.03)))
    .mul(night);
  const sunTerm = vec3(1.0, 0.95, 0.85).mul(pSunSpec.mul(0.45));
  const rippleGlow = rippleRing.mul(
    skyTint.mul(0.08).mul(float(1.0).sub(night))
      .add(vec3(0.28, 0.34, 0.46).mul(0.22).add(lampColor.mul(0.10)).mul(night)),
  );
  return puddle.mul(dayTerm.add(nightTerm).add(sunTerm).add(rippleGlow));
}).setLayout({
  name: 'fePuddleSpec',
  type: 'vec3',
  inputs: [
    { name: 'ripSlope', type: 'vec2' },
    { name: 'viewDir', type: 'vec3' },
    { name: 'sunDir', type: 'vec3' },
    { name: 'skyTint', type: 'vec3' },
    { name: 'lampColor', type: 'vec3' },
    { name: 'night', type: 'float' },
    { name: 'rippleRing', type: 'float' },
    { name: 'puddle', type: 'float' },
    { name: 'street', type: 'vec3' },
  ],
});

/**
 * Shared puddle mask node (`0` dry .. `1` deep pooled puddle). Use this single helper for albedo darkening,
 * painted specular glow, AND pre-pass SSR reflectivity/roughness so colour and reflection share one exact mask.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function evalPuddleMaskNode(worldPosXZ: any, gutterNode: any, u: PuddleUniforms, noise?: PuddleNoise) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const hash2 = noise?.hash ?? ((p: any) => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453)));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const noise2 = (p: any) => {
    const i = floor(p);
    const f = fract(p);
    const s = f.mul(f).mul(vec2(3.0).sub(f.mul(2.0)));
    const a = hash2(i);
    const b = hash2(i.add(vec2(1.0, 0.0)));
    const c = hash2(i.add(vec2(0.0, 1.0)));
    const d = hash2(i.add(vec2(1.0, 1.0)));
    return mix(mix(a, b, s.x), mix(c, d, s.x), s.y);
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const fbm2 = noise?.fbm ?? ((p: any) =>
    noise2(p).mul(0.6).add(noise2(p.mul(2.13).add(17.0)).mul(0.28)).add(noise2(p.mul(4.37).add(41.0)).mul(0.12)));
  return smoothstep(
    float(0.7).sub(u.uWetness.mul(0.12)),
    float(0.84).sub(u.uWetness.mul(0.12)),
    fbm2(vec2(worldPosXZ).mul(0.35).add(20.0)),
  ).mul(u.uWetness).mul(gutterNode);
}

/**
 * Shared puddle mask AND local wetness node (`{ puddle, localWet }`) computed from a single fBm fetch so SSR
 * reflectivity/roughness agrees identically with `puddleOverlayNode` during patchy drying and wetting.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function evalPuddleWetNode(
  worldPosXZ: any,
  gutterNode: any,
  u: PuddleUniforms,
  noise?: PuddleNoise,
  patchy?: PuddlePatchyOptions | null,
) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const hash2 = noise?.hash ?? ((p: any) => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453)));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const noise2 = (p: any) => {
    const i = floor(p);
    const f = fract(p);
    const s = f.mul(f).mul(vec2(3.0).sub(f.mul(2.0)));
    const a = hash2(i);
    const b = hash2(i.add(vec2(1.0, 0.0)));
    const c = hash2(i.add(vec2(0.0, 1.0)));
    const d = hash2(i.add(vec2(1.0, 1.0)));
    return mix(mix(a, b, s.x), mix(c, d, s.x), s.y);
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const fbm2 = noise?.fbm ?? ((p: any) =>
    noise2(p).mul(0.6).add(noise2(p.mul(2.13).add(17.0)).mul(0.28)).add(noise2(p.mul(4.37).add(41.0)).mul(0.12)));
  const field = fbm2(vec2(worldPosXZ).mul(0.35).add(20.0)).toVar();
  const rawMask = smoothstep(
    float(0.7).sub(u.uWetness.mul(0.12)),
    float(0.84).sub(u.uWetness.mul(0.12)),
    field,
  ).mul(gutterNode).toVar();
  const localWet = patchy
    ? (patchy.enabled
        ? mix(
            u.uWetness,
            patchyWetnessNode(u.uWetness, {
              tire: patchy.tire,
              shade: patchy.shade,
              gutter: gutterNode,
              puddle: rawMask,
              noise: field,
            }),
            patchy.enabled,
          )
        : patchyWetnessNode(u.uWetness, {
            tire: patchy.tire,
            shade: patchy.shade,
            gutter: gutterNode,
            puddle: rawMask,
            noise: field,
          })
      ).toVar()
    : u.uWetness;
  return { puddle: rawMask.mul(localWet), localWet };
}

/**
 * Reusable TSL puddle darkening + Lagarde rain ripples + Fresnel sky/lamp/sun specular node (the original's `pWet`).
 * Returns `{ color, emissive, puddle, localWet }` for composing into any road/sidewalk `MeshStandardNodeMaterial`.
 * `noise`: the hash and fBm to read (pass the world's `ubHash` / `worldFbm` for the original's exact puddles; the
 * default is a self-contained sine-hash value noise of the same shape).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function puddleOverlayNode(
  worldPosXZ: any,
  viewDir: any,
  baseColor: any,
  gutterNode: any,
  u: PuddleUniforms,
  noise?: PuddleNoise,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  skySample?: ((reflectDir: any) => any) | null,
  patchy?: PuddlePatchyOptions | null,
) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const hash2 = noise?.hash ?? ((p: any) => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453)));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const noise2 = (p: any) => {
    const i = floor(p);
    const f = fract(p);
    const s = f.mul(f).mul(vec2(3.0).sub(f.mul(2.0)));
    const a = hash2(i);
    const b = hash2(i.add(vec2(1.0, 0.0)));
    const c = hash2(i.add(vec2(0.0, 1.0)));
    const d = hash2(i.add(vec2(1.0, 1.0)));
    return mix(mix(a, b, s.x), mix(c, d, s.x), s.y);
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const fbm2 = noise?.fbm ?? ((p: any) =>
    noise2(p).mul(0.6).add(noise2(p.mul(2.13).add(17.0)).mul(0.28)).add(noise2(p.mul(4.37).add(41.0)).mul(0.12)));

  const field = fbm2(vec2(worldPosXZ).mul(0.35).add(20.0)).toVar();
  const rawMask = smoothstep(
    float(0.7).sub(u.uWetness.mul(0.12)),
    float(0.84).sub(u.uWetness.mul(0.12)),
    field,
  ).mul(gutterNode).toVar();
  const localWet = patchy
    ? (patchy.enabled
        ? mix(
            u.uWetness,
            patchyWetnessNode(u.uWetness, {
              tire: patchy.tire,
              shade: patchy.shade,
              gutter: gutterNode,
              puddle: rawMask,
              noise: field,
            }),
            patchy.enabled,
          )
        : patchyWetnessNode(u.uWetness, {
            tire: patchy.tire,
            shade: patchy.shade,
            gutter: gutterNode,
            puddle: rawMask,
            noise: field,
          })
      ).toVar()
    : u.uWetness;
  const puddle = rawMask.mul(localWet).toVar();

  const darkened = vec3(baseColor).mul(float(1.0).sub(localWet.mul(0.35)).sub(puddle.mul(0.45)));

  const emissive = Fn(() => {
    const out = vec3(0).toVar();
    If(puddle.greaterThan(0.001), () => {
      const w = vec2(worldPosXZ).toVar();
      const cell = floor(w.div(0.9)).toVar();
      const rip = puddleRippleFn(w, cell, hash2(cell), hash2(cell.add(7.0)), hash2(cell.add(3.0)), hash2(cell.add(11.0)), u.uTime, u.uRain).toVar();
      // What stands across the street, without drawing it again: follow the mirrored view 14 m out and read how high it
      // lands. Low is façade with its lit windows, over about 14 m is sky; the ripples' slope breaks both up.
      const pv = normalize(vec3(viewDir)).toVar();
      const flat = max(length(pv.xz), 0.05);
      const outDir = pv.xz.negate().div(flat).add(rip.xy.mul(1.5)).toVar();
      const high = pv.y.div(flat).mul(14.0).add(rip.x.add(rip.y).mul(6.0)).toVar();
      const hit = w.add(outDir.mul(14.0));
      const side = hit.x.mul(0.31).add(hit.y.mul(0.31)).toVar();
      const lit = fbm2(vec2(side, high.mul(0.22).add(9.0))).toVar();
      const street = vec3(
        smoothstep(9.0, 19.0, high.add(lit.mul(4.0))),
        smoothstep(0.46, 0.68, lit).add(float(1.0).sub(smoothstep(1.5, 5.0, high)).mul(0.28)),
        smoothstep(0.55, 0.7, fbm2(vec2(side.mul(0.4).add(3.0), 5.0))),
      );
      const skyCol = skySample
        ? (() => {
            const pN = normalize(vec3(rip.x, 1.0, rip.y));
            const refl = reflect(pv.negate(), pN);
            const cl = skySample(vec3(refl.x, max(refl.y, float(0.005)), refl.z)).toVar();
            const base = vec3(u.uSkyTint);
            return base.mul(cl.a).add(cl.rgb);
          })()
        : vec3(u.uSkyTint);
      out.assign(puddleSpecFn(rip.xy, vec3(viewDir), vec3(u.uSunDir), skyCol, vec3(u.uLampColor), float(u.uNight), rip.z, puddle, street));
    });
    return out;
  })();

  return { color: darkened, emissive, puddle, localWet };
}
