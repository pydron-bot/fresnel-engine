/**
 * The benchmark scenario runner: a frame-driven state machine, independent of renderer and DOM (unit-tested in
 * `tests/benchmark.test.ts`). `GameBenchmark` (`src/webgpu/game/benchmark.ts`) is its host on a `GamePipeline`.
 *
 * For each planned run (scenario × tier):
 *
 *   tier → setup → warmup → settle (N frames) → measure (scenario clock 0 … duration; steps fire at their time)
 *        → teardown → next run … → done
 *
 * The async phases (tier switch, `setup`, warm-up / prewarm, `teardown`) run while the game keeps rendering; frames
 * that arrive meanwhile are ignored. The **scenario clock** advances by each frame's interval capped at `maxStepMs`
 * (default 100 ms — what a game's fixed-step loop simulates per frame at most), so a scripted scenario covers the same
 * gameplay on a 120 Hz desktop, a 30 fps phone and a 1 fps software renderer; on real devices it is wall time.
 */

/** A scripted action at scenario time `at` (seconds from the start of measurement). */
export interface BenchStep<C> {
  at: number;
  label?: string;
  run(ctx: C): void | Promise<void>;
}

export interface BenchScenarioDef<C> {
  /** Unique id (also the `?bench=<name>` selector). */
  name: string;
  label?: string;
  description?: string;
  /** Measured scenario time, seconds (default 10). */
  duration?: number;
  /** Deterministic seed the game should use (the host passes it on; games decide what it seeds). */
  seed?: number;
  /** Before warm-up: place the player, set time/weather … (seed RNGs here). */
  setup?(ctx: C): void | Promise<void>;
  /** Timed actions during measurement ("spawn explosion", "start rain", "police chase" …). */
  steps?: BenchStep<C>[];
  /** Every measured frame: camera paths, held inputs (`t` scenario seconds, `dt` this frame's step, s). */
  update?(ctx: C, t: number, dt: number): void;
  /** After measurement (restore state for the next scenario). */
  teardown?(ctx: C): void | Promise<void>;
}

export interface BenchRun<C> {
  scenario: BenchScenarioDef<C>;
  /** Tier to run at (null = keep the current one). */
  tier: string | null;
  index: number;
  total: number;
  errors: string[];
  /** Paused intervals during measurement (tab hidden …): excluded from the stats; the scenario clock skips them. */
  pauses: number;
  pausedMs: number;
}

export type BenchPhase = 'idle' | 'tier' | 'setup' | 'warmup' | 'settle' | 'measure' | 'teardown' | 'done' | 'cancelled';

/** What the runner needs from its host (measurement and game hooks). */
export interface BenchHost<C, R> {
  readonly ctx: C;
  /** Switch quality tier (only called when a run's tier differs from the previous run's). */
  applyTier?(tier: string, run: BenchRun<C>): void | Promise<void>;
  /** Warm-up: wait for assets, prewarm pipelines (after `setup`). */
  warmup?(run: BenchRun<C>): void | Promise<void>;
  /** Measurement starts (snapshot counters). */
  beginMeasure(run: BenchRun<C>): void;
  /** One measured frame (`intervalMs` of the frame that just ended). */
  frame(intervalMs: number, run: BenchRun<C>, paused?: boolean): void;
  /** Measurement ended: build the result. */
  endMeasure(run: BenchRun<C>): R;
  /** A scripted step fired (e.g. to `mark` it on the frame probe, so hitches name the action). */
  onStep?(step: BenchStep<C>, run: BenchRun<C>): void;
  /** Phase changes (overlay). */
  progress?(phase: BenchPhase, run: BenchRun<C> | null, t: number): void;
}

export interface BenchRunnerOptions {
  /** Cap on one frame's advance of the scenario clock, ms (default 100). */
  maxStepMs?: number;
  /** Frames rendered between warm-up and measurement (default 20). */
  settleFrames?: number;
  /** Multiplies scenario durations and step times (e.g. 0.4 for a quick CI run; default 1). */
  timeScale?: number;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export class BenchScenarioRunner<C, R> {
  phase: BenchPhase = 'idle';
  /** Scenario clock of the current measurement, seconds. */
  t = 0;
  current: BenchRun<C> | null = null;
  readonly results: R[] = [];

  private readonly maxStepMs: number;
  private readonly settleFrames: number;
  private readonly timeScale: number;
  private plan: BenchRun<C>[] = [];
  private next = 0;
  private settleLeft = 0;
  private stepIdx = 0;
  private lastTier: string | null = null;
  private resolveDone: ((r: R[]) => void) | null = null;

  constructor(private readonly host: BenchHost<C, R>, opts: BenchRunnerOptions = {}) {
    this.maxStepMs = opts.maxStepMs ?? 100;
    this.settleFrames = Math.max(0, opts.settleFrames ?? 20);
    this.timeScale = opts.timeScale ?? 1;
  }

  get running(): boolean {
    return this.phase !== 'idle' && this.phase !== 'done' && this.phase !== 'cancelled';
  }

  /** Effective (time-scaled) duration of a scenario, seconds. */
  durationOf(s: BenchScenarioDef<C>): number {
    return (s.duration ?? 10) * this.timeScale;
  }

  /**
   * Run `scenarios` at each of `tiers` (tier-major: every scenario at the first tier, then the next tier …; `[null]`
   * keeps the current tier). Resolves with the results when done (or cancelled: the results so far).
   */
  start(scenarios: readonly BenchScenarioDef<C>[], tiers: readonly (string | null)[] = [null]): Promise<R[]> {
    if (this.running) return Promise.reject(new Error('benchmark already running'));
    this.plan = [];
    this.results.length = 0;
    const total = scenarios.length * tiers.length;
    for (const tier of tiers) for (const scenario of scenarios) this.plan.push({ scenario, tier, index: this.plan.length, total, errors: [], pauses: 0, pausedMs: 0 });
    this.next = 0;
    this.lastTier = null;
    const done = new Promise<R[]>((res) => { this.resolveDone = res; });
    void this.advance();
    return done;
  }

  cancel(): void {
    if (!this.running) return;
    this.setPhase('cancelled');
    this.finish();
  }

  /**
   * Feed every rendered frame (`intervalMs` of the frame that just ended). `paused`: the page was paused during it
   * (tab hidden …): the host is told, but it is no settle frame and does not advance the scenario clock — the
   * measurement runs on until the scenario has its full duration of real frames.
   */
  tick(intervalMs: number, paused = false): void {
    const run = this.current;
    if (!run) return;
    if (this.phase === 'settle') {
      if (paused) return;
      if (--this.settleLeft <= 0) this.beginMeasure(run);
      return;
    }
    if (this.phase !== 'measure') return;
    this.host.frame(intervalMs, run, paused);
    if (paused) {
      run.pauses++;
      run.pausedMs += intervalMs;
      return;
    }
    const dt = Math.max(0, Math.min(intervalMs, this.maxStepMs)) / 1000;
    this.t += dt;
    this.fireSteps(run);
    if (this.phase !== 'measure') return;
    try {
      run.scenario.update?.(this.host.ctx, this.t / this.timeScale, dt);
    } catch (e) {
      run.errors.push(`update: ${errText(e)}`);
    }
    if (this.t >= this.durationOf(run.scenario)) void this.endRun(run);
  }

  private setPhase(p: BenchPhase): void {
    this.phase = p;
    this.host.progress?.(p, this.current, this.t);
  }

  private async guard(run: BenchRun<C>, what: string, fn: (() => void | Promise<void>) | undefined): Promise<void> {
    if (!fn) return;
    try {
      await fn();
    } catch (e) {
      run.errors.push(`${what}: ${errText(e)}`);
    }
  }

  private async advance(): Promise<void> {
    if (this.phase === 'cancelled') return;
    const run = this.plan[this.next++];
    if (!run) {
      this.current = null;
      this.setPhase('done');
      this.finish();
      return;
    }
    this.current = run;
    this.t = 0;
    if (run.tier !== null && run.tier !== this.lastTier) {
      this.setPhase('tier');
      const tier = run.tier;
      await this.guard(run, 'tier', this.host.applyTier && (() => this.host.applyTier!(tier, run)));
      this.lastTier = run.tier;
    }
    if (this.isCancelled()) return;
    this.setPhase('setup');
    await this.guard(run, 'setup', run.scenario.setup && (() => run.scenario.setup!(this.host.ctx)));
    if (this.isCancelled()) return;
    this.setPhase('warmup');
    await this.guard(run, 'warmup', this.host.warmup && (() => this.host.warmup!(run)));
    if (this.isCancelled()) return;
    this.settleLeft = this.settleFrames;
    if (this.settleLeft <= 0) this.beginMeasure(run);
    else this.setPhase('settle');
  }

  private isCancelled(): boolean {
    return (this.phase as BenchPhase) === 'cancelled';
  }

  private beginMeasure(run: BenchRun<C>): void {
    this.t = 0;
    this.stepIdx = 0;
    this.host.beginMeasure(run);
    this.setPhase('measure');
    this.fireSteps(run);
  }

  private fireSteps(run: BenchRun<C>): void {
    const steps = run.scenario.steps ?? [];
    while (this.stepIdx < steps.length && steps[this.stepIdx].at * this.timeScale <= this.t + 1e-9) {
      const step = steps[this.stepIdx++];
      this.host.onStep?.(step, run);
      try {
        const r = step.run(this.host.ctx);
        if (r && typeof (r as Promise<void>).then === 'function') (r as Promise<void>).catch((e) => run.errors.push(`${step.label ?? `step@${step.at}`}: ${errText(e)}`));
      } catch (e) {
        run.errors.push(`${step.label ?? `step@${step.at}`}: ${errText(e)}`);
      }
    }
  }

  private async endRun(run: BenchRun<C>): Promise<void> {
    this.setPhase('teardown');
    let result: R | null = null;
    try {
      result = this.host.endMeasure(run);
    } catch (e) {
      run.errors.push(`report: ${errText(e)}`);
    }
    await this.guard(run, 'teardown', run.scenario.teardown && (() => run.scenario.teardown!(this.host.ctx)));
    if (result !== null) this.results.push(result);
    if (this.isCancelled()) return;
    await this.advance();
  }

  private finish(): void {
    const res = this.resolveDone;
    this.resolveDone = null;
    res?.([...this.results]);
  }
}
