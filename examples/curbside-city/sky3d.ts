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
 *    puddles (`puddles.ts`); the shadows on the ground and what the sun's glare shines through are the same clouds.
 *  - From above, where no sky is seen but in reflections, a strip is drawn every {@link OVERHEAD_STRIDE}th frame.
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
/** Frames a strip in the view from above: the sky is only in the cars, the puddles and the sea. */
const OVERHEAD_STRIDE = 8;
/** What is left of a surface's colour deep in a cloud's shadow (the painted clouds' shadows: 0.7). */
const SHADE = 0.66;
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

/** `painted-rich` cloud shading on WebGL 2 desktop tiers, for comparison: only with `?richClouds=1`. */
export function wantsRichPaintedClouds(isWebGPU: boolean, tier: QualityTier, param: string | null): boolean {
  return !isWebGPU && (tier === 'high' || tier === 'ultra') && param === '1';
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
  /** Of the day's heaps, how many are there: far from a town's light they thin out at night, for the stars. */
  heapShare: number;
  rain: number;
  /** How fast the clouds go over, m/s. */
  drift: number;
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
  // Day-to-day variety: some days only the great heaps, others full of groups and scraps.
  const dayCover = +(0.45 + hc * 0.55).toFixed(3);
  return {
    offsetX: Math.round((hx - 0.5) * 17000),
    offsetZ: Math.round((hz - 0.5) * 17000),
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
  const fairDayCov = Math.min(0.34, basePreset.cloudCoverage * 0.56);
  const fairCov = hasAurora
    ? lerp(fairDayCov, 0.205, night)
    : fairDayCov * (1 - 0.12 * night);
  const sunsetCov = Math.min(0.42, warmPreset.cloudCoverage * 0.68);
  const baseCov = lerp(fairCov, sunsetCov, sunset * (1 - night * 0.85));
  const overcastCov = lerp(0.84, 0.91, Math.max(storminess, snowiness * 0.5));
  const coverage = lerp(baseCov, overcastCov, wetOvercast);
  const heapMix = lerp(hasAurora ? lerp(1, 0.35, night) : 1, 0, wetOvercast);

  const fairType = Math.max(0.76, basePreset.cloudType);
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
    lerp(1680, 1580, sunset),
    snowiness > storminess ? 980 : 1080,
    wetOvercast,
  );
  // Real fair-weather cumulus towers (~1460–1600 m deep over broad flat bases; distant heroes ~20–32% width, overhead < 25%).
  const depth = lerp(1600, snowiness > storminess ? 1650 : 3200, wetOvercast);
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
    heapShare: skySpec.dark ? 1 - 0.6 * night : 1,
    rain: Math.max(rain, storm * 0.4, snow * 0.55),
    drift: 13.8 + Math.max(rain, storm) * 13.6 + snow * 4,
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
  uShadowSpan: N;
  uShadowOn: N;
  emptyPano: THREE.DataTexture;
  emptyShadow: THREE.DataTexture;
  /** The places being played or got ready that draw with it. The last one to go lets go of its memory. */
  users: Set<CurbsideSky3d>;
  /** Which day it is, and the hour it was: they go over to the next town. */
  day: number;
  prevHour: number;
  sampleCloud: (dir: N) => N;
  /** The same for a mirror: one look at each picture instead of five. */
  sampleMirrored: (dir: N) => N;
  sampleShadow: (xz: N) => N;
}

const queryParam = (name: string): string | null => (typeof location === 'undefined' ? null : new URLSearchParams(location.search).get(name));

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
  const uShadowSpan = uniform(1);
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

  const sampleOnce = (texNode: N, uv: N): N => texNode.sample(uv).level(float(0));
  const sampler = (look: (texNode: N, uv: N) => N) => (dir: N): N => {
    const d = normalize(dir).toVar();
    const el = asin(clamp(d.y, 0, 1)).toVar();
    const uNorm = el.mul(invHalfPi);
    const vRaw = k.mul(uNorm).div(float(1).add(k.sub(1).mul(uNorm)));
    const v = vRaw.mul(vScale).add(vBias);
    const uCoord = atan(d.x, select(abs(d.x).add(abs(d.z)).lessThan(1e-5), float(-1), d.z.negate())).mul(invTwoPi).add(0.5);
    const uv = vec2(uCoord, v);
    const p0: N = look(texPrevNode, uv);
    const p1: N = look(texCurrNode, uv);
    const blended: N = mix(p0, p1, uBlend).toVar();
    // Soft HDR knee keeps backlit silver-lining rims luminous without clipping into blocky bloom squares.
    const pk: N = max(blended.r, max(blended.g, blended.b));
    const knee: N = float(1).div(pk.mul(0.28).add(1));
    return mix(vec4(0, 0, 0, 1), vec4(blended.rgb.mul(knee), blended.a), uOn);
  };

  const sampleShadow = (xz: N): N => {
    const suv = xz.sub(uShadowCenter).div(uShadowSpan).add(0.5).toVar();
    const edge = max(abs(suv.x.sub(0.5)), abs(suv.y.sub(0.5)));
    const inside = float(1).sub(smoothstep(0.45, 0.50, edge)).mul(uShadowOn);
    const tr = shadowTexNode.sample(clamp(suv, 0, 1)).level(float(0)).r;
    return vec2(mix(float(SHADE), float(1), tr), inside);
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
    uShadowSpan,
    uShadowOn,
    emptyPano,
    emptyShadow,
    users: new Set(),
    day: Number(queryParam('day')) || 0,
    prevHour: -1,
    sampleCloud: sampler(sampleRing),
    sampleMirrored: sampler(sampleOnce),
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
}

/** `user` draws with it no more. When nobody does, its memory is let go. */
function leaveSlot(slot: Sky3dSlot, user: CurbsideSky3d): void {
  slot.users.delete(user);
  if (slot.owner === user) slot.owner = null;
  if (slot.users.size || !slot.cached) return;
  slot.texPrevNode.value = slot.texCurrNode.value = slot.emptyPano;
  slot.shadowTexNode.value = slot.emptyShadow;
  slot.uOn.value = slot.uShadowOn.value = 0;
  slot.cached.dispose();
  slot.cached = null;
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
  /** Toward the light that throws the shadows. */
  light: ArrayLike<number>;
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
const lightTmp = new THREE.Vector3();
const violetTmp = new THREE.Color();
const luminance = (c: THREE.Color): number => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
/** The colour of the painted clouds at night (`island/sky.ts`), of luminance 1. */
const NIGHT_VIOLET = new THREE.Color(0.18, 0.18, 0.28);
NIGHT_VIOLET.multiplyScalar(1 / luminance(NIGHT_VIOLET));
/** And so much brighter, to stand out against a sky of the same hue. */
const NIGHT_LIFT = 1.5;

/** Per-session controller wrapping the page-owned `CachedSkyClouds` slot. */
export class CurbsideSky3d {
  readonly eligibleAtBoot: boolean;
  private readonly slot: Sky3dSlot;
  private active = false;
  private pausedByOverhead = false;
  private loaded = false;
  private loadMs = 0;
  private lastMapping: MappedCloudState | null = null;
  private cloudTime = 0;
  private cloudClockInit = false;
  /** `?cloudCover=`: how many heaps there are, whatever day it is. */
  private readonly coverParam = queryParam('cloudCover');
  /** What the town's own cloud system had on before the 3D clouds took it over. */
  private had: { lightMap: boolean; skyProbes?: boolean } | null = null;

  constructor(
    private readonly renderer: THREE.Renderer,
    private isWebGPU: boolean,
    tier: QualityTier,
    /** Whether this session is a background `NextPlace` standby (never steals the live slot until `takeOver`). */
    private isStandby = false,
  ) {
    // (`?clouds3d=0`: the painted ones, to compare.)
    this.eligibleAtBoot = isSky3dEligible(isWebGPU, tier) && queryParam('clouds3d') !== '0';
    this.slot = getOrCreateSlot(renderer);
    if (this.eligibleAtBoot) {
      // Install additive surface hooks BEFORE Curbside builds paving/ground/building materials so
      // `phone`, `low`, `medium`, and WebGL 2 stay 100% pixel-for-pixel untouched!
      setCloudShadow3dHook(this.slot.sampleShadow);
      setPuddleSkyHook(this.slot.sampleMirrored);
    } else {
      setCloudShadow3dHook(null);
      setPuddleSkyHook(null);
    }
  }

  /** Sampler passed into `islandSky` on eligible WebGPU desktop sessions only. */
  get cloudSample(): ((dir: N) => N) | null {
    return this.eligibleAtBoot ? this.slot.sampleCloud : null;
  }

  /** The same for what mirrors the sky: the sea and the cars' paint and glass. */
  get mirroredClouds(): ((dir: N) => N) | null {
    return this.eligibleAtBoot ? this.slot.sampleMirrored : null;
  }

  /** What the clouds let through toward `to`, 0 … 1, for the sun's glare; `painted`: what the painted ones do, while those are drawn. */
  get letThrough(): ((to: N, painted: N) => N) | null {
    const { uOn, sampleMirrored } = this.slot;
    return this.eligibleAtBoot ? (to, painted) => mix(painted, sampleMirrored(to).a, uOn) : null;
  }

  /** Active flag exposed to HUD/diagnostics. */
  get isActive(): boolean {
    return this.active;
  }

  /** Promote a standby `NextPlace` session to live ownership after `takeOver`. */
  activate(sky: GameSky, islandSky: IslandSky): void {
    this.isStandby = false;
    const { slot } = this;
    if (!this.active || !slot.cached || !sky.cloudSystem) return;
    slot.owner = this;
    slot.cached.setCloudSource(sky.cloudSystem);
    this.syncSlotTextures();
    slot.uOn.value = 1;
    islandSky.setCloud3dActive?.(true);
  }

  /** The town's own cloud system only keeps the uniforms from here on: the pictures are drawn from them. */
  private takeClouds(sky: GameSky): void {
    const { quality } = sky.cloudSystem!;
    this.had ??= { lightMap: quality.lightMap, skyProbes: quality.skyProbes };
    quality.lightMap = quality.skyProbes = false;
    sky.externalClouds = sky.skipCloudUpdate = true;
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
    light: ArrayLike<number>,
    /** Between two pieces of work, for a town got ready while another is played. */
    breathe: () => Promise<void>,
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

    this.takeClouds(sky);
    const { slot } = this;
    slot.users.add(this);
    if (this.isStandby && slot.cached) {
      // Got ready while another town is played: it has that one's pictures. (Or they would go with that town, and the
      // shaders that draw them be built again on the first frames here.)
      for (const _ of slot.cached.adopt(this.renderer)) await breathe();
    } else {
      const t0 = performance.now();
      if (!slot.cached) {
        const { CachedSkyClouds: Clouds } = await import('../../src/webgpu/sky/cachedSkyClouds');
        await breathe(); // (Back in this town's own page and world.)
        slot.cached ??= new Clouds(cs, SKY3D_CONFIG);
      }
      const { cached } = slot;
      cached.setCloudSource(cs);
      this.loadMs = performance.now() - t0;
      this.syncCloudUniforms(camera, sky, fog, stormSky, mapId, hour, rain, snow, mode, cityGlow, 0, false);
      if (!cached.completedPictures) {
        if (this.isStandby) for (const _ of cached.buildSlowly(this.renderer, camera.position)) await breathe();
        else cached.buildFullNow(this.renderer, camera.position);
      }
      // (At night too: or its shader would be made in play, at dawn.)
      cached.updateShadow(this.renderer, camera.position, lightTmp.fromArray(light));
      if (!this.isStandby) slot.owner = this;
      this.syncSlotTextures();
      slot.uOn.value = 1;
      slot.uShadowOn.value = sky.night < 0.98 ? 1 : 0;
    }
    this.loaded = true;
    this.active = true;
    islandSky.setCloud3dActive?.(true);
  }

  /** Disable 3D clouds cleanly (e.g. Settings switch `high -> phone`), leaving painted clouds active with no black sky. */
  deactivate(sky: GameSky, islandSky: IslandSky): void {
    this.active = this.loaded = false;
    this.pausedByOverhead = false;
    this.giveBack(sky);
    if (!this.isStandby) this.slot.uOn.value = this.slot.uShadowOn.value = 0;
    leaveSlot(this.slot, this);
    islandSky.setCloud3dActive?.(false);
  }

  private giveBack(sky: GameSky): void {
    sky.externalClouds = sky.skipCloudUpdate = false;
    if (this.had && sky.cloudSystem) Object.assign(sky.cloudSystem.quality, this.had);
    this.had = null;
  }

  /** Once a frame: the next piece of the sky, and the shadows on the ground. */
  update(args: Sky3dUpdateArgs): void {
    if (!this.active || this.isStandby || this.slot.owner !== this) return;
    const { cached } = this.slot;
    if (!cached || !args.sky.cloudSystem) return;
    this.pausedByOverhead = !args.islandSky.mesh.visible;

    const dt = args.paused ? 0 : Math.min(args.dt, 0.25);
    this.syncCloudUniforms(
      args.camera, args.sky, args.fog, args.stormSky, args.mapId, args.hour, args.rain, args.snow, args.mode, args.cityGlow, dt, this.pausedByOverhead,
    );
    cached.update(this.renderer, args.camera.position);
    const lit = args.sky.night < 0.98;
    if (lit) cached.updateShadow(this.renderer, args.camera.position, lightTmp.fromArray(args.light));
    this.syncSlotTextures();
    this.slot.uOn.value = 1;
    this.slot.uShadowOn.value = lit ? 1 : 0;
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
    fromAbove: boolean,
  ): void {
    const cs = sky.cloudSystem!;
    const cached = this.slot.cached!;
    const mapped = mapCurbsideCloudState({ mapId, hour, night: sky.night, rain, snow, stormCloud: stormSky.cloud, mode });
    this.lastMapping = mapped;

    // The clouds' own clock runs with the wind, at a wind of 1 for the shader: turning up the wind in there would move
    // everything that has drifted by since the start, all at once.
    if (!this.cloudClockInit) {
      this.cloudClockInit = true;
      this.cloudTime = cached.completedPictures > 0 ? cached.getDisplayedState().time : 0;
    } else this.cloudTime += dt * (mapped.drift / 21);
    const closedStorm = mapped.heapMix < 0.20 && mapped.rain > 0.45;
    cached.setPacing(Math.max(closedStorm ? 4 : 1, fromAbove ? OVERHEAD_STRIDE : 1), closedStorm);
    const { slot } = this;
    if (slot.prevHour > 20 && hour < 4) slot.day++;
    slot.prevHour = hour;
    const xform = cloudHeapTransformFor(mapId, slot.day);
    cached.setHeapTransform(xform.offsetX, xform.offsetZ, xform.angleRad);
    cached.setHeapDayCover(this.coverParam !== null ? Number(this.coverParam) : xform.dayCover * mapped.heapShare);
    cached.setHeapMix(mapped.heapMix);

    // 1. The town's cloud system takes the weather into its uniforms. It draws nothing of its own.
    cs.update(
      this.renderer as THREE.WebGPURenderer,
      camera,
      this.cloudTime,
      1,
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
        shadows: false,
      },
    );

    // 2. Harmonize cloud lighting palette with Curbside's own keyframe sky, fog, cityGlow (blackout), snow, and storm.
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
      // The painted clouds' violet, as bright as the moon and the town make them: the moon alone leaves them a murky teal.
      const violet = 0.85 * night * (1 - stormAmt);
      for (const c of [skyTopTmp, skyShadowTmp, skyHorizTmp, sunTmp, cirrusTmp]) {
        c.lerp(violetTmp.copy(NIGHT_VIOLET).multiplyScalar(NIGHT_LIFT * luminance(c)), violet);
      }
    }
    cs.uniforms.skyTop.value.copy(skyTopTmp);
    cs.uniforms.skyShadow.value.copy(skyShadowTmp);
    cs.uniforms.skyHoriz.value.copy(skyHorizTmp);
    cs.uniforms.sunCol.value.copy(sunTmp);
    cs.uniforms.cirrusCol.value.copy(cirrusTmp);
    // Lightning is drawn at once in `islandSky`, not baked into the strips.
    cs.uniforms.lightning.value.w = 0;
  }

  private syncSlotTextures(): void {
    const cached = this.slot.cached;
    if (!cached) return;
    const p = cached.getPanoramaTextures();
    this.slot.texPrevNode.value = p.prev;
    this.slot.texCurrNode.value = p.curr;
    this.slot.uBlend.value = p.blend;
    const shadow = cached.getShadowMap();
    this.slot.shadowTexNode.value = shadow.texture;
    this.slot.uShadowCenter.value.copy(shadow.centre);
    this.slot.uShadowSpan.value = shadow.span;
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

  /** Detach this session: the clouds stay for the one that took over, and go with the last one. */
  dispose(sky?: GameSky): void {
    if (sky) this.giveBack(sky);
    leaveSlot(this.slot, this);
    this.active = false;
  }
}
