/*
 * Fresnel Engine — `FireVolume` (`src/experimental/fireVolume/fireVolume.ts`):
 * Real-time sparse-voxel WebGPU volumetric fire, smoke, and explosions built on adapted
 * threejs-fire-pro solver/raymarch code (c284f0b, MIT — see ASSETS_CREDITS.md).
 *
 * Exposes the same handle workflow as `FireFx` (`start`, `move`, `setIntensity`, `stop`,
 * `clear`) plus volumetric explosion `trigger(...)`:
 *  - Only the nearest `maxVolumetricFires` active fires run in the shared sparse voxel grid
 *    capped at `maxVoxels`; distant or overflow fires transparently fall back to a linked
 *    `FireFx` particle pool so a game asks for a fire once.
 *  - Composes inside a `LateLayer` (`sceneDepth` read directly, premultiplied HDR output
 *    after TAA/motion blur and before bloom and tone mapping: zero ghosting).
 *  - Lights go through Fresnel's `FxLightSink` (zero material recompiles).
 *  - Supports rain (attenuates flame/heat, boosts white steam), wind, fog, and time of day.
 *  - Handles frame rates below 60 fps in `'realtime'` mode by stepping up to `1/30 s` per
 *    step (with configurable `maxSubsteps`, default `1` to bound GPU cost) instead of silently
 *    halving playback speed.
 *  - Automatically falls back cleanly (`create()` returns `null`) when WebGPU or
 *    `texture-formats-tier1` is unavailable, and supports non-`shader-f16` GPUs via an
 *    automatic `f32` pressure-buffer fallback.
 *  - No `GpuProfiler` / `device.createCommandEncoder` monkey-patching.
 */
import { type GPUDevice } from './engine/gpuTypes';
import { SMOKE_CUTOFF } from './engine/shaders/lighting';
import * as THREE from 'three/webgpu';
import type { FxLightSink, LateLayerExtra } from '../../vfx/effects';
import type { FireFx, FireOptions } from '../../vfx/fire';
import type { LateLayer } from '../../webgpu/post/lateLayer';
import { FireSimulation } from './library/FireSimulation';
import type { Emitter, Explosion, Force } from './library/handles';
import type { SimulationOptions, Vec3 } from './library/options';

/** Default global volumetric fire budget tuned for desktop `ultra` WebGPU tiers. */
export const FIRE_VOLUME_DEFAULT_BUDGET = {
  /** World-space voxel edge in meters (0.20 m covers ~1.95× more volume per voxel than 0.16 m, cutting Ultra burn cost sharply). */
  voxelSize: 0.20,
  /** Field cells per sparse brick side (8 gives soft plume boundaries and smooth rising flames). */
  brickSize: 8 as 8 | 16,
  /** The most voxels ALL active fires and bursts take together (128k at 0.20 m covers 1,024 m³ physical plume!). */
  maxVoxels: 128_000,
  /** Maximum continuous fires assigned to the volumetric solver at once (rest use `FireFx`). */
  maxVolumetricFires: 3,
  /** Maximum camera raymarch steps inside active brick boxes (trilinear 1-tap steps). */
  raySteps: 44,
  /** Half-resolution depth-sliced raymarch (screen-rect culled to the active boxes). */
  halfResolution: true,
  /** Hysteresis margin in meters so nearly equidistant fires do not thrash between solvers. */
  swapHysteresisMeters: 2.5,
  /** Fires further off than this are the fallback's particles, m. */
  reach: 40,
  /** Blasts, which stand higher: `trigger()` answers `-1` beyond it, m. */
  blastReach: 60,
} as const;

/**
 * From this distance on (m) the voxels are this many times `voxelSize`. (Not larger still: at 0.27 m a car's flames don't
 * rise any more, they stand around it as a ball of smoke.)
 */
const FAR_FROM = 24;
const FAR_SCALE = 1.5;
/** The view the distances above are meant for: half its height at 1 m (a camera of 50 degrees). */
const VIEW_HALF_HEIGHT = Math.tan((25 * Math.PI) / 180);

/**
 * How many times larger than `voxelSize` the voxels are for a fire or a blast `distance` meters away: a voxel should take
 * up about as much of the screen as one close by. The ceiling (`maxVoxels`) goes down with the square of it, like the part of
 * the screen the fire covers.
 */
export function fireVoxelScale(distance: number): number {
  return distance < FAR_FROM ? 1 : FAR_SCALE;
}

/**
 * How hard the voxel ceiling presses (0 to 1) on what burns on when `load` of its voxels compute. A car that burns on makes
 * smoke for ever: left alone it fills every voxel there is and stands there as a box. Thinning out in time, it stays a
 * plume that finds room.
 */
export function plumeStrain(load: number): number {
  const t = Math.max(0, Math.min(1, (load - 0.25) / 0.6));
  return t * t * (3 - 2 * t);
}

/** How long a blast stays at full peak before gentle post-blast thinning starts, s. */
export const FIRE_VOLUME_BURST_SECONDS = 4.5;
/** Nothing burning for this long: the screen-sized memory is given back, s. */
const TRIM_AFTER = 10;
/** Seconds in which a fire goes over from the particles to the volume or back. */
const SWAP_SECONDS = 0.8;
/** The smoke of what burns on loses up to this much more a second, the fuller the voxels are. */
const PLUME_THINNING = 1.45;
/** After a blast passes `FIRE_VOLUME_BURST_SECONDS`, fade gradually so dark billowing smoke stays visible past 11+ s. */
const POST_BLAST_THINNING = 0.22;
/** Once the burst is over and no fire is lit, the smoke loses this much more with every second, up to `MOST_CLEARING`: the grid empties. */
const CLEARING = 0.03;
const MOST_CLEARING = 1.5;
/** The largest solver step, s. */
const MOST_STEP = 1 / 30;
/** A solver step may come this much late, s: what is over waits for the next one. */
const STEP_SLACK = 0.004;
/** A blast spreads to about this many times its radius: room is made for it at once. */
const BURST_SPREAD = 2.2;
/** Largest burst the solver takes, m. */
const MAX_BURST_RADIUS = 16;

/** Variable-frame-rate stepping policy for frame rates below 60 fps. */
export type FireVolumeTimeMode = 'realtime' | 'slow';

/** A late layer a volume can be mounted in: an `EffectsSystem`, or a layer of your own. */
export type FireVolumeLayer = Pick<LateLayer, 'scene' | 'sceneDepth'> & {
  addExtra?(extra: LateLayerExtra): void;
  removeExtra?(extra: LateLayerExtra): void;
};

/** Options for {@link FireVolume.create}. */
export interface FireVolumeOptions {
  /** Initialized WebGPU renderer (`renderer.backend.device` must exist). */
  renderer: THREE.WebGPURenderer;
  /**
   * Optional `LateLayer` to mount into (reads `sceneDepth` directly after TAA, before bloom). An `EffectsSystem` takes
   * it as an extra: it draws, warms up, updates, clears and disposes the volume with itself. A layer of your own has to
   * count {@link FireVolume.active} into its `active`, call {@link FireVolume.forPrewarm} in its `forPrewarm`, and you
   * call {@link FireVolume.update} yourself.
   */
  lateLayer?: FireVolumeLayer | null;
  /** Optional `FireFx` particle pool for distant/overflow fires past `maxVolumetricFires`. */
  fallback?: FireFx | null;
  /** Optional engine light sink (fires call `frameLight`, explosions call `pulse`). Zero recompiles. */
  lights?: FxLightSink | null;
  /** World-space voxel size in meters (default `0.12`) up to 24 m from the camera; further off they are larger. */
  voxelSize?: number;
  /** Fine cells per sparse brick side (`8`, `16`, or `32`; default `8`). */
  brickSize?: 8 | 16 | 32;
  /**
   * The most voxels all active fires and explosions take together (default `256_000`). Smoke fades where no voxel is left
   * for it.
   */
  maxVoxels?: number;
  /** Maximum continuous fires simulated volumetrically at once (default `3`). */
  maxVolumetricFires?: number;
  /** Maximum raymarch steps per ray (default `64`). */
  raySteps?: number;
  /** Use screen-rect-culled half-resolution depth slices (default `false`: marched at full resolution). */
  halfResolution?: boolean;
  /** How to advance below 60 fps: `'realtime'` scales step dt up to `1/30 s`; `'slow'` drops time past `1/60 s`. */
  timeMode?: FireVolumeTimeMode;
  /** Maximum solver steps per `update()` call (default `1` to bound GPU cost; `2` allows catchup below 30 fps). */
  maxSubsteps?: number;
  /** Enable fuel combustion for rolling explosion fireballs (default `true`). */
  fuelEnabled?: boolean;
  /**
   * Explosions that may share the voxel budget (default `1`: one blast of 1.6 m already fills 256,000 voxels). While that
   * many are younger than {@link FIRE_VOLUME_BURST_SECONDS}, `trigger()` answers `-1` and the game draws its sprites.
   */
  maxBursts?: number;
  /** Optional pool capacity for simultaneous fire handles (default `16`). */
  maxFires?: number;
  /** Hysteresis distance (m) before a closer fire replaces an existing volumetric fire (default `2.5`). */
  swapHysteresisMeters?: number;
  /** Distance (m) from which a fire is the `fallback`'s, at a field of view of 50 degrees (default `40`). */
  reach?: number;
  /** Distance (m) from which {@link FireVolume.trigger} answers `-1`: draw that blast with particles (default `60`). */
  blastReach?: number;
  /**
   * How many of the volume's compute programs (about 47) are compiled at a time (default: all). A graphics card that
   * never saw them may take many seconds: give 1 or 2 to have them made beside a running game, and have what it draws
   * with compiled before its first fire (`EffectsSystem.compileAhead`).
   */
  compileAtOnce?: number;
  /**
   * About how often the fluid solver steps in Hz (default `30`, the least, for a step is at most 1/30 s; up to `60`), on
   * whole frames: every frame below that rate. `timeMode: 'slow'` always steps at 60. The camera raymarch stays full frame rate.
   */
  simHz?: number;
  /** Called once if the underlying WebGPU device is lost and resources are released. */
  onDeviceLost?: (reason: string) => void;
}

/** Per-fire options matching {@link FireOptions}. */
export interface FireVolumeFireOptions extends FireOptions {
  /** Flame brightness multiplier (default `1`). */
  brightness?: number;
}

/** Options for {@link FireVolume.trigger}. */
export interface FireVolumeExplosionOptions {
  /** Initial burst radius in meters, before `scale` (default `1.55`; at most 16 m after it). */
  radius?: number;
  /** Overall scale multiplier, also of `radius` (default `1`). */
  scale?: number;
  /** Outward impulse speed in m/s (default `9.8`, times the root of `scale`). */
  outwardSpeed?: number;
  /** Peak heat charge (default `4.6`). */
  heat?: number;
  /** Initial smoke charge (default `0.95`). */
  smoke?: number;
  /** Initial fuel charge when fuel combustion is enabled (default `1.15`). */
  fuel?: number;
  /** Light sink pulse color (default `0xff7f24`). */
  lightColor?: number;
  /** Light sink pulse radius in meters (default `24`, times `scale`). */
  lightRadius?: number;
}

/** Diagnostics reported by {@link FireVolume.stats}. */
export interface FireVolumeStats {
  activeFires: number;
  volumetricFires: number;
  fallbackFires: number;
  activeExplosions: number;
  activeVoxels: number;
  /** Meters a voxel is wide now. */
  voxelSize: number;
  gridLimited: boolean;
  estimatedMemoryBytes: number;
  /** Of it, the screen-sized slices of the half-resolution march (0 a while after the last fire). */
  sliceBytes: number;
  droppedTime: number;
  simulationTime: number;
  useF16: boolean;
  sliceRectFraction: number;
  disposed: boolean;
}

/** Candidate slot used by {@link selectVolumetricFires}. */
export interface VolumetricFireCandidate {
  handle: number;
  x: number;
  y: number;
  z: number;
  intensity: number;
  wasVolumetric: boolean;
}

/**
 * Pure priority selector for the shared voxel budget: picks the nearest `maxVolumetric`
 * burning fires to `camPos`, applying `hysteresisMeters` so nearly equidistant fires do not
 * oscillate between volumetric and particle rendering. A fire further off than `reach` is none
 * of them (one that burns as a volume already may go a fifth further). Returns the set of winning handles.
 */
export function selectVolumetricFires(
  candidates: readonly VolumetricFireCandidate[],
  camPos: readonly [number, number, number],
  maxVolumetric: number,
  hysteresisMeters: number = FIRE_VOLUME_DEFAULT_BUDGET.swapHysteresisMeters,
  reach = Infinity,
): Set<number> {
  const chosen = new Set<number>();
  if (maxVolumetric <= 0 || candidates.length === 0) return chosen;
  const scored = candidates
    .filter((c) => c.intensity > 0.01)
    .map((c) => {
      const dist = Math.hypot(c.x - camPos[0], c.y - camPos[1], c.z - camPos[2]);
      // Existing volumetric fires receive a distance discount equal to hysteresis.
      const rank = c.wasVolumetric ? Math.max(0, dist - hysteresisMeters) : dist;
      return { handle: c.handle, rank, far: dist > reach * (c.wasVolumetric ? 1.2 : 1) };
    })
    .filter((c) => !c.far)
    .sort((a, b) => a.rank - b.rank || a.handle - b.handle);
  for (let i = 0; i < scored.length && i < maxVolumetric; i++) {
    chosen.add(scored[i].handle);
  }
  return chosen;
}

/**
 * Compute rain-attenuated emission parameters matching `FireFx.rain` physically:
 * rain lowers flame freshness/heat and turns combustion output into bright white-grey steam.
 */
export function fireRainResponse(rain01: number): {
  flameMul: number;
  heatMul: number;
  sootGlowMul: number;
  smokeMul: number;
  steamBlend: number;
} {
  const r = Math.max(0, Math.min(1, rain01));
  return {
    // Heavy rain knocks flames down low and suppresses internal soot glow so wet smoke becomes cool white-grey steam.
    flameMul: 1 - r * 0.84,
    heatMul: 1 - r * 0.82,
    sootGlowMul: 1 - r * 0.95,
    smokeMul: 1 + r * 1.15,
    steamBlend: r * 0.94,
  };
}

interface ManagedFire {
  on: boolean;
  dying: number;
  x: number;
  y: number;
  z: number;
  size: number;
  intensity: number;
  dark: number;
  fade: number;
  brightness: number;
  drawFlames: boolean;
  drawSmoke: boolean;
  phase: number;
  emitter: Emitter | null;
  windowL: Emitter | null;
  windowR: Emitter | null;
  fallbackHandle: number;
  /** Whether the volume has it, and how far it has come over from the particles (0 to 1). */
  volumetric: boolean;
  share: number;
}

interface ManagedBurst {
  x: number;
  y: number;
  z: number;
  lifeLeft: number;
  maxLife: number;
}

/** Tells a volume that the device is gone. The renderer's `lost` promise outlives any one volume: it only knows this box, emptied on `dispose`. */
interface LossWatch {
  volume: { deviceLost(reason: string): void } | null;
}

function watchDevice(device: GPUDevice, watch: LossWatch): void {
  device.lost.then((info: { message?: string; reason?: string } | undefined) => {
    watch.volume?.deviceLost(info?.message || info?.reason || 'WebGPU device lost');
  }).catch(() => {});
}

/**
 * Neutralize saturated sky-zenith ambient colors (e.g., cobalt blue sky) before lighting soot smoke
 * so AgX shadow/midtone grades never shift dark smoke purple while preserving perceived brightness.
 */
export function neutralizeSmokeAmbient(rgb: readonly [number, number, number]): [number, number, number] {
  const lum = rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
  const keep = 0.08;
  const r = rgb[0] * keep + lum * (1 - keep) * 1.04;
  const g = rgb[1] * keep + lum * (1 - keep) * 1.0;
  const b = rgb[2] * keep + lum * (1 - keep) * 0.92;
  return [r, g, b];
}

const _tmpColor = new THREE.Color();
const _smokeBase = new THREE.Color('#262626');
const _steamCol = new THREE.Color('#d8dfe6');

/**
 * High-level volumetric fire, smoke, and explosion controller for WebGPU `ultra` tiers.
 *
 * Units: meters, seconds, world space (y = 0 ground). Ownership: `dispose()` releases every
 * GPU buffer, texture, sampler, material, and event listener idempotently.
 */
export class FireVolume {
  /** Whether a WebGPU renderer supports `FireVolume` (`texture-formats-tier1` required; `shader-f16` optional). */
  static isSupported(renderer: THREE.WebGPURenderer): boolean {
    const backend = renderer?.backend as { isWebGPUBackend?: boolean; device?: GPUDevice } | undefined;
    if (!backend?.isWebGPUBackend || !backend.device) return false;
    return backend.device.features.has('texture-formats-tier1');
  }

  /**
   * Lazily initialize a `FireVolume`. Returns `null` (never throws) when WebGPU or
   * `texture-formats-tier1` is unavailable, so callers stay cleanly on `FireFx`.
   */
  static async create(options: FireVolumeOptions): Promise<FireVolume | null> {
    if (!FireVolume.isSupported(options.renderer)) return null;
    const vol = new FireVolume(options);
    try {
      await vol.init(options.compileAtOnce);
      return vol;
    } catch (err) {
      // (Let go while it was made, as the level of quality was changed: nothing is wrong.)
      if (!vol.disposed) console.warn('[FireVolume] unavailable, the game keeps its particles:', err);
      vol.dispose();
      return null;
    }
  }

  readonly sim: FireSimulation;
  private readonly renderer: THREE.WebGPURenderer;
  private readonly fallback: FireFx | null;
  private readonly lights: FxLightSink | null;
  private readonly maxVolumetricFires: number;
  private readonly swapHysteresis: number;
  private readonly reach: number;
  private readonly blastReach: number;
  private readonly voxelSize: number;
  private readonly maxVoxels: number;
  /** The camera, once it is known, and how much nearer its zoom brings things. */
  private readonly eye = new THREE.Vector3();
  private zoom = 0;
  private readonly fires: ManagedFire[];
  private readonly bursts: ManagedBurst[] = [];
  private readonly onDeviceLost?: (reason: string) => void;
  private readonly device: GPUDevice;
  private windForce: Force | null = null;
  private liftForce: Force | null = null;
  private turbForce: Force | null = null;
  private explosionHandle: Explosion | null = null;
  private windX = 0;
  private windZ = 0;
  private rain = 0;
  private time = 0;
  private disposed = false;
  private initialized = false;
  private rng = 0x71fe42;
  private nextBurstId = 1;
  private readonly maxBursts: number;
  private readonly watch: LossWatch = { volume: this };
  private readonly layer: FireVolumeLayer | null;
  private readonly extra: LateLayerExtra;
  /** Seconds since anything burned (Infinity: the memory is given back). */
  private idle = Infinity;
  private readonly simInterval: number;
  private readonly slow: boolean;
  /** Seconds the solver is behind, and whether what burns next is to be seen at once. */
  private simAccum = 0;
  private stepNow = true;
  /** Seconds since the last burst was over and no fire was lit. */
  private quiet = 0;
  private rainSent = -1;
  private readonly smokeOut = new THREE.Color();
  private readonly baseBrightness = 1.45;
  private readonly baseSootGlow = 0.28;
  private readonly baseSmokeDensity = 3.4;

  private constructor(options: FireVolumeOptions) {
    this.renderer = options.renderer;
    this.device = (options.renderer.backend as unknown as { device: GPUDevice }).device;
    this.fallback = options.fallback ?? null;
    this.lights = options.lights ?? null;
    this.maxVolumetricFires = Math.max(1, Math.round(options.maxVolumetricFires ?? FIRE_VOLUME_DEFAULT_BUDGET.maxVolumetricFires));
    this.swapHysteresis = options.swapHysteresisMeters ?? FIRE_VOLUME_DEFAULT_BUDGET.swapHysteresisMeters;
    this.reach = options.reach ?? FIRE_VOLUME_DEFAULT_BUDGET.reach;
    this.blastReach = options.blastReach ?? FIRE_VOLUME_DEFAULT_BUDGET.blastReach;
    this.voxelSize = options.voxelSize ?? FIRE_VOLUME_DEFAULT_BUDGET.voxelSize;
    this.maxVoxels = options.maxVoxels ?? FIRE_VOLUME_DEFAULT_BUDGET.maxVoxels;
    this.onDeviceLost = options.onDeviceLost;
    this.maxBursts = Math.max(1, Math.round(options.maxBursts ?? 1));
    // ('slow' steps 1/60 s at a time: any rarer and it would be slow at 60 fps, too.)
    this.slow = options.timeMode === 'slow';
    this.simInterval = 1 / Math.max(30, Math.min(60, options.simHz ?? 30));
    this.layer = options.lateLayer ?? null;
    const maxFires = Math.max(1, Math.round(options.maxFires ?? 16));
    this.fires = Array.from({ length: maxFires }, () => ({
      on: false, dying: -1, x: 0, y: 0, z: 0, size: 1.6, intensity: 1, dark: 0.9,
      fade: 2.5, brightness: 1, drawFlames: true, drawSmoke: true, phase: 0,
      emitter: null, windowL: null, windowR: null, fallbackHandle: -1, volumetric: false, share: 0,
    }));

    const simOpts: SimulationOptions = {
      voxelSize: this.voxelSize,
      brickSize: options.brickSize ?? FIRE_VOLUME_DEFAULT_BUDGET.brickSize,
      velocityDivisor: 2,
      smokeDivisor: 2,
      scalarMacCormack: true,
      seed: 1,
      grid: {
        maxVoxels: this.maxVoxels,
        cutoff: SMOKE_CUTOFF,
        ground: true,
      },
      flame: {
        lifespan: 1.15,
        heatRate: 3.4,
        smokeRate: 2.8,
        expansionRate: 0.50,
        cooling: 0.56,
        color: '#ffffff',
        brightness: this.baseBrightness,
        opacity: 1.05,
        temperature: 4400,
        sootGlow: this.baseSootGlow,
      },
      smoke: {
        dissipation: 0.045,
        color: '#222222',
        density: this.baseSmokeDensity,
        scattering: 0.38,
        shadowDensity: 2.8,
      },
      motion: {
        buoyancy: 5.6,
        smokeWeight: 0.0,
        damping: 0.06,
        vorticity: 8.8,
      },
      fuel: {
        enabled: options.fuelEnabled !== false,
        ignitionHeat: 0.40,
        burnRate: 4.4,
      },
      lighting: {
        // Scene lights are pushed through Fresnel's `FxLightSink` (zero material recompiles).
        illuminateScene: false,
        intensity: 0,
      },
      rendering: {
        lightingDivisor: 4,
        filter: 'trilinear',
        raySteps: options.raySteps ?? FIRE_VOLUME_DEFAULT_BUDGET.raySteps,
        halfResolution: options.halfResolution ?? FIRE_VOLUME_DEFAULT_BUDGET.halfResolution,
      },
    };
    this.sim = new FireSimulation(simOpts, {
      sceneDepthNode: (options.lateLayer?.sceneDepth as THREE.Node | undefined) ?? null,
      timeMode: options.timeMode ?? 'realtime',
      maxSubsteps: options.maxSubsteps ?? 1,
    });
    this.layer?.scene.add(this.sim);
    const drawn = (): boolean => !this.disposed && this.sim.hasActiveBricks;
    this.extra = {
      get active() { return drawn(); },
      sceneColorNeeded: false,
      drawCalls: 1,
      update: (dt, camera) => this.update(dt, camera),
      forPrewarm: () => this.forPrewarm(),
      clear: () => this.clear(),
      dispose: () => this.dispose(),
    };
    this.layer?.addExtra?.(this.extra);
  }

  private async init(compileAtOnce?: number): Promise<void> {
    await this.sim.initialize(this.renderer, compileAtOnce);
    if (this.disposed) return;
    this.windForce = this.sim.addForce({ type: 'wind', direction: [1, 0, 0], strength: 0.6 });
    // Gentle residual upward thermal drift so cooled smoke keeps rising instead of stalling on the ground.
    this.liftForce = this.sim.addForce({ type: 'wind', direction: [0, 1, 0], strength: 1.0 });
    this.turbForce = this.sim.addForce({ type: 'turbulence', strength: 4.4, scale: 3.4 });
    this.explosionHandle = this.sim.addExplosion({
      radius: 0.7,
      charge: { flame: 0.15, heat: 3.3, smoke: 0.25, fuel: 0.60 },
      outwardSpeed: 7.2,
      variation: { period: 0.45, strength: 0.55 },
    });
    this.initialized = true;
    watchDevice(this.device, this.watch);
  }

  /** @internal The device is gone, and with it everything the volume had on it. */
  deviceLost(reason: string): void {
    if (this.disposed) return;
    this.dispose();
    this.onDeviceLost?.(reason);
  }

  /** Whether any volumetric fire or explosion burst is currently burning. */
  get active(): boolean {
    if (this.disposed) return false;
    if (this.bursts.length > 0) return true;
    for (const f of this.fires) if (f.on && f.emitter) return true;
    return this.sim.hasActiveBricks;
  }

  /** Light a fire at world `(x, y, z)` (`y`: base of flames). Returns handle or `-1` if full. */
  start(x: number, y: number, z: number, o: FireVolumeFireOptions = {}): number {
    if (this.disposed) return -1;
    for (let i = 0; i < this.fires.length; i++) {
      const f = this.fires[i];
      if (f.on) continue;
      f.on = true;
      f.dying = -1;
      f.x = x; f.y = y; f.z = z;
      f.size = Math.max(0.25, o.size ?? 1.6);
      f.intensity = Math.max(0, Math.min(1.5, o.intensity ?? 1));
      f.dark = o.darkness ?? 0.9;
      f.fade = Math.max(0.05, o.fadeSeconds ?? 2.5);
      f.brightness = o.brightness ?? 1;
      f.drawFlames = o.flames !== false;
      f.drawSmoke = o.smoke !== false;
      f.phase = this.rand() * 100;
      f.emitter = null;
      f.fallbackHandle = -1;
      f.volumetric = false;
      f.share = 0;
      return i;
    }
    return -1;
  }

  move(h: number, x: number, y: number, z: number): void {
    const f = this.fires[h];
    if (!f?.on) return;
    f.x = x; f.y = y; f.z = z;
    if (f.emitter) f.emitter.object.position.set(x, y + f.size * 0.26, z);
    if (f.windowL) f.windowL.object.position.set(x - f.size * 0.32, y + f.size * 0.34, z - f.size * 0.18);
    if (f.windowR) f.windowR.object.position.set(x + f.size * 0.32, y + f.size * 0.34, z + f.size * 0.22);
    if (f.fallbackHandle >= 0 && this.fallback) this.fallback.move(f.fallbackHandle, x, y, z);
  }

  /** A fire that grows or shrinks: the engine bay, then the whole car. */
  setSize(h: number, size: number): void {
    const f = this.fires[h];
    const next = Math.max(0.25, size);
    if (!f?.on || f.size === next) return;
    f.size = next;
    this.move(h, f.x, f.y, f.z);
    // (A particle fire has the size it was lit with: lit again in the next update.)
    if (f.fallbackHandle >= 0 && this.fallback) {
      this.fallback.stop(f.fallbackHandle);
      f.fallbackHandle = -1;
    }
  }

  setIntensity(h: number, intensity: number): void {
    const f = this.fires[h];
    if (!f?.on) return;
    f.intensity = Math.max(0, Math.min(1.5, intensity));
    if (f.fallbackHandle >= 0 && this.fallback) this.fallback.setIntensity(f.fallbackHandle, f.intensity);
  }

  /** Whether handle `h` is currently assigned to the volumetric solver (vs `FireFx` fallback). */
  hasVolume(h: number): boolean {
    return !!this.fires[h]?.volumetric;
  }

  private see(camera: THREE.Camera): void {
    camera.getWorldPosition(this.eye);
    const lens = camera as THREE.PerspectiveCamera;
    this.zoom = lens.isPerspectiveCamera ? Math.tan((lens.getEffectiveFOV() * Math.PI) / 360) / VIEW_HALF_HEIGHT : 1;
  }

  /** How far away (x, y, z) looks, m: nearer through a zoomed camera. 0 before the camera is known. */
  private distance(x: number, y: number, z: number): number {
    return Math.hypot(x - this.eye.x, y - this.eye.y, z - this.eye.z) * this.zoom;
  }

  /** A blast went off so lately that it isn't to be disturbed (nor known to the solver yet, in the first steps). */
  private get blasting(): boolean {
    return this.bursts.some((b) => b.maxLife - b.lifeLeft < FIRE_VOLUME_BURST_SECONDS);
  }

  /** The voxels' size for what burns next `distance` away, and as many as go with its part of the screen: if nothing burns now. */
  private fit(distance: number): void {
    if (!this.sim.vacant || this.blasting) return;
    const scale = fireVoxelScale(distance);
    this.sim.resize(this.voxelSize * scale, Math.max(4096, Math.floor(this.maxVoxels / scale ** 2)));
  }

  /** The voxels were made for something further off than `distance`. */
  private coarseAt(distance: number): boolean {
    return this.sim.voxelSize > this.voxelSize * fireVoxelScale(distance) * 1.01;
  }

  /** Let a fire die down smoothly over `fadeSeconds`. */
  stop(h: number): void {
    const f = this.fires[h];
    if (!f?.on || f.dying >= 0) return;
    f.dying = f.fade;
    if (f.fallbackHandle >= 0 && this.fallback) this.fallback.stop(f.fallbackHandle);
  }

  /** Whether `trigger()` would find room: too few voxels are left while a young burst (`maxBursts`) or big fires hold them. */
  get canTrigger(): boolean {
    if (this.disposed || !this.initialized || !this.explosionHandle) return false;
    let young = 0;
    for (const b of this.bursts) if (b.maxLife - b.lifeLeft < FIRE_VOLUME_BURST_SECONDS) young++;
    return young < this.maxBursts && !(this.active && this.sim.gridLimited);
  }

  /**
   * Trigger a volumetric explosion burst at world `(x, y, z)`. Returns its id, or `-1` when it can't be drawn (no room
   * left in the voxel budget, see {@link canTrigger}, further off than `blastReach`, or disposed): draw the blast with particles then.
   */
  trigger(x: number, y: number, z: number, opts: FireVolumeExplosionOptions = {}): number {
    const distance = this.distance(x, y, z);
    if (this.disposed || !this.initialized || !this.explosionHandle || distance > this.blastReach) return -1;
    // A blast close by doesn't put up with a distant fire's coarse voxels: that fire is lit again in its fine ones. (The
    // smoke of an earlier blast would vanish at once with them, so that is left, and this one is coarse.) So there is
    // room, too, however full that fire made them.
    if (this.coarseAt(distance) && !this.bursts.length) {
      for (const f of this.fires) this.unlight(f);
      this.sim.reset();
    } else if (!this.canTrigger) return -1;
    this.fit(distance);
    const scale = Math.max(0.25, opts.scale ?? 1);
    const radius = Math.min(MAX_BURST_RADIUS, Math.max(0.2, (opts.radius ?? 1.55) * scale));
    const resp = fireRainResponse(this.rain);
    this.explosionHandle.configure({
      radius,
      outwardSpeed: opts.outwardSpeed ?? 9.8 * Math.sqrt(scale),
      charge: {
        flame: 0.75 * resp.flameMul,
        heat: (opts.heat ?? 4.6) * resp.heatMul,
        smoke: (opts.smoke ?? 1.45) * resp.smokeMul,
        fuel: (opts.fuel ?? 1.15) * Math.max(0.25, resp.flameMul),
      },
      variation: { period: 0.65, strength: 0.65 },
    });
    this.sim.reserve(Math.min(this.maxVoxels, (4 / 3) * Math.PI * (radius * BURST_SPREAD / this.sim.voxelSize) ** 3));
    this.explosionHandle.trigger({ worldPosition: [x, y + radius * 0.55, z] });
    const life = 9.0 * Math.sqrt(scale);
    this.bursts.push({ x, y, z, lifeLeft: life, maxLife: life });
    if (this.lights) {
      this.lights.pulse(x, y + 1.5 * scale, z, opts.lightColor ?? 0xff7f24, 9.5 * scale, opts.lightRadius ?? 24 * scale, 1.35);
    }
    return this.nextBurstId++;
  }

  /** Clear every fire, burst, and simulation voxel immediately. */
  clear(): void {
    for (const f of this.fires) {
      this.unlight(f);
      if (f.fallbackHandle >= 0 && this.fallback) { this.fallback.stop(f.fallbackHandle); f.fallbackHandle = -1; }
      f.on = false;
      f.dying = -1;
    }
    this.bursts.length = 0;
    if (this.initialized && !this.disposed) this.sim.reset();
  }

  /** Take a fire out of the solver: what it gave off burns out there. */
  private unlight(f: ManagedFire): void {
    f.emitter?.remove();
    f.windowL?.remove();
    f.windowR?.remove();
    f.emitter = f.windowL = f.windowR = null;
    f.volumetric = false;
    f.share = 0;
  }

  /** Feed scene wind vector in m/s (horizontal plane). */
  setWind(wx: number, wz: number): void {
    this.windX = wx;
    this.windZ = wz;
    if (!this.windForce || this.disposed) return;
    const speed = Math.hypot(wx, wz);
    if (speed < 0.01) {
      this.windForce.configure({ direction: [1, 0, 0], strength: 0.25 });
    } else {
      // Lean rising plumes gracefully with scene wind (paired with liftForce = 1.6 m/s² for ~30-45° lean).
      this.windForce.configure({
        direction: [wx / speed, 0, wz / speed],
        strength: Math.min(10.0, speed * 0.95 + 0.35),
      });
    }
  }

  /** Rain intensity `0..1`: lowers flames and heat, shifts smoke toward bright steam. */
  setRain(rain01: number): void {
    this.rain = Math.max(0, Math.min(1, rain01));
    // (The solver checks every setting it is given and lights the smoke anew: only when it rains otherwise.)
    if (!this.initialized || this.disposed || this.rain === this.rainSent) return;
    this.rainSent = this.rain;
    const resp = fireRainResponse(this.rain);
    this.smokeOut.copy(_smokeBase).lerp(_steamCol, resp.steamBlend);
    this.sim.configure({
      smoke: {
        color: `#${this.smokeOut.getHexString()}`,
        density: Math.min(20, this.baseSmokeDensity * resp.smokeMul),
      },
      flame: {
        brightness: this.baseBrightness * resp.flameMul,
        sootGlow: this.baseSootGlow * resp.sootGlowMul,
      },
    });
  }

  /** Sync time-of-day sun and ambient sky lighting (linear RGB). */
  setLighting(sunDir: Vec3 | THREE.Vector3, sunColor: THREE.Color | Vec3, skyAmbient: THREE.Color | Vec3, night = 0): void {
    if (!this.initialized || this.disposed) return;
    const dir: Vec3 = Array.isArray(sunDir) ? sunDir : [sunDir.x, sunDir.y, sunDir.z];
    const direct: Vec3 = Array.isArray(sunColor)
      ? sunColor
      : [sunColor.r, sunColor.g, sunColor.b];
    const ambient: Vec3 = Array.isArray(skyAmbient)
      ? skyAmbient
      : [skyAmbient.r, skyAmbient.g, skyAmbient.b];
    const n = Math.max(0, Math.min(1, night));
    const directScale = Math.max(0.08, 1 - n * 0.85);
    const amb = neutralizeSmokeAmbient(ambient);
    this.sim.setExternalLighting(
      dir,
      [direct[0] * directScale, direct[1] * directScale, direct[2] * directScale],
      [amb[0] * 0.6 + 0.032, amb[1] * 0.6 + 0.032, amb[2] * 0.6 + 0.032],
    );
  }

  /** Exponential aerial-perspective fog composited onto the volume (linear RGB). */
  setFog(color: THREE.Color | number | Vec3, density: number, startDistance = 8): void {
    if (!this.initialized || this.disposed) return;
    let rgb: Vec3;
    if (Array.isArray(color)) rgb = color;
    else {
      _tmpColor.set(color as THREE.ColorRepresentation);
      rgb = [_tmpColor.r, _tmpColor.g, _tmpColor.b];
    }
    this.sim.setFog(rgb, Math.max(0, density), startDistance);
  }

  /** Pre-bind dummy textures for `LateLayer` prewarm passes before the first active fire. */
  ensurePrewarmBindings(camera: THREE.Camera): void {
    if (!this.initialized || this.disposed) return;
    this.see(camera); // (A blast before the first update has its place as well.)
    this.sim.ensurePrewarmBindings(camera);
  }

  /** Make the volume drawable for a prewarm frame (`LateLayer.forPrewarm`); returns the undo. */
  forPrewarm(): () => void {
    const mesh = this.disposed ? undefined : this.sim.volumeMesh;
    if (!mesh || mesh.visible) return () => {};
    mesh.visible = true;
    return () => { mesh.visible = false; };
  }

  /** Step priority assignment, lights, rain attenuation, and sparse fluid simulation. */
  update(dt: number, camera: THREE.Camera): void {
    if (this.disposed || !this.initialized) return;
    this.time += dt;
    this.see(camera);
    const camPos: Vec3 = [this.eye.x, this.eye.y, this.eye.z];
    const resp = fireRainResponse(this.rain);

    // 1. Update dying timers and collect active candidates for the voxel budget.
    const candidates: VolumetricFireCandidate[] = [];
    for (let i = 0; i < this.fires.length; i++) {
      const f = this.fires[i];
      if (!f.on) continue;
      let eff = f.intensity;
      if (f.dying >= 0) {
        f.dying -= dt;
        if (f.dying <= 0) {
          this.unlight(f);
          if (f.fallbackHandle >= 0 && this.fallback) { this.fallback.stop(f.fallbackHandle); f.fallbackHandle = -1; }
          f.on = false;
          continue;
        }
        eff *= f.dying / f.fade;
      }
      candidates.push({ handle: i, x: f.x, y: f.y, z: f.z, intensity: eff, wasVolumetric: f.volumetric });
    }

    // 2. Assign nearest `maxVolumetricFires` to GPU volume; overflow goes to `FireFx` fallback.
    const volSet = selectVolumetricFires(candidates, camPos, this.maxVolumetricFires, this.swapHysteresis, this.reach / this.zoom);
    if (volSet.size) {
      let near = Infinity;
      for (const h of volSet) near = Math.min(near, this.distance(this.fires[h].x, this.fires[h].y, this.fires[h].z));
      this.fit(near);
    }
    const swap = dt / SWAP_SECONDS;
    for (const c of candidates) {
      const f = this.fires[c.handle];
      const wantVol = volSet.has(c.handle) && f.drawFlames;
      // Lit as a volume it burns at once; one that burned with particles comes over while they die down, and the other way.
      if (wantVol && !f.volumetric && f.fallbackHandle < 0) f.share = 1;
      f.volumetric = wantVol;
      f.share = Math.max(0, Math.min(1, f.share + (wantVol ? swap : -swap)));
      if (wantVol && f.fallbackHandle >= 0 && this.fallback) {
        this.fallback.stop(f.fallbackHandle);
        f.fallbackHandle = -1;
      }
      if (f.share > 0) {
        c.intensity *= f.share;
        const radius = Math.max(0.42, f.size * 0.44);
        const winRadius = Math.max(0.28, f.size * 0.24);
        const wantWindows = f.size >= 2.1;
        if (!f.emitter) {
          f.emitter = this.sim.addFire({
            shape: { type: 'sphere', radius },
            emission: { flame: 1, heatRate: 13.5, smokeRate: f.drawSmoke ? 0.85 : 0.12, fuelRate: 0 },
            velocity: { direction: [0, 1, 0], speed: 2.8 },
          });
        }
        f.emitter.object.position.set(f.x, f.y + f.size * 0.26, f.z);
        f.emitter.configure({
          active: c.intensity > 0.02,
          shape: { radius },
          emission: {
            flame: Math.min(1, c.intensity * 1.15 * resp.flameMul),
            heatRate: 13.5 * c.intensity * resp.heatMul,
            smokeRate: (f.drawSmoke ? 0.85 : 0.12) * c.intensity * resp.smokeMul,
            fuelRate: 0,
          },
          velocity: { direction: [0, 1, 0], speed: 2.8 * c.intensity * Math.max(0.35, resp.flameMul) },
        });
        // Multi-window flames lick outward from cabin/windows on full-size burning cars and bend dynamically in the wind.
        if (!wantWindows) {
          if (f.windowL) { f.windowL.remove(); f.windowL = null; }
          if (f.windowR) { f.windowR.remove(); f.windowR = null; }
        } else {
          if (!f.windowL) {
            f.windowL = this.sim.addFire({
              shape: { type: 'sphere', radius: winRadius },
              emission: { flame: 1, heatRate: 10.5, smokeRate: 0.40, fuelRate: 0 },
              velocity: { direction: [-0.65, 0.76, -0.15], speed: 2.4 },
            });
          }
          if (!f.windowR) {
            f.windowR = this.sim.addFire({
              shape: { type: 'sphere', radius: winRadius },
              emission: { flame: 1, heatRate: 10.5, smokeRate: 0.40, fuelRate: 0 },
              velocity: { direction: [0.65, 0.76, 0.15], speed: 2.4 },
            });
          }
          f.windowL.object.position.set(f.x - f.size * 0.32, f.y + f.size * 0.34, f.z - f.size * 0.18);
          f.windowR.object.position.set(f.x + f.size * 0.32, f.y + f.size * 0.34, f.z + f.size * 0.22);
          for (const we of [f.windowL, f.windowR]) {
            we.configure({
              active: c.intensity > 0.08,
              shape: { radius: winRadius },
              emission: {
                flame: Math.min(1, c.intensity * 1.1 * resp.flameMul),
                heatRate: 10.5 * c.intensity * resp.heatMul,
                smokeRate: (f.drawSmoke ? 0.40 : 0.08) * c.intensity * resp.smokeMul,
                fuelRate: 0,
              },
            });
          }
        }
        if (this.lights) {
          const flicker = 0.68 + 0.22 * Math.sin(this.time * 14 + f.phase) + 0.14 * Math.sin(this.time * 29 + f.phase * 1.7);
          this.lights.frameLight(
            f.x, f.y + f.size * 0.75, f.z,
            0xff7a22, 4.8 * c.intensity * resp.flameMul * flicker, f.size * 9.5, c.handle + 1,
          );
        }
      } else if (f.emitter) this.unlight(f);
      if (!wantVol) {
        if (this.fallback && f.fallbackHandle < 0 && f.dying < 0) {
          f.fallbackHandle = this.fallback.start(f.x, f.y, f.z, {
            size: f.size,
            intensity: f.intensity,
            darkness: f.dark,
            fadeSeconds: f.fade,
            flames: f.drawFlames,
            smoke: f.drawSmoke,
          });
        }
      }
    }

    // Keep blast smoke dark & full for FIRE_VOLUME_BURST_SECONDS (4.5 s), then thin it gently, and sooner and sooner once
    // nothing makes any more: what dissipation alone takes would keep the solver and the march busy for up to a minute.
    const fed = this.bursts.length > 0 || this.fires.some((f) => f.emitter);
    this.quiet = fed ? 0 : this.quiet + dt;
    const aged = this.bursts.length > 0 || !fed;
    this.sim.thin(
      this.blasting
        ? 0
        : Math.max(PLUME_THINNING * plumeStrain(this.sim.load), aged ? Math.min(MOST_CLEARING, POST_BLAST_THINNING + CLEARING * this.quiet) : 0),
    );

    // 3. Age explosion bursts.
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.lifeLeft -= dt;
      if (b.lifeLeft <= 0) this.bursts.splice(i, 1);
    }

    // 4. Step the fluid solver at `simHz` (default 30 Hz) while camera raymarch runs every frame: on the last frame before
    // more would be owed than goes into a step, so that no time is lost.
    if (dt > 0 && this.active) {
      this.simAccum = this.stepNow ? Math.max(dt, MOST_STEP) : this.simAccum + dt;
      // ('slow' is not held back: the solver itself waits until a step is owed.)
      if (this.stepNow || this.slow || this.sim.backlog + this.simAccum + dt > this.simInterval + STEP_SLACK) {
        this.stepNow = false;
        // (A slow frame goes to the solver whole: it takes what it can, and counts what it drops.)
        const stepDt = this.slow || dt > MOST_STEP ? this.simAccum : Math.min(this.simAccum, MOST_STEP);
        this.simAccum -= stepDt;
        const wSpeed = Math.hypot(this.windX, this.windZ);
        this.turbForce?.configure({ strength: 2.6 + Math.min(2.6, wSpeed * 0.22), scale: 4.5 });
        this.sim.update(stepDt);
      }
      this.idle = 0;
    } else if (!this.active) {
      this.stepNow = true;
      if (this.idle < TRIM_AFTER && (this.idle += dt) >= TRIM_AFTER) {
        this.sim.trim();
      }
    }
  }

  stats(): FireVolumeStats {
    let activeFires = 0;
    let volumetricFires = 0;
    let fallbackFires = 0;
    for (const f of this.fires) {
      if (!f.on) continue;
      activeFires++;
      if (f.volumetric) volumetricFires++;
      else if (f.fallbackHandle >= 0) fallbackFires++;
    }
    const s = this.initialized && !this.disposed
      ? this.sim.stats
      : { activeVoxels: 0, gridLimited: false, estimatedMemoryBytes: 0, droppedTime: 0, simulationTime: 0 };
    return {
      activeFires,
      volumetricFires,
      fallbackFires,
      activeExplosions: this.bursts.length,
      activeVoxels: s.activeVoxels,
      voxelSize: this.sim.voxelSize,
      gridLimited: s.gridLimited,
      estimatedMemoryBytes: s.estimatedMemoryBytes,
      sliceBytes: this.disposed ? 0 : this.sim.sliceBytes,
      droppedTime: s.droppedTime,
      simulationTime: s.simulationTime,
      useF16: this.sim.useF16,
      sliceRectFraction: this.sim.sliceRectFraction,
      disposed: this.disposed,
    };
  }

  /** Idempotently release every GPU buffer, texture, sampler, mesh, and handle. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.watch.volume = null;
    this.layer?.removeExtra?.(this.extra);
    for (const f of this.fires) {
      f.emitter = null;
      f.windowL = null;
      f.windowR = null;
      if (f.fallbackHandle >= 0 && this.fallback) {
        this.fallback.stop(f.fallbackHandle);
        f.fallbackHandle = -1;
      }
      f.on = false;
    }
    this.bursts.length = 0;
    this.windForce = null;
    this.liftForce = null;
    this.turbForce = null;
    this.explosionHandle = null;
    this.sim.dispose();
  }

  private rand(): number {
    this.rng = (this.rng * 1664525 + 1013904223) >>> 0;
    return this.rng / 4294967296;
  }
}
