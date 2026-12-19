import * as T from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { CollisionWorld } from 'fresnel-engine';
import { BAY_LAND_BOUNDS, BAY_PLAYER_START, BAY_ROAD_RECT, createTraffic } from '../examples/bay/traffic';
import { district } from '../examples/bay/district';
import { collisionScene } from '../src/experimental/hierarchy';

function stepMany(
  traffic: ReturnType<typeof createTraffic>,
  world: CollisionWorld,
  seconds: number,
  drive: boolean,
  throttle: number,
  steer: number,
  wet: number,
  dt = 1 / 60,
): void {
  const n = Math.round(seconds / dt);
  for (let i = 0; i < n; i++) {
    traffic.update(dt, drive, throttle, steer, wet, world);
  }
}

describe('bay traffic', () => {
  it('spawns player sports coupe at the expected parked pose', () => {
    const scene = new T.Scene();
    const world = new CollisionWorld();
    const traffic = createTraffic(scene, false);

    expect(traffic.x).toBeCloseTo(BAY_PLAYER_START.x, 5);
    expect(traffic.z).toBeCloseTo(BAY_PLAYER_START.z, 5);
    expect(traffic.yaw).toBeCloseTo(BAY_PLAYER_START.yaw, 5);
    expect(traffic.speed).toBeCloseTo(0, 5);

    stepMany(traffic, world, 0.5, false, 1, 1, 0);
    expect(traffic.x).toBeCloseTo(BAY_PLAYER_START.x, 4);
    expect(traffic.z).toBeCloseTo(BAY_PLAYER_START.z, 4);
    expect(traffic.yaw).toBeCloseTo(BAY_PLAYER_START.yaw, 4);
    expect(traffic.speed).toBeCloseTo(0, 4);

    traffic.dispose();
    expect(scene.children.length).toBe(0);
  });

  it('drives forward along +X from yaw = PI/2 and turns right with positive steer', () => {
    const scene = new T.Scene();
    const world = new CollisionWorld();
    const traffic = createTraffic(scene, true);

    stepMany(traffic, world, 1.0, true, 1, 0, 0);
    expect(traffic.x).toBeGreaterThan(BAY_PLAYER_START.x + 5);
    expect(Math.abs(traffic.z - BAY_PLAYER_START.z)).toBeLessThan(0.5);
    expect(traffic.speed).toBeGreaterThan(8);

    const yawBeforeTurn = traffic.yaw;
    stepMany(traffic, world, 0.6, true, 1, 1, 0);
    expect(traffic.yaw).toBeGreaterThan(yawBeforeTurn + 0.15);
    expect(traffic.z).toBeGreaterThan(BAY_PLAYER_START.z + 0.3);

    traffic.dispose();
  });

  it('reduces acceleration and speed on wet roads', () => {
    const dryScene = new T.Scene();
    const wetScene = new T.Scene();
    const world = new CollisionWorld();
    const dry = createTraffic(dryScene, true);
    const wet = createTraffic(wetScene, true);

    stepMany(dry, world, 1.5, true, 1, 0, 0);
    stepMany(wet, world, 1.5, true, 1, 0, 1);

    expect(dry.speed).toBeGreaterThan(wet.speed);
    expect(dry.x).toBeGreaterThan(wet.x);

    dry.dispose();
    wet.dispose();
  });

  it('resolves static CollisionWorld walls without tunneling', () => {
    const scene = new T.Scene();
    const world = new CollisionWorld();
    world.addBox('test-wall', 6, -5, 8, 5, 'solid', 4);
    const traffic = createTraffic(scene, true);

    stepMany(traffic, world, 3.0, true, 1, 0, 0);
    expect(traffic.x).toBeLessThan(6.0);

    traffic.dispose();
  });

  it('keeps the player inside bay land bounds', () => {
    const scene = new T.Scene();
    const world = new CollisionWorld();
    const traffic = createTraffic(scene, true);

    stepMany(traffic, world, 12.0, true, 1, 0, 0);
    expect(traffic.x).toBeLessThanOrEqual(BAY_LAND_BOUNDS.maxX);
    expect(traffic.x).toBeGreaterThanOrEqual(BAY_LAND_BOUNDS.minX);
    expect(traffic.z).toBeLessThanOrEqual(BAY_LAND_BOUNDS.maxZ);
    expect(traffic.z).toBeGreaterThanOrEqual(BAY_LAND_BOUNDS.minZ);

    traffic.dispose();
  });

  it('runs fewer traffic cars on phone tier and prevents stacking', () => {
    const desktopScene = new T.Scene();
    const phoneScene = new T.Scene();
    const world = new CollisionWorld();
    const desktop = createTraffic(desktopScene, false);
    const phone = createTraffic(phoneScene, true);

    const desktopRoot = desktopScene.getObjectByName('bay-traffic') as T.Group;
    const phoneRoot = phoneScene.getObjectByName('bay-traffic') as T.Group;
    expect(desktopRoot.children.length).toBe(11);
    expect(phoneRoot.children.length).toBe(7);

    const startPositions = desktopRoot.children.map((c) => c.position.clone());
    stepMany(desktop, world, 4.0, false, 0, 0, 0);

    let movedCount = 0;
    for (let i = 1; i < desktopRoot.children.length; i++) {
      const p = desktopRoot.children[i].position;
      expect(p.x).toBeGreaterThanOrEqual(BAY_LAND_BOUNDS.minX);
      expect(p.x).toBeLessThanOrEqual(BAY_LAND_BOUNDS.maxX);
      expect(p.z).toBeGreaterThanOrEqual(BAY_LAND_BOUNDS.minZ);
      expect(p.z).toBeLessThanOrEqual(BAY_LAND_BOUNDS.maxZ);
      if (p.distanceTo(startPositions[i]) > 2.0) movedCount++;
    }
    expect(movedCount).toBeGreaterThanOrEqual(4);

    for (let i = 0; i < desktopRoot.children.length; i++) {
      for (let j = i + 1; j < desktopRoot.children.length; j++) {
        const a = desktopRoot.children[i].position;
        const b = desktopRoot.children[j].position;
        const dist = Math.hypot(a.x - b.x, a.z - b.z);
        expect(dist).toBeGreaterThan(1.5);
      }
    }

    desktop.dispose();
    phone.dispose();
  });

  it('ignores non-positive dt and calls after dispose', () => {
    const scene = new T.Scene();
    const world = new CollisionWorld();
    const traffic = createTraffic(scene, true);

    traffic.update(0, true, 1, 0, 0, world);
    traffic.update(-0.1, true, 1, 0, 0, world);
    traffic.update(Number.NaN, true, 1, 0, 0, world);
    expect(traffic.x).toBeCloseTo(BAY_PLAYER_START.x, 5);
    expect(traffic.z).toBeCloseTo(BAY_PLAYER_START.z, 5);

    traffic.dispose();
    const xAfter = traffic.x;
    traffic.update(1 / 60, true, 1, 0.5, 0, world);
    expect(traffic.x).toBeCloseTo(xAfter, 5);
  });
});

/** Distance from a point to the perimeter of the road centerline rectangle. */
function distanceToRoadPerimeter(x: number, z: number): number {
  const { minX, maxX, minZ, maxZ } = BAY_ROAD_RECT;
  if (x >= minX && x <= maxX && z >= minZ && z <= maxZ) {
    return Math.min(x - minX, maxX - x, z - minZ, maxZ - z);
  }
  return Math.hypot(Math.max(minX - x, 0, x - maxX), Math.max(minZ - z, 0, z - maxZ));
}

interface FleetReport {
  readonly cars: number;
  readonly worstDistance: number;
  readonly minWindowTravel: number;
  readonly playerMaxDistance: number;
}

/**
 * Runs the real district colliders for 60 s and measures every autonomous car through its actual
 * scene-graph world position (child 0 of `bay-traffic` is the player).
 */
function runFleet(
  phone: boolean,
  player: (t: number) => { drive: boolean; throttle: number; steer: number },
): FleetReport {
  const scene = new T.Scene();
  const world = collisionScene(district()).world;
  const traffic = createTraffic(scene, phone);
  const root = scene.getObjectByName('bay-traffic') as T.Group;
  const dt = 1 / 60;
  const windowSteps = 15 * 60;
  const pos = new T.Vector3();
  const cars = root.children.slice(1);
  const last = cars.map(() => new T.Vector3());
  const windowTravel = cars.map(() => 0);
  let worstDistance = 0;
  let minWindowTravel = Infinity;
  let playerMaxDistance = 0;

  root.updateMatrixWorld(true);
  cars.forEach((c, i) => c.getWorldPosition(last[i]));

  try {
    for (let step = 1; step <= 60 * 60; step++) {
      const cmd = player(step * dt);
      traffic.update(dt, cmd.drive, cmd.throttle, cmd.steer, 0.4, world);
      root.updateMatrixWorld(true);
      for (let i = 0; i < cars.length; i++) {
        cars[i].getWorldPosition(pos);
        worstDistance = Math.max(worstDistance, distanceToRoadPerimeter(pos.x, pos.z));
        windowTravel[i] += Math.hypot(pos.x - last[i].x, pos.z - last[i].z);
        last[i].copy(pos);
      }
      playerMaxDistance = Math.max(playerMaxDistance, distanceToRoadPerimeter(traffic.x, traffic.z));
      if (step % windowSteps === 0) {
        for (const travel of windowTravel) minWindowTravel = Math.min(minWindowTravel, travel);
        windowTravel.fill(0);
      }
    }
  } finally {
    traffic.dispose();
  }
  return { cars: cars.length, worstDistance, minWindowTravel, playerMaxDistance };
}

describe('bay autonomous traffic on the real district', () => {
  for (const phone of [true, false]) {
    it(`keeps every autonomous car on the road and moving for 60 s (${phone ? 'phone' : 'high'})`, () => {
      const report = runFleet(phone, () => ({ drive: false, throttle: 0, steer: 0 }));
      expect(report.cars).toBe(phone ? 6 : 10);
      expect(report.worstDistance).toBeLessThanOrEqual(3);
      // Every car covers at least 10 m in each 15 s window (never parked or stuck).
      expect(report.minWindowTravel).toBeGreaterThan(10);
    }, 60_000);
  }

  it('lets the player leave the road while autonomous cars stay on it', () => {
    const report = runFleet(false, (t) =>
      t < 0.5
        ? { drive: true, throttle: 1, steer: 0 }
        : t < 1.7
          ? { drive: true, throttle: 0.6, steer: 1 }
          : { drive: true, throttle: 0.5, steer: 0 },
    );
    expect(report.playerMaxDistance).toBeGreaterThan(3);
    expect(report.worstDistance).toBeLessThanOrEqual(3);
  }, 60_000);
});

it('keeps visual suspension displacement bounded through acceleration and turning', () => {
  const scene = new T.Scene(),
    world = new CollisionWorld();
  const traffic = createTraffic(scene, false);
  let maxHeight = 0;
  for (let i = 0; i < 600; i++) {
    traffic.update(1 / 60, true, i < 250 ? 1 : 0, i > 120 ? 0.4 : 0, 0.3, world);
    for (const car of scene.getObjectByName('bay-traffic')!.children)
      maxHeight = Math.max(maxHeight, Math.abs(car.children[0].position.y));
  }
  traffic.dispose();
  expect(maxHeight).toBeLessThan(0.4);
});
