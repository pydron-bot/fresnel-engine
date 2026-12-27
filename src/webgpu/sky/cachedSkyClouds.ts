/**
 * Strip-renewed 3D volumetric sky panorama (`CachedSkyClouds`) — WebGPU only.
 *
 * Design:
 *  - Deliberately NOT re-exported from `src/webgpu/index.ts` so WebGL 2 and phone entrypoints never import or load it.
 *    Callers gate loading behind a dynamic `import()` when running on WebGPU desktop tiers.
 *  - Reuses the engine's own `CloudSystem` density, cirrus, baked 64³/32³ noise volumes, weather map, and cirrus
 *    texture through an isolated snapshot `CloudUniforms` block (`copyCloudUniforms`). Camera position, clock, sun,
 *    wind, lightning, and weather stay strictly frozen for the entire length of one sky picture, so strips always meet
 *    with zero tearing or seams — even while the world clock runs 60× faster or the camera turns rapidly.
 *  - Uses a triple-buffered ring of tiny `RGBA16F` equirectangular-azimuth × warped-elevation sky targets
 *    (`rtPrev`, `rtCurr`, `rtBuild`): while `rtBuild` renders one horizontal strip per frame, the display dome blends
 *    the two completed pictures `mix(rtPrev, rtCurr, blend)`. When `rtBuild` completes, `(rtPrev, rtCurr, rtBuild)`
 *    rotates to `(rtCurr, rtBuild, rtPrev)` and `blend` resets to `0`, making every transition C⁰ continuous.
 *  - Most rows go to the lowest 25° of sky where a driver looks, via the smooth rational warp
 *    `el(v) = (π/2) · v / (k − (k − 1)·v)` (default `k = 4.5` → ~63.3% of rows inside 0°–25°).
 *  - Weather, another day's heaps and another town come in with the next pictures; after a jump (an hour set by hand,
 *    another place) a few strips a frame are drawn until the new sky is there. No frame in play carries a whole picture.
 *  - The clouds' shadows on the ground come from the same clouds at the time of the picture on screen (`updateShadow`).
 *  - Strip heights can be weighted (`balanceStrips = true`) so long horizon rays take fewer rows per frame and steep
 *    zenith rays take more, keeping worst-strip GPU time tight and predictable.
 */
import * as THREE from 'three/webgpu';
import {
  abs, acos, asin, atan, Break, clamp, cos, dot, exp, float, floor, Fn, fract, If, length, Loop, max, min, mix,
  normalize, positionLocal, pow, screenUV, select, sin, smoothstep, sqrt, texture, texture3DLevel as TSL_texture3DLevel, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import {
  cirrusDistance, CLOUD_R_EARTH, CLOUD_WIND_DIR, copyCloudUniforms, createCloudLayers, createCloudUniforms, hgPhase,
  makeCloudFieldSamplers, raySphere, tslRemap, type CloudLayer, type CloudSystem, type CloudUniforms,
} from './clouds';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface FairWeatherHeapOptions {
  /** World tile span (m) of the discrete heap map. */
  weatherScale?: number;
  /** How many great heaps of several towers, middling ones and small torn scraps lie in a tile. */
  heroes?: number;
  mids?: number;
  scraps?: number;
  /** Macro 3D shape volume tile (m) for sculpting domes inside each heap. */
  shapeScale?: number;
  /** Medium cauliflower detail scale (m). */
  detailScale1?: number;
  /** Fine rim cauliflower detail scale (m). */
  detailScale2?: number;
  /** Deterministic layout seed (default `1337`). */
  seed?: number;
}

export interface CachedSkyOptions {
  /** Panorama width (azimuth texels, default `1024`). */
  width?: number;
  /** Panorama height (elevation texels, default `256`). */
  height?: number;
  /** Number of horizontal strips per full sky picture (default `24`). */
  strips?: number;
  /** Weight strip row counts by ray path length so horizon strips cost ~the same as zenith strips (default `true`). */
  balanceStrips?: boolean;
  /** Rational elevation warp factor `k` (`el = (π/2)·v/(k − (k−1)·v)`; default `4.5` → 63.3% rows in 0°–25°). */
  warpK?: number;
  /** Max march steps through the low cumulus/Cb deck per sky texel (default `36`). */
  lowSteps?: number;
  /** Max march steps through the mid alto deck per sky texel (default `18`). */
  midSteps?: number;
  /** Sunward optical-depth cone taps per lit sample in the low deck (default `4`). */
  lightTaps?: number;
  /** Display dome radius, m (inside `camera.far`, beyond distant terrain; default `45000`). */
  radius?: number;
  /** Optional discrete fair-weather cumulus heap field blended via {@link CachedSkyClouds.setHeapMix}. */
  fairWeatherHeaps?: boolean | FairWeatherHeapOptions;
}

export interface StripRange {
  /** First row (0 = horizon). */
  y0: number;
  /** Number of rows in this strip. */
  rows: number;
}

export interface CachedSkyDisplayedState {
  /** Effective blended simulation time of the clouds currently visible on screen (s). */
  time: number;
  /** Effective blended world camera position used for the visible sky pictures. */
  camPos: THREE.Vector3;
  /** Effective blended sun direction used for the visible sky pictures. */
  sunDir: THREE.Vector3;
  /** Seconds the displayed clouds trail `liveTime` (positive when live clock is advancing). */
  lagSimSeconds: number;
  /** Approximate horizontal cloud drift difference (m) between displayed sky and live `shadowRT`. */
  shadowDriftErrorMeters: number;
  /** Whether a whole picture was drawn in the last frame (the first one, or after `invalidate()`). */
  wasCut: boolean;
}

export const DEFAULT_FAIR_WEATHER_HEAP_OPTIONS: Required<FairWeatherHeapOptions> = {
  weatherScale: 17000,
  heroes: 9,
  mids: 24,
  scraps: 44,
  shapeScale: 1950,
  detailScale1: 560,
  detailScale2: 240,
  seed: 1337,
};

export const DEFAULT_CACHED_SKY_OPTIONS: Required<Omit<CachedSkyOptions, 'fairWeatherHeaps'>> = {
  width: 1024,
  height: 256,
  strips: 24,
  balanceStrips: true,
  warpK: 4.5,
  lowSteps: 36,
  midSteps: 18,
  lightTaps: 4,
  radius: 45000,
};

function heapHash2(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1274126177);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function heapTileNoise(u: number, v: number, p: number, seed: number): number {
  const gx = u * p, gy = v * p;
  const x0 = Math.floor(gx), y0 = Math.floor(gy);
  const fx = gx - x0, fy = gy - y0;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const wx0 = ((x0 % p) + p) % p, wx1 = (wx0 + 1) % p;
  const wy0 = ((y0 % p) + p) % p, wy1 = (wy0 + 1) % p;
  const a = heapHash2(wx0, wy0, seed), b = heapHash2(wx1, wy0, seed);
  const c = heapHash2(wx0, wy1, seed), d = heapHash2(wx1, wy1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function heapTileFbm(u: number, v: number, baseP: number, seed: number): number {
  let sum = 0, amp = 0.5, norm = 0, p = baseP;
  for (let o = 0; o < 3; o++) {
    sum += amp * heapTileNoise(u, v, p, seed + o * 31);
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return sum / norm;
}

interface HeapLobe { x: number; y: number; r: number; h: number; rank: number; d: number; cluster: number }

/**
 * Bake a tileable `256²` RGBA8 discrete cumulus-heap weather map with true hierarchical organic variety:
 * - Hero multi-tower complexes (`r = 0.044–0.059`, 4–6 asymmetric turrets), mid clusters (`0.022–0.033`, loosely
 *   grouped so some nearly touch), and small torn scraps (`0.009–0.015`): enough of them that some stand in every
 *   direction, about a quarter of the sky.
 * - Size ratio ~`1 : 5.5` with zero grid rows; channel `B` stores each lobe's `dayRank` so `setHeapDayCover`
 *   cleanly varies days from nearly clear (a few hero heaps) to full fair-weather cumulus skies with zero re-bake.
 */
export function bakeCumulusHeapMap(opts: FairWeatherHeapOptions = {}): THREE.DataTexture {
  const cfg = { ...DEFAULT_FAIR_WEATHER_HEAP_OPTIONS, ...opts };
  const S = 256;
  const seed = cfg.seed;
  let rng = (seed * 1664525 + 1013904223) >>> 0;
  const rand = (): number => {
    rng = (Math.imul(rng ^ (rng >>> 15), 2246822519) + 3266489917) >>> 0;
    return rng / 4294967296;
  };
  const wrapDist = (ax: number, ay: number, bx: number, by: number): number => {
    let dx = bx - ax; dx -= Math.round(dx);
    let dy = by - ay; dy -= Math.round(dy);
    return Math.hypot(dx, dy);
  };

  interface Cluster { x: number; y: number; r: number; h: number; rank: number; d: number; tier: 0 | 1 | 2; id: number }
  const clusters: Cluster[] = [];
  let nextId = 0;

  // 1. Hero cumulus complexes: grouped unevenly so some nearly touch with wide open blue lanes.
  const heroCount = cfg.heroes;
  for (let i = 0; i < heroCount; i++) {
    const r = 0.044 + rand() * 0.015;
    let x = rand(), y = rand();
    for (let tries = 0; tries < 40; tries++) {
      let tx: number, ty: number;
      if ((i === 2 || i === 4) && clusters.length > 0) {
        // Pair two heroes near an existing hero to form natural cloud streets / groups & leave bigger blue gaps.
        const anchor = clusters[i === 2 ? 0 : 1];
        const ang = rand() * Math.PI * 2;
        const dist = (anchor.r + r) * (0.94 + rand() * 0.36);
        tx = (anchor.x + Math.cos(ang) * dist + 1) % 1;
        ty = (anchor.y + Math.sin(ang) * dist + 1) % 1;
      } else {
        tx = rand(); ty = rand();
      }
      const minGap = (i === 2 || i === 4) ? 0.88 : 1.75;
      if (clusters.every((c) => wrapDist(tx, ty, c.x, c.y) > (r + c.r) * minGap)) {
        x = tx; y = ty; break;
      }
    }
    const h = 0.86 + rand() * 0.14;
    const rank = i === 0 ? 1.0 : (0.76 + rand() * 0.22);
    clusters.push({ x, y, r, h, rank: Math.min(1, rank), d: 0.94 + rand() * 0.06, tier: 0, id: nextId++ });
  }

  // 2. Mid-size cumulus clusters: clustered tightly beside hero groups or drifting solo in wide blue.
  const midCount = cfg.mids;
  for (let i = 0; i < midCount; i++) {
    const r = 0.022 + rand() * 0.011;
    let x = rand(), y = rand();
    for (let tries = 0; tries < 32; tries++) {
      let tx: number, ty: number;
      if (i % 3 !== 0 && clusters.length > 0) {
        const anchor = clusters[Math.floor(rand() * heroCount)];
        const ang = rand() * Math.PI * 2;
        const dist = (anchor.r + r) * (0.90 + rand() * 0.65);
        tx = (anchor.x + Math.cos(ang) * dist + 1) % 1;
        ty = (anchor.y + Math.sin(ang) * dist + 1) % 1;
      } else {
        tx = rand(); ty = rand();
      }
      if (clusters.every((c) => wrapDist(tx, ty, c.x, c.y) > (r + c.r) * 0.86)) {
        x = tx; y = ty; break;
      }
    }
    const h = 0.48 + rand() * 0.24;
    clusters.push({ x, y, r, h, rank: 0.40 + rand() * 0.36, d: 0.86 + rand() * 0.10, tier: 1, id: nextId++ });
  }

  // 3. Small torn cumulus humilis & fractus scraps: ~1:5.5 smaller than heroes, low ragged wisps.
  const scrapCount = cfg.scraps;
  for (let i = 0; i < scrapCount; i++) {
    const r = 0.009 + rand() * 0.006;
    let x = rand(), y = rand();
    if (rand() < 0.72 && clusters.length > 0) {
      const anchor = clusters[Math.floor(rand() * (heroCount + midCount))];
      const ang = rand() * Math.PI * 2;
      const dist = (anchor.r + r) * (0.85 + rand() * 1.45);
      x = (anchor.x + Math.cos(ang) * dist + 1) % 1;
      y = (anchor.y + Math.sin(ang) * dist + 1) % 1;
    }
    const h = 0.16 + rand() * 0.12;
    clusters.push({ x, y, r, h, rank: 0.08 + rand() * 0.32, d: 0.56 + rand() * 0.18, tier: 2, id: nextId++ });
  }

  // 4. Expand each cluster into asymmetric multi-tower cumulus complexes (broad wide base, bold stepped turrets).
  const lobes: HeapLobe[] = [];
  for (const c of clusters) {
    lobes.push({ x: c.x, y: c.y, r: c.r, h: c.tier === 0 ? c.h * 0.82 : c.h, rank: c.rank, d: c.d, cluster: c.id });
    const count = c.tier === 0 ? (4 + Math.floor(rand() * 2)) : c.tier === 1 ? (2 + Math.floor(rand() * 2)) : (rand() < 0.45 ? 1 : 0);
    const baseAng = rand() * Math.PI * 2;
    for (let k = 0; k < count; k++) {
      const ang = baseAng + (k * Math.PI * 2) / Math.max(1, count) + (rand() - 0.5) * 1.15;
      const isPeak = c.tier === 0 && k < 2;
      const off = c.r * (isPeak ? (0.24 + rand() * 0.30) : c.tier === 0 ? (0.48 + rand() * 0.36) : (0.34 + rand() * 0.38));
      const lx = (c.x + Math.cos(ang) * off + 1) % 1;
      const ly = (c.y + Math.sin(ang) * off + 1) % 1;
      const lr = c.r * (isPeak ? (0.50 + rand() * 0.18) : c.tier === 0 ? (0.42 + rand() * 0.24) : (0.42 + rand() * 0.24));
      const lh = isPeak ? c.h * (k === 0 ? 1.0 : (0.78 + rand() * 0.16)) : c.h * (0.46 + rand() * 0.32);
      lobes.push({ x: lx, y: ly, r: lr, h: lh, rank: c.rank, d: c.d * (isPeak ? 1.0 : 0.94), cluster: c.id });
    }
  }

  const data = new Uint8Array(S * S * 4);
  let idx = 0;
  for (let py = 0; py < S; py++) {
    const v = (py + 0.5) / S;
    for (let px = 0; px < S; px++) {
      const u = (px + 0.5) / S;
      // Stronger multi-scale domain warp breaks circular disc edges into organic ragged cumulus footprints.
      const wx = (heapTileFbm(u, v, 5, seed + 223) - 0.5) * 0.042 + (heapTileFbm(u, v, 11, seed + 307) - 0.5) * 0.015;
      const wy = (heapTileFbm(u + 0.37, v + 0.61, 5, seed + 257) - 0.5) * 0.042 + (heapTileFbm(u + 0.19, v + 0.73, 11, seed + 331) - 0.5) * 0.015;
      const wu = u + wx;
      const wv = v + wy;

      let bestCov = 0;
      let bestH = 0;
      let bestRank = 0;
      let bestDens = 0;
      for (let i = 0; i < lobes.length; i++) {
        const l = lobes[i];
        let dx = wu - l.x; dx -= Math.round(dx);
        let dy = wv - l.y; dy -= Math.round(dy);
        const reach = l.r * 1.15;
        if (Math.abs(dx) > reach || Math.abs(dy) > reach) continue;
        const dNorm = Math.hypot(dx, dy) / l.r;
        if (dNorm >= 1) continue;
        const t = Math.min(1, Math.max(0, (1 - dNorm) / 0.62));
        const cov = t * t * (3 - 2 * t);
        // Heaped multi-turret dome profile (tall full-bodied crowns without saucer rims or vertical cookie walls).
        const dome = l.h * (0.34 + 0.66 * Math.pow(Math.max(0, 1 - dNorm * dNorm), 0.62));
        if (cov > bestCov) {
          bestCov = cov;
          bestDens = l.d;
        }
        if (dome * Math.max(cov, 0.35) > bestH) {
          bestH = dome;
          bestRank = l.rank;
        }
      }
      data[idx++] = Math.round(Math.min(1, bestCov) * 255);
      data[idx++] = Math.round(Math.min(1, bestH) * 255);
      data[idx++] = Math.round(Math.min(1, bestRank) * 255);
      data[idx++] = Math.round(Math.min(1, bestDens) * 255);
    }
  }
  const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  tex.name = 'cachedSky: cumulus heap map';
  return tex;
}

const HALF_PI = Math.PI * 0.5;
const TWO_PI = Math.PI * 2;
const INV_TWO_PI = 1 / TWO_PI;

/** Smooth C^∞ rational warp mapping normalized row `v ∈ [0, 1]` → elevation `el ∈ [0, π/2]` (rad). */
export function skyElevationFromV(v: number, k = DEFAULT_CACHED_SKY_OPTIONS.warpK): number {
  const c = Math.max(0, Math.min(1, v));
  return HALF_PI * (c / (k - (k - 1) * c));
}

/** Exact analytical inverse of {@link skyElevationFromV}: elevation `el ∈ [0, π/2]` → normalized row `v ∈ [0, 1]`. */
export function skyVFromElevation(el: number, k = DEFAULT_CACHED_SKY_OPTIONS.warpK): number {
  const u = Math.max(0, Math.min(1, el / HALF_PI));
  return (k * u) / (1 + (k - 1) * u);
}

/** Share of panorama rows lying in `[0°, deg]` for warp factor `k`. */
export function fractionOfRowsBelowDeg(deg: number, k = DEFAULT_CACHED_SKY_OPTIONS.warpK): number {
  return skyVFromElevation((deg * Math.PI) / 180, k);
}

/**
 * Partition `height` rows into `stripCount` contiguous strips covering `[0, height)` with zero gaps or overlaps.
 * When `balanceStrips` is true, weight per row decreases with elevation so long grazing horizon rays get fewer rows
 * and short overhead rays get more, smoothing worst-strip GPU spikes.
 */
export function buildStripRanges(
  height: number,
  stripCount: number,
  balanceStrips = true,
  warpK = DEFAULT_CACHED_SKY_OPTIONS.warpK,
): StripRange[] {
  const n = Math.max(1, Math.min(height, Math.round(stripCount)));
  if (!balanceStrips) {
    const out: StripRange[] = [];
    let y0 = 0;
    for (let i = 0; i < n; i++) {
      const y1 = Math.round(((i + 1) * height) / n);
      out.push({ y0, rows: Math.max(1, y1 - y0) });
      y0 = y1;
    }
    // Guarantee exact coverage
    let total = 0;
    for (const r of out) total += r.rows;
    if (total !== height) out[out.length - 1].rows += height - total;
    return out;
  }

  // Approximate relative ray work per row: horizon rays traverse ~26 km through the curved shell while zenith rays
  // traverse ~2.5 km (clamped smoothly so top strips stay sensible).
  const weights = new Float64Array(height);
  let sumW = 0;
  for (let row = 0; row < height; row++) {
    const v = height > 1 ? row / (height - 1) : 0;
    const el = skyElevationFromV(v, warpK);
    const sinEl = Math.sin(el);
    const work = 1 + 2.8 / (sinEl + 0.14);
    weights[row] = work;
    sumW += work;
  }

  const out: StripRange[] = [];
  let row = 0;
  let acc = 0;
  for (let s = 0; s < n; s++) {
    const remainingStrips = n - s;
    const target = ((s + 1) * sumW) / n;
    const y0 = row;
    if (s === n - 1) {
      row = height;
    } else {
      const maxEnd = height - (remainingStrips - 1);
      while (row < maxEnd && (row === y0 || acc + weights[row] * 0.5 < target)) {
        acc += weights[row];
        row++;
      }
    }
    out.push({ y0, rows: row - y0 });
  }
  return out;
}

/** The shadows' map: texels a side, and metres (from above, and on the way into fog, nothing past it is seen). */
const SHADOW_RES = 256;
const SHADOW_SPAN = 1800;
/** It is drawn every so many frames. */
const SHADOW_FRAMES = 10;
/** Strips a frame after a jump. */
const RUSH_STRIPS = 3;
/** Frames a strip while heaps that lie elsewhere (another day, another town) fade in: three seconds at 60 a second. */
const LAYOUT_FADE = 8;

/** The discrete heaps' uniforms: their share against the continuous deck, how the map lies (`rot`: cos, sin), and the day's cover. */
const heapUniforms = () => ({ mix: uniform(0), offset: uniform(new THREE.Vector2()), rot: uniform(new THREE.Vector2(1, 0)), dayCover: uniform(1) });
type HeapUniforms = ReturnType<typeof heapUniforms>;

const stripQuad = new THREE.QuadMesh(new THREE.NodeMaterial());
let savedState = undefined as unknown as THREE.RendererUtils.RendererState;

export class CachedSkyClouds {
  readonly mesh: THREE.Mesh;
  readonly width: number;
  readonly height: number;
  readonly stripCount: number;
  readonly warpK: number;
  readonly balanceStrips: boolean;
  readonly lowSteps: number;
  readonly midSteps: number;
  readonly lightTaps: number;
  readonly stripRanges: readonly StripRange[];
  /** What it holds of the GPU's memory: three `RGBA16F` pictures, the shadow map and the heap map (bytes). */
  readonly memoryBytes: number;

  /** Elapsed ms of the initial shader compile / first full build (set on first render). */
  compileMs = 0;
  /** Number of completed full sky pictures since creation or last reset. */
  completedPictures = 0;
  /** Wall seconds taken to complete the most recent full sky picture (0 until picture #2). */
  lastCycleSeconds = 0;
  /** Was a whole picture drawn in the last frame (the first one, or after {@link invalidate})? */
  lastWasCut = false;

  private readonly rts: [THREE.RenderTarget, THREE.RenderTarget, THREE.RenderTarget];
  /** Indices into `rts`: `prevIdx` and `currIdx` are always finished pictures; `buildIdx` receives one strip/frame. */
  private prevIdx = 0;
  private currIdx = 1;
  private buildIdx = 2;

  private readonly snapU = createCloudUniforms();
  private readonly snapCamPos = uniform(new THREE.Vector3());
  private readonly layers: readonly [CloudLayer, CloudLayer];
  private readonly heapCfg: Required<FairWeatherHeapOptions> | null;
  private readonly heapTex: THREE.DataTexture | null;
  /** The heaps as the picture under way has them, and as they are now (for the shadows on the ground). */
  private readonly snapHeap = heapUniforms();
  private readonly liveHeap = heapUniforms();
  private readonly uOvercastFast = uniform(0); // 1 in closed storm sky -> fewer march steps
  private liveUpdateStride = 1;
  private liveOvercastFast = 0;
  private strideCounter = 0;
  /** Pictures still to be drawn at {@link RUSH_STRIPS} a frame, after a jump. */
  private rush = 0;
  /** Frames a strip while a picture with its heaps elsewhere fades in: {@link LAYOUT_FADE}, else 1. */
  private slowFade = 1;
  private readonly stripMat = new THREE.NodeMaterial();
  private readonly displayMat = new THREE.MeshBasicNodeMaterial();
  private readonly texPrevNode: N;
  private readonly texCurrNode: N;
  private readonly uBlend = uniform(1);

  private stripIdx = 0;
  private initialized = false;
  private cycleStartMs = 0;

  // Snapshot metadata for `prev`, `curr`, and `build` pictures (what is on screen, and jumps).
  private readonly metaTime = [0, 0, 0];
  private readonly metaCam = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  private readonly metaSun = [new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 1, 0)];
  private readonly metaNight = [0, 0, 0];
  private readonly metaHeapMix = [0, 0, 0];
  private readonly metaHeapKey = ['', '', ''];
  private readonly outCamPos = new THREE.Vector3();
  private readonly outSunDir = new THREE.Vector3(0, 1, 0);

  // The clouds' shadows on the ground: the picture's own clouds, looked up along the light.
  private readonly shadowRt: THREE.RenderTarget;
  private readonly shadowMat = new THREE.NodeMaterial();
  private readonly shadowU = createCloudUniforms();
  private readonly shadowLight = uniform(new THREE.Vector3(0, 1, 0));
  /** Its middle when it was drawn, and now: between two drawings the shadows drift on with the clouds. */
  private readonly shadowDrawnAt = uniform(new THREE.Vector2());
  private readonly shadowCentre = new THREE.Vector2();
  /** The clouds' time in it (NaN: not drawn yet). */
  private shadowTime = Number.NaN;
  private shadowAge = 0;

  constructor(private clouds: CloudSystem, opts: CachedSkyOptions = {}) {
    const cfg = { ...DEFAULT_CACHED_SKY_OPTIONS, ...opts };
    this.width = cfg.width;
    this.height = cfg.height;
    this.stripCount = Math.max(1, Math.min(this.height, Math.round(cfg.strips)));
    this.warpK = cfg.warpK;
    this.balanceStrips = cfg.balanceStrips;
    this.lowSteps = cfg.lowSteps;
    this.midSteps = cfg.midSteps;
    this.lightTaps = cfg.lightTaps;
    this.heapCfg = opts.fairWeatherHeaps
      ? { ...DEFAULT_FAIR_WEATHER_HEAP_OPTIONS, ...(typeof opts.fairWeatherHeaps === 'object' ? opts.fairWeatherHeaps : {}) }
      : null;
    this.heapTex = this.heapCfg ? bakeCumulusHeapMap(this.heapCfg) : null;
    this.stripRanges = buildStripRanges(this.height, this.stripCount, this.balanceStrips, this.warpK);
    this.memoryBytes = 3 * this.width * this.height * 8 + SHADOW_RES * SHADOW_RES * 4 + (this.heapTex ? 256 * 256 * 4 : 0);

    const makeRt = (name: string): THREE.RenderTarget => {
      const rt = new THREE.RenderTarget(this.width, this.height, {
        type: THREE.HalfFloatType,
        depthBuffer: false,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
      });
      rt.texture.wrapS = THREE.RepeatWrapping;
      rt.texture.wrapT = THREE.ClampToEdgeWrapping;
      rt.texture.generateMipmaps = false;
      rt.texture.name = name;
      return rt;
    };
    this.rts = [
      makeRt('cachedSky: panorama A'),
      makeRt('cachedSky: panorama B'),
      makeRt('cachedSky: panorama C'),
    ];
    this.shadowRt = new THREE.RenderTarget(SHADOW_RES, SHADOW_RES, {
      type: THREE.UnsignedByteType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
    });
    this.shadowRt.texture.generateMipmaps = false;
    this.shadowRt.texture.name = 'cachedSky: shadows on the ground';
    this.layers = createCloudLayers(this.snapU);
    this.texPrevNode = texture(this.rts[this.prevIdx].texture);
    this.texCurrNode = texture(this.rts[this.currIdx].texture);

    this.buildStripMaterial();
    this.buildShadowMaterial();
    this.buildDisplayMaterial(cfg.radius);
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(cfg.radius, 48, 24), this.displayMat);
    this.mesh.name = 'cached-sky-clouds';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -900; // First transparent object: behind rain/glass/water, occluded by opaque terrain/buildings.
  }

  get currentStrip(): number { return this.stripIdx; }
  get blend(): number { return this.uBlend.value; }

  /** Current triple-buffered finished panorama pair and crossfade weight (for inline sky/water/paint/puddle compositing). */
  getPanoramaTextures(): { prev: THREE.Texture; curr: THREE.Texture; blend: number; warpK: number; width: number; height: number } {
    return {
      // (As the dome has them: right after a whole picture both are that one, and the ring's `prev` is still empty.)
      prev: this.texPrevNode.value,
      curr: this.texCurrNode.value,
      blend: this.uBlend.value,
      warpK: this.warpK,
      width: this.width,
      height: this.height,
    };
  }

  /** Repoint the uniform source to a new world's `CloudSystem` (shares the same baked noise volumes; zero shader recompile). */
  setCloudSource(clouds: CloudSystem): void {
    this.clouds = clouds;
  }

  /** Shift cached world camera coordinates by `(dx, dz)` during a seamless town crossing (or it looks like a jump). */
  shiftOrigin(dx: number, dz: number): void {
    for (let i = 0; i < 3; i++) {
      this.metaCam[i].x += dx;
      this.metaCam[i].z += dz;
    }
    this.snapCamPos.value.x += dx;
    this.snapCamPos.value.z += dz;
    this.shadowDrawnAt.value.x += dx;
    this.shadowDrawnAt.value.y += dz;
  }

  /** Blend weight `[0, 1]` between `CloudSystem`'s continent weather map (`0`) and discrete fair-weather cumulus heaps (`1`). */
  setHeapMix(mix: number): void {
    this.liveHeap.mix.value = Math.max(0, Math.min(1, mix));
  }

  /** Rotate and shift the discrete cumulus heap map (e.g. per town and per day so every town gets a distinct sky). */
  setHeapTransform(offsetX: number, offsetZ: number, angleRad: number): void {
    this.liveHeap.offset.value.set(offsetX, offsetZ);
    this.liveHeap.rot.value.set(Math.cos(angleRad), Math.sin(angleRad));
  }

  /** Scale how many discrete heaps appear on a given day (`0.25` nearly clear .. `1.0` many heaps & scraps). */
  setHeapDayCover(cover: number): void {
    this.liveHeap.dayCover.value = Math.max(0.15, Math.min(1, cover));
  }

  /**
   * Pace strip renewals (`1` = every frame, `3` = one strip every 3 frames; more where the sky is only seen mirrored)
   * and optionally enable the closed-sky fast march path (`overcastFast = true` caps low/mid steps and sun taps for
   * brooding storm overcast).
   */
  setPacing(stride: number, overcastFast: boolean): void {
    this.liveUpdateStride = Math.max(1, Math.round(stride));
    this.liveOvercastFast = overcastFast ? 1 : 0;
  }

  /** Density of either deck over the uniforms `u`: `CloudSystem`'s own field, with the heaps in the low deck. */
  private cloudField(u: CloudUniforms, layers: readonly [CloudLayer, CloudLayer], heap: HeapUniforms): Pick<ReturnType<typeof makeCloudFieldSamplers>, 'sampleLayerDensity' | 'sampleCirrus'> {
    const { shapeTex, detailTex, weatherTex, cirrusTex } = this.clouds;
    const { sampleLayerDensity: baseLayerDensity, sampleCirrus } = makeCloudFieldSamplers(u, layers, shapeTex, detailTex, weatherTex, cirrusTex);
    const { heapCfg } = this;
    const heapTexNode = this.heapTex ? texture(this.heapTex) : null;

    const sampleHeapDensity = (p: N, withDetail: boolean, dist: N | undefined, L: CloudLayer): N => {
      if (!heapCfg || !heapTexNode) return baseLayerDensity(p, withDetail, dist, L);
      return Fn(() => {
        const radial = length(vec3(p.x, p.y.add(CLOUD_R_EARTH), p.z)).sub(CLOUD_R_EARTH);
        const T = max(L.T, float(300.0));
        const hm = radial.sub(L.base).toVar();
        const h = clamp(hm.div(T), 0, 1).toVar();
        const out = float(0).toVar();
        const drift = u.time.mul(u.wind.mul(16.0).add(5.0));
        const windDir = vec2(0.82, 0.57);
        const skew = windDir.mul(min(h, float(1.0)).mul(260.0));
        const wPosRaw = p.xz.add(skew).sub(windDir.mul(drift));
        const rx = wPosRaw.x.mul(heap.rot.x).sub(wPosRaw.y.mul(heap.rot.y));
        const rz = wPosRaw.x.mul(heap.rot.y).add(wPosRaw.y.mul(heap.rot.x));
        const wPos = vec2(rx, rz).add(heap.offset);
        const wUv = wPos.div(heapCfg.weatherScale).add(vec2(0.5, 0.5));
        const hw = heapTexNode.sample(wUv).level(float(0)).toVar();
        const dayCut = float(1.0).sub(heap.dayCover).mul(0.86);
        const dayGate = smoothstep(dayCut.sub(0.08), dayCut.add(0.14), hw.b);
        const heapCov = hw.r.mul(dayGate).toVar();
        const heapH = max(hw.g, float(0.18)).toVar();
        // Flat LCL condensation base (cuts straight underneath) + clean v3 multi-turret cauliflower envelope (no UFO flare!).
        const hFlat = smoothstep(float(0.0), float(0.065), h);
        const hTop = float(1.0).sub(smoothstep(heapH.mul(0.28), heapH, h));
        const env = clamp(heapCov.mul(1.48), 0, 1).mul(hFlat).mul(hTop).toVar();
        If(env.greaterThan(0.025), () => {
          const baseUvw = vec3(
            wPos.x.div(heapCfg.shapeScale),
            h.mul(0.95),
            wPos.y.div(heapCfg.shapeScale),
          );
          const billowUvw = vec3(
            wPos.x.div(heapCfg.shapeScale * 0.44).add(0.31),
            h.mul(1.28).add(0.17),
            wPos.y.div(heapCfg.shapeScale * 0.44).add(0.73),
          );
          const sA = (TSL_texture3DLevel as N)(shapeTex, baseUvw, float(0)).toVar();
          const sB = (TSL_texture3DLevel as N)(shapeTex, billowUvw, float(0)).toVar();
          // Sculpt cauliflower billows from rim to crown (never freeze lower flanks into a smooth flying-saucer disk!).
          const fbmA = tslRemap(sA.r.mul(0.70).add(sA.a.mul(0.30)), float(0.42), float(0.86), float(0.0), float(1.0));
          const fbmB = tslRemap(sB.r.mul(0.50).add(sB.g.mul(0.28)).add(sB.a.mul(0.22)), float(0.38), float(0.84), float(0.0), float(1.0));
          // Inner-only flat-base floor prevents blue donut holes overhead without bloating outer rims or small scraps.
          const baseCap = smoothstep(float(0.32), float(0.52), heapH).toVar();
          const coreFloor = clamp(heapCov.sub(0.70).div(0.26), 0, 1)
            .mul(float(1.0).sub(smoothstep(0.08, 0.22, h)))
            .mul(baseCap)
            .mul(0.28);
          // Attenuate high-frequency billows near thin outer rims so no isolated crumbs float loose above a heap.
          const rimSolid = smoothstep(float(0.14), float(0.46), env).toVar();
          const upperMix = smoothstep(float(0.06), float(0.24), h).mul(rimSolid);
          const rawBillow = mix(fbmA, fbmA.mul(0.72).add(fbmB.mul(0.28)), upperMix).add(coreFloor);
          const billow = clamp(rawBillow.mul(mix(float(0.72), float(1.0), smoothstep(float(0.06), float(0.32), env))), 0, 1).toVar();
          const edgeLo = float(1.0).sub(env).mul(0.92);
          const core = tslRemap(billow, edgeLo, edgeLo.add(0.24), float(0.0), float(1.0)).toVar();
          // Solid dense body (blocks overhead sunlight so flat bases read cool slate-grey!).
          const densScale = hw.a.mul(L.density).mul(float(0.044));
          if (withDetail) {
            const w1 = dist ? select(u.lodOn.greaterThan(0.5), float(1).sub(smoothstep(9500.0, 17500.0, dist)), float(1)).toVar() : float(1);
            const w2 = dist ? select(u.lodOn.greaterThan(0.5), float(1).sub(smoothstep(3800.0, 7200.0, dist)), float(1)).toVar() : float(1);
            If(core.greaterThan(0.005), () => {
              const s1 = heapCfg.detailScale1;
              const s2 = heapCfg.detailScale2;
              const detUvw1 = vec3(
                wPos.x.div(s1),
                p.y.sub(L.base).div(s1).add(u.time.mul(0.005)),
                wPos.y.div(s1),
              );
              const det1 = (TSL_texture3DLevel as N)(detailTex, detUvw1, float(0)).toVar();
              const detFbm1 = det1.a.mul(0.52).add(det1.g.mul(0.30)).add(det1.r.mul(0.18));
              const detMod1 = mix(detFbm1, float(1).sub(detFbm1), clamp(h.mul(2.5), 0, 1));
              // Taper detail erosion gently at the thin crown rim (`core < 0.30`) so crumbs never pinch off loose above a heap.
              const rimKeep = smoothstep(float(0.06), float(0.34), core);
              const scrapTear = float(1.0).sub(baseCap).mul(0.08);
              const detStrength = mix(float(0.09), float(0.28), smoothstep(0.06, 0.34, h)).add(scrapTear).mul(rimKeep);
              const k1 = detMod1.mul(detStrength).mul(w1).add(detStrength.mul(0.45).mul(float(1).sub(w1)));
              const eroded = tslRemap(core, k1, k1.add(0.34), float(0.0), float(1.0)).toVar();
              const w2Upper = w2.mul(smoothstep(0.08, 0.30, h)).mul(rimKeep);
              If(eroded.greaterThan(0.006).and(eroded.lessThan(0.70)).and(w2Upper.greaterThan(0.01)), () => {
                const detUvw2 = vec3(
                  wPos.x.div(s2),
                  p.y.sub(L.base).div(s2),
                  wPos.y.div(s2),
                );
                const det2 = (TSL_texture3DLevel as N)(detailTex, detUvw2, float(0));
                const microMod = mix(det2.g, float(1).sub(det2.g), clamp(h.mul(2.0), 0, 1));
                const k2 = microMod.mul(0.11);
                eroded.assign(mix(eroded, tslRemap(eroded, k2, k2.add(0.42), float(0.0), float(1.0)), w2Upper));
              });
              out.assign(eroded.mul(densScale));
            });
          } else {
            out.assign(core.mul(densScale).mul(0.92));
          }
        });
        return out;
      })();
    };

    const sampleLayerDensity = (p: N, withDetail: boolean, dist: N | undefined, L: CloudLayer): N => {
      if (!heapCfg || L.index !== 0) return baseLayerDensity(p, withDetail, dist, L);
      return Fn(() => {
        const res = float(0).toVar();
        If(heap.mix.greaterThanEqual(0.99), () => {
          res.assign(sampleHeapDensity(p, withDetail, dist, L));
        }).ElseIf(heap.mix.lessThanEqual(0.01), () => {
          res.assign(baseLayerDensity(p, withDetail, dist, L));
        }).Else(() => {
          res.assign(mix(baseLayerDensity(p, withDetail, dist, L), sampleHeapDensity(p, withDetail, dist, L), heap.mix));
        });
        return res;
      })();
    };
    return { sampleLayerDensity, sampleCirrus };
  }

  /** The share of the light that reaches the ground, seen from above: through both decks, along the light. */
  private buildShadowMaterial(): void {
    const u = this.shadowU;
    const layers = createCloudLayers(u);
    const { sampleLayerDensity } = this.cloudField(u, layers, this.liveHeap);
    const [LOW, MID] = layers;
    this.shadowMat.name = 'cached-sky-ground-shadow';
    this.shadowMat.fragmentNode = Fn(() => {
      const at: N = screenUV.sub(0.5).mul(SHADOW_SPAN).add(this.shadowDrawnAt).toVar();
      const light: N = this.shadowLight;
      const slant = float(1).div(max(light.y, 0.16)).toVar();
      const deep = max(LOW.T, float(300)).toVar();
      const depth = float(0).toVar();
      const inDeck = (alt: N): N => vec3(at.x.add(light.x.mul(slant).mul(alt)), alt, at.y.add(light.z.mul(slant).mul(alt)));
      If(u.lowOn.greaterThan(0.5), () => {
        // (Where the heaps are thick: their flat bases and shoulders. The crowns only make a dark shadow darker.)
        for (const [h, share] of [[0.05, 0.08], [0.13, 0.09], [0.24, 0.13], [0.4, 0.2]] as const)
          depth.addAssign(sampleLayerDensity(inDeck(LOW.base.add(deep.mul(h))), false, undefined, LOW).mul(deep.mul(share).mul(slant)));
      });
      If(u.midOn.greaterThan(0.5), () => {
        depth.addAssign(sampleLayerDensity(inDeck(u.midShadow.x), false, undefined, MID).mul(min(u.midShadow.y.mul(slant), float(1800))));
      });
      const through = exp(depth.mul(-0.42)).toVar();
      return vec4(through, through, through, 1);
    })();
    this.shadowMat.needsUpdate = true;
  }

  /** Build the frozen-snapshot panorama strip ray-march shader using `CloudSystem`'s exact noise/density/cirrus code. */
  private buildStripMaterial(): void {
    const u = this.snapU;
    const { sampleLayerDensity, sampleCirrus } = this.cloudField(u, this.layers, this.snapHeap);
    const [LOW, MID] = this.layers;
    const sampleDensity = (p: N, withDetail: boolean, dist?: N): N => sampleLayerDensity(p, withDetail, dist, LOW);
    const k = float(this.warpK);
    const hVal = this.height;
    const wVal = this.width;
    const taps = this.lightTaps;

    const sunCone = (pNow: N, L: CloudLayer): N => (L.index === 1
      ? Fn(() => {
          const od = float(0).toVar();
          od.addAssign(sampleLayerDensity(pNow.add(u.sunDir.mul(55.0)), false, undefined, MID).mul(85.0));
          od.addAssign(sampleLayerDensity(pNow.add(u.sunDir.mul(220.0)), false, undefined, MID).mul(260.0));
          return od.mul(0.42);
        })()
      : Fn(() => {
          const sunOD = float(0).toVar();
          const lStep = float(52.0).toVar();
          const activeTaps = select(this.uOvercastFast.greaterThan(0.5), float(Math.min(2, taps)), float(taps));
          Loop(taps, ({ i: li }: { i: N }) => {
            If(float(li).lessThan(activeTaps), () => {
              const lp = pNow.add(u.sunDir.mul(lStep.mul(float(li).add(0.55))));
              sunOD.addAssign(sampleDensity(lp, false).mul(lStep));
              lStep.mulAssign(1.65);
            });
          });
          // Long-range macro self-shadow tap (replaces lightMap with zero cross-strip tearing even at 60× clock).
          sunOD.addAssign(sampleDensity(pNow.add(u.sunDir.mul(1450.0)), false).mul(160.0));
          sunOD.mulAssign(0.42);
          If(u.midOn.greaterThan(0.5), () => {
            const sunY = max(u.sunDir.y, 0.1);
            const dAlt = u.midShadow.x.sub(pNow.y);
            If(dAlt.greaterThan(0), () => {
              const tap = pNow.add(u.sunDir.mul(dAlt.div(sunY)));
              const path = min(u.midShadow.y.div(sunY), float(1800.0));
              sunOD.addAssign(sampleLayerDensity(tap, false, undefined, MID).mul(path).mul(0.42));
            });
          });
          return sunOD;
        })());

    this.stripMat.name = 'cached-sky-strip-march';
    this.stripMat.fragmentNode = Fn(() => {
      // Exact panorama texel mapping matching `buildDisplayMaterial`:
      //  u ∈ [0, 1] maps az = (u - 0.5) * 2π (seamless RepeatWrapping at u = 0 ↔ 1).
      //  row center screenUV.y ∈ [0.5/H, 1 - 0.5/H] remaps linearly to v ∈ [0, 1] so row 0 = 0° and row H-1 = 90°.
      const suv = screenUV.toVar();
      const az = suv.x.sub(0.5).mul(TWO_PI).toVar();
      const vNorm = clamp(suv.y.sub(0.5 / hVal).mul(hVal / Math.max(1, hVal - 1)), 0, 1).toVar();
      const el = float(HALF_PI).mul(vNorm.div(k.sub(k.sub(1).mul(vNorm)))).toVar();
      const cosEl = cos(el).toVar();
      const rd = vec3(sin(az).mul(cosEl), sin(el), cos(az).negate().mul(cosEl)).toVar();
      const ro = this.snapCamPos.toVar();

      // Softened deterministic IGN jitter avoids horizontal dot stippling on dense cumulus flanks.
      const px = floor(vec2(suv.x.mul(wVal), suv.y.mul(hVal)));
      const jitter = mix(float(0.5), fract(float(52.9829189).mul(fract(dot(px, vec2(0.06711056, 0.00583715))))), float(0.35)).toVar();

      const cosT = dot(rd, u.sunDir).toVar();
      const hg0 = hgPhase(cosT, float(0.80)).mul(12.56637).toVar();
      const hgSilver = hgPhase(cosT, float(0.91)).mul(12.56637).toVar();
      const hg1 = hgPhase(cosT, float(0.42)).mul(12.56637).toVar();
      const hg2 = hgPhase(cosT, float(0.10)).mul(12.56637).toVar();
      const hgBack = hgPhase(cosT, float(-0.28)).mul(12.56637).toVar();
      const p0Horizon = max(hg0, hgSilver.mul(0.45).mul(u.silver)).mul(0.55).add(hgBack.mul(0.32)).toVar();
      const p0Rdr2 = mix(hg0, max(hgBack, float(0.55)), float(0.35)).toVar();
      const wF = clamp(u.silver.mul(0.1).add(0.62), 0.5, 0.88).toVar();
      const dual = (g1: number, g2: number): N => mix(hgPhase(cosT, float(g2)), hgPhase(cosT, float(g1)), wF).mul(12.56637);
      const pd0 = dual(0.8, -0.5).toVar();
      const pd1 = dual(0.4, -0.25).toVar();
      const pd2 = dual(0.2, -0.125).toVar();
      const sunUp = smoothstep(-0.05, 0.14, u.sunDir.y).mul(float(1).sub(u.night)).toVar();

      const antiDeg = acos(clamp(dot(rd, u.sunDir.negate()), -1, 1)).mul(57.29578).toVar();
      const bowR = exp(antiDeg.sub(41.8).div(0.9).mul(antiDeg.sub(41.8).div(0.9)).negate());
      const bowG = exp(antiDeg.sub(40.9).div(0.9).mul(antiDeg.sub(40.9).div(0.9)).negate());
      const bowB = exp(antiDeg.sub(40.0).div(0.9).mul(antiDeg.sub(40.0).div(0.9)).negate());
      const bowRgb = vec3(bowR, bowG, bowB);
      const bow = mix(vec3(dot(bowRgb, vec3(0.333))), bowRgb, 0.55).mul(u.cloudbow).mul(sunUp).toVar();

      interface Acc { scat: N; trans: N; distance: N }
      const newAcc = (): Acc => ({ scat: vec3(0).toVar(), trans: float(1).toVar(), distance: float(0).toVar() });

      const marchLayer = (L: CloudLayer, STEPS: number, acc: Acc): void => {
        const camInside = ro.y.greaterThan(L.base.sub(120.0));
        If(rd.y.greaterThan(0.002).or(camInside), () => {
          const hitInner = raySphere(ro, rd, L.base.add(CLOUD_R_EARTH)).toVar();
          const hitOuter = raySphere(ro, rd, L.top.add(CLOUD_R_EARTH)).toVar();
          const tStart = float(0).toVar();
          const tEnd = float(0).toVar();
          If(ro.y.lessThan(L.base), () => {
            tStart.assign(max(hitInner.y, 0));
            tEnd.assign(max(hitOuter.y, tStart));
          }).ElseIf(ro.y.greaterThan(L.top), () => {
            tStart.assign(max(hitOuter.x, 0));
            tEnd.assign(select(hitInner.x.greaterThan(0), hitInner.x, hitOuter.y));
          }).Else(() => {
            tStart.assign(float(12.0));
            tEnd.assign(select(hitInner.x.greaterThan(0), hitInner.x, hitOuter.y));
          });
          If(ro.y.greaterThan(L.top).and(hitOuter.x.lessThan(0)), () => { tEnd.assign(tStart); });
          tEnd.assign(min(tEnd, tStart.add(26000.0)));
          const marchLen = tEnd.sub(tStart).toVar();
          If(marchLen.greaterThan(25.0), () => {
            const scat = acc.scat, trans = acc.trans;
            const weightedDist = float(0).toVar();
            const weightSum = float(0).toVar();
            const effSteps = select(
              this.uOvercastFast.greaterThan(0.5),
              float(L.index === 1 ? Math.min(8, STEPS) : Math.min(22, STEPS)),
              float(STEPS),
            );
            const baseStep = clamp(marchLen.div(effSteps), float(24.0), float(620.0)).toVar();
            const t = tStart.add(baseStep.mul(jitter)).toVar();
            const profT = max(L.T, float(300.0)).toVar();
            const inCloud = float(0).toVar();
            const emptyRun = float(0).toVar();

            Loop(STEPS, ({ i: si }: { i: N }) => {
              If(float(si).greaterThanEqual(effSteps).or(t.greaterThan(tEnd)).or(trans.lessThan(0.018)), () => { Break(); });
              const p = ro.add(rd.mul(t)).toVar();
              const lodMul = mix(float(1), float(2.1), smoothstep(7000.0, 22000.0, t)).toVar();
              const dens = float(0).toVar();
              If(inCloud.greaterThan(0.5), () => {
                dens.assign(sampleLayerDensity(p, true, t, L));
              }).Else(() => {
                dens.assign(sampleLayerDensity(p, false, undefined, L));
              });
              If(dens.greaterThan(0.0006), () => {
                const refinedDens = dens.toVar();
                If(inCloud.lessThan(0.5), () => {
                  inCloud.assign(1);
                  t.subAssign(baseStep.mul(0.5));
                  refinedDens.assign(sampleLayerDensity(ro.add(rd.mul(t)), true, t, L));
                });
                emptyRun.assign(0);
                If(refinedDens.greaterThan(0.0004), () => {
                  const stepNow = baseStep.mul(select(camInside, float(0.65), float(0.95))).mul(lodMul).toVar();
                  const pNow = ro.add(rd.mul(t));
                  const sunOD = sunCone(pNow, L).mul(mix(float(1.0), float(1.65), this.snapHeap.mix)).toVar();
                  const hFrac = clamp(pNow.y.sub(L.base).div(profT), 0, 1).toVar();
                  // Smooth underside lighting across flat fair-weather heap bases (eliminates mottled grey smudges).
                  const baseSmooth = float(1.0).sub(smoothstep(float(0.05), float(0.20), hFrac)).mul(this.snapHeap.mix);
                  const sunODEff = mix(sunOD, float(4.2), baseSmooth.mul(0.55));
                  const oct0 = exp(sunODEff.negate().mul(1.22));
                  const oct1 = exp(sunODEff.negate().mul(0.42)).mul(0.56);
                  const oct2 = exp(sunODEff.negate().mul(0.16)).mul(mix(float(0.28), float(0.10), this.snapHeap.mix));
                  const powder = float(1.0).sub(exp(sunODEff.negate().mul(2.2))).mul(0.58).add(0.42);
                  const powderMix = mix(float(1), powder, float(0.55).mul(float(1).sub(hFrac.mul(0.5))));
                  const msSum = float(0).toVar();
                  If(u.phaseMode.lessThan(0.5), () => {
                    const silverRim = oct0.mul(hgSilver).mul(0.32).mul(u.silver);
                    msSum.assign(oct0.mul(p0Horizon.mul(powderMix)).add(oct1.mul(hg1)).add(oct2.mul(hg2)).add(silverRim));
                  }).ElseIf(u.phaseMode.lessThan(1.5), () => {
                    msSum.assign(oct0.mul(p0Rdr2).add(oct1.mul(hg1)).add(oct2.mul(hg2)));
                  }).ElseIf(u.phaseMode.lessThan(2.5), () => {
                    const ghostG = mix(float(-0.15), float(0.85), clamp(oct0.mul(trans), 0, 1));
                    const pGhost = max(hgPhase(cosT, ghostG).mul(12.56637), hgBack.mul(1.45));
                    msSum.assign(oct0.mul(pGhost).add(oct1.mul(hg1)).add(oct2.mul(hg2)));
                  }).Else(() => {
                    msSum.assign(oct0.mul(pd0.mul(powderMix)).add(oct1.mul(pd1)).add(oct2.mul(pd2)));
                  });

                  const dip = sqrt(max(pNow.y, float(0)).mul(2.0 / CLOUD_R_EARTH));
                  const sunEl = asin(clamp(u.sunDir.y, -1, 1));
                  const litHere = smoothstep(dip.negate().sub(0.006), dip.negate().add(0.004), sunEl);
                  const twi = float(1).sub(smoothstep(0.0, 0.09, u.sunDir.y));
                  const elLocal = sunEl.add(dip).toVar();
                  const elC = max(elLocal, 0.0035);
                  const airmass = float(1).div(sin(elC).add(pow(elC.mul(57.29578).add(6.07995), -1.6364).mul(0.50572)));
                  const tauSun = vec3(0.06, 0.14, 0.27).mul(exp(pNow.y.div(-8000.0)));
                  const tSunL = exp(tauSun.mul(airmass).negate()).toVar();
                  const sunHue = tSunL.div(max(tSunL.x, 1e-4));
                  const sunGone = smoothstep(0.1, 0.16, u.sunDir.y.negate());
                  const lowW = float(1).sub(smoothstep(0.03, 0.2, elLocal)).mul(float(1).sub(u.night.mul(0.5))).mul(float(1).sub(sunGone));
                  const sunColL = mix(u.sunCol, sunHue.mul(pow(tSunL.x, 0.3)).mul(1.45), lowW).toVar();
                  const sunUpLocal = smoothstep(-0.004, 0.06, elLocal).mul(float(1).sub(smoothstep(0.85, 1.0, u.night)));
                  const sunUpP = max(max(sunUp, sunUpLocal), litHere.mul(twi).mul(0.8));
                  const rimBand = smoothstep(dip.negate().sub(0.012), dip.negate().sub(0.004), sunEl).mul(float(1).sub(litHere)).mul(twi);
                  const rim = sunColL.mul(hg0.mul(0.12)).mul(exp(sunOD.negate().mul(1.6))).mul(rimBand);
                  const earthShadow = twi.mul(float(1).sub(litHere)).mul(float(1).sub(smoothstep(0.16, 0.22, u.sunDir.y.negate())));
                  const direct = sunColL.mul(vec3(msSum).add(bow.mul(exp(sunOD.negate().mul(0.35))).mul(0.7))).mul(mix(float(0.22), float(2.35), sunUpP))
                    .mul(float(1).sub(earthShadow))
                    .mul(mix(float(1), float(0.55), smoothstep(0.85, 1.0, L.coverage).mul(float(1).sub(hFrac))));

                  const vertAo = mix(mix(float(0.27), float(0.20), this.snapHeap.mix), float(1.0), smoothstep(0.0, 0.72, hFrac));
                  const selfAo = mix(mix(float(0.38), float(0.30), this.snapHeap.mix), float(1.0), exp(sunODEff.negate().mul(0.26)));
                  const dayFill = smoothstep(-0.06, 0.12, u.sunDir.y);
                  const ambCol = mix(u.skyShadow, u.skyTop.mul(0.85).add(vec3(0.32, 0.36, 0.42).mul(dayFill)), smoothstep(0.08, 0.85, hFrac));
                  const groundBounce = u.skyHoriz.mul(0.14).mul(float(1.0).sub(smoothstep(0.0, 0.20, hFrac))).mul(sunUp);
                  const overcast = clamp(smoothstep(0.72, 1.0, L.coverage).add(u.rain.mul(0.45)), 0, 1);
                  const overcastAo = mix(float(1), mix(float(0.45), float(0.9), smoothstep(0.0, 0.9, hFrac)), overcast);
                  const amb = ambCol.mul(vertAo).mul(selfAo).mul(1.15).mul(overcastAo).add(groundBounce);
                  const lDist = length(pNow.sub(u.lightning.xyz));
                  const lFlash = vec3(0.75, 0.85, 1.35).mul(u.lightning.w).mul(exp(lDist.div(1400.0).negate())).mul(4.8);
                  const lum = direct.add(amb).add(lFlash).add(rim);
                  const segTrans = exp(refinedDens.mul(stepNow).negate());
                  const contrib = trans.mul(float(1).sub(segTrans));
                  scat.addAssign(lum.mul(contrib));
                  weightedDist.addAssign(t.mul(contrib));
                  weightSum.addAssign(contrib);
                  trans.mulAssign(segTrans);
                  t.addAssign(stepNow);
                }).Else(() => {
                  t.addAssign(baseStep.mul(lodMul));
                });
              }).Else(() => {
                emptyRun.addAssign(1);
                If(emptyRun.greaterThan(5), () => { inCloud.assign(0); });
                t.addAssign(baseStep.mul(select(inCloud.greaterThan(0.5), float(1.0), float(1.75))).mul(lodMul));
              });
            });

            acc.distance.assign(weightedDist.div(max(weightSum, 1e-4)));
            const avgDist = acc.distance;
            const aerial = float(1).sub(exp(avgDist.negate().mul(0.000032))).mul(0.76);
            const horizonTint = mix(u.skyHoriz, u.skyTop, clamp(rd.y.mul(2.8), 0, 1));
            const opacity = float(1).sub(trans);
            scat.assign(mix(scat, horizonTint.mul(opacity), clamp(aerial, 0, 0.80)));
            const nearFade = select(camInside, smoothstep(14.0, 65.0, avgDist), float(1));
            scat.mulAssign(nearFade);
            trans.assign(mix(float(1), trans, nearFade));
          });
        });
      };

      const low = newAcc();
      const mid = newAcc();
      If(u.enabled.greaterThan(0.5), () => {
        If(u.lowOn.greaterThan(0.5), () => { marchLayer(LOW, this.lowSteps, low); });
        If(u.midOn.greaterThan(0.5), () => { marchLayer(MID, this.midSteps, mid); });
      });
      const cirDist = float(0).toVar();
      const cir = vec4(0).toVar();
      If(u.enabled.greaterThan(0.5).and(u.cirrus.add(u.cirrocumulus).add(u.cirrostratus).greaterThan(0.01)), () => {
        const hit = cirrusDistance(ro, rd).toVar();
        If(hit.greaterThan(0), () => {
          cirDist.assign(hit);
          cir.assign(sampleCirrus(ro, rd, hit));
        });
      });
      const lowFirst = low.distance.lessThanEqual(mid.distance);
      const lowBeforeIce = low.distance.lessThanEqual(cirDist);
      const midBeforeIce = mid.distance.lessThanEqual(cirDist);
      const cirTrans = float(1).sub(cir.a);
      const lowWeight = select(lowFirst, float(1), mid.trans).mul(select(lowBeforeIce, float(1), cirTrans)).toVar();
      const midWeight = select(lowFirst, low.trans, float(1)).mul(select(midBeforeIce, float(1), cirTrans)).toVar();
      const cirWeight = select(lowBeforeIce, low.trans, float(1)).mul(select(midBeforeIce, mid.trans, float(1))).toVar();
      const scat = low.scat.mul(lowWeight).add(mid.scat.mul(midWeight)).add(cir.rgb.mul(cirWeight)).toVar();
      const trans = low.trans.mul(mid.trans).mul(cirTrans).toVar();
      return vec4(scat, trans);
    })();
    this.stripMat.needsUpdate = true;
  }

  /** Lightweight display dome blending the two finished sky pictures with seamless azimuth wrap & exact inverse warp. */
  private buildDisplayMaterial(radius: number): void {
    void radius;
    const mat = this.displayMat;
    mat.name = 'cached-sky-dome';
    mat.side = THREE.BackSide;
    mat.fog = false;
    mat.lights = false;
    mat.depthTest = true;
    mat.depthWrite = false;
    // Output is `vec4(inScatterRgb, transmittance)` matching `VolumetricCloudsNode`: dst = src.rgb + src.a * dst.rgb.
    mat.transparent = true;
    mat.blending = THREE.CustomBlending;
    mat.blendEquation = THREE.AddEquation;
    mat.blendSrc = THREE.OneFactor;
    mat.blendDst = THREE.SrcAlphaFactor;
    mat.blendEquationAlpha = THREE.AddEquation;
    mat.blendSrcAlpha = THREE.ZeroFactor;
    mat.blendDstAlpha = THREE.OneFactor;

    const k = float(this.warpK);
    const invHalfPi = float(1 / HALF_PI);
    const invTwoPi = float(INV_TWO_PI);
    const vScale = float((this.height - 1) / this.height);
    const vBias = float(0.5 / this.height);

    mat.outputNode = Fn(() => {
      const d = normalize(positionLocal).toVar();
      const el = asin(clamp(d.y, 0, 1)).toVar();
      const uNorm = el.mul(invHalfPi);
      const vRaw = k.mul(uNorm).div(float(1).add(k.sub(1).mul(uNorm)));
      const v = vRaw.mul(vScale).add(vBias);
      // Exact inverse of `az = (u - 0.5) * 2π`, `rd = (sin(az) cos(el), sin(el), -cos(az) cos(el))`.
      // Use explicit LOD 0 so `atan` branch cut at `±π` never causes a derivative seam.
      const uCoord = atan(d.x, select(abs(d.x).add(abs(d.z)).lessThan(1e-5), float(-1), d.z.negate())).mul(invTwoPi).add(0.5);
      const uv = vec2(uCoord, v);
      const p0: N = this.texPrevNode.sample(uv).level(float(0));
      const p1: N = this.texCurrNode.sample(uv).level(float(0));
      const cloud: N = mix(p0, p1, this.uBlend).toVar();
      const horiz = smoothstep(-0.015, 0.032, d.y);
      return vec4(cloud.rgb.mul(horiz), mix(float(1), cloud.a, horiz));
    })();
    mat.needsUpdate = true;
  }

  /** Capture a frozen snapshot of `CloudSystem` and `camera.position` into `snapU` and metadata slot `idx`. */
  private captureSnapshot(idx: number, cameraPos: THREE.Vector3): void {
    const src = this.clouds.uniforms;
    copyCloudUniforms(this.snapU, src);
    // The strip march always uses its own frozen light cone (no shared lightMap or SDF tearing mid-picture).
    this.snapU.lightMapOn.value = 0;
    this.snapU.sdfOn.value = 0;
    this.snapCamPos.value.copy(cameraPos);
    const { mix, offset, rot, dayCover } = this.liveHeap;
    this.snapHeap.mix.value = mix.value;
    this.snapHeap.offset.value.copy(offset.value);
    this.snapHeap.rot.value.copy(rot.value);
    this.snapHeap.dayCover.value = dayCover.value;
    this.uOvercastFast.value = this.liveOvercastFast;
    this.metaTime[idx] = src.time.value;
    this.metaCam[idx].copy(cameraPos);
    this.metaSun[idx].copy(src.sunDir.value);
    this.metaNight[idx] = src.night.value;
    this.metaHeapMix[idx] = mix.value;
    this.metaHeapKey[idx] = `${offset.value.x.toFixed(0)}:${offset.value.y.toFixed(0)}:${rot.value.x.toFixed(2)}:${rot.value.y.toFixed(2)}`;
  }

  /**
   * Has the sky been put somewhere else since the newest picture was begun: another hour set by hand, another place
   * far from this one? Weather that comes or goes, another day's heaps and a place reached by road are none: they come
   * in with the next pictures.
   */
  private jumped(cameraPos: THREE.Vector3): boolean {
    const src = this.clouds.uniforms;
    const newest = this.stripIdx > 0 ? this.buildIdx : this.currIdx;
    return cameraPos.distanceToSquared(this.metaCam[newest]) > 400 * 400
      || this.metaSun[newest].angleTo(src.sunDir.value) > 0.2
      || Math.abs(this.metaNight[newest] - src.night.value) > 0.35;
  }

  /** Draw strip `s` into `this.rts[targetIdx]` using Three r186 render-target viewport + scissor. */
  private drawStrip(renderer: THREE.Renderer, targetIdx: number, s: number): void {
    this.drawInto(renderer, this.rts[targetIdx], this.stripMat, this.stripRanges[s]);
  }

  /** Draw `material` over some rows of `rt` (none: nothing in it changes). */
  private drawInto(renderer: THREE.Renderer, rt: THREE.RenderTarget, material: THREE.NodeMaterial, range: StripRange): void {
    savedState = THREE.RendererUtils.resetRendererState(renderer, savedState);
    const prevScissor = renderer.getScissorTest();
    try {
      renderer.autoClear = false;
      rt.viewport.set(0, 0, rt.width, rt.height);
      rt.scissor.set(0, range.y0, range.rows ? rt.width : 0, range.rows);
      rt.scissorTest = true;
      stripQuad.material = material;
      renderer.setRenderTarget(rt);
      renderer.setScissorTest(true);
      stripQuad.render(renderer);
    } finally {
      rt.scissorTest = false;
      rt.viewport.set(0, 0, rt.width, rt.height);
      rt.scissor.set(0, 0, rt.width, rt.height);
      renderer.setScissorTest(prevScissor);
      THREE.RendererUtils.restoreRendererState(renderer, savedState);
    }
  }

  /**
   * Make the pictures the world's the renderer draws in now as well (`GamePipeline.fork`): its shaders are built and
   * the pictures stay when the world they were made in goes. Nothing in them changes. It can wait at each `yield`.
   */
  *adopt(renderer: THREE.Renderer): Generator<void, void> {
    const nothing = { y0: 0, rows: 0 };
    for (const rt of this.rts) this.drawInto(renderer, rt, this.stripMat, nothing);
    yield;
    this.drawInto(renderer, this.shadowRt, this.shadowMat, nothing);
  }

  /** Draw a whole picture at once and show it alone: behind a loading screen, not in play. */
  buildFullNow(renderer: THREE.Renderer, cameraPos: THREE.Vector3): void {
    for (const _ of this.buildSlowly(renderer, cameraPos)); // eslint-disable-line no-empty
  }

  /** The same strip by strip, for a sky got ready while something else is on screen: it can wait at each `yield`. */
  *buildSlowly(renderer: THREE.Renderer, cameraPos: THREE.Vector3): Generator<void, void> {
    const t0 = performance.now();
    const { prevIdx, currIdx } = this;
    this.captureSnapshot(currIdx, cameraPos);
    for (let s = 0; s < this.stripCount; s++) {
      if (s) yield;
      this.drawStrip(renderer, currIdx, s);
    }
    // (Shown as both, so that the next picture has nothing older to fade from.)
    this.metaTime[prevIdx] = this.metaTime[currIdx];
    this.metaCam[prevIdx].copy(this.metaCam[currIdx]);
    this.metaSun[prevIdx].copy(this.metaSun[currIdx]);
    this.metaNight[prevIdx] = this.metaNight[currIdx];
    this.metaHeapMix[prevIdx] = this.metaHeapMix[currIdx];
    this.metaHeapKey[prevIdx] = this.metaHeapKey[currIdx];
    this.texPrevNode.value = this.rts[currIdx].texture;
    this.texCurrNode.value = this.rts[currIdx].texture;
    this.uBlend.value = 1;
    this.stripIdx = 0;
    this.strideCounter = 0;
    this.rush = 0;
    this.slowFade = 1;
    this.cycleStartMs = performance.now();
    if (!this.initialized) {
      this.initialized = true;
      this.compileMs = performance.now() - t0;
    }
    this.completedPictures++;
  }

  /**
   * One frame: a strip of the next picture, while the last one fades in, and the dome stays over `cameraPos`. After a
   * jump a few strips a frame, so that the new sky is there in half a second and no frame carries a whole picture.
   */
  update(renderer: THREE.Renderer, cameraPos: THREE.Vector3): void {
    this.mesh.position.copy(cameraPos);
    this.lastWasCut = !this.initialized;
    if (!this.initialized) {
      this.buildFullNow(renderer, cameraPos);
      return;
    }
    // The picture under way is finished first (what is on screen fades into the one before it), then one of the new
    // sky, then the one it fades in with.
    if (this.jumped(cameraPos)) this.rush = Math.max(this.rush, this.stripIdx > 0 ? 3 : 2);
    const stride = this.rush ? 1 : Math.max(this.liveUpdateStride, this.slowFade);
    this.strideCounter = (this.strideCounter + 1) % stride;
    if (this.strideCounter !== 0) {
      this.uBlend.value = Math.min(1, (this.stripIdx + this.strideCounter / stride) / this.stripCount);
      return;
    }
    if (this.stripIdx === 0) {
      this.captureSnapshot(this.buildIdx, cameraPos);
      this.cycleStartMs = performance.now();
    }
    for (let n = this.rush ? RUSH_STRIPS : 1; n > 0 && this.stripIdx < this.stripCount; n--) this.drawStrip(renderer, this.buildIdx, this.stripIdx++);
    if (this.stripIdx < this.stripCount) {
      this.uBlend.value = this.stripIdx / this.stripCount;
      return;
    }
    // The ring turns: what was fully shown is now faded from, the finished picture is faded to, from nothing.
    const free = this.prevIdx;
    this.prevIdx = this.currIdx;
    this.currIdx = this.buildIdx;
    this.buildIdx = free;
    this.texPrevNode.value = this.rts[this.prevIdx].texture;
    this.texCurrNode.value = this.rts[this.currIdx].texture;
    this.uBlend.value = 0;
    this.stripIdx = 0;
    this.completedPictures++;
    this.lastCycleSeconds = Math.max(0, (performance.now() - this.cycleStartMs) / 1000);
    if (this.rush) this.rush--;
    const heapsMoved = this.metaHeapKey[this.prevIdx] !== this.metaHeapKey[this.currIdx] && Math.max(this.metaHeapMix[this.prevIdx], this.metaHeapMix[this.currIdx]) > 0.05;
    this.slowFade = heapsMoved ? LAYOUT_FADE : 1;
  }

  /**
   * The shadows of the clouds on screen, on the ground round `cameraPos`; `light` points toward the light. Once a
   * frame, after {@link update}: the map is drawn anew every {@link SHADOW_FRAMES}th frame and drifts with the clouds
   * in between.
   */
  updateShadow(renderer: THREE.Renderer, cameraPos: THREE.Vector3, light: THREE.Vector3): void {
    const { time } = this.getDisplayedState();
    const speed = (this.clouds.uniforms.wind.value as number) * 16 + 5;
    const at = this.shadowDrawnAt.value as THREE.Vector2;
    const near = SHADOW_SPAN * 0.06;
    const stale = !(Math.abs(time - this.shadowTime) * speed < near) || Math.abs(cameraPos.x - at.x) > near || Math.abs(cameraPos.z - at.y) > near;
    if (stale || ++this.shadowAge >= SHADOW_FRAMES) {
      this.shadowAge = 0;
      copyCloudUniforms(this.shadowU, this.clouds.uniforms);
      this.shadowU.time.value = this.shadowTime = time;
      this.shadowU.lightMapOn.value = 0;
      this.shadowU.sdfOn.value = 0;
      this.shadowLight.value.copy(light).normalize();
      at.set(cameraPos.x, cameraPos.z);
      this.drawInto(renderer, this.shadowRt, this.shadowMat, { y0: 0, rows: SHADOW_RES });
    }
    this.shadowCentre.copy(CLOUD_WIND_DIR).multiplyScalar((time - this.shadowTime) * speed).add(at);
  }

  /** The shadow map: red is the share of the light let through, over `span` metres each way round `centre` (x, z). */
  getShadowMap(): { texture: THREE.Texture; centre: THREE.Vector2; span: number } {
    return { texture: this.shadowRt.texture, centre: this.shadowCentre, span: SHADOW_SPAN };
  }

  /** Render one explicit strip `s` into `buildIdx` (diagnostics / per-strip GPU timing only). */
  renderStripOnly(renderer: THREE.Renderer, s: number): void {
    this.drawStrip(renderer, this.buildIdx, s % this.stripCount);
  }

  /** Mark the sky dirty so the next `update()` performs an instant full rebuild (e.g. after switching mood or preset). */
  invalidate(): void {
    this.initialized = false;
  }

  /** Effective state of the clouds currently visible on screen, for shadow alignment checks and diagnostics. */
  getDisplayedState(): CachedSkyDisplayedState {
    const b = this.uBlend.value;
    const liveTime = this.clouds.uniforms.time.value as number;
    const liveWind = this.clouds.uniforms.wind.value as number;
    const dispTime = this.metaTime[this.prevIdx] + (this.metaTime[this.currIdx] - this.metaTime[this.prevIdx]) * b;
    this.outCamPos.lerpVectors(this.metaCam[this.prevIdx], this.metaCam[this.currIdx], b);
    this.outSunDir.lerpVectors(this.metaSun[this.prevIdx], this.metaSun[this.currIdx], b).normalize();
    const lagSimSeconds = liveTime - dispTime;
    const shadowDriftErrorMeters = lagSimSeconds * (liveWind * 16 + 5);
    return {
      time: dispTime,
      camPos: this.outCamPos,
      sunDir: this.outSunDir,
      lagSimSeconds,
      shadowDriftErrorMeters,
      wasCut: this.lastWasCut,
    };
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.displayMat.dispose();
    this.stripMat.dispose();
    this.shadowMat.dispose();
    this.shadowRt.dispose();
    this.heapTex?.dispose();
    for (const rt of this.rts) rt.dispose();
  }
}
