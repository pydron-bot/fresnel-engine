import { FxKind, fxEmit, type FxParticleBatch } from '../../src/index';
import type { FxBlastKind } from './curbsideFx';

/**
 * The moving edges of a Curbside blast. The atlas supplies fine flame detail in the middle.
 * These particles live in world space, so the ground front stays flat and the hot gas has
 * parallax even from above. All stages use the batch clock, including delayed ignition.
 */
export class BlastPlume {
  private readonly e = fxEmit();
  private seed = 0x436172;
  private recent = 0;
  private light = 1;

  constructor(private readonly batch: FxParticleBatch, private readonly density: number) {}

  step(dt: number, night: number): void {
    this.recent = Math.max(0, this.recent - dt * 2.5);
    // Compensate for the game's increased night exposure and lower bloom threshold.
    this.light = 1 - 0.31 * night;
  }

  clear(): void {
    this.recent = 0;
  }

  /** Returns the brightness multiplier for the matching atlas core. */
  burst(kind: FxBlastKind, x: number, y: number, z: number, s: number, chain: number): number {
    const air = kind === 'heli';
    const fuel = kind === 'car' || air;
    const root = Math.sqrt(s);
    this.recent++;
    const share = 1 / Math.max(1, this.recent * 0.65, chain * 0.6);
    const budget = this.density * share * root;
    const gain = this.light * (0.52 + share * 0.48);
    const e = this.e;

    // Short ignition pulse, kept local to the source. Existing game lights illuminate the walls.
    e.kind = FxKind.FLASH;
    e.x = x; e.y = y + (air ? 0 : 1.15 * s); e.z = z;
    e.vx = e.vy = e.vz = e.lift = e.spin = e.wind = e.drag = e.delay = e.heat = 0;
    e.life = 0.135 * root; e.alpha = 0.63 * gain;
    e.size0 = 3.8 * s; e.size1 = 9 * s;
    this.batch.emit(e);

    const axis = this.rand() * Math.PI * 2;
    if (!air) this.dust(x, y, z, s, axis, budget, gain);

    // First a fast horizontal burst. Fuel then catches in staggered pockets, rising faster
    // on one side. Delay the soot to the crest of each plume rather than hiding the ignition.
    const jets = Math.max(1, Math.round(8 * budget));
    const crowns = fuel ? Math.round(6 * budget) : 0;
    for (let i = 0; i < jets + crowns; i++) {
      const rising = i >= jets;
      const index = rising ? i - jets : i;
      const a = axis + (index + this.rand() * 0.42) * Math.PI * 2 / (rising ? crowns : jets);
      const dx = Math.cos(a), dz = Math.sin(a);
      const skew = 1 + 0.24 * Math.cos(a - axis);
      const reach = (rising ? 0.94 : 0.52) * skew * s;
      const speed = (rising ? 2 + this.rand() * 2 : 7 + this.rand() * 5) * root * skew;
      e.kind = FxKind.FIRE;
      e.x = x + dx * reach; e.z = z + dz * reach;
      e.y = y + ((rising ? 1.85 : 0.72) + this.rand() * 0.6 - (air ? 1.15 : 0)) * s;
      e.vx = dx * speed; e.vz = dz * speed;
      e.vy = ((rising ? 6 : 2.5) + this.rand() * 4) * skew * root;
      e.delay = (rising ? 0.14 + this.rand() * 0.24 : this.rand() * 0.05) * root;
      e.life = ((rising ? 1.08 : 0.62) + this.rand() * 0.35) * root;
      e.size0 = (0.9 + this.rand() * 0.7) * s;
      e.size1 = ((rising ? 4.1 : 2.9) + this.rand() * 1.4) * s;
      e.drag = (rising ? 2.3 : 3.7) / root;
      e.lift = rising ? 4 : 2.1; e.wind = rising ? 0.65 : 0.2;
      e.heat = (rising ? 0.64 : 0.76) + this.rand() * 0.18;
      e.alpha = (rising ? 0.87 : 0.74) * gain;
      e.spin = (i % 2 ? -1 : 1) * (0.9 + this.rand());
      this.batch.emit(e);
      if (!rising) continue;

      // Follow the jet to its shoulder. Wind takes over as its momentum dissipates.
      const lag = 0.32 * root;
      const travel = (1 - Math.exp(-e.drag * lag)) / e.drag;
      e.kind = FxKind.SMOKE;
      e.delay += lag;
      e.x += e.vx * travel; e.z += e.vz * travel; e.y += e.vy * travel;
      e.vx *= 0.3; e.vz *= 0.3; e.vy *= 0.34;
      e.life = (2.25 + this.rand() * 1.2) * root;
      e.size0 = 2.2 * s; e.size1 = (5 + this.rand() * 1.6) * s;
      e.r = 0.055; e.g = 0.048; e.b = 0.042;
      e.heat = 0.16; e.alpha = 0.96;
      e.drag = 1.2; e.lift = 1.3; e.wind = 0.95; e.spin *= 0.4;
      this.batch.emit(e);
    }
    return gain;
  }

  private dust(x: number, y: number, z: number, s: number, axis: number, budget: number, gain: number): void {
    const e = this.e;
    const root = Math.sqrt(s);
    e.kind = FxKind.RING;
    e.y = y + 0.1; e.delay = 0.025; e.life = 0.53 * root;
    e.size0 = s; e.size1 = 15 * s;
    e.r = 0.36; e.g = 0.29; e.b = 0.23;
    e.alpha = 0.68 * gain; e.heat = 0.24;
    this.batch.emit(e);

    // Broken, low rolling dust left behind the leading pressure wave.
    const count = Math.round(10 * budget);
    for (let i = 0; i < count; i++) {
      const a = axis + (i + this.rand() * 0.58) * Math.PI * 2 / count;
      const dx = Math.cos(a), dz = Math.sin(a);
      const speed = (11 + this.rand() * 5) * root;
      e.kind = FxKind.SMOKE;
      e.x = x + dx * s; e.y = y + 0.32 * s; e.z = z + dz * s;
      e.vx = dx * speed; e.vy = (0.5 + this.rand() * 1.3) * root; e.vz = dz * speed;
      e.life = (0.84 + this.rand() * 0.62) * root; e.delay = (0.04 + this.rand() * 0.08) * root;
      e.size0 = 0.8 * s; e.size1 = (3.2 + this.rand() * 1.6) * s;
      e.alpha = 0.57; e.heat = 0.18 * gain;
      e.drag = 3.15 / root; e.lift = 0.72; e.wind = 0.35; e.spin = this.rand() * 2 - 1;
      this.batch.emit(e);
    }
  }

  private rand(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }
}
