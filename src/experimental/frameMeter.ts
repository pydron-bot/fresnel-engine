/** Wall-clock frame rate and mean main-thread work over a short display window.
 * GPU timing comes from the renderer and can lag by several frames. */
export class FrameMeter {
  private elapsed = 0;
  private cpu = 0;
  private gpu = 0;
  private gpuCount = 0;
  private count = 0;
  private previous: number | undefined;
  reading: { fps: number; cpuMs: number; gpuMs: number | null } | null = null;

  /** Drop partial windows when leaving the tab or changing the measurement mode. */
  reset() {
    this.previous = undefined;
    this.elapsed = this.cpu = this.count = this.gpu = this.gpuCount = 0;
    this.reading = null;
  }

  /** Supply each resolved render sample once. Missing samples are never treated as zero. */
  recordGpu(ms: number) {
    if (this.previous !== undefined && Number.isFinite(ms) && ms > 0) {
      this.gpu += ms;
      this.gpuCount++;
    }
  }

  /** Call once just after submitting a frame, with monotonic timestamps in milliseconds.
   * Returns true on a new reading. Pair each work sample with its start-to-start interval. */
  record(start: number, end: number): boolean {
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) {
      this.reset();
      return false;
    }
    const last = this.previous;
    if (last !== undefined && start <= last) this.reset();
    this.previous = start;
    if (last !== undefined && start > last) {
      this.elapsed += start - last;
      this.count++;
    }
    const publish = this.elapsed >= 500;
    if (publish) {
      this.reading = {
        fps: (1000 * this.count) / this.elapsed,
        cpuMs: this.cpu / this.count,
        gpuMs: this.gpuCount ? this.gpu / this.gpuCount : null,
      };
      this.elapsed = this.cpu = this.count = this.gpu = this.gpuCount = 0;
    }
    this.cpu += end - start;
    return publish;
  }
}
