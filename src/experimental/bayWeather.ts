/**
 * Pure, opt-in Bay weather & time handoff helper (`?bay=1&hour=17&rain=0.5`).
 *
 * Validates URL parameters strictly and derives sky lighting multipliers and
 * optional road grip using the existing `roadConditions` / `weatherCycle` math.
 * Returns `null` when `bay=1` is not set so callers incur zero overhead when off.
 */
import { roadConditions } from './roadConditions';

export const DEFAULT_BAY_HOUR = 17;
export const DEFAULT_BAY_RAIN = 0.5;
export const DEFAULT_BAY_WET_GRIP = 0.6;
export const BAY_STORM_THRESHOLD = 0.85;

export type BayWeatherMode = 'clear' | 'rain' | 'storm';

export interface BayWeatherInput {
  hour: number;
  rain: number;
  wetGrip?: number;
}

export interface BayWeatherState {
  readonly enabled: true;
  readonly hour: number;
  readonly rain: number;
  readonly wetness: number;
  readonly wetGrip: number;
  readonly mode: BayWeatherMode;
  readonly sun: number;
  readonly fill: number;
  readonly shadow: number;
  readonly ground: { readonly grip: number; readonly top: number };
}

/** Structural subset of `GameSky` needed to apply rain lighting multipliers. */
export interface BayLitSky {
  sunIntensity: number;
  hemiIntensity: number;
  shadowStrength: number;
  readonly sun: { shadow: { intensity: number } };
}

export function isBayEnabled(search: string): boolean {
  return new URLSearchParams(search).get('bay') === '1';
}

function parseStrictNumber(raw: string, name: string): number {
  const trimmed = raw.trim();
  if (trimmed === '') {
    throw new RangeError(`Bay weather parameter "${name}" must be a number`);
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value)) {
    throw new RangeError(`Bay weather parameter "${name}" must be finite`);
  }
  return value;
}

export function createBayWeatherState(input: BayWeatherInput): BayWeatherState {
  const { hour, rain } = input;
  const wetGrip = input.wetGrip ?? DEFAULT_BAY_WET_GRIP;

  if (!Number.isFinite(hour) || hour < 0 || hour >= 24) {
    throw new RangeError('Bay weather "hour" must be in [0, 24)');
  }
  if (!Number.isFinite(rain) || rain < 0 || rain > 1) {
    throw new RangeError('Bay weather "rain" must be in [0, 1]');
  }
  if (!Number.isFinite(wetGrip) || wetGrip < 0 || wetGrip > 1) {
    throw new RangeError('Bay weather "wetGrip" must be in [0, 1]');
  }

  // Match Curbside's WeatherCycle.force(..., true) wetness target for instant handoff.
  const wetness = Math.min(1, rain * 1.25);
  const cond = roadConditions({ seed: 0, tick: 0, rain, wetness }, wetGrip);
  const mode: BayWeatherMode = rain <= 0 ? 'clear' : rain >= BAY_STORM_THRESHOLD ? 'storm' : 'rain';

  return {
    enabled: true,
    hour,
    rain,
    wetness,
    wetGrip,
    mode,
    sun: cond.sun,
    fill: cond.fill,
    shadow: cond.shadow,
    ground: cond.ground,
  };
}

/**
 * Parse `?bay=1&hour=17&rain=0.5` from a query string.
 * Returns `null` when `bay=1` is absent; throws `RangeError` for invalid values when enabled.
 */
export function parseBayWeather(search: string): BayWeatherState | null {
  const params = new URLSearchParams(search);
  if (params.get('bay') !== '1') return null;

  const rawHour = params.get('hour');
  const rawRain = params.get('rain');
  const rawWetGrip = params.get('wetGrip');

  const hour = rawHour === null ? DEFAULT_BAY_HOUR : parseStrictNumber(rawHour, 'hour');
  const rain = rawRain === null ? DEFAULT_BAY_RAIN : parseStrictNumber(rawRain, 'rain');
  const wetGrip = rawWetGrip === null ? DEFAULT_BAY_WET_GRIP : parseStrictNumber(rawWetGrip, 'wetGrip');

  return createBayWeatherState({ hour, rain, wetGrip });
}

export function applyBayWeatherGround(
  base: { grip: number; top: number } | undefined,
  state: BayWeatherState,
): { grip: number; top: number } {
  return {
    grip: (base?.grip ?? 1) * state.ground.grip,
    top: base?.top ?? 1,
  };
}

export function applyBayWeatherBeforeSky(sky: BayLitSky, state: BayWeatherState): void {
  sky.sunIntensity = state.sun;
  sky.hemiIntensity = state.fill;
}

export function applyBayWeatherAfterSky(sky: BayLitSky, state: BayWeatherState): void {
  sky.sun.shadow.intensity = Math.min(1, sky.shadowStrength * state.shadow);
}

/** Invalid shared links must not prevent either game from launching. */
export function bayLaunchWeather(search: string) {
  try {
    return parseBayWeather(search);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return createBayWeatherState({ hour: DEFAULT_BAY_HOUR, rain: DEFAULT_BAY_RAIN });
  }
}
