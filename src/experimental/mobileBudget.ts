import { FrameRing, HITCH_THRESHOLDS_MS, type FrameSummary } from '../core/frameStats';

export interface MobileBudgetOptions {
  /** Number of recent frame intervals used in reports. Default 240, maximum 4096. */
  windowFrames?: number;
  /** Reduce detail when smoothed frame time stays above this value. Default 24 ms. */
  highMs?: number;
  /** Restore detail below this value. Default 18 ms. */
  lowMs?: number;
  /** Continuous pressure required per reduction. Default 750 ms. */
  pressureMs?: number;
  /** Continuous headroom required per restoration. Default 3000 ms. */
  recoveryMs?: number;
  /** Active time after each change before another streak can start. Default 750 ms. */
  cooldownMs?: number;
  /**
   * A restoration that has to be taken back within this many active ms was too much for the device: the headroom asked
   * for before the next one doubles, up to {@link MOST_PATIENCE} times `recoveryMs`, until one holds, and that next one
   * is watched from its first frame, without the cooldown. So long a wait is not lost to one uneven frame or a pause:
   * time over `lowMs` takes {@link SETBACK} times itself off it. Default 0: always the same wait, without a break.
   */
  relapseMs?: number;
}

export interface MobileBudgetStats {
  /** Zero is the highest detail profile. */
  level: number;
  maxLevel: number;
  /** Raw rolling frame intervals in milliseconds. Empty until the first accepted interval. */
  window: FrameSummary | null;
  /** Counts since reset, including intervals already evicted from the window. */
  samples: number;
  activeMs: number;
  hitches: number;
  skipped: number;
  reductions: number;
  restorations: number;
  /** Active milliseconds spent rendering at each detail level. */
  levelMs: number[];
  smoothedMs: number | null;
  pressureMs: number;
  recoveryMs: number;
  cooldownMs: number;
}

/** The longest wait before detail is restored again, in `recoveryMs`. */
const MOST_PATIENCE = 8;
/** With `relapseMs`: what a ms without headroom takes off the wait, ms. (Short of headroom a fifth of the time, it never ends.) */
const SETBACK = 4;

/**
 * Choose an application-owned detail profile without changing simulation, shaders or resolution.
 * Feed wall-clock frame intervals, never GPU query latencies or time-scaled simulation deltas.
 * The sample path has fixed storage and performs no sorting. Only reading stats creates a snapshot.
 */
export class MobileDetailBudget<T> {
  private readonly profiles: readonly T[];
  private readonly history: FrameRing;
  private readonly settings: Required<MobileBudgetOptions>;
  private readonly levelMs: number[];
  private index = 0;
  private samples = 0;
  private activeMs = 0;
  private skipped = 0;
  private hitches = 0;
  private reductions = 0;
  private restorations = 0;
  private smoothed = 0;
  private pressure = 0;
  private recovery = 0;
  private cooldown = 0;
  /** How many times `recoveryMs` the next restoration waits, and how long the last one has held, ms (null: none, or it has). */
  private patience = 1;
  private restoredFor: number | null = null;

  /** Profiles are ordered from highest detail to least expensive. Treat them as immutable. */
  constructor(profiles: readonly T[], options: MobileBudgetOptions = {}) {
    const {
      windowFrames = 240,
      highMs = 24,
      lowMs = 18,
      pressureMs = 750,
      recoveryMs = 3000,
      cooldownMs = 750,
      relapseMs = 0,
    } = options;
    if (profiles.length < 2 || profiles.length > 32) throw RangeError('Expected 2 to 32 detail profiles');
    if (!Number.isSafeInteger(windowFrames) || windowFrames < 1 || windowFrames > 4096)
      throw RangeError('Invalid mobile budget window');
    if (
      ![highMs, lowMs, pressureMs, recoveryMs, cooldownMs, relapseMs].every(Number.isFinite) ||
      lowMs <= 0 ||
      highMs <= lowMs ||
      pressureMs < 100 ||
      recoveryMs < 100 ||
      cooldownMs < 0 ||
      relapseMs < 0
    )
      throw RangeError('Invalid mobile budget thresholds');
    this.profiles = profiles.slice();
    this.settings = { highMs, lowMs, pressureMs, recoveryMs, cooldownMs, relapseMs, windowFrames };
    this.history = new FrameRing(windowFrames);
    this.levelMs = new Array<number>(profiles.length).fill(0);
  }

  get current(): T {
    return this.profiles[this.index];
  }

  get level(): number {
    return this.index;
  }

  /** Capture adaptation level and hysteresis state across an in-page world handover. */
  snapshot(): { index: number; patience: number; restoredFor: number | null; cooldown: number } {
    return { index: this.index, patience: this.patience, restoredFor: this.restoredFor, cooldown: this.cooldown };
  }

  /** Restore adaptation state captured by {@link snapshot}. Clamps level to this instance's profiles. */
  restore(s: { index: number; patience: number; restoredFor: number | null; cooldown: number }): void {
    this.index = Math.max(0, Math.min(this.profiles.length - 1, Math.round(s.index)));
    this.patience = Math.max(1, Math.min(MOST_PATIENCE, s.patience));
    this.restoredFor = s.restoredFor;
    this.cooldown = Math.max(0, s.cooldown);
    this.smoothed = this.pressure = this.recovery = 0;
  }

  /** Interrupt a streak on a hidden tab, menu or paused frame. Keep cooldown, detail and history (with `relapseMs`, the wait too). */
  pause(): void {
    this.smoothed = this.pressure = 0;
    if (!this.settings.relapseMs) this.recovery = 0;
  }

  /** Start a new measurement, e.g. after changing scenes or quality tiers. */
  reset(): void {
    this.pause();
    this.index = this.recovery = this.cooldown = this.reductions = this.restorations = 0;
    this.hitches = this.activeMs = this.samples = this.skipped = 0;
    this.patience = 1;
    this.restoredFor = null;
    this.history.clear();
    this.levelMs.fill(0);
  }

  /**
   * Call once per active frame. Pass an existing loop's smoothed interval as the second
   * argument to preserve its response, or omit for an internal exponential average.
   * Returns the same profile object until detail changes.
   */
  sample(frameMs: number, smoothedMs?: number): T {
    if (
      !Number.isFinite(frameMs) ||
      frameMs <= 0 ||
      frameMs > HITCH_THRESHOLDS_MS[2] ||
      (smoothedMs !== undefined && (!Number.isFinite(smoothedMs) || smoothedMs <= 0))
    ) {
      this.skipped++;
      this.pause();
      return this.current;
    }
    this.samples++;
    this.activeMs += frameMs;
    this.levelMs[this.index] += frameMs;
    if (frameMs > HITCH_THRESHOLDS_MS[0]) this.hitches++;
    this.history.push(frameMs);

    // A single stall should neither complete a streak nor dominate the next few dozen frames.
    // Preserve the full interval above for telemetry.
    const { highMs, lowMs, pressureMs, recoveryMs, cooldownMs, relapseMs } = this.settings;
    const measured = Math.min(frameMs, highMs * 2.5);
    this.smoothed = smoothedMs ?? (this.smoothed ? this.smoothed * 0.9 + measured * 0.1 : measured);
    const advance = Math.min(frameMs, 60);
    if (this.restoredFor !== null && (this.restoredFor += advance) > relapseMs) {
      this.restoredFor = null;
      this.patience = 1;
    }
    if (this.cooldown > 0) {
      this.cooldown = Math.max(0, this.cooldown - advance);
      return this.current;
    }
    this.pressure = this.index < this.profiles.length - 1 && this.smoothed > highMs ? this.pressure + advance : 0;
    if (this.index > 0 && this.smoothed < lowMs) this.recovery += advance;
    else this.recovery = relapseMs && this.index > 0 ? Math.max(0, this.recovery - advance * SETBACK) : 0;
    if (this.pressure >= pressureMs) {
      this.index++;
      this.reductions++;
      if (this.restoredFor !== null) this.patience = Math.min(MOST_PATIENCE, this.patience * 2);
      this.restoredFor = null;
    } else if (this.recovery >= recoveryMs * this.patience) {
      this.index--;
      this.restorations++;
      if (relapseMs) this.restoredFor = 0;
    } else return this.current;
    this.pressure = this.recovery = 0;
    this.cooldown = this.restoredFor !== null && this.patience > 1 ? 0 : cooldownMs;
    return this.current;
  }

  get stats(): MobileBudgetStats {
    return {
      level: this.index,
      maxLevel: this.profiles.length - 1,
      samples: this.samples,
      activeMs: this.activeMs,
      hitches: this.hitches,
      skipped: this.skipped,
      reductions: this.reductions,
      restorations: this.restorations,
      levelMs: this.levelMs.slice(),
      smoothedMs: this.smoothed || null,
      pressureMs: this.pressure,
      recoveryMs: this.recovery,
      cooldownMs: this.cooldown,
      window: this.history.count ? this.history.summary() : null,
    };
  }
}
