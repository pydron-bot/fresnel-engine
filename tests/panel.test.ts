import { expect, test } from 'vitest';
import { CollisionWorld } from '../src/physics/collision';
import { BreakablePanel, traceRay, tileRoute, type PanelPiece } from '../src/experimental/panel';
const pieces: PanelPiece[] = ['door', 'lintel', 'side'].map((id, i) => ({
  id,
  center: [i === 2 ? 1 : 0, i === 1 ? 1.5 : 0.5, 0],
  size: [1, 1, 0.2],
  anchored: i !== 1,
  neighbors: i === 0 ? ['lintel'] : [],
  threshold: 5,
}));
const tiles = [
  { id: 'a', minX: -0.5, maxX: 0.5, minZ: -2, maxZ: 0 },
  { id: 'b', minX: -0.5, maxX: 0.5, minZ: 0, maxZ: 2 },
];
const gates = [{ a: 'a', b: 'b', blockers: ['door', 'lintel'] }];
test('panel collision, ray capture and tile connectivity change together on commit and reload', () => {
  const world = new CollisionWorld(),
    panel = new BreakablePanel(world, pieces);
  const cast = (x = 0) => traceRay(world, [x, 0.5, -2], [0, 0, 1], 4).hit;
  const before = cast();
  expect(before?.id).toBe('door');
  expect(panel.commit(1, [{ id: 'door', force: 4 }])).toEqual([]);
  expect(tileRoute(tiles, gates, world, 'a', 'b', 1)).toBeNull();
  const impact = { id: 'door', force: 5 };
  expect(panel.commit(2, [impact, impact])).toEqual(['door', 'lintel']);
  expect(cast()).toBeNull();
  expect(before?.bounds.y).toEqual([0, 1]);
  expect(cast(1)?.id).toBe('side');
  expect(tileRoute(tiles, gates, world, 'a', 'b', 1)).toEqual(['a', 'b']);
  expect(tileRoute(tiles, gates, world, 'a', 'b', 1.01)).toBeNull();
  expect(tileRoute(tiles.slice(1), gates, world, 'a', 'b', 1)).toBeNull();
  const saved = JSON.parse(JSON.stringify(panel.snapshot()));
  panel.dispose();
  const restored = new BreakablePanel(world, pieces, saved);
  expect(() => restored.commit(2, [impact])).toThrow();
  expect(cast()).toBeNull();
  expect(cast(1)?.id).toBe('side');
  restored.dispose();
  expect(cast(1)).toBeNull();
});
test('oriented hits retain independent normals and extents', () => {
  const w = new CollisionWorld();
  w.addOrientedBox('beam', 0, 0, 4, 2, Math.PI / 2, 'solid', 3, 1);
  const trace = traceRay(w, [0, 2, -4], [0, 0, 1], 10);
  expect(trace.hit?.distance).toBeCloseTo(2);
  expect(trace.hit?.normal[2]).toBeCloseTo(-1);
  expect(trace.hit?.bounds.y).toEqual([1, 4]);
  expect(trace.hit?.distance).toBe(w.raycast3D(0, 2, -4, 0, 0, 1, 10)?.dist);
});
