import { expect, test } from 'vitest';
import { box, encodeScene, SceneHistory, type SceneDocument } from '../src/experimental/scene';
import {
  reparent,
  worldMatrix,
  deleteSelection,
  selectionRoots,
  collisionScene,
} from '../src/experimental/hierarchy';
function fixture(): SceneDocument {
  const a = box('a'),
    b = box('b'),
    c = box('c');
  a.position[0] = 3;
  b.parent = 'a';
  b.position[1] = 2;
  c.position[2] = 5;
  c.rotation = [0, Math.SQRT1_2, 0, Math.SQRT1_2];
  return { version: 1, nodes: [b, c, a] };
}
test('multi-selection moves only top-level roots and preserves descendant poses', () => {
  const d = fixture(),
    before = worldMatrix(d, 'b');
  const ids = new Set(['b', 'a']);
  expect(selectionRoots(d, ids).map((n) => n.id)).toEqual(['a']);
  reparent(d, ids, 'c');
  expect(d.nodes[0].parent).toBe('a');
  worldMatrix(d, 'b').elements.forEach((v, i) => expect(v).toBeCloseTo(before.elements[i], 8));
  expect(() => reparent(d, new Set(['c']), 'b')).toThrow();
  deleteSelection(d, ids);
  expect(d.nodes.map((n) => n.id)).toEqual(['c']);
});
test('unrepresentable shear is rejected atomically', () => {
  const d = fixture();
  d.nodes[1].scale[0] = 2;
  d.nodes[1].rotation = [0, Math.sin(0.4), 0, Math.cos(0.4)];
  const before = encodeScene(d);
  expect(() => reparent(d, new Set(['a']), 'c')).toThrow(/shear/);
  expect(encodeScene(d)).toBe(before);
});
test('nested static collider agrees with engine raycast', () => {
  const d = fixture();
  d.nodes[0].collider = { size: [2, 1, 1], offset: [1, 0, 0] };
  const { world, bounds } = collisionScene(d);
  expect(bounds.get('b')!.max.y).toBe(2.5);
  expect(world.raycast3D(4, 5, 0, 0, -1, 0, 10)?.dist).toBeCloseTo(2.5);
  expect(world.raycast3D(8, 5, 0, 0, -1, 0, 10)).toBeNull();
});
test('invalid components cannot replace a valid scene', () => {
  const h = new SceneHistory(fixture());
  expect(() => h.edit((d) => (d.nodes[1].light = { kind: 'point', intensity: -1, color: '#ffffff' }))).toThrow();
  expect(() => h.edit((d) => (d.nodes[0].collider = { size: [0, 1, 1], offset: [0, 0, 0] }))).toThrow();
  expect(h.read()).toEqual(fixture());
});
