/**
 * Zero-Assist Learned Balance & Push-Recovery Policy (`src/physics/dmsBalancePolicy.ts`):
 *
 * Step 1 (R3.1) of the DMS learned motor core plan. Replaces external pelvis uprighting / height
 * "hand of god" forces with a compact, deterministic `TinyMlpPolicy` (`36 -> 32 -> 18`, ~7.1 KB,
 * `< 0.02 ms` per step) trained directly on `ArticulatedHumanoid` (XPBD + R2 muscle model) at
 * `assist = 0` via multi-core Evolution Strategies (`scripts/dms-train.ts`).
 *
 * All outputs drive internal joint motors only (`worldSpace = false`, `driveParentWorld = false`),
 * so `rig.assistStats.work` remains strictly `0`.
 */
import * as THREE from 'three';
import {
  ARTICULATED_BODY,
  ARTICULATED_JOINT,
  ArticulatedHumanoid,
  type ArticulatedEnvironment,
  type ArticulatedSensors,
} from './articulatedBody';
import {
  TinyMlpPolicy,
  type TinyMlpSpec,
} from './dmsLearnedPolicy';
import type { BvhClip, BvhJointError } from './bvhRetarget';

const B = ARTICULATED_BODY;
const J = ARTICULATED_JOINT;

export const BALANCE_POLICY_OBS_DIM = 36;
export const BALANCE_POLICY_ACT_DIM = 18;
export const BALANCE_POLICY_DEFAULT_HIDDEN = 0;

/**
 * Nominal relaxed athletic stance offsets (rad) around which the 18 policy actions operate.
 * Slightly bent knees and hips lower the COM slightly and keep joints away from hyperextension stops.
 */
interface JointActionSlot {
  readonly joint: number;
  readonly axis: 'x' | 'z';
  readonly base: number;
  readonly scale: number;
}

const ACTION_SLOTS: readonly JointActionSlot[] = [
  // Spine & chest (4)
  { joint: J.SPINE, axis: 'x', base: 0.06, scale: 0.45 },
  { joint: J.SPINE, axis: 'z', base: 0.0, scale: 0.35 },
  { joint: J.CHEST, axis: 'x', base: 0.03, scale: 0.45 },
  { joint: J.CHEST, axis: 'z', base: 0.0, scale: 0.35 },
  // Shoulders for counter-balance / arm windmill (4)
  { joint: J.SHOULDER_L, axis: 'x', base: -0.05, scale: 1.35 },
  { joint: J.SHOULDER_L, axis: 'z', base: 0.12, scale: 1.15 },
  { joint: J.SHOULDER_R, axis: 'x', base: -0.05, scale: 1.35 },
  { joint: J.SHOULDER_R, axis: 'z', base: -0.12, scale: 1.15 },
  // Left leg: hip pitch/roll, knee pitch, ankle pitch/roll (5)
  { joint: J.HIP_L, axis: 'x', base: -0.12, scale: 1.15 },
  { joint: J.HIP_L, axis: 'z', base: 0.04, scale: 0.55 },
  { joint: J.KNEE_L, axis: 'x', base: 0.20, scale: 1.15 },
  { joint: J.ANKLE_L, axis: 'x', base: -0.04, scale: 0.55 },
  { joint: J.ANKLE_L, axis: 'z', base: 0.0, scale: 0.40 },
  // Right leg: hip pitch/roll, knee pitch, ankle pitch/roll (5)
  { joint: J.HIP_R, axis: 'x', base: -0.12, scale: 1.15 },
  { joint: J.HIP_R, axis: 'z', base: -0.04, scale: 0.55 },
  { joint: J.KNEE_R, axis: 'x', base: 0.20, scale: 1.15 },
  { joint: J.ANKLE_R, axis: 'x', base: -0.04, scale: 0.55 },
  { joint: J.ANKLE_R, axis: 'z', base: 0.0, scale: 0.40 },
];

/** Scratch objects to keep `extractBalanceObservation` and `applyBalanceAction` allocation-free. */
export interface BalancePolicyScratch {
  readonly qInvHeading: THREE.Quaternion;
  readonly qLocal: THREE.Quaternion;
  readonly qRel: THREE.Quaternion;
  readonly v1: THREE.Vector3;
  readonly v2: THREE.Vector3;
  readonly euler: THREE.Euler;
  readonly jointPitch: Float32Array;
  readonly jointRoll: Float32Array;
  readonly sensors: ArticulatedSensors;
}

export function createBalancePolicyScratch(): BalancePolicyScratch {
  return {
    qInvHeading: new THREE.Quaternion(),
    qLocal: new THREE.Quaternion(),
    qRel: new THREE.Quaternion(),
    v1: new THREE.Vector3(),
    v2: new THREE.Vector3(),
    euler: new THREE.Euler(0, 0, 0, 'XZY'),
    jointPitch: new Float32Array(J.COUNT),
    jointRoll: new Float32Array(J.COUNT),
    sensors: {
      com: new THREE.Vector3(),
      comVel: new THREE.Vector3(),
      angularMomentum: new THREE.Vector3(),
      capturePoint: new THREE.Vector3(),
      pelvisHeight: 0,
      leftFootContact: false,
      rightFootContact: false,
      supportCenter: new THREE.Vector3(),
      totalMass: 0,
    },
  };
}

/**
 * Create an uninitialized (zero-weight) `TinyMlpPolicy` with the balance policy topology.
 * When `hiddenDim <= 0`, creates a single `36 -> 18` `tanh` layer (666 params, ideal for ARS).
 */
export function createBalancePolicyTemplate(hiddenDim = BALANCE_POLICY_DEFAULT_HIDDEN): TinyMlpPolicy {
  const layers: TinyMlpSpec['layers'] =
    hiddenDim > 0
      ? [
          {
            inDim: BALANCE_POLICY_OBS_DIM,
            outDim: hiddenDim,
            activation: 'tanh',
            weights: new Float32Array(hiddenDim * BALANCE_POLICY_OBS_DIM),
            biases: new Float32Array(hiddenDim),
          },
          {
            inDim: hiddenDim,
            outDim: BALANCE_POLICY_ACT_DIM,
            activation: 'tanh',
            weights: new Float32Array(BALANCE_POLICY_ACT_DIM * hiddenDim),
            biases: new Float32Array(BALANCE_POLICY_ACT_DIM),
          },
        ]
      : [
          {
            inDim: BALANCE_POLICY_OBS_DIM,
            outDim: BALANCE_POLICY_ACT_DIM,
            activation: 'tanh',
            weights: new Float32Array(BALANCE_POLICY_ACT_DIM * BALANCE_POLICY_OBS_DIM),
            biases: new Float32Array(BALANCE_POLICY_ACT_DIM),
          },
        ];

  return new TinyMlpPolicy({
    obsDim: BALANCE_POLICY_OBS_DIM,
    actionDim: BALANCE_POLICY_ACT_DIM,
    layers,
  });
}

/** Count total trainable float parameters (weights + biases across all layers). */
export function countPolicyParams(policy: TinyMlpPolicy): number {
  let total = 0;
  for (const l of policy.layers) {
    total += l.weights.length + l.biases.length;
  }
  return total;
}

/** Copy all layer weights and biases into a single flat `Float32Array`. */
export function flattenPolicyParams(policy: TinyMlpPolicy, out?: Float32Array): Float32Array {
  const n = countPolicyParams(policy);
  const dst = out && out.length === n ? out : new Float32Array(n);
  let off = 0;
  for (const l of policy.layers) {
    dst.set(l.weights, off);
    off += l.weights.length;
    dst.set(l.biases, off);
    off += l.biases.length;
  }
  return dst;
}

/** Load a flat parameter vector back into a `TinyMlpPolicy`'s layers in-place. */
export function unflattenPolicyParams(policy: TinyMlpPolicy, flat: Float32Array): void {
  let off = 0;
  for (const l of policy.layers) {
    l.weights.set(flat.subarray(off, off + l.weights.length));
    off += l.weights.length;
    l.biases.set(flat.subarray(off, off + l.biases.length));
    off += l.biases.length;
  }
}

/** Serialize a `TinyMlpPolicy` to a compact base64 string for embedding in source or JSON. */
export function encodePolicyBase64(policy: TinyMlpPolicy): string {
  const bytes = policy.serialize();
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return typeof btoa === 'function' ? btoa(bin) : Buffer.from(bytes).toString('base64');
}

/** Decode a base64 string produced by `encodePolicyBase64` into a `TinyMlpPolicy`. */
export function decodePolicyBase64(b64: string): TinyMlpPolicy {
  let bytes: Uint8Array;
  if (typeof atob === 'function') {
    const bin = atob(b64);
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  } else {
    const buf = Buffer.from(b64, 'base64');
    bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  return TinyMlpPolicy.deserialize(bytes);
}

/** Extract the pelvis heading yaw (rad) from its world-space forward (+Z) axis. */
function pelvisHeadingYaw(quat: THREE.Quaternion, tmp: THREE.Vector3): number {
  tmp.set(0, 0, 1).applyQuaternion(quat);
  const lenSq = tmp.x * tmp.x + tmp.z * tmp.z;
  return lenSq > 1e-6 ? Math.atan2(tmp.x, tmp.z) : 0;
}

/** Compute relative joint pitch (X) and roll (Z) in parent-local frame. */
function readJointPitchRoll(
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
 * Extract the 36-float heading-local, yaw-invariant balance observation from `rig`.
 * Zero heap allocations.
 */
export function extractBalanceObservation(
  rig: ArticulatedHumanoid,
  desiredYaw: number,
  outObs: Float32Array,
  scratch: BalancePolicyScratch,
  heightAt?: (x: number, z: number) => number,
): Float32Array {
  const pelvis = rig.bodies[B.PELVIS];
  const s = rig.computeSensors(scratch.sensors, heightAt);

  const yaw = pelvisHeadingYaw(pelvis.quat, scratch.v1);
  scratch.qInvHeading.setFromAxisAngle(scratch.v2.set(0, 1, 0), -yaw);

  let k = 0;
  // [0..2] Pelvis up vector in heading-local frame (encodes pitch & roll tilt directly)
  scratch.v1.set(0, 1, 0).applyQuaternion(pelvis.quat).applyQuaternion(scratch.qInvHeading);
  outObs[k++] = scratch.v1.x;
  outObs[k++] = scratch.v1.y;
  outObs[k++] = scratch.v1.z;

  // [3] Pelvis height relative to nominal standing height (~0.93 m)
  outObs[k++] = THREE.MathUtils.clamp((s.pelvisHeight - 0.93) * 2.0, -2, 2);

  // [4..6] Pelvis linear velocity in heading-local frame (scaled by 1/3)
  scratch.v1.copy(pelvis.frameVel).applyQuaternion(scratch.qInvHeading);
  outObs[k++] = THREE.MathUtils.clamp(scratch.v1.x / 3, -3, 3);
  outObs[k++] = THREE.MathUtils.clamp(scratch.v1.y / 3, -3, 3);
  outObs[k++] = THREE.MathUtils.clamp(scratch.v1.z / 3, -3, 3);

  // [7..9] Pelvis angular velocity in heading-local frame (scaled by 1/5)
  scratch.v1.copy(pelvis.frameAngVel).applyQuaternion(scratch.qInvHeading);
  outObs[k++] = THREE.MathUtils.clamp(scratch.v1.x / 5, -3, 3);
  outObs[k++] = THREE.MathUtils.clamp(scratch.v1.y / 5, -3, 3);
  outObs[k++] = THREE.MathUtils.clamp(scratch.v1.z / 5, -3, 3);

  // [10..11] Capture point offset from support center in heading-local XZ
  scratch.v1.set(s.capturePoint.x - s.supportCenter.x, 0, s.capturePoint.z - s.supportCenter.z)
    .applyQuaternion(scratch.qInvHeading);
  outObs[k++] = THREE.MathUtils.clamp(scratch.v1.x * 2, -3, 3);
  outObs[k++] = THREE.MathUtils.clamp(scratch.v1.z * 2, -3, 3);

  // [12..13] COM offset from support center in heading-local XZ
  scratch.v1.set(s.com.x - s.supportCenter.x, 0, s.com.z - s.supportCenter.z)
    .applyQuaternion(scratch.qInvHeading);
  outObs[k++] = THREE.MathUtils.clamp(scratch.v1.x * 3, -3, 3);
  outObs[k++] = THREE.MathUtils.clamp(scratch.v1.z * 3, -3, 3);

  // [14..19] Left and right foot positions relative to pelvis in heading-local XYZ
  const footL = rig.bodies[B.FOOT_L];
  const footR = rig.bodies[B.FOOT_R];
  scratch.v1.subVectors(footL.pos, pelvis.pos).applyQuaternion(scratch.qInvHeading);
  outObs[k++] = THREE.MathUtils.clamp(scratch.v1.x * 2, -2, 2);
  outObs[k++] = THREE.MathUtils.clamp((scratch.v1.y + 0.9) * 2, -2, 2);
  outObs[k++] = THREE.MathUtils.clamp(scratch.v1.z * 2, -2, 2);

  scratch.v1.subVectors(footR.pos, pelvis.pos).applyQuaternion(scratch.qInvHeading);
  outObs[k++] = THREE.MathUtils.clamp(scratch.v1.x * 2, -2, 2);
  outObs[k++] = THREE.MathUtils.clamp((scratch.v1.y + 0.9) * 2, -2, 2);
  outObs[k++] = THREE.MathUtils.clamp(scratch.v1.z * 2, -2, 2);

  // [20..21] Foot contact flags (-1 airborne, +1 grounded)
  outObs[k++] = s.leftFootContact ? 1 : -1;
  outObs[k++] = s.rightFootContact ? 1 : -1;

  // [22..33] Key joint angles (hips, knees, ankles, spine)
  const [hlx, hlz] = readJointPitchRoll(rig, J.HIP_L, scratch);
  const [klx] = readJointPitchRoll(rig, J.KNEE_L, scratch);
  const [alx, alz] = readJointPitchRoll(rig, J.ANKLE_L, scratch);
  const [hrx, hrz] = readJointPitchRoll(rig, J.HIP_R, scratch);
  const [krx] = readJointPitchRoll(rig, J.KNEE_R, scratch);
  const [arx, arz] = readJointPitchRoll(rig, J.ANKLE_R, scratch);
  const [spx, spz] = readJointPitchRoll(rig, J.SPINE, scratch);

  outObs[k++] = hlx;
  outObs[k++] = hlz;
  outObs[k++] = klx;
  outObs[k++] = alx;
  outObs[k++] = alz;
  outObs[k++] = hrx;
  outObs[k++] = hrz;
  outObs[k++] = krx;
  outObs[k++] = arx;
  outObs[k++] = arz;
  outObs[k++] = spx;
  outObs[k++] = spz;

  // [34..35] Heading error relative to desired yaw
  const yawErr = Math.atan2(Math.sin(desiredYaw - yaw), Math.cos(desiredYaw - yaw));
  outObs[k++] = Math.sin(yawErr);
  outObs[k++] = Math.cos(yawErr) - 1;

  return outObs;
}

/**
 * Apply the 18-float policy action to `rig`'s internal joint motors (zero external assist).
 * Smoothly filters actions via `smoothAlpha` to prevent high-frequency jitter.
 */
export function applyBalanceAction(
  rig: ArticulatedHumanoid,
  rawAction: Float32Array,
  smoothAction: Float32Array,
  smoothAlpha: number,
  scratch: BalancePolicyScratch,
): void {
  const a = THREE.MathUtils.clamp(smoothAlpha, 0.05, 1);
  for (let i = 0; i < BALANCE_POLICY_ACT_DIM; i++) {
    const v = THREE.MathUtils.clamp(rawAction[i], -1, 1);
    smoothAction[i] += (v - smoothAction[i]) * a;
  }

  scratch.jointPitch.fill(0);
  scratch.jointRoll.fill(0);
  for (let i = 0; i < ACTION_SLOTS.length; i++) {
    const slot = ACTION_SLOTS[i];
    const angle = slot.base + smoothAction[i] * slot.scale;
    if (slot.axis === 'x') scratch.jointPitch[slot.joint] = angle;
    else scratch.jointRoll[slot.joint] = angle;
  }

  // Clamp knee hinges inside anatomical range [0.04, 2.2]
  scratch.jointPitch[J.KNEE_L] = THREE.MathUtils.clamp(scratch.jointPitch[J.KNEE_L], 0.04, 2.2);
  scratch.jointPitch[J.KNEE_R] = THREE.MathUtils.clamp(scratch.jointPitch[J.KNEE_R], 0.04, 2.2);
  // Slight natural elbow bend
  scratch.jointPitch[J.ELBOW_L] = -0.35;
  scratch.jointPitch[J.ELBOW_R] = -0.35;

  for (let ji = 0; ji < J.COUNT; ji++) {
    const j = rig.joints[ji];
    const m = rig.motors[ji];
    m.worldSpace = false;
    m.driveParentWorld = false;
    m.maxTorque = j.defaultMaxTorque;
    m.coContraction = 0;

    if (ji === J.NECK || ji === J.HEAD) {
      m.strength = 0.55;
      m.damping = 0.35;
    } else if (ji === J.ELBOW_L || ji === J.ELBOW_R || ji === J.WRIST_L || ji === J.WRIST_R) {
      m.strength = 0.50;
      m.damping = 0.35;
    } else if (ji === J.TOE_L || ji === J.TOE_R) {
      m.strength = 0.55;
      m.damping = 0.35;
    } else if (ji === J.CLAVICLE_L || ji === J.CLAVICLE_R) {
      m.strength = 0.85;
      m.damping = 0.40;
    } else if (ji === J.SHOULDER_L || ji === J.SHOULDER_R) {
      m.strength = 0.65;
      m.damping = 0.35;
    } else if (ji === J.ANKLE_L || ji === J.ANKLE_R) {
      m.strength = 0.90;
      m.damping = 0.40;
    } else {
      m.strength = 0.90;
      m.damping = 0.35;
    }

    scratch.euler.set(scratch.jointPitch[ji], 0, scratch.jointRoll[ji], 'XZY');
    m.targetQuat.setFromEuler(scratch.euler);
  }
}

/** Stateful zero-assist learned balance controller backed by a `TinyMlpPolicy`. */
export class DmsLearnedBalanceController {
  readonly policy: TinyMlpPolicy;
  readonly obs = new Float32Array(BALANCE_POLICY_OBS_DIM);
  readonly rawAction = new Float32Array(BALANCE_POLICY_ACT_DIM);
  readonly smoothAction = new Float32Array(BALANCE_POLICY_ACT_DIM);
  readonly scratch = createBalancePolicyScratch();
  smoothAlpha = 0.35;

  constructor(policy?: TinyMlpPolicy) {
    this.policy = policy ?? createDefaultBalancePolicy();
  }

  reset(): void {
    this.obs.fill(0);
    this.rawAction.fill(0);
    this.smoothAction.fill(0);
  }

  /** Compute policy action and write internal motor targets to `rig` (does not step `rig`). */
  update(rig: ArticulatedHumanoid, desiredYaw = 0, heightAt?: (x: number, z: number) => number): void {
    extractBalanceObservation(rig, desiredYaw, this.obs, this.scratch, heightAt);
    this.policy.forward(this.obs, this.rawAction);
    applyBalanceAction(rig, this.rawAction, this.smoothAction, this.smoothAlpha, this.scratch);
  }
}

/** Seeded deterministic PRNG (Mulberry32) for reproducible training & evaluation episodes. */
export function createSeededRng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface BalanceEpisodeSpec {
  readonly seed: number;
  /** Duration in seconds (default 4.0). */
  readonly seconds?: number;
  /** Push impulse magnitude (N·s). 0 = quiet standing. */
  readonly pushImpulse: number;
  /** Push direction angle in world XZ (rad, 0 = +Z forward, PI = -Z backward). */
  readonly pushAngle: number;
  /** Time of push (seconds). */
  readonly pushTime: number;
  /** Optional second push impulse (N·s). */
  readonly push2Impulse?: number;
  readonly push2Angle?: number;
  readonly push2Time?: number;
}

export interface BalanceEpisodeResult {
  readonly reward: number;
  readonly survived: boolean;
  readonly survivedSeconds: number;
  readonly assistWork: number;
  readonly meanTiltRad: number;
  readonly meanJitter: number;
  readonly finalPelvisY: number;
  /** Mean per-joint geodesic RMS error (rad) against a BVH reference clip, when `imitation` is supplied. */
  readonly meanStyleRms?: number;
}

/** Optional BVH mocap imitation/style reward configuration for `runBalanceEpisode` (Step 5 / R7). */
export interface BvhImitationConfig {
  /** Parsed retargeted BVH clip (`parseBvhClip`). */
  readonly clip: BvhClip;
  /** Reward weight added per second (`weight * exp(-sharpness * rms^2)`). Default `0.6`. */
  readonly weight?: number;
  /** Gaussian sharpness on geodesic RMS error (rad^-2). Default `2.0`. */
  readonly sharpness?: number;
  /** Loop clip past its end. Default `true`. */
  readonly loop?: boolean;
  /** Starting time offset inside the clip (s). Default `0`. */
  readonly timeOffset?: number;
}

/**
 * Compute DeepMimic-style pose imitation reward `[0..1]` and geodesic RMS error (rad) between a live
 * `ArticulatedHumanoid` and a retargeted `BvhClip` at time `t`. Zero allocations when `errScratch` is provided.
 */
export function computeBvhPoseReward(
  rig: ArticulatedHumanoid,
  clip: BvhClip,
  t: number,
  sharpness = 2.0,
  loop = true,
  errScratch?: BvhJointError,
  quatScratch?: THREE.Quaternion[],
): { readonly reward: number; readonly rms: number } {
  const ref = quatScratch
    ? clip.sampleJointQuats(t, quatScratch, loop)
    : clip.sampleJointQuats(t, Array.from({ length: J.COUNT }, () => new THREE.Quaternion()), loop);
  const err = clip.compare(rig, ref, errScratch);
  const reward = Math.exp(-sharpness * err.rms * err.rms);
  return { reward, rms: err.rms };
}

const FLAT_ENV: ArticulatedEnvironment = {
  heightAt: () => 0,
  groundFriction: 0.88,
  gravity: -9.81,
};

/**
 * Run a single deterministic, zero-assist (`assist = 0`) balance/push-recovery episode.
 * Optionally includes a BVH mocap imitation/style reward (`imitation`) so learned policies
 * prefer human-like posture and arm/torso style alongside physical survival.
 */
export function runBalanceEpisode(
  rig: ArticulatedHumanoid,
  controller: DmsLearnedBalanceController,
  spec: BalanceEpisodeSpec,
  imitation?: BvhImitationConfig,
): BalanceEpisodeResult {
  const dt = 1 / 60;
  const totalSec = spec.seconds ?? 4.0;
  const steps = Math.round(totalSec * 60);
  const rng = createSeededRng(spec.seed);

  rig.config.muscleModel = true;
  rig.resetStanding(0, 0, 0, 0);
  rig.resetAssistStats();
  controller.reset();

  // Tiny initial angular perturbation so quiet standing isn't trivially balanced on a razor edge
  const initVx = (rng() - 0.5) * 0.08;
  const initVz = (rng() - 0.5) * 0.08;
  rig.bodies[B.PELVIS].vel.set(initVx, 0, initVz);
  rig.bodies[B.CHEST].vel.set(initVx, 0, initVz);

  const pushStep1 = Math.round(spec.pushTime * 60);
  const pushStep2 = spec.push2Time !== undefined ? Math.round(spec.push2Time * 60) : -1;
  const pushVec = new THREE.Vector3();
  const upVec = new THREE.Vector3();
  const prevAction = new Float32Array(BALANCE_POLICY_ACT_DIM);

  let reward = 0;
  let tiltSum = 0;
  let jitterSum = 0;
  let styleRmsSum = 0;
  let survivedSteps = 0;
  let fell = false;

  const styleWeight = imitation ? (imitation.weight ?? 0.6) : 0;
  const styleSharpness = imitation ? (imitation.sharpness ?? 2.0) : 2.0;
  const styleLoop = imitation ? (imitation.loop ?? true) : true;
  const styleOffset = imitation ? (imitation.timeOffset ?? 0) : 0;
  const styleErrScratch: BvhJointError | undefined = imitation
    ? { perJoint: new Float32Array(J.COUNT), rms: 0, worstJoint: 0, worst: 0 }
    : undefined;
  const styleQuatScratch: THREE.Quaternion[] | undefined = imitation
    ? Array.from({ length: J.COUNT }, () => new THREE.Quaternion())
    : undefined;

  for (let step = 0; step < steps; step++) {
    if (step === pushStep1 && spec.pushImpulse > 0) {
      pushVec.set(
        Math.sin(spec.pushAngle) * spec.pushImpulse,
        0,
        Math.cos(spec.pushAngle) * spec.pushImpulse,
      );
      rig.applyImpulseAtBody(B.CHEST, pushVec);
    }
    if (step === pushStep2 && (spec.push2Impulse ?? 0) > 0) {
      const imp2 = spec.push2Impulse!;
      const ang2 = spec.push2Angle ?? 0;
      pushVec.set(Math.sin(ang2) * imp2, 0, Math.cos(ang2) * imp2);
      rig.applyImpulseAtBody(B.CHEST, pushVec);
    }

    prevAction.set(controller.smoothAction);
    controller.update(rig, 0);
    rig.step(dt, FLAT_ENV);

    const pelvis = rig.bodies[B.PELVIS];
    const chest = rig.bodies[B.CHEST];
    const s = rig.computeSensors(controller.scratch.sensors, FLAT_ENV.heightAt);

    upVec.set(0, 1, 0).applyQuaternion(pelvis.quat);
    const pelvisUp = upVec.y;
    const tiltRad = Math.acos(THREE.MathUtils.clamp(pelvisUp, -1, 1));
    upVec.set(0, 1, 0).applyQuaternion(chest.quat);
    const chestUp = upVec.y;

    // Early termination on fall
    if (
      s.pelvisHeight < 0.52 ||
      pelvisUp < 0.35 ||
      chestUp < 0.25 ||
      !Number.isFinite(pelvis.pos.y)
    ) {
      fell = true;
      break;
    }

    survivedSteps++;
    tiltSum += tiltRad;

    // Action smoothness (delta squared)
    let actionDeltaSq = 0;
    for (let i = 0; i < BALANCE_POLICY_ACT_DIM; i++) {
      const d = controller.smoothAction[i] - prevAction[i];
      actionDeltaSq += d * d;
    }

    // Torque load penalty
    let satSum = 0;
    for (let i = 0; i < rig.motorLoad.length; i++) {
      const ld = rig.motorLoad[i];
      satSum += ld * ld;
    }
    const meanSat = satSum / rig.motorLoad.length;

    const angSpeed = pelvis.frameAngVel.length() + chest.frameAngVel.length();
    jitterSum += angSpeed;

    // Per-step dense shaping reward:
    // +1.0 alive bonus
    // + uprightness (pelvis + chest)
    // + height near nominal standing (~0.90 m)
    // - horizontal drift far from origin (allows stepping up to ~0.8 m freely)
    // - excessive angular velocity, action chattering, and motor saturation
    const hErr = Math.max(0, 0.86 - s.pelvisHeight);
    const drift = Math.hypot(s.com.x, s.com.z);
    const driftPen = Math.max(0, drift - 0.6) * 0.35;
    const footBonus = (s.leftFootContact ? 0.15 : 0) + (s.rightFootContact ? 0.15 : 0);

    let styleBonus = 0;
    if (imitation && styleWeight > 0) {
      const style = computeBvhPoseReward(
        rig,
        imitation.clip,
        step * dt + styleOffset,
        styleSharpness,
        styleLoop,
        styleErrScratch,
        styleQuatScratch,
      );
      styleRmsSum += style.rms;
      styleBonus = styleWeight * style.reward;
    }

    const stepReward =
      1.0 +
      0.8 * pelvisUp +
      0.5 * chestUp +
      footBonus +
      styleBonus -
      1.2 * tiltRad * tiltRad -
      3.5 * hErr * hErr -
      driftPen -
      0.06 * angSpeed -
      0.15 * actionDeltaSq -
      0.04 * meanSat;

    reward += stepReward * dt;
  }

  // Bonus for surviving the full episode cleanly
  if (!fell) reward += 2.0;

  return {
    reward,
    survived: !fell,
    survivedSeconds: survivedSteps * dt,
    assistWork: rig.assistStats.work,
    meanTiltRad: survivedSteps > 0 ? tiltSum / survivedSteps : Math.PI / 2,
    meanJitter: survivedSteps > 0 ? jitterSum / survivedSteps : 0,
    finalPelvisY: rig.computeSensors(controller.scratch.sensors, FLAT_ENV.heightAt).pelvisHeight,
    ...(imitation ? { meanStyleRms: survivedSteps > 0 ? styleRmsSum / survivedSteps : Math.PI } : {}),
  };
}

/** Build a deterministic suite of balanced episodes (quiet + 4-way/diagonal pushes). */
export function buildBalanceTrainingSuite(baseSeed: number, count = 10, maxImpulse = 42): BalanceEpisodeSpec[] {
  const rng = createSeededRng(baseSeed);
  const specs: BalanceEpisodeSpec[] = [];
  for (let i = 0; i < count; i++) {
    if (i === 0) {
      // Quiet standing stability check
      specs.push({
        seed: baseSeed + i * 97,
        seconds: 3.5,
        pushImpulse: 0,
        pushAngle: 0,
        pushTime: 1.0,
      });
    } else {
      // Evenly spread directions (forward, backward, left, right, diagonals) with jitter
      const angle = ((i - 1) / Math.max(1, count - 1)) * Math.PI * 2 + (rng() - 0.5) * 0.35;
      const frac = 0.3 + 0.7 * ((i - 1) / Math.max(1, count - 1));
      const impulse = maxImpulse * frac;
      specs.push({
        seed: baseSeed + i * 97,
        seconds: 3.5,
        pushImpulse: impulse,
        pushAngle: angle,
        pushTime: 0.55 + rng() * 0.35,
      });
    }
  }
  return specs;
}

/**
 * Embedded trained default balance policy weights (base64-encoded `serializeMlpPolicy` buffer).
 * Empty string falls back to a zero-weight template until populated by `scripts/dms-train.ts`.
 */
export const DEFAULT_BALANCE_POLICY_B64 =
  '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';

/** Instantiate the default zero-assist learned balance policy (falls back to zero template if untrained). */
export function createDefaultBalancePolicy(): TinyMlpPolicy {
  if (DEFAULT_BALANCE_POLICY_B64.length > 0) {
    return decodePolicyBase64(DEFAULT_BALANCE_POLICY_B64);
  }
  return createBalancePolicyTemplate();
}
