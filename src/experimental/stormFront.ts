/**
 * Opt-in deterministic 90-second dynamic storm front (`?bay=1&front=1&hour=17&rain=0.2`).
 *
 * Reuses `createBayWeatherState` so both Curbside and Tethered share the exact same
 * lighting multipliers, wetness curve, mode thresholds, and optional wet grip math.
 * Strictly inactive unless both `bay=1` and `front=1` are present.
 */
import { createBayWeatherState, isBayEnabled, type BayWeatherState } from './bayWeather';

/** Full cycle duration in seconds: initial -> storm peak (45s) -> initial (90s). */
export const STORM_FRONT_DURATION = 90;
/** Storm peak rain intensity reached at half-cycle (45s). */
export const STORM_FRONT_PEAK_RAIN = 1;

export interface StormFrontSample extends BayWeatherState {
  readonly frontEnabled: true;
  readonly duration: number;
  readonly elapsed: number;
  /** Normalized cycle position in [0, 1). */
  readonly phase: number;
  /** Smooth symmetric envelope in [0, 1]: 0 at start/end, 1 at peak. */
  readonly intensity: number;
  /** Number of completed 90-second cycles. */
  readonly cycle: number;
  readonly initialRain: number;
}

/** True only when both `bay=1` and `front=1` are enabled in the URL query string. */
export function isStormFrontEnabled(search: string): boolean {
  if (!isBayEnabled(search)) return false;
  return new URLSearchParams(search).get('front') === '1';
}

/**
 * Compute deterministic rain intensity along a smooth raised-cosine loop:
 * starts at `initialRain`, intensifies to `max(initialRain, STORM_FRONT_PEAK_RAIN)`
 * at `duration / 2`, and returns cleanly to `initialRain` at `duration`.
 */
export function stormFrontRain(
  initialRain: number,
  elapsedSeconds: number,
  duration = STORM_FRONT_DURATION,
): number {
  if (!Number.isFinite(initialRain) || initialRain < 0 || initialRain > 1) {
    throw new RangeError('Storm front "initialRain" must be in [0, 1]');
  }
  if (!Number.isFinite(elapsedSeconds) || elapsedSeconds < 0) {
    throw new RangeError('Storm front "elapsed" must be finite and >= 0');
  }
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new RangeError('Storm front "duration" must be finite and > 0');
  }
  const local = elapsedSeconds - Math.floor(elapsedSeconds / duration) * duration;
  const phase = local / duration;
  const intensity = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2);
  const peak = Math.max(initialRain, STORM_FRONT_PEAK_RAIN);
  return initialRain + (peak - initialRain) * intensity;
}

/** Sample the complete Bay weather state for a given elapsed time along the storm front. */
export function sampleStormFront(
  initial: BayWeatherState,
  elapsedSeconds: number,
  duration = STORM_FRONT_DURATION,
): StormFrontSample {
  if (!Number.isFinite(elapsedSeconds) || elapsedSeconds < 0) {
    throw new RangeError('Storm front "elapsed" must be finite and >= 0');
  }
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new RangeError('Storm front "duration" must be finite and > 0');
  }
  const cycle = Math.floor(elapsedSeconds / duration);
  const local = elapsedSeconds - cycle * duration;
  const phase = local / duration;
  const intensity = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2);
  const peak = Math.max(initial.rain, STORM_FRONT_PEAK_RAIN);
  const rain = initial.rain + (peak - initial.rain) * intensity;
  const state = createBayWeatherState({
    hour: initial.hour,
    rain,
    wetGrip: initial.wetGrip,
  });

  return {
    ...state,
    frontEnabled: true,
    duration,
    elapsed: elapsedSeconds,
    phase,
    intensity,
    cycle,
    initialRain: initial.rain,
  };
}

/** Stateful helper stepping elapsed time deterministically from an initial `BayWeatherState`. */
export class StormFrontController {
  readonly initial: BayWeatherState;
  readonly duration: number;
  private _elapsed = 0;
  private _current: StormFrontSample;

  constructor(initial: BayWeatherState, duration = STORM_FRONT_DURATION) {
    if (!Number.isFinite(duration) || duration <= 0) {
      throw new RangeError('Storm front "duration" must be finite and > 0');
    }
    this.initial = initial;
    this.duration = duration;
    this._current = sampleStormFront(initial, 0, duration);
  }

  get elapsed(): number {
    return this._elapsed;
  }

  get current(): StormFrontSample {
    return this._current;
  }

  advance(dt: number): StormFrontSample {
    if (!Number.isFinite(dt) || dt < 0) {
      throw new RangeError('Storm front "dt" must be finite and >= 0');
    }
    if (dt === 0) return this._current;
    this._elapsed += dt;
    this._current = sampleStormFront(this.initial, this._elapsed, this.duration);
    return this._current;
  }

  setElapsed(elapsed: number): StormFrontSample {
    if (!Number.isFinite(elapsed) || elapsed < 0) {
      throw new RangeError('Storm front "elapsed" must be finite and >= 0');
    }
    this._elapsed = elapsed;
    this._current = sampleStormFront(this.initial, this._elapsed, this.duration);
    return this._current;
  }

  reset(): StormFrontSample {
    return this.setElapsed(0);
  }
}

/**
 * Create a `StormFrontController` only when `initial` is present and both `bay=1` and `front=1`
 * are set in `search`. Returns `null` for normal play and static `?bay=1` launches.
 */
export function createStormFrontFromSearch(
  search: string,
  initial: BayWeatherState | null,
  duration = STORM_FRONT_DURATION,
): StormFrontController | null {
  if (!initial || !isStormFrontEnabled(search)) return null;
  return new StormFrontController(initial, duration);
}
