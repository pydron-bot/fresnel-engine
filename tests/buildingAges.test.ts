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
