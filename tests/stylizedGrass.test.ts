import { describe, expect, it } from 'vitest';
import {
  buildFoldedBladeGeometry,
  GRASS_BLADES_PER_CLUMP,
  GRASS_HEIGHT_RANGE,
  GRASS_KIND_CODE,
  GRASS_TIER_BUDGETS,
  grassTierTriangles,
  wrapToroidalSlot,
  type GrassTier,
} from '../src/experimental/grass/stylizedGrass';

describe('stylizedGrass (Job 99)', () => {
  it('enforces exact tier draw, triangle, and reach budgets across all tiers', () => {
    const tiers: GrassTier[] = ['phone', 'low', 'medium', 'high', 'ultra'];
    for (const tier of tiers) {
      const b = GRASS_TIER_BUDGETS[tier];
      const m = grassTierTriangles(tier);
      expect(m.draws).toBeLessThanOrEqual(b.maxDraws);
      expect(m.tris).toBeLessThanOrEqual(b.maxTris);
    }
    expect(GRASS_TIER_BUDGETS.phone.reach).toBe(8);
    expect(GRASS_TIER_BUDGETS.high.reach).toBe(45);
    expect(GRASS_TIER_BUDGETS.ultra.reach).toBe(80);
  });

  it('builds 5-blade organic clumps with separate metre root offsets and upward-biased painterly normals', () => {
    for (const segs of [1, 2, 3] as const) {
      const geo = buildFoldedBladeGeometry(segs);
      const pos = geo.getAttribute('position');
      const nrm = geo.getAttribute('normal');
      const off = geo.getAttribute('aBladeOff');
      const idx = geo.getIndex()!;
      expect(pos.count).toBe(GRASS_BLADES_PER_CLUMP * (segs * 2 + 1));
      expect(idx.count).toBe(GRASS_BLADES_PER_CLUMP * (1 + (segs - 1) * 2) * 3);
      expect(off.count).toBe(pos.count);
      // Upward-biased painterly normals prevent dark flipped back-faces in shade.
      expect(nrm.getY(0)).toBeGreaterThan(0.9);
      // Tallest blade tip reaches normalized y = 1.
      expect(pos.getY(segs * 2)).toBeCloseTo(1, 5);
      geo.dispose();
    }
  });

  it('defines distinct height ranges for all 5 grass kinds and keeps toroidal slots world-locked', () => {
    expect(GRASS_KIND_CODE.lawn).toBe(0);
    expect(GRASS_KIND_CODE.verge).toBe(0.25);
    expect(GRASS_KIND_CODE.meadow).toBe(0.5);
    expect(GRASS_KIND_CODE.beach).toBe(0.75);
    expect(GRASS_KIND_CODE.snow).toBe(1.0);
    expect(GRASS_HEIGHT_RANGE.lawn[1]).toBeLessThan(GRASS_HEIGHT_RANGE.verge[0]);
    expect(GRASS_HEIGHT_RANGE.verge[1]).toBeLessThan(GRASS_HEIGHT_RANGE.meadow[0]);

    // Toroidal wrap holds an interior blade at the exact same world X as the camera moves continuously!
    const spacing = 0.25;
    const grid = 100; // span = 25 m
    const p0 = wrapToroidalSlot(0, 20, spacing, grid);
    const p1 = wrapToroidalSlot(3.7, 20, spacing, grid);
    const p2 = wrapToroidalSlot(-4.2, 20, spacing, grid);
    expect(p1).toBeCloseTo(p0, 6);
    expect(p2).toBeCloseTo(p0, 6);
    // Moving past half-span wraps strictly by an exact integer multiple of `span`.
    const pWrap = wrapToroidalSlot(18.0, 20, spacing, grid);
    expect((pWrap - p0) / (spacing * grid)).toBeCloseTo(Math.round((pWrap - p0) / (spacing * grid)), 6);
  });
});
