import { MathUtils, Quaternion, Vector3, type Object3D, type Vector3Like } from 'three';
import { setWorldQuat, solveTwoBone } from '../../assets/humanoid/pose';
import type { HumanoidRig } from '../../assets/humanoid/rig';

/**
 * Layer a world-space hand contact over the sampled pose of a unit-scale humanoid.
 * Pass the contact offset in hand-local metres, e.g. the pad of a finger or a tool tip.
 * Restore the layer before sampling the next animation frame, including physics handoffs.
 */
export function createReachLayer(rig: HumanoidRig, side: 'L' | 'R', contact: Vector3Like) {
  const b = rig.bones;
  const arm = b[`upperArm${side}`],
    elbow = b[`lowerArm${side}`],
    hand = b[`hand${side}`];
  const mask = [b.spine, b.chest, b.head, arm, elbow, hand];
  const pose = mask.map(() => new Quaternion());
  const local = new Vector3().copy(contact),
    wrist = new Vector3(),
    pole = new Vector3(),
    direction = new Vector3(),
    facing = new Quaternion();
  if (![local.x, local.y, local.z].every(Number.isFinite)) throw RangeError('Invalid hand contact');
  let active = false;

  function restore() {
    if (!active) return;
    for (let i = 0; i < mask.length; i++) mask[i].quaternion.copy(pose[i]);
    active = false;
  }

  // Positive yaw looks left. Head pitch is positive when looking down.
  function aim(bone: Object3D, target: Vector3, yaw: number, pitch: number, amount: number) {
    bone.worldToLocal(direction.copy(target));
    const a = Math.atan2(direction.x, direction.z);
    const e = Math.atan2(-direction.y, Math.hypot(direction.x, direction.z));
    bone.rotateY(amount * MathUtils.clamp(a, -yaw, yaw));
    bone.rotateX(amount * MathUtils.clamp(e, -pitch, pitch));
  }

  return {
    restore,
    /** Blend once after clip sampling. Returns actual contact error in metres, including reach limits. */
    apply(target: Vector3, orientation: Quaternion, weight: number, attention = weight) {
      if (
        ![target.x, target.y, target.z, weight, attention].every(Number.isFinite) ||
        Math.abs(orientation.lengthSq() - 1) > 1e-4 ||
        !Number.isFinite(orientation.lengthSq())
      )
        throw RangeError('Expected finite reach parameters and a unit hand rotation');
      restore();
      const w = MathUtils.clamp(weight, 0, 1),
        gaze = MathUtils.clamp(attention, 0, 1);
      if (w || gaze) {
        for (let i = 0; i < mask.length; i++) pose[i].copy(mask[i].quaternion);
        active = true;
        // Bring the reaching shoulder forward. Keep gaze independent so it can precede arm motion.
        b.spine.rotateX(0.064 * w);
        b.chest.rotateY((side === 'R' ? 1 : -1) * 0.11 * w);
        aim(b.head, target, 0.81, 0.55, gaze * 0.87);
        if (w) {
          wrist.copy(local).applyQuaternion(orientation).negate().add(target);
          rig.root.getWorldQuaternion(facing);
          pole.set(side === 'R' ? -0.58 : 0.58, -1, -0.29).applyQuaternion(facing);
          solveTwoBone(arm, elbow, hand, wrist, pole);
          setWorldQuat(hand, orientation);
          // Torso and gaze are already weighted. Blend only the local rotations of the arm.
          for (let i = 3; i < mask.length; i++) mask[i].quaternion.slerp(pose[i], 1 - w);
        }
      }
      return hand.localToWorld(direction.copy(local)).distanceTo(target);
    },
  };
}
