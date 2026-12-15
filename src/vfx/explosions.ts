/**
 * Fresnel Engine — explosions (`src/vfx/explosions.ts`) on the effects particle batch.
 *
 * One `spawn` is the whole sequence, staged with per-particle delays so nothing is scheduled on the CPU:
 *  1. a blinding **flash** (a few frames) and a **light pulse** (`FxLightSink.pulse`) on the surroundings;
 *  2. an expanding **fireball** of noise-eroded, temperature-ramped billows that rise, cool and turn to soot;
 *  3. a **shock ring** of dust racing out along the ground, with a hot rim while young;
 *  4. **sparks** (velocity-stretched streaks) and dark **debris** scraps that arc, bounce a few times and settle,
 *     the bigger ones trailing smoke; **embers** drifting up;
 *  5. a **scorch** on the ground (`FxDecalSink.scorch`);
 *  6. a **smoke column** (`SmokeFx.column`) that keeps rising for `smokeSeconds`, lit by the sky and carried by the wind.
 * Back-to-back blasts at one place share the budget (a chain does not multiply the particle count). Nothing is
 * allocated per explosion.
 */
import { FxKind, fxEmit, type FxParticleBatch } from './fxParticles';
import type { SmokeFx } from './smoke';
import type { FxDecalSink, FxLightSink } from './effects';

/** Options for {@link ExplosionFx.spawn}. */
export interface ExplosionOptions {
  /** Size: 1 = a car (≈ 9 m blast), 0.5 a grenade, 2 a fuel tanker. */
  scale?: number;
  /** Ground height under it (default: `y`). */
  ground?: number;
  /** Seconds the smoke column keeps rising (default 12 × scale; 0 for none). */
  smokeSeconds?: number;
  /** Linear tint of the debris scraps (e.g. a car's paint, darkened); default charcoal. */
  debris?: { r: number; g: number; b: number };
  /** Leave a scorch decal (default true). */
  scorch?: boolean;
  /**
   * Draw the flash, the fireball's billows and the shock ring (default true). False when something else draws the
   * blast's core (e.g. baked flipbooks, `SfxFlipbookLayer`): the light pulse, soot, sparks, debris, embers, scorch
   * and smoke column still come from here.
   */
  core?: boolean;
}

export class ExplosionFx {
  /** Spawn multiplier for the quality tier. */
  density = 1;
  private readonly batch: FxParticleBatch;
  private readonly smoke: SmokeFx;
  private readonly lights: FxLightSink | null;
  private readonly decals: FxDecalSink | null;
  private readonly e = fxEmit();
  private rng = 0x7ab3c9;
  /** Recent blasts (decays at 1 per 0.4 s): back-to-back blasts split the budget. */
  private recent = 0;

  constructor(batch: FxParticleBatch, smoke: SmokeFx, lights: FxLightSink | null, decals: FxDecalSink | null) {
    this.batch = batch;
    this.smoke = smoke;
    this.lights = lights;
    this.decals = decals;
  }

  update(dt: number): void {
    this.recent = Math.max(0, this.recent - dt * 2.5);
  }

  /** An explosion at (x, y, z) (y: its centre's base, usually the ground or a car's floor). */
  spawn(x: number, y: number, z: number, o: ExplosionOptions = {}): void {
    const s = Math.max(0.2, o.scale ?? 1);
    const ground = o.ground ?? y;
    this.recent += 1;
    const budget = this.density / Math.max(1, this.recent * 0.65);
    const n = (k: number) => Math.max(1, Math.round(k * budget * Math.sqrt(s)));
    const e = this.e;
    const R = () => this.rand();

    const core = o.core !== false;
    // 1. Flash and light.
    if (core) {
    e.kind = FxKind.FLASH; e.x = x; e.y = y + 1.4 * s; e.z = z; e.vx = e.vy = e.vz = 0;
    e.life = 0.16; e.delay = 0; e.size0 = 7 * s; e.size1 = 12 * s; e.r = e.g = e.b = 1; e.alpha = 1;
    e.drag = 0; e.lift = 0; e.wind = 0; e.ground = -Infinity; e.bounce = 0; e.heat = 0; e.spin = 0; e.trail = false;
    this.batch.emit(e);
    }
    this.lights?.pulse(x, y + 1.6 * s, z, 0xffa040, 9 * s / Math.max(1, this.recent * 0.7), 16 * s, 0.75);

    // 2. Fireball: billows thrown out and up, rising and cooling to soot.
    for (let k = core ? n(16) : 0; k > 0; k--) {
      const a = R() * Math.PI * 2;
      const up = 0.25 + R() * 0.9;
      const sp = (3 + R() * 6) * s;
      e.kind = FxKind.FIRE;
      e.x = x + Math.cos(a) * 0.6 * s; e.y = y + (0.8 + R() * 0.8) * s; e.z = z + Math.sin(a) * 0.6 * s;
      e.vx = Math.cos(a) * sp * (1 - up * 0.5); e.vy = sp * up + 2 * s; e.vz = Math.sin(a) * sp * (1 - up * 0.5);
      e.life = (0.9 + R() * 0.7) * Math.sqrt(s); e.delay = R() * 0.06;
      e.size0 = (1.3 + R() * 0.8) * s; e.size1 = (3.6 + R() * 1.6) * s;
      e.r = e.g = e.b = 1; e.alpha = 1; e.drag = 3.2; e.lift = 3.5; e.wind = 0.4;
      e.ground = -Infinity; e.bounce = 0; e.heat = 0.72 + R() * 0.2; e.spin = (R() - 0.5) * 1.6; e.trail = false;
      this.batch.emit(e);
    }
    // The fireball's soot: dark billows that take over as it burns out.
    for (let k = n(10); k > 0; k--) {
      const a = R() * Math.PI * 2;
      e.kind = FxKind.SMOKE;
      e.x = x + Math.cos(a) * 1.2 * s; e.y = y + (1.5 + R() * 1.5) * s; e.z = z + Math.sin(a) * 1.2 * s;
      e.vx = Math.cos(a) * 1.5 * s; e.vy = (3 + R() * 2.5) * s; e.vz = Math.sin(a) * 1.5 * s;
      e.life = 4 + R() * 3; e.delay = 0.35 + R() * 0.4;
      e.size0 = 2.2 * s; e.size1 = (6 + R() * 3) * s;
      const g = 0.035 + R() * 0.03;
      e.r = g; e.g = g * 0.95; e.b = g * 0.9; e.alpha = 0.85; e.drag = 1.1; e.lift = 0.9; e.wind = 0.9;
      e.ground = -Infinity; e.bounce = 0; e.heat = 0.45; e.spin = (R() - 0.5) * 0.5; e.trail = false;
      this.batch.emit(e);
    }

    // 3. Shock ring.
    if (core) {
    e.kind = FxKind.RING; e.x = x; e.y = ground + 0.12; e.z = z; e.vx = e.vy = e.vz = 0;
    e.life = 0.55; e.delay = 0.02; e.size0 = 1.5 * s; e.size1 = 13 * s;
    e.r = 0.42; e.g = 0.37; e.b = 0.31; e.alpha = 1; e.drag = 0; e.lift = 0; e.wind = 0;
    e.ground = -Infinity; e.bounce = 0; e.heat = 1; e.spin = R() * 6; e.trail = false;
    this.batch.emit(e);
    }

    // 4. Sparks, debris and embers.
    for (let k = n(34); k > 0; k--) {
      const a = R() * Math.PI * 2;
      const up = 0.15 + R() * 0.85;
      const sp = (11 + R() * 16) * Math.sqrt(s);
      e.kind = FxKind.SPARK;
      e.x = x; e.y = y + 1.1 * s; e.z = z;
      e.vx = Math.cos(a) * sp * (1 - up * 0.6); e.vy = sp * up; e.vz = Math.sin(a) * sp * (1 - up * 0.6);
      e.life = 0.7 + R() * 1.1; e.delay = 0; e.size0 = 0.06; e.size1 = 0.04;
      e.r = 1; e.g = 0.62 + R() * 0.3; e.b = 0.25; e.alpha = 1; e.drag = 0.4; e.lift = -9.8; e.wind = 0;
      e.ground = ground + 0.03; e.bounce = 0.45; e.heat = 0; e.spin = 0; e.trail = false;
      this.batch.emit(e);
    }
    const dr = o.debris?.r ?? 0.03, dg = o.debris?.g ?? 0.028, db = o.debris?.b ?? 0.026;
    for (let k = n(14); k > 0; k--) {
      const a = R() * Math.PI * 2;
      const up = 0.45 + R() * 0.55;
      const sp = (6 + R() * 9) * Math.sqrt(s);
      const big = R() < 0.35;
      e.kind = FxKind.CHUNK;
      e.x = x + Math.cos(a) * 0.5; e.y = y + 1 * s; e.z = z + Math.sin(a) * 0.5;
      e.vx = Math.cos(a) * sp * (1 - up * 0.5); e.vy = sp * up; e.vz = Math.sin(a) * sp * (1 - up * 0.5);
      e.life = 3.5 + R() * 3; e.delay = 0; e.size0 = (big ? 0.32 : 0.14) + R() * 0.12; e.size1 = e.size0;
      const shade = 0.6 + R() * 0.5;
      e.r = dr * shade; e.g = dg * shade; e.b = db * shade; e.alpha = 1; e.drag = 0.2; e.lift = -9.8; e.wind = 0;
      e.ground = ground + e.size0 * 0.35; e.bounce = 0.32; e.heat = big ? 1 : 0.5; e.spin = (R() - 0.5) * 14; e.trail = big;
      this.batch.emit(e);
    }
    for (let k = n(22); k > 0; k--) {
      const a = R() * Math.PI * 2;
      e.kind = FxKind.EMBER;
      e.x = x + Math.cos(a) * R() * 2 * s; e.y = y + (1 + R() * 2) * s; e.z = z + Math.sin(a) * R() * 2 * s;
      e.vx = Math.cos(a) * R() * 3; e.vy = 2 + R() * 5; e.vz = Math.sin(a) * R() * 3;
      e.life = 1.4 + R() * 2.2; e.delay = 0.1 + R() * 0.5; e.size0 = 0.08 + R() * 0.06; e.size1 = 0.03;
      e.r = 1; e.g = 0.5 + R() * 0.25; e.b = 0.12; e.alpha = 1; e.drag = 0.9; e.lift = 0.3; e.wind = 0.8;
      e.ground = ground; e.bounce = 0; e.heat = 0; e.spin = 0; e.trail = false;
      this.batch.emit(e);
    }

    // 5. Scorch. 6. The rising smoke column.
    if (o.scorch !== false) this.decals?.scorch(x, ground, z, 2.3 * s, R() * Math.PI * 2);
    const secs = o.smokeSeconds ?? 12 * s;
    if (secs > 0) this.smoke.column(x, y + 1.6 * s, z, { seconds: secs, scale: 0.9 * s, darkness: 0.92, rate: 9, heat: 0.8 });
  }

  private rand(): number {
    this.rng = (Math.imul(this.rng, 1664525) + 1013904223) >>> 0;
    return this.rng / 4294967296;
  }
}
