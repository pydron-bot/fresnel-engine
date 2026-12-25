/** One suite of behaviour for the common physics interface, run against every backend. */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as Rapier from '@dimforge/rapier3d-deterministic-compat';
import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  createPhysicsDebugView, createPhysicsWorld, createRapierWorld, decodePhysicsSnapshot, encodePhysicsSnapshot, layerMask,
  type PhysicsBodyId, type PhysicsBodySpec, type PhysicsJointSpec, type PhysicsShape, type PhysicsWorld, type PhysicsWorldOptions,
} from '../src/physics/world';

const backends: [string, (o?: PhysicsWorldOptions) => Promise<PhysicsWorld>][] = [
  ['builtin', async (o) => createPhysicsWorld(o)],
  ['rapier', (o) => createRapierWorld(Rapier, o)],
];
type V3 = [number, number, number];
const box = (size: V3, position: V3, more: Partial<PhysicsBodySpec> = {}): PhysicsBodySpec => ({ shape: { kind: 'box', size }, position, ...more });
const at = (w: PhysicsWorld, b: PhysicsBodyId): Vector3 => w.position(b, new Vector3());
const speed = (w: PhysicsWorld, b: PhysicsBodyId): Vector3 => w.velocity(b, new Vector3());
const about = (axis: V3, angle: number): [number, number, number, number] => new Quaternion().setFromAxisAngle(new Vector3(...axis), angle).toArray() as [number, number, number, number];
const ground = (w: PhysicsWorld, more: Partial<PhysicsBodySpec> = {}): PhysicsBodyId => w.addBody(box([200, 1, 200], [0, -0.5, 0], { kind: 'static', ...more }));
/** Everything about a world, to compare to the last bit. */
const all = (w: PhysicsWorld): number[] =>
  w.bodies().flatMap((b) => [b, ...at(w, b).toArray(), ...w.rotation(b, new Quaternion()).toArray(), ...speed(w, b).toArray(), ...w.spin(b, new Vector3()).toArray(), +w.asleep(b)]);

describe.each(backends)('physics world: %s', (name, make) => {
  it('falls, lands, rests at the right height and sleeps', async () => {
    const w = await make();
    ground(w);
    const shapes: [PhysicsShape, number][] = [
      [{ kind: 'box', size: [1, 0.6, 1] }, 0.3],
      [{ kind: 'sphere', radius: 0.4 }, 0.4],
      [{ kind: 'capsule', radius: 0.3, height: 1.4 }, 0.7],
      [{ kind: 'convex', points: [-0.5, -0.4, -0.5, 0.5, -0.4, -0.5, 0.5, -0.4, 0.5, -0.5, -0.4, 0.5, 0, 0.6, 0] }, 0.4],
    ];
    const bodies = shapes.map(([shape], i) => w.addBody({ shape, position: [i * 3, 1.5, 0], angularDamping: 0.5 }));
    w.advance(12);
    expect(speed(w, bodies[0]).y).toBeCloseTo(-9.81 * 0.2, 1);
    w.advance(400);
    shapes.forEach(([, height], i) => {
      expect(Math.abs(at(w, bodies[i]).y - height), `shape ${i}`).toBeLessThan(0.01);
      expect(w.asleep(bodies[i]), `shape ${i} sleeps`).toBe(true);
    });
    expect(w.stats().awake).toBe(0);
    w.dispose();
  });

  it('weighs bodies by shape and density, and compounds by their parts', async () => {
    const w = await make();
    const mass = (shape: PhysicsShape | PhysicsShape[]): number => w.mass(w.addBody({ shape, density: 100, position: [0, 50, 0] }));
    expect(mass({ kind: 'box', size: [1, 2, 3] })).toBeCloseTo(600, 3);
    expect(mass({ kind: 'sphere', radius: 1 })).toBeCloseTo((400 / 3) * Math.PI, 2);
    expect(mass({ kind: 'capsule', radius: 1, height: 4 })).toBeCloseTo((400 / 3 + 200) * Math.PI, 2);
    expect(mass({ kind: 'convex', points: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1] })).toBeCloseTo(100 / 6, 3);
    // A hammer hangs from its heavy end: a push through the shared centre of mass doesn't turn it.
    const hammer: PhysicsShape[] = [{ kind: 'box', size: [2, 0.1, 0.1] }, { kind: 'box', size: [0.4, 0.4, 0.4], offset: [1, 0, 0] }];
    const b = w.addBody({ shape: hammer, density: 100, gravityScale: 0, position: [0, 80, 0] });
    const light = 2, heavy = 6.4, centre = heavy / (light + heavy);
    w.applyImpulse(b, [0, 0, 10], [centre, 80, 0]);
    w.advance(1);
    expect(w.spin(b, new Vector3()).length()).toBeLessThan(1e-3);
    expect(speed(w, b).z).toBeCloseTo(10 / 8.4, 2);
    w.dispose();
  });

  it('slides and stops by friction, and bounces by restitution', async () => {
    const w = await make();
    ground(w, { friction: 0.5 });
    const slider = w.addBody(box([1, 0.5, 1], [0, 0.25, 0], { friction: 0.5, velocity: [6, 0, 0], linearDamping: 0 }));
    const ice = w.addBody(box([1, 0.5, 1], [0, 0.25, 5], { friction: 0, velocity: [6, 0, 0], linearDamping: 0 }));
    const ball = w.addBody({ shape: { kind: 'sphere', radius: 0.25 }, position: [0, 2.25, -5], restitution: 0.8, linearDamping: 0 });
    let top = 0, down = false;
    w.on('after', () => {
      const v = speed(w, ball).y;
      if (v > 0) down = true;
      if (down) top = Math.max(top, at(w, ball).y - 0.25);
    });
    w.advance(65);
    // Bounces to e² of the height it fell from.
    expect(top).toBeGreaterThan(1.1);
    expect(top).toBeLessThan(1.4);
    w.advance(120);
    // v² / 2μg.
    expect(at(w, slider).x).toBeGreaterThan(36 / (2 * 0.5 * 9.81) - 0.25);
    expect(at(w, slider).x).toBeLessThan(36 / (2 * 0.5 * 9.81) + 0.25);
    // Half the ground's friction is left: the mean of 0 and 0.5.
    expect(at(w, ice).x).toBeGreaterThan(at(w, slider).x + 2);
    w.dispose();
  });

  it('keeps a stack of ten boxes standing where it was built', async () => {
    const w = await make();
    ground(w);
    const stack = Array.from({ length: 10 }, (_, i) => w.addBody(box([1, 1, 1], [0, 0.5 + i, 0])));
    w.advance(600);
    stack.forEach((b, i) => {
      const p = at(w, b);
      expect(Math.hypot(p.x, p.z)).toBeLessThan(0.02);
      expect(Math.abs(p.y - 0.5 - i)).toBeLessThan(0.05);
    });
    expect(w.stats().awake).toBe(0);
    // Pulling out the bottom one wakes the rest, and they come down.
    w.removeBody(stack[0]);
    w.advance(120);
    expect(at(w, stack[9]).y).toBeLessThan(9);
    w.dispose();
  });

  it('stops a fast bullet at a thin wall, and lets an ordinary one report nothing false', async () => {
    const w = await make({ gravity: [0, 0, 0] });
    w.addBody(box([0.02, 4, 4], [5, 0, 0], { kind: 'static' }));
    for (const [z, shape] of [[-1, { kind: 'sphere', radius: 0.02 }], [0, { kind: 'box', size: [0.06, 0.03, 0.03] }], [1, { kind: 'capsule', radius: 0.02, height: 0.1 }]] as const) {
      const bullet = w.addBody({ shape, position: [0, 0, z], velocity: [380, 0, 0], continuous: true, density: 8000 });
      w.advance(30);
      expect(at(w, bullet).x, shape.kind).toBeLessThan(5);
    }
    w.dispose();
  });

  it('catches a fast bullet with a thin loose plate, and hands over its momentum', async () => {
    const w = await make({ gravity: [0, 0, 0] });
    const plate = w.addBody(box([0.02, 1, 1], [5, 0, 0], { mass: 4, linearDamping: 0 }));
    const bullet = w.addBody({ shape: { kind: 'sphere', radius: 0.03 }, position: [0, 0, 0], velocity: [300, 0, 0], continuous: true, mass: 0.05, linearDamping: 0 });
    w.advance(20);
    expect(at(w, bullet).x).toBeLessThan(at(w, plate).x);
    expect(speed(w, plate).x * 4 + speed(w, bullet).x * 0.05).toBeCloseTo(15, 0);
    expect(speed(w, plate).x).toBeGreaterThan(3);
    w.dispose();
  });

  it('keeps layers apart unless both agree', async () => {
    const w = await make();
    ground(w, { layer: 1 });
    const falls = w.addBody(box([1, 1, 1], [0, 1, 0], { mask: layerMask(0, 2) }));
    const rests = w.addBody(box([1, 1, 1], [3, 1, 0], { mask: layerMask(1) }));
    w.advance(60);
    expect(at(w, falls).y).toBeLessThan(-1);
    expect(at(w, rests).y).toBeCloseTo(0.5, 1);
    expect(() => layerMask(16)).toThrow(RangeError);
    w.dispose();
  });

  it('tells who enters and leaves a sensor, once each', async () => {
    const w = await make();
    ground(w);
    const gate = w.addBody(box([1, 4, 4], [3, 2, 0], { kind: 'static', sensor: true, tag: 'gate' }));
    const events: [string, PhysicsBodyId, PhysicsBodyId][] = [];
    w.on('enter', (e) => events.push(['enter', e.sensor, e.other]));
    w.on('exit', (e) => events.push(['exit', e.sensor, e.other]));
    const ball = w.addBody({ shape: { kind: 'sphere', radius: 0.25 }, position: [0, 0.25, 0], velocity: [5, 0, 0], friction: 0, angularDamping: 0 });
    const door = w.addBody({ kind: 'kinematic', shape: { kind: 'sphere', radius: 0.25 }, position: [3, 6, 0] });
    w.advance(36);
    expect(events).toEqual([['enter', gate, ball]]);
    expect(w.inside(gate)).toEqual([ball]);
    w.teleport(door, [3, 2, 0]);
    w.advance(60);
    expect(events.slice(1)).toEqual([['enter', gate, door], ['exit', gate, ball]]);
    w.removeBody(door);
    w.advance(1);
    expect(events[3]).toEqual(['exit', gate, door]);
    expect(w.inside(gate)).toEqual([]);
    w.dispose();
  });

  it('sensor events hold for things put inside, sleeping things and removed sensors', async () => {
    const w = await make();
    ground(w);
    const b = w.addBody(box([1, 1, 1], [0, 0.5, 0]));
    w.advance(120);
    expect(w.asleep(b)).toBe(true);
    const seen: string[] = [];
    w.on('enter', () => seen.push('enter'));
    w.on('exit', () => seen.push('exit'));
    const zone = w.addBody(box([2, 2, 2], [0, 1, 0], { kind: 'static', sensor: true, mask: layerMask(0) }));
    w.advance(30);
    expect(seen).toEqual(['enter']);
    w.removeBody(zone);
    w.advance(1);
    expect(seen).toEqual(['enter', 'exit']);
    w.dispose();
  });

  it('reports hard hits and not soft ones', async () => {
    const w = await make();
    ground(w);
    const hits: number[] = [];
    w.on('hit', (e) => {
      hits.push(e.impulse);
      expect(e.point.y).toBeCloseTo(0, 1);
      expect(Math.abs(e.normal.y)).toBeCloseTo(1, 2);
    });
    w.addBody(box([1, 1, 1], [0, 2.5, 0], { mass: 10, hitImpulse: 20 }));
    w.advance(200);
    // √(2gh) × 10 kg on landing, then 1.6 N·s a tick lying there.
    expect(hits.length).toBeGreaterThan(0);
    const total = hits.reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThan(55);
    expect(total).toBeLessThan(80);
    w.dispose();
  });

  describe('queries', () => {
    const scene = async (): Promise<[PhysicsWorld, Record<string, PhysicsBodyId>]> => {
      const w = await make();
      const ids = {
        ground: ground(w, { layer: 1 }),
        ball: w.addBody({ kind: 'static', shape: { kind: 'sphere', radius: 1 }, position: [5, 1, 0] }),
        wall: w.addBody(box([1, 4, 4], [10, 2, 0], { kind: 'static', rotation: about([0, 1, 0], Math.PI / 4) })),
        zone: w.addBody(box([1, 1, 1], [2, 1, 0], { kind: 'static', sensor: true })),
      };
      return [w, ids];
    };
    it('casts rays', async () => {
      const [w, ids] = await scene();
      const hit = w.raycast([0, 1, 0], [2, 0, 0], 50)!;
      expect(hit.body).toBe(ids.ball);
      expect(hit.distance).toBeCloseTo(4, 3);
      expect(hit.point.distanceTo(new Vector3(4, 1, 0))).toBeLessThan(1e-3);
      expect(hit.normal.distanceTo(new Vector3(-1, 0, 0))).toBeLessThan(1e-3);
      expect(w.raycast([0, 1, 0], [1, 0, 0], 3.9)).toBeNull();
      expect(w.raycastAll([0, 1, 0], [1, 0, 0], 50).map((h) => h.body)).toEqual([ids.ball, ids.wall]);
      expect(w.raycastAll([0, 1, 0], [1, 0, 0], 50, { sensors: true }).map((h) => h.body)).toEqual([ids.zone, ids.ball, ids.wall]);
      expect(w.raycast([0, 1, 0], [1, 0, 0], 50, { exclude: ids.ball })!.body).toBe(ids.wall);
      expect(w.raycast([0, 1, 0], [1, 0, 0], 50, { test: (b) => b !== ids.ball })!.body).toBe(ids.wall);
      expect(w.raycast([0, 5, 0], [0, -1, 0], 50, { mask: layerMask(0) })).toBeNull();
      expect(w.raycast([0, 5, 0], [0, -1, 0], 50, { mask: layerMask(1) })!.body).toBe(ids.ground);
      w.dispose();
    });
    it('sweeps shapes and finds overlaps', async () => {
      const [w, ids] = await scene();
      const ball: PhysicsShape = { kind: 'sphere', radius: 0.5 };
      const hit = w.castShape(ball, [0, 1, 0], null, [1, 0, 0], 50)!;
      expect(hit.body).toBe(ids.ball);
      expect(hit.distance).toBeCloseTo(3.5, 2);
      const box1: PhysicsShape = { kind: 'box', size: [1, 1, 1] };
      const down = w.castShape(box1, [0, 5, 5], about([0, 0, 1], Math.PI / 4), [0, -1, 0], 50)!;
      expect(down.body).toBe(ids.ground);
      expect(down.distance).toBeCloseTo(5 - Math.SQRT1_2, 2);
      expect(down.normal.y).toBeCloseTo(1, 3);
      const inside = w.overlap(ball, [5, 2.2, 0]);
      expect(inside.map((o) => o.body)).toEqual([ids.ball]);
      expect(inside[0].depth).toBeCloseTo(0.3, 2);
      expect(inside[0].normal.y).toBeCloseTo(1, 2);
      expect(w.overlap(ball, [5, 2.6, 0])).toEqual([]);
      expect(w.overlap(box1, [2, 1, 0], null, { sensors: true }).map((o) => o.body)).toEqual([ids.zone]);
      w.dispose();
    });
    it('agree with each other: a shape swept to where it touches is clear just before and overlaps just after', async () => {
      const w = await make();
      let seed = 5;
      const r = (from: number, to: number): number => from + ((seed = (seed * 16807) % 2147483647) / 2147483647) * (to - from);
      const shape = (k: number): PhysicsShape =>
        [
          { kind: 'box', size: [r(0.2, 1), r(0.2, 1), r(0.2, 1)] } as const, { kind: 'sphere', radius: r(0.1, 0.6) } as const, { kind: 'capsule', radius: r(0.1, 0.3), height: r(0.7, 1.4) } as const,
          { kind: 'convex', points: Array.from({ length: 36 }, () => r(-0.6, 0.6)) } as const,
        ][k % 4];
      const quat = (): [number, number, number, number] => [r(-1, 1), r(-1, 1), r(-1, 1), r(0.1, 1)];
      let hits = 0;
      for (let i = 0; i < 160; i++) {
        const target = w.addBody({ kind: 'static', shape: shape(i), position: [r(-0.3, 0.3), r(-0.3, 0.3), r(-0.3, 0.3)], rotation: quat() });
        const mover = shape(Math.floor(i / 4)), turn = quat(), from = new Vector3(r(-1, 1), r(-1, 1), r(-1, 1)).setLength(4), d = from.clone().negate().normalize();
        const hit = w.castShape(mover, from, turn, d, 8);
        if (hit) {
          hits++;
          expect(hit.body).toBe(target);
          expect(hit.normal.dot(d), `pair ${i}`).toBeLessThan(0.001);
          expect(w.overlap(mover, from.clone().addScaledVector(d, hit.distance - 0.01), turn), `pair ${i} before`).toEqual([]);
          const deep = w.overlap(mover, from.clone().addScaledVector(d, hit.distance + 0.05), turn);
          expect(deep.length + Number(hit.normal.dot(d) > -0.2), `pair ${i} after`).toBeGreaterThan(0);
          for (const o of deep) expect(w.overlap(mover, from.clone().addScaledVector(d, hit.distance + 0.05).addScaledVector(o.normal, o.depth + 0.002), turn), `pair ${i} parted`).toEqual([]);
        }
        w.removeBody(target);
      }
      expect(hits).toBeGreaterThan(120);
      w.dispose();
    });
    it('see a body where it was just put, and not where it was removed', async () => {
      const w = await make();
      const b = w.addBody(box([1, 1, 1], [0, 0, 0], { kind: 'static' }));
      const look = (x: number): PhysicsBodyId | undefined => w.raycast([x, 5, 0], [0, -1, 0], 9)?.body;
      expect(look(0)).toBe(b);
      w.teleport(b, [4, 0, 0]);
      expect(look(0)).toBeUndefined();
      expect(look(4)).toBe(b);
      w.removeBody(b);
      expect(look(4)).toBeUndefined();
      expect(w.hasBody(b)).toBe(false);
      const again = w.addBody(box([1, 1, 1], [0, 0, 0]));
      expect(again).not.toBe(b);
      expect(() => w.position(b, new Vector3())).toThrow();
      w.dispose();
    });
  });

  describe('ground made of triangles', () => {
    const columns = 21, rows = 11;
    const height = (x: number, z: number): number => 0.2 * x + 0.1 * z;
    const heights = Array.from({ length: columns * rows }, (_, i) => height((i % columns) - 10, Math.floor(i / columns) * 2 - 10));
    const field: PhysicsShape = { kind: 'heightfield', columns, rows, heights, size: [20, 20] };
    const vertices: number[] = [], indices: number[] = [];
    heights.forEach((h, i) => vertices.push((i % columns) - 10, h, Math.floor(i / columns) * 2 - 10));
    for (let r = 0; r < rows - 1; r++)
      for (let c = 0; c < columns - 1; c++) {
        const i = r * columns + c;
        indices.push(i, i + columns, i + 1, i + 1, i + columns, i + columns + 1);
      }
    for (const [kind, shape] of [['height field', field], ['mesh', { kind: 'mesh', vertices, indices } as PhysicsShape]] as const)
      it(`${kind}: right way round, catches bodies, answers queries`, async () => {
        const w = await make();
        const land = w.addBody({ kind: 'static', shape, position: [0, 3, 0], friction: 1 });
        for (const [x, z] of [[-7.3, 4.1], [5.2, -8.6], [0.4, 0.3]]) {
          const hit = w.raycast([x, 20, z], [0, -1, 0], 50)!;
          expect(hit.body).toBe(land);
          expect(hit.point.y).toBeCloseTo(3 + height(x, z), 3);
          expect(hit.normal.x / hit.normal.y).toBeCloseTo(-0.2, 3);
          expect(hit.normal.z / hit.normal.y).toBeCloseTo(-0.1, 3);
          expect(w.castShape({ kind: 'sphere', radius: 0.3 }, [x, 20, z], null, [0, -1, 0], 50)!.distance).toBeCloseTo(17 - height(x, z) - 0.3 * Math.hypot(1, 0.2, 0.1), 2);
        }
        const loose = [box([1, 1, 1], [-4, 4, 2], { friction: 1 }), { shape: { kind: 'capsule', radius: 0.2, height: 1 }, position: [3, 5.5, 3], friction: 1, rotation: about([0, 0, 1], 1.5) } as PhysicsBodySpec].map((s) => w.addBody(s));
        w.advance(240);
        const p = at(w, loose[0]);
        // Lies on the slope, on one of its faces.
        expect((p.y - 3 - height(p.x, p.z)) / Math.hypot(1, 0.2, 0.1)).toBeCloseTo(0.5, 1);
        const up = new Vector3(-0.2, 1, -0.1).normalize().applyQuaternion(w.rotation(loose[0], new Quaternion()).invert());
        expect(Math.max(...up.toArray().map(Math.abs))).toBeGreaterThan(0.9998);
        for (const b of loose) {
          const q = at(w, b);
          if (Math.abs(q.x) < 9 && Math.abs(q.z) < 9) expect(q.y).toBeGreaterThan(3 + height(q.x, q.z));
        }
        w.dispose();
      });
    it('a ball rolls over the seams of a flat mesh without a bump', async () => {
      const w = await make();
      const flat = vertices.map((v, i) => (i % 3 === 1 ? 0 : v));
      w.addBody({ kind: 'static', shape: { kind: 'mesh', vertices: flat, indices } });
      const slide = w.addBody(box([1, 0.4, 1], [-8, 0.2, 0.3], { velocity: [8, 0, 0], friction: 0, linearDamping: 0 }));
      let high = 0;
      w.on('after', () => (high = Math.max(high, Math.abs(at(w, slide).y - 0.2), Math.abs(speed(w, slide).z))));
      w.advance(60);
      expect(high).toBeLessThan(0.03);
      w.dispose();
    });
  });

  describe('joints', () => {
    const pair = async (kind: 'static' | 'dynamic' = 'static', gravity: V3 = [0, -9.81, 0]): Promise<{ w: PhysicsWorld; a: PhysicsBodyId; b: PhysicsBodyId }> => {
      const w = await make({ gravity });
      return { w, a: w.addBody(box([0.5, 0.5, 0.5], [0, 5, 0], { kind })), b: w.addBody(box([1, 0.2, 0.2], [0.75, 5, 0], { mass: 5, angularDamping: 0, linearDamping: 0 })) };
    };
    it('fixed holds a beam level', async () => {
      const { w, a, b } = await pair();
      w.addJoint({ kind: 'fixed', a, b, anchor: [0.25, 5, 0] });
      w.advance(300);
      expect(at(w, b).distanceTo(new Vector3(0.75, 5, 0))).toBeLessThan(0.02);
      w.dispose();
    });
    it('ball swings like a pendulum and keeps its length', async () => {
      const { w, a, b } = await pair();
      const j = w.addJoint({ kind: 'ball', a, b, anchor: [0, 5, 0] });
      let low = 5;
      const p = new Vector3(), q = new Vector3();
      w.on('after', () => {
        low = Math.min(low, at(w, b).y);
        w.jointAnchors(j, p, q);
        expect(p.distanceTo(q)).toBeLessThan(0.01);
      });
      w.advance(120);
      expect(low).toBeCloseTo(4.25, 1);
      w.dispose();
    });
    it('hinge keeps to its axis and stops at its limits', async () => {
      const { w, a, b } = await pair();
      const j = w.addJoint({ kind: 'hinge', a, b, anchor: [0.25, 5, 0], axis: [0, 0, 1], limits: [-0.5, 0.5] });
      w.applyImpulse(b, [0, 0, 20]);
      w.advance(240);
      expect(w.jointState(j).position).toBeCloseTo(-0.5, 1);
      expect(Math.abs(at(w, b).z)).toBeLessThan(0.02);
      w.dispose();
    });
    it('hinge motors reach their speed, hold a target and give way when weak', async () => {
      const { w, a, b } = await pair('static', [0, 0, 0]);
      const j = w.addJoint({ kind: 'hinge', a, b, anchor: [0.25, 5, 0], axis: [0, 0, 1], motor: { speed: 2, force: 50 } });
      w.advance(60);
      expect(w.jointState(j).speed).toBeCloseTo(2, 1);
      w.setMotor(j, { target: 0.8, stiffness: 400, damping: 60, force: 200 });
      w.advance(240);
      expect(w.jointState(j).position).toBeCloseTo(0.8, 1);
      w.setMotor(j, { target: 0, stiffness: 400, damping: 60, force: 0.001 });
      w.advance(30);
      expect(w.jointState(j).position).toBeGreaterThan(0.7);
      w.setMotor(j, null);
      w.dispose();
    });
    it('slider moves on its line only, and lifts with its motor', async () => {
      const { w, a, b } = await pair();
      const j = w.addJoint({ kind: 'slider', a, b, anchor: [0.75, 5, 0], axis: [0, 1, 0], limits: [-1, 1] });
      w.advance(120);
      expect(w.jointState(j).position).toBeCloseTo(-1, 1);
      w.setMotor(j, { speed: 1, force: 500 });
      w.advance(60);
      expect(w.jointState(j).position).toBeCloseTo(0, 1);
      w.advance(120);
      expect(w.jointState(j).position).toBeCloseTo(1, 1);
      expect(Math.hypot(at(w, b).x - 0.75, at(w, b).z)).toBeLessThan(0.01);
      w.dispose();
    });
    it('spring stretches by the weight over its stiffness', async () => {
      const w = await make();
      const a = w.addBody(box([0.2, 0.2, 0.2], [0, 5, 0], { kind: 'static' }));
      const b = w.addBody(box([0.5, 0.5, 0.5], [0, 4, 0], { mass: 10 }));
      const j = w.addJoint({ kind: 'spring', a, b, anchorA: [0, 5, 0], anchorB: [0, 4, 0], stiffness: 500, damping: 60 });
      w.advance(600);
      expect(w.jointState(j).position).toBeCloseTo(1 + 98.1 / 500, 2);
      w.dispose();
    });
    it('a held ball joint keeps a pose as a muscle does', async () => {
      const { w, a, b } = await pair();
      w.addJoint({ kind: 'ball', a, b, anchor: [0.25, 5, 0], hold: { stiffness: 800, damping: 60, force: 400 } });
      w.advance(240);
      const y = at(w, b).y;
      expect(y).toBeLessThan(5);
      expect(y).toBeGreaterThan(4.9);
      w.dispose();
    });
    it('removing a joint or a body lets go', async () => {
      const { w, a, b } = await pair();
      const j = w.addJoint({ kind: 'fixed', a, b, anchor: [0.25, 5, 0] });
      w.advance(200);
      w.removeJoint(j);
      expect(w.hasJoint(j)).toBe(false);
      w.advance(30);
      expect(at(w, b).y).toBeLessThan(4.2);
      const k = w.addJoint({ kind: 'ball', a, b, anchor: at(w, b) });
      w.removeBody(b);
      expect(w.hasJoint(k)).toBe(false);
      expect(w.joints()).toEqual([]);
      w.advance(2);
      w.dispose();
    });
  });

  it('floats bodies as deep as their weight asks, and sinks heavy ones', async () => {
    const w = await make({ water: { heightAt: (x) => (x > 50 ? -Infinity : 2) } });
    const half = w.addBody(box([1, 1, 1], [0, 3, 0], { density: 500 }));
    const deep = w.addBody(box([2, 0.5, 2], [5, 3, 0], { density: 800 }));
    const stone = w.addBody(box([1, 1, 1], [10, 3, 0], { density: 2600 }));
    const dry = w.addBody(box([1, 1, 1], [60, 3, 0], { density: 100 }));
    const heavy = w.addBody(box([1, 1, 1], [15, 3, 0], { density: 500, floats: false }));
    w.advance(900);
    expect(at(w, half).y).toBeCloseTo(2, 1);
    expect(at(w, deep).y).toBeCloseTo(2 + 0.25 - 0.4, 1);
    for (const b of [stone, dry, heavy]) expect(at(w, b).y).toBeLessThan(-3);
    w.dispose();
  });

  it('carries floating things with the current and the waves', async () => {
    const w = await make({ water: { heightAt: (x, _z, t) => 0.3 * Math.sin(x * 0.5 - t * 1.5), flowAt: (_x, _z, _t, out) => void (out.x = 1) } });
    const b = w.addBody(box([1, 0.5, 1], [0, 0.2, 0]));
    let low = 1, high = -1;
    w.advance(120);
    w.on('after', () => {
      low = Math.min(low, at(w, b).y);
      high = Math.max(high, at(w, b).y);
    });
    w.advance(600);
    expect(high - low).toBeGreaterThan(0.3);
    expect(at(w, b).x).toBeGreaterThan(4);
    w.setWater(null);
    w.advance(120);
    expect(at(w, b).y).toBeLessThan(-5);
    w.dispose();
  });

  describe('kinematic bodies', () => {
    it('carry what lies on them and go exactly where they are told', async () => {
      const w = await make();
      const lift = w.addBody(box([3, 0.5, 3], [0, 0, 0], { kind: 'kinematic' }));
      const load = w.addBody(box([1, 1, 1], [0.5, 0.75, 0]));
      w.on('before', (e) => w.moveTo(lift, [2 - 2 * Math.cos(e.time), 1 - Math.cos(e.time), 0]));
      w.advance(240);
      const t = 239 / 60, p = at(w, lift);
      expect(p.x).toBeCloseTo(2 - 2 * Math.cos(t), 4);
      expect(p.y).toBeCloseTo(1 - Math.cos(t), 4);
      expect(at(w, load).x - p.x).toBeCloseTo(0.5, 1);
      expect(at(w, load).y - p.y).toBeCloseTo(0.75, 1);
      w.dispose();
    });
    it('keep their velocity until told otherwise, and wake sleepers they reach', async () => {
      const w = await make();
      ground(w);
      const sleeper = w.addBody(box([1, 1, 1], [5, 0.5, 0]));
      w.advance(120);
      expect(w.asleep(sleeper)).toBe(true);
      const ram = w.addBody(box([1, 1, 1], [0, 0.6, 0], { kind: 'kinematic', velocity: [2, 0, 0] }));
      w.advance(180);
      expect(at(w, ram).x).toBeCloseTo(6, 3);
      expect(at(w, sleeper).x).toBeGreaterThan(6.9);
      w.dispose();
    });
  });

  describe('character', () => {
    it('walks at the speed asked, keeps out of walls and slides along them', async () => {
      const w = await make();
      ground(w);
      w.addBody(box([1, 3, 20], [4, 1.5, 0], { kind: 'static' }));
      const c = w.addCharacter({ position: [0, 0, 0] });
      w.advance(5);
      expect(c.grounded).toBe(true);
      c.walk(3, 1);
      w.advance(60);
      expect(c.position.x).toBeCloseTo(3, 1);
      expect(c.position.z).toBeCloseTo(1, 1);
      w.advance(60);
      expect(c.position.x).toBeGreaterThan(3.1);
      expect(c.position.x).toBeLessThan(3.201);
      expect(c.position.z).toBeCloseTo(2, 1);
      expect(c.velocity.x).toBeCloseTo(0, 1);
      c.walk(0, 0);
      w.advance(1);
      const still = c.position.clone();
      w.advance(60);
      expect(c.position.distanceTo(still)).toBeLessThan(1e-3);
      w.dispose();
    });
    const ramp = (w: PhysicsWorld, degrees: number): void => {
      const a = (degrees * Math.PI) / 180;
      w.addBody(box([20, 1, 6], [2 + 10 * Math.cos(a) + 0.5 * Math.sin(a), 10 * Math.sin(a) - 0.5 * Math.cos(a), 0], { kind: 'static', rotation: about([0, 0, 1], a) }));
    };
    it('climbs a gentle slope, not a steep one, and stays on the ground going down', async () => {
      for (const [degrees, climbs] of [[35, true], [60, false]] as const) {
        const w = await make();
        ground(w);
        ramp(w, degrees);
        const c = w.addCharacter({ position: [0, 0, 0] });
        c.walk(3, 0);
        w.advance(120);
        if (climbs) {
          expect(c.position.y).toBeGreaterThan(2);
          expect(c.groundNormal.y).toBeCloseTo(Math.cos((degrees * Math.PI) / 180), 2);
          c.walk(-3, 0);
          for (let i = 0; i < 100; i++) {
            w.advance();
            expect(c.grounded).toBe(true);
          }
          expect(c.position.y).toBeLessThan(0.05);
        } else expect(c.position.y).toBeLessThan(0.05);
        w.dispose();
      }
    });
    it('slides down ground that is too steep', async () => {
      const w = await make();
      ground(w);
      ramp(w, 60);
      const c = w.addCharacter({ position: [4, 4, 0] });
      w.advance(180);
      expect(c.position.y).toBeLessThan(0.05);
      w.dispose();
    });
    it('climbs stairs and stops at a step that is too high', async () => {
      const w = await make();
      ground(w);
      for (let i = 0; i < 6; i++) w.addBody(box([0.4, 0.25 * (i + 1), 2], [2 + 0.4 * i, 0.125 * (i + 1), 0], { kind: 'static' }));
      w.addBody(box([1, 0.5, 2], [2, 0.25, 5], { kind: 'static' }));
      const up = w.addCharacter({ position: [0, 0, 0] }), blocked = w.addCharacter({ position: [0, 0, 5] });
      up.walk(2, 0);
      blocked.walk(2, 0);
      w.advance(118);
      expect(up.position.y).toBeCloseTo(1.5, 1);
      expect(blocked.position.y).toBeLessThan(0.02);
      expect(blocked.position.x).toBeLessThan(1.3);
      w.dispose();
    });
    it('jumps as high as its speed allows, and only from the ground', async () => {
      const w = await make();
      ground(w);
      const c = w.addCharacter({ position: [0, 0, 0] });
      w.advance(3);
      expect(c.jump(5)).toBe(true);
      let top = 0;
      w.on('after', () => (top = Math.max(top, c.position.y)));
      w.advance(10);
      expect(c.grounded).toBe(false);
      expect(c.ground).toBeNull();
      expect(c.jump(5)).toBe(false);
      w.advance(60);
      expect(top).toBeCloseTo(25 / (2 * 9.81), 1);
      expect(c.grounded).toBe(true);
      w.dispose();
    });
    it('rides platforms up, along and around, and leaves with their speed', async () => {
      const w = await make();
      const disc = w.addBody(box([8, 0.5, 8], [0, 0, 0], { kind: 'kinematic' }));
      w.setSpin(disc, [0, 1, 0]);
      const c = w.addCharacter({ position: [2, 0.25, 0] });
      w.advance(60);
      expect(c.position.x).toBeCloseTo(2 * Math.cos(1), 1);
      expect(c.position.z).toBeCloseTo(-2 * Math.sin(1), 1);
      const lift = w.addBody(box([3, 0.5, 3], [20, 0, 0], { kind: 'kinematic', velocity: [2, 1, 0] }));
      const d = w.addCharacter({ position: [20, 0.25, 0] });
      w.advance(60);
      expect(d.position.x - at(w, lift).x).toBeCloseTo(0, 1);
      expect(d.position.y - at(w, lift).y).toBeCloseTo(0.25, 1);
      const x = d.position.x;
      d.jump(4);
      w.advance(20);
      expect(d.position.x - x).toBeGreaterThan(0.5);
      w.dispose();
    });
    it('pushes light boxes, not heavy ones, and presses on what it stands on', async () => {
      const w = await make();
      ground(w);
      const light = w.addBody(box([1, 1, 1], [2, 0.5, 0], { mass: 20 })), heavy = w.addBody(box([1, 1, 1], [2, 0.5, 5], { mass: 3000 }));
      const a = w.addCharacter({ position: [0, 0, 0] }), b = w.addCharacter({ position: [0, 0, 5] });
      a.walk(2, 0);
      b.walk(2, 0);
      w.advance(180);
      expect(at(w, light).x).toBeGreaterThan(4);
      expect(at(w, heavy).x).toBeCloseTo(2, 2);
      expect(b.position.x).toBeLessThan(1.21);
      // Standing on the end of a seesaw tips it.
      const post = w.addBody(box([0.2, 1, 1], [20, 0.5, 0], { kind: 'static' }));
      const plank = w.addBody(box([4, 0.1, 1], [20, 1.1, 0], { mass: 20 }));
      w.addJoint({ kind: 'hinge', a: post, b: plank, anchor: [20, 1.1, 0], axis: [0, 0, 1] });
      w.addCharacter({ position: [21.5, 1.2, 0] });
      w.advance(60);
      const tip = new Vector3(1, 0, 0).applyQuaternion(w.rotation(plank, new Quaternion()));
      expect(tip.y).toBeLessThan(-0.2);
      w.dispose();
    });
    it('sets off sensors, blocks bodies, and can be removed', async () => {
      const w = await make();
      ground(w);
      const zone = w.addBody(box([1, 2, 2], [2, 1, 0], { kind: 'static', sensor: true }));
      const c = w.addCharacter({ position: [0, 0, 0], tag: 'walker' });
      expect(w.characters()).toEqual([c]);
      expect(w.bodyTag(c.body)).toBe('walker');
      const seen: PhysicsBodyId[] = [];
      w.on('enter', (e) => e.sensor === zone && seen.push(e.other));
      c.walk(2, 0);
      w.advance(70);
      expect(seen).toEqual([c.body]);
      c.teleport([-3, 0, 0]);
      expect(c.position.x).toBe(-3);
      c.remove();
      expect(w.characters()).toEqual([]);
      expect(w.hasBody(c.body)).toBe(false);
      w.advance(1);
      expect(w.inside(zone)).toEqual([]);
      w.dispose();
    });
  });

  describe('stepping', () => {
    it('runs whole steps, interpolates between them and drops time it can not keep up with', async () => {
      const w = await make({ gravity: [0, 0, 0], maxSteps: 3 });
      const b = w.addBody(box([1, 1, 1], [0, 0, 0], { velocity: [6, 0, 0], linearDamping: 0 }));
      expect(w.step(1 / 120)).toBe(0);
      expect(w.step(1 / 60)).toBe(1);
      expect(w.alpha).toBeCloseTo(0.5, 5);
      const p = new Vector3(), q = new Quaternion();
      w.pose(b, p, q);
      expect(p.x).toBeCloseTo(0.05, 4);
      expect(at(w, b).x).toBeCloseTo(0.1, 4);
      expect(w.step(10)).toBe(3);
      expect(w.step(0)).toBe(0);
      expect(w.tick).toBe(4);
      w.teleport(b, [50, 0, 0]);
      w.pose(b, p, q);
      expect(p.x).toBe(50);
      w.dispose();
    });
    it('applies forces for one step and impulses at once', async () => {
      const w = await make({ gravity: [0, 0, 0] });
      const still = { gravityScale: 0, linearDamping: 0, angularDamping: 0, mass: 2 };
      const a = w.addBody(box([1, 1, 1], [0, 0, 0], still)), b = w.addBody(box([1, 1, 1], [5, 0, 0], still));
      w.on('before', (e) => e.tick <= 60 && w.applyForce(a, [4, 0, 0]));
      w.applyImpulse(b, [0, 6, 0], [5.5, 0, 0]);
      expect(speed(w, b).y).toBeCloseTo(3, 4);
      w.advance(90);
      expect(speed(w, a).x).toBeCloseTo(2, 2);
      // The lever arm over the cube's moment of inertia: 0.5 × 6 / (m/6).
      expect(w.spin(b, new Vector3()).z).toBeCloseTo(9, 1);
      const p = w.velocityAt(b, at(w, b), new Vector3());
      expect(p.y).toBeCloseTo(3, 3);
      w.dispose();
    });
    it('gives way when hit asleep as it does awake', async () => {
      const after = async (rest: number): Promise<number[]> => {
        const w = await make();
        w.addBody(box([60, 1, 60], [0, -0.5, 0], { kind: 'static' }));
        const crates = [0, 1, 2].map((i) => w.addBody(box([1, 1, 1], [0, 0.5 + i, 0], { mass: 100 })));
        w.advance(rest);
        expect(w.asleep(crates[1])).toBe(rest > 60);
        const ball = w.addBody({ shape: { kind: 'sphere', radius: 0.6 }, position: [0, 1.5, 3], velocity: [0, 0, -8], mass: 700, continuous: true, gravityScale: 0 });
        w.advance(30);
        const out = [speed(w, ball).z, speed(w, crates[1]).z];
        w.dispose();
        return out;
      };
      const awake = await after(10), asleep = await after(180);
      // 700 kg against 100 kg: most of the speed is left, and the crate has it too.
      for (const i of [0, 1]) {
        expect(awake[i]).toBeLessThan(-4.5);
        expect(asleep[i]).toBeCloseTo(awake[i], 0);
      }
    });
    it('stays awake while a motor turns, however slowly, and sleeps when it has arrived', async () => {
      const w = await make();
      const post = w.addBody(box([0.1, 0.1, 0.1], [0, 0, 0], { kind: 'static' }));
      const lift = w.addBody(box([1, 1, 1], [0, 2, 0])), arm = w.addBody(box([1, 0.1, 0.1], [5, 2, 0]));
      w.addJoint({ kind: 'slider', a: post, b: lift, anchor: [0, 2, 0], axis: [0, 1, 0], limits: [0, 0.2], motor: { speed: 0.04, force: 1e5 } });
      const hinge = w.addJoint({ kind: 'hinge', a: post, b: arm, anchor: [5, 2, 0], axis: [0, 0, 1], motor: { speed: 0.05, force: 1e5 } });
      w.advance(240);
      expect(at(w, lift).y).toBeCloseTo(2.16, 1);
      w.advance(360);
      expect(w.jointState(hinge).position).toBeCloseTo(0.5, 2);
      expect([at(w, lift).y > 2.19, w.asleep(lift), w.asleep(arm)]).toEqual([true, true, false]);
      w.dispose();
    });
    it('sleeps, and wakes for a touch, a push or a change underneath', async () => {
      const w = await make();
      ground(w);
      const b = w.addBody(box([1, 1, 1], [0, 0.5, 0])), never = w.addBody(box([1, 1, 1], [5, 0.5, 0], { canSleep: false }));
      w.advance(200);
      expect([w.asleep(b), w.asleep(never)]).toEqual([true, false]);
      w.applyImpulse(b, [0, 400, 0]);
      expect(w.asleep(b)).toBe(false);
      w.advance(300);
      expect(w.asleep(b)).toBe(true);
      w.addBody({ shape: { kind: 'sphere', radius: 0.4 }, position: [0, 3, 0], density: 3000 });
      let woke = false;
      w.on('after', () => (woke ||= !w.asleep(b)));
      w.advance(60);
      expect(woke).toBe(true);
      w.dispose();
    });
  });

  describe('repeatability', () => {
    const busy = async (): Promise<PhysicsWorld> => {
      const w = await make({ water: { heightAt: (x, z, t) => 0.2 * Math.sin(x + t) + (z > 6 ? 0.8 : -9) } });
      ground(w);
      for (let i = 0; i < 24; i++)
        w.addBody({
          shape: i % 3 ? { kind: 'box', size: [0.6, 0.4, 0.8] } : { kind: 'sphere', radius: 0.3 }, position: [(i % 4) * 0.5, 1 + i * 0.4, (i % 5) * 0.3], rotation: about([1, 0, 0], i),
          restitution: 0.2, hitImpulse: i % 2 ? 1 : 0,
        });
      const chain = [w.addBody(box([0.2, 0.2, 0.2], [-4, 5, 0], { kind: 'static' }))];
      for (let i = 1; i < 6; i++) {
        chain.push(w.addBody({ shape: { kind: 'capsule', radius: 0.1, height: 0.5 }, position: [-4 + i * 0.5, 5, 0], rotation: about([0, 0, 1], Math.PI / 2) }));
        w.addJoint({ kind: i === 3 ? 'hinge' : 'ball', a: chain[i - 1], b: chain[i], anchor: [-4.25 + i * 0.5, 5, 0], axis: [0, 0, 1], hold: { stiffness: 20, damping: 2, force: 50 } } as PhysicsJointSpec);
      }
      const ram = w.addBody(box([1, 1, 3], [-6, 0.6, 1], { kind: 'kinematic' }));
      w.on('before', (e) => w.moveTo(ram, [-6 + 5 * Math.sin(e.time), 0.6, 1]));
      w.addBody(box([1, 0.3, 1], [2, 1.5, 9]));
      w.addBody(box([4, 4, 4], [0, 2, 0], { kind: 'static', sensor: true }));
      w.addCharacter({ position: [4, 0, 0] }).walk(-1.5, 0.2);
      return w;
    };
    it('gives the same bits for the same inputs', async () => {
      const [a, b] = [await busy(), await busy()];
      a.advance(400);
      for (let i = 0; i < 400; i++) b.advance();
      expect(all(a)).toEqual(all(b));
      a.dispose();
      b.dispose();
    });
    it('goes on from a snapshot to the bit, in the same world, another one, and after storage', async () => {
      const a = await busy();
      a.advance(130);
      const saved = a.snapshot();
      const listen = (w: PhysicsWorld): string[] => {
        const list: string[] = [];
        for (const name of ['enter', 'exit', 'hit'] as const) w.on(name, (e) => list.push(name + JSON.stringify(e)));
        return list;
      };
      const first = listen(a);
      a.advance(200);
      const wanted = all(a), told = first.splice(0);
      expect(told.length).toBeGreaterThan(0);
      a.restore(saved);
      expect(a.tick).toBe(130);
      a.advance(200);
      expect(all(a)).toEqual(wanted);
      expect(first).toEqual(told);
      // Another world, from stored text, with other things in it already.
      const b = await make({ water: { heightAt: (x, z, t) => 0.2 * Math.sin(x + t) + (z > 6 ? 0.8 : -9) } });
      b.addBody(box([1, 1, 1], [0, 0, 0]));
      b.restore(decodePhysicsSnapshot(encodePhysicsSnapshot(saved)));
      const ram = b.bodies().find((id) => b.bodyKind(id) === 'kinematic' && !b.characters().some((c) => c.body === id))!;
      b.on('before', (e) => b.moveTo(ram, [-6 + 5 * Math.sin(e.time), 0.6, 1]));
      const second = listen(b);
      b.advance(200);
      expect(all(b)).toEqual(wanted);
      expect(second).toEqual(told);
      expect(b.characters()[0].position.toArray()).toEqual(a.characters()[0].position.toArray());
      a.dispose();
      b.dispose();
    });
    it('refuses a snapshot it can not use', async () => {
      const w = await make();
      w.addBody(box([1, 1, 1], [0, 5, 0]));
      const s = w.snapshot();
      expect(() => w.restore({ ...s, backend: 'another' })).toThrow(/another/);
      expect(() => w.restore({ ...s, version: '0.0.1' })).toThrow(/0\.0\.1/);
      expect(() => w.restore({ ...s, state: s.state.slice(0, s.state.length >> 1) })).toThrow(/cut short/);
      const text = encodePhysicsSnapshot(s);
      expect(() => decodePhysicsSnapshot(text.slice(0, text.length - 9))).toThrow();
      expect(() => decodePhysicsSnapshot('{"format":7}')).toThrow();
      w.advance(2);
      expect(w.tick).toBe(2);
      w.dispose();
    });
  });

  describe('under attack', () => {
    const deepest = (w: PhysicsWorld): number => Math.max(0, ...w.contacts().map((c) => -c.separation));
    const random = (seed: number) => (from: number, to: number): number => from + ((seed = (seed * 16807) % 2147483647) / 2147483647) * (to - from);
    const spin = (r: (a: number, b: number) => number): [number, number, number, number] => [r(-1, 1), r(-1, 1), r(-1, 1), r(-1, 1)];

    it('piles of crates, rods, plates, needles and splinters come to rest on top of each other', async () => {
      const needle = [-1, 0, 0, 1, 0, 0, 0, 0.05, 0.05, 0, -0.05, 0.05, 0, 0, -0.06];
      const kinds: Record<string, (r: (a: number, b: number) => number) => PhysicsShape> = {
        crates: (r) => ({ kind: 'box', size: [r(0.3, 0.8), r(0.3, 0.8), r(0.3, 0.8)] }),
        rods: () => ({ kind: 'box', size: [2, 0.06, 0.06] }),
        plates: () => ({ kind: 'box', size: [1, 0.05, 1] }),
        needles: () => ({ kind: 'convex', points: needle }),
        splinters: (r) => ({ kind: 'convex', points: Array.from({ length: 24 }, (_, i) => r(-0.5, 0.5) * [1.6, 0.2, 0.8][i % 3]) }),
      };
      for (const [kind, shape] of Object.entries(kinds)) {
        const w = await make(), r = random(3);
        ground(w);
        const bodies = Array.from({ length: 30 }, (_, i) => w.addBody({ shape: shape(r), position: [r(-0.5, 0.5), 1 + i * 0.2, r(-0.5, 0.5)], rotation: spin(r) }));
        w.advance(1200);
        expect(w.stats().awake, kind).toBe(0);
        // Thinner than any of them: nothing has sunk into another.
        expect(deepest(w), kind).toBeLessThan(0.025);
        for (const b of bodies) expect(at(w, b).y, kind).toBeGreaterThan(-0.02);
        w.dispose();
      }
    });

    it('holds a hundred times its weight, and more with more substeps', async () => {
      for (const [ratio, substeps, sinks] of [[10, 4, 0.01], [100, 4, 0.05], [300, 12, 0.12]] as const) {
        const w = await make({ substeps });
        ground(w);
        const light = w.addBody(box([1, 1, 1], [0, 0.5, 0], { mass: 10 })), heavy = w.addBody(box([1, 1, 1], [0, 1.5, 0], { mass: 10 * ratio }));
        w.advance(600);
        expect(1.5 - at(w, heavy).y, `1:${ratio}`).toBeLessThan(sinks);
        expect(Math.hypot(at(w, light).x, at(w, light).z), `1:${ratio}`).toBeLessThan(0.05);
        w.dispose();
      }
    });

    it('needs only one point to stand a spike on its flat tip', async () => {
      const w = await make();
      ground(w);
      const spike = w.addBody({ shape: { kind: 'convex', points: [-0.1, -1, -0.1, 0.1, -1, -0.1, 0.1, -1, 0.1, -0.1, -1, 0.1, -0.6, 1, -0.6, 0.6, 1, -0.6, 0.6, 1, 0.6, -0.6, 1, 0.6] }, position: [0, 1.02, 0] });
      w.advance(400);
      expect(at(w, spike).y).toBeCloseTo(1, 1);
      expect(w.asleep(spike)).toBe(true);
      w.dispose();
    });

    it('a crowd of bouncing bullets stays inside a corner of two thin walls', async () => {
      const w = await make({ gravity: [0, 0, 0] });
      w.addBody(box([0.02, 4, 10], [5, 0, 0], { kind: 'static' }));
      w.addBody(box([5, 4, 0.02], [2.5, 0, 5], { kind: 'static' }));
      const bullets = Array.from({ length: 30 }, (_, i) => w.addBody({ shape: { kind: 'sphere', radius: 0.03 }, position: [i * 0.05, 0, i * 0.05], velocity: [250, 0, 260], continuous: true, restitution: 0.9 }));
      w.advance(60);
      expect(bullets.filter((b) => at(w, b).z > 5 && at(w, b).x < 5 && at(w, b).x > 0)).toEqual([]);
      expect(bullets.filter((b) => at(w, b).x > 5 && Math.abs(at(w, b).z) < 5)).toEqual([]);
      w.dispose();
    });

    it('stops bullets at a mesh one triangle thick and at a compound, wherever they hit', async () => {
      const w = await make({ gravity: [0, 0, 0] });
      w.addBody({ kind: 'static', shape: { kind: 'mesh', vertices: [0, -9, -30, 0, 9, -30, 0, 9, 30, 0, -9, 30], indices: [0, 3, 2, 0, 2, 1] }, position: [5, 0, 0] });
      w.addBody({ kind: 'static', shape: [{ kind: 'box', size: [0.02, 2, 30], offset: [0, 0, -15] }, { kind: 'box', size: [0.02, 2, 30], offset: [0, 0, 15] }], position: [5, 20, 0] });
      const bullets = Array.from({ length: 80 }, (_, i) =>
        w.addBody({ shape: { kind: 'sphere', radius: 0.02 }, position: [(i % 13) * 0.09, i % 2 ? 0 : 20, (i >> 1) - 20], velocity: [390, 0, 0], continuous: true }));
      w.advance(30);
      expect(bullets.filter((b) => at(w, b).x > 5)).toEqual([]);
      w.dispose();
    });

    it('a fast driven body takes along what is in its way, asleep or not', async () => {
      const w = await make();
      ground(w);
      const crate = w.addBody(box([1, 1, 1], [0, 0.5, 0]));
      w.advance(120);
      expect(w.asleep(crate)).toBe(true);
      const ram = w.addBody(box([0.2, 2, 2], [-10, 1, 0], { kind: 'kinematic', velocity: [120, 0, 0] }));
      w.advance(20);
      expect(at(w, crate).x).toBeGreaterThan(at(w, ram).x);
      expect(speed(w, crate).x).toBeGreaterThan(100);
      w.dispose();
    });

    it('slides over the seams of a mesh with every shape', async () => {
      const w = await make(), n = 20, vertices: number[] = [], indices: number[] = [];
      for (let i = 0; i < (n + 1) ** 2; i++) vertices.push((i % (n + 1)) - 10, 0, Math.floor(i / (n + 1)) - 10);
      for (let z = 0; z < n; z++)
        for (let x = 0; x < n; x++) {
          const i = z * (n + 1) + x;
          indices.push(i, i + n + 1, i + 1, i + 1, i + n + 1, i + n + 2);
        }
      w.addBody({ kind: 'static', shape: { kind: 'mesh', vertices, indices }, friction: 0 });
      const shapes: [PhysicsShape, number][] = [
        [{ kind: 'sphere', radius: 0.3 }, 0.3], [{ kind: 'capsule', radius: 0.2, height: 1 }, 0.5], [{ kind: 'box', size: [0.8, 0.4, 0.8] }, 0.2],
        [{ kind: 'convex', points: [-0.4, -0.2, -0.4, 0.4, -0.2, -0.4, 0.4, -0.2, 0.4, -0.4, -0.2, 0.4, 0, 0.4, 0] }, 0.2],
      ];
      for (const [shape, height] of shapes) {
        const b = w.addBody({ shape, position: [-9, height, 0.37], velocity: [7, 0, 0.13], friction: 0, linearDamping: 0, angularDamping: 0 });
        let off = 0;
        const stop = w.on('after', () => (off = Math.max(off, Math.abs(at(w, b).y - height), Math.abs(speed(w, b).z - 0.13))));
        w.advance(120);
        stop();
        expect(off, shape.kind).toBeLessThan(0.002);
        w.removeBody(b);
      }
      w.dispose();
    });

    it('sensors on moving bodies go with them', async () => {
      const w = await make({ gravity: [0, 0, 0] });
      const still = { linearDamping: 0, angularDamping: 0 };
      const car = w.addBody(box([2, 1, 1], [0, 0, 0], { mass: 100, velocity: [5, 0, 0], ...still }));
      const nose = w.addBody(box([1, 1, 1], [2, 0, 0], { mass: 0.1, sensor: true, velocity: [5, 0, 0], ...still }));
      w.addJoint({ kind: 'fixed', a: car, b: nose, anchor: [1.5, 0, 0] });
      const wall = w.addBody(box([1, 1, 1], [8, 0, 0], { kind: 'kinematic' })), seen: PhysicsBodyId[] = [];
      w.on('enter', (e) => e.sensor === nose && seen.push(e.other));
      w.advance(30);
      expect(at(w, nose).x).toBeCloseTo(4.5, 1);
      expect(seen).toEqual([]);
      w.advance(40);
      expect(seen).toEqual([wall]);
      w.dispose();
    });

    it('bodies may come and go inside any event', async () => {
      const w = await make();
      ground(w);
      const zone = w.addBody(box([4, 4, 4], [20, 2, 0], { kind: 'static', sensor: true }));
      for (let i = 0; i < 8; i++) {
        w.addBody(box([1, 1, 1], [0, 1 + i * 1.2, 0], { hitImpulse: 1, tag: 'glass' }));
        w.addBody(box([0.5, 0.5, 0.5], [20, 5 + i, 0]));
      }
      let entered = 0, left = 0, broken = 0;
      w.on('hit', (e) => {
        for (const b of [e.a, e.b])
          if (w.hasBody(b) && w.bodyTag(b) === 'glass') {
            const p = at(w, b);
            w.removeBody(b);
            broken++;
            w.addBody(box([0.3, 0.3, 0.3], p.toArray()));
          }
      });
      w.on('enter', (e) => {
        entered++;
        if (w.hasBody(e.other)) w.removeBody(e.other);
      });
      w.on('exit', () => left++);
      w.on('before', (e) => e.tick === 200 && w.removeBody(zone));
      w.advance(300);
      expect([broken, entered, left]).toEqual([8, 8, 8]);
      expect(w.bodies().length).toBe(9);
      w.dispose();
    });

    it('one bad listener does not break the world', async () => {
      const w = await make();
      const b = w.addBody(box([1, 1, 1], [0, 50, 0]));
      const stop = w.on('before', () => {
        throw new Error('oops');
      });
      expect(() => w.advance()).toThrow('oops');
      stop();
      const again = w.on('after', () => expect(() => w.advance()).toThrow(/own events/));
      w.advance(30);
      again();
      expect(at(w, b).y).toBeLessThan(49);
      w.dispose();
    });

    it('gravity can change: sleepers wake, and a snapshot keeps it', async () => {
      const w = await make();
      ground(w);
      const b = w.addBody(box([1, 1, 1], [0, 0.5, 0]));
      w.advance(120);
      expect(w.asleep(b)).toBe(true);
      const saved = w.snapshot();
      w.gravity.set(0, 5, 0);
      w.advance(60);
      expect(at(w, b).y).toBeGreaterThan(2);
      w.restore(saved);
      expect(w.gravity.y).toBe(-9.81);
      expect(w.asleep(b)).toBe(true);
      w.dispose();
    });

    it('refuses numbers that are not numbers, sizes of nothing and use after dispose, and is none the worse for it', async () => {
      const w = await make();
      ground(w);
      const b = w.addBody(box([1, 1, 1], [0, 0.5, 0])), k = w.addBody(box([1, 1, 1], [9, 5, 0], { kind: 'kinematic' }));
      const a = w.addBody(box([1, 1, 1], [0, 9, 0], { kind: 'static' })), c = w.addCharacter({ position: [5, 0, 0] });
      const count = w.bodies().length, solid = (shape: unknown): (() => unknown) => () => w.addBody({ kind: 'static', shape: shape as PhysicsShape });
      const bad: (() => unknown)[] = [
        () => w.setVelocity(b, [NaN, 0, 0]), () => w.setSpin(b, [0, Infinity, 0]), () => w.applyImpulse(b, [NaN, 0, 0]), () => w.applyImpulse(b, [1, 0, 0], [NaN, 0, 0]),
        () => w.applyForce(b, [0, NaN, 0]), () => w.applyTorque(b, [0, NaN, 0]), () => w.teleport(b, [NaN, 0, 0]), () => w.teleport(b, [0, 0, 0], [0, 0, 0, 0]), () => w.moveTo(k, [NaN, 0, 0]),
        () => w.raycast([0, 0, 0], [0, 0, 0], 1), () => w.raycast([NaN, 0, 0], [1, 0, 0], 1), () => w.raycast([0, 0, 0], [1, 0, 0], NaN), () => w.step(NaN), () => w.step(-1), () => w.advance(-1), () => w.advance(1.5),
        solid(undefined), solid([]), solid({ kind: 'cone' }), solid({ kind: 'sphere', radius: 0 }), solid({ kind: 'sphere', radius: NaN }), solid({ kind: 'box', size: [1, -1, 1] }),
        solid({ kind: 'capsule', radius: 0.5, height: 1 }), solid({ kind: 'capsule', radius: 0.5, height: Infinity }), solid({ kind: 'convex', points: [0, 0, 0] }), solid({ kind: 'convex', points: Array(12).fill(1) }),
        solid({ kind: 'mesh', vertices: [], indices: [] }), solid({ kind: 'mesh', vertices: [0, 0, 0, 1, 0, 0, 0, 0, 1], indices: [0, 1, 3] }), solid({ kind: 'mesh', vertices: [0, 0, NaN, 1, 0, 0, 0, 0, 1], indices: [0, 1, 2] }),
        solid({ kind: 'heightfield', columns: 1, rows: 2, heights: [0, 0], size: [1, 1] }), solid({ kind: 'heightfield', columns: 2, rows: 2, heights: [0, 0, 0, NaN], size: [1, 1] }), solid({ kind: 'heightfield', columns: 2, rows: 2, heights: [0, 0, 0, 0], size: [0, 1] }),
        () => w.addBody(box([1, 1, 1], [0, 0, 0], { mask: NaN })), () => w.addBody(box([1, 1, 1], [0, 0, 0], { layer: 16 })), () => w.addBody(box([1, 1, 1], [0, 0, 0], { friction: -1 })), () => w.addBody(box([1, 1, 1], [0, 0, 0], { mass: Infinity })),
        ...[{ radius: NaN }, { mass: 0 }, { gravityScale: NaN }, { stepHeight: Infinity }, { push: -1 }, { maxSlope: 90 }].map((more) => () => w.addCharacter({ position: [0, 0, 0], ...more })), () => c.walk(NaN, 0),
        () => w.addJoint({ kind: 'hinge', a, b, anchor: [0, 1, 0], axis: [0, 0, 0] }), () => w.addJoint({ kind: 'hinge', a, b, anchor: [0, 1, 0], axis: [0, 0, 1], limits: [1, -1] }), () => w.addJoint({ kind: 'ball', a, b, anchor: [0, NaN, 0] }),
        () => w.addJoint({ kind: 'spring', a, b, anchorA: [0, 1, 0], anchorB: [0, 1, 0], stiffness: NaN, damping: 0 }),
      ];
      bad.forEach((f, i) => expect(f, `${i}: ${f}`).toThrow(RangeError));
      expect(c.jump(NaN)).toBe(false);
      w.gravity.set(NaN, 0, 0);
      expect(() => w.advance()).toThrow(RangeError);
      w.gravity.set(0, -9.81, 0);
      expect([w.bodies().length, w.joints().length]).toEqual([count, 0]);
      w.advance(60);
      expect(at(w, b).y).toBeCloseTo(0.5, 2);
      w.dispose();
      for (const f of [() => w.addBody(box([1, 1, 1], [0, 0, 0])), () => w.advance(), () => w.raycast([0, 0, 0], [1, 0, 0], 1), () => w.snapshot(), () => w.stats()]) expect(f).toThrow(/disposed/);
      w.dispose();
    });

    it('triangles with no area do no harm', async () => {
      const w = await make();
      w.addBody({ kind: 'static', shape: { kind: 'mesh', vertices: [-5, 0, -5, 5, 0, -5, 5, 0, 5, -5, 0, 5, 1, 0, 1], indices: [0, 3, 1, 1, 3, 2, 4, 4, 4, 0, 0, 1, 0, 1, 0] } });
      const b = w.addBody(box([1, 1, 1], [1, 1, 1]));
      w.advance(200);
      expect(at(w, b).distanceTo(new Vector3(1, 0.5, 1))).toBeLessThan(0.02);
      w.dispose();
    });

    it('stays true to the bit through a storm of random orders, rollbacks and saves', async () => {
      const storm = async (seed: number, how: 'plain' | 'saved' | 'back'): Promise<number[]> => {
        const w = await make({ water: { heightAt: (x) => (x > 4 ? 0.8 : -Infinity) } }), r = random(seed);
        ground(w);
        const loose = (): PhysicsBodyId[] => w.bodies().filter((b) => w.bodyKind(b) === 'dynamic');
        const some = (): PhysicsBodyId | undefined => loose()[Math.floor(r(0, loose().length))];
        const orders: (() => void)[] = [
          () => void w.addBody({
            shape: ([{ kind: 'box', size: [r(0.2, 1), r(0.2, 1), r(0.2, 1)] }, { kind: 'sphere', radius: r(0.1, 0.5) }, { kind: 'capsule', radius: 0.2, height: r(0.6, 1.4) }, { kind: 'convex', points: Array.from({ length: 30 }, () => r(-0.5, 0.5)) }] as PhysicsShape[])[Math.floor(r(0, 4))],
            position: [r(-3, 6), r(1, 5), r(-3, 3)], rotation: spin(r), velocity: [r(-9, 9), 0, r(-9, 9)], continuous: r(0, 1) > 0.7, restitution: r(0, 0.6), hitImpulse: 5, sensor: r(0, 1) > 0.9,
          }),
          () => loose().length > 12 && w.removeBody(some()!),
          () => some() && w.applyImpulse(some()!, [r(-200, 200), r(0, 300), r(-200, 200)], [r(-1, 1), r(0, 1), r(-1, 1)]),
          () => some() && w.teleport(some()!, [r(-3, 6), r(0, 4), r(-3, 3)], spin(r)),
          () => {
            const a = some(), b = some();
            if (a && b && a !== b) w.addJoint(r(0, 1) > 0.5 ? { kind: 'ball', a, b, anchor: at(w, a) } : { kind: 'spring', a, b, anchorA: at(w, a), anchorB: at(w, b), stiffness: 200, damping: 5 });
          },
          () => w.joints().length > 0 && w.removeJoint(w.joints()[0]),
        ];
        for (let i = 0; i < 150; i++) {
          orders[Math.floor(r(0, orders.length))]();
          const saved = how !== 'plain' && i % 10 === 0 ? w.snapshot() : null;
          if (saved && how === 'back') {
            // Go on, change our mind, and go back.
            w.advance(5);
            if (loose().length) w.removeBody(loose()[0]);
            w.addBody(box([1, 1, 1], [0, 3, 0]));
            w.advance(5);
            w.restore(i % 20 ? saved : decodePhysicsSnapshot(encodePhysicsSnapshot(saved)));
          }
          w.advance(3);
        }
        const out = all(w);
        w.dispose();
        return out;
      };
      for (const seed of [11, 222, 3333, 1221]) {
        const straight = await storm(seed, 'saved');
        expect(straight.every(Number.isFinite)).toBe(true);
        expect(await storm(seed, 'back'), `seed ${seed}`).toEqual(straight);
        // With Rapier taking a snapshot counts as an input once there have been joints.
        if (name === 'builtin') expect(await storm(seed, 'plain'), `seed ${seed}`).toEqual(straight);
      }
    });
  });

  it('going back finds the right character, and one that is gone can do no harm', async () => {
    const a = await make(), b = await make();
    a.addBody(box([20, 1, 20], [0, -0.5, 0], { kind: 'static' }));
    a.addCharacter({ position: [1, 0, 0], height: 1.2 });
    const stale = b.addCharacter({ position: [2, 0, 3] });
    b.restore(a.snapshot());
    b.advance(30);
    const [now] = b.characters();
    expect(now).not.toBe(stale);
    expect(b.characters().length).toBe(1);
    expect(now.position.x).toBeCloseTo(1, 3);
    expect(now.grounded).toBe(true);
    expect(() => stale.teleport([0, 0, 0])).toThrow('no longer');
    // An ID that belongs to something else after going back.
    const w = await make(), empty = w.snapshot(), c = w.addCharacter({ position: [0, 0, 0] });
    w.restore(empty);
    const ball = w.addBody({ shape: { kind: 'sphere', radius: 1 } });
    expect(ball).toBe(c.body);
    c.remove();
    expect(w.hasBody(ball)).toBe(true);
    for (const x of [a, b, w]) x.dispose();
  });

  it('a continuous body doesn’t clip a post beside its middle, and still slides and rolls freely', async () => {
    const w = await make({ gravity: [0, 0, 0] });
    for (const [i, off] of [0, 0.1, 0.2, 0.27, 0.31].entries()) {
      w.addBody({ kind: 'static', shape: { kind: 'sphere', radius: 0.1 }, position: [0, off, i * 5] });
      const ball = w.addBody({ shape: { kind: 'sphere', radius: 0.25 }, position: [-2.5, 0, i * 5], velocity: [300, 0, 0], linearDamping: 0, continuous: true });
      w.advance();
      expect(at(w, ball).x, `${off} m beside the middle`).toBeLessThan(0.1);
    }
    w.dispose();
    const far = async (continuous: boolean): Promise<number[]> => {
      const g = await make();
      ground(g, { friction: 0 });
      const things = [box([1, 0.05, 1], [0, 0.025, 0]), { shape: { kind: 'sphere', radius: 0.25 }, position: [0, 0.25, 5] } as PhysicsBodySpec].map((s) => g.addBody({ ...s, velocity: [40, 0, 0], friction: 0, linearDamping: 0, continuous }));
      g.advance(60);
      const out = things.map((b) => at(g, b).x);
      g.dispose();
      return out;
    };
    for (const [i, x] of (await far(true)).entries()) expect(x, `${i}`).toBeCloseTo((await far(false))[i], 1);
  });

  it('a refused step from an event costs no time, and options that don’t fit are refused', async () => {
    const w = await make(), b = w.addBody(box([1, 1, 1], [0, 50, 0]));
    w.on('before', () => expect(() => w.step(1 / 120)).toThrow('own events'));
    expect(w.step(2 / 60)).toBe(2);
    expect(w.alpha).toBeCloseTo(0, 6);
    const y = at(w, b).y, other = await make({ step: 1 / 30 }), finer = await make({ substeps: 8 });
    for (const x of [other, finer]) {
      const mine = x.addBody(box([1, 1, 1], [0, 3, 0]));
      expect(() => x.restore(w.snapshot())).toThrow('snapshot was made with');
      expect(at(x, mine).y).toBe(3);
      x.dispose();
    }
    expect(at(w, b).y).toBe(y);
    w.dispose();
  });

  it('a joint whose bodies were torn far apart pulls them together, and does not whirl them round', async () => {
    const w = await make();
    ground(w);
    const a = w.addBody(box([1, 0.4, 0.4], [0, 2, 0])), b = w.addBody(box([1, 0.4, 0.4], [1.2, 2, 0]));
    const j = w.addJoint({ kind: 'ball', a, b, anchor: [0.6, 2, 0] }), p = new Vector3(), q = new Vector3();
    w.teleport(b, [8, 3, 5], about([0, 1, 0], 2));
    let most = 0;
    w.on('after', () => (most = Math.max(most, speed(w, a).length(), speed(w, b).length())));
    w.advance(300);
    w.jointAnchors(j, p, q);
    expect(p.distanceTo(q)).toBeLessThan(0.01);
    expect(most).toBeLessThan(name === 'builtin' ? 25 : 400);
    w.dispose();
  });

  it('can be disposed of from any event, and the step ends there', async () => {
    for (const event of ['before', 'after', 'enter', 'hit'] as const)
      for (const run of [(w: PhysicsWorld) => w.advance(60), (w: PhysicsWorld) => w.step(1)]) {
        const w = await make({ maxSteps: 60 });
        ground(w);
        w.addBody(box([1, 1, 1], [0, 1, 0], { hitImpulse: 1 }));
        w.addBody(box([3, 3, 3], [0, 0, 0], { kind: 'static', sensor: true }));
        w.addCharacter({ position: [3, 0, 0] });
        let told = 0;
        w.on(event, () => {
          told++;
          w.dispose();
        });
        run(w);
        expect(told, event).toBe(1);
        expect(() => w.advance(), event).toThrow(/disposed/);
      }
  });

  it('says what is wrong with a bad body or joint', async () => {
    const w = await make();
    const mesh: PhysicsShape = { kind: 'mesh', vertices: [0, 0, 0, 1, 0, 0, 0, 0, 1], indices: [0, 2, 1] };
    expect(() => w.addBody({ shape: mesh })).toThrow(/dynamic/i);
    expect(() => w.addBody(box([1, 0, 1], [0, 0, 0]))).toThrow();
    expect(() => w.addBody(box([1, 1, 1], [NaN, 0, 0]))).toThrow();
    expect(() => w.addBody(box([1, 1, 1], [0, 0, 0], { mass: -1 }))).toThrow();
    expect(() => w.addBody({ shape: { kind: 'convex', points: [0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0] } })).toThrow();
    const a = w.addBody(box([1, 1, 1], [0, 0, 0]));
    expect(() => w.addJoint({ kind: 'fixed', a, b: a, anchor: [0, 0, 0] })).toThrow();
    expect(() => w.addJoint({ kind: 'fixed', a, b: 12345, anchor: [0, 0, 0] })).toThrow();
    expect(() => w.moveTo(a, [0, 1, 0])).toThrow(/kinematic/i);
    expect(w.bodies()).toEqual([a]);
    w.dispose();
  });

  it('is drawn as lines: shapes, joints and contacts, in one call', async () => {
    const w = await make();
    const g = ground(w), b = w.addBody(box([1, 1, 1], [0, 0.5, 0]));
    w.addJoint({ kind: 'spring', a: g, b, anchorA: [0, 0, 0], anchorB: [0, 0.5, 0], stiffness: 1, damping: 0 });
    w.advance(10);
    const view = createPhysicsDebugView(w);
    view.update();
    const count = (): number => view.object.geometry.drawRange.count;
    const everything = count(), boxes = 2 * 24;
    expect(everything).toBeGreaterThan(boxes);
    const inside = view.object.geometry.getAttribute('position');
    expect(Number.isFinite(inside.getX(0))).toBe(true);
    view.show.joints = view.show.contacts = false;
    view.update();
    expect(count()).toBe(boxes);
    view.show.shapes = false;
    view.update();
    expect(count()).toBe(0);
    expect(view.object.visible).toBe(false);
    view.dispose();
    w.dispose();
  });

  it(`names itself ${name}`, async () => {
    const w = await make();
    expect(w.backend).toBe(name);
    w.dispose();
  });
});

describe('physics world', () => {
  // A stored snapshot goes on only with the solver that made it. This fails when a change to the built-in one alters its
  // snapshots or its results: then raise `version` in builtin.ts, so that older ones are refused, and write the new pair here.
  it('has a version that stands for exactly these bits, on every machine', () => {
    const w = createPhysicsWorld({ water: { heightAt: (x) => (x > 6 ? 1 : -9) } });
    ground(w);
    for (let i = 0; i < 12; i++) w.addBody({ shape: i % 2 ? { kind: 'box', size: [0.6, 0.4, 0.8] } : { kind: 'convex', points: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1] }, position: [(i % 3) * 0.5, 1 + i * 0.5, 0], rotation: [0.6, 0, 0.8 * (i % 2), 1] });
    const post = w.addBody(box([0.2, 0.2, 0.2], [-3, 4, 0], { kind: 'static' })), arm = w.addBody({ shape: { kind: 'capsule', radius: 0.1, height: 1 }, position: [-3, 3.4, 0], velocity: [3, 0, 1] });
    w.addJoint({ kind: 'hinge', a: post, b: arm, anchor: [-3, 3.9, 0], axis: [0, 0, 1], limits: [-1, 1], motor: { speed: 2, force: 5 } });
    w.addBody(box([1, 0.5, 1], [8, 2, 0]));
    w.addCharacter({ position: [4, 0, 0] }).walk(-1.5, 0.2);
    w.advance(90);
    const s = w.snapshot(), sum = (data: string | Uint8Array): string => createHash('sha256').update(data).digest('hex').slice(0, 16);
    w.advance(60);
    expect([s.version, sum(encodePhysicsSnapshot(s)), sum(JSON.stringify(all(w)))]).toEqual(['1', '8ae1574e203102be', 'fb72bde6c6cc547e']);
    w.dispose();
  });

  it('needs no backend it was not given, and says so when it gets something else', async () => {
    await expect(createRapierWorld({} as never)).rejects.toThrow(/rapier/i);
    await expect(createRapierWorld(Promise.reject(new Error('offline')))).rejects.toThrow('offline');
  });

  it('names Rapier only as a type, so no package that leaves it out pays for it', () => {
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(join(dir, f.name)) : [join(dir, f.name)]));
    const src = join(__dirname, '../src');
    for (const f of files(src)) {
      const text = readFileSync(f, 'utf8');
      for (const line of text.replace(/\/\*[^]*?\*\//g, '').split('\n')) if (/(from|import)\s*\(?\s*['"]@dimforge/.test(line)) expect(line, f).toMatch(/^import type |^ .*new TypeError/);
      // Browsers may round these differently, which would end replays and lockstep.
      if (f.includes('physics/world') && !f.endsWith('debugView.ts')) expect(text.replace(/\/\*[^]*?\*\//g, '').match(/ \*\*=? |Math\.(sin|cos|tan|a?sinh?|a?cosh?|atan2?|hypot|pow|exp|log\w*|cbrt|random)\(/), f).toBeNull();
    }
  });
});
