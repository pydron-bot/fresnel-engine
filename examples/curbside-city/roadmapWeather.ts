/**
 * Opt-in Fresnel roadmap proof-of-concept for Curbside City (`?roadmap=1`).
 *
 * Reuses `src/experimental/timeline` (`stepWeather`) and `src/experimental/roadConditions`
 * (`roadConditions`) so vehicle wet traction and weather visuals (sky dimming, shadows,
 * rain/wetness particles, road sheen) are driven from the exact same fixed-tick snapshot.
 *
 * Inactive unless `?roadmap=1` is present; default Curbside behavior is untouched.
 */
import { roadConditions } from '../../src/experimental/roadConditions';
import { stepWeather, type WeatherState } from '../../src/experimental/timeline';
import type { RainLitSky } from './curbsidePhase6';

export const ROADMAP_FIXED_DT = 1 / 60;
/** Deterministic default seed whose first `stepWeather` transition starts a moderate shower (~0.43). */
export const DEFAULT_ROADMAP_SEED = 1234;
export const DEFAULT_ROADMAP_WET_GRIP = 0.6;
/** Default simulation multiplier for the browser PoC so wet traction shifts visibly within seconds. */
export const DEFAULT_ROADMAP_SPEED = 10;

export interface RoadmapWeatherSnapshot {
  tick: number;
  seed: number;
  rain: number;
  wetness: number;
  wetGrip: number;
  sun: number;
  fill: number;
  shadow: number;
  ground: { grip: number; top: number };
}

export interface RoadmapWeatherOptions {
  seed?: number;
  wetGrip?: number;
  /** Fixed `stepWeather` ticks executed per 60 Hz sim tick (positive integer). Defaults to 1. */
  ticksPerStep?: number;
  initialWetness?: number;
}

export function isRoadmapEnabled(search: string): boolean {
  return new URLSearchParams(search).get('roadmap') === '1';
}

/** Use the same opt-in for the phone drawing buffer and the low-camera budget. */
export function usesPhoneWeatherBudget(params: URLSearchParams): boolean {
  return params.get('weatherQuality') !== 'full' &&
    (params.get('roadmap') === '1' || params.get('bay') === '1' || params.get('afterhours') === '1' || params.get('storm') === '1' || params.get('tornado') === '1');
}

/** Keep small or low-DPI screens at the normal tier scale. */
export function weatherPixelRatioCaps(search: string) {
  return usesPhoneWeatherBudget(new URLSearchParams(search)) ? { phone: 1.2 } : undefined;
}

export function parseRoadmapWeatherOptions(search: string): Required<RoadmapWeatherOptions> {
  const params = new URLSearchParams(search);
  const rawSeed = Number(params.get('seed'));
  const rawWetGrip = Number(params.get('wetGrip'));
  const rawSpeed = Number(params.get('speed'));
  const rawWet = Number(params.get('wetness'));
  return {
    seed: params.has('seed') && Number.isFinite(rawSeed) ? (rawSeed >>> 0) : DEFAULT_ROADMAP_SEED,
    wetGrip:
      params.has('wetGrip') && Number.isFinite(rawWetGrip)
        ? Math.min(1, Math.max(0, rawWetGrip))
        : DEFAULT_ROADMAP_WET_GRIP,
    ticksPerStep:
      params.has('speed') && Number.isFinite(rawSpeed) && rawSpeed >= 1
        ? Math.min(120, Math.round(rawSpeed))
        : DEFAULT_ROADMAP_SPEED,
    initialWetness:
      params.has('wetness') && Number.isFinite(rawWet)
        ? Math.min(1, Math.max(0, rawWet))
        : 0,
  };
}

/**
 * Fixed 60 Hz wrapper around `stepWeather` and `roadConditions`.
 * Calling `advance(dt)` accumulates frame deltas and steps deterministically regardless of FPS.
 */
export class RoadmapWeatherController {
  readonly wetGrip: number;
  readonly ticksPerStep: number;
  private acc = 0;
  private state: WeatherState;

  constructor(opts: RoadmapWeatherOptions = {}) {
    const seed = (opts.seed ?? DEFAULT_ROADMAP_SEED) >>> 0;
    const wetGrip = opts.wetGrip ?? DEFAULT_ROADMAP_WET_GRIP;
    const ticksPerStep = opts.ticksPerStep ?? 1;
    const initialWetness = opts.initialWetness ?? 0;
    if (!Number.isFinite(wetGrip) || wetGrip < 0 || wetGrip > 1) {
      throw new RangeError('wetGrip must be in [0, 1]');
    }
    if (!Number.isSafeInteger(ticksPerStep) || ticksPerStep < 1) {
      throw new RangeError('ticksPerStep must be a positive integer');
    }
    if (!Number.isFinite(initialWetness) || initialWetness < 0 || initialWetness > 1) {
      throw new RangeError('initialWetness must be in [0, 1]');
    }
    this.wetGrip = wetGrip;
    this.ticksPerStep = ticksPerStep;
    this.state = { seed, tick: 0, rain: 0, wetness: initialWetness };
    // Prime tick 0 so the first snapshot already reflects the seeded weather state.
    this.stepOne();
  }

  private stepOne(): void {
    this.state = stepWeather(this.state);
  }

  /** Advance using a wall/frame delta (clamped to avoid spiral-of-death after tab switches). */
  advance(dt: number): RoadmapWeatherSnapshot {
    if (!Number.isFinite(dt) || dt < 0) {
      throw new RangeError('dt must be finite and >= 0');
    }
    this.acc += Math.min(dt, 0.25);
    while (this.acc >= ROADMAP_FIXED_DT - 1e-9) {
      this.acc -= ROADMAP_FIXED_DT;
      for (let i = 0; i < this.ticksPerStep; i++) {
        this.stepOne();
      }
    }
    return this.snapshot();
  }

  /** Advance by an exact number of fixed `stepWeather` ticks (useful for deterministic tests). */
  stepTicks(count: number): RoadmapWeatherSnapshot {
    if (!Number.isSafeInteger(count) || count < 0) {
      throw new RangeError('count must be a non-negative integer');
    }
    for (let i = 0; i < count; i++) this.stepOne();
    return this.snapshot();
  }

  snapshot(): RoadmapWeatherSnapshot {
    const cond = roadConditions(this.state, this.wetGrip);
    return {
      tick: cond.tick,
      seed: this.state.seed,
      rain: this.state.rain,
      wetness: this.state.wetness,
      wetGrip: this.wetGrip,
      sun: cond.sun,
      fill: cond.fill,
      shadow: cond.shadow,
      ground: cond.ground,
    };
  }

  /**
   * Combine the roadmap wet traction multiplier with any existing per-surface grip.
   * Leaves `base.top` intact (or uses `1` when the map has no country ground).
   */
  applyGround(base?: { grip: number; top: number }, ground = this.snapshot().ground): { grip: number; top: number } {
    const { grip } = ground;
    return { grip: (base?.grip ?? 1) * grip, top: base?.top ?? 1 };
  }
}

export function applyRoadConditionsBeforeSky(sky: RainLitSky, snap: RoadmapWeatherSnapshot): void {
  sky.sunIntensity = snap.sun;
  sky.hemiIntensity = snap.fill;
}

export function applyRoadConditionsAfterSky(sky: RainLitSky, snap: RoadmapWeatherSnapshot): void {
  sky.sun.shadow.intensity = Math.min(1, sky.shadowStrength * snap.shadow);
}

/** Compact, mobile-safe live readout pill for `?roadmap=1&metrics=1`. */
export class RoadmapWeatherHud {
  readonly el: HTMLDivElement;
  private readonly line: HTMLSpanElement;
  private lastText = '';
  private nextRefreshMs = 0;

  constructor(parent: HTMLElement = document.body) {
    const el = document.createElement('div');
    el.id = 'roadmap-weather-hud';
    el.setAttribute('aria-live', 'off');
    el.style.cssText = [
      'position:fixed',
      'left:max(10px, env(safe-area-inset-left))',
      'bottom:max(10px, env(safe-area-inset-bottom))',
      'z-index:950',
      'pointer-events:none',
      'display:inline-flex',
      'flex-wrap:wrap',
      'align-items:center',
      'gap:6px 10px',
      'max-width:calc(100vw - 20px - env(safe-area-inset-left) - env(safe-area-inset-right))',
      'padding:6px 10px',
      'border-radius:10px',
      'background:rgba(10,14,22,0.91)',
      'border:1px solid rgba(148,184,255,0.28)',
      'contain:layout paint',
      'color:#e6eefb',
      'font:600 11px/1.25 ui-monospace,SFMono-Regular,Menlo,monospace',
      'letter-spacing:0.01em',
      'box-shadow:0 4px 16px rgba(0,0,0,0.28)',
    ].join(';');

    const badge = document.createElement('span');
    badge.textContent = 'ROADMAP';
    badge.style.cssText = 'color:#7cc4ff;font-weight:700;letter-spacing:0.06em;';

    const line = document.createElement('span');
    line.dataset.roadmapField = 'summary';

    el.append(badge, line);
    parent.appendChild(el);
    this.el = el;
    this.line = line;
  }

  update(snap: RoadmapWeatherSnapshot, nowMs = performance.now()): void {
    if (nowMs < this.nextRefreshMs) return;
    this.nextRefreshMs = nowMs + 250;
    const rainPct = Math.round(snap.rain * 100);
    const wetPct = Math.round(snap.wetness * 100);
    const text = `t${snap.tick} · rain ${rainPct}% · wet ${wetPct}% · grip ${snap.ground.grip.toFixed(2)}x · sun ${snap.sun.toFixed(2)}x`;
    if (text !== this.lastText) {
      this.lastText = text;
      this.line.textContent = text;
    }
  }

  dispose(): void {
    this.el.remove();
  }
}
