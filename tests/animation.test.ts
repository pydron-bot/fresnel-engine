import { readFileSync, readdirSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { AnimationClip, AnimationMixer, Euler, Quaternion, QuaternionKeyframeTrack, Vector3, VectorKeyframeTrack } from 'three';
import { BVHLoader } from 'three/examples/jsm/loaders/BVHLoader.js';
import {
  AnimCharacter, Animator, AnimLibrary, AnimModel, AnimPhysics, AnimSkeleton, humanoidBoneMap, retargetClip, type AnimatorSave, type AnimGraph, type AnimPose,
} from '../src/animation/index';
import { AnimLimb } from '../src/animation/ik';
import { AnimOffset, quatFromVector } from '../src/animation/pose';
import { addTravel, travelOf } from '../src/animation/motion';
import { buildHumanoidClips, buildHumanoidRig, HumanoidPoser, humanoidDims, HUMANOID_LIMBS, solveTwoBone } from '../src/assets/humanoid/index';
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
    const rig = buildHumanoidRig(dims), clips = buildHumanoidClips(dims, []), lib = new AnimLibrary(AnimSkeleton.humanoid(dims), clips);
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
    const sk = AnimSkeleton.humanoid(dims), walk = library.get('Walk');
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
    const lib = new AnimLibrary(AnimSkeleton.humanoid(dims), buildHumanoidClips(dims, []), { Punch: { loop: false }, Walk: { speed: 1.6 } });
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
    const lib = new AnimLibrary(AnimSkeleton.humanoid(dims), buildHumanoidClips(dims, []));
    const a = new Animator(lib, {
      params: { on: true },
      layers: [{ name: 'l', start: 'a', states: { a: { motion: 'Idle' }, b: { motion: 'Walk' } }, transitions: [{ from: 'a', to: 'b', when: { on: true } }, { from: 'b', to: 'a', when: { on: true } }] }],
    });
    for (let i = 0; i < 50; i++) a.update(DT);
    expect(finite(a.pose)).toBe(true);
  });

  it('blends along a line and on a plane: alone at its place, together 1 everywhere, no holes', () => {
    const clips = buildHumanoidClips(dims, []), names = ['Idle', 'Walk', 'Run', 'Cheer', 'Hail'];
    const lib = new AnimLibrary(AnimSkeleton.humanoid(dims), clips);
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
    const lib = new AnimLibrary(AnimSkeleton.humanoid(dims), buildHumanoidClips(dims, []), { Shoot: { loop: false } });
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
    const lib = new AnimLibrary(AnimSkeleton.humanoid(dims), clips, { Walk: { speed: 1.6 }, Run: { speed: 5.5 } });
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

describe('hands, feet and eyes', () => {
  it('bend a limb as the standard person’s own solver does', () => {
    const poser = new HumanoidPoser(dims), sk = AnimSkeleton.humanoid(dims), r = seeded(3), bones = sk.names.map((n) => poser.bone(n as 'root'));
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
    const a = new Animator(library, GRAPH), c = new AnimCharacter(a), w = new Watch();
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
    const c = new AnimCharacter(new Animator(library, GRAPH), {}), thing = { x: -0.2, y: 1.2, z: 0.4 };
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
    const c = new AnimCharacter(new Animator(library, GRAPH), { groundAt: ground }), w = new Watch();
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

describe('places', () => {
  it('a glide ends exactly there, also with a motion that travels, and at any frame rate', () => {
    for (const hz of [24, 60, 144]) {
      const c = new AnimCharacter(new Animator(library, GRAPH));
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
    const c = new AnimCharacter(new Animator(library, GRAPH)), q = new Quaternion(), frame = { position: new Vector3(3, 0.4, -2), quaternion: q }, w = new Watch();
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

describe('physics', () => {
  it('takes over a pose and its speed', () => {
    const rig = new ArticulatedHumanoid(), c = new AnimCharacter(new Animator(library, GRAPH)), out = new Vector3(), q = new Quaternion();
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
      const c = new AnimCharacter(new Animator(library, GRAPH)), p = new AnimPhysics(c, { standing: 'ground' }), w = new Watch(), g = k * 0.63;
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
    const c = new AnimCharacter(new Animator(library, GRAPH));
    expect(() => new AnimPhysics(c, { standing: 'ground', proportions: { height: 1.1 } })).toThrow(/same build/);
  });
});

describe('retargeting', () => {
  it('gives a motion back unchanged for the same skeleton', () => {
    const sk = AnimSkeleton.humanoid(dims), map = Object.fromEntries(sk.names.filter((n) => n !== 'root').map((n) => [n, n]));
    // The standard clips move the first bone, which the hips take over.
    const clip = buildHumanoidClips(dims, []).find((c) => c.name === 'Walk')!, out = retargetClip(sk, clip, sk, { bones: map, name: 'copy', fps: 48 });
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
      const source = AnimSkeleton.from(skeleton.bones[0]), map = humanoidBoneMap(source);
      expect(Object.keys(map).sort()).toEqual(AnimSkeleton.humanoid(dims).names.filter((n) => n !== 'root').sort());
      const theirs = new AnimLibrary(source, [clip], { [file]: { loop: false } }), sm = new AnimModel(source);
      const rest = new AnimModel(source);
      rest.update(source.rest);
      for (const height of [0.75, 1, 1.2]) {
        const target = AnimSkeleton.humanoid(humanoidDims({ height })), out = retargetClip(source, clip, target);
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

  it('lays hanging arms along spread ones', () => {
    // The same person with a T for a rest pose and rolled arm bones.
    const roll = new Quaternion().setFromEuler(new Euler(0, 0.9, 0)), t = new Quaternion().setFromEuler(new Euler(0, 0, Math.PI / 2)).multiply(roll);
    const plain = AnimSkeleton.humanoid(dims);
    const spread = new AnimSkeleton(plain.names.map((name, i) => {
      const parent = plain.parents[i] < 0 ? null : plain.names[plain.parents[i]], p = new Vector3().fromArray(plain.rest as unknown as number[], i * S);
      if (name === 'lowerArmL' || name === 'handL') p.applyQuaternion(roll.clone().invert());
      return { name, parent, position: p.toArray(), ...(name === 'upperArmL' ? { rotation: t.toArray() as [number, number, number, number] } : {}) };
    }));
    const still = new AnimationClip('still', 1, [new VectorKeyframeTrack('hips.position', [0, 1], [0, dims.hipY, 0, 0, dims.hipY, 0])]);
    const map = Object.fromEntries(plain.names.filter((n) => n !== 'root').map((n) => [n, n]));
    const out = new AnimLibrary(plain, [retargetClip(spread, still, plain, { bones: map })]);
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
      const c = new AnimCharacter(new Animator(library, GRAPH)), from = a.character, save = JSON.parse(JSON.stringify(from.save()));
      const arm = (from as unknown as { arms: { right: { target: never }; left: { target: never } }; lookAt: never });
      c.restore(save, { frame: from.frame, right: arm.arms.right.target, left: arm.arms.left.target, look: arm.lookAt });
      expect(c.worldPose()).toEqual(from.worldPose());
      const again = new AnimCharacter(new Animator(library, GRAPH));
      again.restore(save, { frame: from.frame, right: arm.arms.right.target, left: arm.arms.left.target, look: arm.lookAt });
      for (let k = 0; k < 5; k++) {
        c.update(DT);
        again.update(DT);
      }
      expect(again.pose).toEqual(c.pose);
    }
  });
});
