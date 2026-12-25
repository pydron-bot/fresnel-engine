/**
 * Motions of one skeleton for another (`retargetClip`): a captured walk for a person of any build, a bought clip for
 * the engine's own people. Done once, when loading; the result is an ordinary clip.
 *
 * What is carried over is how far each bone has turned from its rest pose, in the character's axes, so the two may
 * have other bones, rolls and rest poses (arms out or hanging). The hips' path is scaled to the leg length, and the
 * feet are put where the source has them, so that they stand still on the ground when they did there. Both must stand
 * upright on Y and face +Z.
 */
import { AnimationClip, QuaternionKeyframeTrack, VectorKeyframeTrack, type KeyframeTrack } from 'three';
import { HUMANOID_LIMBS } from '../assets/humanoid/pose';
import type { HumanoidBone } from '../assets/humanoid/rig';
import { BODY_BONE, mapBvhBones } from '../physics/bvhRetarget';
import { BAKE_FPS } from './bakedTrack';
import { AnimLimb } from './ik';
import { AnimLibrary, sampleMotion } from './motion';
import { AnimModel, ANIM_STRIDE, quatDiv, quatMul, quatMulInv, quatNormalize, type AnimSkeleton } from './pose';

const S = ANIM_STRIDE;

/** The target's bone → the source's. */
export type AnimBoneMap = Readonly<Record<string, string>>;

export interface RetargetOptions {
  /** Default: {@link humanoidBoneMap} of the source, for the engine's standard person. */
  bones?: AnimBoneMap;
  /** The bone that carries the body's place (default `hips`). */
  hips?: string;
  /** Limbs to straighten between other rest poses, from the body out (default the standard person's). */
  limbs?: readonly (readonly [string, string, string])[];
  /** Those of the limbs whose tip stays on its spot (default the standard person's legs). */
  feet?: readonly (readonly [string, string, string])[];
  name?: string;
  fps?: number;
}

/** Which bones of a skeleton are the standard person's, by the names common tools give them. */
export function humanoidBoneMap(source: AnimSkeleton): Record<string, string> {
  const out: Record<string, string> = {};
  mapBvhBones(source.names, source.parents).forEach((bone, body) => {
    const ours: HumanoidBone | null = BODY_BONE[body];
    if (ours && bone >= 0) out[ours] = source.names[bone];
  });
  return out;
}

const q = new Float64Array(4);
const arc = new Float64Array(4);

export function retargetClip(source: AnimSkeleton, clip: AnimationClip, target: AnimSkeleton, options: RetargetOptions = {}): AnimationClip {
  const map = options.bones ?? humanoidBoneMap(source), hipsName = options.hips ?? 'hips';
  const from = new Int16Array(target.size).fill(-1);
  for (const [ours, theirs] of Object.entries(map)) from[target.bone(ours)] = source.bone(theirs);
  const hips = target.bone(hipsName);
  if (from[hips] < 0) throw new RangeError(`Nothing in the source is the ${hipsName}`);
  const known = (l: readonly string[]): boolean => l.every((b) => target.indexOf(b) >= 0 && from[target.indexOf(b)] >= 0);
  const limbs = (options.limbs ?? Object.values(HUMANOID_LIMBS)).filter(known);
  const feet = (options.feet ?? [HUMANOID_LIMBS.legL, HUMANOID_LIMBS.legR]).filter(known).map((l) => new AnimLimb(target, ...(l as [string, string, string])));

  const theirRest = new AnimModel(source), ourRest = new AnimModel(target);
  theirRest.update(source.rest);
  ourRest.update(target.rest);
  const their = theirRest.at, our = ourRest.at;
  const floor = lowest(theirRest), height = our[hips * S + 1] - lowest(ourRest), theirs = their[from[hips] * S + 1] - floor;
  if (!(height > 0) || !(theirs > 0)) throw new RangeError('Both skeletons must stand upright on Y in their rest poses');
  const scale = height / theirs;
  // A rest pose may hang anywhere, as in BVH files, but a motion plays on the ground at 0.
  for (let i = 0; i < source.size; i++) their[i * S + 1] -= floor;

  // Per bone: from the source's turn to ours, with the limb laid along the source's in the rest pose first.
  const align = new Float64Array(target.size * 4);
  for (let i = 0; i < target.size; i++) {
    align[i * 4 + 3] = 1;
    const l = limbs.find((x) => x.includes(target.names[i]));
    if (l) {
      // The tip goes on in the line of the bone before it.
      const at = Math.min(1, l.indexOf(target.names[i]));
      const a = target.bone(l[at]), b = target.bone(l[at + 1]);
      between(arc, our, a, b, their, from[a], from[b]);
      const foot = l.indexOf(target.names[i]) === 2 && feet.some((f) => f.end === i);
      if (!foot) align.set(arc, i * 4);
    }
    quatMul(align, i * 4, align, i * 4, our, i * S + 3);
    if (from[i] >= 0) {
      q.set([0, 0, 0, 1]);
      quatDiv(q, 0, q, 0, their, from[i] * S + 3);
      quatMul(align, i * 4, q, 0, align, i * 4);
    }
  }

  const motion = new AnimLibrary(source, [clip]).get(clip.name);
  const frames = Math.max(2, Math.ceil(clip.duration * (options.fps ?? BAKE_FPS)) + 1);
  const pose = target.pose(), model = new AnimModel(target), theirPose = source.pose(), theirModel = new AnimModel(source);
  const times: number[] = [], place: number[] = [], turns = target.names.map(() => [] as number[]);
  const pole = new Float64Array(3), goal = new Float64Array(3);
  for (let f = 0; f < frames; f++) {
    times.push((f / (frames - 1)) * clip.duration);
    sampleMotion(source, motion, f / (frames - 1), theirPose);
    theirModel.update(theirPose);
    const t = theirModel.at, m = model.at;
    for (let i = 0; i < target.size; i++) {
      const o = i * S, p = target.parents[i] * S;
      for (let k = 0; k < S; k++) pose[o + k] = target.rest[o + k];
      if (from[i] >= 0) {
        quatMul(q, 0, t, from[i] * S + 3, align, i * 4);
        if (p >= 0) quatMulInv(pose, o + 3, m, p + 3, q, 0);
        else for (let k = 0; k < 4; k++) pose[o + 3 + k] = q[k];
        quatNormalize(pose, o + 3);
      }
      if (i === hips) {
        // Its place in the character's axes, then in its parent's.
        model.updateSome(pose, [i]);
        for (let k = 0; k < 3; k++) pole[k] = our[o + k] + (t[from[i] * S + k] - their[from[i] * S + k]) * scale - m[o + k];
        if (p >= 0) {
          q.set([-m[p + 3], -m[p + 4], -m[p + 5], m[p + 6]]);
          turnVector(pole, q);
        }
        for (let k = 0; k < 3; k++) pose[o + k] += pole[k];
      }
      model.updateSome(pose, [i]);
    }
    for (const l of feet) {
      const e = l.end * S, s = from[l.end] * S;
      if (!l.bend(model, pole)) pole.set([0, 0, 1]);
      for (let k = 0; k < 3; k++) goal[k] = our[e + k] + (t[s + k] - their[s + k]) * scale;
      l.solve(pose, model, goal, 0, pole);
    }
    for (let k = 0; k < 3; k++) place.push(pose[hips * S + k]);
    for (let i = 0; i < target.size; i++) {
      const o = i * S + 3, to = turns[i], n = to.length;
      const flip = n && to[n - 4] * pose[o] + to[n - 3] * pose[o + 1] + to[n - 2] * pose[o + 2] + to[n - 1] * pose[o + 3] < 0 ? -1 : 1;
      to.push(pose[o] * flip, pose[o + 1] * flip, pose[o + 2] * flip, pose[o + 3] * flip);
    }
  }
  const tracks: KeyframeTrack[] = [new VectorKeyframeTrack(`${hipsName}.position`, times, place)];
  for (let i = 0; i < target.size; i++) if (from[i] >= 0) tracks.push(new QuaternionKeyframeTrack(`${target.names[i]}.quaternion`, times, turns[i]));
  return new AnimationClip(options.name ?? clip.name, clip.duration, tracks);
}

function lowest(m: AnimModel): number {
  let y = Infinity;
  for (let i = 0; i < m.skeleton.size; i++) y = Math.min(y, m.at[i * S + 1]);
  return y;
}

function turnVector(v: Float64Array, r: Float64Array): void {
  const [x, y, z] = v, tx = 2 * (r[1] * z - r[2] * y), ty = 2 * (r[2] * x - r[0] * z), tz = 2 * (r[0] * y - r[1] * x);
  v[0] = x + r[3] * tx + r[1] * tz - r[2] * ty;
  v[1] = y + r[3] * ty + r[2] * tx - r[0] * tz;
  v[2] = z + r[3] * tz + r[0] * ty - r[1] * tx;
}

/** The shortest turn from the way a → b points in one rest pose to the way c → d points in the other. */
function between(o: Float64Array, p: Float64Array, a: number, b: number, r: Float64Array, c: number, d: number): void {
  const u = [0, 1, 2].map((k) => p[b * S + k] - p[a * S + k]), v = [0, 1, 2].map((k) => r[d * S + k] - r[c * S + k]);
  const l = Math.hypot(...u) * Math.hypot(...v), dot = u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  if (!(l > 1e-12)) return void o.set([0, 0, 0, 1]);
  if (dot < -0.999999 * l) return void o.set(Math.abs(u[0]) > Math.abs(u[2]) ? [-u[1], u[0], 0, 0] : [0, -u[2], u[1], 0]), quatNormalize(o, 0);
  o.set([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0], l + dot]);
  quatNormalize(o, 0);
}
