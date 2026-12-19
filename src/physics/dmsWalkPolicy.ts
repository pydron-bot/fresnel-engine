/**
 * Zero-Assist DeepMimic-Style Residual Neural Walk Policy (`src/physics/dmsWalkPolicy.ts`):
 *
 * A compact hidden-layer MLP (`40 -> 24 -> 18`, `tanh`, ~6.1 KB, `< 0.02 ms`/step) trained directly
 * on `ArticulatedHumanoid` (21-body XPBD + R2 muscle model) with **strictly `assist = 0`** (`0.00 J`
 * external pelvis wrench) to track and walk like a real CMU BVH mocap gait cycle (`cmu-02_01-walk.bvh`).
 *
 * **How it works (Peng et al. 2018 DeepMimic residual control):**
 *  - Every fixed step `1/60 s`, the reference `BvhClip` supplies the target joint orientations at the
 *    current stride `phase` (0..1) inside `[startSec, endSec]`.
 *  - The neural net observes normalized pelvis height/tilt/velocities, foot contacts, stride phase
 *    harmonics (`sin/cos 2πφ`, `sin/cos 4πφ`), and key joint-error signals relative to the BVH frame.
 *  - It outputs 18 **residual** Euler offsets added directly onto the BVH joint targets (driving
 *    strictly internal joint motors — `worldSpace = false`, `driveParentWorld = false`).
 *
 * Pure math, zero DOM, zero per-frame allocations, deterministic.
 */
import * as THREE from 'three';
import {
  ARTICULATED_BODY,
  ARTICULATED_JOINT,
  ArticulatedHumanoid,
  type ArticulatedEnvironment,
  type ArticulatedSensors,
} from './articulatedBody';
import type { BvhClip } from './bvhRetarget';
import {
  decodePolicyBase64,
  flattenPolicyParams,
  unflattenPolicyParams,
} from './dmsBalancePolicy';
import { TinyMlpPolicy, type TinyMlpSpec } from './dmsLearnedPolicy';

const B = ARTICULATED_BODY;
const J = ARTICULATED_JOINT;

export const WALK_POLICY_OBS_DIM = 40;
export const WALK_POLICY_ACT_DIM = 18;
export const WALK_POLICY_DEFAULT_HIDDEN = 24;

/** Stride metadata for the default CMU 02_01 walk reference cycle (`[0.30 s, 1.40 s]`, 1.17 m/s). */
export const DEFAULT_WALK_REF = {
  file: 'docs/dms/references/cmu/cmu-02_01-walk.bvh',
  startSec: 0.3,
  endSec: 1.4,
  duration: 1.1,
  targetSpeed: 1.17,
} as const;

/**
 * Trained `40 -> 24 -> 18` MLP weights (`DEFAULT_WALK_POLICY_B64`), updated by
 * `npm run dms:train:walk -- --write-default`. Empty string initializes a zero-residual policy.
 */
export const DEFAULT_WALK_POLICY_B64 =
  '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';

interface WalkActionSlot {
  readonly joint: number;
  readonly axis: 'x' | 'z';
  readonly scale: number;
}

const ACTION_SLOTS: readonly WalkActionSlot[] = [
  // Spine & chest (4)
  { joint: J.SPINE, axis: 'x', scale: 0.35 },
  { joint: J.SPINE, axis: 'z', scale: 0.3 },
  { joint: J.CHEST, axis: 'x', scale: 0.35 },
  { joint: J.CHEST, axis: 'z', scale: 0.3 },
  // Shoulders (4)
  { joint: J.SHOULDER_L, axis: 'x', scale: 0.45 },
  { joint: J.SHOULDER_L, axis: 'z', scale: 0.35 },
  { joint: J.SHOULDER_R, axis: 'x', scale: 0.45 },
  { joint: J.SHOULDER_R, axis: 'z', scale: 0.35 },
  // Left leg: hip pitch/roll, knee pitch, ankle pitch/roll (5)
  { joint: J.HIP_L, axis: 'x', scale: 0.65 },
  { joint: J.HIP_L, axis: 'z', scale: 0.4 },
  { joint: J.KNEE_L, axis: 'x', scale: 0.65 },
  { joint: J.ANKLE_L, axis: 'x', scale: 0.5 },
  { joint: J.ANKLE_L, axis: 'z', scale: 0.35 },
  // Right leg: hip pitch/roll, knee pitch, ankle pitch/roll (5)
  { joint: J.HIP_R, axis: 'x', scale: 0.65 },
  { joint: J.HIP_R, axis: 'z', scale: 0.4 },
  { joint: J.KNEE_R, axis: 'x', scale: 0.65 },
  { joint: J.ANKLE_R, axis: 'x', scale: 0.5 },
  { joint: J.ANKLE_R, axis: 'z', scale: 0.35 },
];

/** 12 joints observed as (pitch, roll) error signals against the reference BVH frame (= 24 obs floats). */
const OBS_JOINTS: readonly number[] = [
  J.SPINE, J.CHEST,
  J.SHOULDER_L, J.SHOULDER_R,
  J.HIP_L, J.KNEE_L, J.ANKLE_L,
  J.HIP_R, J.KNEE_R, J.ANKLE_R,
  J.ELBOW_L, J.ELBOW_R,
];

/** Create a fresh `40 -> hidden -> 18` `tanh` MLP template (small Xavier-free zero init so start = pure BVH ref). */
export function createWalkPolicyTemplate(hiddenDim = WALK_POLICY_DEFAULT_HIDDEN): TinyMlpPolicy {
  const layers: TinyMlpSpec['layers'] =
    hiddenDim > 0
      ? [
          {
            inDim: WALK_POLICY_OBS_DIM,
            outDim: hiddenDim,
            activation: 'tanh',
            weights: new Float32Array(hiddenDim * WALK_POLICY_OBS_DIM),
            biases: new Float32Array(hiddenDim),
          },
          {
            inDim: hiddenDim,
            outDim: WALK_POLICY_ACT_DIM,
            activation: 'tanh',
            weights: new Float32Array(WALK_POLICY_ACT_DIM * hiddenDim),
            biases: new Float32Array(WALK_POLICY_ACT_DIM),
          },
        ]
      : [
          {
            inDim: WALK_POLICY_OBS_DIM,
            outDim: WALK_POLICY_ACT_DIM,
            activation: 'tanh',
            weights: new Float32Array(WALK_POLICY_ACT_DIM * WALK_POLICY_OBS_DIM),
            biases: new Float32Array(WALK_POLICY_ACT_DIM),
          },
        ];
  return new TinyMlpPolicy({ obsDim: WALK_POLICY_OBS_DIM, actionDim: WALK_POLICY_ACT_DIM, layers });
}

export function createDefaultWalkPolicy(): TinyMlpPolicy {
  if (DEFAULT_WALK_POLICY_B64.length > 0) {
    return decodePolicyBase64(DEFAULT_WALK_POLICY_B64);
  }
  return createWalkPolicyTemplate(WALK_POLICY_DEFAULT_HIDDEN);
}

/** Pre-sampled single stride cycle so runtime has zero BVH parsing overhead and exact periodic phase [0..1). */
export interface WalkReferenceCycle {
  readonly samples: number;
  readonly duration: number;
  readonly targetSpeed: number;
  /** `samples * J.COUNT * 4` quaternions (x, y, z, w). */
  readonly jointQuats: Float32Array;
  /** `samples` pelvis heights above ground (m). */
  readonly pelvisY: Float32Array;
  /** Initial pelvis orientation (x, y, z, w) at phase 0. */
  readonly startPelvisQuat: readonly [number, number, number, number];
}

export function bakeWalkReferenceCycle(
  clip: BvhClip,
  startSec = DEFAULT_WALK_REF.startSec,
  endSec = DEFAULT_WALK_REF.endSec,
  samples = 33,
): WalkReferenceCycle {
  const duration = Math.max(0.1, endSec - startSec);
  const jointQuats = new Float32Array(samples * J.COUNT * 4);
  const pelvisY = new Float32Array(samples);
  const p0 = new THREE.Vector3();
  const p1 = new THREE.Vector3();
  const q0 = new THREE.Quaternion();
  const q1 = new THREE.Quaternion();
  clip.samplePelvis(startSec, q0, p0, false);
  clip.samplePelvis(endSec, q1, p1, false);
  const targetSpeed = Math.hypot(p1.x - p0.x, p1.z - p0.z) / duration;
  const tmpQ: THREE.Quaternion[] = Array.from({ length: J.COUNT }, () => new THREE.Quaternion());
  const tmpP = new THREE.Vector3();
  const tmpPQ = new THREE.Quaternion();
  for (let s = 0; s < samples; s++) {
    const t = startSec + (s / (samples - 1)) * duration;
    clip.sampleJointQuats(t, tmpQ, false);
    clip.samplePelvis(t, tmpPQ, tmpP, false);
    pelvisY[s] = tmpP.y;
    const base = s * J.COUNT * 4;
    for (let j = 0; j < J.COUNT; j++) {
      const q = tmpQ[j];
      const o = base + j * 4;
      jointQuats[o] = q.x;
      jointQuats[o + 1] = q.y;
      jointQuats[o + 2] = q.z;
      jointQuats[o + 3] = q.w;
    }
  }
  return {
    samples,
    duration,
    targetSpeed,
    jointQuats,
    pelvisY,
    startPelvisQuat: [q0.x, q0.y, q0.z, q0.w],
  };
}

function sampleCycle(
  cycle: WalkReferenceCycle,
  phase: number,
  outQuats: THREE.Quaternion[],
  qa: THREE.Quaternion,
  qb: THREE.Quaternion,
): number {
  const u = ((phase % 1) + 1) % 1;
  const f = u * (cycle.samples - 1);
  const i0 = Math.min(cycle.samples - 2, Math.floor(f));
  const i1 = i0 + 1;
  const t = f - i0;
  const b0 = i0 * J.COUNT * 4;
  const b1 = i1 * J.COUNT * 4;
  for (let j = 0; j < J.COUNT; j++) {
    const o0 = b0 + j * 4;
    const o1 = b1 + j * 4;
    qa.set(cycle.jointQuats[o0], cycle.jointQuats[o0 + 1], cycle.jointQuats[o0 + 2], cycle.jointQuats[o0 + 3]);
    qb.set(cycle.jointQuats[o1], cycle.jointQuats[o1 + 1], cycle.jointQuats[o1 + 2], cycle.jointQuats[o1 + 3]);
    outQuats[j].copy(qa).slerp(qb, t);
  }
  return cycle.pelvisY[i0] * (1 - t) + cycle.pelvisY[i1] * t;
}

export interface WalkEpisodeResult {
  readonly steps: number;
  readonly survivedSec: number;
  readonly distanceM: number;
  readonly meanSpeedMps: number;
  readonly meanPoseRmsRad: number;
  readonly reward: number;
  readonly assistWork: number;
}

/**
 * Runtime zero-assist residual neural walking controller (`assist = 0`, pure internal joint motors).
 */
export class DmsWalkPolicyController {
  readonly policy: TinyMlpPolicy;
  readonly cycle: WalkReferenceCycle;
  phase = 0;
  private readonly obs = new Float32Array(WALK_POLICY_OBS_DIM);
  private readonly act = new Float32Array(WALK_POLICY_ACT_DIM);
  private readonly refQuats = Array.from({ length: J.COUNT }, () => new THREE.Quaternion());
  private readonly qa = new THREE.Quaternion();
  private readonly qb = new THREE.Quaternion();
  private readonly qRel = new THREE.Quaternion();
  private readonly qErr = new THREE.Quaternion();
  private readonly qRes = new THREE.Quaternion();
  private readonly qInvHeading = new THREE.Quaternion();
  private readonly v1 = new THREE.Vector3();
  private readonly v2 = new THREE.Vector3();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly jointPitch = new Float32Array(J.COUNT);
  private readonly jointRoll = new Float32Array(J.COUNT);
  private readonly sensors: ArticulatedSensors;
  lastRefPelvisY = 0.96;
  lastPoseRms = 0;

  constructor(cycle: WalkReferenceCycle, policy: TinyMlpPolicy = createDefaultWalkPolicy()) {
    this.cycle = cycle;
    this.policy = policy;
    this.sensors = new ArticulatedHumanoid().computeSensors();
  }

  reset(phase = 0): void {
    this.phase = ((phase % 1) + 1) % 1;
    this.obs.fill(0);
    this.act.fill(0);
    this.lastPoseRms = 0;
  }

  /** Advance phase and drive strictly internal joint motors for one fixed step (`assist = 0`). */
  update(rig: ArticulatedHumanoid, dt: number, desiredYaw = 0, heightAt?: (x: number, z: number) => number): void {
    this.lastRefPelvisY = sampleCycle(this.cycle, this.phase, this.refQuats, this.qa, this.qb);
    const s = rig.computeSensors(this.sensors);
    const pelvis = rig.bodies[B.PELVIS];
    const gY = heightAt ? heightAt(pelvis.pos.x, pelvis.pos.z) : 0;

    // Heading frame inverse quaternion (removes world yaw so policy works at any facing)
    this.qInvHeading.setFromAxisAngle(this.v2.set(0, 1, 0), -desiredYaw);

    const obs = this.obs;
    obs[0] = pelvis.pos.y - gY - 0.9;
    this.v1.set(0, 1, 0).applyQuaternion(pelvis.quat).applyQuaternion(this.qInvHeading);
    obs[1] = this.v1.x;
    obs[2] = this.v1.y;
    obs[3] = this.v1.z;
    this.v1.copy(s.comVel).applyQuaternion(this.qInvHeading);
    obs[4] = this.v1.x * 0.5;
    obs[5] = this.v1.y * 0.5;
    obs[6] = this.v1.z * 0.5;
    this.v1.copy(pelvis.angVel).applyQuaternion(this.qInvHeading);
    obs[7] = this.v1.x * 0.25;
    obs[8] = this.v1.y * 0.25;
    obs[9] = this.v1.z * 0.25;
    obs[10] = s.leftFootContact ? 1 : -1;
    obs[11] = s.rightFootContact ? 1 : -1;
    const a1 = this.phase * Math.PI * 2;
    obs[12] = Math.sin(a1);
    obs[13] = Math.cos(a1);
    obs[14] = Math.sin(2 * a1);
    obs[15] = Math.cos(2 * a1);

    // Measure current joint-error signals relative to the BVH reference frame
    let rmsSq = 0;
    for (let j = 0; j < J.COUNT; j++) {
      const js = rig.joints[j];
      this.qRel.copy(rig.bodies[js.parent].quat).invert().multiply(rig.bodies[js.child].quat);
      const ang = this.qRel.angleTo(this.refQuats[j]);
      rmsSq += ang * ang;
      this.qErr.copy(this.qRel).invert().multiply(this.refQuats[j]);
      this.euler.setFromQuaternion(this.qErr, 'YXZ');
      this.jointPitch[j] = this.euler.x;
      this.jointRoll[j] = this.euler.z;
    }
    this.lastPoseRms = Math.sqrt(rmsSq / J.COUNT);

    for (let k = 0; k < OBS_JOINTS.length; k++) {
      const j = OBS_JOINTS[k];
      obs[16 + k * 2] = this.jointPitch[j];
      obs[17 + k * 2] = this.jointRoll[j];
    }

    this.policy.forward(obs, this.act);

    // Accumulate residual Euler offsets per joint on top of the exact BVH reference orientation
    const resX = this.jointPitch.fill(0);
    const resZ = this.jointRoll.fill(0);
    for (let i = 0; i < ACTION_SLOTS.length; i++) {
      const sl = ACTION_SLOTS[i];
      const delta = this.act[i] * sl.scale;
      if (sl.axis === 'x') resX[sl.joint] += delta;
      else resZ[sl.joint] += delta;
    }

    const motors = rig.motors;
    for (let j = 0; j < J.COUNT; j++) {
      const m = motors[j];
      m.worldSpace = false;
      m.driveParentWorld = false;
      this.qRes.setFromEuler(this.euler.set(resX[j], 0, resZ[j], 'YXZ'));
      m.targetQuat.copy(this.refQuats[j]).multiply(this.qRes);
      const isLeg = j >= J.HIP_L && j <= J.ANKLE_R;
      const isTrunk = j === J.SPINE || j === J.CHEST;
      m.strength = isLeg ? 1.55 : isTrunk ? 1.35 : 0.85;
      m.damping = isLeg ? 0.55 : isTrunk ? 0.5 : 0.42;
      if (j === J.HIP_L || j === J.HIP_R) m.maxTorque = 300;
      else if (j === J.KNEE_L || j === J.KNEE_R) m.maxTorque = 220;
      else if (j === J.ANKLE_L || j === J.ANKLE_R) m.maxTorque = 160;
      else if (isTrunk) m.maxTorque = 220;
    }

    this.phase = (this.phase + dt / this.cycle.duration) % 1;
  }

  /** Reset a rig into the starting BVH walk pose so episodes begin smoothly without a teleport kick. */
  resetRigToStart(rig: ArticulatedHumanoid, x = 0, y = 0, z = 0, yaw = 0, phase = 0): void {
    this.reset(phase);
    rig.resetStanding(x, y, z, yaw);
    sampleCycle(this.cycle, this.phase, this.refQuats, this.qa, this.qb);
    // Warm-pose joint orientations along topological order (keeps feet grounded cleanly)
    const pelvis = rig.bodies[B.PELVIS];
    const qYaw = this.qa.setFromAxisAngle(this.v1.set(0, 1, 0), yaw);
    pelvis.quat.copy(qYaw);
    pelvis.vel.set(Math.sin(yaw) * this.cycle.targetSpeed * 0.6, 0, Math.cos(yaw) * this.cycle.targetSpeed * 0.6);
    for (let k = 0; k < rig.joints.length; k++) {
      const j = rig.joints[k];
      const pa = rig.bodies[j.parent];
      const ch = rig.bodies[j.child];
      ch.quat.copy(pa.quat).multiply(this.refQuats[k]);
      this.v1.copy(j.localAnchorA).applyQuaternion(pa.quat).add(pa.pos);
      this.v2.copy(j.localAnchorB).applyQuaternion(ch.quat);
      ch.pos.copy(this.v1).sub(this.v2);
      ch.vel.copy(pelvis.vel);
    }
    // Ground lowest foot onto y
    let minY = Infinity;
    for (const fi of [B.FOOT_L, B.FOOT_R, B.TOE_L, B.TOE_R]) {
      const fy = rig.bodies[fi].pos.y - rig.dims.ankle;
      if (fy < minY) minY = fy;
    }
    const shiftY = y - minY;
    for (const b of rig.bodies) b.pos.y += shiftY;
  }
}

/** Run one strictly zero-assist (`assist = 0`) BVH-imitation walking episode. */
export function runWalkEpisode(
  rig: ArticulatedHumanoid,
  ctrl: DmsWalkPolicyController,
  maxSeconds = 6.0,
  startPhase = 0,
  env: ArticulatedEnvironment = {},
): WalkEpisodeResult {
  const dt = 1 / 60;
  const maxSteps = Math.round(maxSeconds / dt);
  ctrl.resetRigToStart(rig, 0, 0, 0, 0, startPhase);
  rig.resetAssistStats();
  const z0 = rig.bodies[B.PELVIS].pos.z;
  const vUp = new THREE.Vector3();
  let reward = 0;
  let poseSum = 0;
  let speedSum = 0;
  let steps = 0;
  const targetSpeed = ctrl.cycle.targetSpeed;

  for (let f = 0; f < maxSteps; f++) {
    ctrl.update(rig, dt, 0, env.heightAt);
    rig.step(dt, env);
    steps++;

    const pel = rig.bodies[B.PELVIS];
    const ch = rig.bodies[B.CHEST];
    const pelUp = vUp.set(0, 1, 0).applyQuaternion(pel.quat).y;
    const chUp = vUp.set(0, 1, 0).applyQuaternion(ch.quat).y;
    const s = rig.computeSensors();
    const vFwd = s.comVel.z;
    const vLat = s.comVel.x;
    const poseRms = ctrl.lastPoseRms;

    poseSum += poseRms;
    speedSum += vFwd;

    const rPose = Math.exp(-2.5 * poseRms * poseRms);
    const rVel = Math.exp(-1.5 * ((vFwd - targetSpeed) ** 2 + vLat * vLat));
    const rH = Math.exp(-18 * (pel.pos.y - ctrl.lastRefPelvisY) ** 2);
    const rUp = Math.max(0, Math.min(1, pelUp));
    // Strong alive + forward-progress reward so staying balanced across multiple strides dominates falling fast.
    reward += (0.5 + 0.45 * rPose + 0.25 * rVel + 0.15 * rH + 0.15 * rUp) * dt;

    if (
      !Number.isFinite(pel.pos.y) ||
      s.pelvisHeight < 0.58 ||
      pelUp < 0.45 ||
      chUp < 0.35
    ) {
      break;
    }
  }

  return {
    steps,
    survivedSec: steps * dt,
    distanceM: rig.bodies[B.PELVIS].pos.z - z0,
    meanSpeedMps: steps > 0 ? speedSum / steps : 0,
    meanPoseRmsRad: steps > 0 ? poseSum / steps : Math.PI,
    reward,
    assistWork: rig.assistStats.work,
  };
}

export { flattenPolicyParams, unflattenPolicyParams };
