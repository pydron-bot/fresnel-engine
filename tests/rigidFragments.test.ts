import { expect, test } from 'vitest';
import { Scene, Vector3 } from 'three/webgpu';
import { RigidFragments, type RigidFragmentSpec } from '../src/experimental/rigidFragments';
import { CollisionWorld } from '../src/physics/collision';
import { pier } from '../examples/bay/gate';

const cube: RigidFragmentSpec = { size: [0.5, 0.5, 0.5], position: [0, 2, 0] };

test('off-centre impulses use mass and world-space inertia', () => {
  const w = new RigidFragments();
  const id = w.add({ ...cube, mass: 2 });
  w.impulse(id, [2, 0, 0], [0, 0.25, 0]);
  const b = w.bodies[id];
  expect(b.velocity.toArray()).toEqual([1, 0, 0]);
  expect(b.spin.z).toBeCloseTo(-6);
  w.step(1 / 60);
  expect(b.rotation.z).toBeCloseTo(Math.sin(-0.05));
  expect(b.rotation.length()).toBeCloseTo(1, 12);
});

test('head-on moving boxes exchange momentum, dissipate energy and separate', () => {
  const w = new RigidFragments(2);
  w.add({ ...cube, position: [-0.26, 2, 0], velocity: [2, 0, 0] });
  w.add({ ...cube, position: [0.26, 2, 0], velocity: [-2, 0, 0] });
  w.step(1 / 60);
  const [a, b] = w.bodies;
  expect(a.velocity.x).toBeCloseTo(-0.48);
  expect(a.velocity.x + b.velocity.x).toBeCloseTo(0);
  expect(a.spin.length()).toBeCloseTo(0);
  expect(b.position.x - a.position.x).toBeGreaterThan(0.5);
});

test('a glancing blow transfers spin while near misses inside the bounding spheres are ignored', () => {
  const collide = (z: number) => {
    const w = new RigidFragments(2);
    w.add({ ...cube, position: [-0.26, 2, z], velocity: [2, 0, 0] });
    w.add({ ...cube, position: [0.26, 2, 0], velocity: [-2, 0, 0] });
    w.step(1 / 60);
    return w.bodies;
  };
  expect(collide(0.24)[1].spin.length()).toBeGreaterThan(0.1);
  expect(collide(0.51)[0].velocity.x).toBe(2);
});

test('a tumbling board contacts the sampled surface at the lowest corner, then sleeps until kicked', () => {
  const w = new RigidFragments(1, (x) => (x >= 0 ? 0.4 : 0));
  w.add({ ...cube, size: [0.58, 0.27, 0.18], spin: [3, 1, 1], velocity: [0.8, 0, -0.4] });
  const b = w.bodies[0];
  for (let i = 0; i < 180; i++) {
    w.step(1 / 60);
    for (const x of [-0.29, 0.29])
      for (const y of [-0.135, 0.135])
        for (const z of [-0.09, 0.09]) {
          const bottom = new Vector3(x, y, z).applyQuaternion(b.rotation).add(b.position);
          expect(bottom.y).toBeGreaterThanOrEqual(0.4 - 1e-8);
        }
  }
  expect(w.awake).toBe(0);
  const resting = b.position.clone();
  w.step(0.04);
  expect(b.position.equals(resting)).toBe(true);
  w.impulse(0, [0, 2, 0]);
  w.step(1 / 60);
  expect(w.awake).toBe(1);
  expect(b.position.y).toBeGreaterThan(resting.y);
});

test('contact wakes an inactive fragment', () => {
  const w = new RigidFragments(2);
  w.add({ ...cube, position: [0, 0.25, 0] });
  for (let i = 0; i < 90; i++) w.step(1 / 60);
  expect(w.awake).toBe(0);
  w.add({ ...cube, position: [-0.52, 0.25, 0], velocity: [4, 0, 0] });
  w.step(1 / 60);
  expect(w.bodies[0].velocity.x).toBeGreaterThan(0);
  expect(w.awake).toBe(2);
});

test('fixed-step motion matches across render rates, caps stalls and never grows beyond capacity', () => {
  function sample(hz: number) {
    const w = new RigidFragments(1);
    w.add({ ...cube, spin: [3, 4, 5] });
    for (let i = 0; i < hz; i++) w.step(1 / hz);
    return w;
  }
  const w = sample(30);
  expect(w.bodies[0].rotation.toArray()).toEqual(sample(144).bodies[0].rotation.toArray());
  expect(w.step(100)).toBe(8);
  expect(w.step(0)).toBe(0);
  expect(() => w.add(cube)).toThrow(RangeError);
  w.clear();
  expect(w.add(cube)).toBe(0);
});

test('invalid inputs leave the simulation intact', () => {
  const w = new RigidFragments();
  expect(() => new RigidFragments(65)).toThrow(RangeError);
  expect(() => w.add({ ...cube, size: [0, 1, 1] })).toThrow(RangeError);
  expect(() => w.add({ ...cube, mass: NaN })).toThrow(RangeError);
  expect(() => w.add({ ...cube, position: [0, Infinity, 0] })).toThrow(RangeError);
  expect(() => w.step(-1)).toThrow(RangeError);
  expect(() => w.step(NaN)).toThrow(RangeError);
  expect(w.bodies).toHaveLength(0);
  w.add(cube);
  expect(() => w.impulse(1, [1, 2, 3])).toThrow(RangeError);
  expect(() => w.impulse(0, [NaN, 0, 0])).toThrow(RangeError);
  expect(w.bodies[0].velocity.length()).toBe(0);
});

test('the pier can scatter the same 30 pieces after fading without restoring structural blockers', () => {
  const scene = new Scene();
  const w = new CollisionWorld();
  const g = pier(scene, w);
  expect(g.kick()).toBe(false);
  g.break();
  expect(g.awake).toBe(30);
  for (let i = 0; i < 160; i++) g.update(1 / 60);
  expect(g.awake).toBeLessThan(30);
  expect(g.fragments).toBe(30);
  for (let i = 0; i < 30; i++) g.update(1 / 60);
  expect(g.fragments).toBe(0);
  expect(g.kick()).toBe(true);
  expect(g.awake).toBe(30);
  expect(g.fragments).toBe(30);
  expect(g.route().waypoints).toHaveLength(3);
  expect(w.get('pier-lock-0')).toBeFalsy();
  g.dispose();
  expect(scene.children).toHaveLength(0);
});

test('a stack sleeps and the upper box falls when its support is kicked away', () => {
  const w = new RigidFragments(2);
  w.add({ ...cube, position: [0, 0.25, 0] });
  w.add({ ...cube, position: [0, 0.75, 0] });
  for (let i = 0; i < 120; i++) w.step(1 / 60);
  expect(w.awake).toBe(0);
  expect(w.bodies[1].position.y).toBeCloseTo(0.75, 2);
  w.impulse(0, [5, 0, 0]);
  for (let i = 0; i < 90; i++) w.step(1 / 60);
  expect(w.bodies[1].position.y).toBeCloseTo(0.25, 2);
});

test('a rotated board hits outside its initial footprint', () => {
  const w = new RigidFragments(2);
  w.add({ size: [1, 0.12, 0.12], position: [0, 5, 0], spin: [0, Math.PI, 0] });
  for (let i = 0; i < 30; i++) w.step(1 / 60);
  expect(Math.abs(w.bodies[0].rotation.y)).toBeCloseTo(Math.SQRT1_2);
  const height = w.bodies[0].position.y;
  w.add({ size: [0.2, 0.2, 0.2], position: [0, height, 0.61], velocity: [0, -4.9, -3] });
  w.step(1 / 60);
  expect(w.bodies[0].velocity.z).toBeLessThan(-0.1);
});
