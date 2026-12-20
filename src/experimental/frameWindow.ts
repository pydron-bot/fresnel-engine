import { percentile } from '../core/frameStats';

export interface FrameWorkReport {
  /** Render loop start through submission, including main-thread waits. */
  cpuP95: number | null;
  cpuSamples: number;
  /** Timestamp queries resolved during the window, potentially delayed by several frames. */
  gpuP95: number | null;
  gpuSamples: number;
  hitches: number;
  worstWindowFps: number;
}

/** Fixed-capacity measurements for a repeatable benchmark. Never substitutes frame time for GPU work. */
export class FrameWindow {
  private readonly cpu: number[] = [];
  private readonly gpu: number[] = [];
  constructor(readonly size = 600) {
    if (!Number.isSafeInteger(size) || size < 1 || size > 100000) throw RangeError('Invalid frame count');
  }
  submission(ms: number) {
    if (this.cpu.length < this.size && Number.isFinite(ms) && ms >= 0) this.cpu.push(ms);
  }
  resolved(ms: number) {
    if (this.gpu.length < this.size && Number.isFinite(ms) && ms > 0) this.gpu.push(ms);
  }
  report(intervals: readonly number[]): FrameWorkReport {
    if (intervals.length !== this.size) throw RangeError('Incomplete frame window');
    let sum = 0,
      worst = 0,
      hitches = 0;
    const width = Math.min(60, this.size);
    for (let i = 0; i < intervals.length; i++) {
      const ms = intervals[i];
      if (!Number.isFinite(ms) || ms <= 0) throw RangeError('Invalid frame interval');
      if (ms > 50) hitches++;
      sum += ms;
      if (i >= width) sum -= intervals[i - width];
      worst = Math.max(worst, sum);
    }
    return {
      cpuP95: this.cpu.length ? percentile(this.cpu, 0.95) : null,
      cpuSamples: this.cpu.length,
      gpuP95: this.gpu.length ? percentile(this.gpu, 0.95) : null,
      gpuSamples: this.gpu.length,
      hitches,
      worstWindowFps: (width * 1000) / worst,
    };
  }
}
