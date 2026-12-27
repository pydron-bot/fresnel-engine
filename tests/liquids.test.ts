import { describe, expect, it } from 'vitest';
import {
  BASIN_DIMS,
  CpuLiquidSolver,
  LIQUID_MATERIAL_ORDER,
  LIQUID_TIER_BUDGETS,
} from '../src/experimental/liquids';

describe('liquids MLS-MPM solver (Job 100)', () => {
  it('defines exact tier particle budgets (phone 12-20k, high >= 60k, ultra >= 150k)', () => {
    expect(LIQUID_TIER_BUDGETS.phone.gpuParticles).toBeGreaterThanOrEqual(12_000);
    expect(LIQUID_TIER_BUDGETS.phone.gpuParticles).toBeLessThanOrEqual(20_000);
    expect(LIQUID_TIER_BUDGETS.high.gpuParticles).toBeGreaterThanOrEqual(60_000);
    expect(LIQUID_TIER_BUDGETS.ultra.gpuParticles).toBeGreaterThanOrEqual(150_000);
  });

  it('conserves mass and keeps every particle strictly inside the basin across all 5 materials', () => {
    for (const mat of LIQUID_MATERIAL_ORDER) {
      const s = new CpuLiquidSolver(240, 18, 12, 12, mat === 'sand' ? 'cone' : mat === 'snow' ? 'block' : 'dam');
      s.materialId = mat;
      const m0 = s.totalMass;
      for (let step = 0; step < 300; step++) s.step(0.004);
      expect(s.totalMass).toBe(m0);
      for (let i = 0; i < s.count; i++) {
        expect(Number.isFinite(s.px[i])).toBe(true);
        expect(Number.isFinite(s.py[i])).toBe(true);
        expect(Number.isFinite(s.pz[i])).toBe(true);
        expect(s.px[i]).toBeGreaterThanOrEqual(-BASIN_DIMS.halfW);
        expect(s.px[i]).toBeLessThanOrEqual(BASIN_DIMS.halfW);
        expect(s.py[i]).toBeGreaterThanOrEqual(0);
        expect(s.py[i]).toBeLessThanOrEqual(BASIN_DIMS.height);
        expect(s.pz[i]).toBeGreaterThanOrEqual(-BASIN_DIMS.halfD);
        expect(s.pz[i]).toBeLessThanOrEqual(BASIN_DIMS.halfD);
      }
    }
  });

  it('keeps still water calm after settling', () => {
    const s = new CpuLiquidSolver(200, 16, 12, 12, 'still');
    s.materialId = 'water';
    for (let step = 0; step < 350; step++) s.step(0.004);
    let maxSpeed = 0;
    for (let i = 0; i < s.count; i++) {
      maxSpeed = Math.max(maxSpeed, Math.hypot(s.vx[i], s.vy[i], s.vz[i]));
    }
    expect(maxSpeed).toBeLessThan(0.55);
  });

  it('remains NaN-free and bounded after 10,000 fixed steps', () => {
    const s = new CpuLiquidSolver(96, 14, 10, 10, 'dam');
    s.dropFloater('duck', 0.1, 0.7, 0);
    s.dropFloater('ball', -0.2, 0.8, 0.1);
    for (let step = 0; step < 10_000; step++) {
      if (step === 2000) s.materialId = 'honey';
      if (step === 4000) s.materialId = 'slime';
      if (step === 6000) s.materialId = 'snow';
      if (step === 8000) s.materialId = 'sand';
      s.step(0.004);
    }
    for (let i = 0; i < s.count; i++) {
      expect(Number.isFinite(s.px[i]) && Number.isFinite(s.py[i]) && Number.isFinite(s.pz[i])).toBe(true);
      expect(Number.isFinite(s.vx[i]) && Number.isFinite(s.vy[i]) && Number.isFinite(s.vz[i])).toBe(true);
    }
  });
});
