import { describe, it, expect } from 'vitest';
import { Box3, Ray, BoxGeometry, Group, Mesh, PlaneGeometry, Quaternion, Vector3 } from 'three';
import { box } from '../src/experimental/scene';
import { MemoryWorldStore, createWorld, emptyTile, loadTile, openWorld } from '../src/experimental/worldTiles';
import { snapSurface } from '../tools/editor/surfaceSnap';
import { mountNew, placement, applyPoses, placeAcrossTiles } from '../tools/editor/surfacePlacement';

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

  it('drops a wide tree with its origin on a slope, and its foot in the ground', () => {
    const slope = new Mesh(new PlaneGeometry(40, 40).rotateX(-Math.PI / 2).rotateZ(Math.PI / 9));
    slope.updateMatrixWorld();
    // A crown six metres wide, and half a metre of trunk below the origin.
    const geometry = new BoxGeometry(6, 5.5, 6).translate(0, 2.25, 0);
    const tree = new Mesh(geometry);
    tree.position.set(3, 7, 0);
    const node = { ...box('tree'), position: [3, 7, 0] as [number, number, number] };
    const drop = () => {
      const { index, bodies } = placement([{ node, object: tree }], [slope], ['tree']);
      return snapSurface(index, { bodies }).poses[0].position.y;
    };
    const ground = 3 * Math.tan(Math.PI / 9);
    // An ordinary model of that shape stands on its lowest corner.
    expect(drop()).toBeGreaterThan(ground + 1);
    geometry.userData.planted = true;
    expect(drop()).toBeCloseTo(ground, 5);
  });
});

it('seats a new model by its offset base on tables and walls, even without a terrain hit', () => {
  const support = new Mesh(new BoxGeometry(6, 2, 4));
  support.position.set(8, 3, 0);
  const { index } = placement([{node: box('desk'), object: support}], [], []);
  const bounds = new Box3(new Vector3(1,-1,2), new Vector3(3,3,4));
  const item = box('model');
  const base = () => new Vector3(2,-1,3).applyQuaternion(new Quaternion(...item.rotation)).add(new Vector3(...item.position));
  mountNew(index, new Ray(new Vector3(8,9,0), new Vector3(0,-1,0)), item, 0, bounds);
  expect(base().toArray()).toEqual([8,4,0]);
  mountNew(index, new Ray(new Vector3(8,3,8), new Vector3(0,0,-1)), item, 0, bounds);
  expect(base().distanceTo(new Vector3(8,3,2))).toBeLessThan(0.0001);
  expect(new Vector3(0,1,0).applyQuaternion(new Quaternion(...item.rotation)).z).toBeCloseTo(1);
  const saved = structuredClone(item);
  expect(() => mountNew(index, new Ray(new Vector3(0,7,0),new Vector3(0,1,0)),item,0)).toThrow();
  expect(item).toEqual(saved);
});
