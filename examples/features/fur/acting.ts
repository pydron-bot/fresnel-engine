/** What the fox does: it breathes, looks about, blinks, turns its ears, leans into a hand, and shakes itself dry. */
import { Bone, Euler, Quaternion, Skeleton, Vector3 } from 'three/webgpu';
import { SeededRandom } from '../../../src/core/random';
import { BONES, lidTurn, SLANT, type BoneName } from './fox';

export function makeBones(): { bones: Bone[]; skeleton: Skeleton; root: Bone } {
  const bones = BONES.map(([name, parent, at]) => {
    const b = new Bone();
    b.name = name;
    const from = (BONES as readonly (readonly [string, number, readonly number[]])[])[parent]?.[2] ?? [0, 0, 0];
    b.position.set(at[0] - from[0], at[1] - from[1], at[2] - from[2]);
    return b;
  });
  BONES.forEach(([, parent], i) => { if (parent >= 0) bones[parent].add(bones[i]); });
  bones[0].updateMatrixWorld(true);
  return { bones, skeleton: new Skeleton(bones), root: bones[0] };
}

/** A number that follows another without a jerk. */
class Follow {
  v = 0;
  private s = 0;
  constructor(public at: number, private readonly quick: number) { this.v = at; }
  step(dt: number): number {
    const q = this.quick, x = this.v - this.at, t = (this.s + q * x) * dt, e = Math.exp(-q * dt);
    this.s = (this.s - q * t) * e;
    return (this.v = this.at + (x + t) * e);
  }
}

const ease = (a: number, b: number, v: number): number => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Seconds that shaking takes. */
export const SHAKE = 1.7;
/** How far a part swings `k` of the way through a shake that reaches it at `from`. */
const wave = (from: number, k: number): number => Math.sin((k - from) * SHAKE * Math.PI * 2 * 5.4) * ease(from, from + 0.12, k) * (1 - ease(0.62 + from * 0.8, 0.8 + from * 0.8, k));

const LID_BONES = ['lidUL', 'lidUR', 'lidDL', 'lidDR'] as const satisfies readonly BoneName[];
/** The line through the corners of the left and the right eye. */
export const TILT = [1, -1].map((s) => new Quaternion().setFromEuler(new Euler(0, s * SLANT.out, s * SLANT.up, 'YXZ')));

export class Acting {
  /** How shut the eyes are. */
  readonly lids = { left: 0, right: 0 };
  /** Where the eyes look, in the head's space. */
  readonly gaze = new Vector3(0, 0, 1);
  /** 0 to 1: how much it enjoys what is being done. */
  joy = 0;
  private readonly bone: Record<BoneName, Bone>;
  private readonly random = new SeededRandom(11);
  private t = 0;
  private shaking = -1;
  private readonly yaw = new Follow(0.42, 3.4);
  private readonly pitch = new Follow(0.02, 3.4);
  private readonly roll = new Follow(0.06, 3);
  private readonly lean = new Follow(0, 3);
  private readonly shut = new Follow(0, 7);
  private readonly ears = [{ turn: new Follow(0, 11), fold: new Follow(0, 9), next: 1.7, flick: 0 }, { turn: new Follow(0, 11), fold: new Follow(0, 9), next: 3.1, flick: 0 }];
  private nextLook = 3.6;
  private nextBlink = 1.6;
  private blink = 9;
  private slow = false;
  private readonly eyes = { x: new Follow(0, 16), y: new Follow(0, 16) };
  private readonly palm = { side: 0, high: 0, head: 0, back: 0 };
  private handFor = 0;
  private readonly seen = { side: 0, up: 0 };
  private seenFor = 0;
  private readonly e = new Euler(0, 0, 0, 'YXZ');
  private readonly q = new Quaternion();
  private readonly untilt = new Quaternion();
  private readonly chestY: number;

  constructor(bones: readonly Bone[], private readonly toCamera: () => number) {
    this.bone = Object.fromEntries(BONES.map(([n], i) => [n, bones[i]])) as Record<BoneName, Bone>;
    this.chestY = this.bone.chest.position.y;
  }

  /** A hand strokes it at a point of its own space. */
  stroked(at: Vector3): void {
    this.palm.side = Math.max(-1, Math.min(1, at.x / 0.07));
    this.palm.high = ease(0.18, 0.42, at.y);
    this.palm.head = ease(0.37, 0.44, at.y);
    this.palm.back = ease(0.02, -0.12, at.z);
    this.handFor = 0.35;
  }

  /** Something moves before it, off to the side and up as seen from the front, -1 to 1: it looks there. */
  watch(side: number, up: number): void {
    this.seen.side = Math.max(-1, Math.min(1, side));
    this.seen.up = Math.max(-1, Math.min(1, up));
    this.seenFor = 1.6;
  }

  shake(): void {
    if (this.shaking < 0) this.shaking = 0;
  }
  /** 0 to 1 while it shakes, else -1. */
  get shakes(): number {
    return this.shaking < 0 ? -1 : this.shaking / SHAKE;
  }

  private set(name: BoneName, pitch: number, yaw: number, roll: number): void {
    this.bone[name].quaternion.copy(this.q.setFromEuler(this.e.set(pitch, yaw, roll)));
  }

  /** Turns the lids about the lines through the corners of the eyes. */
  close(left: number, right: number): void {
    this.lids.left = left;
    this.lids.right = right;
    for (let i = 0; i < 4; i++) {
      const b = this.bone[LID_BONES[i]], tilt = TILT[i & 1], half = lidTurn(i < 2, i & 1 ? right : left) / 2;
      b.quaternion.copy(tilt).multiply(this.q.set(Math.sin(half), 0, 0, Math.cos(half))).multiply(this.untilt.copy(tilt).conjugate());
    }
  }

  update(dt: number): void {
    this.t += dt;
    const { t, random } = this;
    this.handFor -= dt;
    const hand = this.handFor > 0 ? this.palm : null;
    this.joy += ((hand ? 1 : 0) - this.joy) * (1 - Math.exp(-dt * (hand ? 2.6 : 0.7)));
    const { joy } = this;

    // Looking: at the viewer most of the time, now and then at something in the wood.
    if ((this.nextLook -= dt) < 0) {
      const away = random.next() < 0.4;
      this.nextLook = away ? 1.6 + random.next() * 1.8 : 3.5 + random.next() * 4;
      this.yaw.at = away ? this.toCamera() + (random.next() - 0.5) * 1.3 : this.toCamera() * 0.82;
      this.pitch.at = away ? (random.next() - 0.55) * 0.22 : 0.03;
      this.roll.at = away ? 0 : (random.next() - 0.35) * 0.24;
      this.eyes.x.at = away ? (random.next() - 0.5) * 0.3 : 0.05;
      this.eyes.y.at = (random.next() - 0.5) * 0.12;
    }
    this.seenFor -= dt;
    if (!hand && this.seenFor > 0) {
      const { side, up } = this.seen;
      this.yaw.at = this.toCamera() * 0.85 + side * 0.42;
      this.pitch.at = 0.02 - up * 0.2;
      this.eyes.x.at = side * 0.32;
      this.eyes.y.at = up * 0.24;
      this.nextLook = Math.max(this.nextLook, 0.8);
    }
    if (hand) {
      // Into the hand: the head tips towards it and up, the body gives a little.
      this.yaw.at = this.toCamera() * 0.55 + hand.side * 0.24 * (1 - hand.head * 0.6);
      this.roll.at = -hand.side * (0.16 + 0.16 * hand.head);
      this.pitch.at = -0.1 - 0.12 * hand.head;
      this.lean.at = -hand.side * 0.05 * (1 - hand.head * 0.5);
      this.nextLook = Math.max(this.nextLook, 1.2);
    } else this.lean.at = 0;
    this.yaw.at = Math.max(-0.95, Math.min(0.95, this.yaw.at));

    // Blinking; slowly when content.
    if ((this.nextBlink -= dt) < 0) { this.slow = random.next() < 0.35; this.blink = 0; this.nextBlink = 2.4 + random.next() * 3.6; }
    this.blink += dt;
    const long = this.slow ? 1.15 : 0.26, blink = this.blink < long ? Math.sin((this.blink / long) * Math.PI) ** (this.slow ? 0.8 : 0.6) : 0;
    // Stroked, it closes its eyes for good; half closed for long it would look cross.
    this.shut.at = joy > (this.shut.at > 0.5 ? 0.22 : 0.4) ? 1 : 0.06;
    const shaken = this.shaking >= 0 ? ease(0, 0.12, this.shakes) * (1 - ease(0.8, 1, this.shakes)) : 0, closed = Math.min(1, Math.max(this.shut.step(dt), blink, shaken));
    this.close(closed, Math.min(1, closed * (1 + 0.04 * joy)));

    // Ears: each on its own, towards the hand, back when the head is stroked.
    for (let i = 0; i < 2; i++) {
      const ear = this.ears[i], s = i ? -1 : 1;
      if ((ear.next -= dt) < 0) { ear.next = 1.8 + random.next() * 5; if (random.next() < 0.45) ear.flick = 0.34; else ear.turn.at = (random.next() - 0.45) * 0.75; }
      ear.flick = Math.max(0, ear.flick - dt);
      if (hand) { ear.turn.at = s * hand.side > 0 ? -0.35 : 0.3; ear.fold.at = 0.2 + 0.55 * hand.head + 0.2 * hand.back; } else ear.fold.at = 0.05 * Math.sin(t * 0.5 + i);
      const twitch = ear.flick > 0 ? Math.sin((0.34 - ear.flick) * 46) * 0.3 * (ear.flick / 0.34) : 0;
      this.set(i ? 'earR' : 'earL', -ear.fold.step(dt) * 0.55, s * -(ear.turn.step(dt) * 0.7 + ear.fold.v * 0.55) + twitch, s * (-ear.fold.v * 0.28) + twitch * 0.6);
    }

    // Breath, deeper when it is stroked.
    const rate = 1.55 + 0.25 * joy, breath = Math.sin(t * rate) * 0.5 + 0.5, deep = 0.016 + 0.012 * joy;
    this.bone.chest.scale.set(1 + breath * deep * 1.4, 1 + breath * deep * 0.5, 1 + breath * deep * 1.5);
    this.bone.chest.position.y = this.chestY + breath * 0.0012;
    this.bone.hips.scale.set(1 + (1 - breath) * deep * 0.5, 1, 1 + (1 - breath) * deep * 0.4);
    // (The neck does not grow with the chest.)
    this.bone.neck.scale.set(1 / this.bone.chest.scale.x, 1 / this.bone.chest.scale.y, 1 / this.bone.chest.scale.z);

    let sh = 0, sc = 0, sn = 0, st = 0;
    if (this.shaking >= 0) {
      this.shaking += dt;
      const k = this.shakes;
      // It starts at the head and runs to the tail.
      sh = wave(0, k); sn = wave(0.03, k); sc = wave(0.08, k); st = wave(0.18, k);
      if (k >= 1) this.shaking = -1;
    }
    const lean = this.lean.step(dt), sway = Math.sin(t * 0.43) * 0.008;
    this.set('hips', 0, sc * 0.1, sc * 0.12 + lean * 0.4 + sway);
    this.set('chest', 0, sc * 0.18, sc * 0.16 + lean + sway);
    const yaw = this.yaw.step(dt), pitch = this.pitch.step(dt), roll = this.roll.step(dt);
    this.set('neck', pitch * 0.35 + 0.012 * breath, yaw * 0.42 + sn * 0.22, roll * 0.3 + sn * 0.3 + lean * 0.5);
    this.set('head', pitch * 0.75 - 0.01 * breath + shaken * 0.16, yaw * 0.58 + sh * 0.3, roll * 0.7 + sh * 0.42);
    // The tail lies on the ground; its end moves now and then.
    const tip = Math.sin(t * 0.9) * ease(0.2, 0.9, Math.sin(t * 0.23) * 0.5 + 0.5);
    this.set('tail1', 0, st * 0.05, 0);
    this.set('tail2', 0, st * 0.07, 0);
    this.set('tail3', 0, st * 0.09 + tip * 0.03, 0);
    this.set('tail4', 0, st * 0.14 + tip * 0.2, 0);
    this.gaze.set(this.eyes.x.step(dt) + 0.02, this.eyes.y.step(dt) - 0.02, 1).normalize();
  }
}
