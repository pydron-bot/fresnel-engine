/**
 * Curbside's output pass: one grade on every map, its own sky keys' exposure by the hour, the rain's and a blast's
 * boost on it, through the original's tone curve, checked
 * against the 1:1 CPU reference of the original's GLSL (`evalAgxGradeCpu`, pinned in `lookGrade1to1.test.ts`).
 */
import { describe, expect, it } from 'vitest';
import { createSkyState, evalAgxGradeCpu, SKY_KEYS as KEYS, packAgxGradeUniforms, sampleSky } from '../src/index';
import {
  CURBSIDE_BLOOM_TIERS,
  CURBSIDE_GRADE_TUNING,
  CURBSIDE_SKY_KEYS,
  curbsideBloomForNight,
  curbsideExposureBoost,
  curbsideGradeExposure,
  curbsideGradeFor,
  curbsideLookSettings,
} from '../examples/curbside-city/curbsideLook';


describe('Curbside grade wiring', () => {
  const maps = ['city', 'lowkey', 'northridge', 'testlake'];
  const hours = [0, 3, 4.6, 5.6, 6, 6.4, 7, 8, 12.5, 15, 16.5, 17.5, 18.2, 18.6, 19, 19.5, 19.8, 20.2, 20.6, 21.3, 22, 23.5];

  it("takes Curbside's own sky keys: the original's hours, night and swaps, a stronger warmer sun over less fill by day", () => {
    const s = createSkyState();
    for (const h of hours) expect(curbsideGradeExposure(h)).toBe(sampleSky(h, s, CURBSIDE_SKY_KEYS).exposure);
    expect(CURBSIDE_SKY_KEYS.map((k) => [k.h, k.band, k.night, k.env])).toEqual(KEYS.map((k) => [k.h, k.band, k.night, k.env]));
    CURBSIDE_SKY_KEYS.forEach((k, i) => {
      const o = KEYS[i];
      // The light still fades to 0 where the sun and the moon swap, and the night is the original's.
      if (o.light === 0 || o.night > 0.5) return expect(k).toEqual(o);
      // Sun against fill: at least twice the original's contrast at midday, and brighter light takes less exposure.
      expect(k.light / k.hemi).toBeGreaterThan(o.light / o.hemi);
      if (o.night === 0 && o.band === 'day') expect(k.light / k.hemi).toBeGreaterThan(2 * (o.light / o.hemi));
      expect(k.exposure).toBeLessThan(o.exposure);
      // A warm sun, a blue sky.
      expect(k.lightColor[0]).toBeGreaterThan(k.lightColor[2]);
      expect(k.sky[2]).toBeGreaterThan(k.sky[0]);
    });
  });

  it('keeps sunlit surfaces off white and shade off black through the day', () => {
    const s = createSkyState();
    const out: [number, number, number] = [0, 0, 0];
    const luma = (h: number, sun: number) => {
      sampleSky(h, s, CURBSIDE_SKY_KEYS);
      const lit = ([0, 1, 2] as const).map((c) => 0.6 * (sun * s.lightIntensity * s.lightColor[c] ** 2.2 + s.hemiIntensity * s.skyColor[c] ** 2.2) / Math.PI);
      evalAgxGradeCpu(lit[0], lit[1], lit[2], packAgxGradeUniforms(curbsideGradeFor('city', h)), out);
      return (out[0] * 0.2126 + out[1] * 0.7152 + out[2] * 0.0722) ** (1 / 2.2);
    };
    for (let h = 7.5; h <= 18.5; h += 0.5) {
      expect(luma(h, 0.9), `sun at ${h}`).toBeLessThan(0.93);
      expect(luma(h, 0), `shade at ${h}`).toBeGreaterThan(0.12);
      expect(luma(h, 0.9) / luma(h, 0), `contrast at ${h}`).toBeGreaterThan(1.6);
    }
  });

  it('applies the original exposure boost: (1 + flash) (1 - 0.1 rain - 0.06 snow)', () => {
    expect(curbsideExposureBoost()).toBe(1);
    expect(curbsideExposureBoost({ rain: 1 })).toBeCloseTo(0.9, 12);
    expect(curbsideExposureBoost({ snow: 1 })).toBeCloseTo(0.94, 12);
    expect(curbsideExposureBoost({ flash: 0.87, rain: 0.5 })).toBeCloseTo(1.87 * 0.95, 12);
    expect(curbsideGradeExposure(22, { rain: 1 })).toBeCloseTo(1.38 * 0.9, 12);
  });

  it('grades every map with the same (shipped) sliders and per-hour exposure, pixel for pixel against the reference', () => {
    const rgbs: [number, number, number][] = [[0.02, 0.01, 0.04], [0.18, 0.18, 0.18], [0.9, 0.2, 0.6], [3, 2.4, 1.1], [0.05, 0.6, 0.9]];
    const ref: [number, number, number] = [0, 0, 0];
    const got: [number, number, number] = [0, 0, 0];
    for (const h of hours) {
      const want = packAgxGradeUniforms({ ...CURBSIDE_GRADE_TUNING, exposure: sampleSky(h, createSkyState(), CURBSIDE_SKY_KEYS).exposure });
      for (const m of maps) {
        const u = packAgxGradeUniforms(curbsideGradeFor(m, h));
        for (let i = 0; i < 16; i++) expect(u[i]).toBe(want[i]);
        for (const [r, g, b] of rgbs) {
          evalAgxGradeCpu(r, g, b, u, got);
          evalAgxGradeCpu(r, g, b, want, ref);
          expect(got).toEqual(ref);
        }
      }
    }
  });

  it('blooms where the original blooms, less by night', () => {
    expect(CURBSIDE_BLOOM_TIERS).toEqual({ phone: false, low: false, medium: false, high: true, ultra: true });
    for (const t of ['phone', 'low', 'medium', 'high', 'ultra'] as const) {
      const s = curbsideLookSettings(t);
      expect(s.bloom).toBe(CURBSIDE_BLOOM_TIERS[t] ? 'energy-conserving' : 'off');
      // Nothing else grades over the grade.
      expect([s.nightLook, s.grade, s.localTonemap, s.autoExposure, s.lens, s.fog, s.froxelFog]).toEqual(['off', 'off', 'off', false, false, false, false]);
    }
    expect(curbsideBloomForNight(0)).toEqual({ threshold: 4.3, strength: 0.28 });
    const n = curbsideBloomForNight(1);
    expect(n.threshold).toBeCloseTo(1.05, 12);
    expect(n.strength).toBeCloseTo(0.36, 12);
  });
});
