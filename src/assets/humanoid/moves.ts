/**
 * Timed movements of a {@link HumanoidStance} (`src/assets/humanoid/moves.ts`): each hand, each foot, the hips, the back
 * and the eyes on a track of its own, keyed by the thing they are on. A key says "at 0.9 s the left hand is on the rail,
 * here"; where the rail is that frame is asked every frame, so a hand stays on a boat that heaves and a foot on a quay
 * that doesn't, and between two things it travels from one to the other as both move.
 *
 * ```ts
 * const move = new HumanoidMove();
 * move.body(0, 'boat', [0, 0.9, 0]).foot('L', 0, 'boat', [0.1, 0, 0], { hold: 1 }).hand('R', 0.4, 'quay', [0.3, 1, 0], { hold: 1 });
 * move.sample(t, frames, puppet, stance);   // frames: a HumanoidFrame for 'boat' and one for 'quay'
 * puppet.pose(stance, dt);
 * ```
 *
 * Keys of one track are given in order of time. Between two equal keys nothing moves at all; otherwise a curve passes
 * through the keys without overshooting them. Longer passages built of these: `climb.ts`.
 */
import * as THREE from 'three';
import { axesQuat } from './ik';
import { degQuat, type Deg3 } from './pose';
import type { HumanoidPuppet, HumanoidStance, HumanoidStanceLimb } from './stance';

/** Metres or a direction in some frame: right-handed, +Y up. */
export type HumanoidPoint = readonly [number, number, number];

/** Something a body can stand on or hold: a position and a rotation in the world, kept up to date by whoever moves it. */
export class HumanoidFrame {
  readonly matrix = new THREE.Matrix4();
  readonly turn = new THREE.Quaternion();

  /** From an object's world matrix (current). Its scale is left out. */
  from(o: THREE.Object3D): this {
    o.matrixWorld.decompose(P, this.turn, S);
    this.matrix.compose(P, this.turn, ONE);
    return this;
  }
  set(at: THREE.Vector3Like, turn: THREE.Quaternion): this {
    this.turn.copy(turn);
    this.matrix.compose(P.copy(at), this.turn, ONE);
    return this;
  }
}
const P = new THREE.Vector3(), S = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1);

export type HumanoidFrames = Readonly<Record<string, HumanoidFrame>>;

/** The body itself as a frame: a hand kept by the chest, a foot hanging from the hips. Distances are the body's size. */
export type HumanoidBodyFrame = 'chest' | 'hips';

export interface HumanoidHandKey {
  /** Where the fingers and the palm point, in the frame the hand is on. Default: hanging, palm to the thigh. */
  fingers?: HumanoidPoint;
  palm?: HumanoidPoint;
  /** Which way the elbow goes, seen from the chest. Default: down, back and a little out. */
  elbow?: HumanoidPoint;
  /** 0 … 1: how firmly it is on something. */
  hold?: number;
  /** Rises this far on its way here, m. */
  lift?: number;
}
export interface HumanoidFootKey {
  /** Where the toes and the top of the foot point, in the frame the foot is on. Default +Z and +Y. */
  toe?: HumanoidPoint;
  up?: HumanoidPoint;
  /** Which way the knee goes, seen from the hips. Default: ahead and a little out. */
  knee?: HumanoidPoint;
  hold?: number;
  lift?: number;
}

/** Position (3), rotation (4) and, for a limb, its pole (3). */
const WIDTH = 10;
interface Key {
  readonly t: number;
  readonly on: string;
  readonly v: Float64Array;
  readonly hold: number;
  readonly lift: number;
  /** Nothing changes between this key and the next. */
  still: boolean;
}

const Q = new THREE.Quaternion(), V = new THREE.Vector3(), W = new THREE.Vector3();
const HAND_L = axesQuat([0, -1, 0], [-1, 0, 0], new THREE.Quaternion()).invert();
const HAND_R = axesQuat([0, -1, 0], [1, 0, 0], new THREE.Quaternion()).invert();
const FOOT = axesQuat([0, 0, 1], [0, 1, 0], new THREE.Quaternion()).invert();
const ELBOW_L: HumanoidPoint = [0.5, -0.6, -0.6], ELBOW_R: HumanoidPoint = [-0.5, -0.6, -0.6];

/** The rotation of a hand whose fingers point along `fingers` and whose palm faces `palm`. */
export function handTurn(side: 'L' | 'R', fingers: HumanoidPoint, palm: HumanoidPoint, out = new THREE.Quaternion()): THREE.Quaternion {
  return axesQuat(fingers, palm, out).multiply(side === 'L' ? HAND_L : HAND_R);
}
/** The rotation of a foot whose toes point along `toe` and whose instep faces `up`. */
export function footTurn(toe: HumanoidPoint, up: HumanoidPoint, out = new THREE.Quaternion()): THREE.Quaternion {
  return axesQuat(toe, up, out).multiply(FOOT);
}

const four = [new Float64Array(WIDTH), new Float64Array(WIDTH), new Float64Array(WIDTH), new Float64Array(WIDTH)];

/** Slope at a key so that the curve never overshoots: none at a turning point, the harmonic mean elsewhere. */
function slope(a: number, b: number, c: number, h0: number, h1: number): number {
  const d0 = (b - a) / h0, d1 = (c - b) / h1;
  if (d0 * d1 <= 0) return 0;
  const w0 = 2 * h1 + h0, w1 = h1 + 2 * h0;
  return (w0 + w1) / (w0 / d0 + w1 / d1);
}

class Track {
  readonly keys: Key[] = [];
  readonly value = new Float64Array(WIDTH);
  hold = 0;
  constructor(private readonly width: number) {}

  add(t: number, on: string, v: readonly number[], hold = 0, lift = 0): void {
    const last = this.keys[this.keys.length - 1];
    if (last && t < last.t) throw new Error(`HumanoidMove: a key at ${t} s after one at ${last.t} s`);
    const key: Key = { t, on, v: Float64Array.from(v), hold, lift, still: true };
    if (last?.t === t) this.keys.pop();
    const before = this.keys[this.keys.length - 1];
    if (before) before.still = before.on === on && !lift && before.v.every((x, i) => Math.abs(x - key.v[i]) < 1e-6);
    this.keys.push(key);
  }

  /** `value` and `hold` at `t`, in the world. */
  at(t: number, frame: (on: string) => { matrix: THREE.Matrix4; turn: THREE.Quaternion }): void {
    const ks = this.keys, n = ks.length, out = this.value;
    let i = 0;
    while (i < n - 1 && ks[i + 1].t <= t) i++;
    const a = ks[i], b = ks[i + 1];
    if (!b || t <= a.t || a.still) {
      this.world(a, frame, out, null);
      this.hold = !b || t <= a.t ? a.hold : a.hold + (b.hold - a.hold) * ((t - a.t) / (b.t - a.t));
      return;
    }
    const before = ks[Math.max(0, i - 1)], after = ks[Math.min(n - 1, i + 2)];
    const [k0, k1, k2, k3] = four;
    this.world(a, frame, k1, null);
    this.world(b, frame, k2, k1);
    this.world(before, frame, k0, k1);
    this.world(after, frame, k3, k2);
    const h = b.t - a.t, u = (t - a.t) / h, h0 = Math.max(1e-6, a.t - before.t), h1 = Math.max(1e-6, after.t - b.t);
    const u2 = u * u, u3 = u2 * u;
    const A = 2 * u3 - 3 * u2 + 1, B = (u3 - 2 * u2 + u) * h, C = -2 * u3 + 3 * u2, D = (u3 - u2) * h;
    for (let c = 0; c < this.width; c++) {
      const s0 = before === a ? 0 : slope(k0[c], k1[c], k2[c], h0, h);
      const s1 = after === b ? 0 : slope(k1[c], k2[c], k3[c], h, h1);
      out[c] = A * k1[c] + B * s0 + C * k2[c] + D * s1;
    }
    if (b.lift) {
      const up = V.set(0, b.lift * 16 * u2 * (1 - u) * (1 - u), 0).applyQuaternion(frame(b.on).turn);
      out[0] += up.x;
      out[1] += up.y;
      out[2] += up.z;
    }
    // Let go at once, and take hold only on arriving.
    this.hold = a.hold * Math.max(0, 1 - u * 5) + b.hold * Math.max(0, u * 5 - 4);
  }

  private world(k: Key, frame: (on: string) => { matrix: THREE.Matrix4; turn: THREE.Quaternion }, out: Float64Array, near: Float64Array | null): void {
    const f = frame(k.on), v = k.v;
    V.set(v[0], v[1], v[2]).applyMatrix4(f.matrix);
    Q.set(v[3], v[4], v[5], v[6]).premultiply(f.turn);
    // The same rotation has two names: keep to the one next to the neighbour's.
    const s = near && near[3] * Q.x + near[4] * Q.y + near[5] * Q.z + near[6] * Q.w < 0 ? -1 : 1;
    out[0] = V.x;
    out[1] = V.y;
    out[2] = V.z;
    out[3] = Q.x * s;
    out[4] = Q.y * s;
    out[5] = Q.z * s;
    out[6] = Q.w * s;
    for (let c = 7; c < this.width; c++) out[c] = v[c];
  }
}

/** The back and head: four rotations, with no frame of their own. */
class BackTrack {
  readonly keys: { t: number; v: number[] }[] = [];
  readonly value = new Float64Array(6);
  add(t: number, v: number[]): void {
    const last = this.keys[this.keys.length - 1];
    if (last?.t === t) this.keys.pop();
    this.keys.push({ t, v });
  }
  at(t: number): void {
    const ks = this.keys, n = ks.length, out = this.value;
    let i = 0;
    while (i < n - 1 && ks[i + 1].t <= t) i++;
    const a = ks[i], b = ks[i + 1];
    if (!b || t <= a.t) {
      for (let c = 0; c < 6; c++) out[c] = a.v[c];
      return;
    }
    const p = ks[i - 1], q = ks[i + 2];
    const h = b.t - a.t, u = (t - a.t) / h, u2 = u * u, u3 = u2 * u;
    for (let c = 0; c < 6; c++) {
      const s0 = p ? slope(p.v[c], a.v[c], b.v[c], a.t - p.t, h) : 0, s1 = q ? slope(a.v[c], b.v[c], q.v[c], h, q.t - b.t) : 0;
      out[c] = (2 * u3 - 3 * u2 + 1) * a.v[c] + (u3 - 2 * u2 + u) * h * s0 + (3 * u2 - 2 * u3) * b.v[c] + (u3 - u2) * h * s1;
    }
  }
}

/** The back's and the head's rotations from two bends in degrees, shared out over the spine as a back shares them. */
export function bendBack(out: HumanoidStance, back: ArrayLike<number>, head: ArrayLike<number>, at = 0): void {
  const d = (k: number, o: ArrayLike<number>, from: number): Deg3 => ((D3[0] = o[from] * k), (D3[1] = o[from + 1] * k), (D3[2] = o[from + 2] * k), D3);
  degQuat(d(0.48, back, 0), out.spine);
  degQuat(d(0.52, back, 0), out.chest);
  degQuat(d(0.4, head, at), out.neck);
  degQuat(d(0.6, head, at), out.head);
}
const D3: [number, number, number] = [0, 0, 0];

export interface HumanoidWalk {
  /** Longest step, m (default 0.62 for a grown-up, less for the smaller). */
  stride?: number;
  /** Seconds a step takes. Default 0.42. */
  beat?: number;
  /** The foot that goes first. */
  lead?: 'L' | 'R';
  /** How deep the knees stay bent: hips over the ground as a share of standing straight. Default 0.95. */
  crouch?: number;
  /** Bends the trunk forward, degrees. */
  lean?: number;
  /** Height of the ground at (x, z) of the frame. Default 0. */
  floor?: (x: number, z: number) => number;
  /** Which way is up out of the ground, for the soles. Default +Y. */
  up?: HumanoidPoint;
}
/** A place to walk through: `yaw` in radians, 0 facing +Z. */
export interface HumanoidWalkPoint {
  x: number;
  z: number;
  yaw: number;
}

export class HumanoidMove {
  /** When the last key is due, s. */
  seconds = 0;
  private readonly hips = new Track(7);
  private readonly backs = new BackTrack();
  private readonly gaze = new Track(3);
  private readonly limbs = { armL: new Track(WIDTH), armR: new Track(WIDTH), legL: new Track(WIDTH), legR: new Track(WIDTH) };

  /** The hips joint, and how the pelvis is turned: degrees tipped forward, to the left, and leaning to the right. */
  body(t: number, on: string, at: HumanoidPoint, turn: Deg3 = [0, 0, 0]): this {
    // Yaw first, then the tip and the lean: "facing there, bent forward".
    Q.setFromEuler(E.set(turn[0] * D2R, turn[1] * D2R, turn[2] * D2R, 'YXZ'));
    this.hips.add(t, on, [...at, Q.x, Q.y, Q.z, Q.w]);
    return this.until(t);
  }

  /** How the back is bent over the pelvis and the head over the back: degrees forward, to the left, to the right. */
  back(t: number, back: Deg3, head: Deg3 = [0, 0, 0]): this {
    this.backs.add(t, [...back, ...head]);
    return this.until(t);
  }

  hand(side: 'L' | 'R', t: number, on: string, at: HumanoidPoint, k: HumanoidHandKey = {}): this {
    const s = side === 'L' ? 1 : -1;
    const q = handTurn(side, k.fingers ?? [0, -1, 0.12], k.palm ?? [-s, 0, 0], Q), e = k.elbow ?? (side === 'L' ? ELBOW_L : ELBOW_R);
    this.limbs[`arm${side}`].add(t, on, [...at, q.x, q.y, q.z, q.w, ...e], k.hold ?? 0, k.lift ?? 0);
    return this.until(t);
  }

  foot(side: 'L' | 'R', t: number, on: string, at: HumanoidPoint, k: HumanoidFootKey = {}): this {
    const s = side === 'L' ? 1 : -1;
    const q = footTurn(k.toe ?? [0, 0, 1], k.up ?? [0, 1, 0], Q);
    this.limbs[`leg${side}`].add(t, on, [...at, q.x, q.y, q.z, q.w, ...(k.knee ?? [0.12 * s, 0, 1])], k.hold ?? 0, k.lift ?? 0);
    return this.until(t);
  }

  /** Something to look at, and how much. */
  look(t: number, on: string, at: HumanoidPoint, weight = 1): this {
    this.gaze.add(t, on, [...at, 0, 0, 0, 1], weight);
    return this.until(t);
  }

  /** Stay exactly as they are until `t`: the same keys again. */
  rest(t: number, ...which: ('hips' | 'back' | 'armL' | 'armR' | 'legL' | 'legR')[]): this {
    for (const n of which) {
      if (n === 'back') {
        const k = this.backs.keys[this.backs.keys.length - 1];
        this.backs.add(t, k.v);
        continue;
      }
      const track = n === 'hips' ? this.hips : this.limbs[n], k = track.keys[track.keys.length - 1];
      if (!k) throw new Error(`HumanoidMove: ${n} has no key to rest on`);
      track.add(t, k.on, Array.from(k.v), k.hold);
    }
    return this.until(t);
  }

  /**
   * Walk from `path[0]` through the points to the last, from where the feet were left, starting at `t`. Every step is
   * planted and stays put on the frame `on` until its next. Sets hips and feet; the caller keys arms and back. Returns
   * when both feet are down again.
   */
  walk(t: number, on: string, path: readonly HumanoidWalkPoint[], p: HumanoidPuppet, o: HumanoidWalk = {}): number {
    const stride = o.stride ?? 0.62 * p.scale, beat = o.beat ?? 0.42, up = p.hipHeight * (o.crouch ?? 0.95), floor = o.floor ?? ((): number => 0);
    // Turning on the spot takes steps as well: a radian counts as most of one.
    const legs: number[] = [0];
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i];
      legs.push(legs[i - 1] + Math.max(Math.hypot(b.x - a.x, b.z - a.z), Math.abs(turnTo(a.yaw, b.yaw)) * stride * 0.75));
    }
    const length = legs[legs.length - 1], n = Math.max(1, Math.ceil(length / stride - 0.15));
    const on3 = (u: number): HumanoidWalkPoint => {
      const d = Math.min(1, Math.max(0, u)) * length;
      let i = 1;
      while (i < path.length - 1 && legs[i] < d) i++;
      const a = path[i - 1], b = path[i], k = legs[i] > legs[i - 1] ? (d - legs[i - 1]) / (legs[i] - legs[i - 1]) : 1;
      return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, yaw: a.yaw + turnTo(a.yaw, b.yaw) * k };
    };
    const lean = o.lean ?? 4, apart = 0.095 * p.scale;
    let side: 'L' | 'R' = o.lead ?? 'L';
    for (let i = 0; i <= n; i++) {
      const s = side === 'L' ? 1 : -1, leave = t + i * beat, land = leave + beat * 0.86, to = on3((i + 1) / n), mid = on3((i + 0.06) / n);
      const x = to.x + Math.cos(to.yaw) * apart * s, z = to.z - Math.sin(to.yaw) * apart * s;
      const toe = to.yaw + s * 0.12;
      // The heel comes up and they push off the ball of the foot.
      const leg = this.limbs[`leg${side}`], was = leg.keys[leg.keys.length - 1];
      if (i && was?.on === on) {
        this.rest(leave - beat * 0.45, `leg${side}`);
        const from = on3((i - 1) / n), roll = 0.62, ball = 0.13 * p.scale, sx = Math.sin(from.yaw), sz = Math.cos(from.yaw), c = Math.cos(roll), d = Math.sin(roll);
        this.foot(side, leave, on, [was.v[0] + sx * ball * (1 - c), was.v[1] + ball * d, was.v[2] + sz * ball * (1 - c)], { toe: [sx * c, -d, sz * c], up: [sx * d, c, sz * d] });
      } else this.rest(leave, `leg${side}`);
      this.foot(side, land, on, [x, floor(x, z), z], { toe: [Math.sin(toe), 0, Math.cos(toe)], up: o.up, hold: 1, lift: 0.075 * p.scale });
      // Over the standing foot while the other swings, so between the two when it lands.
      const sway = -s * 0.022 * p.scale * (i === n ? 0.3 : 1);
      const when = leave + beat * 0.45;
      if (when > t) this.body(when, on, [mid.x + Math.cos(mid.yaw) * sway, floor(mid.x, mid.z) + up, mid.z - Math.sin(mid.yaw) * sway], [lean, mid.yaw / D2R, sway * 30]);
      side = side === 'L' ? 'R' : 'L';
    }
    const end = t + (n + 1) * beat, last = path[path.length - 1];
    this.body(end, on, [last.x, floor(last.x, last.z) + up, last.z], [lean, last.yaw / D2R, 0]);
    this.rest(end, 'legL', 'legR');
    return end;
  }

  /** The whole body at `t` seconds, as the frames are now. */
  sample(t: number, frames: HumanoidFrames, p: HumanoidPuppet, out: HumanoidStance): void {
    current = frames;
    this.hips.at(t, world);
    const h = this.hips.value;
    out.hips.set(h[0], h[1], h[2]);
    out.turn.set(h[3], h[4], h[5], h[6]).normalize();
    this.backs.at(t);
    bendBack(out, this.backs.value, this.backs.value, 3);
    if (this.gaze.keys.length) {
      this.gaze.at(t, world);
      out.look.set(this.gaze.value[0], this.gaze.value[1], this.gaze.value[2]);
      out.looking = lerpHold(this.gaze.keys, t);
    } else out.looking = 0;
    this.limb(this.limbs.legL, t, p, out, out.legL, 'hips');
    this.limb(this.limbs.legR, t, p, out, out.legR, 'hips');
    this.limb(this.limbs.armL, t, p, out, out.armL, 'chest');
    this.limb(this.limbs.armR, t, p, out, out.armR, 'chest');
  }

  private limb(track: Track, t: number, p: HumanoidPuppet, s: HumanoidStance, out: HumanoidStanceLimb, body: HumanoidBodyFrame): void {
    const f = body === 'chest' ? CHEST : HIPS;
    p.frame(body, s, f.matrix).decompose(W, f.turn, S);
    track.at(t, world);
    const v = track.value;
    out.at.set(v[0], v[1], v[2]);
    out.turn.set(v[3], v[4], v[5], v[6]).normalize();
    out.pole.set(v[7], v[8], v[9]).applyQuaternion(f.turn);
    out.hold = track.hold;
  }

  private until(t: number): this {
    this.seconds = Math.max(this.seconds, t);
    return this;
  }
}

function lerpHold(ks: readonly Key[], t: number): number {
  let i = 0;
  while (i < ks.length - 1 && ks[i + 1].t <= t) i++;
  const a = ks[i], b = ks[i + 1];
  return !b || t <= a.t ? a.hold : a.hold + (b.hold - a.hold) * ((t - a.t) / (b.t - a.t));
}

/** The frames of the sample being taken. */
let current: HumanoidFrames = {};
function world(on: string): HumanoidFrame {
  const f = on === 'chest' ? CHEST : on === 'hips' ? HIPS : current[on];
  if (!f) throw new Error(`HumanoidMove: no frame named ${on}`);
  return f;
}

const turnTo = (a: number, b: number): number => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const D2R = Math.PI / 180;
const E = new THREE.Euler();
const CHEST = new HumanoidFrame(), HIPS = new HumanoidFrame();
