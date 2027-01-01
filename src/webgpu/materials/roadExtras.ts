/**
 * Cheap road & weather visual extras (Job 279):
 *  1. **Hot road shimmer** (`hotRoadShimmerNode` / `hotRoadShimmerCpu`): view-angle + distance mirage on dry sunny roads.
 *     Zero render-target copy, zero extra pass, zero texture fetch; off in rain, snow, night, or high cameras.
 *  2. **Patchy road drying** (`patchyWetnessNode` / `evalPatchyWetnessCpu`): a single local wetness per place so
 *     tire tracks dry first, then open road, then shade, gutters, and puddles last — and wet again in exact reverse.
 *     Share this single value across darkening, roughness, normals, Fresnel sheen, and SSR.
 *  3. **Headlight-lit rain & dust** (`headlightScatterNode` / `evalHeadlightScatterCpu`): brightens already-drawn
 *     drops and specks inside the nearest active headlight cones (default cap 2 on phone) with zero new particles or
 *     draws, and soft-clamps output so fog + lamp halos + lit rain never add up to white.
 */
import * as THREE from 'three/webgpu';
import {
  abs,
  clamp,
  cross,
  dot,
  float,
  Fn,
  If,
  length,
  max,
  mix,
  normalize,
  sin,
  smoothstep,
  uniform,
  vec3,
  vec4,
} from 'three/tsl';
import type { Feature } from '../core/shaderfx';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function ss(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

// ---------------------------------------------------------------------------
// 1. Hot road shimmer (desert/highway mirage)
// ---------------------------------------------------------------------------

/** Compute scalar road heat (0..1) from sun elevation, rain, snow, wetness, and user switch. */
export function computeRoadHeat(input: {
  sunY: number;
  rain: number;
  snow: number;
  wetness: number;
  enabled?: boolean;
}): number {
  if (input.enabled === false) return 0;
  const sun = ss(0.32, 0.72, input.sunY);
  const dryRain = 1 - ss(0.02, 0.15, input.rain);
  const drySnow = 1 - ss(0.02, 0.15, input.snow);
  const dryRoad = 1 - ss(0.08, 0.35, input.wetness);
  return sun * dryRain * drySnow * dryRoad;
}

/** Pure CPU twin of `hotRoadShimmerNode` for tests and camera checks. */
export function hotRoadShimmerCpu(input: {
  worldX: number;
  worldY: number;
  worldZ: number;
  camX: number;
  camY: number;
  camZ: number;
  time: number;
  heat: number;
  normalY?: number;
}): number {
  if (input.heat <= 0.001) return 0;
  const ny = input.normalY ?? 1;
  const upFace = ss(0.7, 0.96, ny);
  if (upFace <= 0) return 0;
  const dx = input.camX - input.worldX;
  const dy = input.camY - input.worldY;
  const dz = input.camZ - input.worldZ;
  const dist = Math.hypot(dx, dy, dz);
  const camH = Math.abs(dy);
  // Hidden from high / overhead cameras (>= 22 m above road).
  const lowCam = 1 - ss(6, 22, camH);
  // Broken, drifting tongues along x & z (no ruler-straight edge): faint wisps deepen gradually farther down the road.
  const tongue =
    Math.sin(input.worldX * 0.21 + input.time * 1.15 + Math.sin(input.worldZ * 0.085 - input.time * 0.55) * 2.1) * 10.5 +
    Math.sin(input.worldX * 0.47 - input.time * 1.65 + input.worldZ * 0.12) * 5.8 +
    Math.sin(input.worldX * 0.93 + input.time * 2.4 - input.worldZ * 0.19) * 2.8;
  const edgeDist = 42 + tongue;
  const distFade = ss(edgeDist - 10, edgeDist + 22, dist) * (1 - ss(155, 255, dist));
  const wisp = 0.55 + 0.45 * Math.sin(input.worldX * 0.34 - input.worldZ * 0.07 + input.time * 1.4);
  const ndv = clamp01(dy / Math.max(dist, 0.01));
  const grazing = 1 - ss(0.032, 0.22, ndv);
  const wave =
    0.66 +
    0.22 * Math.sin(input.worldZ * 0.48 - input.time * 6.0 + Math.sin(input.worldX * 0.31 + input.time * 2.8) * 2.4) +
    0.12 * Math.sin(input.worldZ * 1.15 - input.time * 9.5 + input.worldX * 0.52);
  return clamp01(input.heat * upFace * lowCam * distFade * grazing * wave * (0.65 + 0.35 * wisp)) * 0.92;
}

export interface MirageCarRefl {
  x: number;
  z: number;
  radius: number;
  r: number;
  g: number;
  b: number;
  strength: number;
}

export interface RoadShimmerUniforms {
  readonly uHeat: ReturnType<typeof uniform<'float'>>;
  readonly uTime: ReturnType<typeof uniform<'float'>>;
  readonly uSkyHorizon: ReturnType<typeof uniform<'vec3'>>;
  readonly uReflPos: readonly ReturnType<typeof uniform<'vec4'>>[];
  readonly uReflCol: readonly ReturnType<typeof uniform<'vec4'>>[];
  /** Helper to update from sky/weather each frame without allocations. */
  update(seconds: number, heat: number, skyR?: number, skyG?: number, skyB?: number): void;
  /** Feed up to 2 cars ahead so their paint/lamps mirror waveringly across the mirage pool. */
  setCars(cars: readonly MirageCarRefl[]): void;
}

export function createRoadShimmerUniforms(): RoadShimmerUniforms {
  const uHeat = uniform(0);
  const uTime = uniform(0);
  const uSkyHorizon = uniform(new THREE.Vector3(0.56, 0.72, 0.92));
  const uReflPos = [uniform(new THREE.Vector4(0, 0, 1, 0)), uniform(new THREE.Vector4(0, 0, 1, 0))];
  const uReflCol = [uniform(new THREE.Vector4(1, 0.3, 0.2, 0)), uniform(new THREE.Vector4(0.9, 0.9, 0.9, 0))];
  return {
    uHeat,
    uTime,
    uSkyHorizon,
    uReflPos,
    uReflCol,
    update(seconds: number, heat: number, skyR?: number, skyG?: number, skyB?: number) {
      uTime.value = seconds;
      uHeat.value = clamp01(heat);
      if (skyR !== undefined && skyG !== undefined && skyB !== undefined) {
        uSkyHorizon.value.set(skyR, skyG, skyB);
      }
    },
    setCars(cars: readonly MirageCarRefl[]) {
      for (let i = 0; i < 2; i++) {
        const c = cars[i];
        if (!c || c.strength <= 0.01) {
          uReflPos[i].value.set(0, 0, 1, 0);
          uReflCol[i].value.set(0, 0, 0, 0);
        } else {
          uReflPos[i].value.set(c.x, c.z, Math.max(0.8, c.radius), 1);
          uReflCol[i].value.set(c.r, c.g, c.b, Math.min(1.4, c.strength));
        }
      }
    },
  };
}

/**
 * ALU-only TSL hot road mirage node: crisp rippling water-line leading edge (~42 m ahead, vanishes completely up
 * close), shimmering blue sky reflection + horizon glint band + optional inverted wavering streaks of up to 2 cars
 * ahead. Guarded behind `If(u.uHeat > 0.001)` so night, rain, snow, wet streets, and disabled states pay zero math.
 */
export function hotRoadShimmerNode(
  worldPos: N,
  camPos: N,
  u: {
    uHeat: N;
    uTime: N;
    uSkyHorizon: N;
    uReflPos?: readonly N[];
    uReflCol?: readonly N[];
  },
  options: { normalY?: N; skyColor?: N; strength?: number } = {},
): { amount: N; color: N } {
  const strength = options.strength ?? 0.92;
  const sky = options.skyColor ?? u.uSkyHorizon;
  const evalFn = Fn(() => {
    const outAmt = float(0).toVar('hrsAmt');
    const outCol = vec3(0).toVar('hrsCol');
    If(u.uHeat.greaterThan(0.001), () => {
      const toCam = camPos.sub(worldPos);
      const dist = length(toCam);
      const camH = abs(toCam.y);
      const lowCam = float(1).sub(smoothstep(6.0, 22.0, camH));
      // Long uneven drifting tongues along x & z (no horizontal ruler edge): faint translucent wisps deepen into the pool.
      const tongue = sin(worldPos.x.mul(0.21).add(u.uTime.mul(1.15)).add(sin(worldPos.z.mul(0.085).sub(u.uTime.mul(0.55))).mul(2.1))).mul(10.5)
        .add(sin(worldPos.x.mul(0.47).sub(u.uTime.mul(1.65)).add(worldPos.z.mul(0.12))).mul(5.8))
        .add(sin(worldPos.x.mul(0.93).add(u.uTime.mul(2.4)).sub(worldPos.z.mul(0.19))).mul(2.8));
      const edgeDist = float(42.0).add(tongue);
      const nearCut = smoothstep(edgeDist.sub(10.0), edgeDist.add(22.0), dist);
      const farCut = float(1).sub(smoothstep(155.0, 255.0, dist));
      const ndv = clamp(toCam.y.div(max(dist, 0.01)), 0.0, 1.0);
      const grazing = float(1).sub(smoothstep(0.032, 0.22, ndv));
      const upFace = options.normalY ? smoothstep(0.7, 0.96, options.normalY) : float(1);

      // Multi-frequency horizontal refraction ripples (looks like liquid water, not flat haze!).
      const wob1 = sin(worldPos.z.mul(0.48).sub(u.uTime.mul(6.0)).add(sin(worldPos.x.mul(0.31).add(u.uTime.mul(2.8))).mul(2.4)))
        .mul(0.5).add(0.5);
      const wob2 = sin(worldPos.z.mul(1.15).sub(u.uTime.mul(9.5)).add(worldPos.x.mul(0.52)))
        .mul(0.5).add(0.5);
      const wisp = sin(worldPos.x.mul(0.34).sub(worldPos.z.mul(0.07)).add(u.uTime.mul(1.4))).mul(0.5).add(0.5);
      const poolDepth = clamp(dist.sub(edgeDist.sub(4.0)).div(56.0), 0.0, 1.0);
      const rimBand = smoothstep(0.05, 0.26, poolDepth).mul(float(1).sub(smoothstep(0.26, 0.56, poolDepth))).mul(wisp);
      const rippleTone = mix(float(0.62), float(1.18), wob1.mul(0.65).add(wob2.mul(0.35)));
      // Natural sun-bleached sky reflection inside the mirage pool (reads as heat haze, not a blue lake puddle).
      const skyRefl = mix(vec3(sky).mul(vec3(0.62, 0.74, 0.94)), vec3(sky).mul(vec3(0.92, 0.96, 1.06)), wob1);
      const edgeGlint = vec3(1.04, 1.00, 0.92).mul(rimBand.mul(wob2.mul(0.6).add(0.4)));
      const col = skyRefl.mul(rippleTone).add(edgeGlint.mul(0.24)).toVar('hrsBaseCol');

      // Mirror inverted wavering colored streaks from up to 2 cars ahead across the shimmering water surface.
      if (u.uReflPos && u.uReflCol) {
        for (let i = 0; i < Math.min(u.uReflPos.length, u.uReflCol.length); i++) {
          const rp = u.uReflPos[i];
          const rc = u.uReflCol[i];
          If(rp.w.greaterThan(0.5), () => {
            const dx = worldPos.x.sub(rp.x).add(sin(worldPos.z.mul(0.95).sub(u.uTime.mul(7.4))).mul(0.72));
            // Project behind the car along view ray (reflection lies on the ground between car and camera!)
            const carDist = length(vec3(rp.x.sub(camPos.x), float(0), rp.y.sub(camPos.z)));
            const streakW = float(1).sub(smoothstep(rp.z.mul(0.25), rp.z.mul(1.15), abs(dx)));
            const behindRay = dot(vec3(worldPos.x.sub(camPos.x), float(0), worldPos.z.sub(camPos.z)), vec3(rp.x.sub(camPos.x), float(0), rp.y.sub(camPos.z)).div(max(carDist, 1.0)));
            const gap = carDist.sub(behindRay);
            const streakLen = smoothstep(float(-1.5), float(2.5), gap).mul(float(1).sub(smoothstep(float(14.0), float(34.0), gap)));
            const wavMask = mix(float(0.35), float(1.0), wob2);
            const cm = streakW.mul(streakLen).mul(wavMask).mul(rc.w).clamp(0.0, 0.92);
            col.assign(mix(col, rc.xyz.mul(1.15), cm));
          });
        }
      }

      const waveMask = mix(float(0.58), float(1.0), wob1.mul(0.7).add(wob2.mul(0.3))).mul(mix(float(0.65), float(1.0), wisp));
      outAmt.assign(clamp(u.uHeat.mul(upFace).mul(lowCam).mul(nearCut).mul(farCut).mul(grazing).mul(waveMask), 0.0, 1.0).mul(strength));
      outCol.assign(col);
    });
    return vec4(outCol, outAmt);
  })();
  return { amount: evalFn.w, color: evalFn.xyz };
}

/** Stackable `fx(material).add(...)` wrapper for hot road shimmer on any road `MeshStandardNodeMaterial`. */
export function hotRoadShimmerFeature(
  u: RoadShimmerUniforms,
  options: { id?: string; camPos: N; worldPos: N; normalY?: N; skyColor?: N; strength?: number },
): Feature {
  const s = hotRoadShimmerNode(options.worldPos, options.camPos, u, options);
  return {
    id: options.id ?? 'hot-road-shimmer',
    slots: {
      emissive: (prev: N) => prev.add(s.color.mul(s.amount)),
    },
  };
}

// ---------------------------------------------------------------------------
// 2. Patchy road drying (single shared local wetness per place)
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
  let t: number = PATCHY_DRY_THRESHOLD.openRoad;
  // Blend outward in drying priority order: open road -> tire (first), shade -> gutter -> puddle (last).
  t = t + (PATCHY_DRY_THRESHOLD.tire - t) * clamp01(tire);
  t = t + (PATCHY_DRY_THRESHOLD.shade - t) * clamp01(shade);
  t = t + (PATCHY_DRY_THRESHOLD.gutter - t) * clamp01(gutter);
  t = t + (PATCHY_DRY_THRESHOLD.puddle - t) * clamp01(puddle);
  t += (clamp01(noise) - 0.5) * 0.08;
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
  const w = clamp01(globalWet);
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

// ---------------------------------------------------------------------------
// 3. Headlight-lit rain & dust (nearest active cones, anti-whiteout clamped)
// ---------------------------------------------------------------------------

export const MAX_SCATTER_CONES_PHONE = 2;
export const HEADLIGHT_SCATTER_MAX_ALPHA = 0.72;
export const HEADLIGHT_SCATTER_MAX_RGB = 1.15;

export interface HeadlightScatterCone {
  x: number;
  y: number;
  z: number;
  dx: number;
  dy: number;
  dz: number;
  /** Cone reach in metres (> 0). */
  range: number;
  /** Cosine of outer half-angle (e.g. `Math.cos(0.45)`). */
  cosOuter: number;
  r: number;
  g: number;
  b: number;
  /** Relative emitter strength (0..~1.5). */
  strength: number;
}

/** Pure CPU twin of `headlightScatterNode` with soft shoulder anti-whiteout compression. */
export function evalHeadlightScatterCpu(
  wx: number,
  wy: number,
  wz: number,
  cones: readonly HeadlightScatterCone[],
  gain = 1,
  fog = 0,
  maxCones = MAX_SCATTER_CONES_PHONE,
): { r: number; g: number; b: number; boost: number } {
  if (gain <= 0.001 || cones.length === 0) return { r: 0, g: 0, b: 0, boost: 0 };
  // Gently dial back scatter when dense fog / lamp halos already brighten the frame (prevents whiteout).
  const fogSuppress = 1 / (1 + Math.max(0, fog) * 1.45);
  let sr = 0;
  let sg = 0;
  let sb = 0;
  const limit = Math.min(cones.length, maxCones);
  for (let i = 0; i < limit; i++) {
    const c = cones[i];
    if (c.strength <= 0.001 || c.range <= 0.01) continue;
    const vx = wx - c.x;
    const vy = wy - c.y;
    const vz = wz - c.z;
    const dist = Math.hypot(vx, vy, vz);
    if (dist <= 0.05 || dist >= c.range) continue;
    const invD = 1 / dist;
    const dLen = Math.hypot(c.dx, c.dy, c.dz) || 1;
    const align = (vx * c.dx + vy * c.dy + vz * c.dz) * (invD / dLen);
    const ang = ss(c.cosOuter, Math.min(0.999, c.cosOuter + 0.16), align);
    if (ang <= 0) continue;
    const distAtt = (1 - dist / c.range) ** 2;
    const nearFade = ss(0.35, 1.8, dist);
    const w = ang * distAtt * nearFade * c.strength * gain * fogSuppress;
    sr += c.r * w;
    sg += c.g * w;
    sb += c.b * w;
  }
  // Soft shoulder rolloff so overlapping cones + fog + halos never clip to solid white.
  sr = Math.min(HEADLIGHT_SCATTER_MAX_RGB, sr / (1 + sr * 0.72));
  sg = Math.min(HEADLIGHT_SCATTER_MAX_RGB, sg / (1 + sg * 0.72));
  sb = Math.min(HEADLIGHT_SCATTER_MAX_RGB, sb / (1 + sb * 0.72));
  const boost = Math.min(1, Math.max(sr, sg, sb));
  return { r: sr, g: sg, b: sb, boost };
}

export interface HeadlightScatterUniforms {
  readonly maxCones: number;
  readonly uPosRange: readonly ReturnType<typeof uniform<'vec4'>>[];
  readonly uDirCos: readonly ReturnType<typeof uniform<'vec4'>>[];
  readonly uColorGain: readonly ReturnType<typeof uniform<'vec4'>>[];
  readonly uGain: ReturnType<typeof uniform<'float'>>;
  /** Write up to `maxCones` active cones in place (zero allocations). */
  setCones(cones: readonly HeadlightScatterCone[], options?: { gain?: number; fog?: number }): void;
}

export function createHeadlightScatterUniforms(maxCones = MAX_SCATTER_CONES_PHONE): HeadlightScatterUniforms {
  const count = Math.max(1, Math.min(4, maxCones | 0));
  const uPosRange = Array.from({ length: count }, () => uniform(new THREE.Vector4(0, -1e5, 0, 0)));
  const uDirCos = Array.from({ length: count }, () => uniform(new THREE.Vector4(0, 0, 1, 1)));
  const uColorGain = Array.from({ length: count }, () => uniform(new THREE.Vector4(1, 0.95, 0.85, 0)));
  const uGain = uniform(0);
  return {
    maxCones: count,
    uPosRange,
    uDirCos,
    uColorGain,
    uGain,
    setCones(cones: readonly HeadlightScatterCone[], options: { gain?: number; fog?: number } = {}) {
      const gain = Math.max(0, options.gain ?? 1);
      const fog = Math.max(0, options.fog ?? 0);
      const fogSuppress = 1 / (1 + fog * 1.45);
      let active = 0;
      for (let i = 0; i < count; i++) {
        const c = cones[i];
        if (!c || c.strength <= 0.001 || c.range <= 0.01) {
          uPosRange[i].value.set(0, -1e5, 0, 0);
          uColorGain[i].value.set(0, 0, 0, 0);
          continue;
        }
        const dl = Math.hypot(c.dx, c.dy, c.dz) || 1;
        uPosRange[i].value.set(c.x, c.y, c.z, 1 / c.range);
        uDirCos[i].value.set(c.dx / dl, c.dy / dl, c.dz / dl, c.cosOuter);
        uColorGain[i].value.set(c.r, c.g, c.b, c.strength);
        active++;
      }
      uGain.value = active > 0 ? gain * fogSuppress : 0;
    },
  };
}

/**
 * TSL headlight scatter inside `u.maxCones` (default 2) cones. Guarded behind `If(u.uGain > 0.001)` so day / unlit
 * scenes skip the loop completely. Output is soft-compressed and clamped against whiteout.
 */
export function headlightScatterNode(
  worldPos: N,
  u: HeadlightScatterUniforms,
  options: { twinHalfWidth?: number } = {},
): { rgb: N; boost: N } {
  const twin = options.twinHalfWidth ?? 0;
  const rgb = vec3(0).toVar('hlsRgb');
  const boost = float(0).toVar('hlsBoost');
  const evalFn = Fn(() => {
    If(u.uGain.greaterThan(0.001), () => {
      const acc = vec3(0).toVar();
      for (let i = 0; i < u.maxCones; i++) {
        const pr = u.uPosRange[i];
        const dc = u.uDirCos[i];
        const cg = u.uColorGain[i];
        If(cg.w.greaterThan(0.001), () => {
          const dirN = normalize(dc.xyz);
          if (twin > 0.01) {
            // Split each car slot into two crisp left & right headlamp cones with ZERO extra uniforms or draws!
            const right = normalize(cross(dirN, vec3(0.0, 1.0, 0.0)));
            const tightOuter = dc.w.add(0.025).min(0.96);
            const tightInner = tightOuter.add(0.08).min(0.995);
            for (const sgn of [-twin, twin]) {
              const lampPos = pr.xyz.add(right.mul(sgn));
              const toPt = worldPos.sub(lampPos);
              const dist = max(length(toPt), 0.05);
              const align = dot(toPt.div(dist), dirN);
              const ang = smoothstep(tightOuter, tightInner, align);
              const normD = clamp(dist.mul(pr.w), 0.0, 1.0);
              const att = float(1).sub(normD);
              const nearFade = smoothstep(0.25, 1.1, dist);
              const w = ang.mul(att).mul(att).mul(nearFade).mul(cg.w).mul(u.uGain).mul(1.45);
              acc.addAssign(cg.xyz.mul(w));
            }
          } else {
            const toPt = worldPos.sub(pr.xyz);
            const dist = max(length(toPt), 0.05);
            const dirToPt = toPt.div(dist);
            const align = dot(dirToPt, dirN);
            const ang = smoothstep(dc.w, dc.w.add(0.16).min(0.999), align);
            const normD = clamp(dist.mul(pr.w), 0.0, 1.0);
            const att = float(1).sub(normD);
            const nearFade = smoothstep(0.35, 1.8, dist);
            const w = ang.mul(att).mul(att).mul(nearFade).mul(cg.w).mul(u.uGain).mul(1.35);
            acc.addAssign(cg.xyz.mul(w));
          }
        });
      }
      // Soft shoulder rolloff prevents fog + lamp halos + lit rain from blowing out to white.
      const compressed = acc.div(acc.mul(0.72).add(1.0)).min(HEADLIGHT_SCATTER_MAX_RGB);
      rgb.assign(compressed);
      boost.assign(max(compressed.x, max(compressed.y, compressed.z)).min(1.0));
    });
    return vec4(rgb, boost);
  })();
  return { rgb: evalFn.xyz, boost: evalFn.w };
}
