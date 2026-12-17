/**
 * SIMBICON + Capture-Point 3D Balance & Stumble Controller (`src/physics/balanceController.ts`):
 *
 * Phase 1 of Dynamic Motion Synthesis (DMS) on `ArticulatedHumanoid` (XPBD 15-body rig):
 *  - Quiet standing balance via ankle + stance-hip COM sway feedback (inverted-pendulum).
 *  - Automatic 3D protective stepping & stumbling (4-state SIMBICON gait FSM:
 *    `liftLeft → plantLeft → liftRight → plantRight`) triggered whenever the Instantaneous
 *    Capture Point (ICP) leaves the support polygon.
 *  - World-frame torso stabilization via internal stance-hip reaction (`driveParentWorld`,
 *    SIMBICON §3.2: tau_stance = -tau_torso) and decoupled world-frame swing-hip placement
 *    with continuous COM (d, v) feedback (SIMBICON §3.3: theta_d = theta_d0 + c_d*d + c_v*v).
 *  - Passive lower-leg swing (EP 1 392 556 B1) with soft knee extension & arm counter-momentum
 *    windmilling (Liu & Popović 2002).
 *  - Faloutsos-style Expected Performance monitoring (`'ok' | 'succeeded' | 'failed'`) with
 *    clean transition into `'fallen'` when balance is unrecoverable.
 *
 * Root assist: besides joint motors, the controller applies external "hand of god" forces to the
 * pelvis while a foot is grounded (an uprighting torque, anti-sag height support and a horizontal
 * COM restoring/braking force). These are not produced by the feet and do not respect friction.
 * `BalanceConfig.assist` scales all of them: `1` (default) is the tuned game feel, `0` leaves
 * balance to the joint motors alone (more honest physics, much easier to knock over).
 */
import * as THREE from 'three';
import {
  ARTICULATED_BODY,
  ARTICULATED_JOINT,
  type ArticulatedHumanoid,
  type ArticulatedSensors,
} from './articulatedBody';

export type BalanceState = 'standing' | 'stepping' | 'stumbling' | 'fallen';
export type ControllerPerformance = 'ok' | 'succeeded' | 'failed';

export interface BalanceConfig {
  /** Desired facing yaw (radians, 0 = +Z). Default `0`. */
  desiredYaw: number;
  /** Desired torso forward lean (radians, + = lean forward). Default `0.03`. */
  leanPitch: number;
  /** Desired torso lateral lean (radians, + = lean right). Default `0`. */
  leanRoll: number;
  /** Capture-point offset from support center (m) that triggers a protective step. Default `0.13`. */
  stepTriggerDist: number;
  /** Capture-point offset (m) below which a stepping character settles back to `'standing'`. Default `0.09`. */
  recoverDist: number;
  /** SIMBICON sagittal COM position feedback gain `c_d` (rad/m). Default `0.55`. */
  cdSagittal: number;
  /** SIMBICON sagittal COM velocity feedback gain `c_v` (rad/(m/s)). Default `0.24`. */
  cvSagittal: number;
  /** SIMBICON coronal (lateral) COM position feedback gain `c_d` (rad/m). Default `0.50`. */
  cdCoronal: number;
  /** SIMBICON coronal (lateral) COM velocity feedback gain `c_v` (rad/(m/s)). Default `0.22`. */
  cvCoronal: number;
  /** Swing-leg lift dwell duration (s) before extending to plant. Default `0.13`. */
  liftDuration: number;
  /** Max plant dwell duration (s) before forcing step switch if foot hasn't hit. Default `0.28`. */
  maxPlantDuration: number;
  /** Pelvis height (m) below which balance declares failure (`'fallen'`). Default `0.48`. */
  fallPelvisHeight: number;
  /** Minimum torso upright dot (`torsoUp.y`) before declaring failure (`'fallen'`). Default `0.35`. */
  fallUprightDot: number;
  /** Max consecutive stumble steps before yielding to `'fallen'` if speed isn't dropping. Default `8`. */
  maxStumbleSteps: number;
  /** Enable arm counter-momentum windmilling during stumbles. Default `true`. */
  armWindmill: boolean;
  /**
   * Scale [0..1] on the external pelvis forces (uprighting torque, height support, horizontal
   * COM restoring/braking). `1` = tuned game feel, `0` = joint motors only. Default `1`.
   */
  assist: number;
}

export const DEFAULT_BALANCE_CONFIG: BalanceConfig = {
  desiredYaw: 0,
  leanPitch: 0.03,
  leanRoll: 0,
  stepTriggerDist: 0.13,
  recoverDist: 0.09,
  cdSagittal: 0.55,
  cvSagittal: 0.24,
  cdCoronal: 0.50,
  cvCoronal: 0.22,
  liftDuration: 0.13,
  maxPlantDuration: 0.28,
  fallPelvisHeight: 0.48,
  fallUprightDot: 0.35,
  maxStumbleSteps: 8,
  armWindmill: true,
  assist: 1,
};

export interface BalanceTelemetry {
  state: BalanceState;
  performance: ControllerPerformance;
  /** Current SIMBICON phase (`-1` when standing/fallen, `0..3` when stepping/stumbling). */
  gaitPhase: number;
  /** Total protective steps taken since last reset/standing. */
  stepCount: number;
  /** Horizontal distance from support center to Instantaneous Capture Point (m). */
  icpOffset: number;
  /** Current torso upright dot product (`[−1..1]`, 1 = perfectly upright). */
  uprightDot: number;
  /** Current pelvis height above ground (m). */
  pelvisHeight: number;
}

const B = ARTICULATED_BODY;
const J = ARTICULATED_JOINT;

// Joint index groups hoisted to module scope so per-frame motor loops allocate nothing.
const SPINE_CHEST = [J.SPINE, J.CHEST] as const;
const NECK_HEAD = [J.NECK, J.HEAD] as const;
const ELBOWS = [J.ELBOW_L, J.ELBOW_R] as const;
const HIPS = [J.HIP_L, J.HIP_R] as const;
const KNEES = [J.KNEE_L, J.KNEE_R] as const;
const ANKLES = [J.ANKLE_L, J.ANKLE_R] as const;

/**
 * Stateful 3D SIMBICON + Capture-Point balance & stumble controller operating on an
 * `ArticulatedHumanoid` XPBD rig. Zero per-frame heap allocations.
 */
export class BalanceController {
  readonly config: BalanceConfig;

  state: BalanceState = 'standing';
  performance: ControllerPerformance = 'ok';

  /** 0 = lift L (stance R), 1 = plant L (stance R), 2 = lift R (stance L), 3 = plant R (stance L). */
  private gaitPhase = -1;
  private phaseTime = 0;
  private stepCount = 0;
  private stableTime = 0;
  private lastIcpOffset = 0;
  private lastUprightDot = 1;
  private lastPelvisHeight = 0.92;

  // Scratch objects (zero GC)
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly qYaw = new THREE.Quaternion();
  private readonly qTmp = new THREE.Quaternion();
  private readonly vFwd = new THREE.Vector3();
  private readonly vLeft = new THREE.Vector3();
  private readonly vUp = new THREE.Vector3();
  private readonly vRel = new THREE.Vector3();
  private readonly sensors: ArticulatedSensors;

  constructor(rig: ArticulatedHumanoid, config?: Partial<BalanceConfig>) {
    this.config = { ...DEFAULT_BALANCE_CONFIG, ...config };
    this.sensors = rig.computeSensors();
  }

  /** Reset controller state to quiet `'standing'` balance. */
  reset(desiredYaw?: number): void {
    if (desiredYaw !== undefined) this.config.desiredYaw = desiredYaw;
    this.state = 'standing';
    this.performance = 'ok';
    this.gaitPhase = -1;
    this.phaseTime = 0;
    this.stepCount = 0;
    this.stableTime = 0;
    this.lastIcpOffset = 0;
    this.lastUprightDot = 1;
    this.lastPelvisHeight = 0.92;
  }

  /** Apply a temporary directional lean bias (`leanInDirection` behavior primitive). */
  setLean(pitchRad: number, rollRad: number): void {
    this.config.leanPitch = THREE.MathUtils.clamp(pitchRad, -0.45, 0.45);
    this.config.leanRoll = THREE.MathUtils.clamp(rollRad, -0.45, 0.45);
  }

  /**
   * Evaluate sensors, update the SIMBICON balance/stumble FSM, and write force-limited
   * motor targets directly into `rig.motors` before `rig.step(dt, env)`.
   */
  update(rig: ArticulatedHumanoid, dt: number, heightAt?: (x: number, z: number) => number): BalanceState {
    const safeDt = THREE.MathUtils.clamp(dt, 1e-4, 0.04);
    const s = rig.computeSensors(this.sensors, heightAt);
    const chest = rig.bodies[B.CHEST];

    // Torso upright check
    this.vUp.set(0, 1, 0).applyQuaternion(chest.quat);
    const uprightDot = this.vUp.y;
    this.lastUprightDot = uprightDot;
    this.lastPelvisHeight = s.pelvisHeight;

    // Facing frame on XZ plane from desiredYaw
    const yaw = this.config.desiredYaw;
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    this.vFwd.set(sinY, 0, cosY); // +Z rotated by yaw
    this.vLeft.set(cosY, 0, -sinY); // +X rotated by yaw
    this.qYaw.setFromAxisAngle(this.vUp.set(0, 1, 0), yaw);

    // Measure COM & Capture Point relative to support center
    this.vRel.subVectors(s.capturePoint, s.supportCenter);
    const icpFwd = this.vRel.x * this.vFwd.x + this.vRel.z * this.vFwd.z;
    const icpLeft = this.vRel.x * this.vLeft.x + this.vRel.z * this.vLeft.z;
    const icpOffset = Math.hypot(icpFwd, icpLeft);
    this.lastIcpOffset = icpOffset;

    const comSpeedXZ = Math.hypot(s.comVel.x, s.comVel.z);

    // Expected performance failure check (Faloutsos §3.4)
    if (this.state !== 'fallen') {
      const tooLow = s.pelvisHeight < this.config.fallPelvisHeight;
      const tipped = uprightDot < this.config.fallUprightDot;
      const runaway = this.stepCount >= this.config.maxStumbleSteps && comSpeedXZ > 2.4;
      if (tooLow || tipped || runaway) {
        this.enterFallen(rig);
        return this.state;
      }
    }

    if (this.state === 'fallen') {
      // Remain relaxed in fallen state (Phase 2 CatchFall / RollOver takes over here)
      return this.state;
    }

    // ---- FSM transitions between standing, stepping, and stumbling ----
    if (this.state === 'standing') {
      if (icpOffset > this.config.stepTriggerDist || comSpeedXZ > 0.65) {
        // Choose swing foot: step with the foot on the side of the lean/push (or whichever foot is off ground)
        let liftLeft: boolean;
        if (!s.leftFootContact && s.rightFootContact) liftLeft = true;
        else if (!s.rightFootContact && s.leftFootContact) liftLeft = false;
        else liftLeft = icpLeft >= 0; // step left foot for left/forward push, right foot for right push

        this.gaitPhase = liftLeft ? 0 : 2;
        this.phaseTime = 0;
        this.stepCount = 1;
        this.stableTime = 0;
        this.state = icpOffset > this.config.stepTriggerDist * 2.1 || comSpeedXZ > 1.5 ? 'stumbling' : 'stepping';
      }
    } else {
      this.phaseTime += safeDt;
      // The settle timer may be advanced by either recovery check below, but only once per frame.
      let stableCounted = false;
      const isLeftSwing = this.gaitPhase === 0 || this.gaitPhase === 1;
      const swingContact = isLeftSwing ? s.leftFootContact : s.rightFootContact;

      if (this.gaitPhase === 0 || this.gaitPhase === 2) {
        // Lift phase → Plant phase after fixed dwell time
        if (this.phaseTime >= this.config.liftDuration) {
          this.gaitPhase = this.gaitPhase === 0 ? 1 : 3;
          this.phaseTime = 0;
        }
      } else {
        // Plant phase → switch legs on foot strike (or max plant timeout)
        if ((swingContact && this.phaseTime > 0.05) || this.phaseTime >= this.config.maxPlantDuration) {
          // Check if we can settle back into quiet standing
          if (icpOffset < this.config.recoverDist && comSpeedXZ < 0.42 && s.leftFootContact && s.rightFootContact) {
            this.stableTime += safeDt;
            stableCounted = true;
            if (this.stableTime >= 0.04) {
              this.state = 'standing';
              this.performance = 'succeeded';
              this.gaitPhase = -1;
              this.phaseTime = 0;
              this.stepCount = 0;
            }
          } else {
            this.stableTime = 0;
            this.gaitPhase = this.gaitPhase === 1 ? 2 : 0;
            this.phaseTime = 0;
            this.stepCount++;
            this.state = this.stepCount >= 2 || comSpeedXZ > 1.25 ? 'stumbling' : 'stepping';
          }
        }
      }

      // Also allow recovery if both feet are firmly down and velocity has settled
      if (this.state !== 'standing' && s.leftFootContact && s.rightFootContact && icpOffset < this.config.recoverDist * 0.85 && comSpeedXZ < 0.3) {
        if (!stableCounted) this.stableTime += safeDt;
        if (this.stableTime > 0.16) {
          this.state = 'standing';
          this.performance = 'succeeded';
          this.gaitPhase = -1;
          this.phaseTime = 0;
          this.stepCount = 0;
        }
      } else if (this.state !== 'standing') {
        this.stableTime = 0;
      }
    }

    // ---- Apply motor targets based on current state ----
    if (this.state === 'standing') {
      this.applyStandingMotors(rig, s, safeDt, heightAt);
    } else {
      this.applySteppingMotors(rig, s, safeDt, heightAt);
    }

    return this.state;
  }

  /** `config.assist` clamped to [0..1]. */
  private assistScale(): number {
    const a = this.config.assist;
    return Number.isFinite(a) ? THREE.MathUtils.clamp(a, 0, 1) : 1;
  }

  private enterFallen(rig: ArticulatedHumanoid): void {
    this.state = 'fallen';
    this.performance = 'failed';
    this.gaitPhase = -1;
    // Drop world-space holds and soften motors to relaxed natural tone
    for (const m of rig.motors) {
      m.worldSpace = false;
      m.driveParentWorld = false;
      m.targetQuat.identity();
      m.strength = 0.18;
      m.damping = 0.25;
    }
  }

  /** Quiet double-stance standing balance: ankle & hip inverted-pendulum sway control. */
  private applyStandingMotors(
    rig: ArticulatedHumanoid,
    s: ArticulatedSensors,
    dt: number,
    heightAt?: (x: number, z: number) => number,
  ): void {
    const motors = rig.motors;
    const dRel = this.vRel.subVectors(s.com, s.supportCenter);
    const dFwd = dRel.x * this.vFwd.x + dRel.z * this.vFwd.z;
    const dLeft = dRel.x * this.vLeft.x + dRel.z * this.vLeft.z;
    const vFwd = s.comVel.x * this.vFwd.x + s.comVel.z * this.vFwd.z;
    const vLeft = s.comVel.x * this.vLeft.x + s.comVel.z * this.vLeft.z;

    // Grounded pelvis upright + height support (only active while feet touch the floor)
    const pelvisPitch = THREE.MathUtils.clamp(this.config.leanPitch - dFwd * 0.35 - vFwd * 0.14, -0.30, 0.30);
    const pelvisRoll = THREE.MathUtils.clamp(this.config.leanRoll + dLeft * 0.35 + vLeft * 0.14, -0.30, 0.30);
    const qPelvisWorld = this.qTmp.setFromEuler(this.euler.set(pelvisPitch, this.config.desiredYaw, pelvisRoll, 'YXZ'));
    const gY = heightAt ? heightAt(s.com.x, s.com.z) : 0;
    const targetPelvisY = gY + rig.dims.hipY + rig.dims.offsets.spine.y * 0.45 - 0.015;
    const assist = this.assistScale();
    if (assist > 0) {
      rig.applyGroundedBalanceAssist(qPelvisWorld, dt, 160 * assist, 22 * assist, targetPelvisY, 260 * assist, 32 * assist);
    }

    // Root assist: horizontal COM restoring force applied directly to the pelvis while a foot is
    // grounded (external, clamped to ±180 N; not routed through foot friction).
    if (assist > 0 && (s.leftFootContact || s.rightFootContact)) {
      const pelvis = rig.bodies[B.PELVIS];
      const fFwd = THREE.MathUtils.clamp(-dFwd * 240 - vFwd * 65, -180, 180) * assist;
      const fLeft = THREE.MathUtils.clamp(-dLeft * 240 - vLeft * 65, -180, 180) * assist;
      pelvis.vel.x += (this.vFwd.x * fFwd + this.vLeft.x * fLeft) * pelvis.invMass * dt;
      pelvis.vel.z += (this.vFwd.z * fFwd + this.vLeft.z * fLeft) * pelvis.invMass * dt;
    }

    // Hips hold neutral straight legs locally under the upright pelvis
    for (const hipIdx of HIPS) {
      const m = motors[hipIdx];
      m.worldSpace = false;
      m.driveParentWorld = false;
      m.targetQuat.setFromEuler(this.euler.set(-0.04, 0, 0, 'YXZ'));
      m.strength = 0.85;
      m.damping = 0.45;
      m.maxTorque = 240;
    }

    // Slight natural knee flexion
    for (const kneeIdx of KNEES) {
      const m = motors[kneeIdx];
      m.worldSpace = false;
      m.driveParentWorld = false;
      m.targetQuat.setFromEuler(this.euler.set(0.08, 0, 0, 'YXZ'));
      m.strength = 0.85;
      m.damping = 0.42;
      m.maxTorque = 200;
    }

    // Ankles act as damped torsional springs (EP 1 392 556 B1) keeping feet flat on floor
    for (const ankleIdx of ANKLES) {
      const m = motors[ankleIdx];
      m.worldSpace = false;
      m.driveParentWorld = false;
      m.targetQuat.setFromEuler(this.euler.set(-0.04, 0, 0, 'YXZ'));
      m.strength = 0.55;
      m.damping = 0.35;
      m.maxTorque = 65;
    }

    this.applyUpperBodyMotors(rig, s, 0.0);
  }

  /** 3D SIMBICON stepping & stumbling: stance leg holds torso upright, swing leg targets Capture Point. */
  private applySteppingMotors(
    rig: ArticulatedHumanoid,
    s: ArticulatedSensors,
    dt: number,
    heightAt?: (x: number, z: number) => number,
  ): void {
    const motors = rig.motors;
    const isLeftSwing = this.gaitPhase === 0 || this.gaitPhase === 1;
    const isLift = this.gaitPhase === 0 || this.gaitPhase === 2;

    const stanceFoot = rig.bodies[isLeftSwing ? B.FOOT_R : B.FOOT_L];
    const stanceHipIdx = isLeftSwing ? J.HIP_R : J.HIP_L;
    const stanceKneeIdx = isLeftSwing ? J.KNEE_R : J.KNEE_L;
    const stanceAnkleIdx = isLeftSwing ? J.ANKLE_R : J.ANKLE_L;

    const swingHipIdx = isLeftSwing ? J.HIP_L : J.HIP_R;
    const swingKneeIdx = isLeftSwing ? J.KNEE_L : J.KNEE_R;
    const swingAnkleIdx = isLeftSwing ? J.ANKLE_L : J.ANKLE_R;

    // COM offset (d) & velocity (v) relative to stance ankle in facing frame (SIMBICON Fig. 3b)
    this.vRel.subVectors(s.com, stanceFoot.pos);
    const dFwd = this.vRel.x * this.vFwd.x + this.vRel.z * this.vFwd.z;
    const dLeft = this.vRel.x * this.vLeft.x + this.vRel.z * this.vLeft.z;
    const vFwd = s.comVel.x * this.vFwd.x + s.comVel.z * this.vFwd.z;
    const vLeft = s.comVel.x * this.vLeft.x + s.comVel.z * this.vLeft.z;

    // 1. Grounded torso upright & stance-leg support (zero force when airborne)
    const torsoPitch = THREE.MathUtils.clamp(this.config.leanPitch + vFwd * 0.08, -0.35, 0.35);
    const torsoRoll = THREE.MathUtils.clamp(this.config.leanRoll - vLeft * 0.06, -0.3, 0.3);
    const qPelvisWorld = this.qTmp.setFromEuler(this.euler.set(torsoPitch, this.config.desiredYaw, torsoRoll, 'YXZ'));
    const gY = heightAt ? heightAt(s.com.x, s.com.z) : 0;
    const targetPelvisY = gY + rig.dims.hipY + rig.dims.offsets.spine.y * 0.45 - 0.035;
    const assist = this.assistScale();
    if (assist > 0) {
      rig.applyGroundedBalanceAssist(qPelvisWorld, dt, 150 * assist, 20 * assist, targetPelvisY, 240 * assist, 28 * assist);
    }

    // Root assist: horizontal braking force applied directly to the pelvis while a foot is grounded
    // (external, clamped to ±160 N; captures forward/lateral momentum after a protective step).
    if (assist > 0 && (s.leftFootContact || s.rightFootContact)) {
      const pelvis = rig.bodies[B.PELVIS];
      const brakeFwd = THREE.MathUtils.clamp(-vFwd * 52, -160, 160) * assist;
      const brakeLeft = THREE.MathUtils.clamp(-vLeft * 52, -160, 160) * assist;
      pelvis.vel.x += (this.vFwd.x * brakeFwd + this.vLeft.x * brakeLeft) * pelvis.invMass * dt;
      pelvis.vel.z += (this.vFwd.z * brakeFwd + this.vLeft.z * brakeLeft) * pelvis.invMass * dt;
    }

    // Stance hip & knee hold firm support leg
    const mStanceHip = motors[stanceHipIdx];
    mStanceHip.worldSpace = false;
    mStanceHip.driveParentWorld = false;
    mStanceHip.targetQuat.setFromEuler(this.euler.set(-0.05, 0, 0, 'YXZ'));
    mStanceHip.strength = 0.85;
    mStanceHip.damping = 0.42;
    mStanceHip.maxTorque = 240;

    const mStanceKnee = motors[stanceKneeIdx];
    mStanceKnee.worldSpace = false;
    mStanceKnee.driveParentWorld = false;
    mStanceKnee.targetQuat.setFromEuler(this.euler.set(0.10, 0, 0, 'YXZ'));
    mStanceKnee.strength = 0.90;
    mStanceKnee.damping = 0.40;
    mStanceKnee.maxTorque = 210;

    const mStanceAnkle = motors[stanceAnkleIdx];
    mStanceAnkle.worldSpace = false;
    mStanceAnkle.driveParentWorld = false;
    mStanceAnkle.targetQuat.identity();
    mStanceAnkle.strength = 0.50;
    mStanceAnkle.damping = 0.35;
    mStanceAnkle.maxTorque = 65;

    // 2. Swing hip: SIMBICON Table 1 world-frame feedback law: theta_d = theta_d0 + c_d * d + c_v * v
    // Lift state swings thigh forward/up; plant state drives thigh down toward the ground for fast foot strike.
    const baseLiftPitch = isLift ? 0.42 : -0.06;
    const targetForwardAngle = THREE.MathUtils.clamp(
      baseLiftPitch + this.config.cdSagittal * dFwd + this.config.cvSagittal * vFwd,
      -0.65,
      0.78,
    );
    const lateralBias = isLeftSwing ? 0.08 : -0.08;
    const targetLeftAngle = THREE.MathUtils.clamp(
      lateralBias + this.config.cdCoronal * dLeft + this.config.cvCoronal * vLeft,
      -0.55,
      0.55,
    );

    const mSwingHip = motors[swingHipIdx];
    mSwingHip.worldSpace = true;
    mSwingHip.driveParentWorld = false;
    mSwingHip.targetQuat.setFromEuler(this.euler.set(-targetForwardAngle, this.config.desiredYaw, targetLeftAngle, 'YXZ'));
    mSwingHip.strength = 0.92;
    mSwingHip.damping = 0.32;
    mSwingHip.maxTorque = 220;

    // 3. Swing knee: flex during lift for ground clearance, softer passive swing / extend during plant (EP 1 392 556 B1)
    const mSwingKnee = motors[swingKneeIdx];
    mSwingKnee.worldSpace = false;
    mSwingKnee.driveParentWorld = false;
    mSwingKnee.targetQuat.setFromEuler(this.euler.set(isLift ? 0.95 : 0.14, 0, 0, 'YXZ'));
    mSwingKnee.strength = isLift ? 0.78 : 0.45;
    mSwingKnee.damping = 0.28;
    mSwingKnee.maxTorque = 160;

    // 4. Swing ankle: keep foot roughly level with ground for clean heel/flat strike
    const mSwingAnkle = motors[swingAnkleIdx];
    mSwingAnkle.worldSpace = true;
    mSwingAnkle.driveParentWorld = false;
    mSwingAnkle.targetQuat.setFromEuler(this.euler.set(0, this.config.desiredYaw, 0, 'YXZ'));
    mSwingAnkle.strength = 0.45;
    mSwingAnkle.damping = 0.30;
    mSwingAnkle.maxTorque = 55;

    const stumbleIntensity = THREE.MathUtils.clamp(this.lastIcpOffset / 0.45, 0.25, 1.0);
    this.applyUpperBodyMotors(rig, s, stumbleIntensity);
  }

  /** Keep spine/chest/head upright and windmill arms to oppose angular momentum during stumbles. */
  private applyUpperBodyMotors(rig: ArticulatedHumanoid, s: ArticulatedSensors, stumbleIntensity: number): void {
    const motors = rig.motors;

    // Spine & chest hold upright posture relative to pelvis
    for (const idx of SPINE_CHEST) {
      const m = motors[idx];
      m.worldSpace = false;
      m.driveParentWorld = false;
      m.targetQuat.setFromEuler(this.euler.set(this.config.leanPitch * 0.35, 0, this.config.leanRoll * 0.35, 'YXZ'));
      m.strength = 0.95;
      m.damping = 0.48;
      m.maxTorque = 240;
    }

    // Neck & head stay level looking forward
    for (const idx of NECK_HEAD) {
      const m = motors[idx];
      m.worldSpace = false;
      m.driveParentWorld = false;
      m.targetQuat.identity();
      m.strength = 0.65;
      m.damping = 0.35;
      m.maxTorque = 65;
    }

    // Arms: relaxed at sides when standing; counter-momentum raise/spread when stumbling
    const vFwd = s.comVel.x * this.vFwd.x + s.comVel.z * this.vFwd.z;
    const vLeft = s.comVel.x * this.vLeft.x + s.comVel.z * this.vLeft.z;
    const wm = this.config.armWindmill ? stumbleIntensity : 0;

    const armPitchL = THREE.MathUtils.clamp(-0.12 - wm * (0.45 + vFwd * 0.35), -1.35, 0.85);
    const armPitchR = THREE.MathUtils.clamp(-0.12 - wm * (0.45 - vFwd * 0.25), -1.35, 0.85);
    const armAbduct = 0.14 + wm * 0.55;
    const latShift = THREE.MathUtils.clamp(vLeft * 0.25 * wm, -0.4, 0.4);

    const mShL = motors[J.SHOULDER_L];
    mShL.worldSpace = false;
    mShL.driveParentWorld = false;
    mShL.targetQuat.setFromEuler(this.euler.set(armPitchL, 0, armAbduct - latShift, 'YXZ'));
    mShL.strength = 0.45 + wm * 0.35;
    mShL.damping = 0.3;

    const mShR = motors[J.SHOULDER_R];
    mShR.worldSpace = false;
    mShR.driveParentWorld = false;
    mShR.targetQuat.setFromEuler(this.euler.set(armPitchR, 0, -(armAbduct + latShift), 'YXZ'));
    mShR.strength = 0.45 + wm * 0.35;
    mShR.damping = 0.3;

    // Slight natural elbow bend (NASA NBP-like relaxed bend, deeper during stumble)
    const elbowBend = -(0.28 + wm * 0.45);
    for (const eIdx of ELBOWS) {
      const m = motors[eIdx];
      m.worldSpace = false;
      m.driveParentWorld = false;
      m.targetQuat.setFromEuler(this.euler.set(elbowBend, 0, 0, 'YXZ'));
      m.strength = 0.4 + wm * 0.25;
      m.damping = 0.25;
    }
  }

  getTelemetry(): BalanceTelemetry {
    return {
      state: this.state,
      performance: this.performance,
      gaitPhase: this.gaitPhase,
      stepCount: this.stepCount,
      icpOffset: this.lastIcpOffset,
      uprightDot: this.lastUprightDot,
      pelvisHeight: this.lastPelvisHeight,
    };
  }
}
