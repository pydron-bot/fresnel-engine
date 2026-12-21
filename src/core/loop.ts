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
  /** Optional wall-clock display cap, e.g. 30 for battery saving. Manual steps remain unpaced. */
  frameCap?: number;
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
  /**
   * Game-time multiplier (default 1): 0 pauses the simulation (frames still render, with `dt` 0), 0.25 is slow motion.
   * Scales the time fed to the fixed steps and the render `dt`; the frame-time average stays wall-clock.
   */
  timeScale = 1;

  private periodMs = 0;
  private rafId = 0;
  private running = false;
  /** Bumped by `start()`: a callback that stops and restarts the loop must not leave the old chain running too. */
  private run = 0;
  /** NaN until the first frame: a manual `step()` before `start()` then counts as a zero-length frame. */
  private lastMs = Number.NaN;
  private accumulator = 0;
  private emaMs = 16.67;

  constructor(opts: EngineLoopOptions) {
    this.setFrameCap(opts.frameCap ?? 0);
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

  /** Update the render rate without interrupting simulation. Zero follows the display. */
  setFrameCap(cap: number): void {
    if (!Number.isFinite(cap) || cap < 0) throw new RangeError('Invalid frame cap');
    this.periodMs = cap ? 1000 / cap : 0;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    const run = ++this.run;
    this.lastMs = performance.now();
    this.accumulator = 0;
    let deadline = this.lastMs;
    const tick = (now: number) => {
      if (!this.running || run !== this.run) return;
      if (this.periodMs) {
        // Carry fractional phase instead of accumulating timer drift. A background gap never
        // schedules a burst of catch-up renders. step() still receives all elapsed simulation time.
        if (now + 0.6 < deadline) {
          this.rafId = requestAnimationFrame(tick);
          return;
        }
        if (now > deadline + this.periodMs) deadline = now;
        deadline += this.periodMs;
      }
      // The probe takes its own clock: rAF's `now` is the frame's vsync time, not when this callback started.
      this.probe?.beginFrame();
      this.step(now);
      this.probe?.endFrame();
      if (!this.running || run !== this.run) return;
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
    // The first frame has no previous one: until 6.7.0 `lastMs` started at 0, so a headless `step(performance.now())`
    // before `start()` was one huge frame (a burst of fixed steps and a 250 ms spike in the average).
    const rawMs = Number.isNaN(this.lastMs) ? 0 : Math.max(0, nowMs - this.lastMs);
    this.lastMs = nowMs;
    if (rawMs > 0) this.emaMs = this.emaMs * 0.9 + Math.min(rawMs, 250) * 0.1;

    const scale = Number.isFinite(this.timeScale) ? Math.max(0, this.timeScale) : 1;
    const frameDt = Math.min(rawMs * 0.001, this.maxFrameDt) * scale;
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
