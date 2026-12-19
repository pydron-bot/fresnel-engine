import { percentile } from '../core/frameStats';
/** One bounded ring per CPU scope. */
export class ScopeCapture {
  private samples: Float64Array;
  private count = 0;
  constructor(
    readonly name: string,
    capacity = 600,
  ) {
    if (!Number.isSafeInteger(capacity) || capacity < 1) throw RangeError('Invalid capacity');
    this.samples = new Float64Array(capacity);
  }
  record(ms: number) {
    if (!Number.isFinite(ms) || ms < 0) throw RangeError('Invalid duration');
    this.samples[this.count++ % this.samples.length] = ms;
  }
  trace() {
    const size = Math.min(this.count, this.samples.length);
    return Array.from({ length: size }, (_, i) => this.samples[(this.count - size + i) % this.samples.length]);
  }
  report() {
    const a = this.samples.subarray(0, Math.min(this.count, this.samples.length));
    return {
      name: this.name,
      count: a.length,
      p50: percentile(a, 0.5),
      p95: percentile(a, 0.95),
      p99: percentile(a, 0.99),
    };
  }
}
