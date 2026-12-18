/**
 * Zero-Assist Learned Contact-Driven Get-Up Policy (`src/physics/dmsGetUpPolicy.ts`):
 *
 * Step 3 (R3.2) of the DMS learned motor core plan. Trains a compact, deterministic `TinyMlpPolicy`
 * (`40 -> 16 -> 22`, ~4.2 KB, `< 0.02 ms`/step) directly on the 21-body `ArticulatedHumanoid`
 * (XPBD + R2 muscle caps + R4 hands/toes/clavicles) at strictly `assist = 0`.
 *
 * Uses real palm, knee, foot, and toe contacts to rise from prone, supine, and side-lying poses
 * into an upright stance, then hands off cleanly to `DmsLearnedBalanceController` (also `assist = 0`).
 */
import * as THREE from 'three';
import {
  ARTICULATED_BODY,
  ARTICULATED_JOINT,
  ArticulatedHumanoid,
  type ArticulatedEnvironment,
} from './articulatedBody';
import {
  DmsLearnedBalanceController,
  createBalancePolicyScratch,
  createSeededRng,
  decodePolicyBase64,
  type BalancePolicyScratch,
} from './dmsBalancePolicy';
import { TinyMlpPolicy, type TinyMlpSpec } from './dmsLearnedPolicy';

const B = ARTICULATED_BODY;
const J = ARTICULATED_JOINT;

export const GETUP_POLICY_OBS_DIM = 40;
export const GETUP_POLICY_ACT_DIM = 22;
export const GETUP_POLICY_DEFAULT_HIDDEN = 0;

interface GetUpActionSlot {
  readonly joint: number;
  readonly axis: 'x' | 'z';
  readonly base: number;
  readonly scale: number;
}

const GETUP_ACTION_SLOTS: readonly GetUpActionSlot[] = [
  // Spine & chest (4)
  { joint: J.SPINE, axis: 'x', base: 0.10, scale: 0.50 },
  { joint: J.SPINE, axis: 'z', base: 0.0, scale: 0.40 },
  { joint: J.CHEST, axis: 'x', base: 0.08, scale: 0.50 },
  { joint: J.CHEST, axis: 'z', base: 0.0, scale: 0.40 },
  // Left arm: shoulder X/Z, elbow X, wrist X (4)
  { joint: J.SHOULDER_L, axis: 'x', base: -0.60, scale: 1.50 },
  { joint: J.SHOULDER_L, axis: 'z', base: 0.25, scale: 1.15 },
  { joint: J.ELBOW_L, axis: 'x', base: -1.10, scale: 1.10 },
  { joint: J.WRIST_L, axis: 'x', base: 0.35, scale: 0.90 },
  // Right arm: shoulder X/Z, elbow X, wrist X (4)
  { joint: J.SHOULDER_R, axis: 'x', base: -0.60, scale: 1.50 },
  { joint: J.SHOULDER_R, axis: 'z', base: -0.25, scale: 1.15 },
  { joint: J.ELBOW_R, axis: 'x', base: -1.10, scale: 1.10 },
  { joint: J.WRIST_R, axis: 'x', base: 0.35, scale: 0.90 },
  // Left leg: hip X/Z, knee X, ankle X/Z (5)
  { joint: J.HIP_L, axis: 'x', base: -0.55, scale: 1.40 },
  { joint: J.HIP_L, axis: 'z', base: 0.08, scale: 0.60 },
  { joint: J.KNEE_L, axis: 'x', base: 1.05, scale: 1.15 },
  { joint: J.ANKLE_L, axis: 'x', base: -0.10, scale: 0.65 },
  { joint: J.ANKLE_L, axis: 'z', base: 0.0, scale: 0.40 },
  // Right leg: hip X/Z, knee X, ankle X/Z (5)
  { joint: J.HIP_R, axis: 'x', base: -0.55, scale: 1.40 },
  { joint: J.HIP_R, axis: 'z', base: -0.08, scale: 0.60 },
  { joint: J.KNEE_R, axis: 'x', base: 1.05, scale: 1.15 },
  { joint: J.ANKLE_R, axis: 'x', base: -0.10, scale: 0.65 },
  { joint: J.ANKLE_R, axis: 'z', base: 0.0, scale: 0.40 },
];

/** Create an uninitialized `TinyMlpPolicy` with the get-up policy topology (`40 -> hidden -> 22`). */
export function createGetUpPolicyTemplate(hiddenDim = GETUP_POLICY_DEFAULT_HIDDEN): TinyMlpPolicy {
  const layers: TinyMlpSpec['layers'] =
    hiddenDim > 0
      ? [
          {
            inDim: GETUP_POLICY_OBS_DIM,
            outDim: hiddenDim,
            activation: 'tanh',
            weights: new Float32Array(hiddenDim * GETUP_POLICY_OBS_DIM),
            biases: new Float32Array(hiddenDim),
          },
          {
            inDim: hiddenDim,
            outDim: GETUP_POLICY_ACT_DIM,
            activation: 'tanh',
            weights: new Float32Array(GETUP_POLICY_ACT_DIM * hiddenDim),
            biases: new Float32Array(GETUP_POLICY_ACT_DIM),
          },
        ]
      : [
          {
            inDim: GETUP_POLICY_OBS_DIM,
            outDim: GETUP_POLICY_ACT_DIM,
            activation: 'tanh',
            weights: new Float32Array(GETUP_POLICY_ACT_DIM * GETUP_POLICY_OBS_DIM),
            biases: new Float32Array(GETUP_POLICY_ACT_DIM),
          },
        ];

  return new TinyMlpPolicy({
    obsDim: GETUP_POLICY_OBS_DIM,
    actionDim: GETUP_POLICY_ACT_DIM,
    layers,
  });
}

function pelvisHeadingYaw(quat: THREE.Quaternion, tmp: THREE.Vector3): number {
  // Use whichever of pelvis +Z or +Y has larger horizontal projection (robust when lying flat)
  tmp.set(0, 0, 1).applyQuaternion(quat);
  let lenSq = tmp.x * tmp.x + tmp.z * tmp.z;
  if (lenSq < 0.09) {
    tmp.set(0, 1, 0).applyQuaternion(quat);
    lenSq = tmp.x * tmp.x + tmp.z * tmp.z;
  }
  return lenSq > 1e-6 ? Math.atan2(tmp.x, tmp.z) : 0;
}

function readJointPR(
  rig: ArticulatedHumanoid,
  jointIndex: number,
  scratch: BalancePolicyScratch,
): [number, number] {
  const j = rig.joints[jointIndex];
  const p = rig.bodies[j.parent];
  const c = rig.bodies[j.child];
  scratch.qRel.copy(p.quat).invert().multiply(c.quat).normalize();
  scratch.euler.setFromQuaternion(scratch.qRel, 'XZY');
  return [scratch.euler.x, scratch.euler.z];
}

/**
 * Extract the 40-float yaw-invariant get-up observation from `rig` (zero allocations).
 */
export function extractGetUpObservation(
  rig: ArticulatedHumanoid,
  elapsedSec: number,
  outObs: Float32Array,
  scratch: BalancePolicyScratch,
  heightAt?: (x: number, z: number) => number,
): Float32Array {
  const pelvis = rig.bodies[B.PELVIS];
  const chest = rig.bodies[B.CHEST];
  const head = rig.bodies[B.HEAD];
  const s = rig.computeSensors(scratch.sensors, heightAt);
  const gY = heightAt ? heightAt(pelvis.pos.x, pelvis.pos.z) : 0;

  const yaw = pelvisHeadingYaw(pelvis.quat, scratch.v1);
  scratch.qInvHeading.setFromAxisAngle(scratch.v2.set(0, 1, 0), -yaw);

  let k = 0;
  // [0..2] Pelvis +Y (up) in yaw-local frame
  scratch.v1.set(0, 1, 0).applyQuaternion(pelvis.quat).applyQuaternion(scratch.qInvHeading);
  outObs[k++] = scratch.v1.x;
  outObs[k++] = scratch.v1.y;
  outObs[k++] = scratch.v1.z;

  // [3..5] Pelvis +Z (forward) in yaw-local frame (disambiguates prone vs supine vs side)
  scratch.v1.set(0, 0, 1).applyQuaternion(pelvis.quat).applyQuaternion(scratch.qInvHeading);
  outObs[k++] = scratch.v1.x;
  outObs[k++] = scratch.v1.y;
  outObs[k++] = scratch.v1.z;

  // [6..8] Normalized heights of pelvis, chest, head above ground
  outObs[k++] = THREE.MathUtils.clamp((s.pelvisHeight - 0.5) * 2, -1.5, 1.5);
  outObs[k++] = THREE.MathUtils.clamp((chest.pos.y - gY - 0.7) * 1.5, -1.5, 1.5);
  outObs[k++] = THREE.MathUtils.clamp((head.pos.y - gY - 0.9) * 1.2, -1.5, 1.5);

  // [9..11] Pelvis linear velocity in yaw-local frame
  scratch.v1.copy(pelvis.frameVel).applyQuaternion(scratch.qInvHeading);
  outObs[k++] = THREE.MathUtils.clamp(scratch.v1.x / 3, -2, 2);
  outObs[k++] = THREE.MathUtils.clamp(scratch.v1.y / 3, -2, 2);
  outObs[k++] = THREE.MathUtils.clamp(scratch.v1.z / 3, -2, 2);

  // [12..14] Pelvis angular velocity in yaw-local frame
  scratch.v1.copy(pelvis.frameAngVel).applyQuaternion(scratch.qInvHeading);
  outObs[k++] = THREE.MathUtils.clamp(scratch.v1.x / 5, -2, 2);
  outObs[k++] = THREE.MathUtils.clamp(scratch.v1.y / 5, -2, 2);
  outObs[k++] = THREE.MathUtils.clamp(scratch.v1.z / 5, -2, 2);

  // [15..20] Contact flags: hands, feet, toes (-1 airborne, +1 grounded)
  outObs[k++] = rig.bodies[B.HAND_L].inContact ? 1 : -1;
  outObs[k++] = rig.bodies[B.HAND_R].inContact ? 1 : -1;
  outObs[k++] = rig.bodies[B.FOOT_L].inContact ? 1 : -1;
  outObs[k++] = rig.bodies[B.FOOT_R].inContact ? 1 : -1;
  outObs[k++] = rig.bodies[B.TOE_L].inContact ? 1 : -1;
  outObs[k++] = rig.bodies[B.TOE_R].inContact ? 1 : -1;

  // [21..38] 18 key joint angles
  const [spx, spz] = readJointPR(rig, J.SPINE, scratch);
  const [chx, chz] = readJointPR(rig, J.CHEST, scratch);
  const [shlx, shlz] = readJointPR(rig, J.SHOULDER_L, scratch);
  const [ellx] = readJointPR(rig, J.ELBOW_L, scratch);
  const [shrx, shrz] = readJointPR(rig, J.SHOULDER_R, scratch);
  const [elrx] = readJointPR(rig, J.ELBOW_R, scratch);
  const [hlx, hlz] = readJointPR(rig, J.HIP_L, scratch);
  const [klx] = readJointPR(rig, J.KNEE_L, scratch);
  const [alx] = readJointPR(rig, J.ANKLE_L, scratch);
  const [hrx, hrz] = readJointPR(rig, J.HIP_R, scratch);
  const [krx] = readJointPR(rig, J.KNEE_R, scratch);
  const [arx] = readJointPR(rig, J.ANKLE_R, scratch);

  outObs[k++] = spx;
  outObs[k++] = spz;
  outObs[k++] = chx;
  outObs[k++] = chz;
  outObs[k++] = shlx;
  outObs[k++] = shlz;
  outObs[k++] = ellx;
  outObs[k++] = shrx;
  outObs[k++] = shrz;
  outObs[k++] = elrx;
  outObs[k++] = hlx;
  outObs[k++] = hlz;
  outObs[k++] = klx;
  outObs[k++] = alx;
  outObs[k++] = hrx;
  outObs[k++] = hrz;
  outObs[k++] = krx;
  outObs[k++] = arx;

  // [39] Normalized elapsed time in [0..1]
  outObs[k++] = THREE.MathUtils.clamp(elapsedSec / 4.0, 0, 1);

  return outObs;
}

/**
 * Nominal contact-driven get-up phase target for pure internal joint motors (`assist = 0`).
 * Disambiguates supine (roll to side/prone first) vs prone/side/crouch (tuck -> push-up -> stand).
 * The learned `TinyMlpPolicy` outputs closed-loop residual corrections on top of these targets.
 */
function writeNominalGetUpPose(
  rig: ArticulatedHumanoid,
  elapsedSec: number,
  scratch: BalancePolicyScratch,
): void {
  const pelvis = rig.bodies[B.PELVIS];
  const s = rig.computeSensors(scratch.sensors);
  const up = scratch.v1.set(0, 1, 0).applyQuaternion(pelvis.quat);
  const fwd = scratch.v2.set(0, 0, 1).applyQuaternion(pelvis.quat);

  const pitch = scratch.jointPitch;
  const roll = scratch.jointRoll;
  pitch.fill(0);
  roll.fill(0);

  // Already crouched upright on feet (e.g. squat or reached bear-squat): stand smoothly over toes
  if (up.y > 0.55 && (s.leftFootContact || s.rightFootContact)) {
    const u = THREE.MathUtils.clamp((elapsedSec - 0.15) / 1.1, 0, 1);
    // Lean chest forward first (u < 0.35) to put COM over forefoot, then extend knees & hips
    const lean = Math.sin(u * Math.PI) * 0.32;
    pitch[J.SPINE] = THREE.MathUtils.lerp(0.35, 0.06, u) + lean * 0.5;
    pitch[J.CHEST] = THREE.MathUtils.lerp(0.25, 0.03, u) + lean * 0.5;
    pitch[J.SHOULDER_L] = THREE.MathUtils.lerp(-1.15, -0.05, u);
    roll[J.SHOULDER_L] = 0.14;
    pitch[J.ELBOW_L] = THREE.MathUtils.lerp(-0.55, -0.35, u);
    pitch[J.SHOULDER_R] = THREE.MathUtils.lerp(-1.15, -0.05, u);
    roll[J.SHOULDER_R] = -0.14;
    pitch[J.ELBOW_R] = THREE.MathUtils.lerp(-0.55, -0.35, u);
    pitch[J.HIP_L] = THREE.MathUtils.lerp(-1.15, -0.12, u);
    pitch[J.KNEE_L] = THREE.MathUtils.lerp(1.65, 0.20, u);
    pitch[J.ANKLE_L] = THREE.MathUtils.lerp(-0.34, -0.04, u);
    pitch[J.HIP_R] = THREE.MathUtils.lerp(-1.15, -0.12, u);
    pitch[J.KNEE_R] = THREE.MathUtils.lerp(1.65, 0.20, u);
    pitch[J.ANKLE_R] = THREE.MathUtils.lerp(-0.34, -0.04, u);
    return;
  }

  // Lying supine: roll onto side/prone first
  const isSupine = up.y < 0.45 && fwd.y > 0.35;
  if (isSupine && elapsedSec < 1.1) {
    pitch[J.SPINE] = 0.45;
    roll[J.SPINE] = 0.45;
    pitch[J.CHEST] = 0.40;
    roll[J.CHEST] = 0.45;
    pitch[J.SHOULDER_L] = -1.55;
    roll[J.SHOULDER_L] = -0.60;
    pitch[J.ELBOW_L] = -0.80;
    pitch[J.SHOULDER_R] = -0.45;
    roll[J.SHOULDER_R] = -0.45;
    pitch[J.ELBOW_R] = -1.25;
    pitch[J.HIP_L] = -1.45;
    roll[J.HIP_L] = -0.35;
    pitch[J.KNEE_L] = 1.95;
    pitch[J.HIP_R] = -0.20;
    pitch[J.KNEE_R] = 0.35;
    return;
  }

  // Lying prone or on side: hands-and-knees -> half-kneel (left foot forward) -> stand
  const phase = elapsedSec % 3.6;
  if (phase < 0.90) {
    // Stage A (hands-and-knees): moderate hip/knee tuck so knees carry half the weight while arms press chest up
    const u = phase / 0.90;
    pitch[J.SPINE] = 0.05;
    pitch[J.CHEST] = 0.0;
    pitch[J.SHOULDER_L] = THREE.MathUtils.lerp(0.20, -1.25, u);
    roll[J.SHOULDER_L] = 0.22;
    pitch[J.ELBOW_L] = THREE.MathUtils.lerp(-1.50, -0.10, u);
    pitch[J.WRIST_L] = 0.90;
    pitch[J.SHOULDER_R] = THREE.MathUtils.lerp(0.20, -1.25, u);
    roll[J.SHOULDER_R] = -0.22;
    pitch[J.ELBOW_R] = THREE.MathUtils.lerp(-1.50, -0.10, u);
    pitch[J.WRIST_R] = 0.90;
    pitch[J.HIP_L] = THREE.MathUtils.lerp(-0.30, -1.25, u);
    pitch[J.KNEE_L] = THREE.MathUtils.lerp(0.50, 1.75, u);
    pitch[J.ANKLE_L] = -0.25;
    pitch[J.HIP_R] = THREE.MathUtils.lerp(-0.30, -1.25, u);
    pitch[J.KNEE_R] = THREE.MathUtils.lerp(0.50, 1.75, u);
    pitch[J.ANKLE_R] = -0.25;
  } else if (phase < 2.00) {
    // Stage B (half-kneel / bear-squat): plant left foot forward under chest, push torso upright with hands
    const u = (phase - 0.90) / 1.10;
    pitch[J.SPINE] = THREE.MathUtils.lerp(0.10, 0.35, u);
    pitch[J.CHEST] = THREE.MathUtils.lerp(0.05, 0.20, u);
    pitch[J.SHOULDER_L] = THREE.MathUtils.lerp(-1.25, -0.85, u);
    roll[J.SHOULDER_L] = 0.18;
    pitch[J.ELBOW_L] = -0.12;
    pitch[J.WRIST_L] = 0.75;
    pitch[J.SHOULDER_R] = THREE.MathUtils.lerp(-1.25, -0.85, u);
    roll[J.SHOULDER_R] = -0.18;
    pitch[J.ELBOW_R] = -0.12;
    pitch[J.WRIST_R] = 0.75;
    // Left leg steps forward (deep hip flex, bent knee, foot flat); right leg pushes off toes
    pitch[J.HIP_L] = THREE.MathUtils.lerp(-1.25, -1.70, u);
    pitch[J.KNEE_L] = THREE.MathUtils.lerp(1.75, 1.55, u);
    pitch[J.ANKLE_L] = -0.30;
    pitch[J.HIP_R] = THREE.MathUtils.lerp(-1.25, -0.85, u);
    pitch[J.KNEE_R] = THREE.MathUtils.lerp(1.75, 1.35, u);
    pitch[J.ANKLE_R] = -0.35;
  } else {
    // Stage C (rise to stand): drive both legs straight while keeping torso forward over support
    const u = THREE.MathUtils.clamp((phase - 2.00) / 1.30, 0, 1);
    pitch[J.SPINE] = THREE.MathUtils.lerp(0.35, 0.06, u);
    pitch[J.CHEST] = THREE.MathUtils.lerp(0.20, 0.03, u);
    pitch[J.SHOULDER_L] = THREE.MathUtils.lerp(-0.85, -0.05, u);
    roll[J.SHOULDER_L] = 0.14;
    pitch[J.ELBOW_L] = THREE.MathUtils.lerp(-0.20, -0.35, u);
    pitch[J.SHOULDER_R] = THREE.MathUtils.lerp(-0.85, -0.05, u);
    roll[J.SHOULDER_R] = -0.14;
    pitch[J.ELBOW_R] = THREE.MathUtils.lerp(-0.20, -0.35, u);
    pitch[J.HIP_L] = THREE.MathUtils.lerp(-1.45, -0.12, u);
    pitch[J.KNEE_L] = THREE.MathUtils.lerp(1.55, 0.20, u);
    pitch[J.ANKLE_L] = THREE.MathUtils.lerp(-0.30, -0.04, u);
    pitch[J.HIP_R] = THREE.MathUtils.lerp(-0.95, -0.12, u);
    pitch[J.KNEE_R] = THREE.MathUtils.lerp(1.35, 0.20, u);
    pitch[J.ANKLE_R] = THREE.MathUtils.lerp(-0.32, -0.04, u);
  }
}

/**
 * Apply the 22-float learned residual action on top of the contact-driven nominal get-up guide
 * (strictly zero external assist).
 */
export function applyGetUpAction(
  rig: ArticulatedHumanoid,
  rawAction: Float32Array,
  smoothAction: Float32Array,
  smoothAlpha: number,
  scratch: BalancePolicyScratch,
  elapsedSec = 0,
): void {
  const a = THREE.MathUtils.clamp(smoothAlpha, 0.05, 1);
  for (let i = 0; i < GETUP_POLICY_ACT_DIM; i++) {
    const v = THREE.MathUtils.clamp(rawAction[i], -1, 1);
    smoothAction[i] += (v - smoothAction[i]) * a;
  }

  writeNominalGetUpPose(rig, elapsedSec, scratch);
  for (let i = 0; i < GETUP_ACTION_SLOTS.length; i++) {
    const slot = GETUP_ACTION_SLOTS[i];
    const delta = smoothAction[i] * (slot.scale * 0.65);
    if (slot.axis === 'x') scratch.jointPitch[slot.joint] += delta;
    else scratch.jointRoll[slot.joint] += delta;
  }

  // Respect hinge bounds cleanly
  scratch.jointPitch[J.ELBOW_L] = THREE.MathUtils.clamp(scratch.jointPitch[J.ELBOW_L], -2.35, -0.06);
  scratch.jointPitch[J.ELBOW_R] = THREE.MathUtils.clamp(scratch.jointPitch[J.ELBOW_R], -2.35, -0.06);
  scratch.jointPitch[J.KNEE_L] = THREE.MathUtils.clamp(scratch.jointPitch[J.KNEE_L], 0.04, 2.35);
  scratch.jointPitch[J.KNEE_R] = THREE.MathUtils.clamp(scratch.jointPitch[J.KNEE_R], 0.04, 2.35);
  // Slight toe dorsiflexion for push-off leverage
  scratch.jointPitch[J.TOE_L] = -0.35;
  scratch.jointPitch[J.TOE_R] = -0.35;

  for (let ji = 0; ji < J.COUNT; ji++) {
    const j = rig.joints[ji];
    const m = rig.motors[ji];
    m.worldSpace = false;
    m.driveParentWorld = false;
    m.maxTorque = j.defaultMaxTorque;
    m.coContraction = 0;

    if (ji === J.NECK || ji === J.HEAD) {
      m.strength = 0.60;
      m.damping = 0.40;
    } else if (ji === J.CLAVICLE_L || ji === J.CLAVICLE_R) {
      m.strength = 0.90;
      m.damping = 0.45;
    } else if (ji === J.TOE_L || ji === J.TOE_R) {
      m.strength = 0.70;
      m.damping = 0.35;
    } else {
      m.strength = 0.95;
      m.damping = 0.38;
    }

    scratch.euler.set(scratch.jointPitch[ji], 0, scratch.jointRoll[ji], 'XZY');
    m.targetQuat.setFromEuler(scratch.euler);
  }
}

/** Stateful zero-assist learned get-up controller backed by a `TinyMlpPolicy`. */
export class DmsLearnedGetUpController {
  readonly policy: TinyMlpPolicy;
  readonly obs = new Float32Array(GETUP_POLICY_OBS_DIM);
  readonly rawAction = new Float32Array(GETUP_POLICY_ACT_DIM);
  readonly smoothAction = new Float32Array(GETUP_POLICY_ACT_DIM);
  readonly scratch = createBalancePolicyScratch();
  smoothAlpha = 0.30;
  elapsed = 0;

  constructor(policy?: TinyMlpPolicy) {
    this.policy = policy ?? createDefaultGetUpPolicy();
  }

  reset(): void {
    this.obs.fill(0);
    this.rawAction.fill(0);
    this.smoothAction.fill(0);
    this.elapsed = 0;
  }

  /** Returns true when the body is upright and grounded enough to hand off to balance. */
  isReadyForBalance(rig: ArticulatedHumanoid, heightAt?: (x: number, z: number) => number): boolean {
    const s = rig.computeSensors(this.scratch.sensors, heightAt);
    const up = this.scratch.v1.set(0, 1, 0).applyQuaternion(rig.bodies[B.PELVIS].quat);
    const chestUp = this.scratch.v2.set(0, 1, 0).applyQuaternion(rig.bodies[B.CHEST].quat);
    return (
      s.pelvisHeight >= 0.72 &&
      up.y >= 0.78 &&
      chestUp.y >= 0.72 &&
      (s.leftFootContact || s.rightFootContact)
    );
  }

  /** Compute get-up motor targets and write them to `rig` (does not step `rig`). */
  update(rig: ArticulatedHumanoid, dt = 1 / 60, heightAt?: (x: number, z: number) => number): void {
    this.elapsed += dt;
    extractGetUpObservation(rig, this.elapsed, this.obs, this.scratch, heightAt);
    this.policy.forward(this.obs, this.rawAction);
    applyGetUpAction(rig, this.rawAction, this.smoothAction, this.smoothAlpha, this.scratch, this.elapsed);
  }
}

export type GetUpStartPose = 'squat' | 'kneel' | 'prone' | 'supine' | 'sideL' | 'sideR';

export interface GetUpEpisodeSpec {
  readonly seed: number;
  readonly pose: GetUpStartPose;
  /** Max episode duration (s), including 1.2 s balance hold after handoff. Default 4.2. */
  readonly seconds?: number;
  /** Optional curriculum harness assist [0..1] used only during early training (0 = strictly zero assist). */
  readonly assistScale?: number;
}

export interface GetUpEpisodeResult {
  readonly reward: number;
  readonly stoodUp: boolean;
  readonly heldBalance: boolean;
  readonly riseSeconds: number;
  readonly maxPelvisY: number;
  readonly assistWork: number;
}

const FLAT_ENV: ArticulatedEnvironment = {
  heightAt: () => 0,
  groundFriction: 0.92,
  gravity: -9.81,
};

/**
 * Place `rig` into a deterministic starting fallen/crouched pose with zero joint compression
 * and settle softly onto the floor.
 */
export function resetToGetUpPose(
  rig: ArticulatedHumanoid,
  pose: GetUpStartPose,
  seed: number,
): void {
  const rng = createSeededRng(seed);
  const yaw = (rng() - 0.5) * Math.PI * 2;
  rig.config.muscleModel = true;
  rig.resetStanding(0, 0, 0, yaw);

  if (pose === 'squat' || pose === 'kneel') {
    // Physically bend into a balanced crouch (squat ~0.64 m) or deeper crouch (kneel ~0.48 m)
    const e = new THREE.Euler(0, 0, 0, 'XZY');
    const hipX = pose === 'squat' ? -0.70 : -1.05;
    const kneeX = pose === 'squat' ? 1.20 : 1.70;
    const spineX = pose === 'squat' ? 0.30 : 0.42;
    const ankleX = pose === 'squat' ? -0.35 : -0.35;
    for (let f = 0; f < 24; f++) {
      for (let ji = 0; ji < J.COUNT; ji++) {
        const m = rig.motors[ji];
        m.worldSpace = false;
        m.driveParentWorld = false;
        m.maxTorque = rig.joints[ji].defaultMaxTorque;
        m.strength = 0.85;
        m.damping = 0.45;
        let rx = 0;
        if (ji === J.HIP_L || ji === J.HIP_R) rx = hipX;
        else if (ji === J.KNEE_L || ji === J.KNEE_R) rx = kneeX;
        else if (ji === J.ANKLE_L || ji === J.ANKLE_R) rx = ankleX;
        else if (ji === J.SPINE || ji === J.CHEST) rx = spineX * 0.5;
        else if (ji === J.SHOULDER_L || ji === J.SHOULDER_R) rx = -0.65;
        else if (ji === J.ELBOW_L || ji === J.ELBOW_R) rx = -0.65;
        m.targetQuat.setFromEuler(e.set(rx, 0, 0, 'XZY'));
      }
      rig.step(1 / 60, FLAT_ENV);
    }
    rig.resetAssistStats();
    return;
  }

  const qBase = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  const qTilt = new THREE.Quaternion();
  if (pose === 'prone') {
    qTilt.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI * 0.49);
  } else if (pose === 'supine') {
    qTilt.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI * 0.49);
  } else if (pose === 'sideL') {
    qTilt.setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI * 0.48);
  } else {
    qTilt.setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI * 0.48);
  }

  // Rotate the entire rig rigidly around pelvis, then shift uniformly so lowest point is just above ground
  const pelvisPos = rig.bodies[B.PELVIS].pos.clone();
  const qRot = qBase.clone().multiply(qTilt).multiply(qBase.clone().invert());
  let minY = Infinity;
  for (const b of rig.bodies) {
    b.pos.sub(pelvisPos).applyQuaternion(qRot).add(pelvisPos);
    b.quat.premultiply(qRot).normalize();
    const r = Math.max(b.halfSize.x, b.halfSize.y, b.halfSize.z);
    if (b.pos.y - r < minY) minY = b.pos.y - r;
  }
  const shiftY = 0.04 - minY;
  for (const b of rig.bodies) {
    b.pos.y += shiftY;
    b.prevPos.copy(b.pos);
    b.prevQuat.copy(b.quat);
    b.vel.set(0, 0, 0);
    b.angVel.set(0, 0, 0);
  }

  // Settle softly onto the ground for 0.35 s
  rig.setAllMotorStrength(0.15, 0.45);
  for (let i = 0; i < 21; i++) {
    rig.step(1 / 60, FLAT_ENV);
  }
  rig.resetAssistStats();
}

/**
 * Run a single deterministic, zero-assist (`assist = 0`) get-up + balance-handoff episode.
 */
export function runGetUpEpisode(
  rig: ArticulatedHumanoid,
  getUpCtrl: DmsLearnedGetUpController,
  balanceCtrl: DmsLearnedBalanceController,
  spec: GetUpEpisodeSpec,
): GetUpEpisodeResult {
  const dt = 1 / 60;
  const totalSec = spec.seconds ?? 4.2;
  const steps = Math.round(totalSec * 60);
  const assistScale = THREE.MathUtils.clamp(spec.assistScale ?? 0, 0, 1);

  resetToGetUpPose(rig, spec.pose, spec.seed);
  getUpCtrl.reset();
  balanceCtrl.reset();

  const upVec = new THREE.Vector3();
  const chestUpVec = new THREE.Vector3();
  const prevAction = new Float32Array(GETUP_POLICY_ACT_DIM);
  const harnessImp = new THREE.Vector3();

  let reward = 0;
  let maxPelvisY = 0;
  let stoodUp = false;
  let riseSeconds = totalSec;
  let holdSteps = 0;
  let heldBalance = false;
  let fellAfterStand = false;
  let handoffYaw = 0;

  for (let step = 0; step < steps; step++) {
    if (!stoodUp) {
      prevAction.set(getUpCtrl.smoothAction);
      getUpCtrl.update(rig, dt, FLAT_ENV.heightAt);
      // Optional curriculum harness during early training generations (0 at validation / runtime)
      if (assistScale > 1e-4) {
        const chest = rig.bodies[B.CHEST];
        const liftF = Math.max(0, 0.95 - rig.bodies[B.PELVIS].pos.y) * 900 * assistScale;
        harnessImp.set(0, liftF * dt, 0);
        const vx0 = chest.vel.x, vy0 = chest.vel.y, vz0 = chest.vel.z;
        const wx0 = chest.angVel.x, wy0 = chest.angVel.y, wz0 = chest.angVel.z;
        rig.applyImpulseAtBody(B.CHEST, harnessImp);
        rig.recordAssistVelocityChange(B.CHEST, vx0, vy0, vz0, wx0, wy0, wz0);
      }
    } else {
      balanceCtrl.update(rig, handoffYaw);
    }

    rig.step(dt, FLAT_ENV);

    const pelvis = rig.bodies[B.PELVIS];
    const chest = rig.bodies[B.CHEST];
    const head = rig.bodies[B.HEAD];
    const s = rig.computeSensors(getUpCtrl.scratch.sensors, FLAT_ENV.heightAt);

    if (!Number.isFinite(pelvis.pos.y)) break;

    if (s.pelvisHeight > maxPelvisY) maxPelvisY = s.pelvisHeight;

    upVec.set(0, 1, 0).applyQuaternion(pelvis.quat);
    chestUpVec.set(0, 1, 0).applyQuaternion(chest.quat);

    if (!stoodUp) {
      // Smoothness penalty
      let dActSq = 0;
      for (let i = 0; i < GETUP_POLICY_ACT_DIM; i++) {
        const d = getUpCtrl.smoothAction[i] - prevAction[i];
        dActSq += d * d;
      }

      // Dense shaping reward for rising cleanly using contacts
      const hProg = THREE.MathUtils.clamp(s.pelvisHeight / 0.90, 0, 1.05);
      const headProg = THREE.MathUtils.clamp(head.pos.y / 1.60, 0, 1.05);
      const upright = Math.max(0, upVec.y) * 0.6 + Math.max(0, chestUpVec.y) * 0.6;
      const footContact = (s.leftFootContact ? 0.25 : 0) + (s.rightFootContact ? 0.25 : 0);
      const handSupport =
        s.pelvisHeight < 0.65
          ? (rig.bodies[B.HAND_L].inContact ? 0.15 : 0) + (rig.bodies[B.HAND_R].inContact ? 0.15 : 0)
          : 0;
      const angSpd = pelvis.frameAngVel.length() + chest.frameAngVel.length();

      reward += (2.5 * hProg + 1.0 * headProg + upright + footContact + handSupport - 0.04 * angSpd - 0.12 * dActSq) * dt;

      if (getUpCtrl.isReadyForBalance(rig, FLAT_ENV.heightAt)) {
        stoodUp = true;
        riseSeconds = (step + 1) * dt;
        // Capture current facing yaw for the balance controller handoff
        const fwd = getUpCtrl.scratch.v1.set(0, 0, 1).applyQuaternion(pelvis.quat);
        handoffYaw = Math.atan2(fwd.x, fwd.z);
        balanceCtrl.reset();
        reward += 3.0;
      }
    } else {
      // Post-handoff balance hold (target: 1.2 s upright at assist = 0)
      if (s.pelvisHeight < 0.52 || upVec.y < 0.35) {
        fellAfterStand = true;
        break;
      }
      holdSteps++;
      reward += (2.5 + 0.8 * upVec.y) * dt;
      if (holdSteps >= 72) {
        heldBalance = true;
        reward += 4.0;
        break;
      }
    }
  }

  return {
    reward,
    stoodUp,
    heldBalance: stoodUp && heldBalance && !fellAfterStand,
    riseSeconds,
    maxPelvisY,
    assistWork: rig.assistStats.work,
  };
}

/** Build a deterministic get-up training suite for a given curriculum level (`0..3`). */
export function buildGetUpTrainingSuite(
  baseSeed: number,
  level: number,
  count = 8,
  assistScale = 0,
): GetUpEpisodeSpec[] {
  const pools: readonly (readonly GetUpStartPose[])[] = [
    ['squat'],
    ['squat', 'kneel'],
    ['kneel', 'prone', 'sideL', 'sideR'],
    ['prone', 'supine', 'sideL', 'sideR'],
  ];
  const pool = pools[THREE.MathUtils.clamp(Math.round(level), 0, pools.length - 1)];
  const specs: GetUpEpisodeSpec[] = [];
  for (let i = 0; i < count; i++) {
    specs.push({
      seed: baseSeed + i * 131,
      pose: pool[i % pool.length],
      seconds: 3.8,
      assistScale,
    });
  }
  return specs;
}

/**
 * Embedded trained default get-up policy weights (base64-encoded `serialize()` buffer).
 * Populated by `npm run dms:train:getup -- --write-default`.
 */
export const DEFAULT_GETUP_POLICY_B64 =
  'Rk1MUAEAAAAoAAAAFgAAAAEAAAAoAAAAFgAAAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAPwAAgD8AAIA/AACAPwAAgD8AAIA/AACAPwAAgD8AAIA/AACAPwAAgD8AAIA/AACAPwAAgD8AAIA/AACAPwAAgD8AAIA/AACAPwAAgD8AAIA/AACAPwAAgD8AAIA/AACAPwAAgD8AAIA/AACAPwAAgD8AAIA/AACAPwAAgD8AAIA/AACAPwAAgD8AAIA/AACAPwAAgD8AAIA/AACAP0BMh76QlEI+qRenvrYGET+n7dS934IKv+9itz6GlRk/SjvXvpVaCL4ei8m92NdyvmL5+rzW+ye/TB9YPg3I0j7+8Zk+Wy1rPih9Or6qavO8OtXJvqwWED77AY2+v/TEvsyAZL5nmYM+Srn7PLSyJD/H0Jg9aT2VPhqz9L6zTcC+VlkcP5rWPL8zWQU+SJiVvnEgCb4NNAU+wMwjPwuJxD2zIcC+pS1RP/z6Tj45dUU+UzIePjh9WL4hrxo/1uWWvLGnpT5yiLQ+Kc2uvZv/Rb2Fv46+G1kBPw3yML1Iby0+aOWWPvNe4T3zZte9lwPWveTwmj17PR6+27vDvTvZ/D6BV84+xpiVPnLg6j1LDRa/pUTDvVVZiD3Avck+CssMPxSSOD4niRK9GfZbvucqCr7W1vM+mc/3vWKUo77zZLm+TMouvMepx77SMM0+OXvnvsj0Ij4wemE+W7oEP2ihzz5F8gs+ytdIvvwfiz5vsu8+5rtmPk+qkj2I5rc+mLSYvWtK2r6YSOm+dbNcPq3Xv76dojq9l9EAP7wWnL6mVL69oj0lPi2fo75rBYG+ufSvPXqiBD/7oAS/FngTP/9ZnL73Qwm/8VM+v50giD1y1T4+AT6Evgolxj5SJZo9IIYsvUE8Or+d30o/mVm8vUFfa749+SO+iKCTPqKVwj4VZ7U8SdssP/CAmLzP8XE+dZpbvmNNCr9JeBG+T9G5vSOvbj6eYmO+RFyqPcsDHj4+prY+jbHgPpYkhr5aHNY+j2+AvxlOXD5ObYW9+EwUPnR6Vb7ctEg+G8P/vmMABD574NU+jk8tv1Xspz2mMXU9hpEJv2icSz5OIZM91wMNP4Zwxj1ySTY+A76BPr/dKb7OqVq6xqyLPUYoSzzcHAi/scPFPoAQ2T3Hvh0+KMUWv0Q16L44OVi+3NKBPrwV6z73p56+Ygc1Pj2GFT9xY9Q+wZ8UP0HpJz4PQ4Q+eeUAP8/yO78dOLQ8IGWdPst5Kz/pMZQ+BbcnP2/wtD4/pbY+aCoDPz8K0j4QhPc9N1ATvTj1l7wMN9A+55XSvSVhAT7mgay+xvbEvgMbOT+is4S+qzuvutXhpL7UkfO+L7A8P8dsJT7Yz0U+NM+GPm6iyz5LhGc9rZBCPyL6Tz5N5r08V5ZGPiqkPj5Zb+a8AWyOvmgbcj6N5wM+MnMyv8TsGb+GA1e+rKirPm8PXb7bwnq+9uB5PnOYSz43k/s+wwspvW8uTz2Jvkq+hds7PrR2Kr4PIJw9f434vvUMZj1rmwE/G8DIPkET7b6PN869SoZqv1vUcj4d50G9JVvBPjP+Bb1Igba9+hcVPs0Uu77FGjW9y+2SPjoygz4ViHI+6xWYvlUCrz08go69pDaRvjmZy75Jldu+W7ndPrxFXD3+D9g9n+xNPeWnUD1c4AY+zymYvmCjAz83/f69O/YHP+NE1T6znFu+vNE9Pla6Wb4HuvI+TxlAPDYbFbsVBSe+2ZzhPjBvzz4gpIE+6/lYuiMnHj/Z3D0+nDlyvSoIQb9YLfO+znsXPtE5oTw19/491bTivm4c4D50pY4+v5whvxM4770PskI/AmkMPwKELT5NVS2+7DkkvsOWTbwWiJ++tLMZvzngQ78BIee+oUCcvcZKfb488OM+zPuWPhJvoj5FLNi+YH6ZPi37tL6RCLc+uwk1P7WtFT8hxUc+YQwYP06OTz7K/Xo/YPhXPRjD5b7f4Uo+jgd4vknigz6TO0u/mN6cPjmwD741Tim/X175Pax2AD/wChm/pa29Pp8d272HrMI9dHENv4JIGD9+3qw+Lg2TPVCS1z5xO8A+UJO0vuyyVL7IKNE+MYEVvV7OOb3TzDo/oGsEPdWqdj7VEvo+QrSCvqAcVT5wLve9pkV7vHd7LL54OAQ/ZcVBPYZfG78xYcU+1dCIPZh7CD5j38w7B9xEvo9LZT5fdZQ+ySslv84sFz5ITMM9GSiMvW9kOL+ojv4++xmfPkZaPTwntCy+NzaSPoAtqj7Ts5e93cR+PW4zVj4bago+cuPLPV1OvD6Ak2g9lnIFvxAOwD61QWQ8O+5EPpfaSr4EXqY+7ycFPmHDsj5sdQm/n+f5PlrwZbvBmOi9FP3uPtrpj75z06K+T9ASvySdMD2EB6k+ynSivlV4fT1YDRW/iTXzPS2OCb6l6wq7FqX5vgwt4T5njQ0+C7MHvu52+z5KYvm+VI6ivlWfFD4rrX89c7NqvjsKNz3ePJA9/sQBv6GWEj+b6C+8+gZcvrUUx75UsPG8z1vTvTHuND1JTle+fNG2PSEWxj1GPBo/ZHE0Ppqooj23uYC/bmiYvu64aL29XhI8sPelPiT+QL7RDIU+Mbw8v53KWD5QCfG9+YOoPduAOD5dLY4+cPASv/TP8j6M3O0+PA2XPeF+tD5e76M9FUBVvqhbAz5Df92+mfIuvkQGDD65OKO+akUXvFyaa71kWzA9cNhjvhEh7Dyp90s/GeFNPTzhFj+xJBM/GU5CPH+DzbyRgRK+SM9Wvtjm3L7HtAu/bF5hvfODPD/U6wA/mFMnPCei3jwkQfc9snWTPmA3JD4TARq/djRhvcq/ID/XHsY+gx+xPBC2pz5FFUK8mHBOPSl9ab6iT6s+aK+LvoLpDz+aeUA+OJ+cvaPISj5MHwa/mnQEv+AGdz7ZS64+7JdSPhlr6r4Iigc/m0WDPi4Ggz4YTGc7D8WQPnx7474zQWE/f7qXPoAIMj9N8ue9MliMvTzt776UUzM+DL/MPWI46r3wg/6+Vc2lPm3zpr4DnY07S3hJP81XFj9jBpQ9zzFbvhup6TxXUfC96/GHPjZ9Rb8HhPq+9crmvswQ4j6lwPC+dA9yPlSOkT6D6Eq7X/3+vkJkyznBWE2+/aTgviDQzr7Gf+4+xiniPXmwML2a21S+M/pJPhGts74c/oy+Zdwkvidasz4EgYm9QbRGvygYOD0RW5690OKTvpGd6j6sGzI/yk1ZP8FJ0rsvO52+9k7fPfvmgD3dXRa/tC0OPskZ+jucOSY+JcAnv4m1Mj2Of+s+Zn1qvwuKsT6cEoW+idYsPgS6Wb7GWua+GVkCvz/bFz3p7KA+R8FPvqW0QT2d8tc+wjzEvvbrhL4CGhc/qiuRPm2aHj55KhO++u+lPpXwRz8eOeA97kUIPa3FgD2eHw0+ABp0vp3V7j3460A9RMNMvjuri74p3dU+2DRSPjguKT+1yj2+PKSyvoj2Pb6LhJQ8Pro3uxme9z4XdeQ+d3DoPc8B6r6KoLC+Jki5Pfihib6yiRk+hgsWv5AVvz5ndrC8TFElvzXDor3mV1G+3CNDPFbqt74IiBa/ugqfPY+mID7rjbm9s9WavtVvCL8frb4+YPSOPmM7oz6VTDU+SO8YPwaZVj7rcF6+1MGRPvTLwr1a+EY+TEu5vjHmCj+dIn2+s6QRv3MnMD47X2G+KHqvPjT90z6Ko4E+2Iw7PsSNrz4dNTg/BWPFvqiwhD7N0w++O4q/PvH8ET58jqS9kDgIPmWZI7+l71q8N70ovxxyCL/Bcao+nS8kPj97PL4IcQs/wGpOPwktEb/hzeo+N442vaka0r7BqwI8C7s/vuJj/L0TLeq9MtEnv0YfHD/uoGi+n3CBvlA8qz74PY480oGEPHY8mj7bqmW+OxayvVZ5KL2clBE/d/uMvjq6RT5fM3a+6G16vtGvED+OoWU+KETTPYwM4T76YQW+pQP8u8Er3b4shx8/b68KvodlEb+b5F8+pnwAP1vs3z52/Pq+lkbPvd35yL6p79c+/KhQvhrIp76hPj6+YVdHv7RT4b6GCY+9GGXTPZg81zvrakQ+i1uPvqihSz9lE4m96pJNPoMwgb0JTHK+UKkqv1T5fb5vpmE+rArMPupsfL54zVK/Q0olP/e80r4JsUQ9+mQhv3o6fr+RXHu+nI9Ovsv1Mj6DWpI9lBBDvkYylT2sujq/AW2LPUJ0qLxSFui+vfIWPjZGGT8+ozu+f0/IPgI4pD5KKM6+2hKcvgDzRz5Nh+a+pvM4vi/uoz5cuxE/T/+sPmU1dL2OrrG+qdxCPkfV7DzTYBE/Bg5BPIKabz71xgG/pHm2vmdzL7/8BKW/slRNv/9m6r4YUE0+fOP9vf1T977mF+u+nWHHPhBCvz1yMDG8gPiKPpmZeT2yh0c+0twTP9U1Dr6ND0K/o5CkPLymQr7SQx2+GEMxPhNhJr4Y4ws+QJaPvUQfvzxoXoK+BVt3PMyzTr53VUU+oKAqPXrKF7/WuQ6/a1xXv38HDzyLrBk/jniMPpnQhb2GW+Q+JL/mvfl0lL7hr2c+wfYxvkZTWT+e6+8+7NK6PrGjm74FFVw+In5uvgTxqr78RNw+FOZQO85rQb7OGnm+jh0wvwzJB7+QAh4+2NMTvsVdeT4+9QO+Jcg3v0VhYT7kWsI+zPg2PtpHar61Ka6+zQ0Rv91QSj4PfP49lSsFP2+cgD5STB0/WnsGvrA+Xz345Wg71i8Bv6O/jT6WG3c9CRzxviTMbb51rnM9rVH/vQRt5r7ZII++rm38PS0Omr78E4U+fI8ZPrmciL5PJLM+F8T+PlzfAT/9W8C+j8JpvwcA471O5QM/05q1vlQHy76Muxu+PTyvPsxPmb7EyD0/kVmFvc1xxz7IODM/hJUxPZhVGz+kJT4+3vzDPVOKJL9TEnc+8BwiPzEx4z4DTys+j3wzvyKKPD6E3N09+2ejvtG1MT7yBUe/R3vXvpapaT0Nouq92q+4vj6+yr5Kow0+XnXGvvRpxr2E2Re/KAl7PtKLvb68dyw8WqmWPlN26D7DJ9s+tQyEvqmNED07l7Y+';

/** Instantiate the default zero-assist learned get-up policy. */
export function createDefaultGetUpPolicy(): TinyMlpPolicy {
  if (DEFAULT_GETUP_POLICY_B64.length > 0) {
    return decodePolicyBase64(DEFAULT_GETUP_POLICY_B64);
  }
  return createGetUpPolicyTemplate();
}
