/** Ropes, lines and cables: how they hang, sleep, pull and are drawn (`src/experimental/ropes/`). */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import * as Rapier from '@dimforge/rapier3d-deterministic-compat';
import { createPhysicsWorld, createRapierWorld, ROPE_STEP, RopeSim, RopeView, TowRope, type RopeSimOptions } from '../src/experimental/index';
import { Harbour, TOW_LENGTH } from '../examples/features/ropes/scene';

const at = (x: number, y: number, z = 0): { x: number; y: number; z: number } => ({ x, y, z });
const spots = (sim: RopeSim, id: number): THREE.Vector3[] => Array.from({ length: sim.points }, (_, i) => { const p = new THREE.Vector3(); sim.at(id, i / (sim.points - 1), p); return p; });
const long = (sim: RopeSim, id: number): number => spots(sim, id).reduce((sum, p, i, all) => (i ? sum + p.distanceTo(all[i - 1]) : 0), 0);
const flat = (options: RopeSimOptions = {}): RopeSim => new RopeSim({ ground: () => 0, ...options });
const run = (sim: { update(dt: number): void }, seconds: number, each?: (t: number) => void): void => { for (let i = 0; i < Math.round(seconds * 60); i++) { each?.(i / 60); sim.update(ROPE_STEP); } };

describe('a rope that hangs', () => {
  it('keeps its length and hangs as deep as a chain of that length does', () => {
    const sim = flat(), id = sim.add({ kind: 'power', from: at(0, 9), to: at(20, 9), length: 21 });
    expect(sim.settle(20)).toBeLessThan(1200);
    expect(Math.abs(long(sim, id) - 21) / 21).toBeLessThan(0.005);
    // A chain of length s over a span d: s = 2a·sinh(d/2a), its depth a·(cosh(d/2a) − 1).
    let lo = 1, hi = 1000;
    for (let i = 0; i < 80; i++) { const a = (lo + hi) / 2; if (2 * a * Math.sinh(10 / a) > 21) lo = a; else hi = a; }
    const deep = lo * (Math.cosh(10 / lo) - 1), p = at(0, 0);
    sim.at(id, 0.5, p);
    expect(Math.abs(9 - p.y - deep) / deep).toBeLessThan(0.03);
    expect(p.x).toBeCloseTo(10, 1);
  });

  it('is nearly straight when it is taut, and longer when its ends are further apart than it is long', () => {
    const sim = flat(), id = sim.add({ from: at(0, 6), to: at(20, 6), length: 20 }), over = sim.add({ from: at(0, 6, 3), to: at(24, 6, 3), length: 20 });
    sim.settle(20);
    // It gives a little: 3 to 4% of the way between the ends, no more.
    for (const r of [id, over]) for (const p of spots(sim, r)) expect(6 - p.y).toBeLessThan(0.8);
    expect(sim.tight(over)).toBeCloseTo(1.2, 5);
    expect(spots(sim, over)[16].x).toBeCloseTo(24, 9);
  });

  it('lies on the ground, never in it, and in a bow instead of a heap', () => {
    const sim = flat(), id = sim.add({ from: at(0, 0.4), to: at(2, 0.4), length: 3.4 });
    let low = Infinity;
    run(sim, 8, () => { for (const p of spots(sim, id)) low = Math.min(low, p.y); });
    expect(low).toBeGreaterThan(0.02);
    expect(sim.asleep(id)).toBe(true);
    const p = spots(sim, id);
    for (let i = 1; i < p.length - 1; i++) expect(p[i].clone().sub(p[i - 1]).angleTo(p[i + 1].clone().sub(p[i]))).toBeLessThan(1.35);
  });

  it.each([0, 5, 200])('hangs straight down from one end with %d kg on the other, and is not stretched', (load) => {
    const sim = flat(), id = sim.add({ from: at(1, 5), to: null, length: 3, load });
    sim.knock(id, 0.8, 3, 0, 0);
    let swing = 0;
    run(sim, 2, () => { swing = Math.max(swing, spots(sim, id)[13].x); });
    expect(swing).toBeGreaterThan(1.08);
    sim.settle(60);
    expect(sim.awake).toBe(0);
    expect(spots(sim, id)[16].distanceTo(new THREE.Vector3(1, 2, 0))).toBeLessThan(0.03);
  });

  it('leans with the wind, a light one more than a heavy one', () => {
    const lean = (weight: number): number => { const sim = flat(), id = sim.add({ from: at(0, 6), to: at(10, 6), length: 10.6, weight }); sim.setWind(0, 14); sim.settle(30); expect(sim.awake).toBe(0); return spots(sim, id)[8].z; };
    expect(lean(0.2)).toBeGreaterThan(lean(1) * 1.5);
    expect(lean(1)).toBeGreaterThan(lean(5) * 3);
    expect(lean(5)).toBeGreaterThan(0.02);
  });

  it('is slower and lighter in the water', () => {
    const fall = (water: number): number => { const sim = new RopeSim({ water: () => water }), id = sim.add({ from: at(0, 0), to: at(4, 0), length: 4.4 }); sim.settle(20); sim.tie(id, 'to', null); run(sim, 0.7); return spots(sim, id)[16].y; };
    expect(fall(5)).toBeGreaterThan(fall(-50) + 0.4);
  });
});

/** The furthest a point of these ropes goes in one step, m. */
const leap = (sim: RopeSim, ids: readonly number[]): number => {
  let most = 0;
  for (const id of ids) for (let k = id * sim.points * 3; k < (id + 1) * sim.points * 3; k += 3) most = Math.max(most, Math.hypot(sim.now[k] - sim.before[k], sim.now[k + 1] - sim.before[k + 1], sim.now[k + 2] - sim.before[k + 2]));
  return most;
};

describe('ground with edges', () => {
  it('stops a rope at the side of a step: it neither jumps up through it nor keeps on jumping', () => {
    for (const length of [4, 7]) {
      const ground = (x: number): number => Math.floor(x / 0.3) * 0.17, sim = flat({ ground }), id = sim.add({ from: at(0, 1), to: at(3, 2.7), length });
      let most = 0;
      run(sim, 20, (t) => { if (t > 5) most = Math.max(most, leap(sim, [id])); });
      expect(most).toBeLessThan(0.1);
      expect(sim.asleep(id)).toBe(true);
    }
  });

  it('falls on where a map ends and there is no ground', () => {
    const sim = flat({ ground: (x) => (x > 2 ? NaN : 0) }), id = sim.add({ from: at(0, 1), to: at(4, 1), length: 6 });
    run(sim, 3);
    expect(sim.now.every(Number.isFinite)).toBe(true);
    expect(Math.min(...spots(sim, id).map((p) => p.y))).toBeLessThan(-0.3);
  });

  it('gives it no speed when the ground comes up under it', () => {
    let high = 0;
    const sim = flat({ ground: () => high }), id = sim.add({ from: at(0, 1), to: at(4, 1), length: 6 });
    sim.settle(20);
    high = 0.7;
    sim.wake();
    let top = 0;
    run(sim, 3, () => { top = Math.max(top, ...spots(sim, id).slice(1, 16).map((p) => p.y)); });
    expect(top).toBeLessThan(1.5); // thrown up it would reach 6 m
    expect(top).toBeGreaterThan(0.7);
  });
});

describe('ends that move', () => {
  it.each([[2, 60], [20, 60], [20, 144], [20, 50], [40, 20]])('sits on them as they are drawn, at %d m/s and %d pictures a second', (speed, rate) => {
    const sim = flat(), a = at(0, 1), b = at(4, 1), id = sim.add({ kind: 'tow', from: a, to: b, length: 4.2 }), p = at(0, 0), all = new Float32Array(17 * 4);
    let was = 0;
    for (let i = 0; i < rate * 3; i++) {
      a.x += speed / rate;
      b.x += speed / rate;
      sim.update(1 / rate);
      for (const [end, u] of [[a, 0], [b, 1]] as const) { sim.at(id, u, p); expect(Math.hypot(p.x - end.x, p.y - end.y)).toBeLessThan(1e-9); }
      sim.drawn(id, all, 0, 4);
      expect(all[64]).toBeCloseTo(b.x, 4);
      // And its middle goes along evenly.
      sim.at(id, 0.5, p);
      if (i > rate * 2) expect(Math.abs(p.x - was - speed / rate)).toBeLessThan(0.002);
      was = p.x;
    }
  });

  it('hangs anew between ends that were put somewhere else at once', () => {
    const sim = flat(), a = at(0, 3), b = at(4, 3), id = sim.add({ from: a, to: b, length: 5 });
    sim.settle(20);
    a.x = 500;
    b.x = 504;
    sim.rehang(id);
    let most = 0;
    run(sim, 3, () => { most = Math.max(most, leap(sim, [id]), long(sim, id) / 5 - 1); });
    expect(most).toBeLessThan(0.05);
    expect(sim.asleep(id)).toBe(true);
  });
});

describe('sleep', () => {
  it('sleeps in a rest that is one: nothing moves and nothing is reported', () => {
    const sim = flat(), id = sim.add({ from: at(0, 4), to: at(5, 4), length: 5.6 });
    sim.settle(20);
    const was = Array.from(sim.now), changes = sim.changes;
    run(sim, 5);
    expect(Array.from(sim.now)).toEqual(was);
    expect(sim.changes).toBe(changes);
    expect(sim.asleep(id)).toBe(true);
  });

  it('wakes for an end that moves, a gust, a knock, a new length and a cut, and only the one concerned', () => {
    const boat = { position: at(5, 4), quaternion: { x: 0, y: 0, z: 0, w: 1 } }, sim = flat(), id = sim.add({ from: at(0, 4), to: { on: boat, at: [0, 0, 0] }, length: 5.6 }), other = sim.add({ from: at(0, 4, 5), to: at(5, 4, 5) });
    const wakes = (what: () => void, both = false): void => { sim.settle(30); expect(sim.awake).toBe(0); what(); run(sim, 1 / 30); expect(sim.asleep(id)).toBe(false); expect(sim.asleep(other)).toBe(!both); };
    wakes(() => { boat.position = at(5.1, 4); });
    wakes(() => sim.setWind(3, 0), true);
    wakes(() => sim.knock(id, 0.5, 0, 1, 0));
    wakes(() => sim.setLength(id, 6.5));
    sim.settle(30);
    sim.setWind(3.3, 0);
    expect(sim.awake).toBe(0); // a breath more
    wakes(() => sim.tie(id, 'to', null));
    sim.settle(30);
    expect(spots(sim, id)[16].x).toBeLessThan(5);
  });

  it('sleeps on when an end is let go that hangs free already, as a game may say in every frame', () => {
    const sim = flat(), id = sim.add({ from: at(0, 1), to: at(3, 1), length: 3.4 });
    run(sim, 20, () => sim.tie(id, 'to', null));
    expect(sim.asleep(id)).toBe(true);
  });

  it('follows an end that turns, and does not shiver on one that rocks', () => {
    const q = new THREE.Quaternion(), boat = { position: at(0, 1), quaternion: q }, sim = flat({ ground: () => -9 }), id = sim.add({ from: at(6, 2), to: { on: boat, at: [2, 0, 0] }, length: 4.6 });
    let jerk = 0;
    const seen: THREE.Vector3[] = [];
    run(sim, 12, (t) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.2 * Math.sin(t * 1.4));
      seen.push(spots(sim, id)[8]);
      const n = seen.length;
      if (t > 3) jerk = Math.max(jerk, seen[n - 1].clone().add(seen[n - 3]).addScaledVector(seen[n - 2], -2).length());
    });
    expect(spots(sim, id)[16].distanceTo(new THREE.Vector3(2, 0, 0).applyQuaternion(q).add(new THREE.Vector3(0, 1, 0)))).toBeLessThan(0.02);
    expect(jerk).toBeLessThan(0.004); // m in a frame's change of speed
  });
});

describe('the same steps', () => {
  const play = (sim: RopeSim, from: number, to: number): void => { for (let i = from; i < to; i++) { if (i === 50) sim.setWind(6, 2); if (i === 90) sim.knock(0, 0.4, 1, 2, 0); sim.update(i % 3 ? 1 / 60 : 1 / 45); } };
  const fresh = (): RopeSim => { const sim = flat(); for (let i = 0; i < 4; i++) sim.add({ from: at(0, 3, i), to: i === 3 ? null : at(4 + i, 2, i), length: 5 + i }); return sim; };

  it('give the same numbers, also from a save in the middle', () => {
    const a = fresh(), b = fresh();
    play(a, 0, 200);
    play(b, 0, 100);
    const save = JSON.parse(JSON.stringify(b.save())), c = fresh();
    c.restore(save);
    play(b, 100, 200);
    play(c, 100, 200);
    expect(Array.from(b.now)).toEqual(Array.from(a.now));
    expect(Array.from(c.now)).toEqual(Array.from(a.now));
    expect(c.alpha).toBe(a.alpha);
    expect(() => new RopeSim().restore(save)).toThrow('other ropes');
  });

  it('tie an end again that was cut after the save, or say that it must be tied', () => {
    const post = at(4, 3), sim = flat(), id = sim.add({ from: at(0, 3), to: post, length: 5 }), other = flat();
    sim.settle(20);
    const save = sim.save();
    sim.tie(id, 'to', null);
    run(sim, 2);
    sim.restore(save);
    sim.setWind(5, 0);
    run(sim, 2);
    expect(spots(sim, id)[16].distanceTo(new THREE.Vector3(4, 3, 0))).toBeLessThan(1e-9);
    other.add({ from: at(0, 3), to: null, length: 5 });
    expect(() => other.restore(save)).toThrow('tie the end `to`');
  });

  it('do not depend on the other ropes there are', () => {
    const one = flat(), many = flat(), spec = { from: at(0, 3), to: at(4, 2), length: 5 };
    one.add(spec);
    many.add(spec);
    many.add({ from: at(9, 9), to: null, length: 4 });
    run(one, 3);
    run(many, 3);
    expect(Array.from(many.now.subarray(0, 51))).toEqual(Array.from(one.now.subarray(0, 51)));
  });

  it('are no more than four in a long frame', () => {
    const a = fresh(), b = fresh();
    a.update(3);
    for (let i = 0; i < 4; i++) b.update(ROPE_STEP);
    expect(Array.from(a.now)).toEqual(Array.from(b.now));
  });

  it('says what cannot be', () => {
    const sim = flat({ capacity: 1 });
    expect(() => sim.add({ from: null, to: null })).toThrow('an end');
    expect(() => sim.add({ from: at(0, 1), to: null, length: 0 })).toThrow('a length');
    const id = sim.add({ from: at(0, 1), to: null });
    expect(() => sim.add({ from: at(0, 1), to: null })).toThrow('room for 1');
    sim.remove(id);
    expect(() => sim.at(id, 0, at(0, 0))).toThrow('no rope');
    expect(() => new RopeSim({ points: 2 })).toThrow('3 points');
  });

  it('refuses what is no number, and goes on as if it had not been said', () => {
    const post = at(4, 3), sim = flat(), id = sim.add({ from: at(0, 3), to: post, length: 5 }), spec = { from: at(0, 1), to: null };
    for (const wrong of [{ length: Infinity }, { weight: 0 }, { weight: NaN }, { radius: 0 }, { load: -1 }]) expect(() => sim.add({ ...spec, ...wrong })).toThrow(RangeError);
    expect(() => sim.add({ from: at(NaN, 1), to: null })).toThrow('nowhere');
    expect(sim.count).toBe(1);
    expect(() => sim.update(NaN)).toThrow('time step');
    expect(() => sim.setWind(NaN, 0)).toThrow('wind');
    expect(() => sim.setLength(id, Infinity)).toThrow('a length');
    expect(() => sim.knock(id, 0.5, NaN, 0, 0)).toThrow('knock');
    sim.update(-1);
    run(sim, 1);
    expect(sim.now.every(Number.isFinite)).toBe(true);
    expect(sim.alpha).toBeCloseTo(0, 6);
  });
});

describe('a rope that pulls', () => {
  const pair = (massA: number, massB: number, strength?: number) => {
    const world = createPhysicsWorld({ gravity: [0, 0, 0] }), box = { kind: 'box', size: [1, 1, 1] } as const;
    const a = world.addBody({ shape: box, mass: massA, position: [0, 0, 0] }), b = world.addBody({ shape: box, mass: massB, position: [-3, 0, 0] });
    const tow = new TowRope(world, { a, atA: [-0.5, 0, 0], b, atB: [0.5, 0, 0], length: 3, strength }), v = new THREE.Vector3(), p = new THREE.Vector3(), q = new THREE.Vector3();
    return { world, a, b, tow, speed: (id: number) => world.velocity(id, v).x, apart: () => world.position(a, p).x - world.position(b, q).x - 1 };
  };

  it('is slack, then takes the load along, and keeps the momentum there is', () => {
    // One flies along by itself: what the air of this world takes from it, it takes from the two as well.
    const t = pair(1000, 500), alone = t.world.addBody({ shape: { kind: 'box', size: [1, 1, 1] }, mass: 1000, position: [0, 0, 20] });
    for (const body of [t.a, alone]) t.world.setVelocity(body, [3, 0, 0]);
    for (let i = 0; i < 12; i++) t.world.step(1 / 60);
    expect(t.tow.pull).toBe(0);
    expect(t.speed(t.b)).toBe(0);
    let most = 0;
    for (let i = 0; i < 240; i++) { t.world.step(1 / 60); most = Math.max(most, t.apart()); }
    expect(t.speed(t.b)).toBeGreaterThan(1.5);
    expect(t.speed(alone)).toBeGreaterThan(2);
    expect((t.speed(t.a) + 0.5 * t.speed(t.b)) / t.speed(alone)).toBeCloseTo(1, 4);
    expect(most).toBeLessThan(3.25);
  });

  it.each([[1500, 5], [5, 1500], [800, 80000]])('stays calm between %d kg and %d kg', (massA, massB) => {
    const t = pair(massA, massB);
    t.world.setVelocity(t.a, [4, 0, 0]);
    let most = 0;
    for (let i = 0; i < 600; i++) {
      t.world.step(1 / 60);
      most = Math.max(most, Math.abs(t.speed(t.a)), Math.abs(t.speed(t.b)));
      expect(t.apart()).toBeLessThan(3.5);
    }
    // A light one is jerked along, a fifth faster at most.
    expect(most).toBeLessThan(4.8);
  });

  // A mast on a boat, a drawbar pulled sideways, a high box: they turn, and that is not to be forgotten.
  it.each<['builtin' | 'rapier', string, [number, number, number], number, [number, number, number]]>([
    ['builtin', 'boat by its mast', [9, 1.6, 2.6], 3000, [0.4, 5, 0]],
    ['rapier', 'boat by its mast', [9, 1.6, 2.6], 3000, [0.4, 5, 0]],
    ['builtin', 'trailer by its drawbar', [2, 1, 1.2], 400, [1.8, 0, 0]],
    ['builtin', 'box high up', [1, 1, 1], 300, [0, 1.5, 0]],
  ])('stays calm when it pulls beside the middle (%s: a %s)', async (solver, _what, size, mass, atB) => {
    for (const stiffness of [2.5, 8]) {
      const options = { gravity: [0, 0, 0] as const }, world = solver === 'rapier' ? await createRapierWorld(Rapier, options) : createPhysicsWorld(options);
      const a = world.addBody({ shape: { kind: 'box', size: [1, 1, 1] }, mass: 50000, position: [0, 0, 12] }), b = world.addBody({ shape: { kind: 'box', size }, mass }), v = new THREE.Vector3();
      const length = Math.hypot(atB[0], atB[1], 12 - atB[2]) + 0.05, tow = new TowRope(world, { a, atA: [0, 0, 0], b, atB, length, stiffness });
      world.setVelocity(a, [0, 0, 4]);
      let most = 0, pull = 0;
      for (let i = 0; i < 900; i++) { world.step(1 / 60); most = Math.max(most, world.velocity(b, v).length()); pull = Math.max(pull, tow.pull); }
      expect(most).toBeGreaterThan(3);
      expect(most).toBeLessThan(8);
      // No more than stops the whole load within a step's part of the spring's first swing.
      expect(pull).toBeLessThan(mass * 4 * 2 * Math.PI * stiffness * 2);
      world.dispose();
    }
  });

  it('breaks when it must hold more than it can, once, and is let go of by the world', () => {
    let broke = 0;
    const world = createPhysicsWorld({ gravity: [0, 0, 0] }), box = { kind: 'box', size: [1, 1, 1] } as const, a = world.addBody({ shape: box, mass: 1000 }), b = world.addBody({ shape: box, mass: 1000, position: [-3, 0, 0] });
    const tow = new TowRope(world, { a, atA: [0, 0, 0], b, atB: [0, 0, 0], length: 3, strength: 4000, onBreak: () => broke++ }), v = new THREE.Vector3();
    for (let i = 0; i < 300; i++) { world.applyImpulse(a, [200, 0, 0]); world.step(1 / 60); }
    expect(broke).toBe(1);
    expect(tow.broken).toBe(true);
    expect(tow.pull).toBe(0);
    expect(world.velocity(a, v).x).toBeGreaterThan(world.velocity(b, v).x + 5);
    world.removeBody(b);
    expect(() => { world.step(1 / 60); tow.follow(); tow.dispose(); world.step(1 / 60); }).not.toThrow();
  });
});

describe('the quay of the feature page', () => {
  it('tows the crate behind the tractor, and what is seen of the rope is as long as what pulls', () => {
    const h = new Harbour(), p = new THREE.Vector3();
    for (let i = 0; i < 120; i++) h.update(1 / 60);
    const start = h.physics.position(h.crate, p).x;
    expect(h.tow.pull).toBe(0);
    h.drive();
    let pull = 0;
    for (let i = 0; i < 360; i++) { h.update(1 / 60); pull = Math.max(pull, h.tow.pull); }
    expect(h.physics.position(h.crate, p).x).toBeGreaterThan(start + 5);
    expect(pull).toBeGreaterThan(420 * 9.81 * 0.3);
    expect(h.ropes.tight(h.towLine)).toBeGreaterThan(0.99);
    expect(h.ropes.tight(h.towLine)).toBeLessThan(1.1);
    expect(h.ropes.info(h.towLine).length).toBe(TOW_LENGTH);
  });

  it.each([3, 16])('drops the stern line into the water in a wind of %d m/s, past the edge and not through the stone', (wind) => {
    const h = new Harbour(), s = h.ropes, p = at(0, 0);
    h.wind = wind;
    s.settle(6);
    let most = 0, deep = 0;
    const watch = (seconds: number): void => {
      for (let i = 0; i < seconds * 60; i++) {
        h.update(1 / 60);
        most = Math.max(most, leap(s, h.mooring));
        for (const id of h.mooring) for (let u = 0; u <= 1; u += 0.02) { s.at(id, u, p); deep = Math.max(deep, Math.min(1.2 - p.y, -p.z)); }
      }
    };
    watch(5);
    h.castOff(true);
    watch(15);
    s.at(h.mooring[1], 1, p);
    expect(p.z).toBeGreaterThan(0);
    expect(p.y).toBeLessThan(0);
    expect(most).toBeLessThan(0.2);
    // Only its points feel the edge, so a piece between two of them cuts it a little.
    expect(deep).toBeLessThan(0.1);
  });

  it('starts anew when it has come to the end, and the ropes are not dragged there', () => {
    const h = new Harbour(), p = new THREE.Vector3();
    h.drive(true);
    for (let i = 0; i < 1800; i++) h.update(1 / 60);
    expect(h.driving).toBe(false);
    expect(h.physics.position(h.tractor, p).x).toBeGreaterThan(16.5);
    h.castOff(true);
    for (let i = 0; i < 300; i++) h.update(1 / 60);
    h.castOff(false);
    h.drive();
    let most = 0;
    for (let i = 0; i < 300; i++) { h.update(1 / 60); most = Math.max(most, leap(h.ropes, [h.towLine, h.mooring[1]])); }
    expect(h.driving).toBe(true);
    expect(h.physics.position(h.tractor, p).x).toBeGreaterThan(-8);
    expect(h.physics.position(h.tractor, p).x).toBeLessThan(0);
    expect(most).toBeLessThan(0.2);
  });

  it('lets the lines sleep that hang between fixed things, in a steady wind', () => {
    const h = new Harbour();
    for (let i = 0; i < 1500; i++) h.update(1 / 60);
    for (const id of [...h.power, ...h.lights.slice(0, 3), h.towLine]) expect(h.ropes.asleep(id)).toBe(true);
    for (const id of h.mooring) expect(h.ropes.asleep(id)).toBe(false);
  });
});

describe('the picture', () => {
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);

  it('is one draw for all ropes and one for the lamps, and sends nothing while they sleep', () => {
    const sim = flat(), view = new RopeView(sim), table = (view as unknown as { table: THREE.DataTexture }).table;
    for (let i = 0; i < 20; i++) sim.add({ kind: i % 4 ? 'power' : 'lights', from: at(0, 5, i), to: at(6, 5, i) });
    view.update(1 / 60, camera, 720);
    expect(view.object.children).toHaveLength(2);
    expect(view.mesh.count).toBe(20);
    expect(view.lamps.count).toBe(5 * 9);
    sim.settle(30);
    view.update(1 / 60, camera, 720);
    const sent = table.version;
    for (let i = 0; i < 30; i++) { sim.update(1 / 50); view.update(1 / 50, camera, 720); }
    expect(table.version).toBe(sent);
    sim.knock(3, 0.5, 0, 1, 0);
    sim.update(1 / 60);
    view.update(1 / 60, camera, 720);
    expect(table.version).toBeGreaterThan(sent);
    view.dispose();
  });

  it('keeps up with ropes that come and go in the same place', () => {
    const sim = flat({ capacity: 2 }), view = new RopeView(sim), first = sim.add({ kind: 'lights', from: at(0, 5), to: at(6, 5) });
    view.dress(first, { lamps: 3 });
    view.update(1 / 60, camera, 720);
    expect(view.lamps.count).toBe(3);
    sim.remove(first);
    expect(sim.add({ kind: 'mooring', from: at(0, 5), to: at(6, 5) })).toBe(first);
    view.update(1 / 60, camera, 720);
    expect(view.lamps.count).toBe(0);
    expect(view.mesh.count).toBe(1);
    sim.remove(first);
    view.update(1 / 60, camera, 720);
    expect(view.mesh.visible).toBe(false);
  });
});
