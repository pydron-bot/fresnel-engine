import { expect, it } from 'vitest';
import { buildStreetHouse } from '../src/experimental/buildings/street';
import { countFor, measured } from '../src/experimental/buildings/metric';
import { design, rollDesign } from '../src/experimental/buildings/parcel';
import { buildingBudgets } from '../src/experimental/buildings/surface';
import { controls } from '../examples/studio/buildings/controls';

const styles = ['motel', 'fuel', 'diner', 'hotel', 'row', 'church', 'cabin'] as const;
for (const kind of styles)
  it(kind + ' keeps its geometry and controls through variations', () => {
    const initial = measured(design({ kind }));
    expect(controls(initial).some((f) => f.key === 'floors')).toBe(!['fuel', 'diner', 'church'].includes(kind));
    for (let seed = 1; seed <= 8; seed++) {
      const recipe = rollDesign(initial, new Set(['width']), seed);
      const p = buildStreetHouse(recipe);
      expect(p.recipe.width).toBe(initial.width);
      expect(p.facades.slice(0, 4).map((f) => f.bays)).toEqual(
        [recipe.width, recipe.depth, recipe.width, recipe.depth].map((v) => countFor(recipe, v)),
      );
      expect(p.counts.every((count, i) => count > 0 && count <= buildingBudgets[i])).toBe(true);
      expect(p.levels[0].every((f) => f.p.every((point) => point.every(Number.isFinite)))).toBe(true);
      expect(p.levels[2]).toEqual(buildStreetHouse(JSON.parse(JSON.stringify(recipe))).levels[2]);
      if (kind === 'row') expect(p.facades.map((f) => f.party)).toEqual([false, true, false, true]);
      if (kind === 'fuel') {
        const islands = p.levels[0].filter(
          (f) => f.color === 0x88979c && f.p.every((v) => v[2] > recipe.depth / 2 + 4),
        );
        expect(islands.length).toBeGreaterThan(0);
      }
    }
  });
