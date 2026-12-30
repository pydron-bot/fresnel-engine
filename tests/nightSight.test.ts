import { describe, expect, it } from 'vitest';
import { Matrix4 } from 'three/webgpu';
import { BODY_REACH, cameraInside, chooseBodies, type BodyWish } from '../examples/night-drive/light/bodyChoice';
import { wheelTurn } from '../examples/night-drive/vehicles/wheelTurn';
import { firstFrom, mostInSight, TREE_CHANGE, TREE_SIDE, TREE_SIGHT } from '../examples/night-drive/world/sight';

const wish = (dist: number, kind = 0): BodyWish => ({ dist, kind, far: false, matrix: new Matrix4() });

describe('night drive: vehicles close by', () => {
  it('gives the nearest a body, however many there are of its kind', () => {
    for (const reach of [BODY_REACH.phone, BODY_REACH.high]) {
      const all = Array.from({ length: 60 }, (_, i) => wish(300 - i * 5));
      const list = [...all];
      chooseBodies(list, reach, 1);
      expect(list.length).toBe(reach.nearPerKind + reach.farPerKind);
      expect(list[0].dist).toBe(5);
      expect(list[0].far).toBe(false);
      const left = all.filter((w) => !list.includes(w));
      expect(Math.min(...left.map((w) => w.dist))).toBeGreaterThan(Math.max(...list.map((w) => w.dist)));
      expect(list.filter((w) => !w.far).length).toBeLessThanOrEqual(reach.nearPerKind);
      expect(list.filter((w) => w.far).length).toBeLessThanOrEqual(reach.farPerKind);
    }
  });

  it('uses the plain body farther off, and none beyond its reach', () => {
    const list = [wish(400), wish(200), wish(20, 1), wish(0.5)];
    chooseBodies(list, BODY_REACH.phone, 2);
    expect(list.map((w) => [w.dist, w.far])).toEqual([[0.5, false], [20, false], [200, true]]);
  });

  it('leaves a truck out only when the camera is inside it', () => {
    const truck = { center: [0, 2, -5], halfExtents: [1.3, 2, 9] };
    expect(cameraInside({ x: 0, y: 2.5, z: -8 }, truck)).toBe(true);
    expect(cameraInside({ x: 3.66, y: 2.5, z: -8 }, truck)).toBe(false);
    expect(cameraInside({ x: 0, y: 2.5, z: -15 }, truck)).toBe(false);
  });
});

describe('night drive: steering wheel', () => {
  it('turns clockwise for the driver on a turn to the right', () => {
    // The driver looks along +Z with +X on the left: the top of the wheel must go to the right, to -X.
    const topX = (steer: number): number => -Math.sin(wheelTurn(steer));
    expect(topX(0.4)).toBeLessThan(0);
    expect(topX(-0.4)).toBeGreaterThan(0);
  });
});

describe('night drive: how far the scenery is seen', () => {
  const records = Array.from({ length: 200 }, (_, i) => ({ s: i * 10 + (i > 100 ? 500 : 0) }));

  it('finds the first one in sight', () => {
    expect(firstFrom(records, -5)).toBe(0);
    expect(firstFrom(records, 95)).toBe(10);
    expect(firstFrom(records, 100)).toBe(10);
    expect(firstFrom(records, 1e6)).toBe(200);
  });

  it('has room for everything in sight, wherever one stands', () => {
    const sight = { reach: 130, from: 0 };
    const most = mostInSight(records, sight);
    for (let s = -50; s < 2600; s += 3) {
      expect(records.filter((r) => Math.abs(r.s - s) <= sight.reach).length).toBeLessThanOrEqual(most);
    }
    expect(most).toBe(27);
    expect(mostInSight([], sight)).toBe(0);
  });

  it('lets the two models of a tree overlap where they change places', () => {
    for (const { near, reach } of Object.values(TREE_SIGHT)) {
      expect(reach).toBeGreaterThanOrEqual(900);
      if (near) expect(near - TREE_CHANGE - TREE_SIDE).toBeGreaterThan(0);
    }
  });
});
