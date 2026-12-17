import { describe, it, expect } from 'vitest';
import fixture from './fixtures/curbsidePhase6_1to1.json';
import {
  WeatherCycle,
  SNOW_SHARE,
  rainSun,
  rainShadow,
  rainFill,
  weatherExposureBoost,
  cityGutterMask,
  evalPuddleMaskCpu,
  evalLagardeRippleCpu,
  tyreSprayRate,
  SEE_THROUGH_STUB,
  seeThroughRadius,
  canopyCutRadius,
  evalSeeThroughKCpu,
  bayerDiscardCpu,
  fireworksLevel,
  searchlightHeading,
  sprinklerOn,
  sprinklerAngle,
  flyoverHours,
  steamTintForDistrict,
  waterRippleFrame,
} from '../src/index';

const EPS = 1e-9;

function makeRng(seed0: number): () => number {
  let seed = seed0 >>> 0;
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

describe('Phase 6 standalone engine modules — 1:1 parity with original Curbside', () => {
  it('matches WeatherCycle city trace (600 s) to 1e-9', () => {
    expect(SNOW_SHARE).toBe(fixture.constants.SNOW_SHARE);
    const wc = new WeatherCycle(makeRng(0x12345678));
    let ptr = 0;
    for (let i = 0; i < 600; i++) {
      wc.step(1.0);
      if (ptr < fixture.cityTrace.length && fixture.cityTrace[ptr].step === i) {
        const exp = fixture.cityTrace[ptr];
        expect(Math.abs(wc.rain - exp.rain)).toBeLessThan(EPS);
        expect(Math.abs(wc.wetness - exp.wetness)).toBeLessThan(EPS);
        expect(Math.abs(wc.snow - exp.snow)).toBeLessThan(EPS);
        expect(Math.abs(wc.cover - exp.cover)).toBeLessThan(EPS);
        const snap = wc.save();
        expect(snap.raining).toBe(exp.save.raining);
        expect(Math.abs(snap.timer - exp.save.timer)).toBeLessThan(EPS);
        ptr++;
      }
    }
    expect(ptr).toBe(fixture.cityTrace.length);
  });

  it('matches WeatherCycle Northridge snow trace & save/restore to 1e-9', () => {
    const wc = new WeatherCycle(makeRng(0x9e3779b9));
    wc.snowShare = SNOW_SHARE;
    let ptr = 0;
    for (let i = 0; i < 600; i++) {
      wc.step(1.0);
      if (ptr < fixture.snowTrace.length && fixture.snowTrace[ptr].step === i) {
        const exp = fixture.snowTrace[ptr];
        expect(Math.abs(wc.rain - exp.rain)).toBeLessThan(EPS);
        expect(Math.abs(wc.wetness - exp.wetness)).toBeLessThan(EPS);
        expect(Math.abs(wc.snow - exp.snow)).toBeLessThan(EPS);
        expect(Math.abs(wc.cover - exp.cover)).toBeLessThan(EPS);
        ptr++;
      }
    }
    const snap = wc.save();
    const restored = new WeatherCycle(makeRng(0xdeadbeef));
    restored.snowShare = SNOW_SHARE;
    restored.restore(snap);
    restored.set(true, 40, true);
    restored.step(2.5);
    expect(Math.abs(restored.rain - fixture.restoredAfter.rain)).toBeLessThan(EPS);
    expect(Math.abs(restored.wetness - fixture.restoredAfter.wetness)).toBeLessThan(EPS);
    expect(Math.abs(restored.snow - fixture.restoredAfter.snow)).toBeLessThan(EPS);
    expect(Math.abs(restored.cover - fixture.restoredAfter.cover)).toBeLessThan(EPS);
  });

  it('matches rainSun, rainShadow, rainFill and weatherExposureBoost to 1e-9', () => {
    for (const s of fixture.rainSamples) {
      expect(Math.abs(rainSun(s.r) - s.rainSun)).toBeLessThan(EPS);
      expect(Math.abs(rainShadow(s.r) - s.rainShadow)).toBeLessThan(EPS);
    }
    expect(rainFill(0)).toBe(1);
    expect(Math.abs(rainFill(1) - 1.2)).toBeLessThan(EPS);
    expect(Math.abs(weatherExposureBoost(1, 0) - 0.9)).toBeLessThan(EPS);
    expect(Math.abs(weatherExposureBoost(0, 1) - 0.94)).toBeLessThan(EPS);
  });

  it('matches seeThroughRadius, SEE_THROUGH_STUB and 4x4 Bayer cutout', () => {
    expect(SEE_THROUGH_STUB).toBe(fixture.constants.SEE_THROUGH_STUB);
    for (const s of fixture.seeThroughSamples) {
      expect(Math.abs(seeThroughRadius(s.eyeDistance, s.reach) - s.radius)).toBeLessThan(EPS);
    }
    expect(canopyCutRadius(true, 12)).toBe(12);
    expect(canopyCutRadius(false, 0)).toBe(7);
    // Point directly between player (0,0,0) and camera (0,20,0) above stub height has k = 1 -> Bayer cell discarded
    expect(evalSeeThroughKCpu(0, 5, 0, 0, 0, 0, 10, 0, 20, 0)).toBe(1);
    expect(bayerDiscardCpu(1, 0, 0)).toBe(true);
    expect(bayerDiscardCpu(0, 0, 0)).toBe(false);
    // Point below SEE_THROUGH_STUB (0.9 m) is never cut
    expect(evalSeeThroughKCpu(0, 0.5, 0, 0, 0, 0, 10, 0, 20, 0)).toBe(0);
  });

  it('matches fireworksLevel, searchlightHeading, sprinklerOn/Angle, flyoverHours to 1e-9', () => {
    for (const s of fixture.fireworksSamples) {
      expect(Math.abs(fireworksLevel(s.hour) - s.level)).toBeLessThan(EPS);
    }
    for (const s of fixture.searchlightSamples) {
      expect(Math.abs(searchlightHeading({ heading: s.heading, phase: s.phase }, s.t) - s.out)).toBeLessThan(EPS);
    }
    for (const s of fixture.sprinklerSamples) {
      expect(sprinklerOn(s.phase, s.t)).toBe(s.on);
      expect(Math.abs(sprinklerAngle(s.facing, s.phase, s.t) - s.angle)).toBeLessThan(EPS);
    }
    for (const s of fixture.flyoverSamples) {
      expect(flyoverHours(s.hour)).toBe(s.active);
    }
  });

  it('evaluates puddle gutter mask, Lagarde ripples, tyre spray, steam tints & water ripples deterministically', () => {
    expect(cityGutterMask(0)).toBe(1); // kerb edge
    expect(cityGutterMask(4)).toBe(0.45); // road centre away from kerb falls back to 0.45 baseline
    expect(evalPuddleMaskCpu(50, 0, 0, 1)).toBe(0);
    expect(evalPuddleMaskCpu(50, 0, 1, 1)).toBeGreaterThanOrEqual(0);
    expect(evalLagardeRippleCpu(1.2, 3.4, 0.5, 0).ring).toBe(0);
    expect(tyreSprayRate(2, 1)).toBe(0);
    expect(tyreSprayRate(18, 0.8)).toBeGreaterThan(0);
    // `steamLook.ts` ventTints: `i % 2 ? PINK : CYAN` (odd vents pink).
    expect(steamTintForDistrict('arts', 0)).toEqual([0.3, 0.85, 1.0]);
    expect(steamTintForDistrict('arts', 1)).toEqual([1.0, 0.28, 0.6]);
    const wf = waterRippleFrame(0.25, 0, 1.0, 1.0);
    expect(wf.diameter).toBeGreaterThan(1.2);
    expect(wf.alpha).toBeGreaterThan(0);
  });
});
