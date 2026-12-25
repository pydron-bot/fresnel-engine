/**
 * Bending a finished pose to the world (`AnimLimb`, `AnimGaze`): a hand on a handle, a foot on its step, eyes on
 * somebody. Everything is measured from the character's root, as {@link AnimModel} has it, and changes the pose in
 * place. The same sums as the humanoid's `solveTwoBone`, on numbers and without garbage.
 */
import { AnimModel, ANIM_STRIDE, quatApply, quatFromVector, quatMul, quatMulInv, quatNormalize, wrapAngle, type AnimPose, type AnimSkeleton } from './pose';

const S = ANIM_STRIDE;
const q4 = new Float64Array(4);
const r4 = new Float64Array(4);
const v3 = new Float64Array(3);
const toMid = new Float64Array(3);
const toEnd = new Float64Array(3);

/** Two directions for `turnBetween`. */
const ways = new Float64Array(6);

/** o = the shortest turn that brings the first of `ways` to the second (any lengths). */
function turnBetween(o: Float64Array): void {
  const ax = ways[0], ay = ways[1], az = ways[2], bx = ways[3], by = ways[4], bz = ways[5];
  const l = Math.sqrt((ax * ax + ay * ay + az * az) * (bx * bx + by * by + bz * bz));
  const w = l + ax * bx + ay * by + az * bz;
  if (w < 1e-9 * l || l < 1e-18) {
    // Opposite ways: half a turn about anything across.
    const none = l < 1e-18, side = !none && Math.abs(ax) > Math.abs(az);
    o[0] = side ? -ay : 0;
    o[1] = side ? ax : none ? 0 : -az;
    o[2] = side || none ? 0 : ay;
    o[3] = none ? 1 : 0;
  } else {
    o[0] = ay * bz - az * by;
    o[1] = az * bx - ax * bz;
    o[2] = ax * by - ay * bx;
    o[3] = w;
  }
  quatNormalize(o, 0);
}

/** Turn a bone by `q`, given in the root's axes, and put its new local turn into the pose. */
export function turnBone(skeleton: AnimSkeleton, pose: AnimPose, model: AnimModel, bone: number, q: Float64Array): void {
  const m = model.at, o = bone * S + 3, parent = skeleton.parents[bone];
  quatMul(m, o, q, 0, m, o);
  quatNormalize(m, o);
  if (parent < 0) for (let k = 0; k < 4; k++) pose[o + k] = m[o + k];
  else quatMulInv(pose, o, m, parent * S + 3, m, o);
}

/** An arm or a leg: three bones in a row, `end` at the tip. */
export class AnimLimb {
  readonly upper: number;
  readonly mid: number;
  readonly end: number;
  /** Length with the joint stretched, m. */
  readonly length: number;
  private readonly belowUpper: number[];
  private readonly belowMid: number[];
  private readonly belowEnd: number[];
  /** The way the middle joint bends, in the first bone's axes: as in the rest pose, or ahead for a limb that is straight there. */
  private readonly front = new Float64Array([0, 0, 1]);

  constructor(private readonly skeleton: AnimSkeleton, upper: string, mid: string, end: string) {
    this.upper = skeleton.bone(upper);
    this.mid = skeleton.bone(mid);
    this.end = skeleton.bone(end);
    if (skeleton.parents[this.mid] !== this.upper || skeleton.parents[this.end] !== this.mid) throw new RangeError(`${upper}, ${mid} and ${end} don't hang on each other`);
    this.belowUpper = skeleton.under(this.upper).slice(1);
    this.belowMid = skeleton.under(this.mid).slice(1);
    this.belowEnd = skeleton.under(this.end).slice(1);
    const r = skeleton.rest, of = (i: number): number => Math.hypot(r[i * S], r[i * S + 1], r[i * S + 2]);
    this.length = of(this.mid) + of(this.end);
    const rest = new AnimModel(skeleton);
    rest.update(r);
    if (this.off(rest, v3) > 0.02 * this.length) this.front.set(v3);
    r4.set([0, 0, 0, 1]);
    quatMulInv(r4, 0, rest.at, this.upper * S + 3, r4, 0);
    quatApply(this.front, 0, r4, 0, this.front, 0);
  }

  /** How far the middle joint is off the line from the first to the last, m, and which way. */
  private off(model: AnimModel, out: Float64Array): number {
    const m = model.at, a = this.upper * S, b = this.mid * S, c = this.end * S;
    let x = m[c] - m[a], y = m[c + 1] - m[a + 1], z = m[c + 2] - m[a + 2];
    const l = Math.sqrt(x * x + y * y + z * z) || 1;
    x /= l;
    y /= l;
    z /= l;
    const bx = m[b] - m[a], by = m[b + 1] - m[a + 1], bz = m[b + 2] - m[a + 2], along = bx * x + by * y + bz * z;
    out[0] = bx - x * along;
    out[1] = by - y * along;
    out[2] = bz - z * along;
    return Math.sqrt(out[0] * out[0] + out[1] * out[1] + out[2] * out[2]);
  }

  /**
   * The way a knee points now. It bends one way only: a leg that is straight, or that a change of motion has bent a
   * little backwards, keeps it in front instead of throwing it from one side to the other.
   */
  hinge(model: AnimModel, out: Float64Array): void {
    this.off(model, out);
    quatApply(v3, 0, model.at, this.upper * S + 3, this.front, 0);
    const back = Math.min(0, out[0] * v3[0] + out[1] * v3[1] + out[2] * v3[2]), add = 0.03 * this.length - back;
    for (let k = 0; k < 3; k++) out[k] += v3[k] * add;
  }

  /** The way the middle joint points now, and more and more `straight` the nearer the limb is to that. */
  bend(model: AnimModel, straight: ArrayLike<number>, out: Float64Array): void {
    const h = this.off(model, out), add = 0.02 * this.length * Math.exp(-h / (0.02 * this.length));
    for (let k = 0; k < 3; k++) out[k] = (out[k] + straight[k] * add) / (h + add);
  }

  /** The last share of its length over which the limb slows down instead of snapping straight. */
  soft = 0;

  /**
   * Bring the tip to the place at `goal[at]`, or as near as it reaches, with the middle joint toward `pole`. The tip
   * keeps its turn in the root's axes, or with `turn` takes the one at `goal[at + 3]`. Returns the metres it falls short.
   */
  solve(pose: AnimPose, model: AnimModel, goal: Float64Array, at: number, pole: ArrayLike<number>, turn = false): number {
    const sk = this.skeleton, m = model.at, a = this.upper * S, b = this.mid * S, c = this.end * S;
    for (let k = 0; k < 4; k++) r4[k] = turn ? goal[at + 3 + k] : m[c + 3 + k];
    const l1 = Math.sqrt(pose[b] ** 2 + pose[b + 1] ** 2 + pose[b + 2] ** 2), l2 = Math.sqrt(pose[c] ** 2 + pose[c + 1] ** 2 + pose[c + 2] ** 2);
    let nx = goal[at] - m[a], ny = goal[at + 1] - m[a + 1], nz = goal[at + 2] - m[a + 2];
    const want = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (want < 1e-6) {
      nx = 0;
      ny = -1;
      nz = 0;
    } else {
      nx /= want;
      ny /= want;
      nz /= want;
    }
    const most = (l1 + l2) * 0.9995, ease = most * this.soft, from = most - ease;
    const near = ease > 0 && want > from ? from + ease * (1 - Math.exp((from - want) / ease)) : want;
    const d = Math.min(most, Math.max(Math.abs(l1 - l2) + 1e-3, near));
    const cos = Math.min(1, Math.max(-1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))), sin = Math.sqrt(1 - cos * cos);
    const dot = pole[0] * nx + pole[1] * ny + pole[2] * nz;
    let px = pole[0] - nx * dot, py = pole[1] - ny * dot, pz = pole[2] - nz * dot;
    let pl = Math.sqrt(px * px + py * py + pz * pz);
    if (pl < 1e-6) {
      // Straight at the pole: ahead, or up when the limb itself points ahead.
      const up = Math.abs(nz) > 0.9, k = up ? ny : nz;
      px = -nx * k;
      py = (up ? 1 : 0) - ny * k;
      pz = (up ? 0 : 1) - nz * k;
      pl = Math.sqrt(px * px + py * py + pz * pz);
    }
    const k = (l1 * sin) / pl;
    toMid[0] = nx * l1 * cos + px * k;
    toMid[1] = ny * l1 * cos + py * k;
    toMid[2] = nz * l1 * cos + pz * k;
    toEnd[0] = m[a] + nx * d;
    toEnd[1] = m[a + 1] + ny * d;
    toEnd[2] = m[a + 2] + nz * d;
    for (let i = 0; i < 3; i++) {
      ways[i] = m[b + i] - m[a + i];
      ways[3 + i] = toMid[i];
    }
    turnBetween(q4);
    turnBone(sk, pose, model, this.upper, q4);
    model.updateSome(pose, this.belowUpper);
    for (let i = 0; i < 3; i++) {
      ways[i] = m[c + i] - m[b + i];
      ways[3 + i] = toEnd[i] - m[b + i];
    }
    turnBetween(q4);
    turnBone(sk, pose, model, this.mid, q4);
    model.updateSome(pose, this.belowMid);
    for (let i = 0; i < 4; i++) m[c + 3 + i] = r4[i];
    quatNormalize(m, c + 3);
    quatMulInv(pose, c + 3, m, b + 3, m, c + 3);
    model.updateSome(pose, this.belowEnd);
    return Math.max(0, want - d);
  }
}

/** Turns a chain of bones, such as chest, neck and head, toward something. */
export class AnimGaze {
  private readonly bones: number[];
  /** Per bone, what hangs on it. */
  private readonly below: number[][];
  private readonly ahead = new Float64Array(3);

  /** `shares`: how much of the turn each bone does; together 1. */
  constructor(private readonly skeleton: AnimSkeleton, bones: readonly string[], private readonly shares: readonly number[], private readonly most = { yaw: 1.2, pitch: 0.6 }) {
    this.bones = bones.map((b) => skeleton.bone(b));
    this.below = this.bones.map((b) => skeleton.under(b).slice(1));
    const rest = new AnimModel(skeleton);
    rest.update(skeleton.rest);
    r4.set([0, 0, 0, 1]);
    quatMulInv(r4, 0, rest.at, this.bones[this.bones.length - 1] * S + 3, r4, 0);
    quatApply(this.ahead, 0, r4, 0, [0, 0, 1], 0);
  }

  /** The turn, to the left and down, from where the last bone looks to a point, within the limits. */
  toward(model: AnimModel, at: ArrayLike<number>, out: Float64Array): void {
    const m = model.at, o = this.bones[this.bones.length - 1] * S;
    quatApply(v3, 0, m, o + 3, this.ahead, 0);
    const dx = at[0] - m[o], dy = at[1] - m[o + 1], dz = at[2] - m[o + 2];
    out[0] = clamp(wrapAngle(Math.atan2(dx, dz) - Math.atan2(v3[0], v3[2])), this.most.yaw);
    out[1] = clamp(Math.atan2(-dy, Math.sqrt(dx * dx + dz * dz)) - Math.atan2(-v3[1], Math.sqrt(v3[0] * v3[0] + v3[2] * v3[2])), this.most.pitch);
  }

  turn(pose: AnimPose, model: AnimModel, by: ArrayLike<number>): void {
    const yaw = by[0], pitch = by[1];
    const m = model.at, last = this.bones[this.bones.length - 1] * S;
    quatApply(v3, 0, m, last + 3, this.ahead, 0);
    // Nod about the axis across the way it will look.
    const h = Math.atan2(v3[0], v3[2]) + yaw, ax = Math.cos(h), az = -Math.sin(h);
    for (let i = 0; i < this.bones.length; i++) {
      const s = this.shares[i];
      toMid[0] = toMid[2] = toEnd[1] = 0;
      toMid[1] = yaw * s;
      toEnd[0] = ax * pitch * s;
      toEnd[2] = az * pitch * s;
      quatFromVector(q4, 0, toMid, 0);
      quatFromVector(r4, 0, toEnd, 0);
      quatMul(q4, 0, r4, 0, q4, 0);
      turnBone(this.skeleton, pose, model, this.bones[i], q4);
      model.updateSome(pose, this.below[i]);
    }
  }
}

const clamp = (v: number, most: number): number => Math.min(most, Math.max(-most, v));
