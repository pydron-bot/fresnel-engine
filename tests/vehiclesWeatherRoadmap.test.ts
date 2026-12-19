import { describe, expect, test } from 'vitest';
import {
  DEFAULT_WHEEL_LAYOUT,
  computeWheelLoads,
  resolveSurfaceGrip,
  solveFourWheelGrip,
  type WheelPatchInput,
} from '../src/experimental/roadConditions';
import { compareReplayTraces, runVehicleReplay } from '../src/kits/vehicles/vehicleReplay';
import {
  WEATHER_SNAPSHOT_VERSION,
  advanceWeather,
  deserializeWeatherState,
  localRoadConditions,
  restoreWeatherState,
  sampleLocalWeather,
  serializeWeatherState,
  type WeatherZone,
} from '../src/experimental/weatherZones';
import { SEDAN } from '../src/physics/arcadeVehicle';

describe('per-wheel load transfer', () => {
  test('static equilibrium matches weight distribution and left-right symmetry', () => {
    const loads = computeWheelLoads(0, 0);
    const totalWeight = DEFAULT_WHEEL_LAYOUT.mass * DEFAULT_WHEEL_LAYOUT.gravity;
    expect(loads.fl).toBeCloseTo(loads.fr);
    expect(loads.rl).toBeCloseTo(loads.rr);
    expect(loads.fl + loads.fr).toBeCloseTo(totalWeight * DEFAULT_WHEEL_LAYOUT.frontBias);
    expect(loads.rl + loads.rr).toBeCloseTo(totalWeight * (1 - DEFAULT_WHEEL_LAYOUT.frontBias));
    expect(loads.lifted).toBe(0);
  });

  test('braking shifts load forward and acceleration shifts load rearward', () => {
    const brake = computeWheelLoads(-8, 0);
    const accel = computeWheelLoads(8, 0);
    const total = DEFAULT_WHEEL_LAYOUT.mass * DEFAULT_WHEEL_LAYOUT.gravity;
    expect(brake.fl + brake.fr).toBeGreaterThan(accel.fl + accel.fr);
    expect(accel.rl + accel.rr).toBeGreaterThan(brake.rl + brake.rr);
    expect(brake.fl + brake.fr + brake.rl + brake.rr).toBeCloseTo(total);
    expect(accel.fl + accel.fr + accel.rl + accel.rr).toBeCloseTo(total);
  });

  test('cornering transfers load outward symmetrically with roll stiffness split', () => {
    const leftTurn = computeWheelLoads(0, 7);
    const rightTurn = computeWheelLoads(0, -7);
    expect(leftTurn.fr).toBeCloseTo(rightTurn.fl);
    expect(leftTurn.rr).toBeCloseTo(rightTurn.rl);
    expect(leftTurn.fr).toBeGreaterThan(leftTurn.fl);
    expect(leftTurn.rr).toBeGreaterThan(leftTurn.rl);
    // Higher frontRollShare shifts more lateral delta to front axle than rear.
    expect(leftTurn.fr - leftTurn.fl).toBeGreaterThan(leftTurn.rr - leftTurn.rl);
  });

  test('extreme acceleration clamps lifted wheels to zero and preserves total weight', () => {
    const loads = computeWheelLoads(0, 25);
    const total = DEFAULT_WHEEL_LAYOUT.mass * DEFAULT_WHEEL_LAYOUT.gravity;
    expect(loads.fl).toBe(0);
    expect(loads.rl).toBe(0);
    expect(loads.lifted).toBe(2);
    expect(loads.fl + loads.fr + loads.rl + loads.rr).toBeCloseTo(total);
  });

  test('airborne flag zeroes all wheel loads and rejects invalid inputs', () => {
    expect(computeWheelLoads(5, 5, DEFAULT_WHEEL_LAYOUT, true)).toEqual({
      fl: 0,
      fr: 0,
      rl: 0,
      rr: 0,
      lifted: 4,
    });
    expect(() => computeWheelLoads(Number.NaN, 0)).toThrow(RangeError);
    expect(() => computeWheelLoads(0, 0, { ...DEFAULT_WHEEL_LAYOUT, wheelbase: 0 })).toThrow(RangeError);
  });
});

describe('mixed wet surface grip and four-wheel forces', () => {
  const dryPatch: WheelPatchInput = {
    forward: 12,
    lateral: 0,
    tread: 0,
    surfaceMu: 1.0,
    wetGrip: 0.55,
    wetness: 0,
  };

  test('resolveSurfaceGrip interpolates dry to wet and rejects out-of-range inputs', () => {
    expect(resolveSurfaceGrip(1.0, 0.55, 0)).toBeCloseTo(1.0);
    expect(resolveSurfaceGrip(1.0, 0.55, 1)).toBeCloseTo(0.55);
    expect(resolveSurfaceGrip(0.8, 0.5, 0.5)).toBeCloseTo(0.6);
    expect(() => resolveSurfaceGrip(-0.1, 0.5, 0.5)).toThrow(RangeError);
    expect(() => resolveSurfaceGrip(1, 1.2, 0)).toThrow(RangeError);
  });

  test('split-mu braking produces asymmetric longitudinal force and yaw moment', () => {
    const loads = computeWheelLoads(-6, 0);
    const wetRight: WheelPatchInput = { ...dryPatch, wetness: 1 };
    const result = solveFourWheelGrip(loads, {
      fl: dryPatch,
      fr: wetRight,
      rl: dryPatch,
      rr: wetRight,
    });

    // Left wheels on dry tarmac brake harder (more negative) than right wheels on wet surface.
    expect(result.fl.longitudinal).toBeLessThan(result.fr.longitudinal);
    expect(result.rl.longitudinal).toBeLessThan(result.rr.longitudinal);
    // Stronger braking on the left side pulls the nose left (+yaw moment).
    expect(result.yawMoment).toBeGreaterThan(0);
    expect(result.totalLongitudinal).toBeLessThan(0);
  });

  test('grounded=false produces zero force and zero-speed idle stays near zero', () => {
    const loads = computeWheelLoads(0, 0);
    const airPatch: WheelPatchInput = { ...dryPatch, grounded: false };
    const idlePatch: WheelPatchInput = {
      forward: 0,
      lateral: 0,
      tread: 0,
      surfaceMu: 1,
      wetGrip: 0.6,
      wetness: 0.5,
    };
    const res = solveFourWheelGrip(loads, {
      fl: airPatch,
      fr: idlePatch,
      rl: idlePatch,
      rr: idlePatch,
    });
    expect(res.fl.longitudinal).toBe(0);
    expect(res.fl.lateral).toBe(0);
    expect(res.fl.normal).toBe(0);
    expect(res.totalLongitudinal).toBe(0);
    expect(res.totalLateral).toBe(0);
  });
});

describe('seeded weather restore and local zones', () => {
  test('mid-storm snapshot round-trips and matches uninterrupted progression', () => {
    const start = { seed: 424242, tick: 0, rain: 0, wetness: 0 };
    const mid = advanceWeather(start, 3750);
    const uninterrupted = advanceWeather(mid, 1200);

    const json = serializeWeatherState(mid);
    const restored = deserializeWeatherState(json);
    const resumed = advanceWeather(restored, 1200);

    expect(resumed).toEqual(uninterrupted);
    expect(restored).not.toBe(mid);
    expect(restoreWeatherState(mid)).not.toBe(mid);
  });

  test('deserializeWeatherState rejects malformed, future-version, and out-of-range snapshots', () => {
    expect(() => deserializeWeatherState('{not json')).toThrow(SyntaxError);
    expect(() =>
      deserializeWeatherState(
        JSON.stringify({ version: WEATHER_SNAPSHOT_VERSION + 1, seed: 1, tick: 0, rain: 0, wetness: 0 }),
      ),
    ).toThrow(RangeError);
    expect(() =>
      deserializeWeatherState(
        JSON.stringify({ version: WEATHER_SNAPSHOT_VERSION, seed: 1, tick: -1, rain: 0, wetness: 0 }),
      ),
    ).toThrow(RangeError);
    expect(() =>
      deserializeWeatherState(
        JSON.stringify({ version: WEATHER_SNAPSHOT_VERSION, seed: 1, tick: 0, rain: 1.5, wetness: 0 }),
      ),
    ).toThrow(RangeError);
    expect(() =>
      deserializeWeatherState(
        JSON.stringify({ version: WEATHER_SNAPSHOT_VERSION, seed: 1.2, tick: 0, rain: 0, wetness: 0 }),
      ),
    ).toThrow(RangeError);
  });

  test('local zones feather smoothly, respect priority, and leave global grip opt-in', () => {
    const global = { seed: 99, tick: 120, rain: 0.8, wetness: 0.6 };
    const zones: WeatherZone[] = [
      {
        id: 'storm-puddle',
        x: 0,
        z: 0,
        radius: 10,
        feather: 10,
        priority: 1,
        wetnessFloor: 0.95,
        gripScale: 0.7,
      },
      {
        id: 'tunnel-roof',
        x: 0,
        z: 0,
        radius: 5,
        feather: 0,
        priority: 2,
        rainScale: 0,
        wetnessScale: 0.2,
        gripScale: 1,
      },
    ];

    const outside = sampleLocalWeather(global, zones, 40, 0);
    expect(outside.rain).toBeCloseTo(0.8);
    expect(outside.wetness).toBeCloseTo(0.6);
    expect(outside.activeZoneId).toBeNull();

    const feathered = sampleLocalWeather(global, zones, 15, 0);
    expect(feathered.wetness).toBeGreaterThan(0.6);
    expect(feathered.wetness).toBeLessThan(0.95);
    expect(feathered.activeZoneId).toBe('storm-puddle');

    const insidePuddle = sampleLocalWeather(global, zones, 8, 0);
    expect(insidePuddle.wetness).toBeCloseTo(0.95);
    expect(insidePuddle.zoneGripScale).toBeCloseTo(0.7);

    const insideTunnel = sampleLocalWeather(global, zones, 0, 0);
    expect(insideTunnel.rain).toBe(0);
    expect(insideTunnel.activeZoneId).toBe('tunnel-roof');

    // Without opting in (default wetGrip = 1), local road conditions keep stock grip = 1.
    const defaultCond = localRoadConditions(global, zones, 8, 0);
    expect(defaultCond.ground.grip).toBe(1);
    const wetCond = localRoadConditions(global, zones, 8, 0, 0.6);
    expect(wetCond.ground.grip).toBeLessThan(0.6);
  });
});

describe('fixed-tick replay and timing diagnostics', () => {
  const controlsAt = (tick: number) => ({
    throttle: tick > 360 ? -1 : 1,
    steer: tick <= 120 ? 0 : tick <= 240 ? 0.5 : Math.sin(tick / 18),
    handbrake: false,
  });

  test('30, 60, and 120 Hz replays converge at fixed 60 Hz physics ticks', () => {
    const r60 = runVehicleReplay({
      spec: SEDAN,
      initialWeather: { seed: 1234, tick: 0, rain: 1, wetness: 1 },
      displayHz: 60,
      durationSeconds: 7,
      wetGrip: 0.6,
      controlsAt,
    });
    const r30 = runVehicleReplay({
      spec: SEDAN,
      initialWeather: { seed: 1234, tick: 0, rain: 1, wetness: 1 },
      displayHz: 30,
      durationSeconds: 7,
      wetGrip: 0.6,
      controlsAt,
    });
    const r120 = runVehicleReplay({
      spec: SEDAN,
      initialWeather: { seed: 1234, tick: 0, rain: 1, wetness: 1 },
      displayHz: 120,
      durationSeconds: 7,
      wetGrip: 0.6,
      controlsAt,
    });

    expect(compareReplayTraces(r60.trace, r30.trace).match).toBe(true);
    expect(compareReplayTraces(r60.trace, r120.trace).match).toBe(true);
    expect(r60.ticks).toBe(420);
    expect(r60.distance).toBeGreaterThan(0);
    expect(r60.timing.count).toBe(420);
    expect(Number.isFinite(r60.timing.p50)).toBe(true);
    expect(Number.isFinite(r60.timing.p95)).toBe(true);
    expect(Number.isFinite(r60.timing.p99)).toBe(true);
  });

  test('compareReplayTraces detects divergence between dry and wet runs', () => {
    const dry = runVehicleReplay({
      spec: SEDAN,
      initialWeather: { seed: 1234, tick: 0, rain: 1, wetness: 1 },
      displayHz: 60,
      durationSeconds: 6,
      controlsAt,
    });
    const wet = runVehicleReplay({
      spec: SEDAN,
      initialWeather: { seed: 1234, tick: 0, rain: 1, wetness: 1 },
      displayHz: 60,
      durationSeconds: 6,
      wetGrip: 0.55,
      controlsAt,
    });

    const cmp = compareReplayTraces(dry.trace, wet.trace, { position: 0.01, heading: 0.01 });
    expect(cmp.match).toBe(false);
    expect(cmp.maxPositionError).toBeGreaterThan(0.01);
    expect(dry.minGrip).toBe(1);
    expect(wet.minGrip).toBeLessThan(1);
  });
});

test('fractional replays include the final tick and reject incomparable samples', () => {
  const run = (displayHz: number) =>
    runVehicleReplay({
      spec: SEDAN,
      displayHz,
      durationSeconds: 1.015,
      controlsAt: () => ({ throttle: 1, steer: 0, handbrake: false }),
    });
  const a = run(30),
    b = run(119.9);
  expect(a.ticks).toBe(61);
  expect(a.trace.at(-1)?.tick).toBe(61);
  expect(compareReplayTraces(a.trace, b.trace).match).toBe(true);
  const sample = a.trace[0];
  for (const change of [{ x: NaN }, { heading: Infinity }, { tick: 2 }])
    expect(compareReplayTraces([sample], [{ ...sample, ...change }]).match).toBe(false);
  expect(compareReplayTraces([], []).match).toBe(false);
});
