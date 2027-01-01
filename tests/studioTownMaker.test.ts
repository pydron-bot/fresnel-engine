import { expect, it } from 'vitest';
import {
  fresh,
  generate,
  fit,
  over,
  asMap,
  readTown,
  sizes,
  types,
  recipe,
  buildings,
} from '../examples/studio/towns/plan';
import { checkTown } from '../examples/studio/curbsideChecks';
import { CurbsideDocument } from '../examples/studio/curbsideDocument';
import { readMap, encodeMap } from '../examples/curbside-city/workshop/roads';

it('generates connected, phone-sized Curbside drafts for all four settings and three sizes', () => {
  for (const kind of types)
    for (const size of sizes)
      for (const seed of [0, 17, 207, 999, 0xffffffff]) {
        const t = { ...fresh(), kind, size, seed };
        const whole = generate(t);
        const p = fit(whole, t);
        expect(over(p)).toBe(false);
        expect(p.houses.length).toBeGreaterThan(18);
        expect(over(whole)).toBe(size === 'Large');
        const raw = encodeMap(asMap(t, p));
        const doc = new CurbsideDocument(raw);
        expect(doc.export()).toBe(raw);
        const map = readMap(doc.exportForGame());
        expect(map.lots.length).toEqual(p.houses.length);
        expect(map.piers.length > 0).toEqual(kind === 'Port');
        expect(checkTown(doc.map)).toEqual([]);
        const connected = new Set([map.roads.nodes[0].id]);
        for (const _ of map.roads.nodes)
          for (const edge of map.roads.edges) {
            if (connected.has(edge.a)) connected.add(edge.b);
            if (connected.has(edge.b)) connected.add(edge.a);
          }
        expect(connected.size).toBe(map.roads.nodes.length);
        for (const h of p.houses) expect(recipe(h).kind).toBe(h.kind);
      }
});
it('preserves all hand changes, removals and street pulls across save, reload and rolls', () => {
  const t = fresh();
  const [a, b] = generate(t).houses;
  const edited = { ...a, turn: 1, x: a.x + 1, sign: 'BEACON' };
  t.edits[a.id] = edited;
  t.edits[b.id] = null;
  t.streets.cross1 = 5;
  const plan = generate(t);
  expect(plan).toEqual(generate(readTown(JSON.stringify(t))));
  const reroll = generate({ ...t, seed: 36 });
  expect(reroll.houses[0]).toEqual(edited);
  expect(reroll.houses.some((h) => h.id === b.id)).toBe(false);
  expect(reroll.houses.slice(1)).not.toEqual(plan.houses.slice(1));
  expect(reroll.roads.find((r) => r.id === 'cross1')!.a[1]).toBe(
    generate(fresh()).roads.find((r) => r.id === 'cross1')!.a[1] + 5,
  );
  expect(asMap(t, reroll).lots[0].sign).toBe('BEACON');
  for (const kind of buildings) expect(recipe({ ...edited, kind }).kind).toBe(kind);
  expect(() => readTown(JSON.stringify({ ...t, streets: { main: 999 } }))).toThrow();
  expect(() => readTown(JSON.stringify({ ...t, edits: { [a.id]: { ...a, x: 0 } } }))).toThrow();
  expect(() => readTown(JSON.stringify({ ...t, edits: { [a.id]: { ...a, kind: 'unknown' } } }))).toThrow();
});
