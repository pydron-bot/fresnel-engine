// A phone can expose the DOM HUD before the initially occluded GPU surface
// is presenting. Exercise a real backing-size change across visible frames.
// This is deliberately outside the match simulation and leaves CSS size alone.
export class FirstView {
  private phase: 'idle' | 'first' | 'refresh' | 'restore' | 'check' = 'idle';
  private next = 0;
  private misses = 0;
  private sample?: CanvasRenderingContext2D | null;
  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly warning: HTMLElement,
  ) {}
  start() {
    this.phase = 'first';
    this.misses = 0;
    this.warning.hidden = true;
  }
  beforeFrame(width: number, height: number, resize: (width: number, height: number) => void) {
    if (this.phase === 'idle' || this.phase === 'check' || document.hidden || width < 4 || height < 4) return;
    if (this.phase === 'first') {
      this.phase = 'refresh';
    } else if (this.phase === 'refresh') {
      // Same-size notifications are coalesced by GamePipeline.resize.
      resize(width - 2, height);
      this.phase = 'restore';
    } else {
      resize(width, height);
      this.phase = 'check';
      this.next = performance.now() + 700;
    }
  }
  afterFrame(now: number) {
    if (this.phase !== 'check' || now < this.next || document.hidden) return;
    try {
      if (!this.sample) {
        const probe = document.createElement('canvas');
        probe.width = 16;
        probe.height = 12;
        this.sample = probe.getContext('2d', { willReadFrequently: true });
      }
      const ctx = this.sample;
      if (!ctx) {
        this.phase = 'idle';
        return;
      }
      ctx.clearRect(0, 0, 16, 12);
      ctx.drawImage(this.canvas, 0, 0, 16, 12);
      const pixels = ctx.getImageData(0, 0, 16, 12).data;
      if (pixels.some((value, i) => i % 4 !== 3 && value > 28)) {
        this.phase = 'idle';
        return;
      }
      // Never reload or interrupt an online match on a readback heuristic.
      this.next = now + 850;
      if (++this.misses >= 3) {
        this.warning.hidden = false;
        this.phase = 'idle';
      }
    } catch {
      // Readback can be disabled by the browser.
      this.phase = 'idle';
    }
  }
}
