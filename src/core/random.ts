/**
 * Small, fast, seedable PRNG (`mulberry32`) for deterministic gameplay simulation (weapon spread,
 * debris bursts, AI jitter). Same seed → same sequence on every platform, so fixed-step sims are
 * reproducible / replayable. Not cryptographically secure.
 */
export class SeededRandom {
  private state: number;

  constructor(seed = 0x2f6b_7a31) {
    this.state = seed >>> 0;
  }

  /** Current internal state (save it to snapshot / rewind the stream). */
  getState(): number {
    return this.state;
  }

  /** Restore a state previously returned by `getState()`. */
  setState(state: number): void {
    this.state = state >>> 0;
  }

  /** Uniform float in `[0, 1)`. */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Uniform float in `[a, b)`. */
  range(a: number, b: number): number {
    return a + (b - a) * this.next();
  }

  /** Uniform integer in `[0, n)` (returns 0 when `n <= 0`). */
  int(n: number): number {
    if (!(n > 0)) return 0;
    return Math.floor(this.next() * Math.floor(n));
  }

  /**
   * Derive an independent child stream from this generator's current state mixed with `seed`
   * (does not advance this generator). The same parent state + seed always yields the same child.
   */
  fork(seed = 0): SeededRandom {
    let h = (this.state ^ Math.imul(seed >>> 0, 0x9e3779b1)) >>> 0;
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    h ^= h >>> 16;
    return new SeededRandom(h >>> 0);
  }
}
