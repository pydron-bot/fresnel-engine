import { Euler, MathUtils } from 'three';
import { ARTICULATED_JOINT as J, type ArticulatedHumanoid, type ArticulatedSensors } from './articulatedBody';

/**
 * Double-support posture control for flat ground. All targets are relative joint angles.
 * Contact friction and opposing motor torques support the body. No world-space pins,
 * root correction or external forces. A shove beyond the support area can topple it.
 */
export class PlantedBalance {
  private readonly rotation = new Euler(0, 0, 0, 'YXZ');

  private drive(
    rig: ArticulatedHumanoid,
    joint: number,
    pitch: number,
    roll: number,
    strength: number,
    damping: number,
    torque: number,
  ) {
    const m = rig.motors[joint];
    m.worldSpace = false;
    m.driveParentWorld = false;
    m.coContraction = 0;
    m.targetQuat.setFromEuler(this.rotation.set(pitch, 0, roll));
    m.strength = strength;
    m.damping = damping;
    m.maxTorque = torque;
  }

  update(rig: ArticulatedHumanoid, s: ArticulatedSensors, yaw: number): void {
    // Project the COM displacement and velocity into the stance frame. The 0.4 s
    // lookahead starts opposing sway before the mass leaves the support area.
    const cos = Math.cos(yaw),
      sin = Math.sin(yaw);
    const x = s.com.x - s.supportCenter.x,
      z = s.com.z - s.supportCenter.z;
    const lateral = x * cos - z * sin + 0.4 * (s.comVel.x * cos - s.comVel.z * sin);
    const forward = x * sin + z * cos + 0.4 * (s.comVel.x * sin + s.comVel.z * cos);
    const hipRoll = MathUtils.clamp(3.5 * lateral, -0.55, 0.55);
    const ankleRoll = MathUtils.clamp(-2.5 * lateral, -0.35, 0.35);
    const anklePitch = MathUtils.clamp(2.5 * forward, -0.4, 0.4);

    for (let i = 0; i < J.COUNT; i++) {
      this.drive(rig, i, 0, 0, 0.65, 0.35, rig.joints[i].defaultMaxTorque);
    }
    this.drive(rig, J.SPINE, 0, 0, 1, 0.48, 240);
    this.drive(rig, J.CHEST, 0, 0, 1, 0.48, 240);
    for (let i = 0; i < 2; i++) {
      const left = i === 0;
      this.drive(rig, left ? J.SHOULDER_L : J.SHOULDER_R, -0.05, left ? 0.13 : -0.13, 0.65, 0.35, 75);
      this.drive(rig, left ? J.ELBOW_L : J.ELBOW_R, -0.23, 0, 0.5, 0.35, 50);
      // Split the relaxed knee bend between hip and ankle to keep the foot flat.
      this.drive(rig, left ? J.HIP_L : J.HIP_R, -0.04, hipRoll, 2, 0.8, 300);
      this.drive(rig, left ? J.KNEE_L : J.KNEE_R, 0.08, 0, 2, 0.8, 220);
      this.drive(rig, left ? J.ANKLE_L : J.ANKLE_R, -0.04 + anklePitch, ankleRoll, 2, 0.8, 160);
    }
  }
}
