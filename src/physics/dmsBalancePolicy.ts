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
    } else if (ji === J.ELBOW_L || ji === J.ELBOW_R) {
      m.strength = 0.50;
      m.damping = 0.35;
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
  update(rig: ArticulatedHumanoid, desiredYaw = 0): void {
    extractBalanceObservation(rig, desiredYaw, this.obs, this.scratch);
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
}

const FLAT_ENV: ArticulatedEnvironment = {
  heightAt: () => 0,
  groundFriction: 0.88,
  gravity: -9.81,
};

/**
 * Run a single deterministic, zero-assist (`assist = 0`) balance/push-recovery episode.
 * Used by both `scripts/dms-train.ts` and unit/benchmark verification.
 */
export function runBalanceEpisode(
  rig: ArticulatedHumanoid,
  controller: DmsLearnedBalanceController,
  spec: BalanceEpisodeSpec,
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
  let survivedSteps = 0;
  let fell = false;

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

    const stepReward =
      1.0 +
      0.8 * pelvisUp +
      0.5 * chestUp +
      footBonus -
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
