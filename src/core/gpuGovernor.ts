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
   * Give up the effects first and the resolution only after them (default false: both at once). What was given up for
   * nothing (the processor is what takes long, or the display shows no more pictures a second) is taken back.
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
/** A lower resolution has to take at least this share off the frame, or it is given back. */
const WORTH_IT = 0.08;
/** For how long it isn't tried again then, s of play; twice as long each time, at most eight times. */
const FUTILE_SEC = 120;
/** A step up that had to be taken back this soon came too early, s: the next one waits twice as long, at most 16 times. */
const TOO_SOON_SEC = 10;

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
  /** How long a frame took before the first effect went, and before the resolution was touched, ms. */
  private beforeEffects = 0;
  private beforeScaling = 0;
  /** Seconds left in which no more is given up than the level it is at, because that did nothing. */
  private futile = 0;
  private futileWait = FUTILE_SEC;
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
    this.recoverWindowSec = Math.max(0.25, opts.recoverWindowSec ?? 3.5);
    this.recoverWait = this.recoverWindowSec;
    this.ladder = opts.effectsFirst ? EFFECTS_FIRST : DEFAULT_LADDER;
    this.effectLevels = opts.effectsFirst ? EFFECT_LEVELS : -1;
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
    this.futile = 0;
    this.futileWait = FUTILE_SEC;
    this.recoverWait = this.recoverWindowSec;
    this.sinceRecover = -1;
    this.applyLevel(0, this._level !== 0, 'reset');
  }

  /** Stay at this level and time frames anew: what came before (another world, a pause) says nothing of what comes now. */
  pause(): void {
    this._emaMs = this.overSec = this.underSec = 0;
    this.cooldown = this.cooldownSec;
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

    this.futile = Math.max(0, this.futile - dtSec);
    if (this.sinceRecover >= 0 && (this.sinceRecover += dtSec) > TOO_SOON_SEC) {
      this.sinceRecover = -1;
      this.recoverWait = this.recoverWindowSec;
    }
    if (this.cooldown > 0) {
      this.cooldown -= dtSec;
      return false;
    }

    const hi = this.targetMs * this.highWatermark;
    const lo = this.targetMs * this.lowWatermark;

    if (this._emaMs > hi) {
      this.overSec += dtSec;
      this.underSec = Math.max(0, this.underSec - dtSec * 2);
      if (this.overSec < this.degradeWindowSec) return false;
      const worthIt = this._emaMs / (1 - WORTH_IT);
      if (this._level === this.maxLevel && this.effectLevels >= 0 && worthIt > this.beforeScaling) {
        this.overSec = 0;
        this.futile = this.futileWait;
        this.futileWait = Math.min(this.futileWait * 2, FUTILE_SEC * 8);
        this.recovers++;
        this.applyLevel(worthIt > this.beforeEffects ? 0 : this.effectLevels, true, 'recover');
        return true;
      }
      if (this._level < this.maxLevel && this.futile <= 0) {
        if (this._level === 0) this.beforeEffects = this._emaMs;
        if (this._level === this.effectLevels) this.beforeScaling = this._emaMs;
        if (this.sinceRecover >= 0) this.recoverWait = Math.min(this.recoverWait * 2, this.recoverWindowSec * 16);
        this.sinceRecover = -1;
        this.overSec = 0;
        this.underSec = 0;
        this.cooldown = this.cooldownSec;
        this.degrades++;
        this.applyLevel(this._level + 1, true, 'degrade');
        return true;
      }
    } else if (this._emaMs < lo) {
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
      // Inside hysteresis deadband: gently decay both accumulators.
      this.overSec = Math.max(0, this.overSec - dtSec * 0.5);
      this.underSec = Math.max(0, this.underSec - dtSec * 0.5);
    }
    return false;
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
