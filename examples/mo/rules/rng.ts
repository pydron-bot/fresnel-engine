/**
 * Deterministic seeded PRNG wrapping Fresnel Engine's `SeededRandom` (`src/core/random.ts`).
 * Zero duplicate PRNG logic, zero globals or `Math.random()`.
 */
import { SeededRandom } from '../../../src/core/random';

export class SeededRng {
  private readonly inner: SeededRandom;

  constructor(seed: number) {
    this.inner = new SeededRandom((seed >>> 0) || 0x9e3779b9);
  }

  get state(): number {
    return this.inner.getState();
  }

  set state(v: number) {
    this.inner.setState(v);
  }

  /** Returns float in `[0, 1)`. */
  next(): number {
    return this.inner.next();
  }

  range(a: number, b: number): number {
    return this.inner.range(a, b);
  }

  /** Inclusive integer in `[min, maxInclusive]`. */
  int(min: number, maxInclusive: number): number {
    const span = Math.max(0, Math.floor(maxInclusive) - Math.floor(min) + 1);
    return Math.floor(min) + this.inner.int(span);
  }

  pick<T>(arr: readonly T[]): T {
    return arr[this.inner.int(arr.length)];
  }

  shuffle<T>(arr: T[]): T[] {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = this.inner.int(i + 1);
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }
}
