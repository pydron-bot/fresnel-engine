/**
 * `src/world/weatherCycle.ts` — Standalone 1:1 port of Curbside's deterministic weather cycle
 * (`fxWeather.ts` `WeatherCycle`) and rain/snow lighting modulation (`sceneLighting.ts` & `fxDirector.ts`).
 */

/** Northridge's default share of showers that fall as snow (1:1 with original `SNOW_SHARE`). */
export const SNOW_SHARE = 0.35;

/** Rain lighting & shadow modulation constants (1:1 with original `sceneLighting.ts`). */
export const RAIN_SUN_CUT = 0.55;
export const RAIN_FILL_GAIN = 0.2;
export const RAIN_SHADOW_KEEP = 0.35;

export interface WeatherCycleOptions {
  /** Seconds before the first shower `[lo, hi]`. Default `[110, 210]`. */
  firstDry: readonly [number, number];
  /** Seconds between showers `[lo, hi]`. Default `[170, 340]`. */
  dry: readonly [number, number];
  /** Shower duration `[lo, hi]` (s). Default `[55, 115]`. */
  wet: readonly [number, number];
  /** Seconds to ramp rain/snow up to target. Default `7`. */
  rampIn: number;
  /** Seconds to ramp rain/snow down to 0. Default `12`. */
  rampOut: number;
  /** Exponential wetting time constant (s). Default `9`. */
  wetTime: number;
  /** Linear road drying rate (per s). Default `1 / 70`. */
  dryRate: number;
  /** Exponential snow settling time constant (s). Default `30`. */
  coverTime: number;
  /** Linear snow melt rate (per s). Default `1 / 110`. */
  meltRate: number;
}

export const DEFAULT_WEATHER_CYCLE_OPTIONS: Readonly<WeatherCycleOptions> = {
  firstDry: [110, 210],
  dry: [170, 340],
  wet: [55, 115],
  rampIn: 7,
  rampOut: 12,
  wetTime: 9,
  dryRate: 1 / 70,
  coverTime: 30,
  meltRate: 1 / 110,
};

export interface WeatherState {
  raining: boolean;
  rain: number;
  wetness: number;
  target: number;
  timer: number;
  snowing?: boolean;
  snow?: number;
  cover?: number;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function easeLinear(v: number, to: number, dt: number, rampIn: number, rampOut: number): number {
  const d = to - v;
  return v + (d > 0 ? Math.min(d, dt / rampIn) : Math.max(d, -dt / rampOut));
}

/** Sun intensity multiplier during rain (`1 - 0.55 * clamp(rain, 0, 1)`). */
export function rainSun(rain: number): number {
  return 1 - RAIN_SUN_CUT * clamp01(rain);
}

/** Shadow strength multiplier during rain (`1 - (1 - 0.35) * clamp(rain, 0, 1)`). */
export function rainShadow(rain: number): number {
  return 1 - (1 - RAIN_SHADOW_KEEP) * clamp01(rain);
}

/** Hemisphere fill multiplier during rain (`1 + 0.2 * clamp(rain, 0, 1)`). */
export function rainFill(rain: number): number {
  return 1 + RAIN_FILL_GAIN * clamp01(rain);
}

/** Exposure multiplier from rain, snow cover, and flash (`(1 + flash) * (1 - 0.1 * rain - 0.06 * snow)`). */
export function weatherExposureBoost(rain: number, snow: number, flash = 0): number {
  return (1 + flash) * (1 - 0.1 * rain - 0.06 * snow);
}

/**
 * Pure, deterministic rain/snow/wetness/cover state machine (1:1 with original Curbside `WeatherCycle`).
 */
export class WeatherCycle {
  rain = 0;
  wetness = 0;
  snow = 0;
  cover = 0;
  snowShare = 0;
  private target = 0;
  private raining = false;
  private snowing = false;
  private timer: number;
  private readonly opts: WeatherCycleOptions;

  constructor(
    private readonly rand: () => number = Math.random,
    opts: Partial<WeatherCycleOptions> = {},
  ) {
    this.opts = { ...DEFAULT_WEATHER_CYCLE_OPTIONS, ...opts };
    this.timer = this.between(this.opts.firstDry);
  }

  get isRaining(): boolean {
    return this.raining && !this.snowing;
  }

  get isSnowing(): boolean {
    return this.raining && this.snowing;
  }

  private between([lo, hi]: readonly [number, number]): number {
    return lo + this.rand() * (hi - lo);
  }

  /** Force a dry or wet/snowy phase for `seconds` (or a random duration from `opts`). */
  set(raining: boolean, seconds?: number, snow?: boolean): void {
    this.raining = raining;
    if (raining) {
      this.snowing = snow ?? (this.snowShare > 0 && this.rand() < this.snowShare);
    }
    this.target = raining ? 0.55 + this.rand() * 0.45 : 0;
    this.timer = seconds ?? this.between(raining ? this.opts.wet : this.opts.dry);
  }

  /** Advance the cycle by `dt` seconds. */
  step(dt: number): void {
    if (dt <= 0) return;
    this.timer -= dt;
    if (this.timer <= 0) this.set(!this.raining);

    const o = this.opts;
    this.rain = easeLinear(this.rain, this.snowing ? 0 : this.target, dt, o.rampIn, o.rampOut);
    this.snow = easeLinear(this.snow, this.snowing ? this.target : 0, dt, o.rampIn, o.rampOut);

    if (this.rain > 0.05) {
      const want = Math.min(1, this.rain * 1.25);
      if (want > this.wetness) {
        this.wetness += (want - this.wetness) * (1 - Math.exp(-dt / o.wetTime));
      }
    } else {
      this.wetness = Math.max(0, this.wetness - dt * o.dryRate);
    }

    if (this.snow > 0.05 && this.snowShare > 0) {
      const want = Math.min(1, this.snow * 1.2);
      if (want > this.cover) {
        this.cover += (want - this.cover) * (1 - Math.exp(-dt / o.coverTime));
      }
    } else if (this.cover > 0) {
      this.cover = Math.max(0, this.cover - dt * o.meltRate);
      this.wetness = Math.max(this.wetness, Math.min(0.6, this.cover));
    }
  }

  /** Snapshot state for save-game persistence. */
  save(): WeatherState {
    return {
      raining: this.raining,
      rain: this.rain,
      wetness: this.wetness,
      target: this.target,
      timer: this.timer,
      snowing: this.snowing,
      snow: this.snow,
      cover: this.cover,
    };
  }

  /** Restore persisted state (converts snow to rain/wetness if this map has `snowShare <= 0`). */
  restore(w: WeatherState): void {
    this.raining = !!w.raining;
    this.rain = w.rain ?? 0;
    this.wetness = w.wetness ?? 0;
    this.target = w.target ?? 0;
    this.timer = w.timer ?? this.between(this.opts.firstDry);
    if (this.snowShare <= 0) {
      this.snowing = false;
      this.snow = 0;
      this.cover = 0;
      this.rain = Math.max(this.rain, w.snow ?? 0);
      this.wetness = Math.max(this.wetness, Math.min(0.6, w.cover ?? 0));
    } else {
      this.snowing = !!w.snowing;
      this.snow = w.snow ?? 0;
      this.cover = w.cover ?? 0;
    }
  }
}
