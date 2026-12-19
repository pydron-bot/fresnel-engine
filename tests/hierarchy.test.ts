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

test('builds each shared ancestor once and discards the cache between operations', () => {
  const root = box('root');
  const position = root.position;
  let reads = 0;
  Object.defineProperty(root, 'position', {
    get() {
      reads++;
      return position;
    },
  });
  const children = Array.from({ length: 1500 }, (_, i) => {
    const child = box('child-' + i);
    child.parent = root.id;
    child.position[0] = i;
    child.collider = { size: [1, 1, 1], offset: [0, 0, 0] };
    return child;
  });
  const doc: SceneDocument = { version: 1, nodes: [...children, root] };
  const first = collisionScene(doc);
  expect(reads).toBe(1);
  expect(first.bounds.size).toBe(children.length);
  position[0] = 10;
  expect(collisionScene(doc).bounds.get('child-1499')!.min.x).toBe(1508.5);
  expect(reads).toBe(2);
  expect(first.bounds.get('child-1499')!.min.x).toBe(1498.5);
});

test('resolves deep child-first chains without recursion and detects broken graphs', () => {
  const nodes = Array.from({ length: 12000 }, (_, i) => {
    const child = box(String(i));
    child.parent = i === 0 ? null : String(i - 1);
    child.position[1] = 1;
    return child;
  }).reverse();
  const doc: SceneDocument = { version: 1, nodes };
  nodes[0].collider = { size: [1, 1, 1], offset: [0, 0, 0] };
  expect(collisionScene(doc).bounds.get(nodes[0].id)!.min.y).toBe(11999.5);
  nodes.at(-1)!.parent = nodes[0].id;
  expect(() => collisionScene(doc)).toThrow(/hierarchy/);
  nodes.at(-1)!.parent = 'missing';
  expect(() => collisionScene(doc)).toThrow(/hierarchy/);
  expect(() => collisionScene({ version: 1, nodes: [nodes[0], nodes[0]] })).toThrow(/Duplicate/);
});

test('multi-root reparenting preserves world poses when the target is already an ancestor', () => {
  const doc = fixture();
  const before = doc.nodes.map((n) => worldMatrix(doc, n.id).elements);
  reparent(doc, new Set(['b', 'c']), 'a');
  doc.nodes.forEach((n, i) =>
    worldMatrix(doc, n.id).elements.forEach((v, j) => expect(v).toBeCloseTo(before[i][j], 10)),
  );
});
