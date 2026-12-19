import { AnimationMixer, Vector3, type AnimationClip, type Object3D } from 'three';
import { blendWeights, solveTwoBone } from './motion';

/** Owns a dedicated mixer. A shared cycle clock emits contacts at phase 0.5 and 1. */
export function locomotion(root: Object3D, clips: AnimationClip[], speeds: number[]) {
  if (
    clips.length !== speeds.length ||
    new Set(clips).size !== clips.length ||
    clips.some((c) => !Number.isFinite(c.duration) || c.duration <= 0)
  )
    throw Error('Invalid locomotion clips');
  const axis = speeds.slice();
  blendWeights(axis, 0);
  const mixer = new AnimationMixer(root);
  const actions = clips.map((c) => mixer.clipAction(c).play());
  let cycles = 0;
  return {
    step(speed: number, dt: number) {
      if (!Number.isFinite(dt) || dt < 0) throw RangeError('Invalid time');
      const weights = blendWeights(axis, speed);
      const frequency = actions.reduce((f, a, i) => f + weights[i] / a.getClip().duration, 0);
      const previous = Math.floor(cycles * 2 + 1e-9);
      const next = cycles + frequency * dt;
      const boundary = Math.floor(next * 2 + 1e-9);
      if (!Number.isSafeInteger(boundary) || boundary - previous > 1024) throw RangeError('Invalid cycle advance');
      cycles = next;
      const phase = cycles % 1;
      actions.forEach((action, i) => {
        action.time = phase * action.getClip().duration;
        action.setEffectiveWeight(weights[i]);
      });
      mixer.update(0);
      return Array.from({ length: boundary - previous }, (_, i) => ((previous + i) % 2 === 0 ? 'left' : 'right'));
    },
    dispose() {
      mixer.stopAllAction();
      mixer.uncacheRoot(root);
    },
  };
}

/** World-space position pass after clip sampling. Relinquish the lock on physics handoff. */
export class FootLock {
  private anchor?: Vector3;
  private bend?: Vector3;
  sample(
    owner: 'animation' | 'physics',
    planted: boolean,
    hip: Vector3,
    foot: Vector3,
    pole: Vector3,
    upper: number,
    lower: number,
  ) {
    if (owner === 'physics' || !planted) {
      this.anchor = this.bend = undefined;
      return null;
    }
    this.anchor ??= foot.clone();
    const axis = this.anchor.clone().sub(hip).normalize();
    const projected = pole.clone().sub(hip);
    projected.addScaledVector(axis, -projected.dot(axis));
    if (this.bend) {
      if (projected.lengthSq() < 1e-8) projected.copy(this.bend);
      else if (projected.dot(this.bend) < 0) projected.negate();
    }
    const pose = solveTwoBone(hip, this.anchor, hip.clone().add(projected), upper, lower);
    const bend = pose.joint.clone().sub(hip);
    bend.addScaledVector(axis, -bend.dot(axis));
    if (bend.lengthSq() > 1e-8) this.bend = bend.normalize();
    return pose;
  }
}
