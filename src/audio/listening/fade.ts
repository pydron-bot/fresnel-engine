import type { HeardSound } from './listeningMix';

/** What was heard a moment ago, dying away. */
export class FadeRing {
  readonly all = new Map<HeardSound, number>();
  private dt = 0;

  step(dt: number): void {
    this.dt = dt;
    for (const [s, v] of this.all) { const left = v * Math.exp(-dt / 0.28); if (left < 0.03) this.all.delete(s); else this.all.set(s, left); }
  }

  see(s: HeardSound, heard: number, much: number): void {
    const now = this.all.get(s) ?? 0, to = heard * much;
    if (to > now) this.all.set(s, now + (to - now) * Math.min(1, 0.2 + this.dt * 12));
  }
}
