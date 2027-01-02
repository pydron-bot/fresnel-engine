/**
 * Fresnel Engine — smoke (`src/vfx/smoke.ts`): single puffs and pooled smoke columns on the effects particle batch.
 *
 * Smoke is soft, lit by the sky (`FxParticleBatch.setLighting`: sun / moon direction and colour, sky ambient — follows
 * the time of day), depth-faded where it meets geometry, carried by the wind and buoyant. A column is an emitter that
 * keeps puffing for `seconds` with a decaying rate (an explosion's rising pall, a wreck's smoulder); columns are a
 * fixed pool: starting one when all are busy takes over the oldest. Nothing is allocated per call.
 */
import { FxKind, fxEmit, type FxParticleBatch } from './fxParticles';

/** A smoke column's look. */
export interface SmokeColumnOptions {
  /** Seconds it keeps emitting (default 10). */
  seconds?: number;
  /** Size multiplier (default 1). */
  scale?: number;
  /** 0 = white steam … 1 = black oil smoke (default 0.85). */
  darkness?: number;
  /** Puffs per second at the start (default 10); decays to a third by the end. */
  rate?: number;
  /** Underglow from a fire at its base at the start (0..1, default 0). */
  heat?: number;
}

interface Column {
  on: boolean;
  x: number; y: number; z: number;
  t: number; seconds: number; scale: number; dark: number; rate: number; heat: number; acc: number;
  started: number;
}

export class SmokeFx {
  /** Spawn multiplier for the quality tier (1 = full). */
  density = 1;
  private readonly batch: FxParticleBatch;
  private readonly cols: Column[];
  private readonly e = fxEmit();
  private rng = 0x2f6b1d;
  private clock = 0;

  constructor(batch: FxParticleBatch, maxColumns = 16) {
    this.batch = batch;
    this.cols = Array.from({ length: maxColumns }, () => ({ on: false, x: 0, y: 0, z: 0, t: 0, seconds: 1, scale: 1, dark: 1, rate: 1, heat: 0, acc: 0, started: 0 }));
  }

  /** Columns emitting now. */
  get activeColumns(): number {
    let n = 0;
    for (const c of this.cols) if (c.on) n++;
    return n;
  }

  /** One puff of smoke (e.g. a tyre burst, a grenade's cloud piece). */
  puff(x: number, y: number, z: number, size = 1.5, darkness = 0.5, life = 3, vy = 0.8, alpha = 0.75): void {
    const e = this.e;
    const g = smokeGrey(darkness, this.rand());
    e.kind = FxKind.SMOKE; e.x = x; e.y = y; e.z = z;
    e.vx = (this.rand() - 0.5) * 0.6; e.vy = vy; e.vz = (this.rand() - 0.5) * 0.6;
    e.life = life * (0.8 + this.rand() * 0.4); e.delay = 0; e.size0 = size * 0.5; e.size1 = size * 1.6;
    e.r = g; e.g = g * 0.98; e.b = g * 0.95; e.alpha = alpha; e.drag = 0.9; e.lift = 0.35; e.wind = 0.9;
    e.ground = -Infinity; e.bounce = 0; e.heat = 0; e.spin = (this.rand() - 0.5) * 0.5; e.trail = false;
    this.batch.emit(e);
  }

  /** Start a smoke column at (x, y, z); returns its slot (pass it to {@link move} / {@link stop}). */
  column(x: number, y: number, z: number, o: SmokeColumnOptions = {}): number {
    let slot = -1;
    let oldest = Infinity;
    for (let i = 0; i < this.cols.length; i++) {
      if (!this.cols[i].on) { slot = i; break; }
      if (this.cols[i].started < oldest) { oldest = this.cols[i].started; slot = i; }
    }
    const c = this.cols[slot];
    c.on = true; c.x = x; c.y = y; c.z = z; c.t = 0; c.acc = 0; c.started = this.clock;
    c.seconds = o.seconds ?? 10; c.scale = o.scale ?? 1; c.dark = o.darkness ?? 0.85; c.rate = o.rate ?? 10; c.heat = o.heat ?? 0;
    return slot;
  }

  /** Move a column's base (a burning car rolling). */
  move(slot: number, x: number, y: number, z: number): void {
    const c = this.cols[slot];
    if (!c) return;
    c.x = x; c.y = y; c.z = z;
  }

  /** Stop a column (its puffs live out their lives). */
  stop(slot: number): void {
    const c = this.cols[slot];
    if (c) c.on = false;
  }

  /** Stop every column. */
  clear(): void {
    for (const c of this.cols) c.on = false;
  }

  update(dt: number): void {
    this.clock += dt;
    const e = this.e;
    for (const c of this.cols) {
      if (!c.on) continue;
      c.t += dt;
      if (c.t >= c.seconds) { c.on = false; continue; }
      const k = c.t / c.seconds;
      c.acc += dt * c.rate * this.density * (1 - k * 0.66);
      while (c.acc >= 1) {
        c.acc -= 1;
        const g = smokeGrey(c.dark, this.rand());
        const s = c.scale;
        e.kind = FxKind.SMOKE;
        e.x = c.x + (this.rand() - 0.5) * 1.2 * s; e.y = c.y + this.rand() * 0.6 * s; e.z = c.z + (this.rand() - 0.5) * 1.2 * s;
        e.vx = (this.rand() - 0.5) * 0.7; e.vy = (1.6 + this.rand() * 1.4) * Math.sqrt(s); e.vz = (this.rand() - 0.5) * 0.7;
        e.life = (6 + this.rand() * 4) * (0.7 + 0.3 * s); e.delay = 0;
        e.size0 = (0.9 + this.rand() * 0.6) * s; e.size1 = (4.5 + this.rand() * 3) * s;
        e.r = g; e.g = g * 0.97; e.b = g * 0.93; e.alpha = 0.62 + c.dark * 0.25;
        e.drag = 0.55; e.lift = 0.45; e.wind = 1; e.ground = -Infinity; e.bounce = 0;
        e.heat = c.heat * Math.max(0, 1 - k * 1.5); e.spin = (this.rand() - 0.5) * 0.35; e.trail = false;
        this.batch.emit(e);
      }
    }
  }

  private rand(): number {
    this.rng = (Math.imul(this.rng, 1664525) + 1013904223) >>> 0;
    return this.rng / 4294967296;
  }
}

/** Linear albedo of smoke `darkness` (0 white steam … 1 black soot), with a little variation. */
export function smokeGrey(darkness: number, jitter: number): number {
  const d = Math.max(0, Math.min(1, darkness));
  const v = 0.62 * (1 - d) + 0.035 * d;
  return v * (0.88 + jitter * 0.24);
}
