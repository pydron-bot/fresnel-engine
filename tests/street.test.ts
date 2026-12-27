import { expect, it } from 'vitest';
import { design, footprints, rollDesign } from '../src/experimental/buildings/parcel';
import { buildStreetHouse } from '../src/experimental/buildings/street';
import { buildingBudgets } from '../src/experimental/buildings/surface';
it('rolls unlocked settings independently', () => {
  const base = design();
  const full = rollDesign(base, new Set(), 191);
  for (const k of Object.keys(base) as (keyof typeof base)[])
    expect(rollDesign(base, new Set([k]), 191)).toEqual({ ...full, [k]: base[k] });
  expect(() => design({ depth: NaN })).toThrow();
});
it('keeps footprint edges closed and both new styles under all four budgets', () => {
  for (const footprint of footprints)
    for (const kind of ['keys', 'shop'] as const)
      for (const width of [8, 14])
        for (const depth of [7, 13]) {
          const h = buildStreetHouse({ kind, footprint, width, depth, bays: 5, floors: 3 });
          expect(h.counts.every((n, i) => n > 0 && n <= buildingBudgets[i])).toBe(true);
          expect(h.walls.length).toBe(h.facades.length + 2);
          expect(h.walls[2].min[1]).toBeGreaterThan(2);
          expect(h.walls[1].min[0] - h.walls[0].max[0]).toBeCloseTo(1.1);
          expect(h.facades.some((w) => w.party)).toBe(kind === 'shop');
          expect(h.floors.length).toBe(footprint === 'straight' ? 1 : 2);
          expect(h.levels.flat().every((f) => f.p.flat().every(Number.isFinite))).toBe(true);
          expect(JSON.stringify(buildStreetHouse(h.recipe))).toBe(JSON.stringify(h));
        }
});
it('fits the lobby, setbacks and roof plant inside each tower budget', () => {
  for (const floors of [20, 42, 60])
    for (const setbacks of [0, 1, 2, 3])
      for (const base of [1, 4]) {
        const lot = buildStreetHouse({
          kind: 'tower',
          floors,
          base,
          setbacks,
          width: 22,
          depth: 22,
          bays: 16,
          machines: 4,
          storey: 3,
        });
        expect(lot.counts.every((n, i) => n <= buildingBudgets[i])).toBe(true);
        expect(lot.height).toBeCloseTo(floors * 3 + 4.8);
        expect(lot.walls[2].min[1]).toBeGreaterThan(2);
        expect(lot.walls[2].max[1]).toBe(base * 3);
        expect(lot.levels[2].some((f) => f.color === 0xff3526)).toBe(true);
      }
  for (const floors of [19, 61]) expect(() => buildStreetHouse({ kind: 'tower', floors })).toThrow();
});
it('keeps fire escapes and apartment balconies within budget at maximum density', () => {
  for (const [kind, floors, bays] of [
    ['brick', 6, 6],
    ['apartments', 12, 9],
  ] as const) {
    const b = buildStreetHouse({ kind, floors, bays, machines: 4 });
    expect(b.levels[0].some((f) => f.p.some((v) => v[2] > b.recipe.depth / 2 + 1.2))).toBe(true);
    expect(b.counts.every((n, i) => n <= buildingBudgets[i])).toBe(true);
  }
});
