/**
 * Zero-Assist DeepMimic-Style Residual Neural Walk Policy v2 (`src/physics/dmsWalkPolicy.ts`):
 *
 * A compact hidden-layer MLP (`68 -> hidden -> 24`, `tanh`, strictly `assist = 0.00 J` external wrench)
 * trained directly on `ArticulatedHumanoid` (21-body XPBD + R2 muscle model) to track and walk like
 * a real BVH mocap gait cycle (default: `cmu-02_01-walk.bvh`, `[0.30 s, 1.40 s]`, `1.13 m/s`).
 *
 * **v2 upgrades:**
 *  - **Loop-smoothed reference cycle:** cross-fades the final 10% back into phase 0 and precomputes
 *    pelvis tilt, cyclic root velocity, and per-joint angular velocities for seamless mid-stride starts.
 *  - **Balance-aware observations (68):** adds CoM & ICP offsets relative to the stance foot, heading
 *    yaw error, L/R foot positions relative to pelvis, torso tilt, foot spacing, and leg joint angular
 *    velocities (derivative damping feedback).
 *  - **Expanded, smoothed actions (24):** adds spine/chest/hip yaw and elbow pitch residuals with
 *    low-pass filtering (`actionSmooth = 0.45`) to eliminate frame-to-frame motor whip & saturation.
 *  - **Built-in observation normalization:** uses `TinyMlpPolicy`'s native `obsMean`/`obsInvStd` fields.
 *  - **Optional Raibert / capture-point scaffold (`useScaffold`):** lightweight strictly internal-torque
 *    (`assist = 0.00 J`) ankle/hip/torso balance bias under the neural residual, toggleable so pure-NN
 *    and scaffolded-NN can be compared honestly head-to-head.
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

export const WALK_POLICY_OBS_DIM = 68;
export const WALK_POLICY_ACT_DIM = 24;
export const WALK_POLICY_DEFAULT_HIDDEN = 24;

/** Stride metadata for the default CMU 02_01 walk reference cycle (`[0.30 s, 1.40 s]`, ~1.13 m/s). */
export const DEFAULT_WALK_REF = {
  file: 'docs/dms/references/cmu/cmu-02_01-walk.bvh',
  startSec: 0.3,
  endSec: 1.4,
  duration: 1.1,
  targetSpeed: 1.13,
} as const;

/** Whether the default runtime uses the internal-torque capture-point balance scaffold. */
export const DEFAULT_WALK_USE_SCAFFOLD = true;

/**
 * Trained `68 -> hidden -> 24` MLP weights (`DEFAULT_WALK_POLICY_B64`), updated by
 * `npm run dms:train:walk -- --write-default`. Empty string initializes a zero-residual policy.
 */
export const DEFAULT_WALK_POLICY_B64 =
  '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';

export interface WalkScaffoldConfig {
  enabled: boolean;
  /** Stance-ankle roll feedback gain per metre of lateral ICP error. */
  ankleRollGain: number;
  /** Stance-ankle pitch feedback gain per metre of sagittal ICP error. */
  anklePitchGain: number;
  /** Hip roll capture-point foot-placement gain per metre of lateral ICP error. */
  hipRollGain: number;
  /** Hip pitch velocity feedback gain per m/s of forward speed error. */
  hipPitchGain: number;
  /** Torso upright roll/pitch feedback gain. */
  torsoRollGain: number;
  torsoPitchGain: number;
  /** Heading yaw restore gain on spine/chest yaw. */
  yawGain: number;
  /** Low-pass smoothing factor on neural residual actions (0 = frozen, 1 = unfiltered). */
  actionSmooth: number;
}

export const DEFAULT_WALK_SCAFFOLD: WalkScaffoldConfig = {
  enabled: DEFAULT_WALK_USE_SCAFFOLD,
  ankleRollGain: 1.15,
  anklePitchGain: 0.85,
  hipRollGain: 1.35,
  hipPitchGain: 0.35,
  torsoRollGain: 0.55,
  torsoPitchGain: 0.45,
  yawGain: 0.5,
  actionSmooth: 0.45,
};

interface WalkActionSlot {
  readonly joint: number;
  readonly axis: 'x' | 'y' | 'z';
  readonly scale: number;
}

const ACTION_SLOTS: readonly WalkActionSlot[] = [
  // Spine & chest (6)
  { joint: J.SPINE, axis: 'x', scale: 0.32 },
  { joint: J.SPINE, axis: 'z', scale: 0.28 },
  { joint: J.SPINE, axis: 'y', scale: 0.22 },
  { joint: J.CHEST, axis: 'x', scale: 0.32 },
  { joint: J.CHEST, axis: 'z', scale: 0.28 },
  { joint: J.CHEST, axis: 'y', scale: 0.22 },
  // Arms: shoulders (4) + elbows (2)
  { joint: J.SHOULDER_L, axis: 'x', scale: 0.42 },
  { joint: J.SHOULDER_L, axis: 'z', scale: 0.32 },
  { joint: J.SHOULDER_R, axis: 'x', scale: 0.42 },
  { joint: J.SHOULDER_R, axis: 'z', scale: 0.32 },
  { joint: J.ELBOW_L, axis: 'x', scale: 0.35 },
  { joint: J.ELBOW_R, axis: 'x', scale: 0.35 },
  // Left leg (6): hip x/z/y, knee x, ankle x/z
  { joint: J.HIP_L, axis: 'x', scale: 0.55 },
  { joint: J.HIP_L, axis: 'z', scale: 0.45 },
  { joint: J.HIP_L, axis: 'y', scale: 0.25 },
  { joint: J.KNEE_L, axis: 'x', scale: 0.58 },
  { joint: J.ANKLE_L, axis: 'x', scale: 0.48 },
  { joint: J.ANKLE_L, axis: 'z', scale: 0.40 },
  // Right leg (6): hip x/z/y, knee x, ankle x/z
  { joint: J.HIP_R, axis: 'x', scale: 0.55 },
  { joint: J.HIP_R, axis: 'z', scale: 0.45 },
  { joint: J.HIP_R, axis: 'y', scale: 0.25 },
  { joint: J.KNEE_R, axis: 'x', scale: 0.58 },
  { joint: J.ANKLE_R, axis: 'x', scale: 0.48 },
  { joint: J.ANKLE_R, axis: 'z', scale: 0.40 },
];

/** 12 joints observed as (pitch, roll) error signals against the reference BVH frame (= 24 floats). */
const OBS_JOINTS: readonly number[] = [
  J.SPINE, J.CHEST,
  J.SHOULDER_L, J.SHOULDER_R,
  J.HIP_L, J.KNEE_L, J.ANKLE_L,
  J.HIP_R, J.KNEE_R, J.ANKLE_R,
  J.ELBOW_L, J.ELBOW_R,
];

/** 6 leg joints observed as (wx, wz) relative angular velocities (= 12 floats). */
const VEL_JOINTS: readonly number[] = [
  J.HIP_L, J.KNEE_L, J.ANKLE_L,
  J.HIP_R, J.KNEE_R, J.ANKLE_R,
];

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const wrapAngle = (a: number): number => {
  let x = a;
  while (x > Math.PI) x -= Math.PI * 2;
  while (x < -Math.PI) x += Math.PI * 2;
  return x;
};

/** Create a fresh `68 -> hidden -> 24` `tanh` MLP template (zero init -> starts at pure BVH/scaffold). */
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
    const p = decodePolicyBase64(DEFAULT_WALK_POLICY_B64);
    if (p.obsDim === WALK_POLICY_OBS_DIM && p.actionDim === WALK_POLICY_ACT_DIM) return p;
  }
  return createWalkPolicyTemplate(WALK_POLICY_DEFAULT_HIDDEN);
}

/** Update a policy's native normalization buffers in-place from `(mean, std)`. */
export function setWalkPolicyObsNorm(policy: TinyMlpPolicy, mean: Float32Array, std: Float32Array): void {
  const n = Math.min(policy.obsDim, mean.length, std.length);
  for (let i = 0; i < n; i++) {
    policy.obsMean[i] = mean[i];
    policy.obsInvStd[i] = 1 / Math.max(0.05, std[i]);
  }
}

/** Pre-sampled single stride cycle with smoothed loop seam & finite-differenced velocities. */
export interface WalkReferenceCycle {
  readonly samples: number;
  readonly duration: number;
  readonly targetSpeed: number;
  /** `samples * J.COUNT * 4` quaternions (x, y, z, w). */
  readonly jointQuats: Float32Array;
  /** `samples * 4` pelvis orientation quaternions (tilt-preserving, heading-aligned to +Z). */
  readonly pelvisQuats: Float32Array;
  /** `samples * 3` cyclic pelvis linear velocities (m/s). */
  readonly pelvisVel: Float32Array;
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
  const pelvisQuats = new Float32Array(samples * 4);
  const pelvisVel = new Float32Array(samples * 3);
  const pelvisY = new Float32Array(samples);
  const rawPos = new Float32Array(samples * 3);

  const p0 = new THREE.Vector3();
  const p1 = new THREE.Vector3();
  const q0 = new THREE.Quaternion();
  const q1 = new THREE.Quaternion();
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  clip.samplePelvis(startSec, q0, p0, false);
  clip.samplePelvis(endSec, q1, p1, false);
  const dx = p1.x - p0.x;
  const dz = p1.z - p0.z;
  const targetSpeed = Math.hypot(dx, dz) / duration;
  const travelYaw = Math.hypot(dx, dz) > 1e-4 ? Math.atan2(dx, dz) : 0;
  const qInvTravel = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -travelYaw);

  const tmpQ: THREE.Quaternion[] = Array.from({ length: J.COUNT }, () => new THREE.Quaternion());
  const tmpP = new THREE.Vector3();
  const tmpPQ = new THREE.Quaternion();

  for (let s = 0; s < samples; s++) {
    const t = startSec + (s / (samples - 1)) * duration;
    clip.sampleJointQuats(t, tmpQ, false);
    clip.samplePelvis(t, tmpPQ, tmpP, false);
    pelvisY[s] = tmpP.y;
    rawPos[s * 3] = tmpP.x;
    rawPos[s * 3 + 1] = tmpP.y;
    rawPos[s * 3 + 2] = tmpP.z;

    // Remove average travel yaw so pelvis tilt matches the BVH stride relative to +Z
    tmpPQ.premultiply(qInvTravel);
    euler.setFromQuaternion(tmpPQ, 'YXZ');
    // Keep only subtle realistic pitch/roll (clamp wild mocap offsets)
    euler.x = clamp(euler.x, -0.35, 0.35);
    euler.z = clamp(euler.z, -0.35, 0.35);
    euler.y = clamp(euler.y, -0.45, 0.45);
    tmpPQ.setFromEuler(euler);
    pelvisQuats[s * 4] = tmpPQ.x;
    pelvisQuats[s * 4 + 1] = tmpPQ.y;
    pelvisQuats[s * 4 + 2] = tmpPQ.z;
    pelvisQuats[s * 4 + 3] = tmpPQ.w;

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

  // Smooth the final 10% of the stride cycle into sample 0 to eliminate the loop-seam jump!
  const blendCount = Math.max(2, Math.floor(samples * 0.1));
  const qa = new THREE.Quaternion();
  const qb = new THREE.Quaternion();
  for (let i = 0; i < blendCount; i++) {
    const s = samples - blendCount + i;
    const w = (i + 1) / blendCount; // reaches 1.0 at final sample
    const sm = w * w * (3 - 2 * w);
    pelvisY[s] = pelvisY[s] * (1 - sm) + pelvisY[0] * sm;

    qa.set(pelvisQuats[s * 4], pelvisQuats[s * 4 + 1], pelvisQuats[s * 4 + 2], pelvisQuats[s * 4 + 3]);
    qb.set(pelvisQuats[0], pelvisQuats[1], pelvisQuats[2], pelvisQuats[3]);
    qa.slerp(qb, sm);
    pelvisQuats[s * 4] = qa.x;
    pelvisQuats[s * 4 + 1] = qa.y;
    pelvisQuats[s * 4 + 2] = qa.z;
    pelvisQuats[s * 4 + 3] = qa.w;

    const bs = s * J.COUNT * 4;
    for (let j = 0; j < J.COUNT; j++) {
      const os = bs + j * 4;
      const o0 = j * 4;
      qa.set(jointQuats[os], jointQuats[os + 1], jointQuats[os + 2], jointQuats[os + 3]);
      qb.set(jointQuats[o0], jointQuats[o0 + 1], jointQuats[o0 + 2], jointQuats[o0 + 3]);
      qa.slerp(qb, sm);
      jointQuats[os] = qa.x;
      jointQuats[os + 1] = qa.y;
      jointQuats[os + 2] = qa.z;
      jointQuats[os + 3] = qa.w;
    }
  }

  // Compute smoothed heading-aligned pelvis velocity at every sample
  const stepDt = duration / (samples - 1);
  const v = new THREE.Vector3();
  for (let s = 0; s < samples; s++) {
    const sPrev = Math.max(0, s - 1);
    const sNext = Math.min(samples - 1, s + 1);
    const dtSpan = Math.max(stepDt, (sNext - sPrev) * stepDt);
    v.set(
      (rawPos[sNext * 3] - rawPos[sPrev * 3]) / dtSpan,
      (rawPos[sNext * 3 + 1] - rawPos[sPrev * 3 + 1]) / dtSpan,
      (rawPos[sNext * 3 + 2] - rawPos[sPrev * 3 + 2]) / dtSpan,
    ).applyQuaternion(qInvTravel);
    pelvisVel[s * 3] = v.x;
    pelvisVel[s * 3 + 1] = clamp(v.y, -0.8, 0.8);
    pelvisVel[s * 3 + 2] = v.z;
  }

  return {
    samples,
    duration,
    targetSpeed,
    jointQuats,
    pelvisQuats,
    pelvisVel,
    pelvisY,
    startPelvisQuat: [pelvisQuats[0], pelvisQuats[1], pelvisQuats[2], pelvisQuats[3]],
  };
}

function sampleCycle(
  cycle: WalkReferenceCycle,
  phase: number,
  outQuats: THREE.Quaternion[],
  outPelQuat: THREE.Quaternion,
  outPelVel: THREE.Vector3,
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
  qa.set(cycle.pelvisQuats[i0 * 4], cycle.pelvisQuats[i0 * 4 + 1], cycle.pelvisQuats[i0 * 4 + 2], cycle.pelvisQuats[i0 * 4 + 3]);
  qb.set(cycle.pelvisQuats[i1 * 4], cycle.pelvisQuats[i1 * 4 + 1], cycle.pelvisQuats[i1 * 4 + 2], cycle.pelvisQuats[i1 * 4 + 3]);
  outPelQuat.copy(qa).slerp(qb, t);
  outPelVel.set(
    cycle.pelvisVel[i0 * 3] * (1 - t) + cycle.pelvisVel[i1 * 3] * t,
    cycle.pelvisVel[i0 * 3 + 1] * (1 - t) + cycle.pelvisVel[i1 * 3 + 1] * t,
    cycle.pelvisVel[i0 * 3 + 2] * (1 - t) + cycle.pelvisVel[i1 * 3 + 2] * t,
  );
  return cycle.pelvisY[i0] * (1 - t) + cycle.pelvisY[i1] * t;
}

export interface WalkEpisodeResult {
  readonly steps: number;
  readonly survivedSec: number;
  readonly distanceM: number;
  readonly meanSpeedMps: number;
  readonly meanPoseRmsRad: number;
  readonly maxAbsX: number;
  readonly satRate: number;
  readonly reward: number;
  readonly assistWork: number;
}

/**
 * Runtime zero-assist residual neural walking controller (`assist = 0`, pure internal joint motors).
 */
export class DmsWalkPolicyController {
  readonly policy: TinyMlpPolicy;
  readonly cycle: WalkReferenceCycle;
  readonly scaffold: WalkScaffoldConfig;
  phase = 0;
  readonly lastObs = new Float32Array(WALK_POLICY_OBS_DIM);
  private readonly rawAct = new Float32Array(WALK_POLICY_ACT_DIM);
  private readonly act = new Float32Array(WALK_POLICY_ACT_DIM);
  private readonly prevAct = new Float32Array(WALK_POLICY_ACT_DIM);
  private readonly refQuats = Array.from({ length: J.COUNT }, () => new THREE.Quaternion());
  private readonly refPelQuat = new THREE.Quaternion();
  private readonly refPelVel = new THREE.Vector3();
  private readonly qa = new THREE.Quaternion();
  private readonly qb = new THREE.Quaternion();
  private readonly qRel = new THREE.Quaternion();
  private readonly qErr = new THREE.Quaternion();
  private readonly qRes = new THREE.Quaternion();
  private readonly qInvHeading = new THREE.Quaternion();
  private readonly v1 = new THREE.Vector3();
  private readonly v2 = new THREE.Vector3();
  private readonly v3 = new THREE.Vector3();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly jointPitch = new Float32Array(J.COUNT);
  private readonly jointRoll = new Float32Array(J.COUNT);
  private readonly resX = new Float32Array(J.COUNT);
  private readonly resY = new Float32Array(J.COUNT);
  private readonly resZ = new Float32Array(J.COUNT);
  private readonly sensors: ArticulatedSensors;
  lastRefPelvisY = 0.96;
  lastPoseRms = 0;
  lastActionRate = 0;
  lastYawErr = 0;

  constructor(
    cycle: WalkReferenceCycle,
    policy: TinyMlpPolicy = createDefaultWalkPolicy(),
    scaffold?: Partial<WalkScaffoldConfig>,
  ) {
    this.cycle = cycle;
    this.policy = policy;
    this.scaffold = { ...DEFAULT_WALK_SCAFFOLD, ...scaffold };
    this.sensors = new ArticulatedHumanoid().computeSensors();
  }

  reset(phase = 0): void {
    this.phase = ((phase % 1) + 1) % 1;
    this.lastObs.fill(0);
    this.rawAct.fill(0);
    this.act.fill(0);
    this.prevAct.fill(0);
    this.lastPoseRms = 0;
    this.lastActionRate = 0;
    this.lastYawErr = 0;
  }

  /** Advance phase and drive strictly internal joint motors for one fixed step (`assist = 0`). */
  update(rig: ArticulatedHumanoid, dt: number, desiredYaw = 0, heightAt?: (x: number, z: number) => number): void {
    this.lastRefPelvisY = sampleCycle(
      this.cycle,
      this.phase,
      this.refQuats,
      this.refPelQuat,
      this.refPelVel,
      this.qa,
      this.qb,
    );
    const s = rig.computeSensors(this.sensors);
    const pelvis = rig.bodies[B.PELVIS];
    const chest = rig.bodies[B.CHEST];
    const footL = rig.bodies[B.FOOT_L];
    const footR = rig.bodies[B.FOOT_R];
    const gY = heightAt ? heightAt(pelvis.pos.x, pelvis.pos.z) : 0;

    // Heading frame inverse quaternion (removes desiredYaw so policy works at any facing)
    this.qInvHeading.setFromAxisAngle(this.v2.set(0, 1, 0), -desiredYaw);

    // Compute current heading yaw error
    this.v1.set(0, 0, 1).applyQuaternion(pelvis.quat).applyQuaternion(this.qInvHeading);
    const yawErr = wrapAngle(Math.atan2(this.v1.x, this.v1.z));
    this.lastYawErr = yawErr;

    // Compute stance foot midpoint (average of grounded feet, or lower foot when airborne)
    let stX = 0, stZ = 0;
    if (s.leftFootContact && s.rightFootContact) {
      stX = (footL.pos.x + footR.pos.x) * 0.5;
      stZ = (footL.pos.z + footR.pos.z) * 0.5;
    } else if (s.leftFootContact) {
      stX = footL.pos.x; stZ = footL.pos.z;
    } else if (s.rightFootContact) {
      stX = footR.pos.x; stZ = footR.pos.z;
    } else {
      const useL = footL.pos.y <= footR.pos.y;
      stX = useL ? footL.pos.x : footR.pos.x;
      stZ = useL ? footL.pos.z : footR.pos.z;
    }

    // CoM & ICP offsets relative to stance foot in heading frame
    const comH = Math.max(0.4, s.com.y - gY);
    const omega0 = Math.sqrt(9.81 / comH);
    const comOffX = s.com.x - stX;
    const comOffZ = s.com.z - stZ;
    this.v1.set(comOffX, 0, comOffZ).applyQuaternion(this.qInvHeading);
    const comLat = this.v1.x;
    const comFwd = this.v1.z;

    const icpX = s.com.x + s.comVel.x / omega0 - stX;
    const icpZ = s.com.z + s.comVel.z / omega0 - stZ;
    this.v1.set(icpX, 0, icpZ).applyQuaternion(this.qInvHeading);
    const icpLat = this.v1.x;
    const icpFwd = this.v1.z;

    // Populate 68-dim observations
    const obs = this.lastObs;
    obs[0] = clamp(pelvis.pos.y - gY - 0.9, -1, 1);
    this.v1.set(0, 1, 0).applyQuaternion(pelvis.quat).applyQuaternion(this.qInvHeading);
    obs[1] = this.v1.x;
    obs[2] = this.v1.y;
    obs[3] = this.v1.z;
    const pelUpX = this.v1.x;
    const pelUpZ = this.v1.z;

    this.v1.copy(s.comVel).applyQuaternion(this.qInvHeading);
    const vLat = this.v1.x;
    const vFwd = this.v1.z;
    obs[4] = clamp(vLat * 0.5, -2, 2);
    obs[5] = clamp(this.v1.y * 0.5, -2, 2);
    obs[6] = clamp(vFwd * 0.5, -2, 2);

    this.v1.copy(pelvis.angVel).applyQuaternion(this.qInvHeading);
    obs[7] = clamp(this.v1.x * 0.25, -2, 2);
    obs[8] = clamp(this.v1.y * 0.25, -2, 2);
    obs[9] = clamp(this.v1.z * 0.25, -2, 2);

    obs[10] = s.leftFootContact ? 1 : -1;
    obs[11] = s.rightFootContact ? 1 : -1;
    const a1 = this.phase * Math.PI * 2;
    obs[12] = Math.sin(a1);
    obs[13] = Math.cos(a1);
    obs[14] = Math.sin(2 * a1);
    obs[15] = Math.cos(2 * a1);

    // Balance eyes: CoM & ICP relative to stance foot + heading yaw error
    obs[16] = clamp(comLat * 3.0, -2, 2);
    obs[17] = clamp(comFwd * 2.0, -2, 2);
    obs[18] = clamp(icpLat * 2.0, -2, 2);
    obs[19] = clamp(icpFwd * 1.5, -2, 2);
    obs[20] = clamp(yawErr, -1.5, 1.5);

    // Foot positions relative to pelvis in heading frame
    this.v1.copy(footL.pos).sub(pelvis.pos).applyQuaternion(this.qInvHeading);
    const fLx = this.v1.x, fLy = this.v1.y, fLz = this.v1.z;
    obs[21] = clamp(fLx * 2.0, -2, 2);
    obs[22] = clamp(fLy + 0.85, -2, 2);
    obs[23] = clamp(fLz * 2.0, -2, 2);
    this.v1.copy(footR.pos).sub(pelvis.pos).applyQuaternion(this.qInvHeading);
    const fRx = this.v1.x, fRy = this.v1.y, fRz = this.v1.z;
    obs[24] = clamp(fRx * 2.0, -2, 2);
    obs[25] = clamp(fRy + 0.85, -2, 2);
    obs[26] = clamp(fRz * 2.0, -2, 2);

    // Measure current joint-error signals relative to the BVH reference frame
    let rmsSq = 0;
    for (let j = 0; j < J.COUNT; j++) {
      const js = rig.joints[j];
      this.qRel.copy(rig.bodies[js.parent].quat).invert().multiply(rig.bodies[js.child].quat);
      const ang = this.qRel.angleTo(this.refQuats[j]);
      rmsSq += ang * ang;
      this.qErr.copy(this.qRel).invert().multiply(this.refQuats[j]);
      this.euler.setFromQuaternion(this.qErr, 'YXZ');
      this.jointPitch[j] = clamp(this.euler.x, -2, 2);
      this.jointRoll[j] = clamp(this.euler.z, -2, 2);
    }
    this.lastPoseRms = Math.sqrt(rmsSq / J.COUNT);

    for (let k = 0; k < OBS_JOINTS.length; k++) {
      const j = OBS_JOINTS[k];
      obs[27 + k * 2] = this.jointPitch[j];
      obs[28 + k * 2] = this.jointRoll[j];
    }

    // Leg joint relative angular velocities in parent local frame (derivative damping feedback!)
    for (let k = 0; k < VEL_JOINTS.length; k++) {
      const j = VEL_JOINTS[k];
      const js = rig.joints[j];
      this.v3.copy(rig.bodies[js.child].angVel).sub(rig.bodies[js.parent].angVel);
      this.qa.copy(rig.bodies[js.parent].quat).invert();
      this.v3.applyQuaternion(this.qa);
      obs[51 + k * 2] = clamp(this.v3.x * 0.1, -2, 2);
      obs[52 + k * 2] = clamp(this.v3.z * 0.1, -2, 2);
    }

    // Chest tilt, foot spread & forward speed error
    this.v1.set(0, 1, 0).applyQuaternion(chest.quat).applyQuaternion(this.qInvHeading);
    obs[63] = this.v1.x;
    obs[64] = this.v1.z;
    obs[65] = clamp((fLx - fRx) * 2.0, -2, 2);
    obs[66] = clamp((fLz - fRz) * 1.5, -2, 2);
    obs[67] = clamp((vFwd - this.cycle.targetSpeed) * 0.8, -2, 2);

    // Neural forward pass + low-pass smoothing to kill motor jitter
    this.prevAct.set(this.act);
    this.policy.forward(obs, this.rawAct);
    const smooth = clamp(this.scaffold.actionSmooth, 0.05, 1.0);
    let rateSq = 0;
    for (let i = 0; i < WALK_POLICY_ACT_DIM; i++) {
      this.act[i] += (this.rawAct[i] - this.act[i]) * smooth;
      const d = this.act[i] - this.prevAct[i];
      rateSq += d * d;
    }
    this.lastActionRate = rateSq / WALK_POLICY_ACT_DIM;

    // Accumulate residual Euler offsets per joint
    const resX = this.resX.fill(0);
    const resY = this.resY.fill(0);
    const resZ = this.resZ.fill(0);
    for (let i = 0; i < ACTION_SLOTS.length; i++) {
      const sl = ACTION_SLOTS[i];
      const delta = this.act[i] * sl.scale;
      if (sl.axis === 'x') resX[sl.joint] += delta;
      else if (sl.axis === 'y') resY[sl.joint] += delta;
      else resZ[sl.joint] += delta;
    }

    // Optional strictly internal-torque Raibert / capture-point balance scaffold (0.00 J assist!)
    if (this.scaffold.enabled) {
      const sc = this.scaffold;
      const vFwdErr = vFwd - this.cycle.targetSpeed;
      const latCmd = clamp(sc.hipRollGain * icpLat + 0.35 * vLat, -0.5, 0.5);
      const fwdCmd = clamp(sc.hipPitchGain * vFwdErr + 0.25 * comFwd, -0.45, 0.45);

      // Swing-leg capture-point foot placement (if grounded, apply gently; if airborne, full)
      const wL = s.leftFootContact ? 0.3 : 1.0;
      const wR = s.rightFootContact ? 0.3 : 1.0;
      // Local +Z roll leans body -X; +X pitch tilts limb backward in YXZ
      resZ[J.HIP_L] += latCmd * wL;
      resZ[J.HIP_R] += latCmd * wR;
      resX[J.HIP_L] -= fwdCmd * wL;
      resX[J.HIP_R] -= fwdCmd * wR;

      // Stance-ankle roll & pitch closed-loop stabilization
      const aRoll = clamp(sc.ankleRollGain * icpLat + 0.35 * vLat, -0.4, 0.4);
      const aPitch = clamp(sc.anklePitchGain * (icpFwd - 0.1) + 0.3 * vFwdErr, -0.35, 0.35);
      if (s.leftFootContact) {
        resZ[J.ANKLE_L] -= aRoll;
        resX[J.ANKLE_L] += aPitch;
      }
      if (s.rightFootContact) {
        resZ[J.ANKLE_R] -= aRoll;
        resX[J.ANKLE_R] += aPitch;
      }

      // Torso upright counter-lean + heading yaw hold
      const tRoll = clamp(-sc.torsoRollGain * (pelUpX + 0.35 * this.v1.x) - 0.12 * vLat, -0.3, 0.3);
      const tPitch = clamp(-sc.torsoPitchGain * (pelUpZ + 0.35 * this.v1.z - 0.04) - 0.1 * vFwdErr, -0.3, 0.3);
      resZ[J.SPINE] += tRoll * 0.6;
      resZ[J.CHEST] += tRoll * 0.4;
      resX[J.SPINE] += tPitch * 0.6;
      resX[J.CHEST] += tPitch * 0.4;
      resY[J.SPINE] -= clamp(sc.yawGain * yawErr, -0.25, 0.25) * 0.5;
      resY[J.CHEST] -= clamp(sc.yawGain * yawErr, -0.25, 0.25) * 0.5;
    }

    const motors = rig.motors;
    for (let j = 0; j < J.COUNT; j++) {
      const m = motors[j];
      m.worldSpace = false;
      m.driveParentWorld = false;
      this.qRes.setFromEuler(this.euler.set(resX[j], resY[j], resZ[j], 'YXZ'));
      m.targetQuat.copy(this.refQuats[j]).multiply(this.qRes);
      const isLeg = j >= J.HIP_L && j <= J.ANKLE_R;
      const isTrunk = j === J.SPINE || j === J.CHEST;
      m.strength = isLeg ? 1.65 : isTrunk ? 1.45 : 0.85;
      m.damping = isLeg ? 0.62 : isTrunk ? 0.55 : 0.45;
      if (j === J.HIP_L || j === J.HIP_R) m.maxTorque = 320;
      else if (j === J.KNEE_L || j === J.KNEE_R) m.maxTorque = 240;
      else if (j === J.ANKLE_L || j === J.ANKLE_R) m.maxTorque = 160;
      else if (isTrunk) m.maxTorque = 240;
    }

    this.phase = (this.phase + dt / this.cycle.duration) % 1;
  }

  /** Reset a rig smoothly into mid-stride matching BVH pelvis tilt & velocity. */
  resetRigToStart(rig: ArticulatedHumanoid, x = 0, y = 0, z = 0, yaw = 0, phase = 0): void {
    this.reset(phase);
    rig.resetStanding(x, y, z, yaw);
    sampleCycle(
      this.cycle,
      this.phase,
      this.refQuats,
      this.refPelQuat,
      this.refPelVel,
      this.qa,
      this.qb,
    );
    const pelvis = rig.bodies[B.PELVIS];
    const qYaw = this.qa.setFromAxisAngle(this.v1.set(0, 1, 0), yaw);
    pelvis.quat.copy(qYaw).multiply(this.refPelQuat);
    // Match actual BVH forward velocity at this phase (blended slightly with targetSpeed for stability)
    const vx = this.refPelVel.x * 0.5;
    const vy = this.refPelVel.y * 0.4;
    const vz = this.refPelVel.z * 0.65 + this.cycle.targetSpeed * 0.35;
    pelvis.vel.set(vx, vy, vz).applyQuaternion(qYaw);
    pelvis.angVel.set(0, 0, 0);

    for (let k = 0; k < rig.joints.length; k++) {
      const j = rig.joints[k];
      const pa = rig.bodies[j.parent];
      const ch = rig.bodies[j.child];
      ch.quat.copy(pa.quat).multiply(this.refQuats[k]);
      this.v1.copy(j.localAnchorA).applyQuaternion(pa.quat).add(pa.pos);
      this.v2.copy(j.localAnchorB).applyQuaternion(ch.quat);
      ch.pos.copy(this.v1).sub(this.v2);
      ch.vel.copy(pelvis.vel);
      ch.angVel.set(0, 0, 0);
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

const LEG_SAT_JOINTS: readonly number[] = [J.HIP_L, J.KNEE_L, J.ANKLE_L, J.HIP_R, J.KNEE_R, J.ANKLE_R];

/** Run one strictly zero-assist (`assist = 0`) BVH-imitation walking episode. */
export function runWalkEpisode(
  rig: ArticulatedHumanoid,
  ctrl: DmsWalkPolicyController,
  maxSeconds = 6.0,
  startPhase = 0,
  env: ArticulatedEnvironment = {},
  onObs?: (obs: Float32Array) => void,
): WalkEpisodeResult {
  const dt = 1 / 60;
  const maxSteps = Math.round(maxSeconds / dt);
  ctrl.resetRigToStart(rig, 0, 0, 0, 0, startPhase);
  rig.resetAssistStats();
  const z0 = rig.bodies[B.PELVIS].pos.z;
  const x0 = rig.bodies[B.PELVIS].pos.x;
  const vUp = new THREE.Vector3();
  let reward = 0;
  let poseSum = 0;
  let speedSum = 0;
  let satFrames = 0;
  let maxAbsX = 0;
  let steps = 0;
  const targetSpeed = ctrl.cycle.targetSpeed;

  for (let f = 0; f < maxSteps; f++) {
    ctrl.update(rig, dt, 0, env.heightAt);
    if (onObs) onObs(ctrl.lastObs);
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
    const latErr = Math.abs(pel.pos.x - x0);
    if (latErr > maxAbsX) maxAbsX = latErr;

    let legSat = 0;
    for (let k = 0; k < LEG_SAT_JOINTS.length; k++) {
      if (rig.motorLoad[LEG_SAT_JOINTS[k]] >= 0.99) legSat++;
    }
    satFrames += legSat / LEG_SAT_JOINTS.length;

    poseSum += poseRms;
    speedSum += vFwd;

    const rPose = Math.exp(-2.5 * poseRms * poseRms);
    const rVel = Math.exp(-1.5 * ((vFwd - targetSpeed) ** 2 + 1.5 * vLat * vLat));
    const rH = Math.exp(-18 * (pel.pos.y - ctrl.lastRefPelvisY) ** 2);
    const rUp = Math.max(0, Math.min(1, pelUp));
    const pLat = Math.min(0.4, 0.25 * latErr * latErr);
    const pYaw = Math.min(0.25, 0.15 * ctrl.lastYawErr * ctrl.lastYawErr);
    const pRate = Math.min(0.2, 0.08 * ctrl.lastActionRate);
    const pSat = 0.1 * (legSat / LEG_SAT_JOINTS.length);

    reward += (0.4 + 0.45 * rPose + 0.3 * rVel + 0.15 * rH + 0.15 * rUp - pLat - pYaw - pRate - pSat) * dt;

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
    maxAbsX,
    satRate: steps > 0 ? satFrames / steps : 0,
    reward,
    assistWork: rig.assistStats.work,
  };
}

export { flattenPolicyParams, unflattenPolicyParams };
