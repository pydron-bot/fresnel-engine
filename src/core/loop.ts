/**
 * Fixed-timestep game simulation loop with variable-rate interpolated rendering.
 * Decouples deterministic 60 Hz physics/AI from display refresh rate (30–240 Hz)
 * and guards against spiral-of-death frame stalls after tab switches.
 */
export interface EngineLoopOptions {
  /** Fixed simulation step in seconds (default 1/60). */
  fixedStep?: number;
  /** Maximum frame delta accepted before clamping, in seconds (default 0.1). */
  maxFrameDt?: number;
  /** Maximum simulation substeps per frame (default 5). */
  maxSubSteps?: number;
  /** Called at exact `fixedStep` cadence. */
  onFixedUpdate: (dt: number) => void;
  /** Called once per animation frame with variable `dt` and interpolation `alpha ∈ [0, 1)`. */
  onRender: (dt: number, alpha: number, emaMs: number) => void;
  /**
   * Frame instrumentation told where each frame's main-thread work starts and ends (e.g. `GamePipeline.perf`), so
   * hitch reports split a long frame into JS time and waiting.
   */
  probe?: FrameProbe | null;
}

/** Receives frame boundaries from {@link EngineLoop} (implemented by `PerfProbe`). */
export interface FrameProbe {
  beginFrame(nowMs?: number): void;
  endFrame(nowMs?: number): void;
}

export class EngineLoop {
  private readonly fixedStep: number;
  private readonly maxFrameDt: number;
  private readonly maxSubSteps: number;
  private readonly onFixedUpdate: (dt: number) => void;
  private readonly onRender: (dt: number, alpha: number, emaMs: number) => void;
  /** Frame instrumentation (see {@link EngineLoopOptions.probe}); may be set after construction. */
  probe: FrameProbe | null;

  private rafId = 0;
  private running = false;
  private lastMs = 0;
  private accumulator = 0;
  private emaMs = 16.67;

  constructor(opts: EngineLoopOptions) {
    this.fixedStep = opts.fixedStep ?? 1 / 60;
    this.maxFrameDt = opts.maxFrameDt ?? 0.1;
    this.maxSubSteps = opts.maxSubSteps ?? 5;
    this.onFixedUpdate = opts.onFixedUpdate;
    this.onRender = opts.onRender;
    this.probe = opts.probe ?? null;
  }

  get isRunning(): boolean {
    return this.running;
  }

  get averageFrameMs(): number {
    return this.emaMs;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastMs = performance.now();
    this.accumulator = 0;
    const tick = (now: number) => {
      if (!this.running) return;
      // The probe takes its own clock: rAF's `now` is the frame's vsync time, not when this callback started.
      this.probe?.beginFrame();
      this.step(now);
      this.probe?.endFrame();
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = 0;
  }

  /** Advance one frame manually (useful for deterministic headless tests and benchmarks). */
  step(nowMs: number): void {
    const rawMs = Math.max(0, nowMs - this.lastMs);
    this.lastMs = nowMs;
    if (rawMs > 0) this.emaMs = this.emaMs * 0.9 + Math.min(rawMs, 250) * 0.1;

    const frameDt = Math.min(rawMs * 0.001, this.maxFrameDt);
    this.accumulator += frameDt;

    let steps = 0;
    while (this.accumulator >= this.fixedStep && steps < this.maxSubSteps) {
      this.onFixedUpdate(this.fixedStep);
      this.accumulator -= this.fixedStep;
      steps++;
    }
    if (steps === this.maxSubSteps && this.accumulator >= this.fixedStep) {
      // Spiral-of-death guard: drop the whole steps we could not afford, but KEEP the fractional
      // remainder. Zeroing it would snap `alpha` to 0 and make interpolated actors jump backwards by up
      // to one step (a visible hitch); keeping the phase means only simulated time is lost, not
      // render continuity.
      this.accumulator %= this.fixedStep;
    }

    const alpha = Math.max(0, Math.min(1, this.accumulator / this.fixedStep));
    this.onRender(frameDt, alpha, this.emaMs);
  }
}
