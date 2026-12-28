import { it, expect } from 'vitest';
import { buildStreetHouse } from '../src/experimental/buildings/street';
import { design, authorLimits, kinds } from '../src/experimental/buildings/parcel';
import { measured, countFor, metricLimits } from '../src/experimental/buildings/metric';
import { buildingBudgets } from '../src/experimental/buildings/surface';
import { buildCottage } from '../src/experimental/buildings/cottage';
import { cottageRecipe } from '../src/experimental/buildings/layout';
import { closeFaces, detailed } from '../examples/studio/buildings/details';

it('retains requested spacing through incremental resize, locks and a narrow frontage', () => {
  const old = design({ kind: 'brick' });
  expect(buildStreetHouse(old).facades.map((w) => w.bays)).toEqual([5, 5, 5, 5]);
  const initial = measured({ ...old, bays: 6 });
  let r = initial;
  for (let width = 14.5; width <= 28; width += 0.5) r = measured({ ...r, width });
  expect(r.bays).toBe(12);
  expect(measured({ ...r, width: 6 }).bays).toBe(3);
  expect(measured({ ...initial, width: 28 }, new Set(['bays'])).bays).toBe(6);
  expect(measured({ ...r, width: 6 }, new Set(['bays'])).bays).toBe(3);
  expect(buildStreetHouse(measured({ ...initial, width: 28, depth: 7 })).facades.map((w) => w.bays)).toEqual([
    12, 3, 12, 3,
  ]);
});
for (const kind of kinds)
  it('sizes ' + kind + ' sides independently within all three geometry limits', () => {
    const base = measured(design({ kind })),
      range = authorLimits(kind);
    const widths = new Set<number>();
    for (const [width, depth] of [
      [range.width[0], range.depth[0]],
      [base.width, base.depth],
      [range.width[1], range.depth[1]],
      [range.width[1], range.depth[0]],
      [range.width[0], range.depth[1]],
    ]) {
      const r = measured({ ...base, width, depth });
      const p = buildStreetHouse(r);
      for (const f of p.levels[0])
        if (f.pane && (!f.tile || f.tile < 4)) {
          if (kind === 'shop' && f.p[0][1] < 0.6) continue;
          widths.add(Number(f.pane[0].toFixed(4)));
        }
      for (const wall of p.facades)
        if (!wall.finish?.match(/works|shed/)) expect(wall.bays).toBe(countFor(r, wall.width));
      if (kind === 'stone' || kind === 'tower') {
        expect(p.facades.length).toBe((r.setbacks + 2) * 4);
        expect(p.facades.at(-4)!.bays).toBeLessThan(p.facades[0].bays);
      }
    }
    if (kind !== 'garage') expect(widths.size).toBe(1);
    for (const width of range.width.slice(0, 2))
      for (const depth of range.depth.slice(0, 2)) {
        const p = buildStreetHouse(
          measured(
            {
              ...base,
              width,
              depth,
              floors: range.floors[1],
              base: 4,
              setbacks: 3,
              machines: 8,
              docks: 12,
              bays: range.bays[1],
              yard: 8,
              tanks: 3,
              chimneys: 2,
            },
            new Set(['bays', 'machines', 'docks']),
          ),
        );
        expect(p.counts.every((n, i) => n <= buildingBudgets[i])).toBe(true);
        if (detailed(kind))
          expect(closeFaces(p).reduce((a, f) => a + f.p.length - 2, 0)).toBeLessThanOrEqual(15000);
      }
  });
it('keeps timber openings at the same size on all elevations', () => {
  const range = metricLimits('cottage');
  const r = measured(cottageRecipe());
  for (const width of [range.width[0], r.width, range.width[1]]) {
    const p = buildCottage(measured({ ...r, width, depth: 11, floors: 2 }));
    for (const o of p.plan.openings) expect(o.right - o.left).toBeCloseTo(o.door ? 0.96 : 0.98);
    expect(p.plan.sides[1].bays).toBe(4);
  }
});

it('keeps joined shop walls blind and opens freestanding sides, including the corner return', () => {
  const old = design({ kind: 'shop', footprint: 'corner' });
  expect(buildStreetHouse(old).facades.some((w) => w.party)).toBe(true);
  const base = measured(old);
  const wide = measured({ ...base, width: 24, depth: 18 });
  const walls = buildStreetHouse(wide).facades;
  expect(walls).toHaveLength(6);
  expect(walls[0].bays).toBe(wide.bays);
  for (const wall of walls) {
    expect(wall.party).toBe(false);
    expect(wall.bays).toBe(countFor(wide, wall.width));
  }
});
it('adds doors, plant and roof teeth independently, respecting capacity and locks', () => {
  const hall = measured(design({ kind: 'factory' }));
  const wide = measured({ ...hall, width: 72 });
  expect(wide.bays).toBe(10);
  expect(wide.docks).toBe(7);
  expect(measured({ ...hall, width: 72 }, new Set(['docks'])).docks).toBe(3);
  expect(measured({ ...wide, width: 30, docks: 12 }, new Set(), 'docks').docks).toBe(5);
  const home = measured(design({ kind: 'brick' }));
  expect(measured({ ...home, width: 28 }).machines).toBe(4);
  expect(measured({ ...home, width: 28 }, new Set(['machines'])).machines).toBe(2);
  expect(measured({ ...home, width: 28, machines: 0 }).machines).toBe(0);
});
it('retains the pitch of new files and leaves old files unchanged through a load', () => {
  for (const kind of kinds) {
    const original = design({ kind });
    expect(design(JSON.parse(JSON.stringify(original)))).toEqual(original);
    const authored = measured({ ...measured(original), width: authorLimits(kind).width[1] });
    const reloaded = design(JSON.parse(JSON.stringify(authored)));
    expect(reloaded).toEqual(authored);
    expect(measured({ ...reloaded, width: original.width }).bays).toBe(original.bays);
  }
});
