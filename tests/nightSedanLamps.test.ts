import { expect, it } from 'vitest';
import { SedanLamps } from '../examples/night-drive/light/sedanLamps';
import { buildSedanBody } from '../examples/night-drive/vehicles/headstart/sedanDetails';
import type { PlaceLightSpec, Vec3d } from '../examples/night-drive/contract';

it('uses the two nearest canopy fixtures in local coordinates and clears them when leaving the lot', () => {
  const lamps = new SedanLamps();
  const [a, b] = lamps.pair;
  const origin: Vec3d = [9000000, 300, 7000000];
  const canopy = (x: number): PlaceLightSpec => ({
    position: [x, 3, 0],
    color: [0.9, 0.4, 0.2],
    candela: 40,
    range: 12,
    kind: 'canopy',
  });
  lamps.update(origin, 0.5, [], {
    origin: [origin[0] - 2, 300, origin[2]],
    lights: [canopy(9), canopy(1), canopy(10), canopy(5), canopy(15), { ...canopy(2), kind: 'sign' }],
  });
  expect(a.position.toArray()).toEqual([-1, 3, 0]);
  expect(b.matrixWorld.elements.slice(12, 15)).toEqual([3, 3, 0]);
  expect(a.intensity).toBe(20);
  expect(b.distance).toBe(12);
  const pole = { x: 2, y: 6, z: -3, cd: 120, r: 1, g: 0.85, b: 0.4 };
  lamps.update(origin, 0.25, [pole]);
  expect(a.position.toArray()).toEqual([2, 6, -3]);
  expect(a.intensity).toBe(30);
  expect(b.intensity).toBe(0);
  lamps.update(origin, 1, []);
  expect(a.intensity).toBe(0);
  expect(lamps.pair[0]).toBe(a);
  expect(lamps.pair[1]).toBe(b);
  expect(a.parent).toBeNull();
});

it.each([true, false])('keeps panel returns out of metallic paint without new buckets, phone %s', (phone) => {
  const spec = { detail: 2 as const, D: phone ? 2.85 : 2.38, gaps: !phone };
  function counts(darkEdges: boolean) {
    const { buckets } = buildSedanBody(undefined, { ...spec, darkEdges });
    const size = (mat?: string) =>
      buckets.reduce((n, b) => n + (!mat || b.mat === mat ? b.indices.length / 3 : 0), 0);
    return { buckets: buckets.length, all: size(), paint: size('paint'), dark: size('dark') };
  }
  const old = counts(false),
    current = counts(true);
  expect(current.buckets).toBe(old.buckets);
  expect(current.all).toBe(old.all);
  expect(current.dark).toBeGreaterThan(old.dark);
  expect(current.paint).toBeLessThan(old.paint);
});
