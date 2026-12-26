import { readFileSync, readdirSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { AnimationClip, AnimationMixer, Bone, Euler, Group, type Object3D, Quaternion, QuaternionKeyframeTrack, Vector3, VectorKeyframeTrack } from 'three';
import { BVHLoader } from 'three/examples/jsm/loaders/BVHLoader.js';
import {
  AnimCharacter, Animator, AnimLibrary, AnimModel, AnimSkeleton, retargetClip, type AnimatorSave, type AnimGraph, type AnimPose, type AnimSource,
} from '../src/animation/index';
import { AnimLimb } from '../src/animation/ik';
import { AnimOffset, quatFromVector } from '../src/animation/pose';
import { addTravel, travelOf } from '../src/animation/motion';
import { buildHumanoidClips, buildHumanoidRig, HumanoidPoser, humanoidDims, HUMANOID_LIMBS, solveTwoBone } from '../src/assets/humanoid/index';
import { AnimPhysics, HUMANOID_BODY, humanoidRetarget, humanoidSkeleton } from '../src/kits/characters/index';
import { ArticulatedHumanoid } from '../src/physics/articulatedBody';
import { GRAPH, makeLibrary, RUN, Visit, WALK, type Params } from '../examples/features/animation/visit';

const S = 7, DT = 1 / 60;
const dims = humanoidDims();
let library: AnimLibrary;
beforeAll(() => { library = makeLibrary(dims); });

const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const turnBetween = (a: ArrayLike<number>, b: ArrayLike<number>, o: number): number => {
  const dot = Math.abs(a[o + 3] * b[o + 3] + a[o + 4] * b[o + 4] + a[o + 5] * b[o + 5] + a[o + 6] * b[o + 6]);
  return 2 * Math.acos(Math.min(1, dot));
};
/** Worst place (m) and turn (rad) two poses differ by. */
function gap(a: ArrayLike<number>, b: ArrayLike<number>): { place: number; turn: number } {
  let place = 0, turn = 0;
  for (let o = 0; o < a.length; o += S) {
    place = Math.max(place, Math.hypot(a[o] - b[o], a[o + 1] - b[o + 1], a[o + 2] - b[o + 2]));
    turn = Math.max(turn, turnBetween(a, b, o));
  }
  return { place, turn };
}
const person = (o: { groundAt?: (x: number, z: number) => number } = {}): AnimCharacter => new AnimCharacter(new Animator(library, GRAPH), { body: HUMANOID_BODY, ...o });
const finite = (a: ArrayLike<number>): boolean => Array.from(a).every(Number.isFinite);

/** Follows bones in the world and keeps the worst speeds and changes of speed between two updates. */
class Watch {
  speed = 0;
  change = 0;
  turn = 0;
  where = '';
  private last: Float64Array | null = null;
  private v: Float64Array | null = null;
  see(pose: Float64Array, dt: number, tag = ''): void {
    if (this.last) {
      const v = new Float64Array(pose.length);
      // The first bone only holds the others and isn't seen.
      for (let o = S; o < pose.length; o += S) {
        let s = 0, c = 0;
        for (let k = 0; k < 3; k++) {
          v[o + k] = (pose[o + k] - this.last[o + k]) / dt;
          s += v[o + k] ** 2;
          if (this.v) c += (v[o + k] - this.v[o + k]) ** 2;
        }
        this.speed = Math.max(this.speed, Math.sqrt(s));
        if (Math.sqrt(c) > this.change) {
          this.change = Math.sqrt(c);
          this.where = `${tag} bone ${o / S}`;
        }
        this.turn = Math.max(this.turn, turnBetween(pose, this.last, o) / dt);
      }
      this.v = v;
    }
    this.last = pose.slice();
  }
}

describe('motions', () => {
  it('plays a clip as three.js does', () => {
    const rig = buildHumanoidRig(dims), clips = buildHumanoidClips(dims, []), lib = new AnimLibrary(humanoidSkeleton(dims), clips);
    const mixer = new AnimationMixer(rig.root), bones = lib.skeleton.bind(rig.root);
    for (const clip of clips) {
      const action = mixer.clipAction(clip).play();
      const a = new Animator(lib, { params: {}, layers: [{ name: 'a', start: 's', states: { s: { motion: clip.name } } }] });
      for (let t = 0; t < clip.duration - 0.02; t += 0.013) {
        mixer.setTime(t);
        const theirs = lib.skeleton.read(bones), off = gap(theirs, a.pose);
        expect(off.place, `${clip.name} at ${t}`).toBeLessThan(2e-3);
        expect(off.turn, `${clip.name} at ${t}`).toBeLessThan(0.02);
        a.update(0.013);
      }
      action.stop();
    }
  });

  it('takes the way over the ground out of a clip and puts all of it back', () => {
    const sk = new AnimSkeleton([{ name: 'root', parent: null }, { name: 'hips', parent: 'root', position: [0, 1, 0] }, { name: 'head', parent: 'hips', position: [0, 0.6, 0] }]);
    const times: number[] = [], place: number[] = [], turn: number[] = [], q = new Quaternion();
    for (let i = 0; i <= 60; i++) {
      const t = i / 30;
      times.push(t);
      place.push(0.1 + 2 * Math.sin(t), 1 + 0.05 * Math.sin(9 * t), -0.2 + 1.5 * t);
      q.setFromEuler(new Euler(0.2 * Math.sin(7 * t), 0.4 + 2.5 * t, 0.1 * Math.cos(5 * t), 'YXZ')).toArray(turn, turn.length);
    }
    const clip = new AnimationClip('turn', 2, [new VectorKeyframeTrack('hips.position', times, place), new QuaternionKeyframeTrack('hips.quaternion', times, turn)]);
    const whole = new Animator(new AnimLibrary(sk, [clip], { turn: { loop: false } }), { params: {}, layers: [{ name: 'a', start: 's', states: { s: { motion: 'turn' } } }] });
    const taken = new Animator(new AnimLibrary(sk, [clip], { turn: { loop: false, travel: 'path' } }), { params: {}, layers: [{ name: 'a', start: 's', states: { s: { motion: 'turn' } } }] });
    const at = { x: 0, z: 0, yaw: 0 }, a = new AnimModel(sk), b = new AnimModel(sk);
    for (let i = 0; i < 118; i++) {
      whole.update(DT);
      taken.update(DT);
      addTravel(at, taken.travel.x, taken.travel.z, taken.travel.yaw);
      a.update(whole.pose);
      const p = taken.pose.slice();
      p.set([at.x, 0, at.z, 0, Math.sin(at.yaw / 2), 0, Math.cos(at.yaw / 2)]);
      b.update(p);
      expect(gap(a.at.slice(S), b.at.slice(S)).place).toBeLessThan(2e-3);
      expect(gap(a.at.slice(S), b.at.slice(S)).turn).toBeLessThan(5e-3);
    }
    expect(at.yaw).toBeCloseTo(2.5 * (118 / 60), 1);
    // Round and round, the whole way is the same however long the steps are, and back again it is undone.
    const m = new AnimLibrary(sk, [clip], { turn: { travel: 'path' } }).get('turn'), out = { x: 0, z: 0, yaw: 0 };
    const go = (step: number, n: number): typeof out => {
      const sum = { x: 0, z: 0, yaw: 0 };
      let share = 0;
      for (let i = 0; i < n; i++) {
        travelOf(m, share, step, out);
        addTravel(sum, out.x, out.z, out.yaw);
        share = (((share + step) % 1) + 1) % 1;
      }
      return sum;
    };
    const fine = go(0.01, 350), coarse = go(3.5, 1);
    for (const k of ['x', 'z', 'yaw'] as const) expect(coarse[k]).toBeCloseTo(fine[k], 6);
    const there = travelOf(m, 0.2, 2.5, { x: 0, z: 0, yaw: 0 }), back = travelOf(m, 0.7, -2.5, { x: 0, z: 0, yaw: 0 });
    addTravel(there, back.x, back.z, back.yaw);
    expect(Math.hypot(there.x, there.z)).toBeLessThan(1e-9);
  });

  it('says what is wrong with a clip or a skeleton', () => {
    const sk = humanoidSkeleton(dims), walk = library.get('Walk');
    const clip = (values: number[]): AnimationClip => new AnimationClip('bad', 1, [new VectorKeyframeTrack('root.position', [0, 1], values)]);
    expect(() => new AnimLibrary(sk, [clip([0, 0, 0, NaN, 0, 0])])).toThrow(/not a number/);
    expect(() => new AnimLibrary(sk, [new AnimationClip('bad', 0, [])])).toThrow(/no length/);
    expect(() => new AnimLibrary(sk, [], { Walk: {} })).toThrow(/no clip called Walk/);
    expect(() => new AnimLibrary(sk, [clip([0, 0, 0, 0, 0, 0])], { bad: { marks: [{ at: 2, name: 'x' }] } })).toThrow(/mark/);
    expect(() => new AnimLibrary(sk, [clip([0, 0, 0, 0, 0, 0])], { bad: { travel: 'path', travelBone: 'handL' } })).toThrow(/no bone that moves/);
    expect(() => new AnimSkeleton([{ name: 'a', parent: null }, { name: 'c', parent: 'b' }])).toThrow(/before its parent/);
    expect(() => new AnimSkeleton([{ name: 'a', parent: null }, { name: 'a', parent: 'a' }])).toThrow(/Two bones/);
    expect(walk.steps).toBe(true);
  });
});

describe('the graph', () => {
  it('refuses what cannot work, before anything plays', () => {
    const layer = { name: 'a', start: 's', states: { s: { motion: 'Idle' }, t: { motion: 'Walk' } } };
    const make = (g: object) => () => new Animator(library, { params: { v: 0, on: false }, layers: [layer], ...g } as unknown as AnimGraph);
    expect(make({})).not.toThrow();
    expect(make({ layers: [{ ...layer, start: 'x' }] })).toThrow(/x, which isn't there/);
    expect(make({ layers: [{ ...layer, states: { s: { motion: 'Fly' } } }] })).toThrow(/no motion called Fly/);
    expect(make({ layers: [{ ...layer, transitions: [{ from: 's', to: 't' }] }] })).toThrow(/no condition/);
    expect(make({ layers: [{ ...layer, transitions: [{ from: 's', to: 't', when: { w: true } }] }] })).toThrow(/no parameter called w/);
    expect(make({ layers: [{ ...layer, transitions: [{ from: 's', to: 't', when: { v: true } }] }] })).toThrow(/v is a number/);
    expect(make({ layers: [{ ...layer, states: { s: { motion: { by: 'v', at: [[1, 'Idle'], [0, 'Walk']] } } } }] })).toThrow(/must rise/);
    expect(make({ layers: [{ ...layer, states: { s: { motion: 'Idle', next: 's' } } }] })).toThrow(/goes round/);
    expect(make({ layers: [{ ...layer, states: { s: { motion: null } } }] })).toThrow(/always needs a motion/);
    expect(make({ layers: [layer, { ...layer, name: 'b', bones: ['tail'] }] })).toThrow(/no bone called tail/);
    expect(make({ triggers: ['v'] })).toThrow(/must be a switch/);
    const a = new Animator(library, GRAPH);
    expect(() => a.set('speed', NaN)).toThrow();
    expect(() => a.update(-1)).toThrow();
    expect(() => a.update(NaN)).toThrow();
    expect(() => a.fire('seated')).toThrow(/not a trigger/);
  });

  it('moves on by numbers, switches, triggers and the end of a motion, and only then', () => {
    const lib = new AnimLibrary(humanoidSkeleton(dims), buildHumanoidClips(dims, []), { Punch: { loop: false }, Walk: { speed: 1.6 } });
    const a = new Animator(lib, {
      params: { speed: 0, calm: true, punch: false }, triggers: ['punch'],
      layers: [{
        name: 'body', start: 'idle',
        states: { idle: { motion: 'Idle' }, walk: { motion: 'Walk' }, punch: { motion: 'Punch', next: 'idle' }, fold: { motion: 'IdleFold' } },
        transitions: [
          { from: '*', to: 'punch', when: { punch: true } },
          { from: 'idle', to: 'walk', when: { speed: { above: 0.5 } } },
          { from: 'walk', to: 'idle', when: { speed: { below: 0.3 } }, after: 0.5 },
          { from: 'idle', to: 'fold', when: { calm: false } },
        ],
      }],
    });
    a.set('speed', 0.5);
    a.update(DT);
    expect(a.state()).toBe('idle');
    a.set('speed', 0.6);
    a.update(DT);
    expect(a.state()).toBe('walk');
    // Not in the middle of the step, but when its half is over.
    a.set('speed', 0);
    let n = 0;
    while (a.state() === 'walk' && n < 200) {
      a.update(DT);
      n++;
    }
    expect(n).toBeGreaterThan(28);
    expect(n).toBeLessThan(33);
    a.fire('punch');
    a.update(DT);
    expect(a.state()).toBe('punch');
    expect(a.get('punch')).toBe(false);
    for (let i = 0; i < 25; i++) a.update(DT);
    expect(a.state()).toBe('idle');
    // A trigger nobody could use is gone after the update.
    a.fire('punch');
    a.update(0);
    expect(a.get('punch')).toBe(true);
    a.update(DT);
    for (let i = 0; i < 40; i++) a.update(DT);
    expect(a.state()).toBe('idle');
    a.set('calm', false);
    a.update(DT);
    expect(a.state()).toBe('fold');
  });

  it('cannot be hung by states that lead to each other', () => {
    const lib = new AnimLibrary(humanoidSkeleton(dims), buildHumanoidClips(dims, []));
    const a = new Animator(lib, {
      params: { on: true },
      layers: [{ name: 'l', start: 'a', states: { a: { motion: 'Idle' }, b: { motion: 'Walk' } }, transitions: [{ from: 'a', to: 'b', when: { on: true } }, { from: 'b', to: 'a', when: { on: true } }] }],
    });
    for (let i = 0; i < 50; i++) a.update(DT);
    expect(finite(a.pose)).toBe(true);
  });

  it('blends along a line and on a plane: alone at its place, together 1 everywhere, no holes', () => {
    const clips = buildHumanoidClips(dims, []), names = ['Idle', 'Walk', 'Run', 'Cheer', 'Hail'];
    const lib = new AnimLibrary(humanoidSkeleton(dims), clips);
    const spots: [number, number][] = [[0, 0], [0, 1.6], [0, 5], [-1.2, 0], [1.2, 0.2]];
    const a = new Animator(lib, { params: { x: 0, z: 0 }, layers: [{ name: 'l', start: 's', states: { s: { motion: { by: ['x', 'z'], at: spots.map(([x, z], i) => [x, z, names[i]] as const), follow: 0 } } } }] });
    const weights = (x: number, z: number): Map<string, number> => {
      a.set('x', x);
      a.set('z', z);
      a.update(DT);
      return new Map(a.inspect()[0].motions.map((m) => [m.name, m.weight]));
    };
    spots.forEach(([x, z], i) => expect(weights(x, z).get(names[i])).toBeCloseTo(1, 9));
    let last = weights(-3, -3);
    for (let x = -3; x <= 3; x += 0.05) {
      const w = weights(x, x * 1.3);
      expect([...w.values()].reduce((s, v) => s + v, 0)).toBeCloseTo(1, 9);
      for (const n of names) expect(Math.abs((w.get(n) ?? 0) - (last.get(n) ?? 0))).toBeLessThan(0.2);
      last = w;
      expect(finite(a.pose)).toBe(true);
    }
  });

  it('keeps feet on their spot at any speed between two gaits', () => {
    for (const speed of [WALK * 0.5, WALK, 2.2]) {
      const a = new Animator(library, GRAPH), m = new AnimModel(library.skeleton), foot = library.skeleton.bone('footL') * S;
      a.set('speed', speed);
      for (let i = 0; i < 200; i++) a.update(DT);
      let z = 0, x = 0, slid = 0, steps = 0, wasZ = NaN;
      for (let i = 0; i < 240; i++) {
        a.update(DT);
        z += a.travel.z;
        x += a.travel.x;
        m.update(a.pose);
        const down = m.at[foot + 1] < dims.ankle + 0.006, at = m.at[foot + 2] + z;
        if (down && Number.isFinite(wasZ)) {
          slid += Math.abs(at - wasZ);
          steps++;
        }
        wasZ = down ? at : NaN;
      }
      expect(z / 4).toBeCloseTo(speed, 1);
      expect(x).toBe(0);
      expect(steps).toBeGreaterThan(20);
      expect(slid / steps / DT, `m/s at ${speed}`).toBeLessThan(speed * 0.4);
    }
  });

  it('calls every mark once a round, in order, whatever the step', () => {
    const counts = [1 / 240, 1 / 60, 1 / 9, 0.7].map((dt) => {
      const a = new Animator(library, GRAPH), heard: string[] = [];
      a.set('speed', WALK);
      for (let i = 0; i < 400; i++) a.update(DT);
      while (a.progress() > 0.05 || a.progress() < 0.02) a.update(1 / 240);
      a.onEvent = (e) => heard.push(e.name);
      let t = 0;
      while (t < 6.3 - 1e-9) {
        const step = Math.min(dt, 6.3 - t);
        a.update(step);
        t += step;
      }
      expect(heard.every((h, i) => i === 0 || h !== heard[i - 1]), String(dt)).toBe(true);
      return heard.length;
    });
    expect(new Set(counts).size).toBe(1);
    expect(counts[0]).toBeGreaterThanOrEqual(12);
  });

  it('plays backwards, with its marks and its end', () => {
    const a = new Animator(library, GRAPH), heard: string[] = [];
    a.onEvent = (e) => heard.push(`${e.state} ${e.name}`);
    a.set('seated', true);
    for (let i = 0; i < 110; i++) a.update(DT);
    expect(a.state()).toBe('seat');
    a.set('seated', false);
    a.update(DT);
    expect(a.state()).toBe('alight');
    expect(a.progress()).toBeGreaterThan(0.95);
    for (let i = 0; i < 95; i++) a.update(DT);
    expect(a.state()).toBe('ground');
    expect(heard).toEqual(['board seat', 'alight seat']);
  });

  it('lays an upper layer on its own bones only, and lets go of them', () => {
    const plain = new Animator(library, GRAPH), waves = new Animator(library, GRAPH), sk = library.skeleton, arm = new Set(sk.under(sk.bone('upperArmL')));
    for (const a of [plain, waves]) a.set('speed', WALK);
    waves.set('wave', true);
    let most = 0;
    for (let i = 0; i < 160; i++) {
      if (i === 80) waves.set('wave', false);
      plain.update(DT);
      waves.update(DT);
      for (let b = 0; b < sk.size; b++) {
        const off = turnBetween(plain.pose, waves.pose, b * S);
        if (!arm.has(b)) expect(off).toBe(turnBetween(plain.pose, plain.pose, b * S));
        else most = Math.max(most, off);
      }
    }
    expect(most).toBeGreaterThan(1.5);
    expect(waves.pose).toEqual(plain.pose);
  });

  it('adds one motion to another', () => {
    const lib = new AnimLibrary(humanoidSkeleton(dims), buildHumanoidClips(dims, []), { Shoot: { loop: false } });
    const graph = (w: number): AnimGraph => ({ params: {}, layers: [{ name: 'a', start: 's', states: { s: { motion: 'Aim' } } }, { name: 'b', start: 's', add: true, weight: w, states: { s: { motion: 'Shoot' } } }] });
    const none = new Animator(lib, graph(0)), all = new Animator(lib, graph(1));
    let most = 0;
    for (let i = 0; i < 12; i++) {
      none.update(1 / 100);
      all.update(1 / 100);
      most = Math.max(most, gap(none.pose, all.pose).turn);
    }
    expect(most).toBeGreaterThan(0.1);
    for (let i = 0; i < 10; i++) {
      none.update(1 / 100);
      all.update(1 / 100);
    }
    // The recoil ends where it began, so nothing of it is left.
    expect(gap(none.pose, all.pose).turn).toBeLessThan(1e-3);
  });
});

describe('changes', () => {
  it('go on from the place and speed of what was shown', () => {
    const offset = new AnimOffset(1), h = 1 / 240;
    const from = (t: number): AnimPose => at(1.1 + 0.8 * t, 0.3 * t, 0.2 - 0.4 * t), to = (t: number): AnimPose => at(-0.5 * t, 0.6 + 0.2 * t, -0.2);
    const at = (x: number, y: number, z: number): AnimPose => {
      const p = new Float64Array(S);
      p.set([x / 10, y, z]);
      quatFromVector(p, 3, [x, y, z], 0);
      return p;
    };
    offset.take(from(0), from(-h), h, to(0), to(h), h, 0.3);
    const shown = (t: number): AnimPose => {
      offset.time = t;
      const p = to(t);
      offset.apply(p);
      return p;
    };
    expect(gap(shown(0), from(0)).place).toBeLessThan(1e-12);
    expect(gap(shown(0), from(0)).turn).toBeLessThan(1e-6);
    expect(gap(shown(h), from(h)).turn).toBeLessThan(2e-3);
    expect(gap(shown(h), from(h)).place).toBeLessThan(5e-4);
    expect(gap(shown(0.3), to(0.3)).place).toBe(0);
    expect(gap(shown(0.3 - h), to(0.3 - h)).turn).toBeLessThan(2e-3);
  });

  it('never jump, however often they are interrupted', () => {
    const clips = buildHumanoidClips(dims, []);
    const lib = new AnimLibrary(humanoidSkeleton(dims), clips, { Walk: { speed: 1.6 }, Run: { speed: 5.5 } });
    const calm = ['Idle', 'IdleHip', 'IdleFold', 'Walk', 'Aim', 'AimBoth', 'Hail', 'Arrested', 'Down', 'Ride'];
    const a = new Animator(lib, { params: {}, layers: [{ name: 'a', start: 'Idle', states: Object.fromEntries(calm.map((n) => [n, { motion: n }])) }] });
    const r = seeded(11), m = new AnimModel(lib.skeleton);
    // What the motions do by themselves, to compare with.
    let own = 0;
    for (const n of calm) {
      const w = new Watch();
      a.go(n, { fade: 0 });
      for (let i = 0; i < 120; i++) {
        a.update(DT);
        m.update(a.pose);
        w.see(m.at.slice(), DT);
      }
      own = Math.max(own, w.change);
    }
    const w = new Watch();
    for (let i = 0; i < 6000; i++) {
      if (r() < 0.12) a.go(calm[Math.floor(r() * calm.length)], { fade: 0.25 + 0.3 * r(), at: r() });
      a.update(DT);
      m.update(a.pose);
      expect(finite(a.pose)).toBe(true);
      w.see(m.at.slice(), DT, String(i));
    }
    // From lying to standing in a quarter of a second is fast, but still a movement: a jump would be 60 m/s and more.
    expect(w.change, w.where).toBeLessThan(own + 5);
  });

  it('never throw a hand, an elbow or a knee, whatever is asked in the middle of what, at any frame rate', () => {
    const mixes: [string, string[]][] = [
      ['motions', ['speed', 'stop', 'wave', 'seated', 'go']], ['carried', ['speed', 'stop', 'ride']], ['hands', ['reach', 'let']], ['forces', ['speed', 'stop', 'push', 'release']],
      ['all', ['speed', 'stop', 'wave', 'seated', 'go', 'ride', 'look', 'feet', 'glide', 'push', 'release']],
    ];
    for (const [mix, kinds] of mixes) for (const dt of [1 / 30, 1 / 60, 1 / 144]) for (let seed = 1; seed <= 6; seed++) {
      const random = seeded(seed * 7919), c = person(), a = c.animator as Animator<Params>, w = new Watch(), body = new AnimPhysics(c, { standing: 'ground', proportions: { height: dims.h } });
      const car = { position: new Vector3(), quaternion: new Quaternion() };
      for (let t = 0; t < 8; t += dt) {
        car.position.set(3 * Math.sin(t), 0.02 * Math.sin(3 * t), 2 * Math.cos(t));
        car.quaternion.setFromAxisAngle(new Vector3(0.005, 1, 0).normalize(), t * 0.4);
        if (random() < 2.5 * dt) {
          const kind = kinds[Math.floor(random() * kinds.length)], n = random(), m = random(), side = n < 0.5 ? 'left' : 'right';
          const ahead = 0.15 + 0.4 * m, out = (n < 0.5 ? 1 : -1) * (0.6 * random() - 0.1);
          if (kind === 'speed') a.set('speed', n * 5.5);
          else if (kind === 'stop') a.set('speed', 0);
          else if (kind === 'wave' || kind === 'seated') a.set(kind, n < 0.5);
          else if (kind === 'go') a.go('ground', { fade: 0.2 });
          else if (kind === 'reach') c.reach(side, { x: c.x + ahead * Math.sin(c.yaw) + out * Math.cos(c.yaw), y: 0.6 + random(), z: c.z + ahead * Math.cos(c.yaw) - out * Math.sin(c.yaw) }, 0.3 + 0.3 * m);
          else if (kind === 'let') c.reach(side, null);
          else if (kind === 'ride' && !c.driven) c.ride(c.frame ? null : car);
          else if (kind === 'look') c.look(m < 0.3 ? null : { x: c.x + 3 * n - 1.5, y: 1, z: c.z + 2 });
          else if (kind === 'feet') c.feet = n < 0.7;
          else if (kind === 'glide' && !c.driven) c.glide(c.frame ? { x: n, z: m, yaw: 6 * m } : { x: c.x + n - 0.5, z: c.z + m - 0.5, yaw: 6 * m }, 0.4 + m);
          else if (kind === 'push') body.push({ x: 50 * n - 25, y: 0, z: 50 * m - 25 });
          else if (kind === 'release') body.release();
        }
        c.update(dt);
        w.see(c.worldPose(), dt);
      }
      expect(w.change, `${mix} at ${Math.round(1 / dt)}, run ${seed}: ${w.where}`).toBeLessThan(9);
    }
  }, 60_000);

  it('carry the speed over the ground along', () => {
    const a = new Animator(library, GRAPH);
    a.set('speed', WALK);
    for (let i = 0; i < 200; i++) a.update(DT);
    let last = a.travel.z / DT, most = 0;
    a.set('seated', true);
    for (let i = 0; i < 60; i++) {
      a.update(DT);
      most = Math.max(most, Math.abs(a.travel.z / DT - last));
      last = a.travel.z / DT;
    }
    expect(last).toBe(0);
    expect(most).toBeLessThan(0.2);
  });
});

describe('repeating and saving', () => {
  const drive = (a: Animator<Params>, r: () => number): void => {
    if (r() < 0.05) a.set('speed', r() * RUN);
    if (r() < 0.02) a.set('seated', !a.get('seated'));
    if (r() < 0.04) a.set('wave', !a.get('wave'));
    a.update([1 / 60, 1 / 30, 1 / 144][Math.floor(r() * 3)]);
  };

  it('gives the same poses for the same calls, and goes on from a save at any moment', () => {
    const one = new Animator(library, GRAPH), two = new Animator(library, one.shared), r1 = seeded(5), r2 = seeded(5);
    let changing = 0;
    for (let i = 0; i < 1500; i++) {
      drive(one, r1);
      drive(two, r2);
      expect(two.pose).toEqual(one.pose);
      if (i % 7 !== 0) continue;
      const save = JSON.parse(JSON.stringify(one.save())) as AnimatorSave, back = new Animator(library, one.shared);
      if (one.inspect().some((v) => v.changing > 0)) changing++;
      back.restore(save);
      expect(back.pose).toEqual(one.pose);
      const plain = new Animator(library, one.shared);
      plain.restore(save);
      const ra = seeded(i + 1), rb = seeded(i + 1);
      for (let k = 0; k < 12; k++) {
        drive(back, ra);
        drive(plain, rb);
      }
      expect(back.pose).toEqual(plain.pose);
    }
    expect(changing).toBeGreaterThan(40);
  });

  it('changes nothing when a save doesn’t fit', () => {
    const c = person(), a = c.animator as Animator<Params>;
    a.set('speed', 2);
    for (let i = 0; i < 40; i++) c.update(DT);
    const good = JSON.parse(JSON.stringify(c.save())), text = JSON.stringify(good), edit = (f: (s: typeof good) => void): typeof good => {
      const s = JSON.parse(text);
      f(s);
      return s;
    };
    for (const bad of [
      edit((s) => s.numbers.pop()), edit((s) => s.numbers.push(0)), edit((s) => { s.numbers[3] = null; }), edit((s) => { delete s.numbers; }), edit((s) => { s.animator.layers[0].state = 40; }),
      edit((s) => { s.animator.layers[1].shown = -1; }), edit((s) => { s.animator.layers[0].state = -1; }), edit((s) => { s.animator.layers[0].phase = -4.3; }), edit((s) => { s.animator.layers[0].shown = 1; }), edit((s) => { s.animator.layers[0] = null; }), edit((s) => { delete s.animator.layers[0].fresh; }),
      edit((s) => { s.animator.layers[1].clocks = []; }), edit((s) => { s.animator.params = [1]; }), edit((s) => { s.animator.layers[0].out.length = 9; }), edit((s) => { s.version = 2; }),
    ]) expect(() => c.restore(bad)).toThrow(RangeError);
    expect(JSON.stringify(c.save())).toBe(text);
    c.restore(good);
    expect(JSON.stringify(c.save())).toBe(text);
  });

  it('goes on exactly like the one that was never saved', () => {
    const one = new Animator(library, GRAPH), r = seeded(77);
    for (let i = 0; i < 333; i++) drive(one, r);
    one.set('seated', !one.get('seated'));
    one.update(DT);
    one.update(DT);
    const other = new Animator(library, GRAPH);
    other.restore(JSON.parse(JSON.stringify(one.save())));
    for (let i = 0; i < 400; i++) {
      for (const a of [one, other]) {
        if (i % 50 === 0) a.set('speed', (i / 50) * 0.6);
        a.update(DT);
      }
      expect(other.pose).toEqual(one.pose);
      expect(other.travel).toEqual(one.travel);
    }
    expect(() => new Animator(library, { params: {}, layers: [{ name: 'a', start: 's', states: { s: { motion: 'Idle' } } }] }).restore(one.save())).toThrow(/another graph/);
  });
});

describe('a pause', () => {
  it('changes nothing, wherever it falls', () => {
    const a = new Visit(library, dims), b = new Visit(library, dims);
    a.enter();
    b.enter();
    for (let i = 0; i < 1500; i++) {
      if (b.step === 'seated') [a, b].forEach((v) => v.leave());
      if (b.step === 'free' && i === 1100) [a, b].forEach((v) => v.push(35, 10));
      a.update(DT);
      b.update(DT);
      a.update(0);
      const x = a.character.save().numbers, y = b.character.save().numbers;
      expect([a.step, a.animator.state(), x.length], `at ${i}`).toEqual([b.step, b.animator.state(), y.length]);
      expect(x.reduce((m, v, k) => Math.max(m, Math.abs(v - y[k])), 0), `at ${i}, ${b.step}`).toBeLessThan(1e-9);
    }
    expect(b.step).toBe('free');
  });

  it('doesn’t hide that a motion that goes round has come to its point', () => {
    const go = (pause: boolean): number => {
      const a = new Animator(library, { params: { ready: true }, layers: [{ name: 'body', start: 'walk', states: { walk: { motion: 'Walk' }, stand: { motion: 'Idle' } }, transitions: [{ from: 'walk', to: 'stand', when: { ready: true }, after: 0.5 }] }] });
      let n = 0;
      for (; n < 400 && a.state() === 'walk'; n++) {
        a.update(DT);
        if (pause) a.update(0);
      }
      return n;
    };
    expect(go(true)).toBe(go(false));
  });
});

describe('hands, feet and eyes', () => {
  it('bend a limb as the standard person’s own solver does', () => {
    const poser = new HumanoidPoser(dims), sk = humanoidSkeleton(dims), r = seeded(3), bones = sk.names.map((n) => poser.bone(n as 'root'));
    for (let i = 0; i < 300; i++) {
      const limb = (['armL', 'armR', 'legL', 'legR'] as const)[i % 4], [u, m, e] = HUMANOID_LIMBS[limb];
      poser.apply({ rot: { spine: [r() * 40 - 20, r() * 40, 0], [u]: [r() * 90 - 60, 0, r() * 30], [m]: [limb.startsWith('arm') ? -r() * 90 : r() * 90, 0, 0] } });
      const pose = sk.read(bones), model = new AnimModel(sk);
      model.update(pose);
      const goal = Float64Array.from([r() * 1.4 - 0.7, r() * 1.8, r() * 1.4 - 0.7]), pole = [r() - 0.5, r() - 0.5, r() - 0.5];
      const end = new Quaternion();
      poser.bone(e).getWorldQuaternion(end);
      solveTwoBone(poser.bone(u), poser.bone(m), poser.bone(e), new Vector3(...goal), new Vector3(...pole));
      new AnimLimb(sk, u, m, e).solve(pose, model, goal, 0, pole);
      const their = new AnimModel(sk);
      their.update(sk.read(bones));
      const o = sk.bone(e) * S;
      for (let k = 0; k < 3; k++) expect(model.at[o + k]).toBeCloseTo(their.at[o + k], 5);
      const k = sk.bone(m) * S;
      for (let c = 0; c < 3; c++) expect(model.at[k + c]).toBeCloseTo(their.at[k + c], 5);
      const again = new AnimModel(sk);
      again.update(pose);
      expect(gap(again.at, model.at).place).toBeLessThan(1e-9);
      expect(Math.abs(end.dot(new Quaternion().fromArray(model.at as unknown as number[], o + 3)))).toBeCloseTo(1, 9);
    }
  });

  it('hold something that moves, let go, and stay sane when it is out of reach or in the shoulder', () => {
    const a = new Animator(library, GRAPH), c = new AnimCharacter(a, { body: HUMANOID_BODY }), w = new Watch();
    c.place({ x: 2, z: 3, yaw: 0.7 });
    const thing = { x: 0, y: 0, z: 0 }, world = new Float64Array(c.pose.length);
    const put = (x: number, y: number, z: number): void => {
      const s = Math.sin(0.7), k = Math.cos(0.7);
      thing.x = 2 + k * x + s * z;
      thing.y = y;
      thing.z = 3 + k * z - s * x;
    };
    put(-0.25, 1.15, 0.35);
    for (let i = 0; i < 30; i++) c.update(DT);
    c.reach('right', thing, 0.35);
    c.look(thing);
    for (let i = 0; i < 400; i++) {
      put(-0.25 + 0.1 * Math.sin(i / 20), 1.15 + 0.1 * Math.cos(i / 17), 0.35);
      if (i === 200) c.reach('right', null, 0.35);
      if (i === 210) c.reach('right', thing, 0.35);
      if (i === 330) c.reach('right', null, 0.35);
      c.update(DT);
      if ((i > 40 && i < 200) || (i > 250 && i < 330)) expect(c.reachError('right')).toBeLessThan(0.004);
      w.see(c.worldPose(world), DT, String(i));
    }
    expect(w.change, w.where).toBeLessThan(1);
    c.look(null);
    for (let i = 0; i < 200; i++) c.update(DT);
    for (const [x, y, z] of [[0, 9, 9], [-0.2, 1.4, 0], [0, 0, 0], [-0.2, 1.38, -0.005], [3, 1, -4]]) {
      put(x, y, z);
      c.reach('right', thing, 0.2);
      c.look(thing);
      for (let i = 0; i < 40; i++) c.update(DT);
      expect(finite(c.pose)).toBe(true);
      c.reach('right', null, 0);
    }
  });

  it('are the motion’s own again after everything let go', () => {
    const c = person(), thing = { x: -0.2, y: 1.2, z: 0.4 };
    c.feet = false;
    c.reach('left', thing);
    c.look(thing);
    for (let i = 0; i < 60; i++) c.update(DT);
    c.reach('left', null);
    c.look(null);
    for (let i = 0; i < 300; i++) c.update(DT);
    expect(gap(c.pose, c.animator.pose).turn).toBeLessThan(1e-6);
  });

  it('stand on uneven ground, step round when the body turns, and don’t slide', () => {
    const ground = (x: number, z: number): number => 0.12 * Math.sin(x * 1.3) + 0.1 * Math.cos(z * 1.1);
    const c = person({ groundAt: ground }), w = new Watch();
    c.place({ x: 0, z: 0, yaw: 0 });
    const l = new Vector3(), was = new Vector3(), world = new Float64Array(c.pose.length);
    let still = 0, moved = 0, turned = 0;
    for (let i = 0; i < 900; i++) {
      if (i > 60 && i < 300) c.yaw += 1.1 * DT;
      if (i === 400) c.animator.set('speed', WALK);
      if (i === 700) c.animator.set('speed', 0);
      c.update(DT);
      w.see(c.worldPose(world), DT, String(i));
      c.boneAt('footL', l);
      const flat = Math.hypot(l.x - was.x, l.z - was.z);
      if (i > 0 && i < 400) {
        if (flat < 1e-4) still++;
        else moved++;
        turned = c.yaw;
      }
      was.copy(l);
      if (i > 20 && i < 60) expect(l.y).toBeCloseTo(ground(l.x, l.z) + dims.ankle, 2);
      if (i > 820) expect(l.y).toBeCloseTo(ground(l.x, l.z) + dims.ankle, 1);
    }
    expect(turned).toBeCloseTo(-(2 * Math.PI - 1.1 * (239 / 60)) + 0, 0);
    expect(moved).toBeGreaterThan(20);
    expect(still).toBeGreaterThan(moved);
    expect(w.change, w.where).toBeLessThan(3);
  });
});

describe('a game that moves the body itself', () => {
  /** Carried at a speed that changes, as a game with a stick has it: how far feet that are down slide, m a second. */
  function slide(want: (t: number) => number, seconds: number, hold = true): { slide: number; at: number; want: number } {
    // Steps that follow the speed at once: it is the game that lets it rise and fall.
    const c = new AnimCharacter(new Animator(library, { params: { speed: 0 }, layers: [{ name: 'body', start: 'ground', states: { ground: { motion: { by: 'speed', at: [[0, 'Idle'], [WALK, 'Walk'], [RUN, 'Run']], follow: 0.05 } } } }] }), { body: HUMANOID_BODY });
    const last = new Float64Array(S * 2), now = c.worldPose(), feet = ['footL', 'footR'].map((n) => library.skeleton.bone(n) * S);
    c.feet = hold;
    c.place({ x: 0, z: 0, yaw: 0 });
    let v = 0, z = 0, slid = 0, down = 0;
    for (let i = 0; i < seconds * 60; i++) {
      v += (want(i * DT) - v) * (1 - Math.exp(-15 * DT));
      z += v * DT;
      c.animator.set('speed', Math.abs(v));
      c.carry({ x: 0, z, yaw: 0 });
      c.update(DT);
      c.worldPose(now);
      feet.forEach((o, f) => {
        if (i > 60 && now[o + 1] - dims.ankle < 0.02 && last[f * S + 1] - dims.ankle < 0.02) {
          slid += Math.hypot(now[o] - last[f * S], now[o + 2] - last[f * S + 2]);
          down += DT;
        }
        for (let k = 0; k < 3; k++) last[f * S + k] = now[o + k];
      });
    }
    return { slide: slid / down, at: c.z, want: z };
  }

  it('is exactly where the game says, and its feet hold their spot at any pace, also when it starts and stops', () => {
    for (const [name, want, most] of [['1.6', () => 1.6, 0.36], ['3', () => 3, 0.38], ['4.2', () => 4.2, 0.31], ['5.5', () => 5.5, 0.34], ['on and off', (t: number) => (Math.floor(t / 0.6) % 2 ? 0 : 4.2), 0.54]] as const) {
      const held = slide(want, 6);
      expect(held.at, name).toBe(held.want);
      expect(held.slide, name).toBeLessThan(most);
    }
    expect(slide(() => 2.4, 6).slide).toBeLessThan(slide(() => 2.4, 6, false).slide);
  });

  it('goes by its motions again without it, follows the ground without a height, and takes one', () => {
    const c = person({ groundAt: (x) => (x > 1 ? 0.3 : 0) });
    c.place({ x: 0, z: 0, yaw: 0 });
    c.animator.set('speed', WALK);
    let worst = 0;
    for (let i = 1; i <= 90; i++) {
      const y = c.y;
      c.carry({ x: i * 0.03, z: 0, yaw: Math.PI / 2 });
      c.update(DT);
      worst = Math.max(worst, c.y - y);
    }
    // Up a step of 30 cm in one stride, not in one frame.
    expect(c.y).toBeCloseTo(0.3, 3);
    expect(worst).toBeLessThan(0.06);
    c.carry({ x: 2.7, y: 1.1, z: 0, yaw: 0 });
    c.update(DT);
    expect([c.x, c.y, c.yaw]).toEqual([2.7, 1.1, 0]);
    const z = c.z;
    for (let i = 0; i < 60; i++) c.update(DT);
    expect(c.z - z).toBeGreaterThan(0.8);
    expect(() => c.carry({ x: NaN, z: 0, yaw: 0 })).toThrow(/numbers/);
  });

  it('lifts a swinging foot over a kerb before it gets there', () => {
    const kerb = (_x: number, z: number): number => (z > 3 ? 0.14 : 0), c = person({ groundAt: kerb }), foot = new Vector3();
    c.place({ x: 0, z: 0, yaw: 0 });
    let through = 0;
    for (let i = 1; i < 240; i++) {
      c.animator.set('speed', WALK);
      c.carry({ x: 0, z: i * DT * WALK, yaw: 0 });
      c.update(DT);
      for (const f of ['footL', 'footR']) {
        c.boneAt(f, foot);
        through = Math.max(through, kerb(0, foot.z) + dims.ankle - foot.y);
      }
    }
    expect(through).toBeLessThan(0.035);
  });

  it('tips over its feet and turns above its hips, at once and without moving a foot', () => {
    const c = person(), at = (n: string): Vector3 => c.boneAt(n, new Vector3());
    c.place({ x: 0, z: 0, yaw: 0 });
    for (let i = 0; i < 30; i++) c.update(DT);
    const foot = at('footL'), head = at('head'), hand = at('handR');
    c.tipAhead = 0.2;
    c.twist = 0.5;
    c.update(0);
    expect(at('footL').distanceTo(foot)).toBeLessThan(0.004);
    expect(at('head').z - head.z).toBeGreaterThan(0.25);
    expect(at('handR').z - hand.z).toBeGreaterThan(0.1);
    c.tipAhead = c.twist = 0;
    c.tipLeft = 0.2;
    c.update(0);
    expect(at('footL').distanceTo(foot)).toBeLessThan(0.004);
    expect(at('head').x - head.x).toBeGreaterThan(0.2);
  });
});

describe('places', () => {
  it('put somebody down who is under forces, and say no to what cannot be', () => {
    const c = person(), body = new AnimPhysics(c, { standing: 'ground', proportions: { height: dims.h } }), car = { position: new Vector3(), quaternion: new Quaternion() }, hips = new Vector3();
    c.update(DT);
    body.push({ x: 60, y: 0, z: 0 });
    for (let i = 0; i < 30; i++) c.update(DT);
    expect(() => c.ride(car)).toThrow(/take it back/);
    c.place({ x: 10, z: -4, yaw: 1 });
    c.update(DT);
    expect(c.driven).toBe(false);
    expect(c.boneAt('hips', hips).distanceTo(new Vector3(10, dims.hipY, -4))).toBeLessThan(0.1);
    const was = c.worldPose();
    for (const dt of [NaN, -1, Infinity]) expect(() => c.update(dt)).toThrow(/Time/);
    expect(() => c.place({ x: NaN, z: 0, yaw: 0 })).toThrow(/place/);
    for (let i = 0; i < 20; i++) c.update(0);
    expect(c.worldPose()).toEqual(was);
  });

  it('a glide ends exactly there, also with a motion that travels, and at any frame rate', () => {
    for (const hz of [24, 60, 144]) {
      const c = person();
      c.place({ x: 1, z: 1, yaw: 0 });
      c.animator.set('speed', WALK);
      for (let i = 0; i < hz; i++) c.update(1 / hz);
      c.animator.set('speed', 0);
      c.glide({ x: 1.4, z: 3, yaw: 1.2 }, 0.8);
      for (let i = 0; i < hz; i++) c.update(1 / hz);
      // What the last of the walk still covered after the glide.
      expect(Math.hypot(c.x - 1.4, c.z - 3)).toBeLessThan(0.05);
      expect(c.yaw).toBeCloseTo(1.2, 6);
    }
  });

  it('ride along with something that turns and tilts, and step off upright, without a jump', () => {
    const c = person(), q = new Quaternion(), frame = { position: new Vector3(3, 0.4, -2), quaternion: q }, w = new Watch();
    const world = new Float64Array(c.pose.length);
    c.place({ x: 3.4, y: 0, z: -2.2, yaw: 2 });
    for (let i = 0; i < 700; i++) {
      const t = i / 60;
      q.setFromEuler(new Euler(0.12 * Math.sin(t * 0.8), 0.3 * t, 0.1 * Math.sin(t), 'YXZ'));
      frame.position.x = 3 + Math.sin(t * 0.3);
      if (i === 100) c.ride(frame);
      if (i === 500) c.ride(null);
      const x = c.x, y = c.y, z = c.z;
      c.update(DT);
      if (i === 100 || i === 500) expect(Math.hypot(c.x - x, c.y - y, c.z - z)).toBeLessThan(0.03);
      w.see(c.worldPose(world), DT, String(i));
    }
    expect(c.frame).toBeNull();
    expect(Math.abs(c.worldPose()[3]) + Math.abs(c.worldPose()[5])).toBeLessThan(1e-9);
    expect(w.change, w.where).toBeLessThan(1);
  });
});

describe('a pose from outside', () => {
  it('drives a character without an animator, and one body serves one person after another', () => {
    const library = makeLibrary(humanoidDims()), theirs = new Animator(library, GRAPH), way = { x: 0, z: 0, yaw: 0 };
    const source: AnimSource = { skeleton: library.skeleton, pose: library.skeleton.pose(), travel: way, update: () => {}, timeLeft: () => Infinity, travelLeft: (out) => Object.assign(out, way) };
    const c = new AnimCharacter(source, { body: HUMANOID_BODY }), spot = { x: 0, z: 0, yaw: 0 };
    const frames = (n: number, speed: number): void => {
      theirs.set('speed', speed);
      for (let i = 0; i < n; i++) {
        theirs.update(1 / 60);
        source.pose.set(theirs.pose);
        spot.z += speed / 60;
        c.carry(spot);
        c.update(1 / 60);
      }
    };
    const apart = (): number => Math.max(...Array.from(c.pose, (v, i) => Math.abs(v - source.pose[i])));
    c.place(spot);
    c.look({ x: 5, y: 1.5, z: 3 });
    c.tipAhead = 0.1;
    frames(40, 1.3);
    expect(apart()).toBeGreaterThan(0.05);
    // Somebody else, elsewhere: nothing of the one before is left, and the feet come in from the clips' own places.
    c.feet = false;
    c.renew({ x: 40, z: -7, yaw: 1 });
    expect(apart()).toBe(0);
    Object.assign(spot, { x: 40, z: -7, yaw: 1 });
    frames(1, 0);
    expect(apart()).toBeLessThan(1e-9);
    expect([c.x, c.z, c.yaw]).toEqual([40, -7, 1]);
    // It has no state of its own to write down.
    expect(() => c.save()).toThrow(RangeError);
  });
});

describe('physics', () => {
  it('takes over a pose and its speed', () => {
    const rig = new ArticulatedHumanoid(), c = person(), out = new Vector3(), q = new Quaternion();
    c.place({ x: 2, z: -1, yaw: 1 });
    c.animator.set('speed', WALK);
    for (let i = 0; i < 100; i++) c.update(DT);
    const now = c.worldPose(), before = c.worldPose(undefined, true);
    rig.matchBones(now, before, c.step);
    const sk = library.skeleton;
    for (const b of rig.bodies) {
      if (!b.bone) continue;
      out.copy(b.boneOriginLocal).applyQuaternion(b.quat).add(b.pos);
      const o = sk.bone(b.bone) * S;
      expect(out.distanceTo(new Vector3().fromArray(now as unknown as number[], o))).toBeLessThan(1e-9);
      expect(Math.abs(q.fromArray(now as unknown as number[], o + 3).dot(b.quat))).toBeCloseTo(1, 9);
    }
    const s = rig.computeSensors();
    expect(s.comVel.length()).toBeGreaterThan(WALK * 0.7);
    expect(s.comVel.length()).toBeLessThan(WALK * 1.3);
    expect(Math.atan2(s.comVel.x, s.comVel.z)).toBeCloseTo(1, 0);
  });

  it('comes back from a push on its feet or from the floor, without a jump at either end', () => {
    let fell = 0;
    for (let k = 0; k < 10; k++) {
      const c = person(), p = new AnimPhysics(c, { standing: 'ground' }), w = new Watch(), g = k * 0.63;
      c.place({ x: 5, z: 5, yaw: k });
      if (k % 2) c.animator.set('speed', WALK);
      const world = new Float64Array(c.pose.length);
      for (let i = 0; i < 90 + k * 5; i++) c.update(DT);
      c.animator.set('speed', 0);
      w.see(c.worldPose(world), DT);
      c.update(DT);
      w.see(c.worldPose(world), DT);
      p.take();
      for (let i = 0; i < 2; i++) {
        c.update(DT);
        w.see(c.worldPose(world), DT, `take ${k}`);
      }
      expect(w.change, w.where).toBeLessThan(3);
      p.push({ x: Math.sin(g) * 30, y: 0, z: Math.cos(g) * 30 });
      let low = 9, i = 0;
      for (; i < 1800 && p.active; i++) {
        c.update(DT);
        low = Math.min(low, c.model.at[S + 1]);
        expect(finite(c.pose)).toBe(true);
      }
      if (low < 0.6) fell++;
      expect(p.active, `back after ${i / 60} s, push ${k}`).toBe(false);
      const back = new Watch();
      for (let n = 0; n < 60; n++) {
        back.see(c.worldPose(world), DT, `back ${k}`);
        c.update(DT);
      }
      expect(back.change, back.where).toBeLessThan(1.6);
      expect(gap(c.pose, c.animator.pose).turn).toBeLessThan(0.5);
    }
    expect(fell).toBeLessThan(5);
  });

  it('refuses a body of another build', () => {
    const c = person();
    expect(() => new AnimPhysics(c, { standing: 'ground', proportions: { height: 1.1 } })).toThrow(/same build/);
  });
});

describe('retargeting', () => {
  it('gives a motion back unchanged for the same skeleton', () => {
    const sk = humanoidSkeleton(dims), map = Object.fromEntries(sk.names.filter((n) => n !== 'root').map((n) => [n, n]));
    // The standard clips move the first bone, which the hips take over.
    const clip = buildHumanoidClips(dims, []).find((c) => c.name === 'Walk')!, out = retargetClip(sk, clip, sk, { ...humanoidRetarget(sk), bones: map, name: 'copy', fps: 48 });
    const lib = new AnimLibrary(sk, [clip, out]), a = new AnimModel(sk), b = new AnimModel(sk);
    const play = (motion: string): Animator => new Animator(lib, { params: {}, layers: [{ name: 'a', start: 's', states: { s: { motion } } }] });
    const x = play('Walk'), y = play('copy');
    for (let i = 0; i < 50; i++) {
      x.update(DT);
      y.update(DT);
      a.update(x.pose);
      b.update(y.pose);
      expect(gap(a.at.slice(S), b.at.slice(S)).place).toBeLessThan(0.006);
    }
  });

  it('puts captured walks on people of any build, with feet that stand still when the walker’s did', () => {
    const folder = new URL('../docs/dms/references/cmu/', import.meta.url), names = readdirSync(folder).filter((f) => /walk\.bvh$/.test(f)).slice(0, 3);
    expect(names.length).toBeGreaterThan(1);
    for (const file of names) {
      const { skeleton, clip } = new BVHLoader().parse(readFileSync(new URL(file, folder), 'utf8'));
      clip.name = file;
      const source = AnimSkeleton.from(skeleton.bones[0]), how = humanoidRetarget(source), map = how.bones;
      expect(Object.keys(map).sort()).toEqual(humanoidSkeleton(dims).names.filter((n) => n !== 'root').sort());
      const theirs = new AnimLibrary(source, [clip], { [file]: { loop: false } }), sm = new AnimModel(source);
      const rest = new AnimModel(source);
      rest.update(source.rest);
      for (const height of [0.75, 1, 1.2]) {
        const target = humanoidSkeleton(humanoidDims({ height })), out = retargetClip(source, clip, target, how);
        const lib = new AnimLibrary(target, [out], { [file]: { loop: false } }), tm = new AnimModel(target);
        const s = new Animator(theirs, { params: {}, layers: [{ name: 'a', start: 's', states: { s: { motion: file } } }] }), t = new Animator(lib, { params: {}, layers: [{ name: 'a', start: 's', states: { s: { motion: file } } }] });
        const sf = source.bone(map.footL) * S, tf = target.bone('footL') * S, hip = (m: AnimModel, b: string): number => m.at[m.skeleton.bone(b) * S + 1];
        const scale = humanoidDims({ height }).hipY / (hip(rest, map.hips) - Math.min(...Array.from({ length: source.size }, (_, i) => rest.at[i * S + 1])));
        const sWas = new Vector3(), tWas = new Vector3(), a = new Vector3(), b = new Vector3();
        let planted = 0, slide = 0, legs = 0;
        for (let i = 0; i < Math.min(600, clip.duration * 60 - 2); i++) {
          s.update(DT);
          t.update(DT);
          sm.update(s.pose);
          tm.update(t.pose);
          a.fromArray(sm.at as unknown as number[], sf).multiplyScalar(scale);
          b.fromArray(tm.at as unknown as number[], tf);
          if (i && a.distanceTo(sWas) / DT < 0.12) {
            planted++;
            slide = Math.max(slide, b.distanceTo(tWas) / DT);
          }
          legs = Math.max(legs, b.y);
          sWas.copy(a);
          tWas.copy(b);
        }
        expect(planted, file).toBeGreaterThan(10);
        expect(slide, `${file} at ${height}, m/s`).toBeLessThan(0.4);
        expect(legs).toBeLessThan(0.6 * height);
      }
    }
  });

  it('goes to a skeleton that shares nothing with ours but two arms and two legs, and back to a child', () => {
    // As bought ones often are: lying on its back in centimetres under a node that turns and shrinks it, arms spread,
    // every bone rolled another way, with shoulders, toes and a longer back, and long legs.
    const plain = humanoidSkeleton(dims), rest = new AnimModel(plain), random = seeded(77);
    rest.update(plain.rest);
    const spot = (n: string): Vector3 => new Vector3().fromArray(rest.at as unknown as number[], plain.bone(n) * S);
    const tall = (v: Vector3): Vector3 => v.setY(v.y < dims.hipY ? v.y * 1.2 : v.y + dims.hipY * 0.2);
    const at: [name: string, parent: string | null, ours: string | null, place: Vector3][] = [['mixamorigHips', null, 'hips', tall(spot('hips'))]];
    const put = (name: string, parent: string, ours: string | null, place: Vector3): void => { at.push([`mixamorig${name}`, `mixamorig${parent}`, ours, place]); };
    put('Spine', 'Hips', null, tall(spot('spine').lerp(spot('hips'), 0.5)));
    put('Spine1', 'Spine', 'spine', tall(spot('spine')));
    put('Spine2', 'Spine1', 'chest', tall(spot('chest')));
    put('Neck', 'Spine2', 'neck', tall(spot('neck')));
    put('Head', 'Neck', 'head', tall(spot('head')));
    for (const [side, k, n] of [['Left', 'L', 1], ['Right', 'R', -1]] as const) {
      const shoulder = tall(spot(`upperArm${k}`)), upper = spot(`upperArm${k}`).distanceTo(spot(`lowerArm${k}`)), lower = spot(`lowerArm${k}`).distanceTo(spot(`hand${k}`));
      put(`${side}Shoulder`, 'Spine2', null, shoulder.clone().setX(0.04 * n));
      put(`${side}Arm`, `${side}Shoulder`, `upperArm${k}`, shoulder);
      put(`${side}ForeArm`, `${side}Arm`, `lowerArm${k}`, shoulder.clone().setX(shoulder.x + upper * n));
      put(`${side}Hand`, `${side}ForeArm`, `hand${k}`, shoulder.clone().setX(shoulder.x + (upper + lower) * n));
      put(`${side}UpLeg`, 'Hips', `thigh${k}`, tall(spot(`thigh${k}`)));
      put(`${side}Leg`, `${side}UpLeg`, `shin${k}`, tall(spot(`shin${k}`)));
      put(`${side}Foot`, `${side}Leg`, `foot${k}`, tall(spot(`foot${k}`)));
      put(`${side}ToeBase`, `${side}Foot`, null, tall(spot(`foot${k}`)).add(new Vector3(0, -0.05, 0.13)));
    }
    const top = new Group(), made = new Map<string, Object3D>();
    top.name = 'Armature';
    top.rotation.x = Math.PI / 2;
    top.scale.setScalar(0.01);
    top.updateMatrixWorld(true);
    for (const [name, parent, , place] of at) {
      const b = new Bone(), on = parent ? made.get(parent)! : top;
      b.name = name;
      on.add(b);
      b.quaternion.setFromEuler(new Euler(random() * 6, random() * 6, random() * 6));
      b.position.copy(on.worldToLocal(place.clone()));
      b.updateMatrixWorld(true);
      made.set(name, b);
    }
    const theirs = AnimSkeleton.from(top), clip = buildHumanoidClips(dims, []).find((c) => c.name === 'Walk')!;
    const map = humanoidRetarget(theirs).bones, name = (n: string): string => map[n];
    expect(Object.fromEntries(at.filter((b) => b[2]).map((b) => [b[2], b[0]]))).toEqual(map);
    const there = retargetClip(plain, clip, theirs, {
      bones: Object.fromEntries(Object.entries(map).map(([a, b]) => [b, a])), hips: name('hips'),
      limbs: Object.values(HUMANOID_LIMBS).map((l) => l.map(name) as [string, string, string]), feet: [HUMANOID_LIMBS.legL, HUMANOID_LIMBS.legR].map((l) => l.map(name) as [string, string, string]),
    });
    const child = humanoidSkeleton(humanoidDims({ height: 0.75 })), back = retargetClip(theirs, there, child, humanoidRetarget(theirs));
    const poses = ([[plain, clip], [theirs, there], [child, back]] as const).map(([sk, c]) => ({
      a: new Animator(new AnimLibrary(sk, [c]), { params: {}, layers: [{ name: 'a', start: 's', states: { s: { motion: 'Walk' } } }] }), m: new AnimModel(sk),
    }));
    const way = (m: AnimModel, a: string, b: string): Vector3 => new Vector3().fromArray(m.at as unknown as number[], m.skeleton.bone(b) * S).sub(new Vector3().fromArray(m.at as unknown as number[], m.skeleton.bone(a) * S)).normalize();
    let worst = 0;
    for (let i = 0; i < 90; i++) {
      for (const p of poses) {
        p.a.update(DT);
        p.m.update(p.a.pose);
      }
      for (const [a, b] of [['thighL', 'shinL'], ['shinL', 'footL'], ['thighR', 'shinR'], ['shinR', 'footR'], ['upperArmL', 'lowerArmL'], ['lowerArmL', 'handL'], ['upperArmR', 'lowerArmR'], ['chest', 'neck'], ['neck', 'head']]) {
        const want = way(poses[0].m, a, b);
        worst = Math.max(worst, want.angleTo(way(poses[1].m, name(a), name(b))), want.angleTo(way(poses[2].m, a, b)));
      }
    }
    expect(worst, 'rad between the same limb on the three').toBeLessThan(0.2);
  });

  it('lays hanging arms along spread ones', () => {
    // The same person with a T for a rest pose and rolled arm bones.
    const roll = new Quaternion().setFromEuler(new Euler(0, 0.9, 0)), t = new Quaternion().setFromEuler(new Euler(0, 0, Math.PI / 2)).multiply(roll);
    const plain = humanoidSkeleton(dims);
    const spread = new AnimSkeleton(plain.names.map((name, i) => {
      const parent = plain.parents[i] < 0 ? null : plain.names[plain.parents[i]], p = new Vector3().fromArray(plain.rest as unknown as number[], i * S);
      if (name === 'lowerArmL' || name === 'handL') p.applyQuaternion(roll.clone().invert());
      return { name, parent, position: p.toArray(), ...(name === 'upperArmL' ? { rotation: t.toArray() as [number, number, number, number] } : {}) };
    }));
    const still = new AnimationClip('still', 1, [new VectorKeyframeTrack('hips.position', [0, 1], [0, dims.hipY, 0, 0, dims.hipY, 0])]);
    const map = Object.fromEntries(plain.names.filter((n) => n !== 'root').map((n) => [n, n]));
    const out = new AnimLibrary(plain, [retargetClip(spread, still, plain, { ...humanoidRetarget(plain), bones: map })]);
    const a = new Animator(out, { params: {}, layers: [{ name: 'a', start: 's', states: { s: { motion: 'still' } } }] }), m = new AnimModel(plain), s = new AnimModel(spread);
    m.update(a.pose);
    s.update(spread.rest);
    for (const b of ['lowerArmL', 'handL', 'lowerArmR', 'head']) {
      const o = plain.bone(b) * S;
      expect(Math.hypot(m.at[o] - s.at[o], m.at[o + 1] - s.at[o + 1], m.at[o + 2] - s.at[o + 2]), b).toBeLessThan(0.03);
    }
  });
});

describe('the visit to the car', () => {
  interface Run { watch: Record<string, Watch>; steps: string[]; reached: number; visit: Visit; end: Float64Array }
  const play = (hz: number, watchAll = true): Run => {
    const v = new Visit(library, dims), dt = 1 / hz, watch: Record<string, Watch> = {}, steps: string[] = [], world = new Float64Array(library.skeleton.size * S);
    let reached = 0, t = 0, pushed = false, all = new Watch();
    v.enter();
    while (t < 45) {
      v.update(dt);
      t += dt;
      if (steps[steps.length - 1] !== v.step) {
        steps.push(v.step);
        // Seen without a gap from one step to the next.
        const next = new Watch();
        Object.assign(next, all, { speed: 0, change: 0, turn: 0 });
        all = watch[`${steps.length} ${v.step}`] = next;
      }
      if (watchAll) all.see(v.character.worldPose(world), dt, `${v.step} ${t.toFixed(2)}`);
      expect(finite(v.character.pose)).toBe(true);
      if (v.step === 'open' && v.door < 0.3) reached = Math.max(reached, v.character.reachError('right'));
      if (v.step === 'seated') v.leave();
      if (v.step === 'free' && !pushed && t > 5) {
        pushed = true;
        v.push(26, -12);
      } else if (v.step === 'free' && pushed) break;
    }
    return { watch, steps, reached, visit: v, end: v.character.worldPose() };
  };

  it('walks up, takes the handle, gets in, gets out, stumbles and stands, and no bone ever jumps', () => {
    const run = play(60);
    expect(run.steps).toEqual(['walk', 'reach', 'open', 'board', 'seated', 'alight', 'close', 'free', 'body', 'free']);
    expect(run.reached).toBeLessThan(0.015);
    for (const [step, w] of Object.entries(run.watch)) {
      // The push itself is a blow, and feet hit the ground under forces.
      const body = step.includes('body');
      expect(w.change, `${step}: m/s from one frame to the next, ${w.where}`).toBeLessThan(body ? 6 : 2.6);
      expect(w.speed, `${step}: m/s`).toBeLessThan(body ? 9 : 5.5);
      expect(w.turn, `${step}: rad/s`).toBeLessThan(body ? 30 : 12);
    }
    const hips = library.skeleton.bone('hips') * S;
    expect(run.end[hips + 1]).toBeGreaterThan(0.85);
  });

  it('gets in and out with the head under the roof and the left foot on the ground', () => {
    const v = new Visit(library, dims), q = new Quaternion(), p = new Vector3(), foot = library.skeleton.bone('footL') * S, head = library.skeleton.bone('head') * S;
    // The top of the opening over the seat, as the page draws it.
    const lintel = 1.4;
    let under = 0, down = 0, last: Float64Array | null = null, slid = 0;
    const see = (): void => {
      const w = v.character.worldPose();
      expect(w[foot + 1], `${v.step}: the foot in the ground`).toBeGreaterThan(dims.ankle - 0.03);
      for (const side of [-0.07, 0, 0.07]) {
        p.set(side, 0.17, 0).applyQuaternion(q.fromArray(w as unknown as number[], head + 3));
        if (w[head] + p.x > 0.92 || w[head] + p.x < 0.8) continue;
        under++;
        expect(w[head + 1] + p.y, `${v.step}: the head in the roof`).toBeLessThan(lintel);
      }
      if (v.step === 'board' && v.animator.state() === 'board' && v.animator.progress() < 0.3) {
        down++;
        if (last) slid += Math.hypot(w[foot] - last[foot], w[foot + 2] - last[foot + 2]);
        last = w;
      }
    };
    v.enter();
    for (let i = 0; i < 2400 && v.step !== 'seated'; i++, see()) v.update(DT);
    v.leave();
    for (let i = 0; i < 2400 && v.step !== 'free'; i++, see()) v.update(DT);
    expect(v.step).toBe('free');
    expect(under).toBeGreaterThan(8);
    expect(down).toBeGreaterThan(20);
    expect(slid).toBeLessThan(0.05);
  });

  it('walks away round the car from right beside it, as after a push against it', () => {
    for (const [x, z] of [[1.1, 0], [1, -0.5], [-1.1, 1], [0, 2.3], [1.2, -2.4], [-0.95, -2.15]]) for (const to of [-3, 3]) {
      const v = new Visit(library, dims, { x, z, yaw: 0 });
      v.walkTo(to, 0.2);
      for (let i = 0; i < 900; i++) {
        v.update(DT);
        expect(Math.abs(v.character.x) < 0.9 && Math.abs(v.character.z) < 2.1, `from ${x}, ${z} to ${to}`).toBe(false);
      }
      expect(Math.hypot(v.character.x - to, v.character.z - 0.2)).toBeLessThan(0.4);
    }
  });

  it('walks round the car, not through it, from any side', () => {
    for (let k = 0; k < 12; k++) {
      const at = (k * Math.PI) / 6, v = new Visit(library, dims, { x: 5 * Math.sin(at), z: 5 * Math.cos(at), yaw: at });
      const outside = (): void => {
        const { x, z } = v.character;
        expect(Math.abs(x) < 1.1 && Math.abs(z) < 2.3, `${x.toFixed(2)}, ${z.toFixed(2)} from ${k}`).toBe(false);
      };
      v.walkTo(-5 * Math.sin(at), -5 * Math.cos(at), RUN);
      for (let i = 0; i < 700; i++) {
        v.update(DT);
        outside();
      }
      expect(Math.hypot(v.character.x + 5 * Math.sin(at), v.character.z + 5 * Math.cos(at))).toBeLessThan(0.4);
      v.enter();
      for (let i = 0; i < 1200 && v.step === 'walk'; i++) {
        v.update(DT);
        outside();
      }
      expect(v.step).toBe('reach');
    }
  });

  it('comes to the same end at 30 and 120 frames a second', () => {
    for (const hz of [30, 120]) expect(play(hz, false).steps).toEqual(['walk', 'reach', 'open', 'board', 'seated', 'alight', 'close', 'free', 'body', 'free']);
  });

  it('is the same to the bit when played again, and goes on from a save in the middle of anything', () => {
    const a = new Visit(library, dims), b = new Visit(library, dims);
    a.enter();
    b.enter();
    for (let i = 0; i < 700; i++) {
      a.update(DT);
      b.update(DT);
      expect(b.character.pose).toEqual(a.character.pose);
      if (i % 23 !== 0) continue;
      const c = person(), from = a.character, save = JSON.parse(JSON.stringify(from.save()));
      const arm = (from as unknown as { arms: { right: { target: never }; left: { target: never } }; lookAt: never });
      c.restore(save, { frame: from.frame, right: arm.arms.right.target, left: arm.arms.left.target, look: arm.lookAt });
      expect(c.worldPose()).toEqual(from.worldPose());
      const again = person();
      again.restore(save, { frame: from.frame, right: arm.arms.right.target, left: arm.arms.left.target, look: arm.lookAt });
      for (let k = 0; k < 5; k++) {
        c.update(DT);
        again.update(DT);
      }
      expect(again.pose).toEqual(c.pose);
    }
  });
});
