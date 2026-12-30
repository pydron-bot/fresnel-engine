import { it, expect } from 'vitest';
import { doorway, promenade } from '../examples/town-study/doorway';
import { townBlocks } from '../src/experimental/townBlocks';
import { landmark } from '../src/experimental/buildings/landmarks';

function street(seed: number) {
  const plan = townBlocks({ entry: { x: 0, z: 39, y: 327 }, height: (_, z) => 327 + 0.01 * (z - 39) }, seed);
  return plan.lots.filter((l) => ['diner', 'motel'].includes(l.recipe.kind)).map(doorway);
}
it('can walk from the road to both rooms, out again, and between them, including mirrored plans', () => {
  for (let i = 0; i < 200; i++) {
    const doors = street(i),
      route = promenade(doors);
    expect(doors.length).toBe(2);
    for (const d of doors) {
      const p = { ...d.start },
        q = d.world(d.plan.entry.x, 1.55);
      const dx = q.x - p.x;
      route.move(p, dx, 0);
      expect(route.at(p)?.name).toBe(d.kind === 'diner' ? 'Dining room' : 'Bedroom');
      route.move(p, -dx, 0);
      expect(p.x).toBeCloseTo(d.start.x);
      const other = doors.find((v) => v !== d)!;
      route.move(p, -p.x, other.start.z - p.z);
      route.move(p, other.start.x - p.x, 0);
      expect(p.z).toBeCloseTo(other.start.z);
      expect(p.x).toBeCloseTo(other.start.x);
      const pane = d.world(d.plan.windows[0].x, 0);
      expect(route.allowed(pane)).toBe(false);
      for (const a of d.plan.items) if (route.allowed(d.world(a.x, a.z))) throw Error('Through furniture');
    }
  }
});
it('leaves the actual bay open through the wall, sill, door and windows at all three mesh levels', () => {
  for (const seed of [4, 17, 39])
    for (const d of street(seed)) {
      const parcel = landmark(d.lot.recipe, d.front);
      for (const faces of parcel.levels)
        for (const a of [d.plan.entry, ...d.plan.windows]) {
          const x = a.x + d.front.left;
          const obstruction = faces.find(
            (f) =>
              f.p.every((p) => Math.abs(p[2] - d.plan.depth / 2) < 0.19) &&
              Math.min(...f.p.map((p) => p[0])) < x &&
              Math.max(...f.p.map((p) => p[0])) > x &&
              Math.min(...f.p.map((p) => p[1])) < 1.58 &&
              Math.max(...f.p.map((p) => p[1])) > 1.58,
          );
          expect(obstruction).toBeUndefined();
        }
    }
});
