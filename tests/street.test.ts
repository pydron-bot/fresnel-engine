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
          expect(h.floors).toHaveLength({ straight: 1, L: 2, corner: 2, U: 3 }[footprint]);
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
it('lays out three factory buildings, with independent offsets and reconnected pipes', () => {
  const initial = buildStreetHouse({ kind: 'factory' });
  expect(initial.floors.length).toBe(3);
  for (const key of ['hall', 'shed', 'office'] as const) {
    const moved = buildStreetHouse({ kind: 'factory', [key]: 2 });
    expect(moved.floors.map((f, i) => f.min[2] - initial.floors[i].min[2])).toEqual(
      ['hall', 'shed', 'office'].map((k) => (k === key ? 2 : 0)),
    );
  }
  const heavy = buildStreetHouse({
    kind: 'factory',
    width: 46,
    depth: 32,
    bays: 6,
    docks: 5,
    chimneys: 2,
    tanks: 3,
    yard: 8,
  });
  expect(heavy.counts.every((n, i) => n <= buildingBudgets[i])).toBe(true);
});
it('records the reference submission for each parcel', () => {
  for (const kind of ['keys', 'shop', 'tower', 'brick', 'apartments', 'factory', 'stone', 'garage'] as const) {
    const costs = buildStreetHouse({ kind }).counts;
    console.log(kind, costs);
    expect(costs[3]).toBe(2);
  }
});

it('sets close panes back 15 cm and leaves simpler painted elevations beyond them', () => {
  for (const kind of ['brick', 'apartments', 'tower', 'factory', 'keys', 'shop'] as const) {
    const lot = buildStreetHouse({ kind });
    const near = lot.levels[0];
    const i = near.findIndex((f) => f.pane);
    expect(i).toBeGreaterThan(3);
    const jamb = near[i - 4];
    expect(Math.hypot(jamb.p[0][0] - jamb.p[3][0], jamb.p[0][2] - jamb.p[3][2])).toBeCloseTo(0.15);
    expect(lot.levels[1].some((f) => f.pane)).toBe(false);
    expect(near.filter((f) => f.pane).every((f) => f.pane!.every((n) => n > 0))).toBe(true);
  }
});

it('keeps stone towers stepped even at the smallest lot and the largest lobby', () => {
  for (const floors of [12, 40])
    for (const setbacks of [1, 2, 3]) {
      const b = buildStreetHouse({
        kind: 'stone',
        floors,
        setbacks,
        width: 22,
        depth: 22,
        bays: 13,
        base: 4,
        machines: 4,
      });
      expect(b.recipe.kind).toBe('stone');
      expect(b.counts.every((n, i) => n <= buildingBudgets[i])).toBe(true);
      expect(b.levels[0].some((f) => f.color === 0xe3c8a5)).toBe(true);
    }
});

import { garageTrack, parkingHeight } from '../src/experimental/buildings/garage';
it('climbs every ramp onto the correct deck without a step', () => {
  for (const depth of [36, 40, 48]) {
    const b = buildStreetHouse({ kind: 'garage', depth, bays: 9, floors: 6, width: 44 });
    const r = b.recipe,
      total = garageTrack(r, 0).total;
    expect(b.counts.every((n, i) => n <= buildingBudgets[i])).toBe(true);
    expect(b.floors).toHaveLength(24);
    let prev = garageTrack(r, 0);
    for (let i = 1; i <= 5000; i++) {
      const p = garageTrack(r, (i * total) / 5000);
      expect(Math.hypot(p.x - prev.x, p.z - prev.z, p.y - prev.y)).toBeLessThan(0.12);
      const floor = Math.floor(p.y / r.storey + 1e-9);
      expect(parkingHeight(r, floor, p.x, p.z)).toBeCloseTo(p.y);
      prev = p;
    }
    expect(prev.y).toBeCloseTo(5 * r.storey);
    expect(parkingHeight(r, 5, -4, 0)).toBeUndefined();
  }
});
