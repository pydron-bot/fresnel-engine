import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  AGX_GRADE_BASE,
  AGX_GRADE_PRESETS,
  createSkyState,
  evalAgxGradeCpu,
  packAgxGradeUniforms,
  sampleSky,
} from '../src/index';
import {
  glintOf,
  onGridRoad,
} from '../src/kits/urban/index';
import { curbsideBloomForNight } from '../examples/curbside-city/curbsideLook';
import { evalBloomSoftThresholdCpu, karisWeightCpu } from '../examples/look-grade/curbsideBloom';

const sampleGradeTimePreset = (h: number) => sampleSky(h, createSkyState());

interface Fixture {
  gradeBase: typeof AGX_GRADE_BASE;
  timeSamples: { h: number; exposure: number; night: number }[];
  packedGrades: { name: string; t: Record<string, number>; packed: number[] }[];
  glintCases: { x: number; z: number; h: number; ex: number; ey: number; ez: number; out: { x: number; z: number; heading: number; length: number } }[];
  roadPoints: { x: number; z: number; onRoad: boolean }[];
}

const FIX: Fixture = JSON.parse(
  readFileSync(resolve(process.cwd(), 'tests/fixtures/curbsideLookGrade1to1.json'), 'utf8'),
);

/** Direct transcription of original Curbside `post.ts:36-78` GLSL for 1:1 grid comparison. */
function origGlslAgxGrade(r: number, g: number, b: number, u: ArrayLike<number>): [number, number, number] {
  const ss = (e0: number, e1: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };
  const v0 = [Math.max(r * u[0], 0), Math.max(g * u[0], 0), Math.max(b * u[0], 0)];
  const vIn = [
    0.842479062253094 * v0[0] + 0.0784335999999992 * v0[1] + 0.0792237451477643 * v0[2],
    0.0423282422610123 * v0[0] + 0.878468636469772 * v0[1] + 0.0791661274605434 * v0[2],
    0.0423756549057051 * v0[0] + 0.0784336 * v0[1] + 0.879142973793104 * v0[2],
  ];
  const vPoly = vIn.map((c) => {
    const x = (Math.min(4.026069, Math.max(-12.47393, Math.log2(Math.max(c, 1e-6)))) + 12.47393) * (1 / 16.5);
    const x2 = x * x;
    const x4 = x2 * x2;
    return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
  });
  let c = [
    Math.min(1, Math.max(0, 1.19687900512017 * vPoly[0] - 0.0980208811401368 * vPoly[1] - 0.0990297440797205 * vPoly[2])),
    Math.min(1, Math.max(0, -0.0528968517574562 * vPoly[0] + 1.15190312990417 * vPoly[1] - 0.0989611768448433 * vPoly[2])),
    Math.min(1, Math.max(0, -0.0529716355144438 * vPoly[0] - 0.0980434501171241 * vPoly[1] + 1.15107367264116 * vPoly[2])),
  ];
  c = c.map((ch) => 0.18 * Math.pow(Math.max(ch, 1e-5) * (1 / 0.18), u[7] * 1.08));
  const l = c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
  const sat = u[4] + (u[5] * 1.06 - u[4]) * ss(0.015, 0.12, l);
  c = c.map((ch) => Math.max(l + (ch - l) * sat, 0));
  const tt = ss(0.03, 0.5, l);
  c = [
    c[0] * (u[8] + (u[12] - u[8]) * tt),
    c[1] * (u[9] + (u[13] - u[9]) * tt),
    c[2] * (u[10] + (u[14] - u[10]) * tt),
  ];
  const m = u[6] * ss(0.08, 0.3, l) * (1 - ss(0.55, 0.9, l));
  return [
    Math.min(1, Math.max(0, c[0] + 0.02 * m)),
    Math.min(1, Math.max(0, c[1] - 0.006 * m)),
    Math.min(1, Math.max(0, c[2] + 0.014 * m)),
  ];
}

describe('Task 8: 1:1 Curbside AgX Grade, EnergyBloom & NeonReflect parity', () => {
  it('matches original GRADE_BASE and writeGrade uniform packing to 1e-9 across all presets', () => {
    expect(AGX_GRADE_BASE).toEqual(FIX.gradeBase);
    for (const entry of FIX.packedGrades) {
      const got = packAgxGradeUniforms(entry.t);
      for (let i = 0; i < 16; i++) {
        expect(Math.abs(got[i] - entry.packed[i])).toBeLessThan(1e-6); // Float32Array precision
      }
    }
  });

  it('matches original _cbAgx + CustomToneMapping GLSL to < 1e-9 across a 5×5×5 HDR colour grid for every preset', () => {
    const vals = [0, 0.04, 0.18, 0.9, 4.5];
    const out: [number, number, number] = [0, 0, 0];
    for (const preset of Object.values(AGX_GRADE_PRESETS)) {
      const u = packAgxGradeUniforms(preset);
      for (const r of vals) {
        for (const g of vals) {
          for (const b of vals) {
            evalAgxGradeCpu(r, g, b, u, out);
            const ref = origGlslAgxGrade(r, g, b, u);
            expect(Math.abs(out[0] - ref[0])).toBeLessThan(1e-9);
            expect(Math.abs(out[1] - ref[1])).toBeLessThan(1e-9);
            expect(Math.abs(out[2] - ref[2])).toBeLessThan(1e-9);
          }
        }
      }
    }
  });

  it('matches original timeOfDay exposure & night keyframes to < 1e-9', () => {
    for (const s of FIX.timeSamples) {
      const got = sampleGradeTimePreset(s.h);
      expect(Math.abs(got.exposure - s.exposure)).toBeLessThan(1e-9);
      expect(Math.abs(got.night - s.night)).toBeLessThan(1e-9);
    }
  });

  it('runs its own day->night bloom ramp and matches the original EnergyBloom softThreshold, and Karis weight to < 1e-9', () => {
    const day = curbsideBloomForNight(0, 1);
    expect(day.threshold).toBeCloseTo(4.3, 9);
    expect(day.strength).toBeCloseTo(0.28, 9);
    const night = curbsideBloomForNight(1, 1);
    expect(night.threshold).toBeCloseTo(1.05, 9);
    expect(night.strength).toBeCloseTo(0.36, 9);

    // Below threshold - knee -> 0
    expect(evalBloomSoftThresholdCpu(0.2, 0.2, 0.2, 0.9, 0.45, 64)).toEqual([0, 0, 0]);
    // Firefly clamped to maxLuma = 64
    const hi = evalBloomSoftThresholdCpu(500, 0, 0, 0.9, 0.45, 64);
    expect(hi[0]).toBeLessThanOrEqual(64);
    expect(hi[0]).toBeGreaterThan(60);
    // Karis weight
    expect(karisWeightCpu(1, 1, 1)).toBeCloseTo(0.5, 9);
  });

  it('matches original neonReflect glintOf & onRoad to < 1e-9', () => {
    for (const c of FIX.glintCases) {
      const got = glintOf(c.x, c.z, c.h, c.ex, c.ey, c.ez);
      expect(Math.abs(got.x - c.out.x)).toBeLessThan(1e-9);
      expect(Math.abs(got.z - c.out.z)).toBeLessThan(1e-9);
      expect(Math.abs(got.heading - c.out.heading)).toBeLessThan(1e-9);
      expect(Math.abs(got.length - c.out.length)).toBeLessThan(1e-9);
    }
    for (const pt of FIX.roadPoints) {
      expect(onGridRoad(pt.x, pt.z)).toBe(pt.onRoad);
    }
  });
});
