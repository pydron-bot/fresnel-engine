import {
  createVehicleState,
  speed as vehicleSpeed,
  stepVehicle,
  type VehicleControls,
  type VehicleSpec,
  type VehicleState,
} from '../../physics/arcadeVehicle';
import { ScopeCapture } from '../../experimental/capture';
import { roadConditions } from '../../experimental/roadConditions';
import { stepWeather, type WeatherState } from '../../experimental/timeline';
import { localRoadConditions, restoreWeatherState, type WeatherZone } from '../../experimental/weatherZones';

export interface ReplaySample {
  tick: number;
  x: number;
  z: number;
  heading: number;
  speed: number;
  rain: number;
  wetness: number;
  grip: number;
  sun: number;
}

export interface VehicleReplayOptions {
  /** Vehicle spec from `src/physics/arcadeVehicle.ts` (e.g. `SEDAN`). */
  spec: VehicleSpec;
  /** Initial weather snapshot. Defaults to dry clear seed. */
  initialWeather?: WeatherState;
  /** Optional local weather zones sampled at the vehicle's XZ position. */
  zones?: readonly WeatherZone[];
  /** Display frame rate used to drive the fixed 60 Hz physics accumulator. */
  displayHz: number;
  /** Simulated duration in seconds. */
  durationSeconds: number;
  /** Fixed sample interval in physics ticks for trace capture. Default 60 (1 Hz). */
  sampleEveryTicks?: number;
  /** Optional wet grip multiplier in [0, 1]. Omitting keeps stock ground behavior. */
  wetGrip?: number;
  /** Optional initial vehicle pose. */
  start?: { x?: number; z?: number; heading?: number };
  /** Control input provider for a given fixed physics tick (1-based). */
  controlsAt: (tick: number, state: Readonly<VehicleState>) => VehicleControls;
  /** Bounded capacity for CPU timing samples. Default 600. */
  captureCapacity?: number;
}

export interface VehicleReplayResult {
  displayHz: number;
  ticks: number;
  distance: number;
  maxSpeed: number;
  finalHeading: number;
  minGrip: number;
  maxWetness: number;
  trace: ReplaySample[];
  timing: ReturnType<ScopeCapture['report']>;
}

export interface ReplayComparison {
  match: boolean;
  comparedSamples: number;
  maxPositionError: number;
  maxHeadingError: number;
  maxSpeedError: number;
}

export interface ReplayTolerances {
  position?: number;
  heading?: number;
  speed?: number;
}

const DEFAULT_WEATHER: WeatherState = { seed: 1234, tick: 0, rain: 0, wetness: 0 };

function angleDelta(a: number, b: number): number {
  const diff = a - b;
  return Math.abs(Math.atan2(Math.sin(diff), Math.cos(diff)));
}

/**
 * Run a deterministic fixed-60-Hz vehicle + weather replay driven by an arbitrary
 * display refresh rate (`displayHz`), reusing stock `stepVehicle` without modification.
 */
export function runVehicleReplay(options: VehicleReplayOptions): VehicleReplayResult {
  const {
    spec,
    displayHz,
    durationSeconds,
    sampleEveryTicks = 60,
    wetGrip,
    zones = [],
    start,
    controlsAt,
    captureCapacity = 600,
  } = options;
  if (!Number.isFinite(displayHz) || displayHz <= 0) throw RangeError('Invalid displayHz');
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) throw RangeError('Invalid durationSeconds');
  if (!Number.isSafeInteger(sampleEveryTicks) || sampleEveryTicks < 1) {
    throw RangeError('Invalid sampleEveryTicks');
  }

  const fixedDt = 1 / 60;
  // Fractional display frames must still finish exactly the same number of physics ticks.
  const totalFrames = Math.ceil(displayHz * durationSeconds);
  const totalTicks = Math.round(60 * durationSeconds);
  if (!Number.isSafeInteger(totalFrames) || !Number.isSafeInteger(totalTicks) || totalTicks < 1)
    throw RangeError('Invalid replay length');
  const s = createVehicleState(start?.x ?? 0, start?.z ?? 0, start?.heading ?? 0);
  let weather = restoreWeatherState(options.initialWeather ?? DEFAULT_WEATHER);
  const startTick = weather.tick;
  if (!Number.isSafeInteger(startTick + totalTicks)) throw RangeError('Invalid final weather tick');
  const capture = new ScopeCapture('vehicleReplay.tick', captureCapacity);
  const trace: ReplaySample[] = [];

  let distance = 0;
  let maxSpeed = 0;
  let minGrip = 1;
  let maxWetness = weather.wetness;
  let executedTicks = 0;

  for (let frame = 1; frame <= totalFrames; frame++) {
    const targetTick =
      startTick +
      (frame === totalFrames ? totalTicks : Math.min(totalTicks, Math.floor((frame * 60) / displayHz)));
    while (weather.tick < targetTick) {
      const t0 = performance.now();
      weather = stepWeather(weather);
      executedTicks++;

      const sampled =
        zones.length > 0
          ? localRoadConditions(weather, zones, s.x, s.z, wetGrip ?? 1)
          : { ...roadConditions(weather, wetGrip), rain: weather.rain, wetness: weather.wetness };

      const prevX = s.x;
      const prevZ = s.z;
      stepVehicle(
        s,
        controlsAt(executedTicks, s),
        spec,
        fixedDt,
        undefined,
        wetGrip === undefined ? undefined : sampled.ground,
      );
      capture.record(performance.now() - t0);

      distance += Math.hypot(s.x - prevX, s.z - prevZ);
      const spd = vehicleSpeed(s);
      if (spd > maxSpeed) maxSpeed = spd;
      if (sampled.ground.grip < minGrip) minGrip = sampled.ground.grip;
      if (sampled.wetness > maxWetness) maxWetness = sampled.wetness;

      if (executedTicks % sampleEveryTicks === 0 || executedTicks === totalTicks) {
        trace.push({
          tick: weather.tick,
          x: s.x,
          z: s.z,
          heading: s.heading,
          speed: spd,
          rain: sampled.rain,
          wetness: sampled.wetness,
          grip: sampled.ground.grip,
          sun: sampled.sun,
        });
      }
    }
  }

  return {
    displayHz,
    ticks: executedTicks,
    distance,
    maxSpeed,
    finalHeading: s.heading,
    minGrip,
    maxWetness,
    trace,
    timing: capture.report(),
  };
}

/** Compare two replay traces with explicit numeric tolerances. */
export function compareReplayTraces(
  baseline: readonly ReplaySample[],
  candidate: readonly ReplaySample[],
  tolerances: ReplayTolerances = {},
): ReplayComparison {
  const posTol = tolerances.position ?? 1e-6;
  const headingTol = tolerances.heading ?? 1e-6;
  const speedTol = tolerances.speed ?? 1e-6;
  if (![posTol, headingTol, speedTol].every((v) => Number.isFinite(v) && v >= 0))
    throw RangeError('Invalid replay tolerance');
  if (!baseline.length || baseline.length !== candidate.length) {
    return {
      match: false,
      comparedSamples: Math.min(baseline.length, candidate.length),
      maxPositionError: Infinity,
      maxHeadingError: Infinity,
      maxSpeedError: Infinity,
    };
  }

  let maxPositionError = 0;
  let maxHeadingError = 0;
  let maxSpeedError = 0;
  for (let i = 0; i < baseline.length; i++) {
    const a = baseline[i];
    const b = candidate[i];
    if (
      a.tick !== b.tick ||
      !Number.isSafeInteger(a.tick) ||
      ![a.x, b.x, a.z, b.z, a.heading - b.heading, a.speed, b.speed].every(Number.isFinite)
    ) {
      return {
        match: false,
        comparedSamples: i,
        maxPositionError: Infinity,
        maxHeadingError: Infinity,
        maxSpeedError: Infinity,
      };
    }
    const posErr = Math.hypot(a.x - b.x, a.z - b.z);
    const headingErr = angleDelta(a.heading, b.heading);
    const speedErr = Math.abs(a.speed - b.speed);
    if (posErr > maxPositionError) maxPositionError = posErr;
    if (headingErr > maxHeadingError) maxHeadingError = headingErr;
    if (speedErr > maxSpeedError) maxSpeedError = speedErr;
  }

  return {
    match: maxPositionError <= posTol && maxHeadingError <= headingTol && maxSpeedError <= speedTol,
    comparedSamples: baseline.length,
    maxPositionError,
    maxHeadingError,
    maxSpeedError,
  };
}
