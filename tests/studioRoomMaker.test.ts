import { expect, it } from 'vitest';
import { freshRoom, fitRoom, roomPlan, place } from '../examples/studio/towns/room';
import { fresh, readTown, generate, recipe } from '../examples/studio/towns/plan';

for (const kind of ['diner', 'motel'] as const)
  for (const size of [0, 1, 2])
    it('opens ' + kind + ' ' + size + ' with reachable furniture', () => {
      for (let i = 0; i < 100; i++) {
        const draft = { ...freshRoom(kind, i), size };
        const p = roomPlan(draft);
        expect(p.items.length).toBeGreaterThan(5);
        for (const type of kind === 'diner' ? ['diner'] : ['motel', 'cabin']) {
          const f = fitRoom(draft, type);
          const r = recipe({
            id: 'lot1',
            kind: f.shell,
            sign: 'HOUSE',
            seed: i,
            turn: 0,
            x: 0,
            z: 0,
            room: draft,
          });
          expect(r.width).toBeCloseTo(f.span);
          expect(r.depth).toBe(f.depth);
        }
      }
    });
it('snaps only moved axes, swaps a piece and refuses collisions', () => {
  const r = freshRoom('diner', 17),
    p = roomPlan(r);
  const i = p.items.findIndex((a) => a.kind === 'booth');
  const item = p.items[i];
  const next = place(r, i, { ...item, kind: 'stool', z: 0.854 });
  expect(next.edits[i]).toEqual({ x: item.x, z: 0.9, kind: 'stool' });
  expect(r.edits).toEqual({});
  expect(() => place(next, i, { ...item, x: -1 })).toThrow();
  expect(() => place(next, i, p.items[0])).toThrow();
  expect(() => place(next, i, { kind: 'stool', x: p.entry.x, z: 0.5 })).toThrow();
});
it('keeps attached rooms across dice rolls and refuses invalid files', () => {
  const t = fresh();
  expect(readTown(JSON.stringify(t))).toEqual(t);
  const h = generate(t).houses.find((h) => h.kind === 'diner')!;
  h.room = freshRoom('diner', 9);
  t.edits[h.id] = h;
  t.seed = 58;
  expect(generate(readTown(JSON.stringify(t))).houses[0]).toEqual(h);
  h.room.edits[50] = { kind: 'bed', x: 4, z: 5 };
  expect(() => readTown(JSON.stringify(t))).toThrow();
  h.room = freshRoom('motel', 1);
  expect(() => readTown(JSON.stringify(t))).toThrow();
});
