/** Discrete steps avoid render-target churn. The simulation and camera never skip frames. */
export class StormBudget {
  private level = 0;
  private frames = 0;
  private heavy = 0;
  private light = 0;
  constructor(public targetMs = 1000 / 60) {}
  get scale() {
    return [1, 0.83, 0.69, 0.56][this.level];
  }
  get samples() {
    return [1, 0.9, 0.75, 0.58][this.level];
  }
  get lightingInterval() {
    return [0, 0.12, 0.3, 0.6][this.level];
  }
  reset() {
    this.level = this.frames = this.heavy = this.light = 0;
  }
  /** Prefer GPU timings. Ignore startup, background tabs and isolated upload stalls. */
  sample(frameMs: number, gpuMs?: number | null) {
    if (!(frameMs > 0 && frameMs < 250) || ++this.frames < 16) return;
    const gpu = !!gpuMs && gpuMs > 0 && gpuMs < 250;
    const load = (gpu ? gpuMs! : frameMs) / this.targetMs;
    // Do not bank pressure at the floor or headroom at the ceiling. Otherwise
    // a long-running game can step the wrong way when the other counter fires.
    this.heavy = this.level === 3 ? 0 : load > (gpu ? 1.04 : 1.19) ? this.heavy + 1 : Math.max(0, this.heavy - 2);
    this.light = this.level === 0 ? 0 : load < (gpu ? 0.76 : 1.04) ? this.light + 1 : Math.max(0, this.light - 6);
    if (this.heavy >= 18 || this.light >= 160) {
      this.level += this.heavy >= 18 ? 1 : -1;
      this.frames = this.heavy = this.light = 0;
    }
  }
}
