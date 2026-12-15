/**
 * 6.8.0 look parity: Curbside's output pass runs the original's grade with the original's numbers by the hour and by
 * the map (one grade on every map; the sky keys' exposure by the hour, the rain's and a blast's boost on it), checked
 * against the 1:1 CPU reference of the original's GLSL (`evalAgxGradeCpu`, pinned in `lookGrade1to1.test.ts`).
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createSkyState, evalAgxGradeCpu, SKY_KEYS as KEYS, packAgxGradeUniforms, sampleSky } from '../src/index';
import {
  CURBSIDE_BLOOM_TIERS,
  CURBSIDE_GRADE_TUNING,
  curbsideBloomForNight,
  curbsideExposureBoost,
  curbsideGradeExposure,
  curbsideGradeFor,
  curbsideLookSettings,
} from '../examples/curbside-city/curbsideLook';


describe('Curbside grade wiring', () => {
  const maps = ['city', 'lowkey', 'northridge', 'testlake'];
  const hours = [0, 3, 4.6, 5.6, 6, 6.4, 7, 8, 12.5, 15, 16.5, 17.5, 18.2, 18.6, 19, 19.5, 19.8, 20.2, 20.6, 21.3, 22, 23.5];

  it('takes the sky keys exposure by the hour (1.0 day, 1.14 golden, 1.38 dusk and night)', () => {
    const s = createSkyState();
    for (const h of hours) expect(curbsideGradeExposure(h)).toBe(sampleSky(h, s).exposure);
    expect(curbsideGradeExposure(12.5)).toBe(1);
    expect(curbsideGradeExposure(18.2)).toBeCloseTo(1.14, 12);
    expect(curbsideGradeExposure(22)).toBeCloseTo(1.38, 12);
    // The keys are the original's (timeOfDay.ts KEYS).
    expect(KEYS.map((k) => [k.h, k.exposure])).toEqual([
      [0, 1.38], [4.6, 1.38], [5.6, 1.34], [6.4, 1.08], [8, 1], [12.5, 1], [16.5, 1.02], [18.2, 1.14], [19, 1.22], [19.8, 1.38], [20.6, 1.38], [22, 1.38],
    ]);
  });

  it("matches the original's own exposure at every hour of its time-of-day fixture", () => {
    // Rows: hour, then the original's SkyState flattened (exposure is the 21st value after the hour).
    const fix = JSON.parse(readFileSync(resolve(process.cwd(), 'tests/fixtures/curbsideTimeOfDay1to1.json'), 'utf8')) as { sky: number[][] };
    expect(fix.sky.length).toBeGreaterThan(100);
    for (const row of fix.sky) expect(Math.abs(curbsideGradeExposure(row[0]) - row[21])).toBeLessThan(1e-6);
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
      const want = packAgxGradeUniforms({ ...CURBSIDE_GRADE_TUNING, exposure: sampleSky(h, createSkyState()).exposure });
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
    // The shipped look: every slider at 1 (look.json is empty).
    expect(Object.values(CURBSIDE_GRADE_TUNING).every((v) => v === 1)).toBe(true);
  });

  it('blooms where the original blooms, with its day to night ramp', () => {
    expect(CURBSIDE_BLOOM_TIERS).toEqual({ phone: false, low: false, medium: false, high: true, ultra: true });
    for (const t of ['phone', 'low', 'medium', 'high', 'ultra'] as const) {
      const s = curbsideLookSettings(t);
      expect(s.bloom).toBe(CURBSIDE_BLOOM_TIERS[t] ? 'energy-conserving' : 'off');
      // Nothing else grades over the grade.
      expect([s.nightLook, s.grade, s.localTonemap, s.autoExposure, s.lens, s.fog, s.froxelFog]).toEqual(['off', 'off', 'off', false, false, false, false]);
    }
    expect(curbsideBloomForNight(0)).toEqual({ threshold: 2.9, strength: 0.28 });
    const n = curbsideBloomForNight(1);
    expect(n.threshold).toBeCloseTo(0.82, 12);
    expect(n.strength).toBeCloseTo(0.62, 12);
  });
});
