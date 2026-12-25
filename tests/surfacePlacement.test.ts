import { describe, it, expect } from 'vitest';
import { BoxGeometry, Group, Mesh, Quaternion, Vector3 } from 'three';
import { box } from '../src/experimental/scene';
import { MemoryWorldStore, createWorld, emptyTile, loadTile, openWorld } from '../src/experimental/worldTiles';
import { snapSurface } from '../src/experimental/surfaceSnap';
import { placement, applyPoses, placeAcrossTiles } from '../tools/editor/surfacePlacement';

describe('Surface gesture adapters', () => {
  it('moves the highest selected ancestor once and keeps its children, collider and asset metadata', () => {
    const parent = new Group(),
      root = new Group(),
      child = new Mesh(new BoxGeometry());
    parent.position.y = 3;
    parent.scale.setScalar(2);
    parent.add(root);
    root.add(child);
    child.position.y = -1;
    const a = { ...box('a'), parent: 'parent', model: 'asset', preset: 'steel', group: true };
    const b = {
      ...box('b'),
      parent: 'a',
      collider: { offset: [0, -1, 0] as [number, number, number], size: [1, 1, 1] as [number, number, number] },
    };
    const geom = placement(
      [
        { node: a, object: root },
        { node: b, object: child },
      ],
      [],
      ['b', 'a'],
    );
    expect(geom.bodies).toHaveLength(1);
    expect(geom.bodies[0].shapes).toHaveLength(2);
    const { poses } = snapSurface(geom.index, { bodies: geom.bodies, floor: 0 });
    expect(a.position).toEqual([0, 0, 0]);
    const before = structuredClone([a, b]);
    applyPoses([a, b], poses);
    expect(a.position).toEqual([0, 1, 0]);
    expect([a, b]).toEqual([{ ...before[0], position: [0, 1, 0] }, before[1]]);
  });
  it('changes tile ownership, child links and poses atomically, including a failed second move', async () => {
    const store = new MemoryWorldStore(),
      west = emptyTile(0, 0),
      east = emptyTile(1, 0);
    west.nodes.push(box('a'), { ...box('child'), parent: 'a' }, box('b'));
    await createWorld(store, 'Pier', [west, east], [0, 0]);
    const { doc } = (await openWorld(store))!;
    for (const key of doc.keys) await loadTile(store, doc, key);
    const normal = new Vector3(0, 1, 0),
      rotation = new Quaternion().setFromAxisAngle(normal, 0.3);
    const pose = (id: string, x: number) => ({
      id,
      position: new Vector3(x, 1, 0),
      normal,
      rotation,
      point: new Vector3(),
      join: 'face' as const,
    });
    expect(() => placeAcrossTiles(doc, [pose('a', 21), pose('b', 100)])).toThrow();
    expect(doc.node('a')!.position[0]).toBe(0);
    placeAcrossTiles(doc, [pose('a', 21), pose('b', 22)]);
    const ids = () => doc.tiles.get('1,0')!.nodes.map((n) => [n.id, n.parent]);
    expect(ids()).toEqual([
      ['a', null],
      ['child', 'a'],
      ['b', null],
    ]);
    doc.undo();
    expect(ids()).toEqual([]);
    expect(doc.node('a')!.rotation).toEqual([0, 0, 0, 1]);
    doc.redo();
    expect(doc.node('b')!.rotation).toEqual(rotation.toArray());
    expect(ids()).toHaveLength(3);
  });
});
