import { it, expect } from 'vitest';
import { buildCottage } from '../src/experimental/buildings/cottage';
import { buildStreetHouse } from '../src/experimental/buildings/street';
import { design, kinds } from '../src/experimental/buildings/parcel';
import { buildingBudgets } from '../src/experimental/buildings/surface';
import { ageing, changeHistory, clocks } from '../src/experimental/buildings/history';
const history = { built: 1500, viewed: 2100, wealth: 50, upkeep: 0 };

it('leaves undated recipes untouched and rejects impossible histories', () => {
  expect(buildCottage().recipe.history).toBeUndefined();
  expect(design().history).toBeUndefined();
  for (const h of [
    { ...history, wealth: NaN },
    { ...history, upkeep: 101 },
    { ...history, built: 1499 },
    { ...history, viewed: 2200 },
    { ...clocks, built: 2100 },
  ]) {
    expect(() => buildCottage({ history: h })).toThrow();
    expect(() => design({ history: h })).toThrow();
  }
  expect(changeHistory(undefined, 'built', 2100).viewed).toBe(2100);
  expect(changeHistory(undefined, 'viewed', 1500).built).toBe(1500);
});
it('distinguishes periods, money, maintenance and time since construction', () => {
  expect([1500, 1900, 2000, 2100].map((built) => ageing({ ...history, built }).period)).toEqual([0, 1, 2, 3]);
  expect(ageing(history).wear).toBeGreaterThan(ageing({ ...history, upkeep: 95 }).wear);
  expect(ageing(history).shade).toBeLessThan(ageing({ ...history, wealth: 100 }).shade);
  const old = buildCottage({ history }),
    fresh = buildCottage({ history: { ...history, viewed: 1500 } });
  expect(old.levels[0].triangles).toBeGreaterThan(fresh.levels[0].triangles);
  const count = (h: typeof old) => h.levels[0].panels.filter((f) => f.paint === 'leaf').length;
  expect(count(old)).toBeGreaterThan(count(fresh));
  expect(old.plan).toEqual(fresh.plan);
});
it('fits all styles at all distances and respects saved time after a round trip', () => {
  for (const kind of kinds) {
    const dated = buildStreetHouse({ history, kind });
    expect(dated.recipe.history, kind).toEqual(history);
    expect(dated.counts.every((n, i) => n <= buildingBudgets[i])).toBe(true);
    expect(buildStreetHouse(JSON.parse(JSON.stringify(dated.recipe))).counts).toEqual(dated.counts);
  }
});
it('keeps the rear courtyard open at both widths on U-shaped plans', () => {
  for (const kind of ['keys', 'shop'] as const)
    for (const width of [8, 14]) {
      const p = buildStreetHouse({ kind, footprint: 'U', width, history });
      expect(p.floors).toHaveLength(3);
      expect(p.facades).toHaveLength(8);
      expect(p.floors.some((b) => b.min[0] < 0 && b.max[0] > 0 && b.min[2] < -1)).toBe(false);
      expect(p.counts.every((n, i) => n <= buildingBudgets[i])).toBe(true);
    }
});

import { uses, useKeys, useRecipe } from '../src/experimental/buildings/uses';
import { measured } from '../src/experimental/buildings/metric';
it('fits every specialised site and persists the same equipment', () => {
  for (const use of useKeys) {
    const input = measured(design(useRecipe(use)));
    const plain = { ...input };
    delete plain.use;
    const built = buildStreetHouse(input);
    expect(built.counts[0], use).toBeGreaterThan(buildStreetHouse(plain).counts[0]);
    expect(design(JSON.parse(JSON.stringify(input))).use).toBe(use);
    const aged = buildStreetHouse({ ...input, history });
    expect(
      aged.counts.every((n, i) => n <= buildingBudgets[i]),
      uses[use][0],
    ).toBe(true);
  }
  expect(() => design({ kind: 'tower', use: 'repair' })).toThrow();
});
