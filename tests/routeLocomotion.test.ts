import { afterAll, describe, expect, it } from 'vitest';
import { Group, Mesh, Scene, Vector3, Raycaster } from 'three/webgpu';
import {
  buildHumanoid,
  buildHumanoidRig,
  createRouteLocomotion,
  type WalkingRoute,
} from '../src/kits/characters/index';
import { createTrail, trailHeight } from '../examples/bay/trail';
import { addCharacterDetail } from '../examples/bay/characterDetail';

const asset = buildHumanoid('Tester', { palette: {} });
afterAll(() => asset.parts.forEach(({ geometry }) => geometry.dispose()));

function character() {
  const rig = buildHumanoidRig(asset.dims);
  const actor = new Group(),
    scene = new Scene();
  actor.add(rig.root);
  scene.add(actor);
  return { scene, actor, rig };
}

function route(overrides: Partial<WalkingRoute> = {}) {
  const { actor, rig } = character();
  const run = createRouteLocomotion(actor, rig, asset, {
    points: [
      { x: 0, z: 0 },
      { x: 0, z: 3 },
      { x: 2, z: 5 },
      { x: 5, z: 5 },
    ],
    heightAt: (x, z) => 0.08 * x + 0.07 * z,
    ...overrides,
  });
  return { actor, rig, run };
}

describe('Character route locomotion', () => {
  it('starts from rest, turns into the next segment, then brakes with both feet down', () => {
    const { run, actor } = route();
    const { duration } = run.report();
    expect(run.report()).toMatchObject({
      speed: 0,
      distance: 0,
      leftPlanted: true,
      rightPlanted: true,
      done: false,
    });
    run.update(0.4);
    expect(run.report().speed).toBeGreaterThan(0);
    expect(run.report().speed).toBeLessThan(1);
    run.update(duration / 2 - 0.4);
    expect(run.report().speed).toBeCloseTo(1, 7);
    expect(actor.rotation.y).toBeGreaterThan(0.4);
    expect(actor.rotation.y).toBeLessThan(1.3);
    run.update(duration / 2 - 0.4);
    expect(run.report().speed).toBeLessThan(1);
    run.update(1);
    expect(run.report()).toMatchObject({
      elapsed: duration,
      speed: 0,
      leftPlanted: true,
      rightPlanted: true,
      done: true,
    });
    expect(actor.position.x).toBeCloseTo(5);
    expect(actor.position.z).toBeCloseTo(5);
    expect(actor.rotation.y).toBeCloseTo(Math.PI / 2, 3);
    run.dispose();
  });

  it('aligns resting soles to the plane and holds the stance foot during weight transfer', () => {
    const slope = (x: number, z: number) => 0.1 * x + 0.15 * z;
    const { run, rig } = route({
      points: [
        { x: 0, z: 0 },
        { x: 0, z: 4.5 },
      ],
      heightAt: slope,
    });
    const leg = rig.bones.footL;
    const sole = () => leg.localToWorld(new Vector3(0, -asset.dims.ankle, 0));
    const normal = new Vector3(-0.1, 1, -0.15).normalize();
    const first = sole();
    expect(first.y).toBeCloseTo(slope(first.x, first.z), 6);
    run.update(0.36);
    const bottom = sole();
    const axis = leg.localToWorld(new Vector3(0, 1 - asset.dims.ankle, 0)).sub(bottom);
    expect(axis.distanceTo(normal)).toBeLessThan(1e-6);
    expect(bottom.distanceTo(first)).toBeLessThan(1e-6);
    run.dispose();
  });

  it('uses absolute contact times after dropped frames', () => {
    const a = route(),
      b = route();
    for (const dt of [NaN, -1, Infinity, 0]) a.run.update(dt);
    expect(a.run.report().elapsed).toBe(0);
    a.run.update(4.18);
    for (let i = 0; i < 418; i++) b.run.update(0.01);
    expect(a.run.report().distance).toBeCloseTo(b.run.report().distance, 7);
    for (const key of ['head', 'handL', 'footL', 'footR'] as const) {
      const point = a.rig.bones[key].getWorldPosition(new Vector3());
      expect(b.rig.bones[key].getWorldPosition(new Vector3()).distanceTo(point)).toBeLessThan(1e-5);
    }
    const stale = a.run.report();
    a.run.dispose();
    a.run.dispose();
    a.run.update(1);
    expect(a.run.report()).toEqual(stale);
    b.run.dispose();
  });

  it('never accumulates the anticipatory turn when a frame skips one exact stride', () => {
    const a = route(),
      b = route();
    const dt = a.run.report().duration / 11; // This route spans 20 steps plus two end phases.
    a.run.update(3.2);
    a.run.update(dt);
    b.run.update(3.2 + dt);
    for (const key of ['chest', 'head', 'footL', 'footR'] as const) {
      expect(a.rig.bones[key].quaternion.angleTo(b.rig.bones[key].quaternion)).toBeLessThan(0.001);
    }
    a.run.dispose();
    b.run.dispose();
  });

  it('refuses invalid geometry, unsafe steps and unsupported feet before posing', () => {
    expect(() => route({ speed: 0 })).toThrow();
    expect(() => route({ points: [{ x: 0, z: 0 }] })).toThrow();
    expect(() =>
      route({
        points: [
          { x: 1, z: 0 },
          { x: 1, z: 0 },
        ],
      }),
    ).toThrow();
    expect(() => route({ heightAt: () => NaN })).toThrow();
    expect(() => route({ heightAt: (_, z) => (z > 1 ? 1 : 0) })).toThrow();
    expect(() => route({ heightAt: (_, z) => 2 * z })).toThrow();
  });
});

describe('Bay trail', () => {
  it('matches the visible geometry at the stairs, turn, ramp and flagstones', () => {
    const { scene, actor, rig } = character();
    const trail = createTrail(scene, actor, rig, asset, false);
    const deck = scene.getObjectByName('Bay · Tidewalk')!;
    scene.updateMatrixWorld(true);
    const ray = new Raycaster();
    for (const [x, z] of [
      [36.19, -4.45],
      [37.37, -4.45],
      [38.27, -4.45],
      [41.04, -5.42],
      [44.55, -6.25],
      [46.89, -6.25],
    ]) {
      ray.set(new Vector3(x, 2, z), new Vector3(0, -1, 0));
      const hit = ray.intersectObject(deck)[0];
      expect(hit.point.y).toBeCloseTo(trailHeight(x, z), 3);
    }
    trail.dispose();
    trail.dispose();
    expect(scene.children).toEqual([actor]);
  });

  it('clears each riser at 120 Hz with a planted shoe and bounded vertical speed', () => {
    const { scene, actor, rig } = character();
    const cleanup = addCharacterDetail(rig, true);
    const trail = createTrail(scene, actor, rig, asset, true);
    const shoes = ['footL', 'footR'].map((name) => actor.getObjectByName('BayAthlete_' + name) as Mesh);
    const pos = new Vector3(),
      phases = new Set<string>();
    let floor = Infinity,
      air = 0,
      peak = 0,
      previous = 0;
    for (let i = 0; i <= Math.ceil(trail.report().duration * 120); i++) {
      if (i) trail.update(1 / 120);
      actor.updateMatrixWorld(true);
      phases.add(trail.report().phase);
      const hips = rig.bones.hips.getWorldPosition(pos).y;
      if (i) peak = Math.max(peak, Math.abs(hips - previous) * 120);
      previous = hips;
      let bottom = Infinity;
      for (const shoe of shoes) {
        const vertices = shoe.geometry.getAttribute('position');
        for (let j = 0; j < vertices.count; j++) {
          pos.fromBufferAttribute(vertices, j).applyMatrix4(shoe.matrixWorld);
          bottom = Math.min(bottom, pos.y - trailHeight(pos.x, pos.z));
        }
      }
      floor = Math.min(floor, bottom);
      air = Math.max(air, bottom);
    }
    expect([...phases]).toEqual(['Walk', 'Stairs', 'Turn', 'Ramp', 'Flagstones', 'Finish', 'Standing']);
    expect(peak).toBeLessThan(0.65);
    expect(floor).toBeGreaterThan(-0.002);
    expect(air).toBeLessThan(0.005);
    expect(trail.report()).toMatchObject({ done: true, leftPlanted: true, rightPlanted: true });
    trail.dispose();
    cleanup();
  });
});
