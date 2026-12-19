import { roadConditions } from './roadConditions';
import { stepWeather, type WeatherState } from './timeline';

export const WEATHER_SNAPSHOT_VERSION = 1;

export interface WeatherSnapshot extends WeatherState {
  version: typeof WEATHER_SNAPSHOT_VERSION;
}

/** Circular weather zone in the XZ ground plane with smooth radial feathering. */
export interface WeatherZone {
  id: string;
  x: number;
  z: number;
  /** Full-strength radius, m (> 0). */
  radius: number;
  /** Soft outer transition width beyond `radius`, m (>= 0). Default 0. */
  feather?: number;
  /** Higher priority zones override lower ones when overlapping. Default 0. */
  priority?: number;
  /** Multiplier applied to global rain inside the zone (e.g. 0 under a tunnel roof). Default 1. */
  rainScale?: number;
  /** Additive rain bias in [-1, 1]. Default 0. */
  rainOffset?: number;
  /** Minimum surface wetness inside the zone (e.g. standing puddle). Default 0. */
  wetnessFloor?: number;
  /** Multiplier applied to global wetness inside the zone. Default 1. */
  wetnessScale?: number;
  /** Optional grip multiplier applied on top of weather-derived grip in [0, 1]. Default 1. */
  gripScale?: number;
}

export interface LocalWeatherSample extends WeatherState {
  /** Combined zone grip multiplier in [0, 1] (1 outside zones). */
  zoneGripScale: number;
  /** ID of the highest-priority active zone affecting this sample, or null. */
  activeZoneId: string | null;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

function assertValidWeatherState(value: unknown): WeatherState {
  if (!value || typeof value !== 'object') throw TypeError('Invalid weather state');
  const s = value as Record<string, unknown>;
  const { seed, tick, rain, wetness } = s;
  if (typeof seed !== 'number' || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw RangeError('Invalid weather seed');
  }
  if (typeof tick !== 'number' || !Number.isSafeInteger(tick) || tick < 0) {
    throw RangeError('Invalid weather tick');
  }
  if (typeof rain !== 'number' || !Number.isFinite(rain) || rain < 0 || rain > 1) {
    throw RangeError('Invalid weather rain');
  }
  if (typeof wetness !== 'number' || !Number.isFinite(wetness) || wetness < 0 || wetness > 1) {
    throw RangeError('Invalid weather wetness');
  }
  return { seed, tick, rain, wetness };
}

/** Validate and return an isolated copy of a seeded weather state. */
export function restoreWeatherState(state: WeatherState): WeatherState {
  return assertValidWeatherState(state);
}

/** Serialize a validated weather state to canonical versioned JSON. */
export function serializeWeatherState(state: WeatherState): string {
  const valid = assertValidWeatherState(state);
  const snapshot: WeatherSnapshot = {
    version: WEATHER_SNAPSHOT_VERSION,
    seed: valid.seed,
    tick: valid.tick,
    rain: valid.rain,
    wetness: valid.wetness,
  };
  return JSON.stringify(snapshot);
}

/**
 * Parse and validate a serialized weather snapshot.
 * Rejects malformed JSON, unsupported versions, out-of-range fields, and non-finite numbers.
 */
export function deserializeWeatherState(json: string): WeatherState {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw SyntaxError('Malformed weather snapshot JSON');
  }
  if (!parsed || typeof parsed !== 'object') throw TypeError('Invalid weather snapshot');
  const record = parsed as Record<string, unknown>;
  if (record.version !== WEATHER_SNAPSHOT_VERSION) {
    throw RangeError(`Unsupported weather snapshot version: ${String(record.version)}`);
  }
  return assertValidWeatherState(record);
}

/** Advance a validated weather state by `ticks` fixed 60 Hz ticks without mutating input. */
export function advanceWeather(state: WeatherState, ticks: number): WeatherState {
  if (!Number.isSafeInteger(ticks) || ticks < 0) throw RangeError('Invalid tick count');
  let next = assertValidWeatherState(state);
  for (let i = 0; i < ticks; i++) next = stepWeather(next);
  return next;
}

function zoneWeight(zone: WeatherZone, x: number, z: number): number {
  const feather = zone.feather ?? 0;
  if (
    !zone.id ||
    ![zone.x, zone.z, zone.radius, feather].every(Number.isFinite) ||
    zone.radius <= 0 ||
    feather < 0
  ) {
    throw RangeError(`Invalid weather zone: ${zone.id || '<unnamed>'}`);
  }
  const dist = Math.hypot(x - zone.x, z - zone.z);
  if (dist <= zone.radius) return 1;
  if (feather === 0 || dist >= zone.radius + feather) return 0;
  const t = (dist - zone.radius) / feather;
  return 1 - t * t * (3 - 2 * t);
}

/**
 * Sample local weather at world XZ position `(x, z)` from a global state and optional zones.
 * Zones apply in ascending priority order with smoothstep radial feathering.
 */
export function sampleLocalWeather(
  global: WeatherState,
  zones: readonly WeatherZone[],
  x: number,
  z: number,
): LocalWeatherSample {
  if (![x, z].every(Number.isFinite)) throw RangeError('Invalid sample position');
  const base = assertValidWeatherState(global);
  let rain = base.rain;
  let wetness = base.wetness;
  let zoneGripScale = 1;
  let activeZoneId: string | null = null;

  if (zones.length === 0) {
    return { ...base, zoneGripScale, activeZoneId };
  }

  const ordered = zones
    .map((zone, index) => ({ zone, index, weight: zoneWeight(zone, x, z) }))
    .filter((entry) => entry.weight > 0)
    .sort((a, b) => (a.zone.priority ?? 0) - (b.zone.priority ?? 0) || a.index - b.index);

  for (const { zone, weight } of ordered) {
    const rainScale = zone.rainScale ?? 1;
    const rainOffset = zone.rainOffset ?? 0;
    const wetnessScale = zone.wetnessScale ?? 1;
    const wetnessFloor = zone.wetnessFloor ?? 0;
    const gripScale = zone.gripScale ?? 1;
    if (
      ![rainScale, rainOffset, wetnessScale, wetnessFloor, gripScale].every(Number.isFinite) ||
      rainScale < 0 ||
      wetnessScale < 0 ||
      wetnessFloor < 0 ||
      wetnessFloor > 1 ||
      gripScale < 0 ||
      gripScale > 1
    ) {
      throw RangeError(`Invalid weather zone modifier: ${zone.id}`);
    }

    const targetRain = clamp01(rain * rainScale + rainOffset);
    const targetWetness = clamp01(Math.max(wetnessFloor, wetness * wetnessScale));
    rain = rain + (targetRain - rain) * weight;
    wetness = wetness + (targetWetness - wetness) * weight;
    zoneGripScale = zoneGripScale + (zoneGripScale * gripScale - zoneGripScale) * weight;
    activeZoneId = zone.id;
  }

  return {
    seed: base.seed,
    tick: base.tick,
    rain: clamp01(rain),
    wetness: clamp01(wetness),
    zoneGripScale: clamp01(zoneGripScale),
    activeZoneId,
  };
}

/**
 * Sample lighting and optional ground grip at `(x, z)` from a single weather snapshot.
 * Default `wetGrip = 1` preserves stock grip even inside rain zones unless explicitly opted in.
 */
export function localRoadConditions(
  global: WeatherState,
  zones: readonly WeatherZone[],
  x: number,
  z: number,
  wetGrip = 1,
) {
  const local = sampleLocalWeather(global, zones, x, z);
  const cond = roadConditions(local, wetGrip);
  const groundGrip = clamp01(cond.ground.grip * (wetGrip < 1 ? local.zoneGripScale : 1));
  return {
    ...cond,
    rain: local.rain,
    wetness: local.wetness,
    activeZoneId: local.activeZoneId,
    ground: { grip: groundGrip, top: cond.ground.top },
  };
}
