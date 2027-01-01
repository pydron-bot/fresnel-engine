/**
 * Unit tests for Real Strand Hair v2 (`src/experimental/strandHair/`).
 * Verifies melanin pigment ordering, all 7 presets, fixed 120 Hz substep independence,
 * sleep-at-rest zero-cost guarantee, instant wake on movement, and tier budgets.
 */
import { describe, expect, it } from 'vitest';
import {
  HAIR_PRESETS, StrandHairSim, melaninToLinearRgb, ribbonBudgetForLod,
  type HairColliders, type HairPresetId, type ScalpRoot,
} from '../src/experimental/strandHair';

const PRESET_IDS: HairPresetId[] = ['loose', 'short', 'tied_high', 'tied_low', 'curly', 'coily', 'cropped'];

function makeSphereScalp(n = 280): ScalpRoot[] {
  const roots: ScalpRoot[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const y = 1 - (i / (n - 1)) * 1.45;
    if (y < -0.45) continue;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const th = golden * i;
    const nx = Math.cos(th) * r, ny = y, nz = Math.sin(th) * r;
    roots.push({
      pos: [nx * 0.072, ny * 0.095 + 0.01, nz * 0.088],
      normal: [nx, ny, nz],
      az: Math.atan2(nx, nz),
      el: Math.asin(Math.max(-1, Math.min(1, ny))),
    });
  }
  return roots;
}

const COLLIDERS: HairColliders = {
  head: { center: [0, 0.01, 0], radii: [0.068, 0.092, 0.084] },
  neck: { a: [0, -0.07, 0], b: [0, -0.17, 0], radius: 0.042 },
  chest: { a: [-0.07, -0.24, 0], b: [0.07, -0.24, 0], radius: 0.08 },
  shoulders: [
    { a: [-0.06, -0.19, 0], b: [-0.19, -0.22, 0], radius: 0.055 },
    { a: [0.06, -0.19, 0], b: [0.19, -0.22, 0], radius: 0.055 },
  ],
};

describe('Real Strand Hair v2', () => {
  it('computes black, brown, red, and blonde from one dual-melanin Beer-Lambert formula', () => {
    const lum = (c: [number, number, number]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    const black = melaninToLinearRgb(7.6, 0.4);
    const brown = melaninToLinearRgb(2.0, 1.0);
    const red = melaninToLinearRgb(0.35, 3.1);
    const blonde = melaninToLinearRgb(0.32, 0.35);
    expect(lum(black)).toBeLessThan(lum(brown));
    expect(lum(brown)).toBeLessThan(lum(blonde));
    expect(red[0]).toBeGreaterThan(red[1] * 1.4);
    expect(red[1]).toBeGreaterThan(red[2] * 2.0);
  });

  it('builds all 7 numeric presets cleanly with finite coordinates and preserved lengths', () => {
    const roots = makeSphereScalp();
    for (const id of PRESET_IDS) {
      const sim = new StrandHairSim(roots, { preset: id, guideCount: 220, segments: 16, seed: 42 });
      sim.reset([0, 0, 0], [0, 0, 0, 1]);
      for (let i = 0; i < 16; i++) sim.step(1 / 60, [0, 0, 0], [0, 0, 0, 1], COLLIDERS, [0, 0, 0], 0, i / 60);
      for (let k = 0; k < sim.pos.length; k++) expect(Number.isFinite(sim.pos[k])).toBe(true);
      if (!HAIR_PRESETS[id].tie) expect(sim.maxSegmentStretch()).toBeLessThan(0.08);
    }
  });

  it('matches across frame rates via fixed 120 Hz substeps', () => {
    const roots = makeSphereScalp();
    const a = new StrandHairSim(roots, { preset: 'loose', guideCount: 64, segments: 16, seed: 7 });
    const b = new StrandHairSim(roots, { preset: 'loose', guideCount: 64, segments: 16, seed: 7 });
    a.reset([0, 0, 0], [0, 0, 0, 1]);
    b.reset([0, 0, 0], [0, 0, 0, 1]);
    // 10 steps at 30 Hz === 20 steps at 60 Hz === 1/3 second
    for (let i = 0; i < 10; i++) a.step(1 / 30, [0, 0, 0], [0, 0, 0, 1], COLLIDERS, [3, 0, 1], 0, i / 30);
    for (let i = 0; i < 20; i++) b.step(1 / 60, [0, 0, 0], [0, 0, 0, 1], COLLIDERS, [3, 0, 1], 0, i / 60);
    let maxErr = 0;
    for (let k = 0; k < a.pos.length; k++) maxErr = Math.max(maxErr, Math.abs(a.pos[k] - b.pos[k]));
    expect(maxErr).toBeLessThan(1e-3);
  });

  it('sleeps cleanly at rest (zero substeps & zero upload) and wakes immediately when wind or head moves', () => {
    const roots = makeSphereScalp();
    const sim = new StrandHairSim(roots, { preset: 'cropped', guideCount: 64, segments: 16, seed: 9 });
    sim.reset([0, 0, 0], [0, 0, 0, 1]);
    for (let i = 0; i < 120; i++) sim.step(1 / 60, [0, 0, 0], [0, 0, 0, 1], COLLIDERS, [0, 0, 0], 0, i / 60);
    expect(sim.sleeping).toBe(true);
    sim.clearUploadFlag();
    sim.step(1 / 60, [0, 0, 0], [0, 0, 0, 1], COLLIDERS, [0, 0, 0], 0, 2);
    expect(sim.substepsLastCall).toBe(0);
    expect(sim.needsUpload).toBe(false);
    // Wake on head turn.
    const q: [number, number, number, number] = [0, Math.sin(0.2), 0, Math.cos(0.2)];
    sim.step(1 / 60, [0, 0, 0], q, COLLIDERS, [0, 0, 0], 0, 2.02);
    expect(sim.sleeping).toBe(false);
    expect(sim.substepsLastCall).toBeGreaterThan(0);
    expect(sim.needsUpload).toBe(true);
  });

  it('respects High / Ultra / Phone ribbon budgets (Phone <= 3,000 including flyaways)', () => {
    expect(ribbonBudgetForLod('high').body + 360).toBe(10_000);
    expect(ribbonBudgetForLod('ultra').body + 400).toBe(20_000);
    expect(ribbonBudgetForLod('phone').body + 240).toBeLessThanOrEqual(3_000);
  });
});
