import { PerformanceObserver } from 'node:perf_hooks';
export class Garbage {
  bytes = 0; private last = process.memoryUsage().heapUsed; count = 0; ms = 0; longest = 0;
  private o = new PerformanceObserver((l) => { for (const e of l.getEntries()) { this.count++; this.ms += e.duration; this.longest = Math.max(this.longest, e.duration); } });
  constructor() { this.o.observe({ entryTypes: ['gc'] }); }
  sample() { const h = process.memoryUsage().heapUsed; if (h > this.last) this.bytes += h - this.last; this.last = h; }
  async end() { await new Promise((r) => setTimeout(r, 30)); this.o.disconnect(); return this; }
}
export function stats(a: Float32Array | number[], n = a.length) {
  const s = Float64Array.from(a.slice(0, n) as ArrayLike<number>).sort(); let sum = 0; for (const v of s) sum += v;
  const q = (p: number) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return { mean: sum / s.length, p50: q(0.5), p95: q(0.95), p99: q(0.99), p999: q(0.999), max: s[s.length - 1] };
}
export const f = (v: number, d = 3) => Number(v.toFixed(d));
