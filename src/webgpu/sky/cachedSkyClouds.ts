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
 *  - Strip heights can be weighted (`balanceStrips = true`) so long horizon rays take fewer rows per frame and steep
 *    zenith rays take more, keeping worst-strip GPU time tight and predictable.
 */
import * as THREE from 'three/webgpu';
import {
  abs, acos, asin, atan, Break, clamp, cos, dot, exp, float, floor, Fn, fract, If, length, Loop, max, min, mix,
  normalize, positionLocal, pow, screenUV, select, sin, smoothstep, sqrt, texture, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import {
  cirrusDistance, CLOUD_R_EARTH, copyCloudUniforms, createCloudLayers, createCloudUniforms, hgPhase,
  makeCloudFieldSamplers, raySphere, type CloudLayer, type CloudSystem,
} from './clouds';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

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
  /** Whether the last frame triggered an instant full rebuild (teleport, preset change, first frame). */
  wasCut: boolean;
}

export const DEFAULT_CACHED_SKY_OPTIONS: Required<CachedSkyOptions> = {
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
  /** Exact VRAM footprint of the three `RGBA16F` sky panorama targets (bytes). */
  readonly memoryBytes: number;

  /** Elapsed ms of the initial shader compile / first full build (set on first render). */
  compileMs = 0;
  /** Number of completed full sky pictures since creation or last reset. */
  completedPictures = 0;
  /** Wall seconds taken to complete the most recent full sky picture (0 until picture #2). */
  lastCycleSeconds = 0;
  /** Last frame's cut flag (first frame, teleport, or abrupt sun/weather edit). */
  lastWasCut = false;

  private readonly rts: [THREE.RenderTarget, THREE.RenderTarget, THREE.RenderTarget];
  /** Indices into `rts`: `prevIdx` and `currIdx` are always finished pictures; `buildIdx` receives one strip/frame. */
  private prevIdx = 0;
  private currIdx = 1;
  private buildIdx = 2;

  private readonly snapU = createCloudUniforms();
  private readonly snapCamPos = uniform(new THREE.Vector3());
  private readonly layers: readonly [CloudLayer, CloudLayer];
  private readonly stripMat = new THREE.NodeMaterial();
  private readonly displayMat = new THREE.MeshBasicNodeMaterial();
  private readonly texPrevNode: N;
  private readonly texCurrNode: N;
  private readonly uBlend = uniform(1);

  private stripIdx = 0;
  private initialized = false;
  private cycleStartMs = 0;

  // Snapshot metadata for `prev`, `curr`, and `build` pictures (tracks shadow drift & cut detection).
  private readonly metaTime = [0, 0, 0];
  private readonly metaWind = [1, 1, 1];
  private readonly metaCam = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  private readonly metaSun = [new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 1, 0)];
  private readonly metaCov = [0.5, 0.5, 0.5];
  private readonly metaType = [0.7, 0.7, 0.7];
  private readonly metaRain = [0, 0, 0];
  private readonly metaNight = [0, 0, 0];
  private readonly metaTower = [0, 0, 0];
  private readonly metaMidOn = [0, 0, 0];
  private readonly metaLowOn = [1, 1, 1];
  private readonly outCamPos = new THREE.Vector3();
  private readonly outSunDir = new THREE.Vector3(0, 1, 0);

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
    this.stripRanges = buildStripRanges(this.height, this.stripCount, this.balanceStrips, this.warpK);
    this.memoryBytes = 3 * this.width * this.height * 8; // 3 × RGBA16F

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
    this.layers = createCloudLayers(this.snapU);
    this.texPrevNode = texture(this.rts[this.prevIdx].texture);
    this.texCurrNode = texture(this.rts[this.currIdx].texture);

    this.buildStripMaterial();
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
      prev: this.rts[this.prevIdx].texture,
      curr: this.rts[this.currIdx].texture,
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

  /** Shift cached world camera coordinates by `(dx, dz)` during a seamless town crossing (avoids a hard rebuild/cut). */
  shiftOrigin(dx: number, dz: number): void {
    for (let i = 0; i < 3; i++) {
      this.metaCam[i].x += dx;
      this.metaCam[i].z += dz;
    }
    this.snapCamPos.value.x += dx;
    this.snapCamPos.value.z += dz;
  }

  /** Build the frozen-snapshot panorama strip ray-march shader using `CloudSystem`'s exact noise/density/cirrus code. */
  private buildStripMaterial(): void {
    const u = this.snapU;
    const { sampleLayerDensity, sampleDensity, sampleCirrus } = makeCloudFieldSamplers(
      u, this.layers, this.clouds.shapeTex, this.clouds.detailTex, this.clouds.weatherTex, this.clouds.cirrusTex,
    );
    const [LOW, MID] = this.layers;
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
          Loop(taps, ({ i: li }: { i: N }) => {
            const lp = pNow.add(u.sunDir.mul(lStep.mul(float(li).add(0.55))));
            sunOD.addAssign(sampleDensity(lp, false).mul(lStep));
            lStep.mulAssign(1.65);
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

      // Deterministic spatial IGN jitter keyed strictly to panorama texel coord (zero temporal flicker or strip seams!).
      const px = floor(vec2(suv.x.mul(wVal), suv.y.mul(hVal)));
      const jitter = fract(float(52.9829189).mul(fract(dot(px, vec2(0.06711056, 0.00583715))))).toVar();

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
            const baseStep = clamp(marchLen.div(STEPS), float(24.0), float(420.0)).toVar();
            const t = tStart.add(baseStep.mul(jitter)).toVar();
            const profT = max(L.T, float(300.0)).toVar();
            const inCloud = float(0).toVar();
            const emptyRun = float(0).toVar();

            Loop(STEPS, () => {
              If(t.greaterThan(tEnd).or(trans.lessThan(0.018)), () => { Break(); });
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
                  const sunOD = sunCone(pNow, L).toVar();
                  const hFrac = clamp(pNow.y.sub(L.base).div(profT), 0, 1).toVar();
                  const oct0 = exp(sunOD.negate().mul(1.22));
                  const oct1 = exp(sunOD.negate().mul(0.42)).mul(0.56);
                  const oct2 = exp(sunOD.negate().mul(0.16)).mul(0.28);
                  const powder = float(1.0).sub(exp(sunOD.negate().mul(2.2))).mul(0.58).add(0.42);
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

                  const vertAo = mix(float(0.27), float(1.0), smoothstep(0.0, 0.72, hFrac));
                  const selfAo = mix(float(0.38), float(1.0), exp(sunOD.negate().mul(0.26)));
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
    this.metaTime[idx] = src.time.value;
    this.metaWind[idx] = src.wind.value;
    this.metaCam[idx].copy(cameraPos);
    this.metaSun[idx].copy(src.sunDir.value);
    this.metaCov[idx] = src.coverage.value;
    this.metaType[idx] = src.type.value;
    this.metaRain[idx] = src.rain.value;
    this.metaNight[idx] = src.night.value;
    this.metaTower[idx] = src.towering.value;
    this.metaMidOn[idx] = src.midOn.value;
    this.metaLowOn[idx] = src.lowOn.value;
  }

  /** Detect abrupt jumps (teleport, hour jump, cloud preset swap) that should rebuild instantly instead of crossfading. */
  private isCut(cameraPos: THREE.Vector3): boolean {
    const src = this.clouds.uniforms;
    const c = this.currIdx;
    return cameraPos.distanceToSquared(this.metaCam[c]) > 250 * 250
      || this.metaSun[c].angleTo(src.sunDir.value) > 0.08
      || Math.abs(this.metaCov[c] - src.coverage.value) > 0.15
      || Math.abs(this.metaType[c] - src.type.value) > 0.22
      || Math.abs(this.metaRain[c] - src.rain.value) > 0.25
      || Math.abs(this.metaNight[c] - src.night.value) > 0.2
      || Math.abs(this.metaTower[c] - src.towering.value) > 0.25
      || this.metaMidOn[c] !== src.midOn.value
      || this.metaLowOn[c] !== src.lowOn.value;
  }

  /** Draw strip `s` into `this.rts[targetIdx]` using Three r186 render-target viewport + scissor. */
  private drawStrip(renderer: THREE.Renderer, targetIdx: number, s: number): void {
    const rt = this.rts[targetIdx];
    const range = this.stripRanges[s];
    savedState = THREE.RendererUtils.resetRendererState(renderer, savedState);
    const prevScissor = renderer.getScissorTest();
    try {
      renderer.autoClear = false;
      rt.viewport.set(0, 0, this.width, this.height);
      rt.scissor.set(0, range.y0, this.width, range.rows);
      rt.scissorTest = true;
      stripQuad.material = this.stripMat;
      renderer.setRenderTarget(rt);
      renderer.setScissorTest(true);
      stripQuad.render(renderer);
    } finally {
      rt.scissorTest = false;
      rt.viewport.set(0, 0, this.width, this.height);
      rt.scissor.set(0, 0, this.width, this.height);
      renderer.setScissorTest(prevScissor);
      THREE.RendererUtils.restoreRendererState(renderer, savedState);
    }
  }

  /** Rebuild the entire sky picture immediately into `curr` (and copy into `prev` by rendering both? No: alias `prev = curr` after full fill). */
  buildFullNow(renderer: THREE.Renderer, cameraPos: THREE.Vector3): void {
    const t0 = performance.now();
    this.captureSnapshot(this.currIdx, cameraPos);
    for (let s = 0; s < this.stripCount; s++) this.drawStrip(renderer, this.currIdx, s);
    // Keep `prev` equal to `curr` until the next cycle finishes so blend = 0..1 never crossfades stale clouds.
    this.metaTime[this.prevIdx] = this.metaTime[this.currIdx];
    this.metaWind[this.prevIdx] = this.metaWind[this.currIdx];
    this.metaCam[this.prevIdx].copy(this.metaCam[this.currIdx]);
    this.metaSun[this.prevIdx].copy(this.metaSun[this.currIdx]);
    this.metaCov[this.prevIdx] = this.metaCov[this.currIdx];
    this.metaType[this.prevIdx] = this.metaType[this.currIdx];
    this.metaRain[this.prevIdx] = this.metaRain[this.currIdx];
    this.metaNight[this.prevIdx] = this.metaNight[this.currIdx];
    this.metaTower[this.prevIdx] = this.metaTower[this.currIdx];
    this.metaMidOn[this.prevIdx] = this.metaMidOn[this.currIdx];
    this.metaLowOn[this.prevIdx] = this.metaLowOn[this.currIdx];
    this.texPrevNode.value = this.rts[this.currIdx].texture;
    this.texCurrNode.value = this.rts[this.currIdx].texture;
    this.uBlend.value = 1;
    this.stripIdx = 0;
    this.cycleStartMs = performance.now();
    if (!this.initialized) {
      this.initialized = true;
      this.compileMs = performance.now() - t0;
    }
    this.completedPictures++;
  }

  /** Advance one strip per frame (or rebuild synchronously on first frame / hard cut) and centre the dome on `cameraPos`. */
  update(renderer: THREE.Renderer, cameraPos: THREE.Vector3): void {
    this.mesh.position.copy(cameraPos);
    if (!this.initialized || this.isCut(cameraPos)) {
      this.lastWasCut = true;
      this.buildFullNow(renderer, cameraPos);
      return;
    }
    this.lastWasCut = false;
    if (this.stripIdx === 0) {
      this.captureSnapshot(this.buildIdx, cameraPos);
      this.cycleStartMs = performance.now();
    }
    this.drawStrip(renderer, this.buildIdx, this.stripIdx);
    this.stripIdx++;
    if (this.stripIdx >= this.stripCount) {
      // Rotate ring atomically: old `curr` becomes `prev`, finished `build` becomes `curr`, blend resets 1 → 0 (C⁰ continuous!).
      const oldPrev = this.prevIdx;
      this.prevIdx = this.currIdx;
      this.currIdx = this.buildIdx;
      this.buildIdx = oldPrev;
      this.texPrevNode.value = this.rts[this.prevIdx].texture;
      this.texCurrNode.value = this.rts[this.currIdx].texture;
      this.uBlend.value = 0;
      this.stripIdx = 0;
      this.completedPictures++;
      this.lastCycleSeconds = Math.max(0, (performance.now() - this.cycleStartMs) / 1000);
    } else {
      this.uBlend.value = this.stripIdx / this.stripCount;
    }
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
    for (const rt of this.rts) rt.dispose();
  }
}
