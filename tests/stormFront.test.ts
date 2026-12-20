import { describe, expect, test } from 'vitest';
import { createBayWeatherState, parseBayWeather } from '../src/experimental/bayWeather';
import {
  STORM_FRONT_DURATION,
  STORM_FRONT_PEAK_RAIN,
  StormFrontController,
  createStormFrontFromSearch,
  isStormFrontEnabled,
  sampleStormFront,
  stormFrontRain,
} from '../src/experimental/stormFront';

describe('stormFront', () => {
  test('is inactive unless both bay=1 and front=1 are set', () => {
    expect(isStormFrontEnabled('')).toBe(false);
    expect(isStormFrontEnabled('?bay=1')).toBe(false);
    expect(isStormFrontEnabled('?front=1')).toBe(false);
    expect(isStormFrontEnabled('?bay=1&front=0')).toBe(false);
    expect(isStormFrontEnabled('?bay=0&front=1')).toBe(false);
    expect(isStormFrontEnabled('?bay=1&front=true')).toBe(false);
    expect(isStormFrontEnabled('?bay=1&front=1&hour=17&rain=0.2')).toBe(true);

    const bay = parseBayWeather('?bay=1&hour=17&rain=0.2');
    expect(createStormFrontFromSearch('?bay=1&hour=17&rain=0.2', bay)).toBeNull();
    expect(createStormFrontFromSearch('?front=1&hour=17&rain=0.2', null)).toBeNull();
    expect(createStormFrontFromSearch('?bay=1&front=1&hour=17&rain=0.2', bay)).not.toBeNull();
  });

  test('progresses deterministically from initial rain to storm peak and back in 90s', () => {
    const initial = createBayWeatherState({ hour: 17, rain: 0.2 });

    const start = sampleStormFront(initial, 0);
    expect(start.elapsed).toBe(0);
    expect(start.phase).toBe(0);
    expect(start.intensity).toBeCloseTo(0);
    expect(start.rain).toBeCloseTo(0.2);
    expect(start.wetness).toBeCloseTo(initial.wetness);
    expect(start.sun).toBeCloseTo(initial.sun);
    expect(start.ground.grip).toBeCloseTo(initial.ground.grip);
    expect(start.mode).toBe('rain');
    expect(start.hour).toBe(17);

    const quarter = sampleStormFront(initial, STORM_FRONT_DURATION * 0.25);
    expect(quarter.phase).toBeCloseTo(0.25);
    expect(quarter.intensity).toBeCloseTo(0.5);
    expect(quarter.rain).toBeCloseTo(0.6);
    expect(quarter.sun).toBeLessThan(start.sun);
    expect(quarter.ground.grip).toBeLessThan(start.ground.grip);

    const peak = sampleStormFront(initial, STORM_FRONT_DURATION * 0.5);
    expect(peak.phase).toBeCloseTo(0.5);
    expect(peak.intensity).toBeCloseTo(1);
    expect(peak.rain).toBeCloseTo(STORM_FRONT_PEAK_RAIN);
    expect(peak.wetness).toBeCloseTo(1);
    expect(peak.mode).toBe('storm');
    expect(peak.sun).toBeLessThan(quarter.sun);
    expect(peak.ground.grip).toBeCloseTo(initial.wetGrip);

    const threeQuarter = sampleStormFront(initial, STORM_FRONT_DURATION * 0.75);
    expect(threeQuarter.rain).toBeCloseTo(quarter.rain);
    expect(threeQuarter.wetness).toBeCloseTo(quarter.wetness);

    const end = sampleStormFront(initial, STORM_FRONT_DURATION);
    expect(end.cycle).toBe(1);
    expect(end.phase).toBeCloseTo(0);
    expect(end.rain).toBeCloseTo(0.2);
    expect(end.wetness).toBeCloseTo(initial.wetness);
    expect(end.sun).toBeCloseTo(initial.sun);
    expect(end.ground.grip).toBeCloseTo(initial.ground.grip);
  });

  test('handles clear (rain=0) and full storm (rain=1) initial states', () => {
    const clear = createBayWeatherState({ hour: 12, rain: 0 });
    expect(sampleStormFront(clear, 0).mode).toBe('clear');
    expect(sampleStormFront(clear, 45).mode).toBe('storm');
    expect(sampleStormFront(clear, 90).mode).toBe('clear');

    const storm = createBayWeatherState({ hour: 21, rain: 1 });
    expect(sampleStormFront(storm, 0).rain).toBe(1);
    expect(sampleStormFront(storm, 45).rain).toBe(1);
    expect(sampleStormFront(storm, 90).rain).toBe(1);
  });

  test('controller advances deterministically and supports setElapsed/reset', () => {
    const initial = createBayWeatherState({ hour: 17, rain: 0.2 });
    const ctrl = new StormFrontController(initial);

    expect(ctrl.elapsed).toBe(0);
    expect(ctrl.current.rain).toBeCloseTo(0.2);

    // Zero dt is a no-op
    ctrl.advance(0);
    expect(ctrl.elapsed).toBe(0);

    ctrl.advance(15);
    ctrl.advance(30);
    expect(ctrl.elapsed).toBe(45);
    expect(ctrl.current.mode).toBe('storm');
    expect(ctrl.current.rain).toBeCloseTo(1);

    ctrl.setElapsed(90);
    expect(ctrl.current.rain).toBeCloseTo(0.2);
    expect(ctrl.current.cycle).toBe(1);

    ctrl.reset();
    expect(ctrl.elapsed).toBe(0);
    expect(ctrl.current.rain).toBeCloseTo(0.2);
  });

  test('rejects invalid inputs', () => {
    const initial = createBayWeatherState({ hour: 17, rain: 0.2 });
    expect(() => stormFrontRain(-0.1, 0)).toThrow(RangeError);
    expect(() => stormFrontRain(1.2, 0)).toThrow(RangeError);
    expect(() => stormFrontRain(0.2, -1)).toThrow(RangeError);
    expect(() => stormFrontRain(0.2, Number.NaN)).toThrow(RangeError);
    expect(() => stormFrontRain(0.2, 0, 0)).toThrow(RangeError);
    expect(() => sampleStormFront(initial, -1)).toThrow(RangeError);
    expect(() => new StormFrontController(initial, 0)).toThrow(RangeError);

    const ctrl = new StormFrontController(initial);
    expect(() => ctrl.advance(-0.1)).toThrow(RangeError);
    expect(() => ctrl.setElapsed(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });
});
