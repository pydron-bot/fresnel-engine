/**
 * Curbside's explosions, fire, smoke, sparks and muzzle flashes (6.9.0, `examples/curbside-city/curbsideFx.ts`): the
 * engine's `EffectsSystem` (`src/vfx/effects.ts`) drawn in the post chain's late layer (after TAA and motion blur, so
 * nothing smears; before bloom and the AgX grade), with the SFX Lab baked flipbooks (`src/vfx/sfxFlipbook.ts`) for
 * the hot, bright parts and the engine's procedural, sky-lit smoke for everything that rises:
 *
 *  - a car going up: the `flashover` fireball, the `airburst` shockwave and a `spiral-flare` spark burst (flipbooks),
 *    plus the procedural soot, sparks, debris scraps, embers and a rising smoke column;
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
import {
  EffectsSystem,
  FxKind,
  fxEmit,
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
 * How each flipbook plays: the muzzle flash is the `catalyst-flare` bake's burst (frames 10–30) in under 80 ms; the
 * shockwave is the `airburst` flash's first half, quick; the rest as baked.
 */
export const CURBSIDE_FLIPBOOK_PLAY: Readonly<Record<SfxFlipbookKind, { frameStart?: number; frameEnd?: number; fps?: number }>> = {
  explosion: {},
  burning: {},
  smoke: {},
  sparks: { fps: 48 },
  shockwave: { frameStart: 0, frameEnd: 30, fps: 64 },
  muzzle: { frameStart: 10, frameEnd: 30, fps: 260 },
};

/** The flipbooks Curbside plays (the smoke is the procedural, sky-lit one). */
export const CURBSIDE_FLIPBOOK_KINDS: readonly SfxFlipbookKind[] = ['explosion', 'burning', 'sparks', 'shockwave', 'muzzle'];

/** Most burning-car fires drawn at once (the original lights at most 12; its smoke keeps puffing past these). */
export const MAX_CAR_FIRES = 12;

const MAX_FIRE_RATE = 42;

/** Firework streak brightness per unit of the original's colour gain (the spark shader's own ×7, tuned by eye). */
const FIREWORK_GAIN = 0.22;

interface CarFireRec {
  seen: boolean;
  flame: number;
  fire: number;
  smokeAcc: number;
  emberAcc: number;
}

interface PoolRec {
  seen: boolean;
  flame: number;
  fire: number;
}

/** Curbside's effects on the engine's `EffectsSystem` + SFX Lab flipbooks. */
export class CurbsideFx implements CurbsideFxSink {
  readonly system: EffectsSystem;
  readonly tier: QualityTier;
  private readonly cars = new Map<object, CarFireRec>();
  private readonly pools = new Map<object, PoolRec>();
  private readonly e = fxEmit();
  private readonly col = new THREE.Color();
  /** The camera's position at the last frame (sizes the muzzle flash near the eye). */
  private readonly eye = new THREE.Vector3(0, 1e4, 0);
  private rng = 0x5eed1e;

  constructor(tier: QualityTier) {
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
  }

  /** Load the tier's atlases (KTX2 when a loader is given, else WebP): before the prewarm, behind the loading screen. */
  loadAtlases(baseUrl: string, ktx2?: { loadAsync(url: string): Promise<THREE.Texture> } | null): Promise<void> {
    return this.system.flipbooks!.loadAtlases(baseUrl, undefined, { ktx2 });
  }

  private flip(kind: SfxFlipbookKind, x: number, y: number, z: number, size: number, alpha = 1, rotation = 0, phase?: number): number {
    const play = CURBSIDE_FLIPBOOK_PLAY[kind];
    return this.system.flipbooks!.spawn(kind, x, y, z, { size, alpha, rotation, hdrBoost: CURBSIDE_FLIPBOOK_LOOK[kind], phase, ...play });
  }

  carExplosion(x: number, y: number, z: number, paintHex: number, chain: number): void {
    const k = 1 / Math.max(1, chain * 0.35);
    const sizeK = 0.85 + 0.15 * k;
    this.flip('explosion', x, y, z, 8.8 * sizeK, 1, (this.rand() - 0.5) * 0.3);
    this.flip('shockwave', x, y + 0.1, z, 9.5 * sizeK, 0.75);
    this.flip('sparks', x, y + 0.4, z, 5.5 * sizeK, 0.9 * k + 0.1, this.rand() * 6.28);
    this.col.setHex(paintHex);
    this.system.explosions.spawn(x, y, z, {
      scale: 1, ground: y, core: false, scorch: false, smokeSeconds: 12,
      debris: { r: this.col.r * 0.35, g: this.col.g * 0.35, b: this.col.b * 0.35 },
    });
  }

  blast(kind: FxBlastKind, x: number, y: number, z: number, radius: number): void {
    const s = Math.max(0.4, radius / 9);
    const air = kind === 'heli';
    this.flip('explosion', x, y - (air ? 2.5 : 0), z, 8.5 * s, 1, (this.rand() - 0.5) * 0.3);
    if (!air) this.flip('shockwave', x, y + 0.1, z, 9.5 * s, 0.7);
    this.flip('sparks', x, y + 0.4, z, 5 * s, 1, this.rand() * 6.28);
    this.system.explosions.spawn(x, y, z, { scale: s, ground: air ? y - 6 : y, core: false, scorch: false, smokeSeconds: kind === 'rocket' || air ? 6 : 4 });
  }

  carFire(key: object, x: number, y: number, z: number, r: FxCarRates, wreck: boolean, burning: boolean, dt: number): void {
    let rec = this.cars.get(key);
    if (!rec) {
      rec = { seen: false, flame: -1, fire: -1, smokeAcc: 0, emberAcc: 0 };
      this.cars.set(key, rec);
    }
    rec.seen = true;
    const fb = this.system.flipbooks!;
    const flames = r.fire / MAX_FIRE_RATE;
    if (flames > 0.01) {
      const size = wreck ? 3.6 : 2.3;
      const fy = y + (wreck ? 0.35 : 0.55);
      if (rec.flame < 0 || !fb.isPlaying(rec.flame)) {
        if (this.carsBurning() < MAX_CAR_FIRES) rec.flame = this.flip('burning', x, fy, z, size, flames, 0, this.rand());
      } else {
        fb.move(rec.flame, x, fy, z);
        fb.setAlpha(rec.flame, flames);
      }
      if (rec.fire < 0) rec.fire = this.system.fires.start(x, y + 0.6, z, { size: wreck ? 2.6 : 1.4, flames: false, smoke: false, intensity: flames });
      else {
        this.system.fires.move(rec.fire, x, y + 0.6, z);
        this.system.fires.setIntensity(rec.fire, flames);
      }
    } else {
      this.stopFlames(rec);
    }
    // The smoke at the original's rates (fxDriving: grey while damaged, black once burning or burnt).
    const density = this.system.settings.density;
    rec.smokeAcc += dt * r.smoke * 0.55 * density;
    const dark = burning || wreck;
    while (rec.smokeAcc >= 1) {
      rec.smokeAcc -= 1;
      const sy = y + (wreck ? 1.4 : burning ? 2.2 : 1.2);
      this.system.smoke.puff(x + (this.rand() - 0.5) * 0.5, sy, z + (this.rand() - 0.5) * 0.5,
        (0.9 + r.smokeSize * 2.2), dark ? 0.9 : 0.42, dark ? 4.2 : 2.6, dark ? 1.6 : 1.1);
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

  sparks(x: number, y: number, z: number, scale: number, bx = 0, bz = 0): void {
    const n = Math.max(2, Math.round(7 * scale * this.system.settings.density + 0.5));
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
    if (scale >= 1.5) this.flip('sparks', x, y - 0.3, z, 1.2 * scale, 0.8, this.rand() * 6.28);
  }

  puff(x: number, y: number, z: number, size: number, darkness: number, life: number): void {
    this.system.smoke.puff(x, y, z, size, darkness, life, 0.6);
  }

  /** Per frame before `pipeline.render`: the sky's light on the smoke, the wind, the rain on the fires. */
  frame(dt: number, camera: THREE.Camera, sunDir: THREE.Vector3, sunColor: THREE.Color, skyColor: THREE.Color, night: number, windX: number, windZ: number, rain: number): void {
    camera.getWorldPosition(this.eye);
    this.system.setLighting(sunDir, sunColor, skyColor, night);
    this.system.setWind(windX, windZ);
    this.system.setRain(rain);
    this.system.update(dt, camera);
  }

  clear(): void {
    this.system.clear();
    this.cars.clear();
    this.pools.clear();
  }

  dispose(): void {
    this.system.dispose();
  }

  /**
   * A firework shell bursting at (x, y, z) (`Effects.firework`): `46 × scale` streaks flung out on a sphere at
   * 9–13 m/s in its colour, one in nine white, sagging (5 m/s²) and dragged (1.4/s) for 1.1–1.7 s.
   */
  firework(x: number, y: number, z: number, r: number, g: number, b: number, scale: number): void {
    const n = Math.round(46 * scale);
    const e = this.e;
    for (let k = 0; k < n; k++) {
      const u = this.rand() * 2 - 1;
      const a = this.rand() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      const sp = 9 + this.rand() * 4;
      const white = k % 9 === 0;
      e.kind = FxKind.SPARK;
      e.x = x; e.y = y; e.z = z;
      e.vx = Math.cos(a) * s * sp; e.vy = u * sp; e.vz = Math.sin(a) * s * sp;
      e.life = 1.1 + this.rand() * 0.6; e.delay = 0; e.size0 = 0.22; e.size1 = 0.12;
      // The original's colour × 2.6 (white × 3.2) on its additive dot; the streak shader multiplies by 7.
      const k2 = (white ? 3.2 : 2.6) * FIREWORK_GAIN;
      e.r = white ? 1 : r; e.g = white ? 1 : g; e.b = white ? 1 : b; e.alpha = k2;
      e.drag = 1.4; e.lift = -5; e.wind = 0; e.ground = -Infinity; e.bounce = 0; e.heat = 0; e.spin = 0; e.trail = false;
      this.system.particles.emit(e);
    }
  }

  /**
   * A wisp of steam from a road vent (`Effects.emitSteam`): pale, rising 0.7–1.2 m/s, drifting with half the wind,
   * 2.2–3.4 s, growing 0.9–1.3 → 4.2–5.8 m, in the colour (linear) of the light round it; the effects batch's
   * billowing noise makes it a wisp, not a disc.
   */
  steam(x: number, z: number, r: number, g: number, b: number, windX: number, windZ: number, y = 0.15): void {
    const e = this.e;
    e.kind = FxKind.STEAM;
    e.x = x + (this.rand() - 0.5) * 0.5; e.y = y; e.z = z + (this.rand() - 0.5) * 0.5;
    e.vx = windX * 0.5 + (this.rand() - 0.5) * 0.3; e.vy = 0.7 + this.rand() * 0.5; e.vz = windZ * 0.5 + (this.rand() - 0.5) * 0.3;
    e.life = 2.2 + this.rand() * 1.2; e.delay = 0; e.size0 = 0.9 + this.rand() * 0.4; e.size1 = 4.2 + this.rand() * 1.6;
    e.r = r; e.g = g; e.b = b; e.alpha = 0.5;
    // The vent's own velocity carries it (the wind is in it already).
    e.drag = 0.5; e.lift = 0; e.wind = 0; e.ground = -Infinity; e.bounce = 0; e.heat = 0;
    e.spin = (this.rand() - 0.5) * 0.5; e.trail = false;
    this.system.particles.emit(e);
  }

  /**
   * One drop of fountain or sprinkler water on a ballistic flight (`WaterLook.drop`): a short streak, white by day;
   * at night lit cyan from the basin, `add` of it added light.
   */
  drop(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, r: number, g: number, b: number, add: number, gravity: number): void {
    const e = this.e;
    e.kind = FxKind.DROP;
    e.x = x; e.y = y; e.z = z; e.vx = vx; e.vy = vy; e.vz = vz;
    e.life = life; e.delay = 0; e.size0 = 0.07; e.size1 = 0.12;
    e.r = r; e.g = g; e.b = b; e.alpha = 0.75;
    e.drag = 0; e.lift = -gravity; e.wind = 0; e.ground = -Infinity; e.bounce = 0; e.heat = add; e.spin = 0; e.trail = false;
    this.system.particles.emit(e);
  }

  private carsBurning(): number {
    let n = 0;
    for (const rec of this.cars.values()) if (rec.flame >= 0) n++;
    return n;
  }

  private stopFlames(rec: CarFireRec): void {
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
  kind: 'carExplosion' | 'blast' | 'carFire' | 'firePool' | 'smokeCloud' | 'muzzle' | 'sparks' | 'puff';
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
  puff(x: number, _y: number, z: number): void { this.events.push({ kind: 'puff', x, z }); }
  count(kind: FxEvent['kind']): number { return this.events.filter((e) => e.kind === kind).length; }
}
