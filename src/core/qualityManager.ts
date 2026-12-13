/**
 * `QualityManager` — automatic quality-tier selection and runtime adaptation.
 *
 * Picks an initial tier from the device (or a forced one), then watches frame times and steps the tier down when
 * the frame budget is missed for a sustained period, and back up when there is clear headroom — with hysteresis
 * and a cooldown so it never oscillates, and an upward cap after a downgrade so a tier that already failed isn't
 * retried endlessly. It is renderer-agnostic: it only calls `onChange(tier)` (e.g. `pipeline.setQuality`).
 *
 *   const qm = new QualityManager({ onChange: (t) => pipeline.setQuality(t) });
 *   loop: qm.sample(frameMs);
 */
import { detectDevice, type DeviceInfo, type QualityTier } from './quality';

export const QUALITY_TIERS: readonly QualityTier[] = ['phone', 'low', 'medium', 'high', 'ultra'];

export interface QualityManagerOptions {
  /** Called whenever the tier changes (also once from the constructor unless `notifyInitial` is false). */
  onChange: (tier: QualityTier, reason: 'initial' | 'downgrade' | 'upgrade' | 'manual') => void;
  /** Start tier (default: derived from the device: phone → 'phone', iPad → 'medium', else 'high'). */
  initial?: QualityTier;
  /** Target frame time in ms (default 1000/60). */
  targetMs?: number;
  /** Downgrade when the smoothed frame time exceeds target × this for `windowSec` (default 1.18). */
  downgradeRatio?: number;
  /** Upgrade when the smoothed frame time stays under target × this for `upgradeWindowSec` (default 0.72). */
  upgradeRatio?: number;
  /** Seconds of sustained over-budget frames before downgrading (default 2.5). */
  windowSec?: number;
  /** Seconds of sustained headroom before upgrading (default 8). */
  upgradeWindowSec?: number;
  /** Seconds after any change during which no further automatic change happens (default 4). */
  cooldownSec?: number;
  /** Lowest/highest tier automatic adaptation may pick (default 'phone' / 'ultra'). */
  minTier?: QualityTier;
  maxTier?: QualityTier;
  /** Disable automatic adaptation (manual `setTier` still works). Default true (adaptive). */
  adaptive?: boolean;
  /** Call `onChange(initial, 'initial')` from the constructor (default true). */
  notifyInitial?: boolean;
  /** Override device detection (tests). */
  device?: DeviceInfo;
  /**
   * Gate for automatic changes: a tier change rebuilds the post chain and compiles new pipelines (a freeze on
   * mobile), so return false while that would hurt — driving fast, in combat, in a cut-scene. A due change waits
   * until it returns true again (the evidence keeps accumulating). Manual `setTier` ignores it.
   */
  canChange?: () => boolean;
}

export function defaultTierFor(device: DeviceInfo): QualityTier {
  return device.isPhone ? 'phone' : device.isIPad ? 'medium' : 'high';
}

export class QualityManager {
  adaptive: boolean;
  private tierIndex: number;
  private readonly minIndex: number;
  private maxIndex: number;
  private readonly onChange: QualityManagerOptions['onChange'];
  private readonly canChange: () => boolean;
  private readonly targetMs: number;
  private readonly downRatio: number;
  private readonly upRatio: number;
  private readonly windowSec: number;
  private readonly upWindowSec: number;
  private readonly cooldownSec: number;
  private ema = 0;
  private overSec = 0;
  private underSec = 0;
  private cooldown = 0;
  /** Highest tier index known to sustain the budget after a downgrade (caps re-upgrades). */
  private ceiling: number;

  constructor(opts: QualityManagerOptions) {
    this.onChange = opts.onChange;
    this.canChange = opts.canChange ?? (() => true);
    this.adaptive = opts.adaptive ?? true;
    this.targetMs = opts.targetMs ?? 1000 / 60;
    this.downRatio = opts.downgradeRatio ?? 1.18;
    this.upRatio = opts.upgradeRatio ?? 0.72;
    this.windowSec = opts.windowSec ?? 2.5;
    this.upWindowSec = opts.upgradeWindowSec ?? 8;
    this.cooldownSec = opts.cooldownSec ?? 4;
    this.minIndex = QUALITY_TIERS.indexOf(opts.minTier ?? 'phone');
    this.maxIndex = QUALITY_TIERS.indexOf(opts.maxTier ?? 'ultra');
    if (this.minIndex > this.maxIndex) throw new Error('QualityManager: minTier is above maxTier');
    const initial = opts.initial ?? defaultTierFor(opts.device ?? detectDevice());
    this.tierIndex = this.clamp(QUALITY_TIERS.indexOf(initial));
    this.ceiling = this.maxIndex;
    this.cooldown = this.cooldownSec; // let the first frames (shader compiles, uploads) settle
    if (opts.notifyInitial !== false) this.onChange(this.tier, 'initial');
  }

  get tier(): QualityTier {
    return QUALITY_TIERS[this.tierIndex];
  }

  /** Smoothed frame time in ms. */
  get frameMs(): number {
    return this.ema;
  }

  /** Set the tier explicitly (e.g. from a settings menu). Resets the upgrade ceiling to the new tier or above. */
  setTier(tier: QualityTier): void {
    const i = QUALITY_TIERS.indexOf(tier);
    if (i < 0) throw new Error(`QualityManager: unknown tier "${tier}"`);
    this.ceiling = Math.max(this.ceiling, i);
    this.apply(i, 'manual');
  }

  /** Feed one frame's duration in milliseconds (call once per rendered frame). */
  sample(frameMs: number): void {
    if (!Number.isFinite(frameMs) || frameMs <= 0) return;
    // Ignore hitches longer than 250 ms (tab switch, GC pause, shader compile): they say nothing about steady load.
    const ms = Math.min(frameMs, 250);
    this.ema = this.ema === 0 ? ms : this.ema * 0.92 + ms * 0.08;
    const dt = ms / 1000;
    if (this.cooldown > 0) {
      this.cooldown -= dt;
      return;
    }
    if (!this.adaptive) return;
    if (this.ema > this.targetMs * this.downRatio) {
      this.overSec += dt;
      this.underSec = 0;
      if (this.overSec >= this.windowSec && this.tierIndex > this.minIndex && this.canChange()) {
        // Remember that the tier we leave could not hold the budget.
        this.ceiling = this.tierIndex - 1;
        this.apply(this.tierIndex - 1, 'downgrade');
      }
    } else if (this.ema < this.targetMs * this.upRatio) {
      this.overSec = 0;
      // At the cap there is nothing to upgrade to: don't bank headroom that would fire the moment the cap lifts.
      if (this.tierIndex >= Math.min(this.maxIndex, this.ceiling)) {
        this.underSec = 0;
      } else {
        this.underSec += dt;
        if (this.underSec >= this.upWindowSec && this.canChange()) this.apply(this.tierIndex + 1, 'upgrade');
      }
    } else {
      this.overSec = Math.max(0, this.overSec - dt);
      this.underSec = Math.max(0, this.underSec - dt);
    }
  }

  /** Allow re-trying higher tiers (e.g. after the scene got lighter, or the window shrank). */
  resetCeiling(): void {
    this.ceiling = this.maxIndex;
    this.underSec = 0;
  }

  private apply(index: number, reason: 'downgrade' | 'upgrade' | 'manual'): void {
    const i = this.clamp(index);
    this.overSec = this.underSec = 0;
    this.cooldown = this.cooldownSec;
    this.ema = 0;
    if (i === this.tierIndex) return;
    this.tierIndex = i;
    this.onChange(this.tier, reason);
  }

  private clamp(i: number): number {
    return Math.max(this.minIndex, Math.min(this.maxIndex, i < 0 ? this.maxIndex : i));
  }
}
