/**
 * World coupling for the WebGPU/TSL modules.
 *
 * Render Lab's modules imported scene constants (`heightAt`, `LAKE`, `WATER_Y`, `PLAZA_TOP`, the stream spline, …)
 * straight from its `world.ts`. In the engine every module that needs to know about the ground, the lake, the plaza,
 * the mud patch or the stream takes a {@link WorldQuery} instead, so the same water / terrain / foliage / lighting code
 * runs over any game's world. The Render Lab demo (`examples/render-lab/world.ts`) builds one with its exact values.
 *
 * Also here: the two render-layer conventions the post chain relies on and `holdShadows`, which every secondary
 * camera pass (depth pre-pass, mirror, probe, volumetric shadow, VSM pages) wraps itself in.
 */
import * as THREE from 'three/webgpu';

/** Layer 1: drawn, but left out of the depth pre-pass (sky, sprites, water). */
export const NO_DEPTH = 1;
/**
 * Transmissive meshes (glass, bubbles): drawn by the main view only, not into the probe's cube faces (whose cameras
 * see layers 0 and 1) or the water's mirror image. The node renderer keeps one screen copy per target for them, and
 * drawing them into those targets as well left stale copies bound ("destroyed texture used in a submit"), which
 * blacked out the water. Shadow cameras follow the main camera's layers, so the glass keeps its shadow.
 */
export const TRANSMISSIVE = 2;
/** The render-layer conventions the GPU pipeline uses (see {@link NO_DEPTH}, {@link TRANSMISSIVE}). */
export const RENDER_LAYERS = { NO_DEPTH, TRANSMISSIVE } as const;

type ShadowNodeLike = { lights?: { shadow?: THREE.LightShadow }[] };
type ShadowLight = THREE.Light & { shadow?: THREE.LightShadow };
/** Per scene (weakly held, so a disposed scene can be collected): its shadow-casting lights and when they were found. */
const lightCache = new WeakMap<THREE.Scene, { at: number; lights: ShadowLight[] }>();
/** The scene's shadow-casting lights, looked up at most once a second. */
function shadowLights(scene: THREE.Scene): ShadowLight[] {
  const now = performance.now();
  let entry = lightCache.get(scene);
  if (!entry) {
    entry = { at: -Infinity, lights: [] };
    lightCache.set(scene, entry);
  }
  if (now - entry.at > 1000) {
    const lights = entry.lights;
    lights.length = 0;
    scene.traverse((o) => { const l = o as ShadowLight; if (l.isLight && l.castShadow && l.shadow) lights.push(l); });
    entry.at = now;
  }
  return entry.lights;
}

/** One `holdShadows` call's saved flags and its undo; pooled, so the per-frame pre-pass allocates nothing. */
class ShadowHold {
  readonly shadows: THREE.LightShadow[] = [];
  readonly auto: boolean[] = [];
  readonly need: boolean[] = [];
  active = false;
  readonly undo = (): void => {
    if (!this.active) return; // a second call is a no-op, as before
    for (let i = 0; i < this.shadows.length; i++) {
      this.shadows[i].autoUpdate = this.auto[i];
      this.shadows[i].needsUpdate = this.need[i];
    }
    this.shadows.length = this.auto.length = this.need.length = 0;
    this.active = false;
    freeHolds.push(this);
  };
  hold(sh: THREE.LightShadow | undefined): void {
    if (!sh) return;
    this.shadows.push(sh);
    this.auto.push(sh.autoUpdate);
    this.need.push(sh.needsUpdate);
    sh.autoUpdate = sh.needsUpdate = false;
  }
}
const freeHolds: ShadowHold[] = [];

/**
 * Every shadow in the scene (CSM cascades included) with its update flags cleared; returns the undo.
 * Wrap every secondary camera pass in it: three r186 re-renders live shadow maps for any `render()` call otherwise.
 * Holds may nest and be undone in any order. Call each undo once and drop it: undos are pooled, so a kept one may
 * belong to a later hold.
 */
export function holdShadows(scene: THREE.Scene): () => void {
  const h = freeHolds.pop() ?? new ShadowHold();
  h.active = true;
  const lights = shadowLights(scene);
  for (let i = 0; i < lights.length; i++) {
    const sh = lights[i].shadow;
    h.hold(sh);
    const cascades = (sh as (THREE.LightShadow & { shadowNode?: ShadowNodeLike }) | undefined)?.shadowNode?.lights;
    if (cascades) for (let j = 0; j < cascades.length; j++) h.hold(cascades[j].shadow);
  }
  return h.undo;
}

/** An undo that does nothing (for a pass that holds no shadows), shared so callers need not allocate one. */
export const NO_SHADOW_HOLD = (): void => {};

// ---------------------------------------------------------------- world description

/** A lake: an ellipse-ish basin centred at (x, z) with radius r (the modules squash z by 0.8 like Render Lab). */
export interface LakeSpec { x: number; z: number; r: number }
/** A flat square plaza centred at the origin: half-size and walking-surface height, m. */
export interface PlazaSpec { half: number; top: number }
/** A deformable mud patch: centre, half-size and surface height, m. */
export interface MudSpec { x: number; z: number; half: number; y: number }
/** A point on the stream centreline spline. */
export interface StreamSample { x: number; z: number; y: number; w: number; tx: number; tz: number; slope: number }
/** Closest distance and interpolated channel metrics at a world (x, z). */
export interface StreamInfo { dist: number; t: number; waterY: number; halfW: number }
/** A stream centreline: control points `[x, z, waterY, halfWidth]` and queries over its Catmull-Rom spline. */
export interface StreamSpline {
  readonly points: readonly (readonly [number, number, number, number])[];
  /** Smoothly sample the centreline at `t ∈ [0, 1]`. */
  sample(t: number): StreamSample;
  /** Closest distance to the (curved) centreline and the channel metrics there. */
  infoAt(x: number, z: number): StreamInfo;
}

/**
 * Everything the GPU modules need to know about the game's world. Pass the same object to every `build*()` call.
 * Defaults (see {@link createWorldQuery}) describe a flat world with no lake, plaza, mud or stream.
 */
export interface WorldQuery {
  /** Ground height at world (x, z), m. Used to place props, bake depth/height maps, carve and cull. */
  heightAt(x: number, z: number): number;
  /** The water surface (lake level), m. */
  waterY: number;
  lake: LakeSpec;
  plaza: PlazaSpec;
  mud: MudSpec;
  stream: StreamSpline;
}

/**
 * Build a Catmull-Rom stream spline from control points `[x, z, waterY, halfWidth]` (at least two).
 * `infoAt` uses a 40-segment pre-sampled polyline so it matches the curved ribbon 1:1 (no straight-chord drift).
 */
export function createStreamSpline(points: readonly (readonly [number, number, number, number])[], fallbackWaterY = 0): StreamSpline {
  if (points.length < 2) return noStream(fallbackWaterY);
  const sample = (t: number): StreamSample => {
    const n = points.length - 1;
    const f = Math.max(0, Math.min(n - 1e-5, t * n));
    const i = Math.floor(f);
    const u = f - i;
    const p = (idx: number) => points[Math.max(0, Math.min(n, idx))];
    const p0 = p(i - 1), p1 = p(i), p2 = p(i + 1), p3 = p(i + 2);
    const cr = (k: number) => {
      const a = p0[k], b = p1[k], c = p2[k], d = p3[k];
      return 0.5 * ((2 * b) + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (-a + 3 * b - 3 * c + d) * u * u * u);
    };
    const dcr = (k: number) => {
      const a = p0[k], b = p1[k], c = p2[k], d = p3[k];
      return 0.5 * ((-a + c) + 2 * (2 * a - 5 * b + 4 * c - d) * u + 3 * (-a + 3 * b - 3 * c + d) * u * u);
    };
    const x = cr(0), z = cr(1), y = cr(2), w = cr(3);
    const dx = dcr(0), dz = dcr(1), dy = dcr(2);
    const len = Math.max(1e-4, Math.hypot(dx, dz));
    return { x, z, y, w, tx: dx / len, tz: dz / len, slope: Math.max(0, -dy / len) };
  };
  const POLY_N = 40;
  const poly = Array.from({ length: POLY_N + 1 }, (_, i) => {
    const t = i / POLY_N;
    const s = sample(t);
    return { x: s.x, z: s.z, y: s.y, w: s.w, t };
  });
  const infoAt = (x: number, z: number): StreamInfo => {
    let bestD2 = 1e9;
    let bestT = 0;
    let bestY = fallbackWaterY;
    let bestW = 2;
    for (let i = 0; i < POLY_N; i++) {
      const a = poly[i], b = poly[i + 1];
      const abx = b.x - a.x, abz = b.z - a.z;
      const len2 = abx * abx + abz * abz;
      const u = Math.max(0, Math.min(1, ((x - a.x) * abx + (z - a.z) * abz) / len2));
      const px = a.x + abx * u, pz = a.z + abz * u;
      const d2 = (x - px) * (x - px) + (z - pz) * (z - pz);
      if (d2 < bestD2) {
        bestD2 = d2;
        bestT = a.t + (b.t - a.t) * u;
        bestY = a.y + (b.y - a.y) * u;
        bestW = a.w + (b.w - a.w) * u;
      }
    }
    return { dist: Math.sqrt(bestD2), t: bestT, waterY: bestY, halfW: bestW };
  };
  return { points, sample, infoAt };
}

/** A stream that is nowhere: `infoAt` is always infinitely far away. */
export function noStream(waterY = 0): StreamSpline {
  const far: StreamInfo = { dist: Infinity, t: 0, waterY, halfW: 0 };
  return {
    points: [],
    sample: () => ({ x: 0, z: 0, y: waterY, w: 0, tx: 1, tz: 0, slope: 0 }),
    infoAt: () => ({ ...far }),
  };
}

/** Options for {@link createWorldQuery}: any omitted field falls back to a flat, empty world. */
export interface WorldQueryOptions {
  heightAt?: (x: number, z: number) => number;
  waterY?: number;
  lake?: LakeSpec;
  plaza?: PlazaSpec;
  mud?: MudSpec;
  /** Control points `[x, z, waterY, halfWidth]`, or a ready spline. */
  stream?: readonly (readonly [number, number, number, number])[] | StreamSpline;
}

/**
 * Make a {@link WorldQuery}. Defaults: flat ground at y = 0, water at -1 m, a zero-radius lake far away, a zero-size
 * plaza at the origin, no mud and no stream — i.e. every module degrades to "open terrain" behaviour.
 */
export function createWorldQuery(opts: WorldQueryOptions = {}): WorldQuery {
  const waterY = opts.waterY ?? -1;
  const stream = opts.stream === undefined ? noStream(waterY)
    : 'infoAt' in opts.stream ? opts.stream : createStreamSpline(opts.stream, waterY);
  return {
    heightAt: opts.heightAt ?? (() => 0),
    waterY,
    lake: opts.lake ?? { x: 0, z: 1e6, r: 0 },
    plaza: opts.plaza ?? { half: 0, top: 0 },
    mud: opts.mud ?? { x: 1e6, z: 1e6, half: 0, y: 0 },
    stream,
  };
}
