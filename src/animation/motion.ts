/**
 * Clips made ready to play (`AnimLibrary`): evenly baked, with what the graph has to know about each: whether it goes
 * round, whether its steps keep time with others, how far it carries the character and what happens in it when.
 *
 * Built once for a skeleton and shared by everybody who has it. No renderer.
 */
import { AnimationClip, QuaternionKeyframeTrack, VectorKeyframeTrack, type KeyframeTrack } from 'three';
import { bakeTrack, evenKeys, type BakedTrack } from './bakedTrack';
import { ANIM_STRIDE, easeInOut, quatHeading, quatMulInv, quatNlerp, quatYaw, wrapAngle, type AnimPose, type AnimSkeleton } from './pose';

const S = ANIM_STRIDE;

export interface AnimMark {
  /** When, as a share of the clip, 0 … 1. */
  readonly at: number;
  readonly name: string;
}

export interface AnimMotionOptions {
  /** Goes round and round (default true). Otherwise it stops on its last pose. */
  loop?: boolean;
  /** Ground speed, m/s along +Z, that a clip walking on the spot was made for. The character is carried at it. */
  speed?: number;
  /**
   * The clip itself moves over the ground: take that path out of the pose and give it to the character. `path` takes
   * the place and the heading, `place` only the place, for somebody who falls or rolls.
   */
  travel?: 'path' | 'place';
  /** The bone that moves over the ground (default the first with a moving place). */
  travelBone?: string;
  /** Keeps time with the others in a blend, step for step (default: when it has a `speed` or `travel`). */
  steps?: boolean;
  /** How much faster than made (default 1). */
  rate?: number;
  /** Footfalls, a hand on a handle, a door that shuts. */
  marks?: readonly AnimMark[];
}

/** A place on the ground and a heading, relative to where the character stands: x to its left, z ahead. */
export interface AnimTravel {
  x: number;
  z: number;
  yaw: number;
}

/** `t` followed by `by`, which is measured from where `t` ends. */
export function addTravel(t: AnimTravel, x: number, z: number, yaw: number): void {
  const s = Math.sin(t.yaw), c = Math.cos(t.yaw);
  t.x += c * x + s * z;
  t.z += c * z - s * x;
  t.yaw += yaw;
}

export interface AnimMotion {
  readonly name: string;
  readonly duration: number;
  readonly loop: boolean;
  readonly steps: boolean;
  readonly rate: number;
  readonly speed: number;
  readonly marks: readonly AnimMark[];
  /** Per bone; null where the clip leaves it at rest. */
  readonly turns: readonly (BakedTrack | null)[];
  readonly places: readonly (BakedTrack | null)[];
  /** The path over the ground: x, z and heading from the start, per frame. */
  readonly path: BakedTrack | null;
}

/** All motions of one skeleton, by name. */
export class AnimLibrary {
  private readonly motions = new Map<string, AnimMotion>();

  constructor(readonly skeleton: AnimSkeleton, clips: readonly AnimationClip[] = [], options: Readonly<Record<string, AnimMotionOptions>> = {}) {
    for (const name of Object.keys(options)) if (!clips.some((c) => c.name === name)) throw new RangeError(`There is no clip called ${name}`);
    for (const clip of clips) this.add(clip, options[clip.name]);
  }

  /** Add or replace a clip. Tracks of bones the skeleton doesn't have are left out. */
  add(clip: AnimationClip, options: AnimMotionOptions = {}): this {
    this.motions.set(clip.name, bakeMotion(this.skeleton, clip, options));
    return this;
  }

  get(name: string): AnimMotion {
    const m = this.motions.get(name);
    if (!m) throw new RangeError(`There is no motion called ${name}`);
    return m;
  }

  has(name: string): boolean {
    return this.motions.has(name);
  }

  get names(): string[] {
    return [...this.motions.keys()];
  }
}

function bakeMotion(skeleton: AnimSkeleton, clip: AnimationClip, o: AnimMotionOptions): AnimMotion {
  const duration = clip.duration, rate = o.rate ?? 1, speed = o.speed ?? 0;
  if (!(duration > 0) || !Number.isFinite(duration)) throw new RangeError(`${clip.name} has no length`);
  if (!Number.isFinite(rate) || rate === 0 || !Number.isFinite(speed)) throw new RangeError(`${clip.name}: rate and speed must be numbers, and rate not 0`);
  const marks = (o.marks ?? []).map((m) => {
    if (!(m.at >= 0 && m.at <= 1) || !m.name) throw new RangeError(`${clip.name}: a mark needs a name and a time from 0 to 1`);
    // Where a round ends the next one begins: one place, called 1.
    return { at: m.at === 0 && (o.loop ?? true) ? 1 : m.at, name: m.name };
  });
  marks.sort((a, b) => a.at - b.at);
  const turns: (BakedTrack | null)[] = new Array(skeleton.size).fill(null);
  const places: (BakedTrack | null)[] = new Array(skeleton.size).fill(null);
  for (const t of clip.tracks) {
    const dot = t.name.lastIndexOf('.'), bone = skeleton.indexOf(t.name.slice(0, dot)), what = t.name.slice(dot + 1);
    if (bone < 0 || (what !== 'quaternion' && what !== 'position')) continue;
    if (t.values.some((v) => !Number.isFinite(v))) throw new RangeError(`${clip.name}: ${t.name} holds something that is not a number`);
    if (what === 'quaternion') turns[bone] = bakeTrack(evenly(t, duration), duration, 4);
    else places[bone] = bakeTrack(evenly(t, duration), duration, 3);
  }
  let path: BakedTrack | null = null;
  if (o.travel) {
    const bone = o.travelBone === undefined ? places.findIndex((p) => p && p.frames > 1) : skeleton.bone(o.travelBone);
    if (bone < 0 || !places[bone]) throw new RangeError(`${clip.name} has no bone that moves over the ground`);
    path = takeTravel(skeleton, bone, turns, places, duration, o.travel === 'path');
  }
  return { name: clip.name, duration, loop: o.loop ?? true, steps: o.steps ?? (speed !== 0 || path !== null), rate, speed, marks, turns, places, path };
}

/** Most frames a second worth keeping to have every key of a clip on one. */
const FINEST = 120;

/** The same track with evenly spaced keys on all of its own, if there is such a spacing: baking then loses none. */
function evenly(t: KeyframeTrack, duration: number): KeyframeTrack {
  // Already so: taking them one by one again gives the same keys, and took most of a library's time.
  if (evenKeys(t, duration)) return t;
  if (t.times.length < 3 || t.times[0] < 0 || t.times[t.times.length - 1] > duration + 1e-5) return t;
  for (let n = t.times.length - 1; n <= duration * FINEST; n++) {
    if (!t.times.every((k) => Math.abs((k / duration) * n - Math.round((k / duration) * n)) < 1e-3)) continue;
    const sampler = (t as unknown as { createInterpolant(): { evaluate(at: number): ArrayLike<number> } }).createInterpolant();
    const times = Array.from({ length: n + 1 }, (_, i) => (i / n) * duration), values = times.flatMap((k) => Array.from(sampler.evaluate(k)));
    return new (t.constructor as new (name: string, times: number[], values: number[]) => KeyframeTrack)(t.name, times, values);
  }
  return t;
}

/** Splits a bone's motion into a path over the ground and what is left of it above that path. */
function takeTravel(skeleton: AnimSkeleton, bone: number, turns: (BakedTrack | null)[], places: (BakedTrack | null)[], duration: number, heading: boolean): BakedTrack {
  for (let p = skeleton.parents[bone]; p >= 0; p = skeleton.parents[p]) {
    if (turns[p] || places[p] || Math.abs(skeleton.rest[p * S + 6]) < 1 - 1e-9) throw new RangeError(`${skeleton.names[bone]} hangs on a bone that is turned or moves: only the bone nearest the ground can carry the travel`);
  }
  const frames = Math.max(2, places[bone]!.frames, turns[bone]?.frames ?? 1);
  const step = duration / (frames - 1);
  const path = new Float32Array(frames * 3), place = new Float32Array(frames * 3), turn = new Float32Array(frames * 4);
  const at = new Float64Array(S), q = new Float64Array(4);
  // Where it stood and looked at the start stays in the pose, so that nothing moves by taking the path out.
  let startX = 0, startZ = 0, yaw = 0, last = 0;
  for (let f = 0; f < frames; f++) {
    clock[0] = f * step;
    sampleBone(skeleton, turns[bone], places[bone], bone, at, 0);
    const h = heading ? quatHeading(at, 3) : 0;
    if (f === 0) {
      startX = at[0];
      startZ = at[2];
    } else yaw += wrapAngle(h - last);
    last = h;
    const s = Math.sin(yaw), c = Math.cos(yaw);
    path[f * 3] = at[0] - (c * startX + s * startZ);
    path[f * 3 + 1] = at[2] - (c * startZ - s * startX);
    path[f * 3 + 2] = yaw;
    place[f * 3] = startX;
    place[f * 3 + 1] = at[1];
    place[f * 3 + 2] = startZ;
    quatYaw(q, 0, yaw);
    quatMulInv(q, 0, q, 0, at, 3);
    for (let k = 0; k < 4; k++) turn[f * 4 + k] = q[k];
  }
  turns[bone] = { dim: 4, frames, step, values: turn };
  places[bone] = { dim: 3, frames, step, values: place };
  return { dim: 3, frames, step, values: path };
}

/** The time `sampleBone` reads, s: a number handed over would be one more for the collector, for every bone. */
const clock = new Float64Array(1);

/** One bone at `clock`, into seven numbers. */
function sampleBone(skeleton: AnimSkeleton, turn: BakedTrack | null, place: BakedTrack | null, bone: number, out: Float64Array, o: number): void {
  const rest = skeleton.rest, r = bone * S, t = clock[0];
  if (place) {
    const v = place.values;
    let a = 0, f = 0;
    if (place.frames > 1) {
      const u = Math.max(0, t / place.step);
      a = Math.min(Math.floor(u), place.frames - 2);
      f = Math.min(1, u - a);
      a *= 3;
    }
    for (let k = 0; k < 3; k++) out[o + k] = f > 0 ? v[a + k] + (v[a + 3 + k] - v[a + k]) * f : v[a + k];
  } else for (let k = 0; k < 3; k++) out[o + k] = rest[r + k];
  if (turn) {
    const v = turn.values;
    let a = 0, f = 0;
    if (turn.frames > 1) {
      const u = Math.max(0, t / turn.step);
      a = Math.min(Math.floor(u), turn.frames - 2);
      f = Math.min(1, u - a);
      a *= 4;
    }
    quatNlerp(out, o + 3, v, a, v, f > 0 ? a + 4 : a, f);
  } else for (let k = 3; k < S; k++) out[o + k] = rest[r + k];
}

/** The pose of a motion at a share of its length, 0 … 1, for all bones or those in `mask`. */
export function sampleMotion(skeleton: AnimSkeleton, m: AnimMotion, share: number, out: AnimPose, mask?: ArrayLike<number>): void {
  clock[0] = Math.min(1, Math.max(0, share)) * m.duration;
  const n = mask ? mask.length : skeleton.size;
  for (let k = 0; k < n; k++) {
    const i = mask ? mask[k] : k;
    sampleBone(skeleton, m.turns[i], m.places[i], i, out, i * S);
  }
}

const from = { x: 0, z: 0, yaw: 0 };
const to = { x: 0, z: 0, yaw: 0 };

function pathAt(p: BakedTrack, share: number, out: AnimTravel): void {
  const u = Math.min(1, Math.max(0, share)) * (p.frames - 1);
  const a = Math.min(Math.floor(u), p.frames - 2), f = u - a, v = p.values, i = a * 3;
  out.x = v[i] + (v[i + 3] - v[i]) * f;
  out.z = v[i + 1] + (v[i + 4] - v[i + 1]) * f;
  out.yaw = v[i + 2] + (v[i + 5] - v[i + 2]) * f;
}

/** Adds the way from share `a` to share `b` of a path, seen from where `a` stands. */
function addPath(p: BakedTrack, a: number, b: number, out: AnimTravel): void {
  pathAt(p, a, from);
  pathAt(p, b, to);
  const s = Math.sin(from.yaw), c = Math.cos(from.yaw), dx = to.x - from.x, dz = to.z - from.z;
  addTravel(out, c * dx - s * dz, s * dx + c * dz, to.yaw - from.yaw);
}

/** How far a motion carries the character while it plays on from share `a` by `by` of its length (may be negative or over several rounds). */
export function travelOf(m: AnimMotion, a: number, by: number, out: AnimTravel): AnimTravel {
  out.x = out.z = out.yaw = 0;
  if (!m.path) {
    const go = m.loop ? by : Math.min(1, Math.max(0, a + by)) - a;
    out.z = m.speed * m.duration * go;
    return out;
  }
  const end = a + by;
  if (!m.loop) {
    addPath(m.path, a, Math.min(1, Math.max(0, end)), out);
    return out;
  }
  let at = a;
  if (by >= 0) {
    for (let round = Math.floor(end); round > 0; round--) {
      addPath(m.path, at, 1, out);
      at = 0;
    }
    addPath(m.path, at, end - Math.floor(end), out);
  } else {
    for (let round = Math.floor(end); round < 0; round++) {
      addPath(m.path, at, 0, out);
      at = 1;
    }
    addPath(m.path, at, end - Math.floor(end), out);
  }
  return out;
}

/** A clip out of poses, each held for a moment and eased into the next, or gone through on the way with `straight`: for motions made in code. */
export function clipOfPoses(skeleton: AnimSkeleton, name: string, keys: readonly { at: number; pose: AnimPose; straight?: boolean }[], fps = 30): AnimationClip {
  if (keys.length < 2 || keys.some((k, i) => k.pose.length !== skeleton.size * S || !(k.at >= 0) || (i > 0 && k.at <= keys[i - 1].at))) throw new RangeError(`${name} needs two poses or more, one after the other`);
  const start = keys[0].at, duration = keys[keys.length - 1].at - start, frames = Math.max(2, Math.ceil(duration * fps) + 1);
  const times = Array.from({ length: frames }, (_, f) => (f / (frames - 1)) * duration);
  const place = skeleton.names.map(() => [] as number[]), turn = skeleton.names.map(() => [] as number[]);
  const at = new Float64Array(4);
  let k = 0;
  for (const t of times) {
    while (k < keys.length - 2 && t + start >= keys[k + 1].at) k++;
    const a = keys[k], b = keys[k + 1], share = Math.min(1, Math.max(0, (t + start - a.at) / (b.at - a.at))), f = a.straight ? share : easeInOut(share);
    for (let i = 0; i < skeleton.size; i++) {
      const o = i * S;
      for (let c = 0; c < 3; c++) place[i].push(a.pose[o + c] + (b.pose[o + c] - a.pose[o + c]) * f);
      quatNlerp(at, 0, a.pose, o + 3, b.pose, o + 3, f);
      const q = turn[i], n = q.length;
      const flip = n > 0 && q[n - 4] * at[0] + q[n - 3] * at[1] + q[n - 2] * at[2] + q[n - 1] * at[3] < 0 ? -1 : 1;
      q.push(at[0] * flip, at[1] * flip, at[2] * flip, at[3] * flip);
    }
  }
  const tracks: KeyframeTrack[] = [];
  skeleton.names.forEach((bone, i) => {
    tracks.push(new VectorKeyframeTrack(`${bone}.position`, times, place[i]), new QuaternionKeyframeTrack(`${bone}.quaternion`, times, turn[i]));
  });
  return new AnimationClip(name, duration, tracks);
}
