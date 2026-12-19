import { describe, expect, test } from 'vitest';
import {
  DEFAULT_BAY_HOUR,
  DEFAULT_BAY_RAIN,
  DEFAULT_BAY_WET_GRIP,
  applyBayWeatherAfterSky,
  applyBayWeatherBeforeSky,
  applyBayWeatherGround,
  createBayWeatherState,
  isBayEnabled,
  parseBayWeather,
  type BayLitSky,
} from '../src/experimental/bayWeather';
import { rainFill, rainShadow, rainSun } from '../src/world/weatherCycle';

describe('bayWeather', () => {
  test('is inactive unless bay=1 is set and ignores other params when off', () => {
    expect(isBayEnabled('')).toBe(false);
    expect(isBayEnabled('?hour=17&rain=0.5')).toBe(false);
    expect(isBayEnabled('?bay=0&hour=99&rain=-5')).toBe(false);
    expect(isBayEnabled('?bay=true')).toBe(false);
    expect(isBayEnabled('?bay=1')).toBe(true);

    expect(parseBayWeather('')).toBeNull();
    expect(parseBayWeather('?hour=17&rain=0.5')).toBeNull();
    expect(parseBayWeather('?bay=0&hour=99&rain=-5')).toBeNull();
    expect(parseBayWeather('?roadmap=1&hour=15&rain=1')).toBeNull();
  });

  test('parses defaults and explicit bay=1&hour=17&rain=0.5 values', () => {
    const def = parseBayWeather('?bay=1');
    expect(def).not.toBeNull();
    expect(def).toMatchObject({
      enabled: true,
      hour: DEFAULT_BAY_HOUR,
      rain: DEFAULT_BAY_RAIN,
      wetGrip: DEFAULT_BAY_WET_GRIP,
      mode: 'rain',
    });

    const explicit = parseBayWeather('?bay=1&hour=17&rain=0.5');
    expect(explicit).not.toBeNull();
    expect(explicit?.hour).toBe(17);
    expect(explicit?.rain).toBe(0.5);
    expect(explicit?.wetness).toBeCloseTo(0.625);
    expect(explicit?.sun).toBeCloseTo(rainSun(0.5));
    expect(explicit?.fill).toBeCloseTo(rainFill(0.5));
    expect(explicit?.shadow).toBeCloseTo(rainShadow(0.5));
    expect(explicit?.ground.grip).toBeCloseTo(1 - (1 - DEFAULT_BAY_WET_GRIP) * 0.625);
    expect(explicit?.ground.top).toBe(1);
    expect(explicit?.mode).toBe('rain');
  });

  test('handles clear and storm modes accurately', () => {
    const clear = createBayWeatherState({ hour: 12, rain: 0 });
    expect(clear.mode).toBe('clear');
    expect(clear.wetness).toBe(0);
    expect(clear.sun).toBe(1);
    expect(clear.fill).toBe(1);
    expect(clear.shadow).toBe(1);
    expect(clear.ground.grip).toBe(1);

    const storm = createBayWeatherState({ hour: 21.5, rain: 0.9 });
    expect(storm.mode).toBe('storm');
    expect(storm.wetness).toBe(1);
    expect(storm.sun).toBeCloseTo(rainSun(0.9));
    expect(storm.ground.grip).toBeCloseTo(DEFAULT_BAY_WET_GRIP);
  });

  test('rejects invalid hour, rain, and wetGrip inputs when bay=1', () => {
    expect(() => parseBayWeather('?bay=1&hour=')).toThrow(RangeError);
    expect(() => parseBayWeather('?bay=1&hour=abc')).toThrow(RangeError);
    expect(() => parseBayWeather('?bay=1&hour=NaN')).toThrow(RangeError);
    expect(() => parseBayWeather('?bay=1&hour=Infinity')).toThrow(RangeError);
    expect(() => parseBayWeather('?bay=1&hour=-0.1')).toThrow(RangeError);
    expect(() => parseBayWeather('?bay=1&hour=24')).toThrow(RangeError);

    expect(() => parseBayWeather('?bay=1&rain=')).toThrow(RangeError);
    expect(() => parseBayWeather('?bay=1&rain=wet')).toThrow(RangeError);
    expect(() => parseBayWeather('?bay=1&rain=-0.01')).toThrow(RangeError);
    expect(() => parseBayWeather('?bay=1&rain=1.01')).toThrow(RangeError);

    expect(() => parseBayWeather('?bay=1&wetGrip=-0.1')).toThrow(RangeError);
    expect(() => parseBayWeather('?bay=1&wetGrip=1.5')).toThrow(RangeError);
  });

  test('combines ground grip and applies sky multipliers structurally', () => {
    const state = parseBayWeather('?bay=1&hour=17&rain=0.5');
    expect(state).not.toBeNull();
    expect(applyBayWeatherGround(undefined, state!)).toEqual({ grip: state!.ground.grip, top: 1 });
    expect(applyBayWeatherGround({ grip: 0.8, top: 0.9 }, state!)).toEqual({
      grip: 0.8 * state!.ground.grip,
      top: 0.9,
    });

    const sky: BayLitSky = {
      sunIntensity: 1,
      hemiIntensity: 1,
      shadowStrength: 0.8,
      sun: { shadow: { intensity: 0.8 } },
    };
    applyBayWeatherBeforeSky(sky, state!);
    expect(sky.sunIntensity).toBeCloseTo(state!.sun);
    expect(sky.hemiIntensity).toBeCloseTo(state!.fill);
    applyBayWeatherAfterSky(sky, state!);
    expect(sky.sun.shadow.intensity).toBeCloseTo(0.8 * state!.shadow);
  });
});

import { bayLaunchWeather } from '../src/experimental/bayWeather';
import { weatherPixelRatioCaps } from '../examples/curbside-city/roadmapWeather';
test('malformed handoff still launches and the phone cap remains opt-in', () => {
  expect(bayLaunchWeather('?bay=1&hour=35')).toMatchObject({ hour: 17, rain: 0.5 });
  expect(weatherPixelRatioCaps('?bay=1')).toEqual({ phone: 1.2 });
  expect(weatherPixelRatioCaps('')).toBeUndefined();
  expect(weatherPixelRatioCaps('?bay=1&weatherQuality=full')).toBeUndefined();
});
