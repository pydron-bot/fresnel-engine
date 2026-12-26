/** Placing on surfaces as people do: hills, planks, piles, things on their side, and a slow device. */
import { describe, expect, it } from 'vitest';
import { Box3, BoxGeometry, Euler, Matrix4, PlaneGeometry, Quaternion, Ray, Vector3 } from 'three';
import { SlowSurface, snapSurface, SurfaceIndex, type SnapShape } from '../tools/editor/surfaceSnap';
import { placement } from '../tools/editor/surfacePlacement';
import { stressWorld } from '../tools/editor/worldSamples';
import { WorldView } from '../tools/editor/worldView';
import { box } from '../src/experimental/scene';

const at = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const unit = new Box3(at(-0.5, -0.5, -0.5), at(0.5, 0.5, 0.5));
type Size = [number, number, number];
/** A box by its middle: a collider, or a closed mesh. */
function shape(owner: string, middle: Size, size: Size = [1, 1, 1], mesh = false, turn = new Euler()): SnapShape {
  const matrix = new Matrix4().compose(at(...middle), new Quaternion().setFromEuler(turn), at(...size));
  return { owner, matrix, bounds: unit, ...(mesh && { geometry: new BoxGeometry() }) };
}
/** Its own size is in the shape. Its place and rotation are the object's. */
function body(id: string, middle: Size, size: Size = [1, 1, 1], turn = new Euler()) {
  const world = new Matrix4().compose(at(...middle), new Quaternion().setFromEuler(turn), at(1, 1, 1));
  return { id, world, shapes: [{ ...shape(id, middle, size, false, turn), owner: id }] };
}
/** Level ground without an underside. */
function ground(y: number, tilt = 0, terrain = true): SnapShape {
  const geometry = new PlaneGeometry(80, 80, 8, 8);
  geometry.computeBoundingBox();
  const matrix = new Matrix4().makeTranslation(0, y, 0).multiply(new Matrix4().makeRotationFromEuler(new Euler(-Math.PI / 2, tilt, 0)));
  return { owner: terrain ? undefined : 'sheet', geometry, bounds: geometry.boundingBox!, matrix, terrain };
}
const down = (x: number, z: number, y = 50) => new Ray(at(x, y, z), at(0, -1, 0));
const heights = (r: ReturnType<typeof snapSurface>) => r.poses.map((p) => +p.position.y.toFixed(4));

function hills(count = 1) {
  const world = stressWorld(3);
  const tile = world.tiles.find((t) => t.x === 0 && t.z === 0)!;
  const ids = Array.from({ length: count }, (_, i) => {
    const n = box('new' + i);
    n.position = [((i % 10) - 5) * 3.6, 30, (Math.floor(i / 10) - 2) * 3.6];
    tile.nodes.push(n);
    return n.id;
  });
  const view = new WorldView({ has: () => false } as never);
  for (const t of world.tiles) view.show(t);
  view.root.updateMatrixWorld(true);
  return placement(view.surfaceItems(), view.terrainMeshes(), ids);
}

describe('A slow device', () => {
  it('places forty objects by counted work, whatever the clock says', () => {
    const { index, bodies } = hills(40);
    let clock = 0;
    const slow = () => (clock += 1000);
    expect(snapSurface(index, { bodies, clock: slow }).poses).toHaveLength(40);
    expect(snapSurface(index, { bodies, clock: slow, ray: down(0, 0) }).poses).toHaveLength(40);
    expect(() => snapSurface(index, { bodies, clock: slow, budgetMs: 250 })).toThrow(SlowSurface);
  });
  it('still ends a search that is too large', () => {
    const geometry = new PlaneGeometry(1, 1);
    geometry.setIndex(new Array(3 * 128 * 5000).fill(0));
    geometry.computeBoundingBox();
    const huge = { ...ground(0), geometry, bounds: geometry.boundingBox! };
    expect(() => snapSurface(new SurfaceIndex([huge]), { bodies: [body('a', [0, 3, 0])] })).toThrow(/simpler surface/);
  });
});

describe('The grid', () => {
  it.each([0.25, 0.5, 1])('places on hills right across the border of two tiles, step %d', (grid) => {
    const { index, bodies } = hills();
    for (let i = 0; i < 400; i++) {
      // The border is at x = 20.
      const ray = down(20 + ((i % 11) - 5) / 100, -18 + (36 * i) / 400, 60);
      const { position } = snapSurface(index, { bodies, ray, grid }).poses[0];
      expect(Math.abs(position.x / grid - Math.round(position.x / grid))).toBeLessThan(1e-6);
      expect(Math.abs(position.z / grid - Math.round(position.z / grid))).toBeLessThan(1e-6);
    }
  });
  it.each([0.25, 0.5, 1])('places on a deck of planks, step %d', (grid) => {
    const planks = Array.from({ length: 30 }, (_, i) => shape('plank' + i, [i * 0.3, 1, 0], [0.3, 0.1, 4], true));
    const index = new SurfaceIndex([...planks, ground(0)]);
    for (let i = 0; i < 400; i++) {
      const p = snapSurface(index, { bodies: [body('a', [0, 5, 0])], ray: down(0.2 + i * 0.02, 0.1), grid }).poses[0];
      expect(p.position.y).toBeCloseTo(1.55);
      expect(p.support).toMatch(/plank/);
    }
  });
  it('keeps the point itself where nothing is at the grid point', () => {
    const index = new SurfaceIndex([shape('post', [0.4, 1, 0.4], [0.2, 2, 0.2], true)]);
    const p = snapSurface(index, { bodies: [body('a', [0, 5, 0])], ray: down(0.41, 0.42), grid: 1 }).poses[0];
    expect([p.position.x, p.position.y, p.position.z].map((v) => +v.toFixed(3))).toEqual([0.41, 2.5, 0.42]);
  });
});

describe('Drop from anywhere', () => {
  const slab = (mesh: boolean) => shape('slab', [0, 2, 0], [6, 1, 6], mesh);
  it.each([true, false])('puts an object that is a little inside a deck on top of it (mesh: %s)', (mesh) => {
    const index = new SurfaceIndex([slab(mesh), ground(0)]);
    for (const y of [2.9, 2.4, 2.1, 1.6]) {
      const r = snapSurface(index, { bodies: [body('crate', [0, y, 0])] });
      expect(heights(r)).toEqual([3]);
      expect(r.poses[0].support).toBe('slab');
      expect(r.poses[0].normal.y).toBeCloseTo(1);
    }
    // Below the deck, the ground is what is under it.
    expect(heights(snapSurface(index, { bodies: [body('crate', [0, 0.8, 0])] }))).toEqual([0.5]);
  });
  it('brings up what was left under raised ground, but not what stands in a cellar', () => {
    expect(heights(snapSurface(new SurfaceIndex([ground(2)]), { bodies: [body('a', [0, 1, 0])] }))).toEqual([2.5]);
    const floor = shape('floor', [0, -3, 0], [6, 0.2, 6], true);
    expect(heights(snapSurface(new SurfaceIndex([ground(2), floor]), { bodies: [body('a', [0, 1, 0])] }))).toEqual([2.5]);
    const ceiling = shape('ceiling', [0, 1.8, 0], [6, 0.2, 6], true);
    expect(heights(snapSurface(new SurfaceIndex([ground(2), floor, ceiling]), { bodies: [body('a', [0, 0, 0])] }))).toEqual([-2.4]);
    expect(heights(snapSurface(new SurfaceIndex([]), { bodies: [body('a', [0, -4, 0])], floor: -0.5 }))).toEqual([0]);
  });
  it('leaves boxes that touch from inside in one go', () => {
    const index = new SurfaceIndex([shape('a', [0, 0.5, 0], [4, 1, 4], true), shape('b', [0, 1.5, 0], [4, 1, 4], true)]);
    expect(heights(snapSurface(index, { bodies: [body('c', [0, 0.2, 0], [0.2, 0.2, 0.2])] }))).toEqual([2.1]);
  });
  it('sees a sheet from behind only when it has two sides', () => {
    const sheet = { ...ground(1, 0, false), matrix: new Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 1, 0) };
    const drop = (double: boolean) => heights(snapSurface(new SurfaceIndex([{ ...sheet, double }, ground(0)]), { bodies: [body('a', [0, 5, 0])] }));
    expect(drop(true)).toEqual([1.5]);
    expect(drop(false)).toEqual([0.5]);
  });
});

describe('Several objects', () => {
  it('keeps a pile a pile, in any order of selection, and gives the poses in that order', () => {
    const pile = [5, 3, 4].map((y) => body('at' + y, [0, y, 0]));
    const index = new SurfaceIndex([ground(0)]);
    for (const together of [false, true]) {
      const { poses } = snapSurface(index, { bodies: together ? [pile[1], pile[2], pile[0]] : pile, together });
      expect(Object.fromEntries(poses.map((p) => [p.id, +p.position.y.toFixed(4)]))).toEqual({ at3: 0.5, at4: 1.5, at5: 2.5 });
    }
    expect(snapSurface(index, { bodies: pile }).poses.map((p) => p.id)).toEqual(['at5', 'at3', 'at4']);
    const dragged = heights(snapSurface(index, { bodies: pile, ray: down(4, 0) }));
    expect(dragged[0]).toBe(0.5);
    expect([...dragged].sort()).toEqual([0.5, 1.5, 2.5]);
  });
  it('takes each up its own step or slope in a drag', () => {
    const terrace = shape('terrace', [6, 2, 0], [6, 4, 6], true);
    const two = [body('a', [0, 0.5, 9]), body('b', [6, 0.5, 9])];
    const r = snapSurface(new SurfaceIndex([ground(0), terrace]), { bodies: two, ray: down(0, 0) });
    expect(heights(r)).toEqual([0.5, 4.5]);
    const slope = ground(0, -Math.atan(0.4));
    const four = [0, 6, 12, 18].map((x) => body('o' + x, [x, 0.5, 9]));
    for (const p of snapSurface(new SurfaceIndex([slope]), { bodies: four, ray: down(0, 0) }).poses) {
      expect(p.position.x).toBeCloseTo(Number(p.id.slice(1)));
      expect(Math.abs(p.point.y)).toBeCloseTo(0.4 * p.position.x);
    }
  });
});

describe('Rotation', () => {
  const log = (y: number, turn = new Euler(0, 0, Math.PI / 2)) => body('log', [0, y, 0], [0.4, 3, 0.4], turn);
  const upAfter = (r: ReturnType<typeof snapSurface>) => at(0, 1, 0).applyQuaternion(r.poses[0].rotation);
  it('keeps a log on its side and a ramp a ramp', () => {
    const index = new SurfaceIndex([ground(0)]);
    for (const lean of [false, true]) {
      const r = snapSurface(index, { bodies: [log(3)], lean });
      expect(Math.abs(upAfter(r).x)).toBeCloseTo(1);
      expect(heights(r)).toEqual([0.2]);
      const ramp = snapSurface(index, { bodies: [body('ramp', [0, 3, 0], [4, 0.1, 1], new Euler(0, 0, 0.4))], lean });
      expect(upAfter(ramp).y).toBeCloseTo(Math.cos(0.4));
    }
  });
  it('leans from the surface it was on to the next: slope, wall and back to level ground', () => {
    const slope = ground(0, 0.3);
    const wall = shape('wall', [0, 5, -3], [10, 10, 1], true);
    const flat = shape('flat', [0, 30, 0], [10, 1, 10], true);
    const index = new SurfaceIndex([slope, wall, flat]);
    const lamp = (pose?: { position: Vector3; rotation: Quaternion }) =>
      pose ? body('lamp', pose.position.toArray(), [0.4, 1, 0.4], new Euler().setFromQuaternion(pose.rotation)) : body('lamp', [0, 6, 0], [0.4, 1, 0.4]);
    const onWall = snapSurface(index, { bodies: [lamp()], ray: new Ray(at(0, 6, 5), at(0, 0, -1)), lean: true });
    expect(upAfter(onWall).z).toBeCloseTo(1);
    const onSlope = snapSurface(index, { bodies: [lamp(onWall.poses[0])], ray: new Ray(at(0, 8, 0), at(0, -1, 0)), lean: true });
    expect(upAfter(onSlope).dot(onSlope.poses[0].normal)).toBeCloseTo(1);
    const onFlat = snapSurface(index, { bodies: [lamp(onSlope.poses[0])], ray: down(0, 0), lean: true });
    expect(upAfter(onFlat).y).toBeCloseTo(1);
    // A log lies along a slope.
    const lying = snapSurface(new SurfaceIndex([slope]), { bodies: [log(5)], lean: true });
    expect(Math.abs(upAfter(lying).dot(lying.poses[0].normal))).toBeCloseTo(0);
    expect(Math.abs(upAfter(lying).x)).toBeGreaterThan(0.9);
  });
});

it('moves under a roof with the arrow keys, and up onto what is in the way', () => {
  const index = new SurfaceIndex([ground(0), shape('roof', [0, 5, 0], [10, 0.2, 10], true), shape('step', [3, 0.25, 0], [1, 0.5, 1], true)]);
  const go = (x: number) => snapSurface(index, { bodies: [body('a', [0, 0.5, 0])], shift: at(x, 0, 0) });
  expect(heights(go(0.25))).toEqual([0.5]);
  expect(go(0.25).poses[0].position.x).toBeCloseTo(0.25);
  expect(heights(go(3))).toEqual([1]);
});
