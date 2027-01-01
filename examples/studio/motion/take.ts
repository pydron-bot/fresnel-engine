import { AnimationClip, Quaternion, QuaternionKeyframeTrack, Vector3, VectorKeyframeTrack } from 'three';
import { ANIM_STRIDE, blendPose, type AnimPose } from '../../../src/animation';
import {
  HUMANOID_LIMBS,
  HumanoidPoser,
  setWorldQuat,
  solveTwoBone,
  type HumanoidLimb,
} from '../../../src/assets/humanoid';
import { dims, skeleton } from './document';

export interface Take {
  name: string;
  fps: number;
  poses: AnimPose[];
}
export interface Pin {
  limb: HumanoidLimb;
  from: number;
  to: number;
}
export interface Cut {
  first: number;
  last: number;
  speed: number;
  fadeIn: number;
  fadeOut: number;
  pins: Pin[];
}
export function whole(take: Take): Cut {
  return { first: 0, last: take.poses.length - 1, speed: 1, fadeIn: 0, fadeOut: 0, pins: [] };
}

// Anchors belong to the input timeline. Trimming the beginning of a planted interval
// must not move the contact. A pin wins over the easing to an upright stance.
export function cutTake(take: Take, edit: Cut) {
  const { first, last, speed, fadeIn, fadeOut, pins } = edit;
  const frame = (i: number) => Number.isInteger(i) && i >= 0 && i < take.poses.length;
  if (!frame(first) || !frame(last) || last <= first) throw Error('End after the first frame.');
  if (!(speed >= 0.25 && speed <= 4)) throw Error('Choose a speed from 0.25 to 4.');
  const fps = take.fps * speed;
  const duration = (last - first) / fps;
  if (duration > 120) throw Error('Cut this motion to two minutes or less.');
  if (!(fadeIn >= 0 && fadeOut >= 0 && fadeIn + fadeOut <= duration + 1e-7))
    throw Error('Keep the two blends within the length of the cut.');
  const { rig } = new HumanoidPoser(dims);
  const bones = skeleton.bind(rig.root);
  const anchors = pins.map(({ limb, from, to }, i) => {
    if (!Object.hasOwn(HUMANOID_LIMBS, limb) || !frame(from) || !frame(to) || from >= to)
      throw Error('Pin a hand or foot between two different frames.');
    if (pins.slice(0, i).some((p) => p.limb === limb && p.to >= from && p.from <= to))
      throw Error('Two pins cannot hold the same limb at once.');
    skeleton.write(take.poses[from], bones);
    const [upper, middle, tip] = HUMANOID_LIMBS[limb].map((name) => rig.bones[name]);
    const position = tip.getWorldPosition(new Vector3());
    const rotation = tip.getWorldQuaternion(new Quaternion());
    return { from, to, position, rotation, upper, middle, tip, arm: limb.startsWith('arm') };
  });
  const ease = (t: number) => (t >= 1 ? 1 : t * t * (3 - 2 * t));
  const poses: AnimPose[] = [];
  const misses: number[] = [];
  for (let i = first; i <= last; i++) {
    const pose = take.poses[i].slice();
    const weight = Math.min(fadeIn ? (i - first) / fps / fadeIn : 1, fadeOut ? (last - i) / fps / fadeOut : 1);
    if (weight < 1) {
      // Stand on the same spot instead of sliding back to the scene origin.
      const rest = skeleton.rest.slice();
      for (const name of ['root', 'hips']) {
        const j = skeleton.indexOf(name) * ANIM_STRIDE;
        rest[j] = pose[j];
        rest[j + 2] = pose[j + 2];
      }
      blendPose(pose, rest, 1 - ease(weight));
    }
    let miss = 0;
    if (anchors.length) {
      skeleton.write(pose, bones);
      for (const { from, to, position, rotation, upper, middle, tip, arm } of anchors) {
        if (i < from || i > to) continue;
        const origin = upper.getWorldPosition(new Vector3());
        const axis = tip.getWorldPosition(new Vector3()).sub(origin).normalize();
        const pole = middle.getWorldPosition(new Vector3()).sub(origin);
        pole.addScaledVector(axis, -pole.dot(axis));
        if (pole.lengthSq() < 1e-7) pole.set(0, 0, arm ? -1 : 1);
        solveTwoBone(upper, middle, tip, position, pole.normalize());
        setWorldQuat(tip, rotation);
        miss = Math.max(miss, position.distanceTo(tip.getWorldPosition(new Vector3())));
      }
      skeleton.read(bones, pose);
    }
    poses.push(pose);
    misses.push(miss);
  }
  return { name: take.name, fps, poses, misses, duration };
}

/** Ordinary Studio tracks only. No footage, source file names or editing history go in the project. */
export function bakeTake(take: Take, name: string) {
  const times = take.poses.map((_, i) => i / take.fps);
  const tracks = [];
  for (const [bone, key] of skeleton.names.entries()) {
    const offset = ANIM_STRIDE * bone;
    const positions: number[] = [],
      rotations: number[] = [];
    let moved = false;
    const q = new Quaternion(),
      prev = new Quaternion();
    for (const pose of take.poses) {
      for (let k = offset; k < offset + 3; k++) {
        positions.push(pose[k]);
        if (Math.abs(pose[k] - skeleton.rest[k]) > 1e-7) moved = true;
      }
      q.fromArray(pose, offset + 3).normalize();
      const sign = prev.dot(q) < 0 ? -1 : 1;
      rotations.push(sign * q.x, sign * q.y, sign * q.z, sign * q.w);
      prev.fromArray(rotations, rotations.length - 4);
    }
    if (moved) tracks.push(new VectorKeyframeTrack(key + '.position', times, positions));
    tracks.push(new QuaternionKeyframeTrack(key + '.quaternion', times, rotations));
  }
  return AnimationClip.toJSON(new AnimationClip(name, times.at(-1), tracks));
}
