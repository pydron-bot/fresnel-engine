/**
 * Somebody in the world (`AnimCharacter`): an `Animator`, the place it has carried them to, and what ties them to
 * their surroundings. Feet that stay where they stand and step when they must, hands on things, eyes on somebody, a
 * seat to slide into, a car to ride in.
 *
 * All of it eases in and out and may be changed at any moment. Runs without a renderer; `write` puts the result on
 * bones. For the person's body under forces see `AnimPhysics`.
 */
import type { Object3D, QuaternionLike, Vector3, Vector3Like } from 'three';
import type { Animator, AnimatorSave } from './animator';
import { AnimGaze, AnimLimb, turnBone } from './ik';
import { addTravel, type AnimTravel } from './motion';
import {
  AnimModel, AnimOffset, ANIM_STRIDE, easeInOut, quatApply, quatDiv, quatFromVector, quatHeading, quatMul, quatMulInv, quatNlerp, quatNormalize, quatToVector, quatYaw, wrapAngle, type AnimPose, type AnimSkeleton,
} from './pose';

const S = ANIM_STRIDE;

/** Something that moves and carries others: a car, a boat, a lift. Read every update. */
export interface AnimFrame {
  readonly position: Vector3Like;
  readonly quaternion: QuaternionLike;
}

/** Where a hand goes. Read every update, so it may move. */
export interface AnimTarget extends Vector3Like {
  /** The hand's turn (default: as the motion has it). */
  readonly turn?: QuaternionLike;
  /** What the place is measured in (default the world). */
  readonly on?: AnimFrame;
}

export interface AnimSpot {
  readonly x: number;
  readonly y?: number;
  readonly z: number;
  readonly yaw: number;
}

export type AnimSide = 'left' | 'right';

/** Which bones do what. Without one, that part is left alone. */
export interface AnimBody {
  readonly legs?: Readonly<Record<AnimSide, readonly [string, string, string]>>;
  readonly arms?: Readonly<Record<AnimSide, readonly [string, string, string]>>;
  /** How far a shoe goes behind and ahead of its ankle, m: neither end sinks into the ground where two motions mix. */
  readonly shoe?: readonly [number, number];
  /** What bends toward something out of reach. */
  readonly trunk?: string;
  readonly gaze?: { readonly bones: readonly string[]; readonly shares: readonly number[] };
}

export interface AnimCharacterOptions {
  /** For the engine's standard person: `HUMANOID_BODY` in `fresnel-engine/characters`. */
  body?: AnimBody;
  /** Height of the ground, m (default 0 everywhere). */
  groundAt?: (x: number, z: number) => number;
}

/** What a character's motion comes from: an {@link Animator}, or whatever else a game poses its people with. */
export interface AnimSource {
  readonly skeleton: AnimSkeleton;
  /** The pose now. */
  readonly pose: AnimPose;
  /** Where the last update carried the character, from where it stood. */
  readonly travel: Readonly<AnimTravel>;
  update(dt: number): void;
  /** Seconds until its motion ends, infinite for one that goes on, and the way over the ground until then. */
  timeLeft(): number;
  travelLeft(out: AnimTravel): AnimTravel;
  /** Only a character that is saved needs these. */
  save?(): AnimatorSave;
  restore?(from: AnimatorSave): void;
}

export interface AnimCharacterSave {
  readonly version: 1;
  readonly animator: AnimatorSave;
  readonly numbers: number[];
}

/** Moves the character instead of its animator, as physics does. */
export interface AnimDriver {
  /** Puts the pose, measured from the character's root, into `out`. False: it is done, and the animator goes on. */
  drive(dt: number, out: AnimPose): boolean;
}

const enum Foot { Free, Held, Step }

/** A foot counts as down below this height over its rest, m at a leg of 0.8 m, and as lifted above the second. */
const DOWN = 0.025;
const LIFTED = 0.045;
/** A held foot steps after when the body has gone this far without it, m and rad, and lets go at the second. */
const STEP_AT = 0.11;
const TURN_AT = 0.45;
const LET_GO = 0.42;
/** The hips come down at most this far for a foot that stands, and for one on its way, m. */
const CROUCHES = 0.3;
const TRAILS = 0.1;
/** A low foot of a motion that is slower than this over the ground is put down, m/s: not one that is still swinging. */
const SETTLES = 0.7;
const STEP_SECONDS = 0.24;
const STEP_HEIGHT = 0.06;
/** Seconds in which somebody who steps off something moving comes to rest. */
const COAST = 0.5;
/** A swinging foot is as high as the ground will be where it gets to in this time, s, and at most this far on, m. */
const FORESEES = 0.09;
const FORESIGHT = 0.5;

/** The middle of where a left hand reaches, and which way its elbow points there: unit ways across each other. */
const REACH = [0.2, -0.45, Math.sqrt(1 - 0.2 ** 2 - 0.45 ** 2)] as const;
const ELBOW = ((): readonly number[] => {
  const way = [0.45, -0.8, -0.3], along = way[0] * REACH[0] + way[1] * REACH[1] + way[2] * REACH[2], v = way.map((x, k) => x - REACH[k] * along), l = Math.hypot(...v);
  return v.map((x) => x / l);
})();

const a3 = new Float64Array(3);
const b3 = new Float64Array(3);
const c3 = new Float64Array(3);
const a4 = new Float64Array(4);
const b4 = new Float64Array(4);
const c4 = new Float64Array(4);
const world = new Float64Array(S);
const hand = new Float64Array(S);
const aim = new Float64Array(3);
const lean = new Float64Array(4);
const left: AnimTravel = { x: 0, z: 0, yaw: 0 };
const spot: AnimTravel = { x: 0, z: 0, yaw: 0 };
const ahead: AnimTravel = { x: 0, z: 0, yaw: 0 };

/** Three numbers that differ from where they should be, and go there with the speed they had. */
class Drift {
  readonly d = new Float64Array(6);
  t = 0;
  seconds = 0;

  /** From `from` (with `speed`, per second) to where it should be. */
  begin(x: number, y: number, z: number, vx: number, vy: number, vz: number, seconds: number, most: number): void {
    const v = Math.hypot(vx, vy, vz) * seconds * (4 / 27), k = v > most ? most / v : 1;
    this.d[0] = x;
    this.d[1] = y;
    this.d[2] = z;
    this.d[3] = vx * k;
    this.d[4] = vy * k;
    this.d[5] = vz * k;
    this.t = 0;
    this.seconds = seconds;
  }

  get active(): boolean {
    return this.t < this.seconds;
  }

  stop(): void {
    this.t = this.seconds = 0;
  }

  go(dt: number): void {
    this.t = Math.min(this.seconds, this.t + dt);
  }

  add(o: Float64Array, i: number): void {
    if (!this.active) return;
    const t = this.t / this.seconds, r = 1 - t, keep = r * r * (1 + 2 * t), carry = t * r * r * this.seconds;
    for (let k = 0; k < 3; k++) o[i + k] += this.d[k] * keep + this.d[k + 3] * carry;
  }

  write(n: Numbers): void {
    n.all(this.d);
    this.t = n.one(this.t);
    this.seconds = n.one(this.seconds);
  }
}

/** Goes through a character's state once, to save it or to put it back. */
class Numbers {
  private i = 0;
  constructor(readonly list: number[], private readonly reading: boolean) {}
  one(v: number): number {
    if (!this.reading) {
      this.list.push(v);
      return v;
    }
    return this.list[this.i++];
  }
  all(a: Float64Array): void {
    for (let k = 0; k < a.length; k++) a[k] = this.one(a[k]);
  }
}

function apart(p: ArrayLike<number>, a: number, q: ArrayLike<number>, b: number): number {
  const x = p[a] - q[b], y = p[a + 1] - q[b + 1], z = p[a + 2] - q[b + 2];
  return Math.sqrt(x * x + y * y + z * z);
}

class Leg {
  mode: number = Foot.Free;
  /** Where it is held or was lifted: x, z, heading, in the world or on what carries the character. */
  readonly held = new Float64Array(3);
  readonly drift = new Drift();
  /** How much higher than the motion has it: in a step of its own, and what is left of that after. */
  up = 0;
  readonly fall = new Drift();
  /** The height of the ground under it, and how fast that changes. */
  readonly floor = new Float64Array(2);
  /** Where the motion had it in the last update, from the root. */
  readonly raw = new Float64Array(3);
  t = 0;
  /** Where the motion had it in the last update: x, z, heading. */
  readonly was = new Float64Array(3);
  known = 0;
  /** The goal of this update, from the root: place, turn. */
  readonly goal = new Float64Array(S);
  constructor(readonly limb: AnimLimb, readonly rest: number, readonly scale: number, private readonly shoe: readonly [number, number] | undefined) {}
  /** How deep the lower end of the shoe is under the floor, m, with its ankle this high and turned so. */
  deep(high: number, turn: Float64Array): number {
    if (!this.shoe) return 0;
    const x = turn[3], y = turn[4], z = turn[5], w = turn[6], along = 2 * (y * z - w * x), down = this.rest * (1 - 2 * (x * x + z * z));
    return Math.max(0, down - high - Math.min(along * -this.shoe[0], along * this.shoe[1]));
  }
  let(): void {
    this.mode = Foot.Free;
    this.known = 0;
    this.up = 0;
    this.drift.stop();
    this.fall.stop();
  }
  write(n: Numbers): void {
    this.mode = n.one(this.mode);
    n.all(this.held);
    this.drift.write(n);
    this.up = n.one(this.up);
    this.fall.write(n);
    n.all(this.floor);
    n.all(this.raw);
    this.t = n.one(this.t);
    n.all(this.was);
    this.known = n.one(this.known);
  }
}

class Arm {
  target: AnimTarget | null = null;
  readonly place = new Drift();
  readonly turn = new Drift();
  /** How far the elbow points the way it does when reaching: from, to, time, seconds. */
  readonly help = new Float64Array(4);
  /** Seconds the change that starts in the next update takes; below 0: none does. */
  begin = -1;
  /** The hand in the last update and the one before, from the root. */
  readonly was = new Float64Array(S);
  readonly before = new Float64Array(S);
  /** How the body bows toward the target, ahead and to the side, each with its speed. */
  readonly bow = new Float64Array(4);
  /** How far round the elbow's way when reaching is from the motion's, rad. */
  private round = 0;
  private readonly out: number;
  constructor(readonly limb: AnimLimb, side: number) {
    this.out = side;
  }
  /**
   * Which way the elbow of an arm that reaches from the shoulder to `goal` points: down and a little out for one held
   * ahead, back for one that hangs, ahead for one over the head. It turns with the arm by the shortest way, so that it
   * is only undecided where no hand gets to, up behind the back.
   */
  elbow(model: AnimModel, goal: Float64Array, o: Float64Array): void {
    const m = model.at, u = this.limb.upper * S;
    let x = goal[0] - m[u], y = goal[1] - m[u + 1], z = goal[2] - m[u + 2];
    const l = Math.sqrt(x * x + y * y + z * z) || 1;
    x /= l;
    y /= l;
    z /= l;
    // The turn from the middle of where hands go (REACH) to there, on the elbow's way in the middle.
    const rx = REACH[0] * this.out, ry = REACH[1], rz = REACH[2], w = 1 + rx * x + ry * y + rz * z;
    a4[0] = ry * z - rz * y;
    a4[1] = rz * x - rx * z;
    a4[2] = rx * y - ry * x;
    a4[3] = w;
    quatNormalize(a4, 0);
    o[0] = ELBOW[0] * this.out;
    o[1] = ELBOW[1];
    o[2] = ELBOW[2];
    quatApply(o, 0, a4, 0, o, 0);
  }
  /**
   * Turn the elbow's way `from` toward the way `to` round the line from the shoulder to `goal`, as far as it helps. The
   * two can be half a turn apart: it goes on round the side it began on.
   */
  swingElbow(model: AnimModel, goal: Float64Array, from: Float64Array, to: Float64Array): void {
    const m = model.at, u = this.limb.upper * S, w = this.helping;
    let x = goal[0] - m[u], y = goal[1] - m[u + 1], z = goal[2] - m[u + 2];
    const l = Math.sqrt(x * x + y * y + z * z) || 1;
    x /= l;
    y /= l;
    z /= l;
    // The motion has the hand somewhere else: its way comes along by the shortest turn from there to the goal.
    const e = this.limb.end * S;
    let hx = m[e] - m[u], hy = m[e + 1] - m[u + 1], hz = m[e + 2] - m[u + 2];
    const h = Math.sqrt(hx * hx + hy * hy + hz * hz) || 1;
    hx /= h;
    hy /= h;
    hz /= h;
    a4[0] = hy * z - hz * y;
    a4[1] = hz * x - hx * z;
    a4[2] = hx * y - hy * x;
    a4[3] = 1 + hx * x + hy * y + hz * z;
    quatNormalize(a4, 0);
    quatApply(from, 0, a4, 0, from, 0);
    const cx = y * from[2] - z * from[1], cy = z * from[0] - x * from[2], cz = x * from[1] - y * from[0];
    let turn = Math.atan2(cx * to[0] + cy * to[1] + cz * to[2], from[0] * to[0] + from[1] * to[1] + from[2] * to[2]);
    if (w > 0 && w < 1) turn += 2 * Math.PI * Math.round((this.round - turn) / (2 * Math.PI));
    this.round = turn;
    const c = Math.cos(turn * w), n = Math.sin(turn * w);
    from[0] = from[0] * c + cx * n;
    from[1] = from[1] * c + cy * n;
    from[2] = from[2] * c + cz * n;
  }
  get helping(): number {
    const h = this.help;
    return h[2] >= h[3] ? h[1] : h[0] + (h[1] - h[0]) * easeInOut(h[2] / h[3]);
  }
  drop(): void {
    this.target = null;
    this.begin = -1;
    this.help.fill(0);
    this.bow.fill(0);
    this.place.stop();
    this.turn.stop();
  }
  write(n: Numbers): void {
    this.place.write(n);
    this.turn.write(n);
    n.all(this.help);
    this.begin = n.one(this.begin);
    n.all(this.was);
    n.all(this.before);
    n.all(this.bow);
    this.round = n.one(this.round);
  }
}

export class AnimCharacter<A extends AnimSource = Animator<any>> { // eslint-disable-line @typescript-eslint/no-explicit-any
  /** The pose now, with hands, feet and eyes, measured from the root. Read only. */
  readonly pose: AnimPose;
  /** Where each bone of it is, measured from the root. Read only. */
  readonly model: AnimModel;
  /** Whether the feet hold on to the ground (default true). Off in a seat, in water, in the air. */
  feet = true;
  groundAt: (x: number, z: number) => number;
  /**
   * How far the body tips over its feet, ahead and to its left, and how far all above the hips is turned to its left
   * against the legs, rad. For a game that knows more than the motion does: a run into a bend, somebody who walks one
   * way and aims another. They show at once and stay until changed; like the graph's numbers, they are the game's.
   */
  tipAhead = 0;
  tipLeft = 0;
  twist = 0;

  /** Place and turn in the frame that carries it, or in the world. */
  private readonly root = new Float64Array([0, 0, 0, 0, 0, 0, 1]);
  private heading = 0;
  private carrier: AnimFrame | null = null;
  /** What is left of a tilt it came with. */
  private readonly tilt = new Drift();
  /** The root in the world, as shown. */
  private readonly at = new Float64Array([0, 0, 0, 0, 0, 0, 1]);
  private readonly speed = new Float64Array(3);
  /** Its height and how fast that changes. */
  private readonly height = new Float64Array(2);
  /** How fast the root went through the world last: x, y, z. */
  private readonly flow = new Float64Array(3);
  private readonly wasAt = new Float64Array(3);
  /** Speed kept from a carrier it left: x, z, seconds since. */
  private readonly coast = new Float64Array([0, 0, COAST]);
  /** A glide: goal x, y, z, heading; time, seconds; speed it began with x, z, turn; what of that is in the place now x, z, turn. */
  private readonly slide = new Float64Array(12);
  /** Where the next update takes it (`carry`): x, y, z, heading; y is NaN for the ground there. */
  private readonly borne = new Float64Array(4);
  private carried = false;
  private readonly before: AnimPose;
  private h = 0;
  private readonly offset: AnimOffset;
  private driver: AnimDriver | null = null;
  /** Seconds the change of driver that starts in the next update takes, and the new one's pose at its start. */
  private changing = -1;
  private readonly prior: AnimPose;
  private feetIn = 1;
  private sink = 0;
  private readonly looking = new Float64Array(4);
  private lookAt: AnimTarget | null = null;
  private readonly legs: Leg[];
  private readonly arms: Record<AnimSide, Arm> | null;
  private readonly trunk: number;
  private readonly trunkBelow: number[];
  /** The bones that share the twist, each with what hangs on it. */
  private readonly twisting: { readonly bone: number; readonly below: number[] }[];
  private readonly gaze: AnimGaze | null;
  private readonly draft: AnimPose;

  constructor(readonly animator: A, options: AnimCharacterOptions = {}) {
    const sk = animator.skeleton, body = options.body ?? {};
    this.groundAt = options.groundAt ?? (() => 0);
    this.pose = animator.pose.slice();
    this.before = animator.pose.slice();
    this.draft = animator.pose.slice();
    this.prior = animator.pose.slice();
    this.model = new AnimModel(sk);
    this.model.update(this.pose);
    this.offset = new AnimOffset(sk.size);
    const rest = new AnimModel(sk);
    rest.update(sk.rest);
    this.legs = body.legs ? (['left', 'right'] as const).map((s) => {
      const limb = new AnimLimb(sk, ...body.legs![s]);
      return new Leg(limb, rest.at[limb.end * S + 1], limb.length / 0.815, body.shoe);
    }) : [];
    this.arms = body.arms ? { left: new Arm(new AnimLimb(sk, ...body.arms.left), 1), right: new Arm(new AnimLimb(sk, ...body.arms.right), -1) } : null;
    this.trunk = body.trunk === undefined ? -1 : sk.bone(body.trunk);
    this.trunkBelow = this.trunk < 0 ? [] : sk.under(this.trunk).slice(1);
    this.gaze = body.gaze ? new AnimGaze(sk, body.gaze.bones, body.gaze.shares) : null;
    this.twisting = [body.trunk, body.gaze?.bones[0]].flatMap((name) => (name === undefined ? [] : [{ bone: sk.bone(name), below: sk.under(sk.bone(name)).slice(1) }]));
    if (this.arms) for (const a of [this.arms.left, this.arms.right]) {
      for (let k = 0, o = a.limb.end * S; k < S; k++) a.was[k] = a.before[k] = this.model.at[o + k];
    }
  }

  // ---- Where it is

  /** The root's place in the world: under the character, on the ground. */
  get x(): number { return this.at[0]; }
  get y(): number { return this.at[1]; }
  get z(): number { return this.at[2]; }
  /** Where it faces in the world, rad from +Z toward +X. */
  get yaw(): number { return quatHeading(this.at, 3); }
  /** Turn it on the spot. The feet follow with steps. */
  set yaw(v: number) {
    const now = this.yaw;
    this.heading = wrapAngle(this.heading + wrapAngle(v - now));
    this.settle();
  }

  /** What carries it, or null. */
  get frame(): AnimFrame | null { return this.carrier; }
  /** Whether a {@link glide} is under way. */
  get gliding(): boolean { return this.slide[4] < this.slide[5]; }
  /** Whether something else moves it now. */
  get driven(): boolean { return this.driver !== null; }

  /** Put it somewhere at once. A body that something else moves comes back to the animator for it. */
  place(at: AnimSpot, frame: AnimFrame | null = null): void {
    if (![at.x, at.z, at.yaw, at.y ?? 0].every(Number.isFinite)) throw new RangeError('A place needs numbers');
    if (this.driver) this.hand(null, 0);
    this.put(at, frame);
  }

  /**
   * Be somebody else from now on, somewhere else: hands, eyes, feet and tilts start from nothing, and the pose is the
   * animator's. With `feet` off they are off at once. For a body lent to one person after another.
   */
  renew(at: AnimSpot, frame: AnimFrame | null = null): void {
    this.driver = null;
    this.changing = -1;
    this.offset.clear();
    this.lookAt = null;
    this.looking.fill(0);
    if (this.arms) for (const a of [this.arms.left, this.arms.right]) a.drop();
    this.tipAhead = this.tipLeft = this.twist = 0;
    this.feetIn = this.feet ? 1 : 0;
    this.sink = 0;
    this.place(at, frame);
    this.pose.set(this.animator.pose);
    this.before.set(this.pose);
    this.h = 0;
    this.model.update(this.pose);
    if (this.arms) for (const a of [this.arms.left, this.arms.right]) {
      for (let k = 0, o = a.limb.end * S; k < S; k++) a.was[k] = a.before[k] = this.model.at[o + k];
    }
  }

  private put(at: AnimSpot, frame: AnimFrame | null): void {
    this.carrier = frame;
    this.root[0] = at.x;
    this.root[1] = at.y ?? (frame ? 0 : this.groundAt(at.x, at.z));
    this.root[2] = at.z;
    this.heading = wrapAngle(at.yaw);
    this.speed.fill(0);
    this.flow.fill(0);
    this.height.fill(0);
    this.coast[2] = COAST;
    this.slide.fill(0);
    this.carried = false;
    this.tilt.stop();
    for (const l of this.legs) l.let();
    this.settle();
  }

  /**
   * Go to a spot in `seconds`, exactly, on top of what the motion itself covers: the last steps to a door, or into a
   * seat. A motion that ends in that time is bent so that it ends there. The spot is measured in what carries it.
   */
  glide(to: AnimSpot, seconds: number): void {
    if (![to.x, to.z, to.yaw, seconds].every(Number.isFinite) || seconds < 0) throw new RangeError('A glide needs a spot and a time');
    const s = this.slide;
    s[0] = to.x;
    s[1] = to.y ?? (this.carrier ? this.root[1] : this.groundAt(to.x, to.z));
    s[2] = to.z;
    s[3] = to.yaw;
    s[4] = 0;
    s[5] = Math.max(seconds, 1e-6);
    s.set(this.speed, 6);
    s[9] = s[10] = s[11] = 0;
  }

  /**
   * In the next update, be exactly here, whatever the motion covers: for a game that moves the body by its own rules.
   * Call it before every `update`; one without it goes by the motion again. Tell the graph how fast that is, and the
   * steps are as long as the way; feet that stand hold their spot. Without a height it follows the ground smoothly.
   * The place is measured in what carries it. It also moves the root of a body that something else drives.
   */
  carry(to: AnimSpot): void {
    if (!Number.isFinite(to.x + to.z + to.yaw + (to.y ?? 0))) throw new RangeError('A place needs numbers');
    const b = this.borne;
    b[0] = to.x;
    b[1] = to.y ?? NaN;
    b[2] = to.z;
    b[3] = to.yaw;
    this.carried = true;
  }

  /** Be carried by something from now on, or by nothing. Nobody moves by it. */
  ride(frame: AnimFrame | null, seconds = 0.35): void {
    if (frame === this.carrier) return;
    if (this.driver) throw new RangeError('Nothing carries a body that something else moves: take it back first');
    this.settle();
    // What the feet stand on, in the world, and then in the new frame.
    for (const l of this.legs) for (const v of [l.was, l.held]) {
      quatApply(a3, 0, this.root, 3, l.raw, 0);
      this.toWorld(this.standing(v[0], a3[1] + l.floor[0], v[1], v[2]), world);
      this.toFrame(frame, world);
      v[0] = world[0];
      v[1] = world[2];
      v[2] = quatHeading(world, 3);
      if (v === l.held) l.floor[0] = world[1];
    }
    const old = quatHeading(this.at, 3) - this.heading;
    world.set(this.at);
    this.toFrame(frame, world);
    this.root.set(world);
    this.carrier = frame;
    this.heading = quatHeading(world, 3);
    const turned = old - (quatHeading(this.at, 3) - this.heading), c = Math.cos(turned), n = Math.sin(turned);
    for (const l of this.legs) {
      const d = l.drift.d;
      for (const k of [0, 3]) {
        const x = d[k], z = d[k + 1];
        d[k] = c * x + n * z;
        d[k + 1] = c * z - n * x;
      }
    }
    // Upright again on its new floor, but not at once.
    quatYaw(b4, 0, this.heading);
    quatMulInv(a4, 0, b4, 0, world, 3);
    quatToVector(a3, 0, a4, 0);
    this.tilt.begin(a3[0], a3[1], a3[2], 0, 0, 0, seconds, 1);
    const x = this.speed[0], z = this.speed[1];
    this.speed[0] = c * x + n * z;
    this.speed[1] = c * z - n * x;
    this.slide.fill(0);
    if (!frame) {
      this.height[1] = this.flow[1];
      this.coast[0] = this.flow[0] - this.speed[0];
      this.coast[1] = this.flow[2] - this.speed[1];
      this.coast[2] = 0;
    }
    this.settle();
    // The ground is where it was, although "over the root" now means another way.
    for (const l of this.legs) {
      quatApply(a3, 0, this.root, 3, l.raw, 0);
      l.floor[0] -= a3[1];
    }
  }

  private readonly stood = new Float64Array(S);
  private standing(x: number, y: number, z: number, yaw: number): Float64Array {
    this.stood[0] = x;
    this.stood[1] = y;
    this.stood[2] = z;
    quatYaw(this.stood, 3, yaw);
    return this.stood;
  }

  /** Seven numbers in the world, measured in a frame instead. */
  private toFrame(f: AnimFrame | null, w: Float64Array): void {
    if (!f) return;
    const p = f.position, q = f.quaternion;
    w[0] -= p.x;
    w[1] -= p.y;
    w[2] -= p.z;
    b4[0] = -q.x;
    b4[1] = -q.y;
    b4[2] = -q.z;
    b4[3] = q.w;
    quatApply(w, 0, b4, 0, w, 0);
    quatMul(w, 3, b4, 0, w, 3);
  }

  // ---- What it does with hands and eyes

  /** Bring a hand to something and keep it there, also when that moves; null lets go. */
  reach(side: AnimSide, target: AnimTarget | null, seconds = 0.35): void {
    if (!this.arms) throw new RangeError('This character has no arms');
    if (!(seconds >= 0)) throw new RangeError('Seconds must be 0 or more');
    const a = this.arms[side];
    if (a.target === target) return;
    a.help[0] = a.helping;
    a.help[1] = target ? 1 : 0;
    a.help[2] = 0;
    a.help[3] = seconds;
    a.target = target;
    a.begin = seconds;
  }

  /** Metres between the hand and its target; 0 without one. */
  reachError(side: AnimSide): number {
    const a = this.arms?.[side];
    if (!a?.target) return 0;
    this.targetIn(a.target, a3, 0);
    const m = this.model.at, o = a.limb.end * S;
    return Math.hypot(m[o] - a3[0], m[o + 1] - a3[1], m[o + 2] - a3[2]);
  }

  /** Turn head and shoulders toward something; null looks ahead. */
  look(target: AnimTarget | null): void {
    this.lookAt = target;
  }

  // ---- Time

  /** Go on by `dt` seconds. */
  update(dt: number): void {
    if (!(dt >= 0 && dt < Infinity)) throw new RangeError('Time goes on by 0 seconds or more');
    const driver = this.driver;
    if (driver && this.carried) this.move(dt);
    if (driver && !driver.drive(dt, this.draft) && this.driver === driver) this.hand(null);
    if (!this.driver) this.compose(dt);
    if (this.changing >= 0) {
      this.offset.take(this.pose, this.before, this.h, this.prior, this.draft, dt, this.changing);
      this.changing = -1;
    }
    this.offset.advance(dt);
    this.offset.apply(this.draft);
    if (dt > 0) {
      this.before.set(this.pose);
      this.h = dt;
    }
    this.pose.set(this.draft);
    this.model.update(this.pose);
    if (this.arms) for (const a of [this.arms.left, this.arms.right]) {
      if (dt > 0) a.before.set(a.was);
      for (let k = 0, o = a.limb.end * S; k < S; k++) a.was[k] = this.model.at[o + k];
    }
  }

  /** The animator's pose, with feet, eyes and hands, into the draft. */
  private compose(dt: number): void {
    this.animator.update(dt);
    this.move(dt);
    this.draft.set(this.animator.pose);
    this.model.update(this.draft);
    this.stand(dt);
    this.turnTrunk();
    this.gazeAt(dt);
    this.useHands(dt);
  }

  /**
   * Let something else move the body, or with null the animator again, without a jump: the difference dies away in
   * `seconds`. Hands let go of what they hold.
   */
  hand(driver: AnimDriver | null, seconds = 0.3): void {
    if (driver === this.driver) return;
    this.driver = driver;
    if (this.arms) {
      this.arms.left.drop();
      this.arms.right.drop();
    }
    this.lookAt = null;
    this.looking.fill(0);
    for (const l of this.legs) l.let();
    if (driver) driver.drive(0, this.prior);
    else {
      this.slide.fill(0);
      this.speed.fill(0);
      // The feet stand where they were put. If that is not where they belong, they step there.
      const m = this.model.at, r = this.root;
      for (const l of this.legs) {
        const e = l.limb.end * S;
        if (m[e + 1] - l.rest > LIFTED * l.scale) continue;
        quatApply(a3, 0, r, 3, m, e);
        quatMul(a4, 0, r, 3, m, e + 3);
        l.mode = Foot.Held;
        l.held[0] = a3[0] + r[0];
        l.held[1] = a3[2] + r[2];
        l.held[2] = quatHeading(a4, 0);
      }
      this.compose(0);
      this.prior.set(this.draft);
    }
    this.changing = seconds;
  }

  /**
   * Stand somewhere else in the world while the body stays where it is: under somebody whom physics has moved. With
   * `seconds` the body comes along to where the motion has it there in that time; without them, at once.
   */
  moveRoot(at: AnimSpot, seconds = 0): void {
    this.settle();
    world.set(this.at);
    this.put(at, null);
    // One turn and shift that takes what was measured from the old root to the new one.
    for (let k = 0; k < 3; k++) a3[k] = world[k] - this.at[k];
    for (let k = 0; k < 3; k++) b4[k] = -this.at[3 + k];
    b4[3] = this.at[6];
    quatApply(a3, 0, b4, 0, a3, 0);
    quatMul(b4, 0, b4, 0, world, 3);
    // A first bone that only holds the hips goes back to rest and they take the shift: two shifts dying away one in
    // the other would swing the body round.
    const sk = this.animator.skeleton, on = sk.size > 1 && !sk.parents.includes(0, 2) ? 1 : 0;
    for (const p of [this.pose, this.before]) {
      if (on) {
        quatApply(p, S, p, 3, p, S);
        for (let k = 0; k < 3; k++) p[S + k] += p[k];
        quatMul(p, S + 3, p, 3, p, S + 3);
      }
      const o = on * S;
      quatApply(p, o, b4, 0, p, o);
      for (let k = 0; k < 3; k++) p[o + k] += a3[k];
      quatMul(p, o + 3, b4, 0, p, o + 3);
      if (on) {
        for (let k = 0; k < S; k++) p[k] = sk.rest[k];
        for (let k = 0; k < 3; k++) p[S + k] -= p[k];
        c4[0] = -p[3];
        c4[1] = -p[4];
        c4[2] = -p[5];
        c4[3] = p[6];
        quatApply(p, S, c4, 0, p, S);
        quatMul(p, S + 3, c4, 0, p, S + 3);
      }
      quatNormalize(p, o + 3);
    }
    this.model.update(this.pose);
    if (seconds > 0 && !this.driver) {
      this.compose(0);
      this.prior.set(this.draft);
      this.changing = seconds;
    }
  }

  /** Where the root is in the world. */
  private settle(): void {
    quatYaw(this.root, 3, this.heading);
    if (this.tilt.active) {
      // In numbers of its own: whoever calls this may still need theirs.
      lean.fill(0);
      this.tilt.add(lean, 0);
      quatFromVector(lean, 0, lean, 0);
      quatMul(this.root, 3, this.root, 3, lean, 0);
    }
    this.toWorld(this.root, this.at);
  }

  private toWorld(local: Float64Array, out: Float64Array): void {
    const f = this.carrier;
    if (!f) {
      out.set(local);
      return;
    }
    const p = f.position, q = f.quaternion;
    a4[0] = q.x;
    a4[1] = q.y;
    a4[2] = q.z;
    a4[3] = q.w;
    quatApply(out, 0, a4, 0, local, 0);
    out[0] += p.x;
    out[1] += p.y;
    out[2] += p.z;
    quatMul(out, 3, a4, 0, local, 3);
    quatNormalize(out, 3);
  }

  private move(dt: number): void {
    const r = this.root, s = this.slide, go = this.animator.travel;
    if (dt > 0) {
      const x = r[0], z = r[2], yaw = this.heading;
      spot.x = x;
      spot.z = z;
      spot.yaw = yaw;
      addTravel(spot, go.x, go.z, go.yaw);
      let y = r[1];
      if (this.carried) {
        const b = this.borne;
        spot.x = b[0];
        spot.z = b[2];
        spot.yaw = yaw + wrapAngle(b[3] - yaw);
        s.fill(0);
        this.coast[2] = COAST;
        if (Number.isNaN(b[1])) y = this.follow(b[0], b[2], y, dt);
        else {
          this.height[1] = (b[1] - y) / dt;
          y = b[1];
        }
        this.carried = false;
      } else if (this.gliding) {
        const t0 = s[4] / s[5], t1 = Math.min(1, (s[4] + dt) / s[5]);
        s[4] = t1 >= 1 ? s[5] : s[4] + dt;
        // What the motion still covers by itself until the glide is over needs no help.
        const rest = this.animator.timeLeft(), k = t1 >= 1 ? 1 : (easeInOut(t1) - easeInOut(t0)) / (1 - easeInOut(t0));
        ahead.x = spot.x - s[9];
        ahead.z = spot.z - s[10];
        ahead.yaw = spot.yaw - s[11];
        if (rest <= s[5] - s[4] + 0.1) {
          this.animator.travelLeft(left);
          addTravel(ahead, left.x, left.z, left.yaw);
        }
        spot.x += (s[0] - ahead.x) * k;
        spot.z += (s[2] - ahead.z) * k;
        spot.yaw += wrapAngle(s[3] - ahead.yaw) * k;
        y += (s[1] - y) * k;
        const c = t1 * (1 - t1) * (1 - t1) * s[5];
        spot.x += s[6] * c - s[9];
        spot.z += s[7] * c - s[10];
        spot.yaw += s[8] * c - s[11];
        s[9] = s[6] * c;
        s[10] = s[7] * c;
        s[11] = s[8] * c;
        this.height[1] = 0;
      } else if (!this.carrier) {
        y = this.follow(spot.x, spot.z, y, dt);
        if (this.coast[2] < COAST) {
          // What it had from its carrier runs out.
          const left = (1 - this.coast[2] / COAST) ** 2;
          spot.x += this.coast[0] * left * dt;
          spot.z += this.coast[1] * left * dt;
          this.coast[2] += dt;
        }
      }
      this.speed[0] = (spot.x - x) / dt;
      this.speed[1] = (spot.z - z) / dt;
      this.speed[2] = (spot.yaw - yaw) / dt;
      r[0] = spot.x;
      r[1] = y;
      r[2] = spot.z;
      this.heading = wrapAngle(spot.yaw);
      this.tilt.go(dt);
    }
    a3.set(this.wasAt);
    this.settle();
    for (let k = 0; k < 3; k++) {
      if (dt > 0) this.flow[k] = (this.at[k] - a3[k]) / dt;
      this.wasAt[k] = this.at[k];
    }
  }

  /** The root's height a moment later, on its way to the ground at a place. */
  private follow(x: number, z: number, y: number, dt: number): number {
    a3[0] = this.carrier ? 0 : this.groundAt(x, z);
    a3[2] = dt;
    this.height[0] = y;
    spring(this.height, 0, a3, 0, 0.09);
    return Math.abs(a3[0] - this.height[0]) < 1e-6 ? a3[0] : this.height[0];
  }

  // ---- Feet

  /** The whole body over the spot it stands on. */
  private tip(): void {
    if (this.tipAhead === 0 && this.tipLeft === 0) return;
    a3[0] = this.tipAhead;
    a3[1] = 0;
    a3[2] = -this.tipLeft;
    quatFromVector(b4, 0, a3, 0);
    quatApply(this.draft, 0, b4, 0, this.draft, 0);
    quatMul(this.draft, 3, b4, 0, this.draft, 3);
    this.model.update(this.draft);
  }

  private turnTrunk(): void {
    if (this.twist === 0) return;
    quatYaw(b4, 0, this.twist / this.twisting.length);
    for (let i = 0; i < this.twisting.length; i++) {
      turnBone(this.animator.skeleton, this.draft, this.model, this.twisting[i].bone, b4);
      this.model.updateSome(this.draft, this.twisting[i].below);
    }
  }

  private stand(dt: number): void {
    if (!this.legs.length) return this.tip();
    const want = this.feet ? 1 : 0, rate = dt / 0.25;
    this.feetIn = want > this.feetIn ? Math.min(want, this.feetIn + rate) : Math.max(want, this.feetIn - rate);
    if (this.feetIn <= 0) {
      this.sink = 0;
      for (const l of this.legs) l.let();
      return this.tip();
    }
    const m = this.model.at, fresh = !this.legs[0].known;
    for (let i = 0; i < this.legs.length; i++) this.standOn(this.legs[i], this.legs[1 - i], dt);
    const w = easeInOut(this.feetIn);
    let sink = 0;
    for (const l of this.legs) {
      const e = l.limb.end * S;
      for (let k = 0; k < 3; k++) l.goal[k] = m[e + k] + (l.goal[k] - m[e + k]) * w;
      quatNlerp(l.goal, 3, m, e + 3, l.goal, 3, w);
    }
    // The feet stay where they are while the body tips over them.
    this.tip();
    for (const l of this.legs) {
      const u = l.limb.upper * S;
      // As deep as the hips must go for a stretched leg to reach.
      const dx = m[u] - l.goal[0], dz = m[u + 2] - l.goal[2], far = l.limb.length * 0.985, up = m[u + 1] - l.goal[1];
      sink = Math.max(sink, Math.min((l.mode === Foot.Held ? CROUCHES : TRAILS) * l.scale, up - Math.sqrt(Math.max(0, far * far - dx * dx - dz * dz))));
    }
    sink *= w;
    this.sink = dt > 0 ? this.sink + (sink - this.sink) * (1 - Math.exp(-dt / 0.035)) : fresh ? sink : this.sink;
    if (this.sink > 1e-6) {
      this.draft[1] -= this.sink;
      for (let i = 0; i < this.animator.skeleton.size; i++) m[i * S + 1] -= this.sink;
    }
    for (const l of this.legs) {
      const g = l.goal, e = l.limb.end * S;
      if (Math.abs(g[0] - m[e]) + Math.abs(g[1] - m[e + 1]) + Math.abs(g[2] - m[e + 2]) < 1e-9 && Math.abs(quatHeading(g, 3) - quatHeading(m, e + 3)) < 1e-9) continue;
      l.limb.hinge(this.model, b3);
      l.limb.soft = 0.025 * w;
      l.limb.solve(this.draft, this.model, g, 0, b3, true);
    }
  }

  /** Decide where one foot goes. */
  private standOn(l: Leg, other: Leg | undefined, dt: number): void {
    const m = this.model.at, e = l.limb.end * S, r = this.root, high = m[e + 1] - l.rest;
    // The foot of the motion, on the floor the root stands on.
    quatApply(a3, 0, r, 3, m, e);
    const x = a3[0] + r[0], tall = a3[1], z = a3[2] + r[2];
    for (let k = 0; k < 3; k++) l.raw[k] = m[e + k];
    quatMul(a4, 0, r, 3, m, e + 3);
    const yaw = quatHeading(a4, 0);
    const vx = l.known && dt > 0 ? (x - l.was[0]) / dt : 0, vz = l.known && dt > 0 ? (z - l.was[1]) / dt : 0, vy = l.known && dt > 0 ? wrapAngle(yaw - l.was[2]) / dt : 0;
    const fresh = !l.known;
    l.was[0] = x;
    l.was[1] = z;
    l.was[2] = yaw;
    l.known = 1;
    l.drift.go(dt);
    l.fall.go(dt);
    let gx = x, gz = z, gy = yaw, lift = 0;
    // In a pause everything seems to stand; nothing is decided then.
    const decides = dt > 0 || fresh, down = decides && high < DOWN * l.scale && vx * vx + vz * vz < SETTLES * SETTLES, lifted = high > LIFTED * l.scale;
    if (decides && l.mode === Foot.Held) {
      const dx = l.held[0] - x, dz = l.held[1] - z, turn = wrapAngle(l.held[2] - yaw), far = Math.sqrt(dx * dx + dz * dz);
      if (fresh && far > LET_GO * l.scale) {
        // Put down far from under the body, such as by somebody who lies: nobody can stand on it.
        l.mode = Foot.Free;
      } else if (lifted || far > LET_GO * l.scale) {
        l.mode = Foot.Free;
        l.drift.begin(dx, dz, turn, -vx, -vz, -vy, 0.22, 0.15);
      } else if ((far > STEP_AT * l.scale || Math.abs(turn) > TURN_AT) && (!other || other.mode === Foot.Held)) {
        l.mode = Foot.Step;
        l.t = 0;
      }
    } else if (decides && l.mode === Foot.Step && lifted) {
      const k = 1 - easeInOut(l.t / STEP_SECONDS);
      l.mode = Foot.Free;
      l.fall.begin(l.up, 0, 0, STEP_HEIGHT * l.scale * Math.sin((2 * Math.PI * l.t) / STEP_SECONDS) * (Math.PI / STEP_SECONDS), 0, 0, 0.18, 0.03);
      l.drift.begin((l.held[0] - x) * k, (l.held[1] - z) * k, wrapAngle(l.held[2] - yaw) * k, 0, 0, 0, 0.18, 0.15);
    }
    if (l.mode === Foot.Step) {
      l.t += dt;
      const u = Math.min(1, l.t / STEP_SECONDS), k = 1 - easeInOut(u);
      gx += (l.held[0] - x) * k;
      gz += (l.held[1] - z) * k;
      gy += wrapAngle(l.held[2] - yaw) * k;
      lift = STEP_HEIGHT * l.scale * Math.sin(Math.PI * u) ** 2;
      if (u >= 1) {
        l.mode = Foot.Held;
        l.held[0] = gx;
        l.held[1] = gz;
        l.held[2] = wrapAngle(gy);
        l.drift.stop();
      }
    } else if (l.mode === Foot.Free) {
      c3[0] = gx;
      c3[1] = gz;
      c3[2] = gy;
      l.drift.add(c3, 0);
      gx = c3[0];
      gz = c3[1];
      gy = c3[2];
      if (down) {
        // It stops here, not at once but within a hand's breadth.
        l.mode = Foot.Held;
        l.held[0] = gx;
        l.held[1] = gz;
        l.held[2] = wrapAngle(gy);
        l.drift.begin(0, 0, 0, vx, vz, vy, 0.12, 0.03);
      }
    } else {
      c3[0] = l.held[0];
      c3[1] = l.held[1];
      c3[2] = l.held[2];
      l.drift.add(c3, 0);
      gx = c3[0];
      gz = c3[1];
      gy = c3[2];
    }
    c3[0] = lift;
    c3[1] = c3[2] = 0;
    l.fall.add(c3, 0);
    l.up = c3[0];
    // Back to the root's axes, at the height of the ground there.
    let under = this.carrier ? r[1] : this.groundAt(gx, gz);
    if (!this.carrier && l.mode !== Foot.Held) {
      // Over an edge ahead before it gets there, not through it.
      const v = Math.sqrt(vx * vx + vz * vz), k = Math.min(FORESEES, FORESIGHT / Math.max(v, 1e-9));
      if (v > SETTLES) under = Math.max(under, this.groundAt(gx + vx * k, gz + vz * k));
    }
    if (fresh) {
      l.floor[0] = under;
      l.floor[1] = 0;
    } else {
      c3[0] = under;
      c3[2] = dt;
      spring(l.floor, 0, c3, 0, 0.05);
    }
    const ground = l.floor[0] - r[1];
    a3[0] = gx - r[0];
    a3[1] = tall + Math.max(-0.3, Math.min(0.3, ground)) + l.up;
    a3[2] = gz - r[2];
    quatYaw(a4, 0, wrapAngle(gy - yaw));
    quatMul(l.goal, 3, a4, 0, m, e + 3);
    a3[1] += l.deep(tall, l.goal);
    b4[0] = -r[3];
    b4[1] = -r[4];
    b4[2] = -r[5];
    b4[3] = r[6];
    quatApply(l.goal, 0, b4, 0, a3, 0);
  }

  // ---- Eyes and hands

  /** A target from the root: place at `o`, and its turn at `o + 3` when it has one. */
  private targetIn(t: AnimTarget, out: Float64Array, o: number, turn?: Float64Array): boolean {
    c3[0] = t.x;
    c3[1] = t.y;
    c3[2] = t.z;
    const q = t.turn, f = t.on;
    if (q && turn) {
      turn[0] = q.x;
      turn[1] = q.y;
      turn[2] = q.z;
      turn[3] = q.w;
    }
    if (f) {
      b4[0] = f.quaternion.x;
      b4[1] = f.quaternion.y;
      b4[2] = f.quaternion.z;
      b4[3] = f.quaternion.w;
      quatApply(c3, 0, b4, 0, c3, 0);
      c3[0] += f.position.x;
      c3[1] += f.position.y;
      c3[2] += f.position.z;
      if (q && turn) quatMul(turn, 0, b4, 0, turn, 0);
    }
    c3[0] -= this.at[0];
    c3[1] -= this.at[1];
    c3[2] -= this.at[2];
    b4[0] = -this.at[3];
    b4[1] = -this.at[4];
    b4[2] = -this.at[5];
    b4[3] = this.at[6];
    quatApply(out, o, b4, 0, c3, 0);
    if (q && turn) quatMul(turn, 0, b4, 0, turn, 0);
    return !!q;
  }

  private gazeAt(dt: number): void {
    if (!this.gaze) return;
    aim.fill(0);
    if (this.lookAt) {
      this.targetIn(this.lookAt, a3, 0);
      this.gaze.toward(this.model, a3, aim);
    }
    const s = this.looking;
    aim[2] = dt;
    spring(s, 0, aim, 0, 0.13);
    spring(s, 2, aim, 1, 0.13);
    if (Math.abs(s[0]) + Math.abs(s[2]) > 1e-7) {
      aim[0] = s[0];
      aim[1] = s[2];
      this.gaze.turn(this.draft, this.model, aim);
    }
  }

  private useHands(dt: number): void {
    if (!this.arms) return;
    const { left: l, right: r } = this.arms;
    this.bow(l, dt);
    this.bow(r, dt);
    this.useHand(l, dt);
    this.useHand(r, dt);
  }

  /** The body bends toward what a hand reaches for, more when it is far. */
  private bow(a: Arm, dt: number): void {
    a.help[2] = Math.min(a.help[3], a.help[2] + dt);
    if (this.trunk < 0) return;
    let x = 0, z = 0;
    if (a.target) {
      this.targetIn(a.target, a3, 0);
      const m = this.model.at, u = a.limb.upper * S, dx = a3[0] - m[u], dy = a3[1] - m[u + 1], dz = a3[2] - m[u + 2], flat = Math.sqrt(dx * dx + dz * dz);
      const far = 0.05 + Math.min(0.55, Math.max(0, (Math.sqrt(flat * flat + dy * dy) / a.limb.length - 0.84) / 0.8));
      if (flat > 0.05) {
        x = (dz / flat) * far;
        z = (-dx / flat) * far;
      }
    }
    b3[0] = x;
    b3[1] = z;
    b3[2] = dt;
    spring(a.bow, 0, b3, 0, 0.12);
    spring(a.bow, 2, b3, 1, 0.12);
    if (Math.abs(a.bow[0]) + Math.abs(a.bow[2]) < 1e-7) return;
    a3[0] = a.bow[0];
    a3[1] = 0;
    a3[2] = a.bow[2];
    quatFromVector(b4, 0, a3, 0);
    turnBone(this.animator.skeleton, this.draft, this.model, this.trunk, b4);
    this.model.updateSome(this.draft, this.trunkBelow);
  }

  private useHand(a: Arm, dt: number): void {
    const m = this.model.at, e = a.limb.end * S, g = hand;
    for (let k = 0; k < S; k++) g[k] = m[e + k];
    if (a.target && this.targetIn(a.target, g, 0, a4)) for (let k = 0; k < 4; k++) g[3 + k] = a4[k];
    if (a.begin >= 0) {
      const h = this.h > 0 ? this.h : 1, w = a.was, v = a.before;
      a.place.begin(w[0] - g[0], w[1] - g[1], w[2] - g[2], (w[0] - v[0]) / h, (w[1] - v[1]) / h, (w[2] - v[2]) / h, a.begin, 0.15);
      quatDiv(a4, 0, w, 3, g, 3);
      quatToVector(a3, 0, a4, 0);
      a.turn.begin(a3[0], a3[1], a3[2], 0, 0, 0, a.begin, 0.3);
      a.begin = -1;
    }
    a.place.go(dt);
    a.turn.go(dt);
    if (!a.target && !a.place.active) return;
    b3[0] = g[0];
    b3[1] = g[1];
    b3[2] = g[2];
    a.place.add(g, 0);
    if (a.place.active) {
      // On its way it passes ahead of the shoulder, not through it: there the elbow would have to flip.
      const near = 0.4 * a.limb.length, k = 1 - apart(g, 0, m, a.limb.upper * S) / near;
      if (k > 0) g[2] += near * easeInOut(k) * easeInOut(Math.min(1, apart(g, 0, b3, 0) / near));
    }
    a3.fill(0);
    a.turn.add(a3, 0);
    quatFromVector(a4, 0, a3, 0);
    quatMul(g, 3, a4, 0, g, 3);
    // The elbow goes from where the motion points it to where a reaching one hangs.
    a.elbow(this.model, g, c3);
    a.limb.bend(this.model, c3, b3);
    a.swingElbow(this.model, g, b3, c3);
    a.limb.soft = 0.06 * a.helping;
    a.limb.solve(this.draft, this.model, g, 0, b3, true);
  }

  // ---- Out of it

  /** A bone's place in the world. */
  boneAt(name: string, out: Vector3): Vector3 {
    quatApply(a3, 0, this.at, 3, this.model.at, this.animator.skeleton.bone(name) * S);
    return out.set(a3[0] + this.at[0], a3[1] + this.at[1], a3[2] + this.at[2]);
  }

  /** All bones in the world, seven numbers each, now or in the update before. */
  worldPose(out: Float64Array = new Float64Array(this.pose.length), before = false): Float64Array {
    const from = before ? this.beforeModel() : this.model.at;
    for (let o = 0; o < out.length; o += S) {
      quatApply(out, o, this.at, 3, from, o);
      for (let k = 0; k < 3; k++) out[o + k] += this.at[k];
      quatMul(out, o + 3, this.at, 3, from, o + 3);
    }
    return out;
  }

  /** Seconds between the two poses of {@link worldPose}; 0 before the first update. */
  get step(): number { return this.h; }

  /** The bones a moment ago, seen from where the root is now: its own way since is in them. */
  private beforeModel(): Float64Array {
    const m = new AnimModel(this.animator.skeleton);
    m.update(this.before);
    if (this.driver) return m.at;
    const turn = this.speed[2] * this.h;
    quatYaw(a4, 0, -turn);
    // The way it went, in its own axes.
    quatYaw(b4, 0, -this.heading);
    a3[0] = this.speed[0] * this.h;
    a3[1] = 0;
    a3[2] = this.speed[1] * this.h;
    quatApply(a3, 0, b4, 0, a3, 0);
    for (let o = 0; o < m.at.length; o += S) {
      quatApply(m.at, o, a4, 0, m.at, o);
      for (let k = 0; k < 3; k++) m.at[o + k] -= a3[k];
      quatMul(m.at, o + 3, a4, 0, m.at, o + 3);
    }
    return m.at;
  }

  /** Onto a model: `holder` stands where the character does, `bones` are `skeleton.bind(model)`. */
  write(holder: Object3D, bones: readonly (Object3D | null)[]): void {
    const w = this.at;
    holder.position.set(w[0], w[1], w[2]);
    holder.quaternion.set(w[3], w[4], w[5], w[6]);
    this.animator.skeleton.write(this.pose, bones);
  }

  /**
   * Everything but what it is tied to, as plain JSON, also in the middle of a step, a reach or a change. A body that
   * physics moves is saved as it lies and flies; `AnimPhysics.take` after the restore goes on from there.
   */
  save(): AnimCharacterSave {
    if (!this.animator.save) throw new RangeError('What moves this character cannot be saved');
    const n = new Numbers([], false);
    this.numbers(n);
    return { version: 1, animator: this.animator.save(), numbers: n.list };
  }

  /** Go on from a save. Whatever carried it, was reached for or looked at comes with `ties`. */
  restore(from: AnimCharacterSave, ties: { frame?: AnimFrame | null; left?: AnimTarget | null; right?: AnimTarget | null; look?: AnimTarget | null } = {}): void {
    if (from.version !== 1) throw new RangeError('This save is of another version');
    if (!this.animator.restore) throw new RangeError('What moves this character cannot be saved');
    // Looked at first: a save that doesn't fit changes nothing.
    const now = new Numbers([], false);
    this.numbers(now);
    if (!Array.isArray(from.numbers) || from.numbers.length !== now.list.length || !from.numbers.every(Number.isFinite)) throw new RangeError('This save is of another character, or damaged');
    this.animator.restore(from.animator);
    this.numbers(new Numbers(from.numbers, true));
    this.driver = null;
    this.changing = -1;
    this.carrier = ties.frame ?? null;
    if (this.arms) {
      this.arms.left.target = ties.left ?? null;
      this.arms.right.target = ties.right ?? null;
    }
    this.lookAt = ties.look ?? null;
    this.model.update(this.pose);
  }

  private numbers(n: Numbers): void {
    for (const a of [this.root, this.at, this.speed, this.slide, this.looking, this.height, this.flow, this.wasAt, this.coast, this.pose, this.before]) n.all(a);
    this.heading = n.one(this.heading);
    this.h = n.one(this.h);
    this.feet = n.one(this.feet ? 1 : 0) !== 0;
    this.feetIn = n.one(this.feetIn);
    this.sink = n.one(this.sink);
    this.tilt.write(n);
    this.offset.time = n.one(this.offset.time);
    this.offset.seconds = n.one(this.offset.seconds);
    n.all(this.offset.data);
    for (const l of this.legs) l.write(n);
    if (this.arms) {
      this.arms.left.write(n);
      this.arms.right.write(n);
    }
  }
}


/** A value and its speed, drawn to `goal[k]` without swinging past it, for `goal[2]` seconds. */
function spring(s: Float64Array, i: number, goal: Float64Array, k: number, seconds: number): void {
  const w = 2 / seconds, dt = goal[2], to = goal[k], e = Math.exp(-w * dt), x = s[i] - to, v = s[i + 1] + w * x;
  s[i] = to + (x + v * dt) * e;
  s[i + 1] = (s[i + 1] - v * w * dt) * e;
}
