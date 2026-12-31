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
  // Fades cleanly before reaching the patch (<= 18 m) and melts into horizon fog (135..250 m).
  const distFade = ss(18, 52, dist) * (1 - ss(135, 250, dist));
  const ndv = clamp01(dy / Math.max(dist, 0.01));
  const grazing = 1 - ss(0.032, 0.21, ndv);
  const wave = 0.74 + 0.26 * Math.sin(input.worldX * 0.21 + input.time * 3.1 + Math.sin(input.worldZ * 0.16 - input.time * 2.3) * 1.4);
  return clamp01(input.heat * upFace * lowCam * distFade * grazing * wave) * 0.85;
}

export interface RoadShimmerUniforms {
  readonly uHeat: ReturnType<typeof uniform<'float'>>;
  readonly uTime: ReturnType<typeof uniform<'float'>>;
  readonly uSkyHorizon: ReturnType<typeof uniform<'vec3'>>;
  /** Helper to update from sky/weather each frame without allocations. */
  update(seconds: number, heat: number, skyR?: number, skyG?: number, skyB?: number): void;
}

export function createRoadShimmerUniforms(): RoadShimmerUniforms {
  const uHeat = uniform(0);
  const uTime = uniform(0);
  const uSkyHorizon = uniform(new THREE.Vector3(0.68, 0.76, 0.88));
  return {
    uHeat,
    uTime,
    uSkyHorizon,
    update(seconds: number, heat: number, skyR?: number, skyG?: number, skyB?: number) {
      uTime.value = seconds;
      uHeat.value = clamp01(heat);
      if (skyR !== undefined && skyG !== undefined && skyB !== undefined) {
        uSkyHorizon.value.set(skyR, skyG, skyB);
      }
    },
  };
}

/**
 * ALU-only TSL hot road shimmer factor & mirage tint. Guarded behind `If(u.uHeat > 0.001)` so night, rain, snow,
 * wet streets, and disabled states pay zero wave math. Zero texture fetches, zero copies, zero extra passes.
 */
export function hotRoadShimmerNode(
  worldPos: N,
  camPos: N,
  u: { uHeat: N; uTime: N; uSkyHorizon: N },
  options: { normalY?: N; skyColor?: N; strength?: number } = {},
): { amount: N; color: N } {
  const strength = options.strength ?? 0.85;
  const amount = Fn(() => {
    const out = float(0).toVar('hrsAmt');
    If(u.uHeat.greaterThan(0.001), () => {
      const toCam = camPos.sub(worldPos);
      const dist = length(toCam);
      const camH = abs(toCam.y);
      const lowCam = float(1).sub(smoothstep(6.0, 22.0, camH));
      const distFade = smoothstep(18.0, 52.0, dist).mul(float(1).sub(smoothstep(135.0, 250.0, dist)));
      const ndv = clamp(toCam.y.div(max(dist, 0.01)), 0.0, 1.0);
      const grazing = float(1).sub(smoothstep(0.032, 0.21, ndv));
      const upFace = options.normalY ? smoothstep(0.7, 0.96, options.normalY) : float(1);
      const wave = sin(worldPos.x.mul(0.21).add(u.uTime.mul(3.1)).add(sin(worldPos.z.mul(0.16).sub(u.uTime.mul(2.3))).mul(1.4)))
        .mul(0.26)
        .add(0.74);
      out.assign(clamp(u.uHeat.mul(upFace).mul(lowCam).mul(distFade).mul(grazing).mul(wave), 0.0, 1.0).mul(strength));
    });
    return out;
  })();
  const sky = options.skyColor ?? u.uSkyHorizon;
  // Slightly warmer bright slice of low horizon sky, evoking heated asphalt refraction.
  const color = vec3(sky).mul(vec3(1.06, 1.03, 0.98));
  return { amount, color };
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
): { rgb: N; boost: N } {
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
          const toPt = worldPos.sub(pr.xyz);
          const dist = max(length(toPt), 0.05);
          const dirToPt = toPt.div(dist);
          const align = dot(dirToPt, normalize(dc.xyz));
          const ang = smoothstep(dc.w, dc.w.add(0.16).min(0.999), align);
          const normD = clamp(dist.mul(pr.w), 0.0, 1.0);
          const att = float(1).sub(normD);
          const nearFade = smoothstep(0.35, 1.8, dist);
          const w = ang.mul(att).mul(att).mul(nearFade).mul(cg.w).mul(u.uGain);
          acc.addAssign(cg.xyz.mul(w));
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
