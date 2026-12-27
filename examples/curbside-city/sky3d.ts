/**
 * Curbside City 3D clouds controller (`examples/curbside-city/sky3d.ts`).
 *
 * Isolates all WebGPU `CachedSkyClouds` integration, weather/clock mapping, page-level crossing/device-recovery
 * ownership, and surface reflection/shadow hooks outside `game.ts`:
 *  - Strictly WebGPU `high` and `ultra` only: `phone`, `low`, `medium`, and WebGL 2 never import or fetch the
 *    `cachedSkyClouds` chunk and keep Curbside's exact original painted-sky shaders pixel-for-pixel untouched.
 *  - Composites the triple-buffered `1024×256` `RGBA16F` strip-renewed sky panorama inline inside `islandSky`
 *    (zero double sky, zero extra full-screen dome draw, preserving stars/moon/aurora/ridges/skyline/haze order).
 *  - Shares the exact same panorama texture pair with `StormSea`, car clear-coat/glass (`carFinish`), and wet-street
 *    puddles (`puddles.ts`), and syncs `CloudSystem.shadowRT` to `getDisplayedState().time` so ground shadows fit the
 *    displayed blended 3D clouds even when the clock runs fast.
 *  - Skips strip & shadow updates completely when `islandSky.mesh.visible === false` (overhead view = 0 ms).
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import type { QualityTier } from '../../src/index';
import type { GameSky } from '../../src/webgpu';
import { CLOUD_PRESETS, type CloudSystem } from '../../src/webgpu/sky/clouds';
import type { CachedSkyClouds, CachedSkyDisplayedState } from '../../src/webgpu/sky/cachedSkyClouds';
import type { CurbsideWeatherMode } from './curbsidePhase6';
import type { CurbsideMapId } from './places/index';
import { placeFor } from './places/index';
import type { IslandSky, StormSky } from './island/sky';
import { setCloudShadow3dHook, setPuddleSkyHook } from './island/ubTsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { abs, asin, atan, clamp, float, max, mix, normalize, select, smoothstep, texture, uniform, vec2, vec3, vec4 } = TSL as any;

const HALF_PI = Math.PI * 0.5;
const TWO_PI = Math.PI * 2;
const SHADOW_SPAN = 900.0;
const PANORAMA_W = 1536;
const PANORAMA_H = 384;
const PANORAMA_WARP_K = 2.3;
const PANORAMA_STRIPS = 24;

export const SKY3D_CONFIG = {
  width: PANORAMA_W,
  height: PANORAMA_H,
  warpK: PANORAMA_WARP_K,
  strips: PANORAMA_STRIPS,
  balanceStrips: true,
  lowSteps: 56,
  midSteps: 18,
  lightTaps: 4,
  fairWeatherHeaps: true,
} as const;

/** Only desktop WebGPU tiers (`high`, `ultra`) load and run `CachedSkyClouds`. */
export function isSky3dEligible(isWebGPU: boolean, tier: QualityTier): boolean {
  return isWebGPU && (tier === 'high' || tier === 'ultra');
}

/** Optional `painted-rich` cloud shading on WebGL 2 desktop tiers (enabled by default; `?richClouds=0` restores legacy painted). */
export function wantsRichPaintedClouds(isWebGPU: boolean, tier: QualityTier, param: string | null): boolean {
  return !isWebGPU && (tier === 'high' || tier === 'ultra') && param !== '0';
}

export interface CurbsideCloudInput {
  mapId: CurbsideMapId;
  hour: number;
  night: number;
  rain: number;
  snow: number;
  stormCloud: number;
  mode: CurbsideWeatherMode;
}

export interface MappedCloudState {
  coverage: number;
  type: number;
  density: number;
  silver: number;
  cirrus: number;
  altitude: number;
  depth: number;
  towering: number;
  heapMix: number;
  rain: number;
  wind: number;
  mid: {
    coverage: number;
    altitude: number;
    depth: number;
    type: number;
    density: number;
  };
}

const smooth01 = (x: number): number => {
  const t = x <= 0 ? 0 : x >= 1 ? 1 : x;
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Deterministic town + day transform so no two towns or consecutive days share the same heap layout. */
export function cloudHeapTransformFor(mapId: CurbsideMapId, day = 0): { offsetX: number; offsetZ: number; angleRad: number; dayCover: number } {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < mapId.length; i++) {
    h ^= mapId.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  const d = Math.floor(day) | 0;
  const hx = ((h ^ Math.imul(d + 11, 374761393)) >>> 0) / 4294967296;
  const hz = ((Math.imul(h, 668265263) ^ Math.imul(d + 29, 2246822519)) >>> 0) / 4294967296;
  const ha = ((Math.imul(h, 1274126177) ^ Math.imul(d + 47, 3266489917)) >>> 0) / 4294967296;
  const hc = ((Math.imul(h, 2246822519) ^ Math.imul(d + 71, 668265263)) >>> 0) / 4294967296;
  // Day-to-day variety: some days nearly clear (few isolated hero heaps), others full of groups and scraps.
  const dayCover = +(0.26 + hc * 0.74).toFixed(3);
  return {
    offsetX: Math.round((hx - 0.5) * 19600),
    offsetZ: Math.round((hz - 0.5) * 19600),
    angleRad: +(ha * Math.PI * 2).toFixed(4),
    dayCover,
  };
}

/**
 * Map Curbside's continuous weather and clock state to `CloudSystem` parameters with zero step jumps.
 * `mid` stays enabled (`coverage` smoothly lowered when clear) so weather transitions never trigger hard cuts.
 */
export function mapCurbsideCloudState(input: CurbsideCloudInput): MappedCloudState {
  const skySpec = placeFor(input.mapId).look.sky;
  const basePreset = CLOUD_PRESETS[skySpec.clouds] ?? CLOUD_PRESETS['Fair-weather cumulus'];
  const warmPreset = CLOUD_PRESETS['Dramatic sunset'];
  const stormPreset = CLOUD_PRESETS['Towering thunderheads'];
  const hasAurora = skySpec.show === 'aurora';

  const hour = ((input.hour % 24) + 24) % 24;
  const night = clamp01(input.night);
  const rain = clamp01(input.rain);
  const snow = clamp01(input.snow);
  const storm = clamp01(input.stormCloud);
  // Sunset/sunrise warmth and cloud build-up strictly within ~1 hour of sunrise (6:30) or sunset (18:30).
  const sunset = Math.max(0, 1 - Math.min(Math.abs(hour - 6.5), Math.abs(hour - 18.5)) / 1.2);

  // Continuous weather weights: overcast combines rain, snow and passing storm fronts smoothly.
  const storminess = smooth01(Math.max(storm, rain * 0.92 + (input.mode === 'storm' ? 0.12 * rain : 0)));
  const snowiness = smooth01(snow * 1.15);
  const wetOvercast = smooth01(Math.max(storminess, snowiness * 0.9));

  // Clear skies use discrete cumulus heaps (`heapMix = 1`) separated by wide blue lanes — never thinned-out wisps.
  // Rain, snow and storm fronts smoothly fade `heapMix → 0` into the continuous overcast continent weather map.
  const isLowKey = input.mapId === 'lowkey';
  const isSterling = input.mapId === 'sterling';
  const fairDayCov = isLowKey
    ? Math.min(0.27, basePreset.cloudCoverage * 0.50)
    : Math.min(0.34, basePreset.cloudCoverage * 0.56);
  const fairCov = hasAurora
    ? lerp(fairDayCov, 0.205, night)
    : fairDayCov * (1 - 0.12 * night);
  const sunsetCov = Math.min(0.42, warmPreset.cloudCoverage * 0.68);
  const baseCov = lerp(fairCov, sunsetCov, sunset * (1 - night * 0.85));
  const overcastCov = lerp(0.84, 0.91, Math.max(storminess, snowiness * 0.5));
  const coverage = lerp(baseCov, overcastCov, wetOvercast);
  const heapMix = lerp(hasAurora ? lerp(1, 0.35, night) : 1, 0, wetOvercast);

  const fairType = isSterling ? 0.68 : Math.max(0.76, basePreset.cloudType);
  const baseType = lerp(fairType, warmPreset.cloudType, sunset * (1 - night * 0.6));
  const weatherType = snowiness > storminess ? lerp(0.24, 0.16, snowiness) : lerp(0.72, 0.96, storminess);
  const type = lerp(baseType, weatherType, wetOvercast);

  const baseDensity = lerp(
    hasAurora ? lerp(2.05, 0.68, night) : 2.05,
    1.95,
    sunset,
  );
  const density = lerp(baseDensity, snowiness > storminess ? 0.92 : stormPreset.cloudDensity, wetOvercast);

  const baseSilver = lerp(basePreset.cloudSilver, warmPreset.cloudSilver, sunset);
  const silver = lerp(baseSilver, snowiness > storminess ? 0.65 : 1.1, wetOvercast);

  // Almost no cirrus or mid-deck streaks in fair weather; opening is strictly the blue lanes between cumulus heaps.
  const cirrus = lerp(
    lerp(0.0, 0.04, sunset) * (1 - night),
    0.24,
    wetOvercast,
  );
  const altitude = lerp(
    lerp(isSterling ? 1620 : 1680, 1580, sunset),
    snowiness > storminess ? 980 : 1080,
    wetOvercast,
  );
  // Real fair-weather cumulus towers (~1460–1600 m deep over broad flat bases; distant heroes ~20–32% width, overhead < 25%).
  const depth = lerp(isSterling ? 1460 : 1600, snowiness > storminess ? 1650 : 3200, wetOvercast);
  const towering = smooth01((Math.max(storm, rain) - 0.35) / 0.55) * (1 - snowiness * 0.85);

  const midCov = lerp(
    hasAurora ? lerp(0.015, 0.16, night) : 0.015,
    0.64,
    wetOvercast,
  );
  const midDens = lerp(
    hasAurora ? lerp(0.0, 0.55, night) : 0.0,
    1.15,
    wetOvercast,
  );
  return {
    coverage,
    type,
    density,
    silver,
    cirrus,
    altitude,
    depth,
    towering,
    heapMix,
    rain: Math.max(rain, storm * 0.4, snow * 0.55),
    wind: 0.55 + Math.max(rain, storm) * 0.85 + snow * 0.25,
    mid: {
      coverage: midCov,
      altitude: snowiness > storminess ? 2800 : 3500,
      depth: snowiness > storminess ? 900 : 820,
      type: 0.32,
      density: midDens,
    },
  };
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

/** Tiny 1×1 transparent-white fallback panorama `(0, 0, 0, 1)` before the first strip build completes. */
function makeEmptyPanoramaTex(): THREE.DataTexture {
  const half = new Uint16Array([0, 0, 0, THREE.DataUtils.toHalfFloat(1)]);
  const t = new THREE.DataTexture(half, 1, 1, THREE.RGBAFormat, THREE.HalfFloatType);
  t.name = 'curbside-sky3d-empty';
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

function makeEmptyShadowTex(): THREE.DataTexture {
  const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat);
  t.name = 'curbside-sky3d-shadow-empty';
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

/**
 * Page-owned slot keyed by `THREE.Renderer` so town crossings transfer one live `CachedSkyClouds`
 * (zero shader recompile, zero doubled VRAM, zero sky cut) and lost-device rebuilds create a fresh one.
 */
interface Sky3dSlot {
  renderer: THREE.Renderer;
  cached: CachedSkyClouds | null;
  owner: CurbsideSky3d | null;
  texPrevNode: N;
  texCurrNode: N;
  uBlend: N;
  uOn: N;
  shadowTexNode: N;
  uShadowCenter: N;
  uShadowOn: N;
  emptyPano: THREE.DataTexture;
  emptyShadow: THREE.DataTexture;
  sampleCloud: (dir: N) => N;
  sampleShadow: (xz: N) => N;
}

const SLOTS = new WeakMap<THREE.Renderer, Sky3dSlot>();

function getOrCreateSlot(renderer: THREE.Renderer): Sky3dSlot {
  const existing = SLOTS.get(renderer);
  if (existing) return existing;

  const emptyPano = makeEmptyPanoramaTex();
  const emptyShadow = makeEmptyShadowTex();
  const texPrevNode = texture(emptyPano) as N;
  const texCurrNode = texture(emptyPano) as N;
  const uBlend = uniform(1);
  const uOn = uniform(0);
  const shadowTexNode = texture(emptyShadow) as N;
  const uShadowCenter = uniform(new THREE.Vector2());
  const uShadowOn = uniform(0);

  const k = float(PANORAMA_WARP_K);
  const invHalfPi = float(1 / HALF_PI);
  const invTwoPi = float(1 / TWO_PI);
  const vScale = float((PANORAMA_H - 1) / PANORAMA_H);
  const vBias = float(0.5 / PANORAMA_H);

  const du = float(0.65 / PANORAMA_W);
  const dv = float(0.65 / PANORAMA_H);
  const sampleRing = (texNode: N, uv: N): N => {
    const u = uv.x, v = uv.y;
    const vLo = clamp(v.sub(dv), vBias, float(1).sub(vBias));
    const vHi = clamp(v.add(dv), vBias, float(1).sub(vBias));
    const c0: N = texNode.sample(uv).level(float(0));
    const c1: N = texNode.sample(vec2(u.sub(du), vLo)).level(float(0));
    const c2: N = texNode.sample(vec2(u.add(du), vLo)).level(float(0));
    const c3: N = texNode.sample(vec2(u.sub(du), vHi)).level(float(0));
    const c4: N = texNode.sample(vec2(u.add(du), vHi)).level(float(0));
    return c0.mul(0.44).add(c1.add(c2).add(c3).add(c4).mul(0.14));
  };

  const sampleCloud = (dir: N): N => {
    const d = normalize(dir).toVar();
    const el = asin(clamp(d.y, 0, 1)).toVar();
    const uNorm = el.mul(invHalfPi);
    const vRaw = k.mul(uNorm).div(float(1).add(k.sub(1).mul(uNorm)));
    const v = vRaw.mul(vScale).add(vBias);
    const uCoord = atan(d.x, select(abs(d.x).add(abs(d.z)).lessThan(1e-5), float(-1), d.z.negate())).mul(invTwoPi).add(0.5);
    const uv = vec2(uCoord, v);
    const p0: N = sampleRing(texPrevNode, uv);
    const p1: N = sampleRing(texCurrNode, uv);
    const blended: N = mix(p0, p1, uBlend).toVar();
    // Soft HDR knee keeps backlit silver-lining rims luminous without clipping into blocky bloom squares.
    const pk: N = max(blended.r, max(blended.g, blended.b));
    const knee: N = float(1).div(pk.mul(0.28).add(1));
    return mix(vec4(0, 0, 0, 1), vec4(blended.rgb.mul(knee), blended.a), uOn);
  };

  const sampleShadow = (xz: N): N => {
    const suv = xz.sub(uShadowCenter).div(SHADOW_SPAN).add(0.5).toVar();
    const edge = max(abs(suv.x.sub(0.5)), abs(suv.y.sub(0.5)));
    const inside = float(1).sub(smoothstep(0.45, 0.50, edge)).mul(uShadowOn);
    const tr = shadowTexNode.sample(clamp(suv, 0, 1)).level(float(0)).r;
    return vec2(tr, inside);
  };

  const slot: Sky3dSlot = {
    renderer,
    cached: null,
    owner: null,
    texPrevNode,
    texCurrNode,
    uBlend,
    uOn,
    shadowTexNode,
    uShadowCenter,
    uShadowOn,
    emptyPano,
    emptyShadow,
    sampleCloud,
    sampleShadow,
  };
  SLOTS.set(renderer, slot);
  return slot;
}

/** Shift the active renderer's cached sky coordinates during a seamless town crossing (`main.ts` `takeOver`). */
export function shiftSky3dOrigin(renderer: THREE.Renderer, dx: number, dz: number): void {
  const slot = SLOTS.get(renderer);
  if (!slot?.cached) return;
  slot.cached.shiftOrigin(dx, dz);
  slot.uShadowCenter.value.x += dx;
  slot.uShadowCenter.value.y += dz;
}

export interface Sky3dStats {
  active: boolean;
  eligible: boolean;
  loaded: boolean;
  visible: boolean;
  pausedByOverhead: boolean;
  completedPictures: number;
  stripIdx: number;
  stripCount: number;
  lastCycleSeconds: number;
  compileMs: number;
  loadMs: number;
  memoryBytes: number;
  displayed: CachedSkyDisplayedState | null;
  lastMapping: MappedCloudState | null;
}

export interface Sky3dUpdateArgs {
  renderer: THREE.Renderer;
  camera: THREE.PerspectiveCamera;
  sky: GameSky;
  islandSky: IslandSky;
  fog: THREE.Fog;
  stormSky: StormSky;
  mapId: CurbsideMapId;
  hour: number;
  rain: number;
  snow: number;
  mode: CurbsideWeatherMode;
  cityGlow: number;
  simTime: number;
  dt: number;
  paused: boolean;
}

const skyTopTmp = new THREE.Color();
const skyShadowTmp = new THREE.Color();
const skyHorizTmp = new THREE.Color();
const sunTmp = new THREE.Color();
const cirrusTmp = new THREE.Color();
const crispTopDay = new THREE.Color(0.95, 1.03, 1.15);
const crispShadowDay = new THREE.Color(0.16, 0.22, 0.36);
const crispHorizDay = new THREE.Color(0.72, 0.84, 1.00);
const crispSunDay = new THREE.Color(1.06, 1.11, 1.18);
const crispCirrusDay = new THREE.Color(0.95, 0.98, 1.02);
const stormGreyDay = new THREE.Color(0.20, 0.25, 0.34);
const stormGreyNight = new THREE.Color(0.015, 0.020, 0.036);
const stormSunDay = new THREE.Color(0.46, 0.54, 0.66);
const snowTopDay = new THREE.Color(0.66, 0.74, 0.86);
const snowShadowDay = new THREE.Color(0.40, 0.48, 0.60);
const snowSunDay = new THREE.Color(0.78, 0.85, 0.96);
const stormColTmp = new THREE.Color();

/** Per-session controller wrapping the page-owned `CachedSkyClouds` slot. */
export class CurbsideSky3d {
  readonly eligibleAtBoot: boolean;
  private readonly slot: Sky3dSlot;
  private active = false;
  private pausedByOverhead = false;
  private loaded = false;
  private loadMs = 0;
  private lastMapping: MappedCloudState | null = null;
  private shadowTexBound: THREE.Texture | null = null;
  private cloudTime = 0;
  private cloudClockInit = false;
  private dayIndex = typeof location !== 'undefined' ? (Number(new URLSearchParams(location.search).get('day')) || 0) : 0;
  private prevHour = -1;
  private stormShadowFrame = 0;

  constructor(
    private readonly renderer: THREE.Renderer,
    private isWebGPU: boolean,
    tier: QualityTier,
    /** Whether this session is a background `NextPlace` standby (never steals the live slot until `takeOver`). */
    private isStandby = false,
  ) {
    this.eligibleAtBoot = isSky3dEligible(isWebGPU, tier);
    this.slot = getOrCreateSlot(renderer);
    if (this.eligibleAtBoot) {
      // Install additive surface hooks BEFORE Curbside builds paving/ground/building materials so
      // `phone`, `low`, `medium`, and WebGL 2 stay 100% pixel-for-pixel untouched!
      setCloudShadow3dHook(this.slot.sampleShadow);
      setPuddleSkyHook(this.slot.sampleCloud);
    } else {
      setCloudShadow3dHook(null);
      setPuddleSkyHook(null);
    }
  }

  /** Sampler passed into `islandSky`, `CurbsideSea`, and `carFinish` on eligible WebGPU desktop sessions only. */
  get cloudSample(): ((dir: N) => N) | null {
    return this.eligibleAtBoot ? this.slot.sampleCloud : null;
  }

  /** Active flag exposed to HUD/diagnostics. */
  get isActive(): boolean {
    return this.active;
  }

  /** Promote a standby `NextPlace` session to live ownership after `takeOver`. */
  activate(sky: GameSky, islandSky: IslandSky): void {
    this.isStandby = false;
    if (!this.active) return;
    this.slot.owner = this;
    const cs = sky.cloudSystem;
    if (cs && this.slot.cached) {
      this.slot.cached.setCloudSource(cs);
      cs.quality.lightMap = false;
      cs.quality.skyProbes = false;
      sky.externalClouds = true;
      sky.skipCloudUpdate = true;
      this.shadowTexBound = cs.shadowTexture;
      this.slot.shadowTexNode.value = cs.shadowTexture;
      this.syncSlotTextures();
    }
    islandSky.setCloud3dActive?.(true);
  }

  /** Lazily load `cachedSkyClouds`, compile, and render the initial sky BEFORE `pipeline.prewarm()` and `#cs-loader.done`. */
  async prepare(
    tier: QualityTier,
    camera: THREE.PerspectiveCamera,
    sky: GameSky,
    islandSky: IslandSky,
    fog: THREE.Fog,
    stormSky: StormSky,
    mapId: CurbsideMapId,
    hour: number,
    rain: number,
    snow: number,
    mode: CurbsideWeatherMode,
    cityGlow: number,
  ): Promise<void> {
    if (!isSky3dEligible(this.isWebGPU, tier)) {
      this.deactivate(sky, islandSky);
      return;
    }
    if (!this.eligibleAtBoot) {
      // Session booted on phone/low/medium and switched up to high/ultra in Settings: keep painted clouds
      // cleanly with zero black sky (surface hooks are compiled at map build time).
      this.deactivate(sky, islandSky);
      return;
    }
    const cs = sky.cloudSystem;
    if (!cs) return;

    cs.quality.lightMap = false;
    cs.quality.skyProbes = false;
    sky.externalClouds = true;
    sky.skipCloudUpdate = true;

    if (this.isStandby) {
      // Standby place during a road crossing shares the live session's already-rendered panorama textures read-only.
      this.active = true;
      this.loaded = !!this.slot.cached;
      this.slot.uOn.value = this.loaded ? 1 : 0;
      this.syncSlotTextures();
      islandSky.setCloud3dActive?.(this.loaded);
      return;
    }

    const t0 = performance.now();
    if (!this.slot.cached) {
      const mod = await import('../../src/webgpu/sky/cachedSkyClouds');
      this.slot.cached = new mod.CachedSkyClouds(cs, SKY3D_CONFIG);
      this.loadMs = performance.now() - t0;
    } else {
      this.slot.cached.setCloudSource(cs);
      this.loadMs = 0;
    }
    this.slot.owner = this;
    this.loaded = true;
    this.active = true;

    this.shadowTexBound = cs.shadowTexture;
    this.slot.shadowTexNode.value = cs.shadowTexture;
    this.syncCloudUniforms(camera, sky, fog, stormSky, mapId, hour, rain, snow, mode, cityGlow, 0, true);
    if (!this.slot.cached.completedPictures) {
      this.slot.cached.buildFullNow(this.renderer, camera.position);
    }
    this.syncSlotTextures();
    this.slot.uOn.value = 1;
    this.slot.uShadowOn.value = sky.night < 0.98 ? 1 : 0;
    islandSky.setCloud3dActive?.(true);
  }

  /** Disable 3D clouds cleanly (e.g. Settings switch `high -> phone`), leaving painted clouds active with no black sky. */
  deactivate(sky: GameSky, islandSky: IslandSky): void {
    this.active = false;
    this.pausedByOverhead = false;
    if (!this.isStandby) {
      this.slot.uOn.value = 0;
      this.slot.uShadowOn.value = 0;
    }
    sky.externalClouds = false;
    sky.skipCloudUpdate = false;
    islandSky.setCloud3dActive?.(false);
  }

  /** Per-frame update: skips ALL work when the sky dome is hidden (overhead view = 0.00 ms). */
  update(args: Sky3dUpdateArgs): void {
    if (!this.active || this.isStandby || this.slot.owner !== this) return;
    const cached = this.slot.cached;
    const cs = args.sky.cloudSystem;
    if (!cached || !cs) return;

    // From above (where no sky is seen), pause strip and shadow renewals completely (0.00 ms cost).
    if (!args.islandSky.mesh.visible) {
      this.pausedByOverhead = true;
      return;
    }
    this.pausedByOverhead = false;

    const dt = args.paused ? 0 : Math.min(args.dt, 0.25);
    this.syncCloudUniforms(
      args.camera, args.sky, args.fog, args.stormSky, args.mapId, args.hour, args.rain, args.snow, args.mode, args.cityGlow, dt, false,
    );
    // Keep lightning instantaneous in `islandSky` instead of baking transient flashes into panorama strips.
    cs.uniforms.lightning.value.w = 0;
    cached.update(this.renderer, args.camera.position);
    this.syncSlotTextures();
    this.slot.uOn.value = 1;
    this.slot.uShadowOn.value = args.sky.night < 0.98 ? 1 : 0;
  }

  private syncCloudUniforms(
    camera: THREE.PerspectiveCamera,
    sky: GameSky,
    fog: THREE.Fog,
    stormSky: StormSky,
    mapId: CurbsideMapId,
    hour: number,
    rain: number,
    snow: number,
    mode: CurbsideWeatherMode,
    cityGlow: number,
    dt: number,
    forceShadow: boolean,
  ): void {
    const cs = sky.cloudSystem!;
    const cached = this.slot.cached!;
    const mapped = mapCurbsideCloudState({ mapId, hour, night: sky.night, rain, snow, stormCloud: stormSky.cloud, mode });
    this.lastMapping = mapped;

    if (!this.cloudClockInit) {
      this.cloudClockInit = true;
      const prevTime = cached.completedPictures > 0 ? cached.getDisplayedState().time : 0;
      this.cloudTime = prevTime;
    } else {
      this.cloudTime += dt;
    }
    const disp = cached.completedPictures > 0 ? cached.getDisplayedState() : null;
    const shadowTime = disp && !forceShadow ? disp.time : this.cloudTime;
    const needShadows = sky.night < 0.98 && (mapped.heapMix > 0.25 || ((this.stormShadowFrame++ & 3) === 0));
    const closedStorm = mapped.heapMix < 0.20 && mapped.rain > 0.45;
    cached.setStormPacing(closedStorm ? 4 : 1, closedStorm);
    if (this.prevHour >= 0 && this.prevHour > 20 && hour < 4) this.dayIndex++;
    this.prevHour = hour;
    const xform = cloudHeapTransformFor(mapId, this.dayIndex);
    cached.setHeapTransform(xform.offsetX, xform.offsetZ, xform.angleRad);
    const dayParam = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('cloudCover') : null;
    cached.setHeapDayCover(dayParam !== null ? Number(dayParam) : xform.dayCover);

    // 1. Update `shadowRT` at the DISPLAYED blended cloud time (zero lightMap/skyProbes wasted work).
    cs.quality.lightMap = false;
    cs.quality.skyProbes = false;
    cs.update(
      this.renderer as THREE.WebGPURenderer,
      camera,
      shadowTime,
      mapped.wind,
      mapped.rain,
      sky.sunDir,
      sky.sunColor,
      sky.night,
      {
        volumetric: true,
        coverage: mapped.coverage,
        type: mapped.type,
        density: mapped.density,
        silver: mapped.silver,
        cirrus: mapped.cirrus,
        altitude: mapped.altitude,
        depth: mapped.depth,
        towering: mapped.towering,
        mid: mapped.mid,
        phase: 'Horizon (Nubis)',
        noise: 'Alligator (Nubis³)',
        shadows: needShadows,
      },
    );
    // 2. Drive the panorama strip's own clock and discrete fair-weather heap blend.
    cs.uniforms.time.value = this.cloudTime;
    cached.setHeapMix(mapped.heapMix);
    this.slot.uShadowCenter.value.copy(cs.uniforms.shadowCenter.value);
    if (this.shadowTexBound !== cs.shadowTexture) {
      this.shadowTexBound = cs.shadowTexture;
      this.slot.shadowTexNode.value = cs.shadowTexture;
    }

    // 3. Harmonize cloud lighting palette with Curbside's own keyframe sky, fog, cityGlow (blackout), snow, and storm.
    const night = clamp01(sky.night);
    const stormAmt = smooth01(Math.max(stormSky.cloud, rain * 0.85));
    const snowAmt = smooth01(snow * 1.15);
    const cityLight = THREE.MathUtils.lerp(0.26, 1.0, clamp01(cityGlow));

    skyHorizTmp.copy(fog.color);
    skyTopTmp.copy(sky.skyZenith);
    skyShadowTmp.copy(fog.color).lerp(sky.skyZenith, 0.42).multiplyScalar(THREE.MathUtils.lerp(0.76, 0.58, 1 - night));
    sunTmp.copy(sky.sunColor).multiplyScalar(THREE.MathUtils.lerp(1.0, 0.35, stormAmt * (1 - night * 0.7)));
    // Soft-cap extreme HDR key-light spikes (e.g. bright afternoon coastal sun) so backlit cloud rims never clip into visible texel steps.
    const sunPeak = Math.max(sunTmp.r, sunTmp.g, sunTmp.b);
    if (sunPeak > 1.35) sunTmp.multiplyScalar(1.35 / sunPeak);
    cirrusTmp.copy(sunTmp).lerp(skyHorizTmp, 0.25);

    // At high sun (more than ~1 hour from sunrise/sunset), keep cloud tops clean white and undersides
    // soft blue-grey even on peach/coral-tinted reef-dusk maps (Palmera, Low Key); warm tints return near dusk/dawn.
    const sunElev = Math.max(0, sky.sunDir.y);
    // Fade crisp white midday override completely off by sunY = 0.36 (~21°) so 1 h before sunset is genuinely warm side-lit!
    const dayCrisp = smooth01((sunElev - 0.36) / 0.22) * (1 - night) * (1 - stormAmt * 0.85) * (1 - snowAmt * 0.85);
    if (dayCrisp > 0.01) {
      skyTopTmp.lerp(crispTopDay, dayCrisp * 0.92);
      skyShadowTmp.lerp(crispShadowDay, dayCrisp * 0.88);
      skyHorizTmp.lerp(crispHorizDay, dayCrisp * 0.78);
      sunTmp.lerp(crispSunDay, dayCrisp * 0.92);
      cirrusTmp.lerp(crispCirrusDay, dayCrisp * 0.90);
    }

    if (snowAmt > 0.01) {
      const kSnow = snowAmt * (1 - night * 0.85);
      skyTopTmp.lerp(snowTopDay, kSnow);
      skyShadowTmp.lerp(snowShadowDay, kSnow);
      skyHorizTmp.lerp(snowTopDay, kSnow * 0.45);
      sunTmp.lerp(snowSunDay, kSnow * 0.75);
      cirrusTmp.lerp(snowSunDay, kSnow * 0.7);
    }
    if (stormAmt > 0.01) {
      stormColTmp.copy(stormGreyDay).lerp(stormGreyNight, night);
      skyTopTmp.lerp(stormColTmp, stormAmt * 0.80);
      skyShadowTmp.lerp(stormColTmp, stormAmt * 0.86);
      skyHorizTmp.lerp(stormColTmp, stormAmt * 0.35 * (1 - night * 0.5));
      sunTmp.lerp(stormSunDay, stormAmt * 0.70 * (1 - night * 0.8));
      cirrusTmp.lerp(stormSunDay, stormAmt * 0.55 * (1 - night * 0.8));
    }
    if (night > 0.01) {
      const scale = THREE.MathUtils.lerp(1.0, cityLight, night);
      skyShadowTmp.multiplyScalar(scale);
      skyHorizTmp.multiplyScalar(Math.sqrt(scale));
      // Keep moonlit silhouettes clearly readable against the night sky.
      skyTopTmp.multiplyScalar(THREE.MathUtils.lerp(1.0, 1.15, night));
      sunTmp.multiplyScalar(THREE.MathUtils.lerp(1.0, 0.55, night));
    }
    cs.uniforms.skyTop.value.copy(skyTopTmp);
    cs.uniforms.skyShadow.value.copy(skyShadowTmp);
    cs.uniforms.skyHoriz.value.copy(skyHorizTmp);
    cs.uniforms.sunCol.value.copy(sunTmp);
    cs.uniforms.cirrusCol.value.copy(cirrusTmp);
    cs.uniforms.lightning.value.w = 0;
  }

  private syncSlotTextures(): void {
    const cached = this.slot.cached;
    if (!cached) return;
    const p = cached.getPanoramaTextures();
    this.slot.texPrevNode.value = p.prev;
    this.slot.texCurrNode.value = p.curr;
    this.slot.uBlend.value = p.blend;
  }

  stats(): Sky3dStats {
    const cached = this.slot.cached;
    return {
      active: this.active,
      eligible: this.eligibleAtBoot,
      loaded: this.loaded,
      visible: !this.pausedByOverhead,
      pausedByOverhead: this.pausedByOverhead,
      completedPictures: cached?.completedPictures ?? 0,
      stripIdx: cached?.currentStrip ?? 0,
      stripCount: cached?.stripCount ?? PANORAMA_STRIPS,
      lastCycleSeconds: cached?.lastCycleSeconds ?? 0,
      compileMs: cached?.compileMs ?? 0,
      loadMs: this.loadMs,
      memoryBytes: cached?.memoryBytes ?? 0,
      displayed: cached && cached.completedPictures > 0 ? cached.getDisplayedState() : null,
      lastMapping: this.lastMapping,
    };
  }

  /** Detach this session; only clears ownership if this session currently owns the page slot. */
  dispose(sky?: GameSky): void {
    if (sky) {
      sky.externalClouds = false;
      sky.skipCloudUpdate = false;
    }
    if (this.slot.owner === this) {
      this.slot.owner = null;
      this.slot.uOn.value = 0;
      this.slot.uShadowOn.value = 0;
    }
    this.active = false;
  }
}
