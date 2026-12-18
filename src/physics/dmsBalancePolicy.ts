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
