import { Box3, BoxGeometry, Group, Mesh, Vector3 } from 'three';
import { expect, it } from 'vitest';
import {
  boundsOf,
  selectionBounds,
  initialModelPosition,
  DriveTest,
  movedPositions,
  duplicate,
  nodes,
  provingGround,
  reorder,
  setNodes,
  subtree,
  carAt,
} from '../examples/studio/shell/document';
import { emptyTile } from '../src/experimental/worldTiles';
import { worldMatrix } from '../src/experimental/hierarchy';
import { box, encodeScene } from '../src/experimental/scene';
import { GameProject, MemoryProjectBackend, ProjectStore } from '../src/experimental/projectStore';

it('previews and applies a world-space move through a rotated, scaled parent exactly once', () => {
  const parent = box('group'), child = box('wheel');
  parent.rotation = [0, Math.SQRT1_2, 0, Math.SQRT1_2];
  parent.scale = [2, 1, 2];
  child.parent = parent.id;
  const doc = { version: 1 as const, nodes: [parent, child] };
  const start = worldMatrix(doc, child.id).elements;
  const preview = movedPositions(doc, new Set([child.id]), 1, 0);
  expect(worldMatrix(doc, child.id).elements).toEqual(start);
  child.position = preview[0].position;
  const end = worldMatrix(doc, child.id).elements;
  expect(end[12] - start[12]).toBeCloseTo(1);
  expect(end[14] - start[14]).toBeCloseTo(0);
  expect(movedPositions(doc, new Set([child.id, parent.id]), 1, 0).map(({ n }) => n.id)).toEqual([parent.id]);
});

it('runs the real preset on a detached test drive', () => {
  const doc = provingGround(),
    original = encodeScene(doc);
  const car = nodes(doc)[0];
  const run = (grip: number) => {
    const test = new DriveTest({ ...car, drive: { preset: 'sedan', grip } }, Math.PI);
    for (let i = 0; i < 100; i++) test.step();
    return test.state.x;
  };
  expect(Math.abs(run(0.75) - run(1.3))).toBeGreaterThan(0.05);
  expect(encodeScene(doc)).toBe(original);
});
it('duplicates a whole subtree once, preserving sibling order and new parent links', () => {
  const doc = provingGround(),
    [car, child] = doc.nodes;
  const [copy] = duplicate(doc, new Set([car.id, child.id]));
  expect(subtree(doc, new Set([copy]))).toHaveLength(subtree(doc, new Set([car.id])).length);
  reorder(doc, new Set([car.id]), 1);
  expect(doc.nodes.filter((n) => !n.parent)[1]).toBe(car);
  encodeScene(doc);
});
it('moves children across tile boundaries and refuses absent tiles', () => {
  const world = {
    version: 1 as const,
    name: 'Track',
    spawn: [0, 0] as [number, number],
    tiles: [emptyTile(0, 0), emptyTile(1, 0)],
  };
  const list = carAt([21, 0, 0]);
  setNodes(world, list);
  expect(world.tiles[1].nodes).toEqual(list);
  list[0].position[0] = 100;
  expect(() => setNodes(world, list)).toThrow(/tile/);
});
it('undoes across documents and reopens the redo stack', async () => {
  const store = new ProjectStore(new MemoryProjectBackend());
  const p: GameProject = await store.create('Workshop');
  let a = '',
    b = '';
  await p.commit('Start', async (d) => {
    a = await d.add('scene', 'Track', provingGround());
    b = await d.add('scene', 'Garage', provingGround());
  });
  for (const id of [a, b])
    await p.commit('Tune', async (d) => {
      const data = await p.read<ReturnType<typeof provingGround>>(id);
      nodes(data)[0].drive!.grip = 1.2;
      await d.write(id, data);
    });
  const { project } = await store.open(p.id);
  await project.undo();
  await project.undo();
  for (const id of [a, b]) expect(nodes(await project.read(id))[0].drive!.grip).toBe(1);
  expect((await store.open(p.id)).project.redoLabel).toBe('Tune');
});

it('frames a nested object where it stands, before anything was drawn', () => {
  const root = new Group(), car = new Group(), crate = new Mesh(new BoxGeometry(1, 1, 1));
  car.position.set(3, -0.5, 0);
  crate.position.set(0, 1.5, 0);
  root.add(car);
  car.add(crate);
  expect(boundsOf(root, [crate]).getCenter(new Vector3()).toArray()).toEqual([3, 1, 0]);
  car.position.x = 5;
  expect(boundsOf(root, [crate]).getCenter(new Vector3()).toArray()).toEqual([5, 1, 0]);
  expect(boundsOf(root, []).isEmpty()).toBe(true);
});

it('places an imported model with an offset origin beside the gate and ignores the flat paint on the ground', () => {
  const doc = { version: 1, nodes: [] } as const;
  const bounds = new Box3(new Vector3(1, -1, -4), new Vector3(4, 3, -2));
  const line = new Box3(new Vector3(-2, -.42, -.25), new Vector3(2, -.4, .25));
  const gate = new Box3(new Vector3(-1.8, -.5, -.2), new Vector3(1.8, 3.5, .2));
  const position = (occupied: Box3[]) => new Vector3(...initialModelPosition({ ...doc, nodes: [] }, bounds, occupied));
  const centered = bounds.clone().translate(position([line]));
  expect(centered.min.y).toBe(-.5);
  expect(centered.getCenter(new Vector3()).x).toBe(0);
  const placed = bounds.clone().translate(position([line, gate]));
  expect(placed.intersectsBox(gate)).toBe(false);
  expect(placed.min.y).toBe(-.5);
  expect(placed.getCenter(new Vector3()).z).toBe(0);
});

it('reserves the player start and the footprint of a floating marker', () => {
  const bounds = new Box3(new Vector3(-.4, -.5, -.4), new Vector3(.4, .5, .4));
  const doc = { version: 1 as const, nodes: [], spawn: [0, 0] as [number, number] };
  const high = bounds.clone().translate(new Vector3(1.3, 4, 0));
  const [x, , z] = initialModelPosition(doc, bounds, [high], [0, 0]);
  expect(Math.hypot(x, z)).toBeCloseTo(1.3);
  expect(x).not.toBeCloseTo(1.3);
});

it('turns the outline with the cottage, including the roof but excluding hidden detail', () => {
  const root = new Group(), house = new Group();
  root.add(house);
  const wall = new Mesh(new BoxGeometry(8, 4, 3));
  wall.position.set(1, 2, 0);
  const far = new Mesh(new BoxGeometry(60, 60, 60));
  far.visible = false;
  house.add(wall, far);
  house.position.set(7, 0, -2);
  const roof = new Mesh(new BoxGeometry(3, 2, 8));
  roof.rotation.y = Math.PI / 2;
  roof.position.set(1, 5, 0);
  house.add(roof);
  for (const angle of [0, Math.PI / 6, -Math.PI / 4]) {
    house.rotation.y = angle;
    const { frame, box } = selectionBounds(root, [house]);
    expect(frame.equals(house.matrixWorld)).toBe(true);
    expect(box.getCenter(new Vector3()).distanceTo(new Vector3(1, 3, 0))).toBeLessThan(1e-10);
    const size = box.getSize(new Vector3());
    expect(size.x).toBeCloseTo(8.12);
    expect(size.y).toBeCloseTo(6.12);
    expect(size.z).toBeCloseTo(3.12);
  }
});

it('preserves six centimetres of clearance under non-uniform scale and groups selections in world space', () => {
  const root = new Group(), parent = new Group(), item = new Mesh(new BoxGeometry(4, 2, 1));
  root.add(parent);
  parent.add(item);
  parent.position.x = 10;
  parent.rotation.y = Math.PI / 2;
  item.scale.set(2, 1, 0.5);
  const { frame, box } = selectionBounds(root, [item]);
  const world = box.applyMatrix4(frame);
  expect(world.min.x).toBeCloseTo(9.69);
  expect(world.max.z).toBeCloseTo(4.06);
  const other = new Mesh(new BoxGeometry(1, 1, 1));
  root.add(other);
  const group = selectionBounds(root, [item, other]);
  expect(group.box.min.x).toBeCloseTo(-0.56);
  expect(group.box.max.x).toBeCloseTo(10.31);
  expect(selectionBounds(root, []).box.isEmpty()).toBe(true);
});

it('keeps the third pine out of a cottage and finds another row when the street is full', () => {
  const pine = new Box3(new Vector3(-.5, 0, -.5), new Vector3(.5, 2, .5));
  const taken = [new Box3(new Vector3(-5, -.5, -4), new Vector3(5, 4, 4))];
  const plant = () => {
    const pos = initialModelPosition({ version: 1, nodes: [] }, pine, taken);
    const next = pine.clone().translate(new Vector3(...pos));
    expect(taken.some(b => b.intersectsBox(next))).toBe(false);
    taken.push(next);
    return pos;
  };
  plant();
  plant();
  expect(plant()[2]).toBe(0);
  taken.push(new Box3(new Vector3(-20, -.5, -1), new Vector3(20, 5, 1)));
  expect(Math.abs(plant()[2])).toBeGreaterThan(1);
});
