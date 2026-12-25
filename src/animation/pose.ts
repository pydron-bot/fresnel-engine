/**
 * Poses as plain numbers (`AnimSkeleton`, `AnimModel`, `AnimOffset`): the ground the animation graph, retargeting, IK
 * and the handover to physics stand on. No renderer, and no garbage once the objects exist.
 *
 * A pose is a `Float64Array` with seven numbers per bone, parents first: place (x, y, z) and turn (x, y, z, w), both
 * measured in the parent bone. Scale stays as the model has it.
 */
import { Object3D, Quaternion, Vector3 } from 'three';

/** Numbers per bone in a pose. */
export const ANIM_STRIDE = 7;
const S = ANIM_STRIDE;

export type AnimPose = Float64Array;

// ---- Arithmetic on arrays: `o`, `a`, `b` with the place where each starts.

/** o = a · b. The output may be one of the inputs. */
export function quatMul(o: Float64Array, oi: number, a: ArrayLike<number>, ai: number, b: ArrayLike<number>, bi: number): void {
  const ax = a[ai], ay = a[ai + 1], az = a[ai + 2], aw = a[ai + 3];
  const bx = b[bi], by = b[bi + 1], bz = b[bi + 2], bw = b[bi + 3];
  o[oi] = ax * bw + aw * bx + ay * bz - az * by;
  o[oi + 1] = ay * bw + aw * by + az * bx - ax * bz;
  o[oi + 2] = az * bw + aw * bz + ax * by - ay * bx;
  o[oi + 3] = aw * bw - ax * bx - ay * by - az * bz;
}

/** o = a⁻¹ · b, for unit turns. The output may be one of the inputs. */
export function quatMulInv(o: Float64Array, oi: number, a: ArrayLike<number>, ai: number, b: ArrayLike<number>, bi: number): void {
  const ax = -a[ai], ay = -a[ai + 1], az = -a[ai + 2], aw = a[ai + 3];
  const bx = b[bi], by = b[bi + 1], bz = b[bi + 2], bw = b[bi + 3];
  o[oi] = ax * bw + aw * bx + ay * bz - az * by;
  o[oi + 1] = ay * bw + aw * by + az * bx - ax * bz;
  o[oi + 2] = az * bw + aw * bz + ax * by - ay * bx;
  o[oi + 3] = aw * bw - ax * bx - ay * by - az * bz;
}

/** o = a · b⁻¹, for unit turns. The output may be one of the inputs. */
export function quatDiv(o: Float64Array, oi: number, a: ArrayLike<number>, ai: number, b: ArrayLike<number>, bi: number): void {
  const ax = a[ai], ay = a[ai + 1], az = a[ai + 2], aw = a[ai + 3];
  const bx = -b[bi], by = -b[bi + 1], bz = -b[bi + 2], bw = b[bi + 3];
  o[oi] = ax * bw + aw * bx + ay * bz - az * by;
  o[oi + 1] = ay * bw + aw * by + az * bx - ax * bz;
  o[oi + 2] = az * bw + aw * bz + ax * by - ay * bx;
  o[oi + 3] = aw * bw - ax * bx - ay * by - az * bz;
}

/** o = v turned by q. The output may be the input. */
export function quatApply(o: Float64Array, oi: number, q: ArrayLike<number>, qi: number, v: ArrayLike<number>, vi: number): void {
  const qx = q[qi], qy = q[qi + 1], qz = q[qi + 2], qw = q[qi + 3];
  const x = v[vi], y = v[vi + 1], z = v[vi + 2];
  const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  o[oi] = x + qw * tx + qy * tz - qz * ty;
  o[oi + 1] = y + qw * ty + qz * tx - qx * tz;
  o[oi + 2] = z + qw * tz + qx * ty - qy * tx;
}

export function quatNormalize(q: Float64Array, i: number): void {
  const n = Math.sqrt(q[i] * q[i] + q[i + 1] * q[i + 1] + q[i + 2] * q[i + 2] + q[i + 3] * q[i + 3]);
  if (!(n > 1e-12)) {
    q[i] = q[i + 1] = q[i + 2] = 0;
    q[i + 3] = 1;
    return;
  }
  const k = 1 / n;
  q[i] *= k;
  q[i + 1] *= k;
  q[i + 2] *= k;
  q[i + 3] *= k;
}

/** o = the shorter way from a toward b, `k` of it, straight and normalised. The output may be one of the inputs. */
export function quatNlerp(o: Float64Array, oi: number, a: ArrayLike<number>, ai: number, b: ArrayLike<number>, bi: number, k: number): void {
  const dot = a[ai] * b[bi] + a[ai + 1] * b[bi + 1] + a[ai + 2] * b[bi + 2] + a[ai + 3] * b[bi + 3];
  const kb = dot < 0 ? -k : k, ka = 1 - k;
  o[oi] = a[ai] * ka + b[bi] * kb;
  o[oi + 1] = a[ai + 1] * ka + b[bi + 1] * kb;
  o[oi + 2] = a[ai + 2] * ka + b[bi + 2] * kb;
  o[oi + 3] = a[ai + 3] * ka + b[bi + 3] * kb;
  quatNormalize(o, oi);
}

/** o = the turn as an axis times its angle, 0 … π. */
export function quatToVector(o: Float64Array, oi: number, q: ArrayLike<number>, qi: number): void {
  const s = q[qi + 3] < 0 ? -1 : 1;
  const x = q[qi] * s, y = q[qi + 1] * s, z = q[qi + 2] * s, w = q[qi + 3] * s;
  const l = Math.sqrt(x * x + y * y + z * z);
  const k = l < 1e-9 ? 2 : (2 * Math.atan2(l, w)) / l;
  o[oi] = x * k;
  o[oi + 1] = y * k;
  o[oi + 2] = z * k;
}

/** o = the turn an axis times its angle stands for. The output may be the input. */
export function quatFromVector(o: Float64Array, oi: number, v: ArrayLike<number>, vi: number): void {
  const x = v[vi], y = v[vi + 1], z = v[vi + 2];
  const a = Math.sqrt(x * x + y * y + z * z);
  const k = a < 1e-9 ? 0.5 : Math.sin(a / 2) / a;
  o[oi] = x * k;
  o[oi + 1] = y * k;
  o[oi + 2] = z * k;
  o[oi + 3] = Math.cos(a / 2);
}

/** o = the turn by `angle` about +Y. */
export function quatYaw(o: Float64Array, oi: number, angle: number): void {
  o[oi] = o[oi + 2] = 0;
  o[oi + 1] = Math.sin(angle / 2);
  o[oi + 3] = Math.cos(angle / 2);
}

/** How far a turn turns about +Y, −π … π; what is left of it is a tilt. */
export const quatHeading = (q: ArrayLike<number>, i: number): number => wrapAngle(2 * Math.atan2(q[i + 1], q[i + 3]));

/** An angle as −π … π. */
export const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** Ease with no speed at either end, 0 … 1. */
export const easeInOut = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

export interface AnimBone {
  readonly name: string;
  /** Its parent's name, or null for the first bone. */
  readonly parent: string | null;
  /** Rest place and turn in the parent (default 0 and none). */
  readonly position?: readonly [number, number, number];
  readonly rotation?: readonly [number, number, number, number];
}

/** Which bones there are, how they hang together, and the pose they rest in. */
export class AnimSkeleton {
  readonly names: readonly string[];
  /** Each bone's parent, −1 for the first. Parents always come first. */
  readonly parents: Int16Array;
  readonly rest: AnimPose;
  readonly size: number;
  private readonly index = new Map<string, number>();

  constructor(bones: readonly AnimBone[]) {
    if (!bones.length) throw new RangeError('A skeleton needs a bone');
    this.size = bones.length;
    this.names = bones.map((b) => b.name);
    this.parents = new Int16Array(bones.length);
    this.rest = new Float64Array(bones.length * S);
    bones.forEach((b, i) => {
      if (this.index.has(b.name)) throw new RangeError(`Two bones are called ${b.name}`);
      const parent = b.parent === null ? -1 : this.index.get(b.parent);
      if (parent === undefined) throw new RangeError(`${b.name} comes before its parent ${b.parent}`);
      if ((parent < 0) !== (i === 0)) throw new RangeError('A skeleton has one first bone, which holds all others');
      this.index.set(b.name, i);
      this.parents[i] = parent;
      this.rest.set(b.position ?? [0, 0, 0], i * S);
      this.rest.set(b.rotation ?? [0, 0, 0, 1], i * S + 3);
      for (let k = 0; k < S; k++) if (!Number.isFinite(this.rest[i * S + k])) throw new RangeError(`${b.name} has no finite rest pose`);
      quatNormalize(this.rest, i * S + 3);
    });
  }

  /**
   * From a model as loaded, in the pose it is in. Takes `root` and all named objects under it that lead to a bone (or
   * all of them, if there are no bones).
   */
  static from(root: Object3D): AnimSkeleton {
    let bones = 0;
    root.traverse((o) => { if ((o as { isBone?: boolean }).isBone) bones++; });
    const leads = (o: Object3D): boolean => !bones || !!(o as { isBone?: boolean }).isBone || o.children.some(leads);
    // Tips that are all called the same, as BVH files have them, are no bones to move.
    const seen = new Map<string, number>();
    root.traverse((o) => { seen.set(o.name, (seen.get(o.name) ?? 0) + 1); });
    const out: AnimBone[] = [];
    const add = (o: Object3D, parent: string | null): void => {
      out.push({ name: o.name, parent, position: o.position.toArray(), rotation: o.quaternion.toArray() });
      for (const c of o.children) if (c.name && leads(c) && (c.children.length || seen.get(c.name) === 1)) add(c, o.name);
    };
    add(root, null);
    return new AnimSkeleton(out);
  }

  /** A bone's number, or −1. */
  indexOf(name: string): number {
    return this.index.get(name) ?? -1;
  }

  /** A bone's number; throws when there is none of that name. */
  bone(name: string): number {
    const i = this.index.get(name);
    if (i === undefined) throw new RangeError(`There is no bone called ${name}`);
    return i;
  }

  /** The bones under `from` and itself, parents first. */
  under(from: number): number[] {
    const inside = new Uint8Array(this.size);
    const out: number[] = [];
    for (let i = from; i < this.size; i++) {
      if (i !== from && (this.parents[i] < 0 || !inside[this.parents[i]])) continue;
      inside[i] = 1;
      out.push(i);
    }
    return out;
  }

  pose(): AnimPose {
    return this.rest.slice();
  }

  /** The objects under `root` this skeleton's bones are called after, in its order; null where one is missing. */
  bind(root: Object3D): (Object3D | null)[] {
    return this.names.map((n) => (n === root.name ? root : root.getObjectByName(n)) ?? null);
  }

  /** Put a pose on bound objects. */
  write(pose: AnimPose, bones: readonly (Object3D | null)[]): void {
    for (let i = 0; i < this.size; i++) {
      const b = bones[i];
      if (!b) continue;
      const o = i * S;
      b.position.set(pose[o], pose[o + 1], pose[o + 2]);
      b.quaternion.set(pose[o + 3], pose[o + 4], pose[o + 5], pose[o + 6]);
    }
  }

  /** Read the pose bound objects are in. */
  read(bones: readonly (Object3D | null)[], out: AnimPose = this.pose()): AnimPose {
    for (let i = 0; i < this.size; i++) {
      const b = bones[i];
      if (!b) continue;
      b.position.toArray(out, i * S);
      b.quaternion.toArray(out, i * S + 3);
    }
    return out;
  }
}

/** `pose` toward `to`, `k` of the way, for the bones in `mask` (all without one). */
export function blendPose(pose: AnimPose, to: AnimPose, k: number, mask?: ArrayLike<number>): void {
  if (!(k > 0)) return;
  const n = mask ? mask.length : pose.length / S;
  for (let m = 0; m < n; m++) {
    const o = (mask ? mask[m] : m) * S;
    pose[o] += (to[o] - pose[o]) * k;
    pose[o + 1] += (to[o + 1] - pose[o + 1]) * k;
    pose[o + 2] += (to[o + 2] - pose[o + 2]) * k;
    quatNlerp(pose, o + 3, pose, o + 3, to, o + 3, k);
  }
}

const t4 = new Float64Array(4);
const u4 = new Float64Array(4);

/**
 * {@link blendPose} for a layer that stays on while both poses move. An arm held up is half a turn from one that hangs,
 * and the shorter way between them is now on one side and now on the other. `sides` keeps four numbers for each bone in
 * `mask`, so that the way stays where it was, also when it becomes a little the longer one.
 */
export function blendSided(pose: AnimPose, to: AnimPose, k: number, mask: ArrayLike<number>, sides: Float64Array): void {
  const between = k > 0 && k < 1;
  for (let m = 0; m < mask.length; m++) {
    const o = mask[m] * S, s = m * 4;
    quatMulInv(t4, 0, pose, o + 3, to, o + 3);
    const was = sides[s] * t4[0] + sides[s + 1] * t4[1] + sides[s + 2] * t4[2] + sides[s + 3] * t4[3];
    // Fully one or the other, both ways are the same and it may choose again.
    if ((between && was !== 0 ? was : t4[3]) < 0) for (let i = 0; i < 4; i++) t4[i] = -t4[i];
    for (let i = 0; i < 4; i++) sides[s + i] = t4[i];
    if (!(k > 0)) continue;
    for (let i = 0; i < 3; i++) pose[o + i] += (to[o + i] - pose[o + i]) * k;
    // Part of the turn by its angle: straight between the two would pass through nothing at half a turn.
    const l = Math.sqrt(t4[0] * t4[0] + t4[1] * t4[1] + t4[2] * t4[2]), half = Math.atan2(l, t4[3]) * k, f = l > 1e-9 ? Math.sin(half) / l : 0;
    u4[0] = t4[0] * f;
    u4[1] = t4[1] * f;
    u4[2] = t4[2] * f;
    u4[3] = Math.cos(half);
    quatMul(pose, o + 3, pose, o + 3, u4, 0);
    quatNormalize(pose, o + 3);
  }
}

/** What `pose` changes against `from`, `k` of it, on top of `out`: breathing over any stance, recoil over any aim. */
export function addPose(out: AnimPose, pose: AnimPose, from: AnimPose, k: number, mask?: ArrayLike<number>): void {
  if (!(k > 0)) return;
  const n = mask ? mask.length : out.length / S;
  for (let m = 0; m < n; m++) {
    const o = (mask ? mask[m] : m) * S;
    out[o] += (pose[o] - from[o]) * k;
    out[o + 1] += (pose[o + 1] - from[o + 1]) * k;
    out[o + 2] += (pose[o + 2] - from[o + 2]) * k;
    quatMulInv(t4, 0, from, o + 3, pose, o + 3);
    u4[0] = u4[1] = u4[2] = 0;
    u4[3] = 1;
    quatNlerp(t4, 0, u4, 0, t4, 0, k);
    quatMul(out, o + 3, out, o + 3, t4, 0);
    quatNormalize(out, o + 3);
  }
}

/** Where every bone of a pose is, measured from the character's root: what IK and physics work on. */
export class AnimModel {
  /** Seven numbers per bone, as in a pose, but none measured in a parent. */
  readonly at: Float64Array;

  constructor(readonly skeleton: AnimSkeleton) {
    this.at = new Float64Array(skeleton.size * S);
  }

  /** From a pose; `from` leaves the bones before it as they are. */
  update(pose: AnimPose, from = 0): void {
    for (let i = from; i < this.skeleton.size; i++) this.place(pose, i);
  }

  /** The bones in `list` only, parents first. */
  updateSome(pose: AnimPose, list: readonly number[]): void {
    for (let k = 0; k < list.length; k++) this.place(pose, list[k]);
  }

  private place(pose: AnimPose, i: number): void {
    const at = this.at, o = i * S, parent = this.skeleton.parents[i];
    if (parent < 0) {
      for (let k = 0; k < S; k++) at[o + k] = pose[o + k];
      return;
    }
    const p = parent * S;
    quatApply(at, o, at, p + 3, pose, o);
    at[o] += at[p];
    at[o + 1] += at[p + 1];
    at[o + 2] += at[p + 2];
    quatMul(at, o + 3, at, p + 3, pose, o + 3);
  }

  position(bone: number, out: Vector3): Vector3 {
    return out.fromArray(this.at as unknown as number[], bone * S);
  }

  rotation(bone: number, out: Quaternion): Quaternion {
    return out.fromArray(this.at as unknown as number[], bone * S + 3);
  }
}

/** Most a limb may swing on past where it was, rad, and a bone travel on, m: keeps a wild pose from overshooting. */
const SWING_ON = 0.3;
const DRIFT_ON = 0.12;
/** The most the curve below makes of a speed: at a third of the way. */
const CARRY = 4 / 27;
/** Numbers kept per bone: turn, its speed, place, its speed. */
const O = 12;

const a4 = new Float64Array(4);
const b4 = new Float64Array(4);
const c4 = new Float64Array(4);
const v3 = new Float64Array(3);

/** Limits a speed (three numbers) so that carrying it on for `T` seconds adds at most `most`. */
function limitCarry(d: Float64Array, i: number, T: number, most: number): void {
  const l = Math.sqrt(d[i] * d[i] + d[i + 1] * d[i + 1] + d[i + 2] * d[i + 2]) * T * CARRY;
  if (l <= most) return;
  const k = most / l;
  d[i] *= k;
  d[i + 1] *= k;
  d[i + 2] *= k;
}

/**
 * How a pose gets from one source to another without a jump. It keeps what the pose shown differs from the new
 * source, with the speed of that difference, and lets it die away over `seconds`. The new source plays from the
 * start, only one is ever evaluated, and it may be interrupted at any time by taking the difference again.
 */
export class AnimOffset {
  readonly data: Float64Array;
  seconds = 0;
  time = 0;

  constructor(private readonly bones: number) {
    this.data = new Float64Array(bones * O);
  }

  get active(): boolean {
    return this.time < this.seconds;
  }

  clear(): void {
    this.seconds = this.time = 0;
  }

  /**
   * `shown` is the pose on screen, `before` the one `h` seconds earlier (`h` 0: it stood still), `next` where the new
   * source starts and `after` where it is `h2` seconds later (0: it stands still).
   */
  take(shown: AnimPose, before: AnimPose, h: number, next: AnimPose, after: AnimPose, h2: number, seconds: number): void {
    this.time = 0;
    this.seconds = seconds;
    if (!(seconds > 0)) return this.clear();
    const d = this.data;
    for (let i = 0; i < this.bones; i++) {
      const p = i * S, q = p + 3, o = i * O;
      quatDiv(a4, 0, shown, q, next, q);
      quatToVector(d, o, a4, 0);
      d[o + 3] = d[o + 4] = d[o + 5] = 0;
      for (let k = 0; k < 3; k++) {
        d[o + 6 + k] = shown[p + k] - next[p + k];
        d[o + 9 + k] = (h > 0 ? (shown[p + k] - before[p + k]) / h : 0) - (h2 > 0 ? (after[p + k] - next[p + k]) / h2 : 0);
      }
      if (h > 0 || h2 > 0) {
        // Both sources one moment earlier; how the difference changed since is its speed.
        const step = h > 0 ? h : h2;
        b4.set(NONE);
        if (h2 > 0) {
          quatDiv(b4, 0, next, q, after, q);
          if (h2 !== step) scaleTurn(b4, step / h2);
        }
        quatMul(b4, 0, b4, 0, next, q);
        if (h > 0) quatDiv(c4, 0, before, q, b4, 0);
        else quatDiv(c4, 0, shown, q, b4, 0);
        quatToVector(v3, 0, c4, 0);
        // Near half a turn the same difference may be written the other way round.
        const a = Math.sqrt(v3[0] * v3[0] + v3[1] * v3[1] + v3[2] * v3[2]);
        const other = a > 2 && v3[0] * d[o] + v3[1] * d[o + 1] + v3[2] * d[o + 2] < 0 ? 1 - (2 * Math.PI) / a : 1;
        for (let k = 0; k < 3; k++) d[o + 3 + k] = (d[o + k] - v3[k] * other) / step;
      }
      limitCarry(d, o + 3, seconds, SWING_ON);
      limitCarry(d, o + 9, seconds, DRIFT_ON);
    }
  }

  advance(dt: number): void {
    if (this.time < this.seconds) this.time = Math.min(this.seconds, this.time + dt);
  }

  /** What is left of the difference, onto a pose of the new source. */
  apply(pose: AnimPose, mask?: ArrayLike<number>): void {
    if (this.time >= this.seconds) return;
    const t = this.time / this.seconds, r = 1 - t;
    const keep = r * r * (1 + 2 * t), carry = t * r * r * this.seconds;
    const d = this.data, n = mask ? mask.length : this.bones;
    for (let m = 0; m < n; m++) {
      const i = mask ? mask[m] : m, p = i * S, o = i * O;
      for (let k = 0; k < 3; k++) pose[p + k] += d[o + 6 + k] * keep + d[o + 9 + k] * carry;
      for (let k = 0; k < 3; k++) v3[k] = d[o + k] * keep + d[o + 3 + k] * carry;
      quatFromVector(a4, 0, v3, 0);
      quatMul(pose, p + 3, a4, 0, pose, p + 3);
      quatNormalize(pose, p + 3);
    }
  }
}

const NONE = new Float64Array([0, 0, 0, 1]);

function scaleTurn(q: Float64Array, k: number): void {
  quatToVector(v3, 0, q, 0);
  for (let i = 0; i < 3; i++) v3[i] *= k;
  quatFromVector(q, 0, v3, 0);
}
