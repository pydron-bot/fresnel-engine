import { it, expect } from 'vitest';
import { Box3, BoxGeometry, Matrix4, PlaneGeometry, Ray, Vector3 } from 'three';
import { snapSurface, SurfaceIndex, type SnapShape } from '../src/experimental/surfaceSnap';
import { stressWorld } from '../tools/editor/worldSamples';

const point = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const bounds = new Box3(point(-0.5, -0.5, -0.5), point(0.5, 0.5, 0.5));
function shape(owner: string, x = 0, y = 0, z = 0, w = 1, h = 1, d = 1): SnapShape {
  return { owner, matrix: new Matrix4().makeScale(w, h, d).setPosition(x, y, z), bounds };
}
function body(s: SnapShape) {
  return { id: s.owner!, world: s.matrix, shapes: [s] };
}
const floor = shape('slab', 0, -0.5, 0, 20, 1, 20);
const pier = shape('pier');
pier.geometry = new PlaneGeometry(20, 20);
pier.geometry.computeBoundingBox();
pier.bounds = pier.geometry.boundingBox!;
pier.matrix.makeRotationX(-Math.PI / 2).premultiply(new Matrix4().makeRotationZ(0.25));
const crate = body(shape('crate', 0, 5, 0));
it('touches a tilted triangle with the lowest corner upright or the whole foot leaning', () => {
  for (const lean of [true, false]) {
    const {
      poses: [p],
    } = snapSurface(new SurfaceIndex([pier]), { bodies: [crate], lean });
    const heights = [-1, 1].map((side) =>
      point(0.5 * side, -0.5, 0)
        .applyQuaternion(p.rotation)
        .add(p.position)
        .dot(p.normal),
    );
    expect(Math.min(...heights)).toBeCloseTo(0);
    expect(Math.max(...heights)).toBeCloseTo(lean ? 0 : Math.sin(0.25));
  }
});
it('keeps the original pivot and ignores both a child mesh and an excluded collider', () => {
  const child = shape('child', 0, 3, 0, 1, 2, 1);
  const group = { ...crate, shapes: [child] };
  const {
    poses: [p],
  } = snapSurface(new SurfaceIndex([child, shape('other', 0, 1), floor]), {
    bodies: [group],
    ignore: new Set(['other']),
  });
  expect(p.support).toBe('slab');
  expect(p.position.y).toBeCloseTo(3);
  expect(group.world.elements[13]).toBe(5);
});
it('samples a model surface, rotates a wall mount and combines with the grid on that face', () => {
  const wall = shape('wall', 0, 2, 0, 6, 4, 0.4);
  wall.geometry = new BoxGeometry();
  const ray = new Ray(point(0.37, 1.94, 5), point(0, 0, -1));
  const {
    poses: [p],
  } = snapSurface(new SurfaceIndex([wall]), { bodies: [crate], ray, grid: 0.25, lean: true });
  expect(p.position.x).toBeCloseTo(0.25);
  expect(p.position.y).toBeCloseTo(2);
  expect(p.position.z).toBeCloseTo(0.7);
  expect(point(0, 1, 0).applyQuaternion(p.rotation).z).toBeCloseTo(1);
});
it('returns local coordinates under a transformed parent', () => {
  const parent = new Matrix4().makeRotationY(0.9).setPosition(1, 2, 1);
  const {
    poses: [p],
  } = snapSurface(new SurfaceIndex([floor]), { bodies: [{ ...crate, parent }] });
  expect(p.position.applyMatrix4(parent).distanceTo(point(0, 0.5))).toBeLessThan(1e-6);
});
it('drops individual objects onto separate levels, or keeps their arrangement', () => {
  const bodies = [crate, body(shape('b', 4, 7))];
  const index = new SurfaceIndex([floor, shape('step', 4, 0.5)]);
  const ys = (together: boolean) => snapSurface(index, { bodies, together }).poses.map((p) => p.position.y);
  expect(ys(false)).toEqual([0.5, 1.5]);
  expect(ys(true)).toEqual([0.5, 2.5]);
});
it('joins edges and corners only within reach', () => {
  const index = new SurfaceIndex([floor, shape('fence', 1.06, 0.5, 0.07)]);
  const drop = (x: number, z: number) =>
    snapSurface(index, { bodies: [body(shape('a', x, 3, z))], edges: 0.1 }).poses[0];
  const joined = drop(0, 0);
  expect(joined.join).toBe('corner');
  expect(joined.position.x).toBeCloseTo(0.06);
  expect(joined.position.z).toBeCloseTo(0.07);
  expect(drop(0, 0.3).join).toBe('edge');
  expect(drop(-1, 0).join).toBe('face');
});
it('fails the entire selection when one placement misses, and never writes a partial answer', () => {
  const second = body(shape('b', 40, 3));
  expect(() => snapSurface(new SurfaceIndex([floor]), { bodies: [crate, second] })).toThrow(/No surface/);
  expect(crate.world.elements[13]).toBe(5);
});
it('bounds work and checks the deadline even within a hit mesh in a 256-tile stress world', () => {
  const world = stressWorld();
  expect(world.tiles.length).toBe(256);
  const all = world.tiles.flatMap((t) => t.nodes.map((n) => shape(n.id, ...n.position)));
  expect(all.length).toBeGreaterThan(10000);
  const terrain = { ...pier, geometry: new PlaneGeometry(20, 20, 64, 64), terrain: true };
  const index = new SurfaceIndex([...all, terrain]);
  const times = Array.from({ length: 15 }, () => snapSurface(index, { bodies: [crate], budgetMs: 100 }));
  expect(Math.max(...times.map((t) => t.checked))).toBeLessThan(32);
  expect(times.every((t) => t.ms <= 100)).toBe(true);
  let clock = 0;
  expect(() => snapSurface(index, { bodies: [crate], budgetMs: 4, clock: () => ++clock })).toThrow(/search limit/);
  console.info(
    '256 tiles',
    all.length,
    'objects · candidates',
    times[0].checked,
    '· median ms',
    times.map((t) => t.ms).sort((a, b) => a - b)[7],
  );
});
it('stops before the terrain when a closer deck covers it, regardless of input order', () => {
  const deck = shape('deck', 0, 2, 0);
  const terrain = { ...floor, terrain: true };
  for (const shapes of [[terrain, deck], [deck, terrain]]) {
    const result = snapSurface(new SurfaceIndex(shapes), { bodies: [crate] });
    expect(result.poses[0].support).toBe('deck');
    expect(result.checked).toBe(1);
  }
});
