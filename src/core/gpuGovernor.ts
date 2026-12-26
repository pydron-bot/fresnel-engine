/**
 * `GpuBudgetGovernor` (Item 6 of docs/archive/engine/OPTIMIZATION_BACKLOG.md):
 *
 * Holds a target frame time by scaling resolution (`renderScale`) and zero-compile effect quality
 * (`ssrScale`, `motionBlurScale`, `bloomScale`, `lodBias`, `distantShadingBias`) using the engine's
 * GPU timestamp queries (`GpuTimer.total`) when available, with automatic fallback to wall-clock
 * frame time when timestamp queries are unsupported (e.g. mobile Safari).
 *
 * Unlike `QualityManager` (which steps discrete presets and rebuilds the post chain), every lever
 * here is strictly zero-compile: no render-pipeline rebuilds and no shader stalls mid-game.
 *
 *   const gov = new GpuBudgetGovernor({ targetMs: 16.67, enabled: true });
 *   loop: gov.sample({ gpuMs: timer.total, frameMs });
 *   // Read gov.budget: { renderScale, ssrScale, motionBlurScale, bloomScale, lodBias, distantShadingBias }
 */

export interface BudgetSample {
  /** GPU frame time in milliseconds (from `GpuTimer.total`), or null/0 when unavailable. */
  gpuMs?: number | null;
  /** Wall-clock frame duration in milliseconds (always available as fallback). */
  frameMs: number;
  /** Optional CPU frame time in milliseconds (for diagnostics only). */
  cpuMs?: number | null;
}

/** Zero-compile quality levers driven by {@link GpuBudgetGovernor}. */
export interface EffectBudget {
  /** Drawing-buffer resolution multiplier in `[minScale, maxScale]` (applied via pixel ratio). */
  renderScale: number;
  /** Screen-space reflections strength multiplier in `[0, 1]` (0 skips SSR passes on 6.17.3+ with zero compiles). */
  ssrScale: number;
  /** Motion-blur strength multiplier in `[0, 1]` (0 shrinks blur pass to 1×1 on 6.17.3+ with zero compiles). */
  motionBlurScale: number;
  /** Bloom intensity multiplier in `[0, 1]`. */
  bloomScale: number;
  /** Multiplier >= 1 applied to screen-size LOD thresholds (higher = swap to simpler LODs sooner). */
  lodBias: number;
  /** Distant-pixel shading simplification strength in `[0, 1]` (Item 8 hook). */
  distantShadingBias: number;
}

export interface GpuBudgetGovernorOptions {
  /** Start enabled (default false so deterministic benchmarks are unaffected unless opted in). */
  enabled?: boolean;
  /** Target frame budget in ms (default 1000 / 60 ≈ 16.67 ms). */
  targetMs?: number;
  /** Degrade when smoothed ms exceeds `targetMs * highWatermark` (default 1.06). */
  highWatermark?: number;
  /** Recover when smoothed ms stays below `targetMs * lowWatermark` (default 0.78). */
  lowWatermark?: number;
  /** Seconds of sustained over-budget frames before stepping down (default 1.0). */
  degradeWindowSec?: number;
  /** Seconds of sustained headroom before stepping up (default 3.5). */
  recoverWindowSec?: number;
  /** Seconds after any step before another step may occur (default 0.75). */
  cooldownSec?: number;
  /** Maximum (base) render scale (default 1.0). */
  maxScale?: number;
  /** Minimum render scale floor (default 0.60). */
  minScale?: number;
  /**
   * Give up the effects first and the resolution only after them (default false: both at once). Without GPU times it also
   * steps down for frames that come late now and then, which an average hides. If the last step is still too slow, it
   * tries the full resolution again for a second or two, and keeps it if that is no slower: then the processor or the
   * display sets the pace. It never asks a display for more pictures than it shows (50 a second, say).
   */
  effectsFirst?: boolean;
  /** Render scale increment per resolution step (default 0.05). */
  scaleStep?: number;
  /** Optional callback fired whenever the active budget changes. */
  onChange?: (budget: Readonly<EffectBudget>, level: number, reason: 'degrade' | 'recover' | 'reset') => void;
}

export interface GpuGovernorStats {
  enabled: boolean;
  source: 'gpu' | 'frame';
  targetMs: number;
  emaMs: number;
  level: number;
  maxLevel: number;
  degrades: number;
  recovers: number;
  budget: EffectBudget;
}

/**
 * Escalation ladder: each level is a monotonic, zero-compile trade-off.
 * Level 0 = full quality (`maxScale`, all effects 1.0, `lodBias` 1.0).
 * Higher levels progressively trim resolution, shed idle-capable effects (motion blur, SSR),
 * tighten screen-size LOD bias, and increase distant-pixel shading simplification.
 */
interface LadderStep {
  /** Fraction of `[minScale, maxScale]` range to drop (0 = maxScale, 1 = minScale). */
  scaleDrop: number;
  ssrScale: number;
  motionBlurScale: number;
  bloomScale: number;
  lodBias: number;
  distantShadingBias: number;
}

const DEFAULT_LADDER: readonly LadderStep[] = [
  { scaleDrop: 0.00, ssrScale: 1.0, motionBlurScale: 1.0, bloomScale: 1.00, lodBias: 1.00, distantShadingBias: 0.00 }, // L0: full
  { scaleDrop: 0.15, ssrScale: 1.0, motionBlurScale: 0.5, bloomScale: 1.00, lodBias: 1.10, distantShadingBias: 0.15 }, // L1: mild res + blur trim
  { scaleDrop: 0.30, ssrScale: 1.0, motionBlurScale: 0.0, bloomScale: 0.90, lodBias: 1.25, distantShadingBias: 0.35 }, // L2: drop motion blur
  { scaleDrop: 0.50, ssrScale: 0.0, motionBlurScale: 0.0, bloomScale: 0.80, lodBias: 1.40, distantShadingBias: 0.55 }, // L3: drop SSR (zero-compile idle)
  { scaleDrop: 0.75, ssrScale: 0.0, motionBlurScale: 0.0, bloomScale: 0.60, lodBias: 1.65, distantShadingBias: 0.80 }, // L4: deeper res + LOD
  { scaleDrop: 1.00, ssrScale: 0.0, motionBlurScale: 0.0, bloomScale: 0.40, lodBias: 1.95, distantShadingBias: 1.00 }, // L5: floor
];

/** `effectsFirst`: everything but the resolution goes in the first {@link EFFECT_LEVELS}. */
const EFFECTS_FIRST: readonly LadderStep[] = [
  DEFAULT_LADDER[0],
  { scaleDrop: 0.00, ssrScale: 1.0, motionBlurScale: 0.0, bloomScale: 1.00, lodBias: 1.25, distantShadingBias: 0.35 }, // L1: motion blur, far detail
  { scaleDrop: 0.00, ssrScale: 0.0, motionBlurScale: 0.0, bloomScale: 0.80, lodBias: 1.50, distantShadingBias: 0.70 }, // L2: all effects
  { scaleDrop: 0.35, ssrScale: 0.0, motionBlurScale: 0.0, bloomScale: 0.80, lodBias: 1.65, distantShadingBias: 0.80 }, // L3: resolution
  { scaleDrop: 0.70, ssrScale: 0.0, motionBlurScale: 0.0, bloomScale: 0.60, lodBias: 1.80, distantShadingBias: 0.90 }, // L4
  { scaleDrop: 1.00, ssrScale: 0.0, motionBlurScale: 0.0, bloomScale: 0.40, lodBias: 1.95, distantShadingBias: 1.00 }, // L5: floor
];
const EFFECT_LEVELS = 2;
/** A lower level has to take at least this share off the frame, or it isn't worth having. */
const WORTH_IT = 0.08;
/** For how long that isn't tried again, s of play; twice as long each time the answer stays the same, at most four times. */
const TRY_AGAIN_SEC = 120;
/** And once a smaller picture was no use twice running: that is the processor, and it stays the processor. */
const SURELY_NO_USE_SEC = 1800;
/**
 * What a trial found is held on to until frames take this much longer for {@link OTHER_WORK_HOLD_SEC}. Where the lower
 * level was worth it, that is more than streets and traffic differ by on a mid-range card (15 to 35 %). Where it was no
 * use, less: the picture is whole there, and a smaller one may be what the next street needs.
 */
const OTHER_WORK = 1.42;
const OTHER_WORK_NO_USE = 1.26;
const OTHER_WORK_HOLD_SEC = 4.5;
/** Below full quality, with frames neither slow nor quick for this long, the higher level is tried, s. */
const BETWEEN_SEC = 30;
/**
 * A display slower than the target: most frames take the same time, at most this many times the target, and no run of
 * {@link PACE_FRAMES} had a tenth of them much quicker. (A frame too slow for a quicker display is shown at one of *its*
 * moments, so there some are.) The target is then a little more than that time.
 */
const PACE_MOST = 1.25;
const PACE_EVEN = 0.75;
/** Once known, it takes this to doubt it: or a run most of which was quicker than such a display can be. */
const PACE_DOUBT = 0.7;
const PACE_QUICKER = 0.9;
/** A run that seemed to is forgotten by this much with each one after: frames end at uneven moments. */
const PACE_FORGET = 1.01;
const PACE_ROOM = 1.08;
const PACE_FRAMES = 48;
/** How long each side of a trial is timed, s, and how long is waited before, for the new size to come in. */
const TRIAL_SEC = 1.8;
const TRIAL_REST = 0.3;
/** A frame that takes this many times the target came late: at 60 pictures a second it was shown twice. */
const LATE = 1.5;
/** The share of the time spent in late frames, over some seconds: too much, and little enough to try more again. */
const LATE_SEC = 4;
const LATE_MOST = 0.1;
const LATE_LEAST = 0.04;
/** What two timings of the same thing may differ by in that share. */
const LATE_NOISE = 0.15;
/** A step up that had to be taken back this soon came too early, s: the next one waits twice as long, at most 16 times. */
const TOO_SOON_SEC = 30;

/** What was seen at one level since a moment. */
interface Seen {
  sec: number;
  frames: number;
  /** Sum of the times. */
  ms: number;
  lateSec: number;
}
const seenNothing = (): Seen => ({ sec: 0, frames: 0, ms: 0, lateSec: 0 });
const average = (s: Seen): number => s.ms / s.frames;
/** Was `low` quicker than `high`, by enough to be worth it? */
const helped = (low: Seen, high: Seen): boolean =>
  average(low) < average(high) * (1 - WORTH_IT) || low.lateSec / low.sec + LATE_NOISE < high.lateSec / high.sec;

/** Keep the governor effective when the chosen tier already caps the display density.
 * Only shrink the cap below the preset's scale. Temporal upscaling owns its output size. */
export function cappedPixelRatio(scaled: number, cap: number | undefined, preset: number, current: number, temporal: boolean) {
  if (cap === undefined) return scaled;
  const fraction = !temporal && preset > 0 ? Math.min(1, current / preset) : 1;
  return Math.min(scaled, cap * fraction);
}

export class GpuBudgetGovernor {
  enabled: boolean;
  targetMs: number;
  private readonly highWatermark: number;
  private readonly lowWatermark: number;
  private readonly degradeWindowSec: number;
  private readonly recoverWindowSec: number;
  private readonly cooldownSec: number;
  private maxScale: number;
  private readonly minScale: number;
  private readonly scaleStep: number;
  private readonly onChange?: GpuBudgetGovernorOptions['onChange'];

  private _level = 0;
  private _emaMs = 0;
  private _source: 'gpu' | 'frame' = 'frame';
  private readonly ladder: readonly LadderStep[];
  /** The last level that keeps the resolution, or none on a ladder that mixes them. */
  private readonly effectLevels: number;
  /** Share of the time in late frames, over {@link LATE_SEC}. */
  private late = 0;
  /** The last frames at this level, and the {@link TRIAL_SEC} before them. */
  private seen = seenNothing();
  private seenBefore: Seen | null = null;
  /**
   * Is a lower level any use? `high` is played for a moment, right after `low`, and if it was no slower `low` once more:
   * only times taken next to each other say it, with the street changing all the while.
   */
  private trial: { low: number; high: number; atLow: Seen; atHigh: Seen | null } | null = null;
  /** What the last trial decided on: the level, and how long a frame took there, ms (0: nothing is decided). */
  private held = 0;
  private heldLevel = 0;
  /** Seconds until that is looked at again. */
  private tryAgain = 0;
  private tryAgainWait = TRY_AGAIN_SEC;
  /** Was the lower level worth it, last time? */
  private lastUseful: boolean | null = null;
  /** For how long frames have taken so much longer than {@link held} that it says nothing of them. */
  private otherWorkSec = 0;
  /** For how long they have been neither slow nor quick below full quality. */
  private betweenSec = 0;
  /** Frame times, until there are enough of them to say something of the display. */
  private readonly times: Float32Array;
  private timesAt = 0;
  /** What a tenth of them stayed under, at the least lately (Infinity: too early to say). */
  private quickest = Infinity;
  /** How long the display shows a picture, ms, if that is what sets the pace (0: it doesn't), and the target then. */
  private displayMs = 0;
  private displayFor = 0;
  /** True once turning effects back on (`L2 → L0`) measurably slowed frames; cleared only on `forget()` or with `held`. */
  private effectsWereCostly = false;
  private recoverWait: number;
  /** Seconds since the last step up, while it is on trial; else -1. */
  private sinceRecover = -1;
  private overSec = 0;
  private underSec = 0;
  private cooldown = 0;
  private degrades = 0;
  private recovers = 0;

  readonly budget: EffectBudget = {
    renderScale: 1,
    ssrScale: 1,
    motionBlurScale: 1,
    bloomScale: 1,
    lodBias: 1,
    distantShadingBias: 0,
  };

  constructor(opts: GpuBudgetGovernorOptions = {}) {
    this.enabled = opts.enabled ?? false;
    this.targetMs = Math.max(4, opts.targetMs ?? 1000 / 60);
    this.highWatermark = Math.max(1.01, opts.highWatermark ?? 1.06);
    this.lowWatermark = Math.min(0.98, Math.max(0.4, opts.lowWatermark ?? 0.78));
    this.degradeWindowSec = Math.max(0.1, opts.degradeWindowSec ?? 1.0);
    // `effectsFirst` defaults to an 8 s recover window (vs 3.5 s) so brief light troughs on a busy street don't
    // climb up a step only to drop back seconds later; genuinely light streets still recover to L0 in ~40 s.
    this.recoverWindowSec = Math.max(0.25, opts.recoverWindowSec ?? (opts.effectsFirst ? 8.0 : 3.5));
    this.recoverWait = this.recoverWindowSec;
    this.ladder = opts.effectsFirst ? EFFECTS_FIRST : DEFAULT_LADDER;
    this.effectLevels = opts.effectsFirst ? EFFECT_LEVELS : -1;
    this.times = new Float32Array(opts.effectsFirst ? PACE_FRAMES : 0);
    this.cooldownSec = Math.max(0.1, opts.cooldownSec ?? 0.75);
    this.maxScale = Math.max(0.5, Math.min(1.5, opts.maxScale ?? 1.0));
    this.minScale = Math.max(0.35, Math.min(this.maxScale, opts.minScale ?? 0.6));
    this.scaleStep = Math.max(0.01, opts.scaleStep ?? 0.05);
    this.onChange = opts.onChange;
    this.applyLevel(0, false, 'reset');
  }

  get level(): number { return this._level; }
  get maxLevel(): number { return this.ladder.length - 1; }
  get emaMs(): number { return this._emaMs; }
  get source(): 'gpu' | 'frame' { return this._source; }

  /** Update the base (Level 0) render scale (e.g. when a quality tier changes). */
  setBaseRenderScale(scale: number): void {
    this.maxScale = Math.max(this.minScale, Math.min(1.5, scale));
    this.applyLevel(this._level, false, 'reset');
  }

  /** Reset governor back to Level 0 (full quality) and clear accumulators. */
  reset(): void {
    this._emaMs = 0;
    this.overSec = 0;
    this.underSec = 0;
    this.cooldown = this.cooldownSec;
    this.forget();
    this.applyLevel(0, this._level !== 0, 'reset');
  }

  /** Stay at this level and time frames anew: what came before (another world, a pause) says nothing of what comes now. */
  pause(): void {
    this._emaMs = this.overSec = this.underSec = 0;
    this.cooldown = this.cooldownSec;
    const back = this.trial?.low;
    this.forget();
    if (back !== undefined && back !== this._level) this.applyLevel(back, true, 'reset');
  }

  /** Nothing is known of what the levels are worth. */
  private forget(): void {
    this.late = this.held = this.tryAgain = this.otherWorkSec = this.betweenSec = 0;
    this.tryAgainWait = TRY_AGAIN_SEC;
    this.lastUseful = null;
    this.displayMs = this.timesAt = 0;
    this.quickest = Infinity;
    this.effectsWereCostly = false;
    this.seen = seenNothing();
    this.seenBefore = this.trial = null;
    this.recoverWait = this.recoverWindowSec;
    this.sinceRecover = -1;
  }

  /** Feed one frame's timing sample. Returns true if the budget level changed this frame. */
  sample(s: BudgetSample): boolean {
    const rawFrame = s.frameMs;
    if (!Number.isFinite(rawFrame) || rawFrame <= 0) return false;
    // Ignore giant hitches (>250ms: tab switch, shader compile, GC pause).
    if (rawFrame > 250) return false;
    const dtSec = rawFrame / 1000;
    const hasGpu = typeof s.gpuMs === 'number' && Number.isFinite(s.gpuMs) && s.gpuMs > 0 && s.gpuMs < 250;
    this._source = hasGpu ? 'gpu' : 'frame';
    const measured = hasGpu ? s.gpuMs! : Math.min(rawFrame, 250);
    this._emaMs = this._emaMs === 0 ? measured : this._emaMs * 0.88 + measured * 0.12;

    if (!this.enabled) return false;
    if (this.effectLevels >= 0 && !hasGpu) this.watchDisplay(rawFrame);

    if (this.sinceRecover >= 0 && (this.sinceRecover += dtSec) > TOO_SOON_SEC) {
      this.sinceRecover = -1;
      this.recoverWait = this.recoverWindowSec;
    }
    if (this.cooldown > 0) {
      this.cooldown -= dtSec;
      return false;
    }

    const target = hasGpu ? this.targetMs : this.aim;
    const hi = target * this.highWatermark;
    const lo = target * this.lowWatermark;
    if (this.effectLevels >= 0) {
      this.look(measured, dtSec, !hasGpu && rawFrame > target * LATE);
      if (this.trial) return this.goOnTrying();
      // Smooth play runs the wait down faster (2×, not 4×, so a brief light stretch doesn't trigger an immediate probe).
      if ((this.tryAgain = Math.max(0, this.tryAgain - dtSec * (this._emaMs < lo && this.late < LATE_LEAST ? 2 : 1))) === 0) this.held = 0;
    }

    if (this._emaMs > hi || this.late > LATE_MOST) {
      this.overSec += dtSec;
      this.betweenSec = Math.max(0, this.betweenSec - dtSec * 2);
      // Sustained headroom requires staying out of over-budget; a heavy wave breaks the streak so alternating
      // light/heavy streets don't accumulate `underSec` and pop up a step only to drop back seconds later.
      this.underSec = 0;
      if (this.overSec < this.degradeWindowSec || (this.effectLevels >= 0 && !hasGpu && this.quickest === Infinity)) return false;
      if (this.held && this._level >= this.heldLevel) {
        // (For a while on end, so that one slow street can't wipe out the wait.)
        if (!this.seenBefore || average(this.seenBefore) < this.held * (this.lastUseful ? OTHER_WORK : OTHER_WORK_NO_USE)) {
          this.otherWorkSec = Math.max(0, this.otherWorkSec - dtSec * 0.5);
          return false;
        }
        this.otherWorkSec += dtSec;
        if (this.otherWorkSec < OTHER_WORK_HOLD_SEC) return false;
        this.otherWorkSec = 0;
        this.held = this.tryAgain = 0;
        this.effectsWereCostly = false;
      }
      if (this.effectLevels >= 0 && this._level === this.maxLevel && this.seenBefore) return this.beginTrial(this.seenBefore);
      if (this._level < this.maxLevel) {
        if (this.sinceRecover >= 0) this.recoverWait = Math.min(this.recoverWait * 2, this.recoverWindowSec * 16);
        this.sinceRecover = -1;
        this.overSec = 0;
        this.underSec = 0;
        this.cooldown = this.cooldownSec;
        this.degrades++;
        this.applyLevel(this._level + 1, true, 'degrade');
        return true;
      }
    } else if (this._emaMs < lo && this.late < LATE_LEAST) {
      this.underSec += dtSec;
      this.overSec = Math.max(0, this.overSec - dtSec * 2);
      if (this.underSec >= this.recoverWait && this._level > 0) {
        this.sinceRecover = 0;
        this.overSec = 0;
        this.underSec = 0;
        this.cooldown = this.cooldownSec;
        this.recovers++;
        this.applyLevel(this._level - 1, true, 'recover');
        return true;
      }
    } else {
      // Inside hysteresis deadband: crossing back above targetMs breaks the headroom streak; otherwise decay gently.
      this.overSec = Math.max(0, this.overSec - dtSec * 0.5);
      this.underSec = this._emaMs >= target ? 0 : Math.max(0, this.underSec - dtSec * 0.5);
      // Here for good, a processor just too slow for the way back up would keep the picture small that a street long
      // past asked for.
      if (this.effectLevels >= 0 && this._level > 0 && !this.held && (this.betweenSec += dtSec) >= BETWEEN_SEC && this.seenBefore) return this.beginTrial(this.seenBefore);
    }
    return false;
  }

  /** What a frame may take: the target, or a little more than a slower display shows a picture for. */
  private get aim(): number {
    return Math.max(this.targetMs, this.displayMs * PACE_ROOM);
  }

  /** `effectsFirst`: does the display set the pace, slower than the target? */
  private watchDisplay(ms: number): void {
    const { times, targetMs } = this;
    if (this.displayFor !== targetMs) {
      // (Half the pictures, to save the battery: another pace.)
      this.displayFor = targetMs;
      this.displayMs = this.timesAt = 0;
      this.quickest = Infinity;
    }
    times[this.timesAt++] = ms;
    if (this.timesAt < times.length) return;
    this.timesAt = 0;
    times.sort();
    const most = times[times.length >> 1];
    this.quickest = Math.min(this.quickest * PACE_FORGET, times[Math.floor(times.length / 10)]);
    if (this.quickest < this.displayMs * PACE_DOUBT || most < this.displayMs * PACE_QUICKER) this.displayMs = 0;
    if (most <= targetMs * PACE_MOST && this.quickest >= most * PACE_EVEN) this.displayMs = most;
  }

  /** Is this level worth it? The higher one for a moment, then. */
  private beginTrial(atLow: Seen): true {
    const high = this._level > this.effectLevels ? this.effectLevels : 0;
    this.overSec = this.underSec = 0;
    this.trial = { low: this._level, high, atLow, atHigh: null };
    return this.tryLevel(high, 'recover');
  }

  /** `effectsFirst`: note a frame. */
  private look(ms: number, sec: number, late: boolean): void {
    this.late += ((late ? 1 : 0) - this.late) * Math.min(1, sec / LATE_SEC);
    const { seen } = this;
    seen.sec += sec;
    seen.frames++;
    seen.ms += ms;
    if (late) seen.lateSec += sec;
    if (seen.sec < TRIAL_SEC || this.trial) return;
    this.seenBefore = seen;
    this.seen = seenNothing();
  }

  private tryLevel(level: number, reason: 'degrade' | 'recover'): true {
    this.cooldown = TRIAL_REST;
    if (reason === 'degrade') this.degrades++;
    else this.recovers++;
    this.applyLevel(level, true, reason);
    return true;
  }

  /** A frame of a trial. The higher level stays only if the lower one was no quicker before it, nor after. */
  private goOnTrying(): boolean {
    const t = this.trial!, { seen } = this, atHigh = this._level === t.high;
    // (Much slower shows at once: no need to go on with it.)
    const bad = atHigh && seen.sec > TRIAL_SEC / 3 && average(seen) > average(t.atLow) * 1.3;
    if (seen.sec < TRIAL_SEC && !bad) return false;
    const useful = atHigh ? helped(t.atLow, seen) : helped(seen, t.atHigh!);
    if (useful && t.high === 0 && t.low > 0) this.effectsWereCostly = true;
    if (!useful) {
      if (atHigh) {
        t.atHigh = seen;
        return this.tryLevel(t.low, 'degrade');
      }
      // The low level is no use. Only try turning effects back on (`L2 → L0`) if `L2` was genuinely no slower
      // than `L5` and effects have not already been shown to hurt while over budget (avoids popping SSR+blur back on).
      const hi = this.aim * this.highWatermark;
      const mayTryEffects = t.high > 0 && average(t.atHigh!) <= average(t.atLow) * 1.02 && !(this._emaMs > hi && this.effectsWereCostly);
      if (mayTryEffects) {
        this.trial = { low: t.high, high: 0, atLow: t.atHigh!, atHigh: null };
        return this.tryLevel(0, 'recover');
      }
    }
    // Decided: the low level is worth it, or settle at `t.high` (never escalate straight to `0` when effects were skipped).
    const level = useful ? t.low : t.high;
    // (Another answer than last time: something has changed, and may again.)
    const again = this.lastUseful === useful && this.heldLevel === level;
    this.held = average(useful ? t.atLow : t.atHigh!);
    this.heldLevel = level;
    this.lastUseful = useful;
    this.otherWorkSec = 0;
    this.trial = null;
    if (!again) this.tryAgainWait = TRY_AGAIN_SEC;
    this.tryAgain = again && !useful ? SURELY_NO_USE_SEC : this.tryAgainWait;
    this.tryAgainWait = Math.min(this.tryAgainWait * 2, TRY_AGAIN_SEC * 4);
    this.overSec = this.underSec = 0;
    if (level === this._level) return false;
    return this.tryLevel(level, useful ? 'degrade' : 'recover');
  }

  get stats(): GpuGovernorStats {
    return {
      enabled: this.enabled,
      source: this._source,
      targetMs: this.targetMs,
      emaMs: this._emaMs,
      level: this._level,
      maxLevel: this.maxLevel,
      degrades: this.degrades,
      recovers: this.recovers,
      budget: { ...this.budget },
    };
  }

  private applyLevel(level: number, notify: boolean, reason: 'degrade' | 'recover' | 'reset'): void {
    const clamped = Math.max(0, Math.min(this.maxLevel, level));
    if (clamped !== this._level) {
      // Another picture: times from before it say nothing of it.
      this.late = this.betweenSec = 0;
      this.seen = seenNothing();
      this.seenBefore = null;
    }
    this._level = clamped;
    const step = this.ladder[clamped];
    const span = Math.max(0, this.maxScale - this.minScale);
    const rawScale = this.maxScale - span * step.scaleDrop;
    const snapped = clamped === 0 ? this.maxScale : Math.round(rawScale / this.scaleStep) * this.scaleStep;
    this.budget.renderScale = +Math.max(this.minScale, Math.min(this.maxScale, snapped)).toFixed(3);
    this.budget.ssrScale = step.ssrScale;
    this.budget.motionBlurScale = step.motionBlurScale;
    this.budget.bloomScale = step.bloomScale;
    this.budget.lodBias = step.lodBias;
    this.budget.distantShadingBias = step.distantShadingBias;
    if (notify) this.onChange?.(this.budget, clamped, reason);
  }
}
