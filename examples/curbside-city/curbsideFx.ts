/**
 * Curbside's explosions, fire, smoke, sparks and muzzle flashes (6.9.0, `examples/curbside-city/curbsideFx.ts`): the
 * engine's `EffectsSystem` (`src/vfx/effects.ts`) drawn in the post chain's late layer (after TAA and motion blur, so
 * nothing smears; before bloom and the AgX grade), with the SFX Lab baked flipbooks (`src/vfx/sfxFlipbook.ts`) for
 * the hot, bright parts and the engine's procedural, sky-lit smoke for everything that rises:
 *
 *  - a car going up: a flashover core with moving fire lobes, a delayed fuel plume, a ground-level dust wave,
 *    soot, sparks, debris scraps, embers and a rising smoke column;
 *  - a grenade, rocket or charge: the same at the blast's size;
 *  - a burning car or wreck: the `inferno` flames (a flipbook that follows the car and burns up and down with the
 *    original's fire rate), the procedural embers and heat haze, and lit smoke puffed at the original's rates;
 *  - a damaged car's smoke (from 60%): lit puffs, grey to black;
 *  - a molotov's fire pool: `inferno` flames and its smoke; a smoke grenade: a white smoke column;
 *  - muzzle flashes (the `catalyst-flare` flipbook) and bullet sparks (procedural streaks).
 *
 * Only the look moved here. What is hit, how hard, when a car catches and goes up (6.3.0's 4.44 s fuse), the chain,
 * the scorch decals and the lights on the walls (the analytic `flashes`, `BlastFlashes`) stay where they were.
 *
 * {@link CurbsideFxSink} is what the game's damage and weapons code call; {@link CurbsideFx} draws it, and
 * {@link RecordingFx} records it (tests).
 */
import * as THREE from 'three/webgpu';
import { BlastPlume } from './blastPlume';
import { CurbsideFlares, type CloudsLetThrough } from './lampFlares';
import type { FireVolume, FireVolumeExplosionOptions, FireVolumeStats } from '../../src/experimental/fireVolume';
import {
  EffectsSystem,
  FxKind,
  fxEmit,
  type FxEmit,
  type FxLightSink,
  type QualityTier,
  type SfxFlipbookKind,
} from '../../src/index';

/** Blasts that draw a fireball (the game's `BlastKind` and the helicopter). */
export type FxBlastKind = 'car' | 'grenade' | 'rocket' | 'charge' | 'heli';
/** Muzzle flash sizes. */
export type FxMuzzleKind = 'pistol' | 'smg' | 'shotgun' | 'rocket' | 'enemy';

/** A damaged car's effect rates this step (`damageFxRates`), per second. */
export interface FxCarRates {
  smoke: number;
  smokeSize: number;
  fire: number;
  glow: number;
  embers: number;
}

/** What the game calls (carDamage.ts, weapons.ts, main.ts). */
export interface CurbsideFxSink {
  /** A car blew up (`chain`: blasts in the last moment, the original's `recentBooms`; a chain throws less each). */
  carExplosion(x: number, y: number, z: number, paintHex: number, chain: number): void;
  /** A grenade, rocket, charge or the helicopter went off at (x, y, z) (y: the ground, or the helicopter's height). */
  blast(kind: FxBlastKind, x: number, y: number, z: number, radius: number): void;
  /**
   * A damaged car this step (call every step it smokes or burns; a car not called in a step stops): `key` is stable
   * per car, (x, y, z) its hood (burning, smoking) or its middle (a wreck), on the ground under it.
   */
  carFire(key: object, x: number, y: number, z: number, rates: FxCarRates, wreck: boolean, burning: boolean, dt: number): void;
  /** End of the damage step: cars not called this step stop burning. */
  endCarFires(): void;
  /** A molotov's fire pool (`key` stable per pool; call every step it burns), `reach` its radius now. */
  firePool(key: object, x: number, z: number, reach: number, lifeLeft: number): void;
  /** End of the weapons step: pools not called this step go out. */
  endFirePools(): void;
  /** A smoke grenade went off (its cloud lasts `seconds`). */
  smokeCloud(x: number, z: number, seconds: number): void;
  /** A muzzle flash at (x, y, z) firing along (dx, dy, dz). */
  muzzle(kind: FxMuzzleKind, x: number, y: number, z: number, dx: number, dy: number, dz: number): void;
  /** Sparks where something struck metal (`scale` 1: a bullet on a car), thrown towards (bx, bz). */
  sparks(x: number, y: number, z: number, scale: number, bx?: number, bz?: number): void;
  /** A firework shell bursting at (x, y, z) in a colour (linear): `worldFx.ts` Fireworks. */
  firework(x: number, y: number, z: number, r: number, g: number, b: number): void;
  /** A puff of smoke (a rocket's backblast or trail). */
  puff(x: number, y: number, z: number, size: number, darkness: number, life: number): void;
}

/**
 * Per-kind flipbook brightness through Curbside's grade (6.8.0: AgX with the original's look, exposure 1.0 by day to
 * 1.38 at night; energy bloom on high and ultra, threshold 2.9 by day → 0.82 at night). The cores sit over the day
 * threshold so a fireball blooms by day as well; AgX rolls them off to a warm white, not a clipped yellow.
 */
export const CURBSIDE_FLIPBOOK_LOOK: Readonly<Record<SfxFlipbookKind, number>> = {
  explosion: 3.6,
  burning: 2.6,
  smoke: 1,
  sparks: 2.6,
  shockwave: 1.7,
  muzzle: 3.4,
};

/**
 * Start flashover on the ignition, then hand the cooling phase to the wind-driven soot.
 * The muzzle flash is the catalyst-flare bake's burst (frames 10–30) in under 80 ms.
 */
export const CURBSIDE_FLIPBOOK_PLAY: Readonly<Record<SfxFlipbookKind, { frameStart?: number; frameEnd?: number; fps?: number }>> = {
  explosion: { frameStart: 5, frameEnd: 50, fps: 46 },
  burning: {},
  smoke: {},
  sparks: { fps: 48 },
  shockwave: { frameStart: 0, frameEnd: 30, fps: 64 },
  muzzle: { frameStart: 10, frameEnd: 30, fps: 260 },
};

/** The flipbooks Curbside plays (the smoke is the procedural, sky-lit one). */
export const CURBSIDE_FLIPBOOK_KINDS: readonly SfxFlipbookKind[] = ['explosion', 'burning', 'sparks', 'muzzle'];

/** Most burning-car fires drawn at once (the original lights at most 12; its smoke keeps puffing past these). */
export const MAX_CAR_FIRES = 12;

const MAX_FIRE_RATE = 42;

/** A blast further off than this is the sprites', and so is a car that burns: small as it is there, a volume shows nothing more. (m at 50 degrees; a fifth nearer through Curbside's 60.) */
const VOLUME_BLAST_REACH = 60;
const VOLUME_FIRE_REACH = 40;
/** Seconds in which a burning car goes over from the sprites to the volume or back. */
const VOLUME_SWAP = 0.8;
/** Play without the governor holding anything back before fires are volumes again, s; doubled each time that was too soon. */
const VOLUME_CALM = 20;
const VOLUME_CALM_MOST = 320;

/** The fire volume's share of the game's flash lights. */
export interface FlashSink {
  flash(x: number, y: number, z: number, color: number, power: number, reach: number, seconds: number, flicker: 'fire'): void;
  addFrameLight(x: number, y: number, z: number, color: number, power: number, reach: number, flicker: 'fire'): void;
}

/**
 * The volume burns once a drawn frame, but the flash lights are gathered and used up in every fixed step: its light is
 * kept here and {@link step} hands it on, so that it neither goes missing nor counts twice at any frame rate.
 */
export class VolumeFireLight implements FxLightSink {
  private x = 0;
  private y = 0;
  private z = 0;
  private color = 0;
  private power = 0;
  private reach = 0;

  constructor(private readonly flashes: FlashSink) {}

  pulse(x: number, y: number, z: number, color: number, intensity: number, radius: number, seconds: number): void {
    this.flashes.flash(x, y, z, color, intensity, radius, seconds, 'fire');
  }

  /** (Curbside has one volumetric fire; of more, the brightest.) */
  frameLight(x: number, y: number, z: number, color: number, intensity: number, radius: number): void {
    if (intensity <= this.power) return;
    this.x = x; this.y = y; this.z = z;
    this.color = color; this.power = intensity; this.reach = radius;
  }

  /** Before the volume's next frame. */
  begin(): void {
    this.power = 0;
  }

  /** In every fixed step, before the flash lights are updated. */
  step(): void {
    if (this.power > 0) this.flashes.addFrameLight(this.x, this.y, this.z, this.color, this.power, this.reach, 'fire');
  }
}

interface CarFireRec {
  seen: boolean;
  flame: number;
  fire: number;
  vol: number;
  /** How much of the fire is the sprites' (0 to 1): the rest is the volume's. */
  sprites: number;
  smokeAcc: number;
  emberAcc: number;
}

interface PoolRec {
  seen: boolean;
  flame: number;
  fire: number;
}

interface BurstSmokeHandover {
  x: number;
  y: number;
  z: number;
  scale: number;
  age: number;
  acc: number;
}

/** Pure profile for Curbside's rising blast-smoke plume over 2..15 s (height rises, leans with wind, thins upwards). */
export function curbsidePlumeProfile(age: number, scale: number, windX: number, windZ: number): {
  dx: number;
  dy: number;
  dz: number;
  size: number;
  darkness: number;
  alpha: number;
  vy: number;
} {
  const t = Math.max(0, age);
  const progress = Math.max(0, Math.min(1, (t - 2) / 13));
  return {
    dx: windX * t * 0.85,
    dy: (2.6 + t * 0.65) * scale,
    dz: windZ * t * 0.85,
    size: (2.4 + t * 0.24) * scale,
    darkness: 0.76 - progress * 0.42,
    alpha: 0.66 * (1 - progress * 0.78),
    vy: 1.55 + progress * 0.5,
  };
}

/** Desaturate cobalt sky-zenith colour toward neutral warm-grey so Curbside's violet grade never turns smoke purple. */
export function neutralizeCurbsideSmokeSky(sky: THREE.Color, out: THREE.Color): THREE.Color {
  const lum = sky.r * 0.2126 + sky.g * 0.7152 + sky.b * 0.0722;
  const keep = 0.08;
  return out.setRGB(
    sky.r * keep + lum * (1 - keep) * 1.04,
    sky.g * keep + lum * (1 - keep) * 1.0,
    sky.b * keep + lum * (1 - keep) * 0.92,
  );
}

/** Curbside's effects on the engine's `EffectsSystem` + SFX Lab flipbooks. */
export class CurbsideFx implements CurbsideFxSink {
  readonly system: EffectsSystem;
  readonly tier: QualityTier;
  /** The glare of the city's lights, in the same layer. */
  readonly flares: CurbsideFlares;
  private readonly plume: BlastPlume;
  private readonly cars = new Map<object, CarFireRec>();
  private readonly pools = new Map<object, PoolRec>();
  private readonly handovers: BurstSmokeHandover[] = [];
  private readonly e = fxEmit();
  private readonly col = new THREE.Color();
  private readonly smokeSky = new THREE.Color();
  /** The camera's position at the last frame (sizes the muzzle flash near the eye). */
  private readonly eye = new THREE.Vector3(0, 1e4, 0);
  private volume: FireVolume | null = null;
  private volumeComing: Promise<boolean> | null = null;
  private volumeLight: VolumeFireLight | null = null;
  private disposed = false;
  /** Fires and blasts are volumes now (else the sprites every other tier has): see {@link ease}. */
  private volumeOn = true;
  private calm = 0;
  private calmWanted = VOLUME_CALM;
  private rng = 0x5eed1e;

  /** `clouds`: what 3D clouds let through of the sun's glare (`CurbsideSky3d.letThrough`). */
  constructor(tier: QualityTier, clouds: CloudsLetThrough | null = null) {
    this.tier = tier;
    // Lights and scorches stay the game's own (analytic flashes, the decal batch): the effects draw, nothing else.
    this.system = new EffectsSystem({
      tier,
      lights: null,
      decals: null,
      maxFires: 24,
      maxColumns: 16,
      flipbooks: { capacityPerKind: tier === 'phone' ? 16 : tier === 'low' ? 20 : 32, kinds: CURBSIDE_FLIPBOOK_KINDS },
    });
    this.system.fires.maxLights = 0;
    this.flares = new CurbsideFlares(tier, this.system, clouds);
    this.plume = new BlastPlume(this.system.particles, this.system.settings.density);
  }

  /** Load the tier's atlases (KTX2 when a loader is given, else WebP): before the prewarm, behind the loading screen. */
  loadAtlases(baseUrl: string, ktx2?: { loadAsync(url: string): Promise<THREE.Texture> } | null): Promise<void> {
    return this.system.flipbooks!.loadAtlases(baseUrl, undefined, { ktx2 });
  }

  /** Another level of quality with pictures of the same size: take them from its layer, which goes. False: load them. */
  takeAtlases(from: CurbsideFx): boolean {
    return this.system.flipbooks!.takeAtlases(from.system.flipbooks!);
  }

  /**
   * Lazily load experimental volumetric fire on `ultra` WebGPU only (zero download on other tiers/backends).
   * `inPlay`: nobody waits for it. What it draws with is compiled ahead too, and until then every fire is sprites.
   */
  loadFireVolume(renderer: THREE.WebGPURenderer, lights: VolumeFireLight | null, camera?: THREE.Camera, inPlay = false): Promise<boolean> {
    return this.volumeComing ??= this.makeFireVolume(renderer, lights, camera, inPlay);
  }

  private async makeFireVolume(renderer: THREE.WebGPURenderer, lights: VolumeFireLight | null, camera: THREE.Camera | undefined, inPlay: boolean): Promise<boolean> {
    if (this.tier !== 'ultra' || this.disposed) return false;
    const backend = renderer.backend as { isWebGPUBackend?: boolean } | undefined;
    if (!backend?.isWebGPUBackend) return false;
    try {
      const mod = await import('../../src/experimental/fireVolume');
      if (this.disposed) return false;
      const vol = await mod.FireVolume.create({
        renderer,
        lateLayer: this.system,
        // (No fallback: a car without the volume burns as on every other tier, `carFire`.)
        lights,
        voxelSize: 0.16,
        brickSize: 8,
        maxVoxels: 128_000,
        reach: VOLUME_FIRE_REACH,
        blastReach: VOLUME_BLAST_REACH,
        maxVolumetricFires: 1,
        raySteps: 28,
        halfResolution: true,
        timeMode: 'realtime',
        maxSubsteps: 1,
        // A driver that has never seen its 47 programs takes 10 s over them (Quadro P1000): beside a game, two at a time.
        compileAtOnce: inPlay ? 2 : undefined,
      });
      if (!vol) return false;
      // Another quality level or another town was picked while it loaded.
      if (this.disposed) {
        vol.dispose();
        return false;
      }
      if (camera) vol.ensurePrewarmBindings(camera);
      // (Disposed meanwhile: the layer took the volume with it.)
      if (inPlay) await this.system.compileAhead();
      if (this.disposed) return false;
      this.volume = vol;
      this.volumeLight = lights;
      return true;
    } catch {
      return false;
    }
  }

  /** Diagnostics for the volumetric fire solver (null when inactive or on non-ultra tiers). */
  volumeStats(): FireVolumeStats | null {
    return this.volume ? this.volume.stats() : null;
  }

  /**
   * The way back when the card is too slow, once a frame of play: while the governor holds anything back (`strained`),
   * new fires and blasts are the sprites every other tier has, and the burning volume dies down. Volumes come back after
   * a calm time, and after a longer one each time that made the card too slow again.
   */
  ease(strained: boolean, dt: number): void {
    if (!this.volume) return;
    if (strained) {
      if (this.volumeOn) {
        this.volumeOn = false;
        for (const rec of this.cars.values()) this.stopVolume(rec);
      }
      this.calm = 0;
    } else if (!this.volumeOn && (this.calm += dt) >= this.calmWanted) {
      this.volumeOn = true;
      this.calmWanted = Math.min(VOLUME_CALM_MOST, this.calmWanted * 2);
    }
  }

  /** Set off a blast as a volume. False where it can't be one (too far away, no voxels left): it is the sprites' then. */
  private volumeBlast(x: number, y: number, z: number, o: FireVolumeExplosionOptions): boolean {
    return !!this.volume && this.volumeOn && this.volume.trigger(x, y, z, o) >= 0;
  }

  private flip(kind: SfxFlipbookKind, x: number, y: number, z: number, size: number, alpha = 1, rotation = 0, phase?: number): number {
    const play = CURBSIDE_FLIPBOOK_PLAY[kind];
    return this.system.flipbooks!.spawn(kind, x, y, z, { size, alpha, rotation, hdrBoost: CURBSIDE_FLIPBOOK_LOOK[kind], phase, ...play });
  }

  carExplosion(x: number, y: number, z: number, paintHex: number, chain: number): void {
    this.col.setHex(paintHex);
    const gain = this.plume.burst('car', x, y, z, 1, chain);
    if (this.volumeBlast(x, y + 0.15, z, { scale: 1.0, radius: 1.65, outwardSpeed: 6.8, heat: 5.2, smoke: 0.72, fuel: 1.15, lightRadius: 24 })) {
      // Job 103: keep crisp 0.4 s ignition flash/sparks/light, let volume rise out of it, then hand off to smoke sprites around +5..12 s.
      this.system.flipbooks!.spawn('explosion', x, y + 0.25, z, {
        size: 6.4, alpha: gain * 0.92, rotation: (this.rand() - 0.5) * 0.38,
        hdrBoost: CURBSIDE_FLIPBOOK_LOOK.explosion, frameStart: 5, frameEnd: 43, fps: 95,
      });
      this.system.explosions.spawn(x, y, z, {
        scale: 1, ground: y, core: false, scorch: false, smokeSeconds: 0,
        debris: { r: this.col.r * 0.35, g: this.col.g * 0.35, b: this.col.b * 0.35 },
      });
      this.handovers.push({ x, y, z, scale: 1.0, age: 0, acc: 0 });
      return;
    }
    this.flip('explosion', x, y + 0.25, z, 6.6, gain * 0.85, (this.rand() - 0.5) * 0.38);
    this.system.explosions.spawn(x, y, z, {
      scale: 1, ground: y, core: false, scorch: false, smokeSeconds: 12,
      debris: { r: this.col.r * 0.35, g: this.col.g * 0.35, b: this.col.b * 0.35 },
    });
  }

  blast(kind: FxBlastKind, x: number, y: number, z: number, radius: number): void {
    const s = Math.max(0.4, radius / 9);
    const air = kind === 'heli';
    const gain = this.plume.burst(kind, x, y, z, s, 1);
    if (this.volumeBlast(x, y + (air ? -1.4 : 0.1) * s, z, { scale: s, radius: 1.5, outwardSpeed: 6.4 * Math.sqrt(s), heat: 5.0, smoke: 0.68, fuel: 1.1 })) {
      this.system.flipbooks!.spawn('explosion', x, y + (air ? -2.25 : 0.15) * s, z, {
        size: 6.1 * s, alpha: gain * 0.90, rotation: (this.rand() - 0.5) * 0.38,
        hdrBoost: CURBSIDE_FLIPBOOK_LOOK.explosion, frameStart: 5, frameEnd: 43, fps: 95,
      });
      this.system.explosions.spawn(x, y, z, { scale: s, ground: air ? y - 6 : y, core: false, scorch: false, smokeSeconds: 0 });
      this.handovers.push({ x, y: air ? y - 1 : y, z, scale: s, age: 0, acc: 0 });
      return;
    }
    this.flip('explosion', x, y + (air ? -2.25 : 0.15) * s, z, 6.25 * s, gain * 0.85, (this.rand() - 0.5) * 0.38);
    this.system.explosions.spawn(x, y, z, { scale: s, ground: air ? y - 6 : y, core: false, scorch: false, smokeSeconds: kind === 'rocket' || air ? 6 : 4 });
  }

  carFire(key: object, x: number, y: number, z: number, r: FxCarRates, wreck: boolean, burning: boolean, dt: number): void {
    let rec = this.cars.get(key);
    if (!rec) {
      rec = { seen: false, flame: -1, fire: -1, vol: -1, sprites: this.volume && this.volumeOn ? 0 : 1, smokeAcc: 0, emberAcc: 0 };
      this.cars.set(key, rec);
    }
    rec.seen = true;
    const fb = this.system.flipbooks!;
    const flames = r.fire / MAX_FIRE_RATE;
    let usingVol = false;
    if (flames > 0.01) {
      const size = wreck ? 3.6 : 2.3;
      const fy = y + (wreck ? 0.35 : 0.55);
      if (this.volume && this.volumeOn) {
        // The engine bay, and once it has blown up the whole car.
        const volSize = wreck ? 3.2 : 1.9;
        if (rec.vol < 0) {
          rec.vol = this.volume.start(x, y + 0.58, z, { size: volSize, intensity: flames, smoke: true });
          // (Which fires are volumes is settled in the next frame: until then nothing is lit in its place.)
          usingVol = rec.vol >= 0;
        } else {
          this.volume.move(rec.vol, x, y + 0.58, z);
          this.volume.setSize(rec.vol, volSize);
          this.volume.setIntensity(rec.vol, flames);
          usingVol = this.volume.hasVolume(rec.vol);
        }
      }
      // The one comes up while the other dies down.
      rec.sprites = Math.max(0, Math.min(1, rec.sprites + (usingVol ? -dt : dt) / VOLUME_SWAP));
      if (rec.sprites === 0) this.stopSprites(rec);
      else {
        const left = flames * rec.sprites;
        if (rec.flame < 0 || !fb.isPlaying(rec.flame)) {
          if (this.carsBurning() < MAX_CAR_FIRES) rec.flame = this.flip('burning', x, fy, z, size, left, 0, this.rand());
        } else {
          fb.move(rec.flame, x, fy, z);
          fb.setAlpha(rec.flame, left);
        }
        if (rec.fire < 0) rec.fire = this.system.fires.start(x, y + 0.6, z, { size: wreck ? 2.6 : 1.4, flames: false, smoke: false, intensity: left });
        else {
          this.system.fires.move(rec.fire, x, y + 0.6, z);
          this.system.fires.setIntensity(rec.fire, left);
        }
      }
    } else {
      this.stopFlames(rec);
    }
    // Keep sprite smoke ONLY when the volumetric solver doesn't own this car (no sprite cloud masking the volume).
    const density = this.system.settings.density;
    const puffs = flames > 0.01 ? rec.sprites : 1;
    if (puffs > 0) {
      rec.smokeAcc += dt * r.smoke * 0.55 * density * puffs;
      const dark = burning || wreck;
      while (rec.smokeAcc >= 1) {
        rec.smokeAcc -= 1;
        const sy = y + (wreck ? 1.4 : burning ? 2.2 : 1.2);
        this.system.smoke.puff(x + (this.rand() - 0.5) * 0.5, sy, z + (this.rand() - 0.5) * 0.5,
          (0.9 + r.smokeSize * 2.2), dark ? 0.9 : 0.42, dark ? 4.2 : 2.6, dark ? 1.6 : 1.1);
      }
    }
    rec.emberAcc += dt * r.embers * density;
    while (rec.emberAcc >= 1) {
      rec.emberAcc -= 1;
      this.ember(x, y + 1, z, wreck ? 0.6 : 0.4);
    }
  }

  endCarFires(): void {
    for (const [key, rec] of this.cars) {
      if (!rec.seen) {
        this.stopFlames(rec);
        this.cars.delete(key);
      } else rec.seen = false;
    }
  }

  firePool(key: object, x: number, z: number, reach: number, lifeLeft: number): void {
    let rec = this.pools.get(key);
    if (!rec) {
      rec = { seen: false, flame: -1, fire: -1 };
      this.pools.set(key, rec);
      rec.flame = this.flip('burning', x, 0.05, z, 2.2 + reach * 0.9, 1, 0, this.rand());
      rec.fire = this.system.fires.start(x, 0.15, z, { size: Math.max(1.5, reach), flames: false, darkness: 0.75, intensity: 0.7 });
    }
    rec.seen = true;
    const k = Math.min(1, lifeLeft / 1.2);
    this.system.flipbooks!.setAlpha(rec.flame, k);
    this.system.fires.setIntensity(rec.fire, 0.7 * k);
  }

  endFirePools(): void {
    for (const [key, rec] of this.pools) {
      if (!rec.seen) {
        this.system.flipbooks!.stop(rec.flame);
        if (rec.fire >= 0) this.system.fires.stop(rec.fire);
        this.pools.delete(key);
      } else rec.seen = false;
    }
  }

  smokeCloud(x: number, z: number, seconds: number): void {
    this.system.smoke.column(x, 0.4, z, { seconds, darkness: 0.06, rate: 16, scale: 1.45 });
  }

  muzzle(kind: FxMuzzleKind, x: number, y: number, z: number, dx: number, dy: number, dz: number): void {
    let size = kind === 'shotgun' ? 0.95 : kind === 'smg' ? 0.62 : kind === 'rocket' ? 1.3 : kind === 'enemy' ? 0.7 : 0.55;
    // Close to the eye (first person's own gun) it is a hand's span, not a metre: it would fill the view.
    const near = Math.hypot(x - this.eye.x, y - this.eye.y, z - this.eye.z);
    size *= Math.min(1, Math.max(0.24, near / 5));
    const ahead = size * 0.25;
    this.flip('muzzle', x + dx * ahead, y + dy * ahead, z + dz * ahead, size, 1, this.rand() * 6.28);
  }

  /** `burst` false: streaks only (metal on metal), and more of them, without the atlas's starburst. */
  sparks(x: number, y: number, z: number, scale: number, bx = 0, bz = 0, burst = true): void {
    const n = Math.max(2, Math.round((burst ? 7 : 12) * scale * this.system.settings.density + 0.5));
    const e = this.e;
    for (let i = 0; i < n; i++) {
      const a = this.rand() * Math.PI * 2;
      const sp = (5 + this.rand() * 8) * Math.sqrt(scale);
      e.kind = FxKind.SPARK;
      e.x = x; e.y = y; e.z = z;
      e.vx = Math.cos(a) * sp * 0.6 + bx * sp; e.vy = sp * (0.4 + this.rand() * 0.8); e.vz = Math.sin(a) * sp * 0.6 + bz * sp;
      e.life = 0.18 + this.rand() * 0.3; e.delay = 0; e.size0 = 0.05; e.size1 = 0.03;
      e.r = 1; e.g = 0.7 + this.rand() * 0.25; e.b = 0.3; e.alpha = 1; e.drag = 0.6; e.lift = -14; e.wind = 0;
      e.ground = y - 1.2; e.bounce = 0.35; e.heat = 0; e.spin = 0; e.trail = false;
      this.system.particles.emit(e);
    }
    if (burst && scale >= 1.5) this.flip('sparks', x, y - 0.3, z, 1.2 * scale, 0.8, this.rand() * 6.28);
  }

  /**
   * A firework shell (original `Effects.firework`): 46 streaks (× the effects density) out on a sphere at 9–13 m/s,
   * 1.1–1.7 s, 0.22 → 0.12 m, sagging (gravity 5) and slowing (drag 1.4), every ninth a white crackle. The original's
   * hot pool colours are white × 2.6 (× 3.2 for the crackles) through its spark ramp; the engine's sparks are about
   * (1, 0.8, 0.3) with the shader's glow, so the colours here are scaled by 1 / 2.7 to match.
   */
  firework(x: number, y: number, z: number, r: number, g: number, b: number): void {
    const n = Math.max(1, Math.round(46 * this.system.settings.density));
    const e = this.e;
    for (let k = 0; k < n; k++) {
      const u = this.rand() * 2 - 1;
      const a = this.rand() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      const sp = 9 + this.rand() * 4;
      const white = k % 9 === 0;
      const k2 = (white ? 3.2 : 2.6) / 2.7;
      e.kind = FxKind.SPARK;
      e.x = x; e.y = y; e.z = z;
      e.vx = Math.cos(a) * s * sp; e.vy = u * sp; e.vz = Math.sin(a) * s * sp;
      e.life = 1.1 + this.rand() * 0.6; e.delay = 0; e.size0 = 0.22; e.size1 = 0.12;
      e.r = (white ? 1 : r) * k2; e.g = (white ? 1 : g) * k2; e.b = (white ? 1 : b) * k2;
      e.alpha = 1; e.drag = 1.4; e.lift = -5; e.wind = 0;
      e.ground = -Infinity; e.bounce = 0; e.heat = 0; e.spin = 0; e.trail = false;
      this.system.particles.emit(e);
    }
  }

  /** One particle of the game's own (the tyres' smoke, dust and spray): lit by the sky, soft where it meets things. */
  emit(e: FxEmit): void {
    this.system.particles.emit(e);
  }

  puff(x: number, y: number, z: number, size: number, darkness: number, life: number): void {
    this.system.smoke.puff(x, y, z, size, darkness, life, 0.6);
  }

  /** Per frame before `pipeline.render`: the sky's light on the smoke, the wind, the rain on the fires. */
  frame(dt: number, camera: THREE.Camera, sunDir: THREE.Vector3, sunColor: THREE.Color, skyColor: THREE.Color, night: number, windX: number, windZ: number, rain: number): void {
    camera.getWorldPosition(this.eye);
    this.plume.step(dt, night);
    const smokeSky = neutralizeCurbsideSmokeSky(skyColor, this.smokeSky);
    this.system.setLighting(sunDir, sunColor, smokeSky, night);
    this.system.setWind(windX, windZ);
    this.system.setRain(rain);
    if (this.volume) {
      this.volumeLight;
      this.volume.setLighting(sunDir, sunColor, smokeSky, night);
      this.volume.setWind(windX, windZ);
      this.volume.setRain(rain);
      this.volume.setFog(smokeSky, 0.002 + rain * 0.008, 12);
      // Seamless handover from dissipating volumetric blast plume to lingering wind-drifted smoke sprites (+4.2..15.5 s).
      const density = this.system.settings.density;
      for (let i = this.handovers.length - 1; i >= 0; i--) {
        const b = this.handovers[i];
        b.age += dt;
        if (b.age >= 4.2 && b.age <= 15.5) {
          const fade = Math.min(1, (b.age - 4.2) / 1.4) * Math.max(0, 1 - (b.age - 10.0) / 5.5);
          const rate = (2.8 * fade + 0.65) * density;
          b.acc += dt * rate;
          while (b.acc >= 1) {
            b.acc -= 1;
            const plume = curbsidePlumeProfile(b.age, b.scale, windX, windZ);
            const sx = b.x + plume.dx + (this.rand() - 0.5) * 1.9 * b.scale;
            const sz = b.z + plume.dz + (this.rand() - 0.5) * 1.9 * b.scale;
            const sy = b.y + plume.dy;
            this.system.smoke.puff(sx, sy, sz, plume.size, plume.darkness, 4.8, plume.vy, plume.alpha);
          }
        }
        if (b.age > 15.5) this.handovers.splice(i, 1);
      }
    }
    // (The volume is in the layer, and burns on with it.)
    this.system.update(dt, camera);
  }

  clear(): void {
    this.system.clear();
    this.plume.clear();
    this.cars.clear();
    this.pools.clear();
    this.handovers.length = 0;
    this.volumeLight;
  }

  dispose(): void {
    this.disposed = true;
    // (A material compiled for the lens outlives the town, and would keep all of it through this.)
    this.flares.land = null;
    this.system.dispose(); // (The volume in it too.)
    this.volumeLight?.begin(); // (The street keeps no light of a fire whose volume goes: nobody else would put it out.)
    this.volume = this.volumeLight = null;
  }

  private carsBurning(): number {
    let n = 0;
    for (const rec of this.cars.values()) if (rec.flame >= 0 || (rec.vol >= 0 && this.volume?.hasVolume(rec.vol))) n++;
    return n;
  }

  private stopFlames(rec: CarFireRec): void {
    this.stopSprites(rec);
    this.stopVolume(rec);
  }

  private stopVolume(rec: CarFireRec): void {
    if (rec.vol >= 0) this.volume?.stop(rec.vol);
    rec.vol = -1;
  }

  private stopSprites(rec: CarFireRec): void {
    if (rec.flame >= 0) this.system.flipbooks!.stop(rec.flame);
    if (rec.fire >= 0) this.system.fires.stop(rec.fire);
    rec.flame = rec.fire = -1;
  }

  private ember(x: number, y: number, z: number, spread: number): void {
    const e = this.e;
    e.kind = FxKind.EMBER;
    e.x = x + (this.rand() - 0.5) * spread * 2; e.y = y + this.rand() * 0.6; e.z = z + (this.rand() - 0.5) * spread * 2;
    e.vx = (this.rand() - 0.5) * 1.4; e.vy = 2 + this.rand() * 2.5; e.vz = (this.rand() - 0.5) * 1.4;
    e.life = 1 + this.rand() * 1.4; e.delay = 0; e.size0 = 0.07 + this.rand() * 0.05; e.size1 = 0.03;
    e.r = 1; e.g = 0.45 + this.rand() * 0.2; e.b = 0.1; e.alpha = 1; e.drag = 0.8; e.lift = 0.4; e.wind = 0.8;
    e.ground = -Infinity; e.bounce = 0; e.heat = 0; e.spin = 0; e.trail = false;
    this.system.particles.emit(e);
  }

  private rand(): number {
    this.rng = (Math.imul(this.rng, 1664525) + 1013904223) >>> 0;
    return this.rng / 4294967296;
  }
}

/** One recorded effect call (tests). */
export interface FxEvent {
  kind: 'carExplosion' | 'blast' | 'carFire' | 'firePool' | 'smokeCloud' | 'muzzle' | 'sparks' | 'firework' | 'puff';
  detail?: string;
  x: number;
  z: number;
  wreck?: boolean;
  burning?: boolean;
  fire?: number;
}

/** A sink that only records what the game asked for (tests, headless checks). */
export class RecordingFx implements CurbsideFxSink {
  readonly events: FxEvent[] = [];
  carExplosion(x: number, _y: number, z: number): void { this.events.push({ kind: 'carExplosion', x, z }); }
  blast(kind: FxBlastKind, x: number, _y: number, z: number): void { this.events.push({ kind: 'blast', detail: kind, x, z }); }
  carFire(_key: object, x: number, _y: number, z: number, r: FxCarRates, wreck: boolean, burning: boolean): void {
    this.events.push({ kind: 'carFire', x, z, wreck, burning, fire: r.fire });
  }
  endCarFires(): void {}
  firePool(_key: object, x: number, z: number): void { this.events.push({ kind: 'firePool', x, z }); }
  endFirePools(): void {}
  smokeCloud(x: number, z: number): void { this.events.push({ kind: 'smokeCloud', x, z }); }
  muzzle(kind: FxMuzzleKind, x: number, _y: number, z: number): void { this.events.push({ kind: 'muzzle', detail: kind, x, z }); }
  sparks(x: number, _y: number, z: number): void { this.events.push({ kind: 'sparks', x, z }); }
  firework(x: number, _y: number, z: number): void { this.events.push({ kind: 'firework', x, z }); }
  puff(x: number, _y: number, z: number): void { this.events.push({ kind: 'puff', x, z }); }
  count(kind: FxEvent['kind']): number { return this.events.filter((e) => e.kind === kind).length; }
}
