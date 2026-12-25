/** Humanoid stances and moves: hands and feet on things that heave (`src/assets/humanoid/`: `stance.ts`, `moves.ts`, `climb.ts`, `afloat.ts`). */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  buildHumanoidRig, dropIntoWater, hangOnLine, haulOut, HUMANOID_LIMB_NAMES, humanoidDims, HumanoidFrame, HumanoidHandover, HumanoidMove, HumanoidPuppet, HumanoidSitter, HumanoidStance,
  HumanoidSwimmer, moveAlongLine, sitDown, standUp, stepOver, stepUp, type ClimbRail, type HumanoidFrames, type HumanoidPoint,
} from 'fresnel-engine/characters';

const UP = new THREE.Vector3(0, 1, 0);
const puppetOf = (size: number): HumanoidPuppet => new HumanoidPuppet(buildHumanoidRig(humanoidDims()).root, size);
/** Where the drawn rig has its hips, grips and soles. */
function drawn(p: HumanoidPuppet, out = new HumanoidStance()): HumanoidStance {
  p.rig.updateMatrixWorld(true);
  p.read((name, m) => void m.copy((p.rig.name === name ? p.rig : p.rig.getObjectByName(name)!).matrixWorld), out);
  return out;
}

/** A small boat that heaves, rolls and pitches as `sea` 0 … 1 has it, with everything there is to climb on it and beside it. */
class Boat {
  readonly frames: Record<string, HumanoidFrame> = {};
  private readonly parts: [string, THREE.Vector3, THREE.Quaternion][] = [];
  private readonly root = new THREE.Object3D();
  constructor(readonly sea: number, readonly size: number) {
    const add = (name: string, x: number, y: number, z: number, yaw = 0): void => {
      this.parts.push([name, new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(UP, yaw)]);
      this.frames[name] = new HumanoidFrame();
    };
    add('deck', 0, 0.45, 0);
    add('rail', 1.42, 0.45, 0, -Math.PI / 2);
    add('out', 1.42, 0.45, 0, Math.PI / 2);
    add('seat', -0.86, 0.955, 0, Math.PI / 2);
    for (const [name, x, y, yaw] of [['water', 1.42, 0, -Math.PI / 2], ['ledge', 1.72, 1.5, Math.PI / 2], ['edge', 2, 1.4, -Math.PI / 2], ['quay', 5, 1.5, 0], ['sea', 5, 0, 0]] as const) this.frames[name] = new HumanoidFrame().set(new THREE.Vector3(x, y, 0), new THREE.Quaternion().setFromAxisAngle(UP, yaw));
    this.move(0);
  }
  move(t: number): void {
    const s = this.sea;
    this.root.position.set(0, s * 0.3 * Math.sin(t * 1.7), s * 0.1 * Math.sin(t * 1.1));
    this.root.rotation.set(s * 0.1 * Math.sin(t * 1.3), 0, s * 0.14 * Math.sin(t * 1.9));
    this.root.updateMatrixWorld();
    for (const [name, at, turn] of this.parts) this.frames[name].set(at.clone().applyMatrix4(this.root.matrixWorld), this.root.quaternion.clone().multiply(turn));
  }
  grip = (side: 'L' | 'R', x: number): HumanoidPoint => [x + (side === 'L' ? 0.25 : -0.25) * this.size, 0.02, -0.27];
  get rail(): ClimbRail {
    return { on: 'rail', water: 'water', floor: 0.45, top: 0.37, radius: 0.28, grips: { L: this.grip('L', 0), R: this.grip('R', 0) }, inside: { L: [0.21, 0.95 - (1 - this.size) * 0.9, 0.52] } };
  }
}

/** Standing on the deck before the seat, or anywhere else: where the passages that begin on the feet begin. */
function standing(m: HumanoidMove, p: HumanoidPuppet, on: string, x: number, y: number, z: number, yaw: number): void {
  const k = p.scale, s = Math.sin((yaw * Math.PI) / 180), c = Math.cos((yaw * Math.PI) / 180);
  m.body(0, on, [x, y + p.hipHeight * 0.95, z], [3, yaw, 0]).back(0, [3, 0, 0]);
  for (const [side, q] of [['L', 1], ['R', -1]] as const) {
    m.foot(side, 0, on, [x + q * 0.1 * k * c, y, z - q * 0.1 * k * s], { toe: [s, 0, c], hold: 1 });
    m.hand(side, 0, 'chest', [0.3 * q, -0.3, 0.1]);
  }
}

const PASSAGES: Record<string, (m: HumanoidMove, p: HumanoidPuppet, b: Boat) => number> = {
  haulOut: (m, p, b) => haulOut(m, 0, p, b.rail).end,
  moveAlongLine: (m, p, b) => moveAlongLine(m, 0, p, b.rail, b.grip, 1, 0).end,
  stepOver: (m, p, b) => stepOver(m, 0, p, b.rail, 'edge').end,
  stepUp: (m, p, b) => {
    const k = p.scale, high = 0.86 - (1 - k) * 0.9;
    standing(m, p, 'deck', 1.42 - 0.28 - 0.42 * k - 0.08, 0, 0, 90);
    return stepUp(m, 0, p, { on: 'out', top: 0.37, radius: 0.28 }, { on: 'ledge', tread: [0, -0.37, -0.12], hoops: { L: [0.36, high, 0.05], R: [-0.36, high, 0.05] } }).end;
  },
  sitDown: (m, p) => {
    standing(m, p, 'seat', 0, -0.505, 0.42 * p.scale, 0);
    return sitDown(m, 0, p, { on: 'seat', floor: -0.505, edge: 0.21 }).end;
  },
  standUp: (m, p) => standUp(m, 0, p, { on: 'seat', floor: -0.505, edge: 0.21 }).end,
  'dropIntoWater, a jump': (m, p) => dropIntoWater(m, 0, p, 'quay', 'sea', 1.5, { over: 0.3 }).end,
  'dropIntoWater, careful': (m, p) => dropIntoWater(m, 0, p, 'quay', 'sea', 1.5, { over: 0.3, careful: true }).end,
};

describe('humanoid passages', () => {
  const cases = Object.keys(PASSAGES).flatMap((name) => [1, 0.66].flatMap((size) => [0, 0.6].map((sea) => [name, size, sea] as const)));
  it.each(cases)('%s, size %s, sea %s: holds hold, soles stay put, nothing jumps', (name, size, sea) => {
    const p = puppetOf(size), boat = new Boat(sea, size), m = new HumanoidMove(), want = new HumanoidStance(), now = new HumanoidStance();
    const end = PASSAGES[name](m, p, boat), dt = 1 / 60, was = new Map<string, THREE.Vector3>(), step = new Map<string, THREE.Vector3>();
    expect(end).toBeGreaterThan(0.8);
    expect(end).toBeLessThan(3.6);
    for (let t = 0; t <= end; t += dt) {
      boat.move(t);
      m.sample(t, boat.frames as HumanoidFrames, p, want);
      p.pose(want, t ? dt : 0);
      drawn(p, now);
      expect(p.gave, `dragged at ${t.toFixed(2)}`).toBeLessThan(size < 1 ? 0.35 : 0.3);
      for (const part of ['hips', ...HUMANOID_LIMB_NAMES] as const) {
        const at = part === 'hips' ? now.hips : now[part].at, before = was.get(part);
        expect(Number.isFinite(at.x + at.y + at.z)).toBe(true);
        if (part !== 'hips' && want[part].hold >= 0.99) expect(at.distanceTo(want[part].at), `${part} slips at ${t.toFixed(2)}`).toBeLessThan(0.01);
        if (before) {
          const now1 = at.clone().sub(before), last = step.get(part);
          if (last) expect(now1.distanceTo(last), `${part} jumps at ${t.toFixed(2)}`).toBeLessThan(0.1);
          step.set(part, now1);
        }
        was.set(part, at.clone());
      }
    }
  });

  it('ends haulOut on the feet inside the rail, and moveAlongLine where hang waits', () => {
    const p = puppetOf(1), b = new Boat(0, 1), s = new HumanoidStance(), h = new HumanoidStance();
    const m = new HumanoidMove(), up = haulOut(m, 0, p, b.rail);
    m.sample(up.end, b.frames, p, s);
    expect(s.legL.at.y).toBeCloseTo(0.45, 2);
    expect(s.legR.at.y).toBeCloseTo(0.45, 2);
    expect(s.hips.x).toBeCloseTo(1.42 - up.inside, 2);
    expect(up.wet!).toBeGreaterThan(0);
    const along = new HumanoidMove(), wait = new HumanoidMove(), end = moveAlongLine(along, 0, p, b.rail, b.grip, 1, 0).end;
    hangOnLine(wait, 0, p, b.rail);
    along.sample(end, b.frames, p, s);
    wait.sample(0, b.frames, p, h);
    for (const l of HUMANOID_LIMB_NAMES.slice(0, 2)) expect(s[l].at.distanceTo(h[l].at)).toBeLessThan(1e-3);
    expect(s.hips.distanceTo(h.hips)).toBeLessThan(1e-3);
  });
});

describe('HumanoidMove.walk', () => {
  it('puts one foot down after the other and never slides the one that carries', () => {
    const p = puppetOf(1), m = new HumanoidMove(), b = new Boat(0, 1), s = new HumanoidStance(), was = new HumanoidStance();
    expect(() => m.rest(1, 'legL')).toThrow('no key');
    standing(m, p, 'quay', 0, 0, 0, 0);
    const end = m.walk(0, 'quay', [{ x: 0, z: 0, yaw: 0 }, { x: 0, z: 2.4, yaw: 0 }, { x: 1.2, z: 3, yaw: Math.PI / 2 }], p, { beat: 0.4 });
    let highest = 0;
    for (let t = 0; t <= end; t += 1 / 60) {
      m.sample(t, b.frames, p, s);
      if (t) for (const l of ['legL', 'legR'] as const) if (s[l].hold >= 0.99 && was[l].hold >= 0.99) expect(s[l].at.distanceTo(was[l].at), `${l} at ${t.toFixed(2)}`).toBeLessThan(1e-3);
      highest = Math.max(highest, Math.min(s.legL.at.y, s.legR.at.y) - 1.5);
      was.copy(s);
    }
    expect(highest, 'both feet in the air').toBeLessThan(0.03);
    expect(s.hips.x).toBeCloseTo(5 + 1.2, 1);
    expect(s.hips.z).toBeCloseTo(3, 1);
  });
});

describe('HumanoidPuppet', () => {
  it('reads back the pose it was given', () => {
    const p = puppetOf(0.8), s = new HumanoidStance(), sitter = new HumanoidSitter(p, 0.4), b = new Boat(0, 0.8);
    sitter.pose(0, b.frames.seat, { on: 'seat', floor: -0.505, edge: 0.21 }, s);
    p.pose(s, 0);
    const read = drawn(p);
    expect(read.hips.distanceTo(s.hips)).toBeLessThan(0.02);
    for (const l of HUMANOID_LIMB_NAMES) expect(read[l].at.distanceTo(s[l].at), l).toBeLessThan(0.01);
    // And posing what was read changes nothing.
    p.pose(read, 0);
    const again = drawn(p);
    for (const l of HUMANOID_LIMB_NAMES) expect(again[l].at.distanceTo(read[l].at), l).toBeLessThan(2e-3);
  });

  it('moves the body to reach a firm hold, and takes it back slowly when that lets go', () => {
    const p = puppetOf(1), b = new Boat(0, 1), s = new HumanoidStance(), m = new HumanoidMove();
    standing(m, p, 'quay', 0, 0, 0, 0);
    m.sample(0, b.frames, p, s);
    s.legL.hold = s.legR.hold = 0;
    s.armL.at.copy(s.hips).add(new THREE.Vector3(0.2, 0.5, 1.1));
    s.armL.hold = 1;
    p.pose(s, 0);
    expect(p.gave).toBeGreaterThan(0.1);
    expect(drawn(p).armL.at.distanceTo(s.armL.at)).toBeLessThan(0.01);
    const held = drawn(p).hips.clone();
    s.armL.hold = 0;
    p.pose(s, 1 / 60);
    expect(drawn(p).hips.distanceTo(held)).toBeLessThan(held.distanceTo(s.hips) * 0.15);
    for (let i = 0; i < 90; i++) p.pose(s, 1 / 60);
    expect(drawn(p).hips.distanceTo(s.hips)).toBeLessThan(5e-3);
  });
});

describe('afloat', () => {
  it('swims, treads water and waves without a jerk', () => {
    const p = puppetOf(1), swimmer = new HumanoidSwimmer(p, 0.3), s = new HumanoidStance(), was = new HumanoidStance(), read = new HumanoidStance();
    let x = 0, strokes = 0;
    for (let i = 0; i < 1500; i++) {
      const speed = 2.6 * THREE.MathUtils.smoothstep(i, 300, 330) * (1 - THREE.MathUtils.smoothstep(i, 900, 930));
      x += speed / 60;
      swimmer.pose(1 / 60, x, 0, 0, Math.PI / 2, speed, i < 200 ? 1 : 0, s);
      if (swimmer.struck) strokes++;
      p.pose(s, 1 / 60);
      drawn(p, read);
      expect(read.hips.y).toBeLessThan(-0.1);
      // A mouth over the water: the chest stays near it.
      expect(read.hips.y).toBeGreaterThan(-0.6);
      if (i) for (const l of HUMANOID_LIMB_NAMES) expect(read[l].at.distanceTo(was[l].at), `${l} at ${i}`).toBeLessThan(0.14);
      was.copy(read);
    }
    expect(strokes).toBeGreaterThan(12);
  });

  it('sits still on a seat that heaves, and holds on harder the rougher it gets', () => {
    const seat = { on: 'seat', floor: -0.505, edge: 0.21 }, braced: number[] = [];
    for (const sea of [0, 1]) {
      const p = puppetOf(1), b = new Boat(sea, 1), sitter = new HumanoidSitter(p, 0.2), s = new HumanoidStance(), local = new THREE.Vector3(), feet: THREE.Vector3[] = [];
      for (let i = 0; i < 600; i++) {
        b.move(i / 60);
        sitter.pose(1 / 60, b.frames.seat, seat, s);
        p.pose(s, 1 / 60);
        feet.push(local.copy(drawn(p).legL.at).applyMatrix4(b.frames.seat.matrix.clone().invert()).clone());
      }
      expect(Math.max(...feet.map((f) => f.distanceTo(feet[0]))), 'the feet stay where they are on the deck').toBeLessThan(0.02);
      expect(feet[0].y).toBeCloseTo(-0.505, 2);
      braced.push(sitter.brace);
    }
    expect(braced[1]).toBeGreaterThan(braced[0] + 0.1);
  });

  it('goes from one stance to the next without a step, carried by what they are on', () => {
    const p = puppetOf(1), b = new Boat(1, 1), from = new HumanoidStance(), to = new HumanoidStance(), hand = new HumanoidHandover(), m = new HumanoidMove(), n = new HumanoidMove();
    standing(m, p, 'deck', 0.4, 0, 0, 0);
    standing(n, p, 'deck', -0.2, 0, 0.3, 90);
    b.move(1);
    m.sample(0, b.frames, p, from);
    hand.start(from, b.frames.deck, 0.5);
    let last = from.hips.clone().applyMatrix4(b.frames.deck.matrix.clone().invert());
    const first = last.clone();
    for (let t = 1 / 60; t < 0.7; t += 1 / 60) {
      b.move(1 + t);
      n.sample(0, b.frames, p, to);
      hand.apply(1 / 60, b.frames.deck, to);
      const now = to.hips.clone().applyMatrix4(b.frames.deck.matrix.clone().invert());
      expect(now.distanceTo(last)).toBeLessThan(0.05);
      last = now;
    }
    expect(hand.busy).toBe(false);
    expect(last.distanceTo(first)).toBeCloseTo(Math.hypot(0.6, 0.3), 2);
  });
});
