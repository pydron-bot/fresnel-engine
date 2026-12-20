import { ProtectiveStep } from './dmsProtectiveStep';
import { Euler, MathUtils, Vector3 } from 'three';
import {
  ARTICULATED_BODY as B,
  ARTICULATED_JOINT as J,
  type ArticulatedHumanoid,
  type ArticulatedSensors,
} from './articulatedBody';

/**
 * Double-support posture control for flat ground. All targets are relative joint angles.
 * Contact friction and opposing motor torques support the body. No world-space pins,
 * root correction or external forces. A shove beyond the support area can topple it.
 */
export class PlantedBalance {
  private readonly rotation = new Euler(0, 0, 0, 'YXZ');

  private readonly chestUp = new Vector3();
  private load = 0;
  readonly step = new ProtectiveStep();

  reset() {
    this.load = 0;
    this.step.reset();
  }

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

  update(
    rig: ArticulatedHumanoid,
    s: ArticulatedSensors,
    yaw: number,
    dt: number,
    allowStep: boolean | 'multidirectional' = false,
  ): void {
    // Target the centre of the stance even when one foot briefly unloads. The
    // instantaneous contact centre can jump half a stance width in one tick.
    // Actual contacts are still measured independently for fall and hold scoring.
    const cos = Math.cos(yaw),
      sin = Math.sin(yaw);
    const l = rig.bodies[B.FOOT_L].pos,
      r = rig.bodies[B.FOOT_R].pos;
    const x = s.com.x - (l.x + r.x) * 0.5;
    const z = s.com.z - (l.z + r.z) * 0.5;
    const lateral = 0.8 * (x * cos - z * sin) + 0.54 * (s.comVel.x * cos - s.comVel.z * sin);
    const forward = 1.6 * (x * sin + z * cos) + 0.48 * (s.comVel.x * sin + s.comVel.z * cos);
    const hipRoll = MathUtils.clamp(3.5 * lateral, -0.55, 0.55);
    const ankleRoll = MathUtils.clamp(-6 * lateral, -0.35, 0.35);
    const anklePitch = MathUtils.clamp(2.5 * forward, -0.4, 0.4);

    // Counter the measured lean and damp angular velocity about the facing axis.
    const chest = rig.bodies[B.CHEST];
    const up = this.chestUp.set(0, 1, 0).applyQuaternion(chest.quat);
    const rollRate = chest.frameAngVel.x * sin + chest.frameAngVel.z * cos;
    const counter = MathUtils.clamp(0.3 * (up.x * cos - up.z * sin) - 0.02 * rollRate, -0.28, 0.28);

    // Absorb load through both knees and let the arms spread over ~125 ms.
    // Use a time-based response equivalent to 1/8 of the error per 60 Hz tick.
    this.load += (Math.min(0.18, Math.abs(lateral)) - this.load) * (1 - Math.pow(0.875, dt * 60));
    const baseFlex = 0.2 + 1.5 * this.load;
    const spread = 3 * this.load;

    for (let i = 0; i < J.COUNT; i++) {
      this.drive(rig, i, 0, 0, 0.65, 0.35, rig.joints[i].defaultMaxTorque);
    }
    this.drive(rig, J.SPINE, 0, counter, 1, 0.48, 240);
    this.drive(rig, J.CHEST, 0, counter, 1, 0.48, 240);
    const step = allowStep ? this.step : null;
    step?.update(rig, s, sin, cos, dt, allowStep === 'multidirectional');
    for (let i = 0; i < 2; i++) {
      const left = i === 0;
      this.drive(
        rig,
        left ? J.SHOULDER_L : J.SHOULDER_R,
        -0.05 - 0.55 * spread,
        (left ? 1 : -1) * (0.13 + spread),
        0.65,
        0.35,
        75,
      );
      this.drive(rig, left ? J.ELBOW_L : J.ELBOW_R, -0.23, 0, 0.5, 0.35, 50);
      // Split knee flexion between hip and ankle. Dorsiflex the swinging
      // foot for toe clearance, then finish in a staggered stance.
      const swing = step?.telemetry.foot === (left ? 'left' : 'right');
      const lift = swing && step ? step.lift : 0;
      const flex = baseFlex + lift + (step?.flexOffset ?? 0);
      // Oppose the extra hip roll at the ankle to keep the sole level.
      const sideStride = step ? step.outward * ((swing ? 1 : -1) + step.swingBias) : 0;
      const shift = step ? step.stride * ((swing ? 1 : -1) + step.bias) : 0;
      this.drive(
        rig,
        left ? J.HIP_L : J.HIP_R,
        -flex / 2 - shift,
        hipRoll * (step?.rollScale ?? 1) + sideStride,
        2,
        0.8,
        300,
      );
      this.drive(rig, left ? J.KNEE_L : J.KNEE_R, flex, 0, 2, 0.8, 220);
      this.drive(
        rig,
        left ? J.ANKLE_L : J.ANKLE_R,
        -flex / 2 + shift + anklePitch - 0.65 * lift,
        ankleRoll - sideStride,
        2,
        0.8,
        160,
      );
    }
  }
}
