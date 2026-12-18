/**
 * Active Ragdoll Physics Module (ported onto the 6.7.0 18-bone humanoid skeleton):
 *
 * Moves beyond lifeless "sack-of-potatoes" ragdolls by combining:
 *  1. Soft Joint Limits — progressive spring-damper tendon/ligament resistance near anatomical
 *     hinge (knees, elbows) and cone (spine, neck, head) boundaries instead of hard snapping.
 *  2. NASA Neutral Body Posture (NBP) — resting microgravity muscle/tendon tension pulling joints
 *     into a natural relaxed human posture (slight torso curve, ~129° bent elbows/knees, rolled shoulders).
 *  3. Active PD Muscle Drives — Proportional-Derivative spring-damper forces tracking NBP,
 *     self-preservation poses, or live animation/IK targets (physics-animation blending).
 *  4. Rotational Impacts & Localized Joint Stress — blast/hit impulses cascade through the
 *     skeleton with rotational whip (ground-anchored feet lag while upper body pitches),
 *     temporarily weakening muscle tone and loosening heavily stressed limbs before recovery.
 *  5. Self-Preservation Reactions — impending-fall detection that extends hands toward the
 *     ground to brace, tucks the head/chin during tumbles, and curls/flails while airborne.
 *  6. Self-Collision Separation — lightweight non-adjacent sphere separation keeping limbs from
 *     clipping through the torso or each other.
 *  7. Tier-Aware Crowd Budget (`RagdollBudgetPool`) — caps simultaneous full active ragdolls
 *     per `QualityTier` (e.g. 2 on `phone`, 4 on `medium`, 8 on `ultra`) so overflow crowd
 *     ragdolls drop cleanly to lightweight Verlet + rest-height physics.
 */
import * as THREE from 'three';
import { RAGDOLL_JOINT } from '../assets/humanoid/rig';
import type { QualityTier } from '../core/quality';

/** Single source of truth for the 17 ragdoll particle indices (re-exported from `rig.ts` + `COUNT`). */
export const RAGDOLL_JOINTS = {
  ...RAGDOLL_JOINT,
  COUNT: 17,
} as const;

export type RagdollJointIndex = (typeof RAGDOLL_JOINT)[keyof typeof RAGDOLL_JOINT];

/**
 * Operating mode for the active ragdoll solver:
 *  - `'active'`   : Full active ragdoll — soft limits + NASA NBP + self-preservation bracing + impact muscle weakening.
 *  - `'animated'` : Physics-animation blending — strong PD muscle drive tracking the live IK/animation pose while reacting to hits.
 *  - `'bracing'`  : Heightened defensive self-preservation & protective muscle tension.
 *  - `'limp'`     : Classic zero-muscle ragdoll (soft limits optional via config) for direct A/B comparison.
 *  - `'simple'`   : Crowd-budget fallback — skips PD muscles, soft trig limits & self-collision (uses lightweight hinge + rest-height).
 */
export type RagdollMode = 'active' | 'animated' | 'bracing' | 'limp' | 'simple';

/** Max simultaneous full active ragdolls per quality tier (overflow crowd actors fall back to `'simple'`). */
export const RAGDOLL_ACTIVE_LIMIT: Readonly<Record<QualityTier, number>> = {
  phone: 2,
  low: 3,
  medium: 4,
  high: 6,
  ultra: 8,
};

export interface ActiveRagdollConfig {
  /** Active ragdoll behavior mode. Default `'active'`. */
  mode: RagdollMode;
  /** Enable progressive spring-damper soft joint limits (vs. simple hinge fallback). Default `true`. */
  softLimits: boolean;
  /** Strength of soft joint limit spring correction [0..1]. Default `0.55`. */
  softLimitStiffness: number;
  /** Velocity damping applied when a joint enters its soft limit zone [0..1]. Default `0.42`. */
  softLimitDamping: number;
  /** Enable NASA Neutral Body Posture resting tension. Default `true`. */
  neutralPosture: boolean;
  /** Strength of resting NBP muscle pull [0..1]. Default `0.38`. */
  neutralPostureStrength: number;
  /** Enable self-preservation reactions (hand bracing, head tuck, airborne curl/flail). Default `true`. */
  selfPreservation: boolean;
  /** Strength of active PD muscle drives [0..2]. Default `1.0`. */
  muscleStrength: number;
  /** Derivative damping of PD muscle drives [0..1]. Default `0.32`. */
  muscleDamping: number;
  /** Blend factor toward an external animation/IK target pose when supplied [0..1]. Default `0.0` (auto-0.72 in `'animated'` mode). */
  animationBlend: number;
  /** Enable impact-induced muscle weakening & temporary joint looseness/dislocation. Default `true`. */
  impactWeakening: boolean;
  /** Rate (per second) at which stunned muscle tone recovers back toward 1.0. Default `0.42`. */
  muscleRecoveryRate: number;
  /** Rate (per second) at which loosened/dislocated joints recover integrity back toward 1.0. Default `0.28`. */
  jointRecoveryRate: number;
  /** Enable non-adjacent self-collision sphere separation. Default `true`. */
  selfCollision: boolean;
  /** Enable rotational whip when applying blasts/impacts (torso pitches while ground-anchored feet lag). Default `true`. */
  rotationalImpacts: boolean;
}

export const DEFAULT_ACTIVE_RAGDOLL_CONFIG: ActiveRagdollConfig = {
  mode: 'active',
  softLimits: true,
  softLimitStiffness: 0.55,
  softLimitDamping: 0.60,
  neutralPosture: true,
  neutralPostureStrength: 0.38,
  selfPreservation: true,
  muscleStrength: 1.0,
  muscleDamping: 0.35,
  animationBlend: 0.0,
  impactWeakening: true,
  muscleRecoveryRate: 0.42,
  jointRecoveryRate: 0.28,
  selfCollision: true,
  rotationalImpacts: true,
};

export interface RagdollTelemetry {
  mode: RagdollMode;
  /** Current global muscle tone [0..1] (drops on heavy impact, recovers over time). */
  muscleTone: number;
  /** Current hand-bracing self-preservation weight [0..1]. */
  braceWeight: number;
  /** Current head-tuck self-preservation weight [0..1]. */
  headTuckWeight: number;
  /** Current airborne curl/flail weight [0..1]. */
  airborneWeight: number;
  /** Pelvis height above terrain (m). */
  heightAboveGround: number;
  /** Most recent impact energy (m/s equivalent). */
  lastImpactEnergy: number;
  /** Number of joints currently loosened/dislocated (`integrity < 0.7`). */
  weakenedJointCount: number;
}

/** One knee/elbow hinge limit of a Verlet active ragdoll (angles in rad; see `ActiveRagdollController.hingeLimits`). */
export interface RagdollHingeLimit {
  readonly parent: number;
  readonly mid: number;
  readonly child: number;
  readonly minAngle: number;
  readonly maxAngle: number;
  readonly softMargin: number;
}

/** One spine/chest/neck cone limit of a Verlet active ragdoll (half-angle in rad; see `ActiveRagdollController.coneLimits`). */
export interface RagdollConeLimit {
  readonly base: number;
  readonly pivot: number;
  readonly tip: number;
  readonly maxAngle: number;
  readonly softMargin: number;
}

interface HingeSpec {
  parent: number;
  mid: number;
  child: number;
  bendSign: 1 | -1;
  minAngle: number;
  maxAngle: number;
  softMargin: number;
  /** Precomputed cos(minAngle + softMargin) and cos(maxAngle - softMargin) for fast early-out without Math.acos. */
  cosSoftMin: number;
  cosSoftMax: number;
}

interface ConeSpec {
  base: number;
  pivot: number;
  tip: number;
  maxAngle: number;
  softMargin: number;
  /** Precomputed cos(maxAngle - softMargin) for fast early-out without Math.acos. */
  cosSoftStart: number;
}

const J = RAGDOLL_JOINT;

function mkHinge(
  parent: number,
  mid: number,
  child: number,
  bendSign: 1 | -1,
  minAngle: number,
  maxAngle: number,
  softMargin: number,
): HingeSpec {
  return {
    parent,
    mid,
    child,
    bendSign,
    minAngle,
    maxAngle,
    softMargin,
    cosSoftMin: Math.cos(minAngle + softMargin),
    cosSoftMax: Math.cos(maxAngle - softMargin),
  };
}

function mkCone(base: number, pivot: number, tip: number, maxAngle: number, softMargin: number): ConeSpec {
  return {
    base,
    pivot,
    tip,
    maxAngle,
    softMargin,
    cosSoftStart: Math.cos(maxAngle - softMargin),
  };
}

const HINGE_LIMITS: readonly HingeSpec[] = [
  mkHinge(J.L_HP, J.L_KN, J.L_FT, 1, 0.55, 2.98, 0.38),
  mkHinge(J.R_HP, J.R_KN, J.R_FT, 1, 0.55, 2.98, 0.38),
  mkHinge(J.L_SH, J.L_EL, J.L_HN, -1, 0.50, 2.96, 0.36),
  mkHinge(J.R_SH, J.R_EL, J.R_HN, -1, 0.50, 2.96, 0.36),
];

const CONE_LIMITS: readonly ConeSpec[] = [
  mkCone(J.PELVIS, J.SPINE, J.CHEST, 0.68, 0.24),
  mkCone(J.SPINE, J.CHEST, J.NECK, 0.72, 0.25),
  mkCone(J.CHEST, J.NECK, J.HEAD, 0.88, 0.28),
];

/** Non-adjacent sphere pairs [jointA, jointB, minDistance] to prevent limb-torso / limb-limb clipping. */
const SELF_COLLISION_PAIRS: readonly [number, number, number][] = [
  [J.L_HN, J.CHEST, 0.24],
  [J.R_HN, J.CHEST, 0.24],
  [J.L_HN, J.PELVIS, 0.22],
  [J.R_HN, J.PELVIS, 0.22],
  [J.L_HN, J.HEAD, 0.20],
  [J.R_HN, J.HEAD, 0.20],
  [J.L_EL, J.PELVIS, 0.22],
  [J.R_EL, J.PELVIS, 0.22],
  [J.L_KN, J.R_KN, 0.17],
  [J.L_FT, J.R_FT, 0.16],
  [J.L_KN, J.CHEST, 0.30],
  [J.R_KN, J.CHEST, 0.30],
  [J.HEAD, J.PELVIS, 0.42],
];

/** Skeleton adjacency graph (used for localized impulse BFS cascade & joint stress propagation). */
const ADJACENCY: readonly (readonly number[])[] = [
  /* 0 PELVIS */ [J.SPINE, J.L_HP, J.R_HP],
  /* 1 SPINE  */ [J.PELVIS, J.CHEST],
  /* 2 CHEST  */ [J.SPINE, J.NECK, J.L_SH, J.R_SH],
  /* 3 NECK   */ [J.CHEST, J.HEAD],
  /* 4 HEAD   */ [J.NECK],
  /* 5 L_SH   */ [J.CHEST, J.L_EL],
  /* 6 L_EL   */ [J.L_SH, J.L_HN],
  /* 7 L_HN   */ [J.L_EL],
  /* 8 R_SH   */ [J.CHEST, J.R_EL],
  /* 9 R_EL   */ [J.R_SH, J.R_HN],
  /* 10 R_HN  */ [J.R_EL],
  /* 11 L_HP  */ [J.PELVIS, J.L_KN],
  /* 12 L_KN  */ [J.L_HP, J.L_FT],
  /* 13 L_FT  */ [J.L_KN],
  /* 14 R_HP  */ [J.PELVIS, J.R_KN],
  /* 15 R_KN  */ [J.R_HP, J.R_FT],
  /* 16 R_FT  */ [J.R_KN],
];

/**
 * NASA Neutral Body Posture (NBP) local offsets relative to the torso frame
 * (origin = pelvis, +X = character left, +Y = torso up, +Z = character forward).
 * Exact bone lengths (0.30/0.28 m arms, 0.44/0.43 m legs) with ~129° relaxed elbow/knee bend.
 */
const NBP_LOCAL: readonly [number, number, number][] = [
  /* 0 PELVIS */ [0.0, 0.0, 0.0],
  /* 1 SPINE  */ [0.0, 0.218, 0.025],
  /* 2 CHEST  */ [0.0, 0.475, 0.045],
  /* 3 NECK   */ [0.0, 0.572, 0.065],
  /* 4 HEAD   */ [0.0, 0.698, 0.092],
  /* 5 L_SH   */ [0.21, 0.46, 0.02],
  /* 6 L_EL   */ [0.264, 0.178, 0.107],
  /* 7 L_HN   */ [0.197, 0.052, 0.348],
  /* 8 R_SH   */ [-0.21, 0.46, 0.02],
  /* 9 R_EL   */ [-0.264, 0.178, 0.107],
  /* 10 R_HN  */ [-0.197, 0.052, 0.348],
  /* 11 L_HP  */ [0.115, 0.0, 0.0],
  /* 12 L_KN  */ [0.141, -0.37, 0.238],
  /* 13 L_FT  */ [0.12, -0.778, 0.105],
  /* 14 R_HP  */ [-0.115, 0.0, 0.0],
  /* 15 R_KN  */ [-0.141, -0.37, 0.238],
  /* 16 R_FT  */ [-0.12, -0.778, 0.105],
];

/** Per-joint relative muscle authority (distal limbs respond faster than core torso mass). */
const JOINT_MUSCLE_WEIGHT: readonly number[] = [
  0.15, 0.65, 0.55, 0.85, 0.90,
  0.65, 1.05, 1.15, 0.65, 1.05, 1.15,
  0.45, 0.95, 0.85, 0.45, 0.95, 0.85,
];

/**
 * Stateful Active Ragdoll controller operating directly on a 17-joint Velocity-Verlet skeleton.
 * Zero per-frame heap allocations (all scratch vectors and BFS arrays are pre-allocated).
 */
export class ActiveRagdollController {
  readonly config: ActiveRagdollConfig;
  /** Global muscle tone [0..1]; stunned downward on heavy hits and recovers smoothly. */
  muscleTone = 1.0;
  /** Per-joint integrity [0..1]; drops on localized high-stress hits to simulate loose/dislocated limbs. */
  readonly jointIntegrity = new Float32Array(RAGDOLL_JOINTS.COUNT).fill(1.0);

  private braceWeight = 0;
  private headTuckWeight = 0;
  private airborneWeight = 0;
  private heightAboveGround = 0;
  private lastImpactEnergy = 0;
  private timeAccum = 0;

  // Pre-allocated target pose & scratch buffers (zero GC per frame)
  private readonly targetPose = Array.from({ length: RAGDOLL_JOINTS.COUNT }, () => new THREE.Vector3());
  private readonly basisX = new THREE.Vector3(1, 0, 0);
  private readonly basisY = new THREE.Vector3(0, 1, 0);
  private readonly basisZ = new THREE.Vector3(0, 0, 1);
  private readonly vA = new THREE.Vector3();
  private readonly vB = new THREE.Vector3();
  private readonly vC = new THREE.Vector3();
  private readonly vD = new THREE.Vector3();
  private readonly com = new THREE.Vector3();
  private readonly comVel = new THREE.Vector3();
  private readonly hopDist = new Int8Array(RAGDOLL_JOINTS.COUNT);
  private readonly bfsQueue = new Int8Array(RAGDOLL_JOINTS.COUNT);

  /**
   * Per-joint muscle authority for this ragdoll (17 entries, copied from the shared defaults).
   * Edit with {@link setMuscleWeight}; {@link resetTuning} restores the defaults.
   */
  readonly muscleWeights = Float32Array.from(JOINT_MUSCLE_WEIGHT);
  /** Per-instance knee/elbow hinge limits (order: L knee, R knee, L elbow, R elbow). */
  private readonly hinges: HingeSpec[] = HINGE_LIMITS.map((h) => ({ ...h }));
  /** Per-instance spine/chest/neck cone limits (order: spine, chest, neck). */
  private readonly cones: ConeSpec[] = CONE_LIMITS.map((c) => ({ ...c }));

  constructor(config?: Partial<ActiveRagdollConfig>) {
    this.config = { ...DEFAULT_ACTIVE_RAGDOLL_CONFIG, ...config };
  }

  /** Read-only view of this ragdoll's hinge limits (rad). */
  get hingeLimits(): readonly RagdollHingeLimit[] {
    return this.hinges;
  }

  /** Read-only view of this ragdoll's cone limits (rad). */
  get coneLimits(): readonly RagdollConeLimit[] {
    return this.cones;
  }

  /** Set one joint's muscle authority (`0..2`; defaults are `0.15..1.15`). */
  setMuscleWeight(jointIndex: number, weight: number): void {
    if (jointIndex < 0 || jointIndex >= RAGDOLL_JOINTS.COUNT) return;
    this.muscleWeights[jointIndex] = THREE.MathUtils.clamp(weight, 0, 2);
  }

  /**
   * Change one hinge limit (see {@link hingeLimits} for the order). Angles in rad, kept ordered
   * (`minAngle <= maxAngle`) and inside `0..π`; the soft margin is capped to half the range.
   */
  setHingeLimit(index: number, patch: { minAngle?: number; maxAngle?: number; softMargin?: number }): void {
    const h = this.hinges[index];
    if (!h) return;
    let lo = THREE.MathUtils.clamp(patch.minAngle ?? h.minAngle, 0, Math.PI);
    let hi = THREE.MathUtils.clamp(patch.maxAngle ?? h.maxAngle, 0, Math.PI);
    if (lo > hi) {
      if (patch.minAngle !== undefined && patch.maxAngle === undefined) hi = lo;
      else lo = hi;
    }
    h.minAngle = lo;
    h.maxAngle = hi;
    h.softMargin = THREE.MathUtils.clamp(patch.softMargin ?? h.softMargin, 0, (hi - lo) * 0.5);
    h.cosSoftMin = Math.cos(lo + h.softMargin);
    h.cosSoftMax = Math.cos(hi - h.softMargin);
  }

  /** Change one cone limit's half-angle (rad, `0.05..π`) and soft margin (capped below the half-angle). */
  setConeLimit(index: number, patch: { maxAngle?: number; softMargin?: number }): void {
    const c = this.cones[index];
    if (!c) return;
    c.maxAngle = THREE.MathUtils.clamp(patch.maxAngle ?? c.maxAngle, 0.05, Math.PI);
    c.softMargin = THREE.MathUtils.clamp(patch.softMargin ?? c.softMargin, 0, c.maxAngle * 0.9);
    c.cosSoftStart = Math.cos(c.maxAngle - c.softMargin);
  }

  /** Restore this ragdoll's per-joint muscle weights and hinge/cone limits to the shared defaults. */
  resetTuning(): void {
    this.muscleWeights.set(JOINT_MUSCLE_WEIGHT);
    for (let i = 0; i < this.hinges.length; i++) Object.assign(this.hinges[i], HINGE_LIMITS[i]);
    for (let i = 0; i < this.cones.length; i++) Object.assign(this.cones[i], CONE_LIMITS[i]);
  }

  /** Update partial configuration live (e.g. from HUD controls or crowd budget pool). */
  configure(partial: Partial<ActiveRagdollConfig>): void {
    Object.assign(this.config, partial);
  }

  /** Reset muscle tone, joint integrity, and reaction weights (e.g. on stand-up or respawn). */
  reset(): void {
    this.muscleTone = 1.0;
    this.jointIntegrity.fill(1.0);
    this.braceWeight = 0;
    this.headTuckWeight = 0;
    this.airborneWeight = 0;
    this.lastImpactEnergy = 0;
  }

  /** Manually loosen or "dislocate" a specific joint (`integrity` in `[0..1]`, e.g. `0.15` = very loose). */
  setJointIntegrity(jointIndex: number, integrity: number): void {
    if (jointIndex < 0 || jointIndex >= RAGDOLL_JOINTS.COUNT) return;
    this.jointIntegrity[jointIndex] = THREE.MathUtils.clamp(integrity, 0, 1);
  }

  /** True when the solver is running full soft limits (rather than `'simple'` crowd fallback). */
  get usesSoftLimits(): boolean {
    return this.config.mode !== 'simple' && this.config.softLimits;
  }

  /** Current pelvis velocity (m/s) captured on the last muscle step, for twist/lag posing. */
  getPelvisVelocity(out = new THREE.Vector3()): THREE.Vector3 {
    return out.copy(this.comVel);
  }

  /**
   * Apply a localized or blast impulse with realistic rotational whip & impact-based muscle weakening.
   * Propagates through the skeleton graph with hop attenuation, and when `rotationalImpacts` is enabled,
   * adds a torque-like pitch/spin around the center of mass (so a torso hit whips shoulders back while
   * ground-anchored feet lag or kick forward).
   */
  applyImpulseAtJoint(
    joints: readonly THREE.Vector3[],
    prevJoints: readonly THREE.Vector3[],
    jointIndex: number,
    impulseDir: THREE.Vector3,
    strength: number,
    substepDt: number,
    heightAt?: (x: number, z: number) => number,
  ): void {
    const idx = THREE.MathUtils.clamp(Math.round(jointIndex), 0, RAGDOLL_JOINTS.COUNT - 1);
    const d = this.vA.copy(impulseDir);
    if (d.lengthSq() < 1e-8) d.set(0, 0, 1);
    else d.normalize();

    this.hopDist.fill(-1);
    this.hopDist[idx] = 0;
    let qHead = 0;
    let qTail = 0;
    this.bfsQueue[qTail++] = idx;
    while (qHead < qTail) {
      const cur = this.bfsQueue[qHead++];
      const nextDist = this.hopDist[cur] + 1;
      for (const nb of ADJACENCY[cur]) {
        if (this.hopDist[nb] === -1) {
          this.hopDist[nb] = nextDist;
          this.bfsQueue[qTail++] = nb;
        }
      }
    }

    this.com.set(0, 0, 0);
    for (let i = 0; i < RAGDOLL_JOINTS.COUNT; i++) this.com.add(joints[i]);
    this.com.multiplyScalar(1 / RAGDOLL_JOINTS.COUNT);

    const rHit = this.vB.subVectors(joints[idx], this.com);
    const torqueAxis = this.vC.crossVectors(rHit, d);
    const hasTorque = this.config.rotationalImpacts && torqueAxis.lengthSq() > 1e-4;
    if (hasTorque) torqueAxis.normalize();

    for (let i = 0; i < RAGDOLL_JOINTS.COUNT; i++) {
      const hops = this.hopDist[i] < 0 ? 5 : this.hopDist[i];
      let w = Math.pow(0.72, hops);
      if (this.config.rotationalImpacts && heightAt && (i === J.L_FT || i === J.R_FT)) {
        const clearance = joints[i].y - heightAt(joints[i].x, joints[i].z);
        if (clearance < 0.22) w *= 0.32;
      }

      let ix = d.x * strength * w;
      let iy = d.y * strength * w;
      let iz = d.z * strength * w;

      if (hasTorque) {
        const rel = this.vD.subVectors(joints[i], this.com);
        const whip = strength * 0.42;
        ix += (torqueAxis.y * rel.z - torqueAxis.z * rel.y) * whip;
        iy += (torqueAxis.z * rel.x - torqueAxis.x * rel.z) * whip;
        iz += (torqueAxis.x * rel.y - torqueAxis.y * rel.x) * whip;
      }

      prevJoints[i].x -= ix * substepDt;
      prevJoints[i].y -= iy * substepDt;
      prevJoints[i].z -= iz * substepDt;
    }

    this.recordImpact(idx, strength);
  }

  /** Register an impact event to drive impact-based muscle weakening and localized limb looseness. */
  recordImpact(jointIndex: number, energy: number): void {
    const absE = Math.abs(energy);
    this.lastImpactEnergy = absE;
    if (!this.config.impactWeakening || absE < 1.5) return;

    const stun = THREE.MathUtils.clamp((absE - 1.5) / 11.0, 0, 0.85);
    this.muscleTone = Math.max(0.12, this.muscleTone - stun);

    if (absE >= 6.5 && jointIndex >= 0 && jointIndex < RAGDOLL_JOINTS.COUNT) {
      const dmg = THREE.MathUtils.clamp((absE - 5.5) / 9.0, 0.15, 0.85);
      this.jointIntegrity[jointIndex] = Math.max(0.12, this.jointIntegrity[jointIndex] - dmg);
      for (const nb of ADJACENCY[jointIndex]) {
        this.jointIntegrity[nb] = Math.max(0.25, this.jointIntegrity[nb] - dmg * 0.45);
      }
    }
  }

  private computeTorsoBasis(joints: readonly THREE.Vector3[]): void {
    this.basisY.subVectors(joints[J.CHEST], joints[J.PELVIS]);
    if (this.basisY.lengthSq() < 1e-6) this.basisY.set(0, 1, 0);
    else this.basisY.normalize();

    this.basisX.subVectors(joints[J.L_SH], joints[J.R_SH]);
    if (this.basisX.lengthSq() < 1e-6) this.basisX.set(1, 0, 0);
    else this.basisX.normalize();

    this.basisZ.crossVectors(this.basisX, this.basisY);
    if (this.basisZ.lengthSq() < 1e-6) this.basisZ.set(0, 0, 1);
    else this.basisZ.normalize();

    this.basisX.crossVectors(this.basisY, this.basisZ).normalize();
  }

  private evaluateTargetPose(
    joints: readonly THREE.Vector3[],
    prevJoints: readonly THREE.Vector3[],
    substepDt: number,
    heightAt: (x: number, z: number) => number,
    ikJoints?: readonly THREE.Vector3[],
  ): void {
    this.computeTorsoBasis(joints);
    const pelvis = joints[J.PELVIS];

    for (let i = 0; i < RAGDOLL_JOINTS.COUNT; i++) {
      const [lx, ly, lz] = NBP_LOCAL[i];
      this.targetPose[i]
        .copy(pelvis)
        .addScaledVector(this.basisX, lx)
        .addScaledVector(this.basisY, ly)
        .addScaledVector(this.basisZ, lz);
    }

    const animBlend =
      this.config.mode === 'animated'
        ? Math.max(0.72, this.config.animationBlend)
        : THREE.MathUtils.clamp(this.config.animationBlend, 0, 1);
    if (ikJoints && animBlend > 0.001) {
      const ikPelvis = ikJoints[J.PELVIS];
      for (let i = 0; i < RAGDOLL_JOINTS.COUNT; i++) {
        this.vA.subVectors(ikJoints[i], ikPelvis).add(pelvis);
        this.targetPose[i].lerp(this.vA, animBlend);
      }
    }

    const invDt = 1 / Math.max(1e-4, substepDt);
    this.comVel.subVectors(joints[J.PELVIS], prevJoints[J.PELVIS]).multiplyScalar(invDt);
    const speed = this.comVel.length();
    const gY = heightAt(pelvis.x, pelvis.z);
    this.heightAboveGround = Math.max(0, pelvis.y - gY);

    const uprightDot = this.basisY.y;
    const fallingFast = this.comVel.y < -1.1;
    const bracingBias = this.config.mode === 'bracing' ? 1.35 : 1.0;

    if (this.config.selfPreservation && this.config.mode !== 'limp') {
      const settledOnGround = this.heightAboveGround < 0.34 && speed < 0.45;
      const fallUrgency = fallingFast ? THREE.MathUtils.clamp((-this.comVel.y - 1.0) / 4.5, 0, 1) : 0;
      const tipUrgency = !settledOnGround && this.heightAboveGround < 1.35 && uprightDot < 0.72
        ? THREE.MathUtils.clamp((0.72 - uprightDot) * 1.4, 0, 1)
        : 0;
      const targetBrace = THREE.MathUtils.clamp(Math.max(fallUrgency, tipUrgency) * bracingBias, 0, 1);
      this.braceWeight += (targetBrace - this.braceWeight) * Math.min(1, substepDt * 14);

      const tumbleUrgency = !settledOnGround && (speed > 2.4 || uprightDot < 0.35)
        ? THREE.MathUtils.clamp((speed - 2.0) / 6.0 + Math.max(0, 0.35 - uprightDot), 0, 1)
        : 0;
      const targetTuck = THREE.MathUtils.clamp(tumbleUrgency * bracingBias, 0, 1);
      this.headTuckWeight += (targetTuck - this.headTuckWeight) * Math.min(1, substepDt * 12);

      const targetAir = this.heightAboveGround > 1.25
        ? THREE.MathUtils.clamp((this.heightAboveGround - 1.25) / 1.8, 0, 1)
        : 0;
      this.airborneWeight += (targetAir - this.airborneWeight) * Math.min(1, substepDt * 10);

      if (this.braceWeight > 0.02) {
        const bw = this.braceWeight;
        const reachDist = 0.50;
        const lookAheadX = THREE.MathUtils.clamp(this.comVel.x * 0.14, -0.45, 0.45);
        const lookAheadZ = THREE.MathUtils.clamp(this.comVel.z * 0.14, -0.45, 0.45);

        const lSh = joints[J.L_SH];
        const rSh = joints[J.R_SH];
        const lGround = heightAt(lSh.x + lookAheadX, lSh.z + lookAheadZ) + 0.09;
        const rGround = heightAt(rSh.x + lookAheadX, rSh.z + lookAheadZ) + 0.09;

        this.vA.set(
          lSh.x + lookAheadX + this.basisX.x * 0.16,
          Math.max(lGround, lSh.y - reachDist),
          lSh.z + lookAheadZ + this.basisX.z * 0.16,
        );
        this.targetPose[J.L_HN].lerp(this.vA, bw * 0.85);
        this.vB.lerpVectors(lSh, this.vA, 0.5).addScaledVector(this.basisX, 0.08).addScaledVector(this.basisZ, -0.06);
        this.targetPose[J.L_EL].lerp(this.vB, bw * 0.65);

        this.vA.set(
          rSh.x + lookAheadX - this.basisX.x * 0.16,
          Math.max(rGround, rSh.y - reachDist),
          rSh.z + lookAheadZ - this.basisX.z * 0.16,
        );
        this.targetPose[J.R_HN].lerp(this.vA, bw * 0.85);
        this.vB.lerpVectors(rSh, this.vA, 0.5).addScaledVector(this.basisX, -0.08).addScaledVector(this.basisZ, -0.06);
        this.targetPose[J.R_EL].lerp(this.vB, bw * 0.65);
      }

      if (this.headTuckWeight > 0.02) {
        const tw = this.headTuckWeight;
        this.vA
          .copy(joints[J.NECK])
          .addScaledVector(this.basisY, 0.085)
          .addScaledVector(this.basisZ, 0.095);
        this.targetPose[J.HEAD].lerp(this.vA, tw * 0.8);
      }

      if (this.airborneWeight > 0.02) {
        const aw = this.airborneWeight;
        const flail = Math.sin(this.timeAccum * 11.5) * 0.14 * aw;
        const flailCos = Math.cos(this.timeAccum * 9.3) * 0.11 * aw;
        this.targetPose[J.L_HN].addScaledVector(this.basisY, 0.12 * aw + flail);
        this.targetPose[J.R_HN].addScaledVector(this.basisY, 0.12 * aw - flail);
        this.targetPose[J.L_KN].addScaledVector(this.basisZ, 0.14 * aw).addScaledVector(this.basisY, 0.08 * aw + flailCos);
        this.targetPose[J.R_KN].addScaledVector(this.basisZ, 0.14 * aw).addScaledVector(this.basisY, 0.08 * aw - flailCos);
      }
    } else {
      this.braceWeight *= 0.85;
      this.headTuckWeight *= 0.85;
      this.airborneWeight *= 0.85;
    }
  }

  /** Step 1 (pre-constraint): Recover muscle tone/integrity and apply PD muscle drives. */
  applyMuscleDrives(
    joints: readonly THREE.Vector3[],
    prevJoints: readonly THREE.Vector3[],
    substepDt: number,
    heightAt: (x: number, z: number) => number,
    ikJoints?: readonly THREE.Vector3[],
  ): void {
    if (this.config.mode === 'simple') return;
    this.timeAccum += substepDt;

    if (this.muscleTone < 1.0) {
      this.muscleTone = Math.min(1.0, this.muscleTone + this.config.muscleRecoveryRate * substepDt);
    }
    for (let i = 0; i < RAGDOLL_JOINTS.COUNT; i++) {
      if (this.jointIntegrity[i] < 1.0) {
        this.jointIntegrity[i] = Math.min(1.0, this.jointIntegrity[i] + this.config.jointRecoveryRate * substepDt);
      }
    }

    this.evaluateTargetPose(joints, prevJoints, substepDt, heightAt, ikJoints);

    const isLimp = this.config.mode === 'limp';
    if (isLimp && !this.config.neutralPosture) return;

    const baseGain = isLimp
      ? this.config.neutralPostureStrength * 0.22
      : (this.config.mode === 'animated' ? 1.55 : this.config.mode === 'bracing' ? 1.25 : 1.0)
        * this.config.muscleStrength
        * (this.config.neutralPosture ? Math.max(0.25, this.config.neutralPostureStrength + 0.45) : 0.65);

    const effectiveTone = isLimp ? 0.35 : this.muscleTone;
    const settledScale = this.heightAboveGround < 0.34 && this.comVel.lengthSq() < 0.25 ? 0.22 : 1.0;
    const h2 = substepDt * substepDt;
    const kpBase = 42.0 * baseGain * effectiveTone * settledScale;
    const kdBase = THREE.MathUtils.clamp(this.config.muscleDamping * (0.4 + 0.6 * effectiveTone), 0, 0.65);

    let sumDx = 0;
    let sumDy = 0;
    let sumDz = 0;

    for (let i = 1; i < RAGDOLL_JOINTS.COUNT; i++) {
      const integrity = this.jointIntegrity[i];
      const w = this.muscleWeights[i] * integrity;
      const p = joints[i];
      const pv = prevJoints[i];
      const tgt = this.targetPose[i];

      const errX = tgt.x - p.x;
      const errY = tgt.y - p.y;
      const errZ = tgt.z - p.z;

      const errLenSq = errX * errX + errY * errY + errZ * errZ;
      const scale = errLenSq > 0.4225 ? 0.65 / Math.sqrt(errLenSq) : 1.0;

      const k = Math.min(0.32, kpBase * w * h2);
      const dx = errX * scale * k;
      const dy = errY * scale * k;
      const dz = errZ * scale * k;
      p.x += dx;
      p.y += dy;
      p.z += dz;
      sumDx += dx;
      sumDy += dy;
      sumDz += dz;

      const damp = kdBase * w * 0.08;
      pv.x += (p.x - pv.x) * damp;
      pv.y += (p.y - pv.y) * damp;
      pv.z += (p.z - pv.z) * damp;
    }

    // Internal muscles cannot create net linear momentum: subtract mean shift so a grounded ragdoll never creeps.
    const invCount = 1 / RAGDOLL_JOINTS.COUNT;
    const meanDx = sumDx * invCount;
    const meanDy = sumDy * invCount;
    const meanDz = sumDz * invCount;
    for (let i = 0; i < RAGDOLL_JOINTS.COUNT; i++) {
      joints[i].x -= meanDx;
      joints[i].y -= meanDy;
      joints[i].z -= meanDz;
    }
  }

  /** Step 2 (inside constraint solver): Enforce progressive soft joint limits & self-collision. */
  solveConstraints(
    joints: readonly THREE.Vector3[],
    prevJoints: readonly THREE.Vector3[],
    isFinalIteration: boolean,
  ): void {
    if (this.config.mode === 'simple') return;
    if (this.config.softLimits) {
      this.computeTorsoBasis(joints);
      this.solveSoftHinges(joints, prevJoints, isFinalIteration);
      this.solveSoftCones(joints, prevJoints, isFinalIteration);
    }
    if (this.config.selfCollision && isFinalIteration) {
      this.solveSelfCollisions(joints);
    }
  }

  private solveSoftHinges(
    joints: readonly THREE.Vector3[],
    prevJoints: readonly THREE.Vector3[],
    applyDamping: boolean,
  ): void {
    const stiffBase = THREE.MathUtils.clamp(this.config.softLimitStiffness, 0.05, 1.0);
    const dampBase = THREE.MathUtils.clamp(this.config.softLimitDamping, 0, 0.85);

    for (const h of this.hinges) {
      const pA = joints[h.parent];
      const pM = joints[h.mid];
      const pC = joints[h.child];

      const integrity = this.jointIntegrity[h.mid];
      const effectiveStiff = stiffBase * (0.25 + 0.75 * integrity);

      const u = this.vA.subVectors(pA, pM);
      const v = this.vB.subVectors(pC, pM);
      const lu = u.length();
      const lv = v.length();
      if (lu < 1e-4 || lv < 1e-4) continue;
      u.multiplyScalar(1 / lu);
      v.multiplyScalar(1 / lv);

      // 1. Prevent wrong-way hyperextension relative to torso forward
      const chordMid = this.vC.addVectors(pA, pC).multiplyScalar(0.5);
      const midOffset = this.vD.subVectors(pM, chordMid);
      const fwdProj = midOffset.dot(this.basisZ) * h.bendSign;
      if (fwdProj < 0.015) {
        const push = (0.015 - fwdProj) * effectiveStiff * 0.45;
        pM.addScaledVector(this.basisZ, push * h.bendSign);
        pC.addScaledVector(this.basisZ, -push * 0.5 * h.bendSign);
        if (applyDamping) {
          const pvM = prevJoints[h.mid];
          const df = 1 - dampBase * 0.5;
          pvM.x = pM.x - (pM.x - pvM.x) * df;
          pvM.y = pM.y - (pM.y - pvM.y) * df;
          pvM.z = pM.z - (pM.z - pvM.z) * df;
        }
      }

      // 2. Fast cosine early-out: skip Math.acos when safely inside [softMin, softMax]
      const cosTheta = THREE.MathUtils.clamp(u.dot(v), -1, 1);
      if (cosTheta <= h.cosSoftMin && cosTheta >= h.cosSoftMax) continue;

      const theta = Math.acos(cosTheta);
      const softMin = h.minAngle + h.softMargin;
      const softMax = h.maxAngle - h.softMargin;
      let targetDistDelta = 0;
      let zoneT = 0;

      if (theta < softMin) {
        zoneT = THREE.MathUtils.clamp((softMin - theta) / Math.max(0.05, h.softMargin), 0, 1.5);
        const desiredTheta = h.minAngle + h.softMargin * 0.35;
        const desiredChord = Math.sqrt(Math.max(1e-4, lu * lu + lv * lv - 2 * lu * lv * Math.cos(desiredTheta)));
        const curChord = pA.distanceTo(pC);
        targetDistDelta = Math.max(0, desiredChord - curChord) * Math.min(1, zoneT * zoneT) * effectiveStiff * 0.35;
      } else if (theta > softMax) {
        zoneT = THREE.MathUtils.clamp((theta - softMax) / Math.max(0.05, h.softMargin), 0, 1.5);
        const desiredTheta = h.maxAngle - h.softMargin * 0.25;
        const desiredChord = Math.sqrt(Math.max(1e-4, lu * lu + lv * lv - 2 * lu * lv * Math.cos(desiredTheta)));
        const curChord = pA.distanceTo(pC);
        targetDistDelta = Math.min(0, desiredChord - curChord) * Math.min(1, zoneT * zoneT) * effectiveStiff * 0.35;
      }

      if (Math.abs(targetDistDelta) > 1e-5) {
        const dirAC = this.vC.subVectors(pC, pA);
        const lenAC = dirAC.length();
        if (lenAC > 1e-4) {
          dirAC.multiplyScalar(targetDistDelta / lenAC);
          pC.addScaledVector(dirAC, 0.7);
          pA.addScaledVector(dirAC, -0.3);
        }
        if (applyDamping && zoneT > 0.1) {
          const dFactor = 1 - Math.min(0.65, dampBase * Math.min(1, zoneT));
          const pvC = prevJoints[h.child];
          pvC.x = pC.x - (pC.x - pvC.x) * dFactor;
          pvC.y = pC.y - (pC.y - pvC.y) * dFactor;
          pvC.z = pC.z - (pC.z - pvC.z) * dFactor;
        }
      }
    }
  }

  private solveSoftCones(
    joints: readonly THREE.Vector3[],
    prevJoints: readonly THREE.Vector3[],
    applyDamping: boolean,
  ): void {
    const stiffBase = THREE.MathUtils.clamp(this.config.softLimitStiffness, 0.05, 1.0);
    const dampBase = THREE.MathUtils.clamp(this.config.softLimitDamping, 0, 0.85);

    for (const c of this.cones) {
      const pBase = joints[c.base];
      const pPivot = joints[c.pivot];
      const pTip = joints[c.tip];

      const axis = this.vA.subVectors(pPivot, pBase);
      const limb = this.vB.subVectors(pTip, pPivot);
      const axisLen = axis.length();
      const limbLen = limb.length();
      if (axisLen < 1e-4 || limbLen < 1e-4) continue;
      axis.multiplyScalar(1 / axisLen);
      const limbDir = this.vC.copy(limb).multiplyScalar(1 / limbLen);

      // Fast cosine early-out: skip Math.acos when safely inside cone
      const cosAng = THREE.MathUtils.clamp(axis.dot(limbDir), -1, 1);
      if (cosAng >= c.cosSoftStart) continue;

      const integrity = this.jointIntegrity[c.pivot];
      const effectiveStiff = stiffBase * (0.25 + 0.75 * integrity);

      const ang = Math.acos(cosAng);
      const softStart = c.maxAngle - c.softMargin;
      const t = THREE.MathUtils.clamp((ang - softStart) / Math.max(0.05, c.softMargin), 0, 1.5);
      const clampedAng = Math.min(ang, c.maxAngle);
      const blend = Math.min(1, t * t) * effectiveStiff * 0.45;
      const desiredAng = THREE.MathUtils.lerp(ang, Math.max(softStart, clampedAng * 0.92), blend);

      const perp = this.vD.copy(limbDir).addScaledVector(axis, -cosAng);
      const perpLen = perp.length();
      if (perpLen < 1e-5) continue;
      perp.multiplyScalar(1 / perpLen);

      pTip
        .copy(pPivot)
        .addScaledVector(axis, Math.cos(desiredAng) * limbLen)
        .addScaledVector(perp, Math.sin(desiredAng) * limbLen);

      if (applyDamping) {
        const dFactor = 1 - Math.min(0.6, dampBase * Math.min(1, t));
        const pvT = prevJoints[c.tip];
        pvT.x = pTip.x - (pTip.x - pvT.x) * dFactor;
        pvT.y = pTip.y - (pTip.y - pvT.y) * dFactor;
        pvT.z = pTip.z - (pTip.z - pvT.z) * dFactor;
      }
    }
  }

  private solveSelfCollisions(joints: readonly THREE.Vector3[]): void {
    for (const [ia, ib, minDist] of SELF_COLLISION_PAIRS) {
      const a = joints[ia];
      const b = joints[ib];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dz = b.z - a.z;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq >= minDist * minDist || dSq < 1e-8) continue;
      const d = Math.sqrt(dSq);
      const push = ((minDist - d) * 0.35) / d;
      a.x -= dx * push;
      a.y -= dy * push;
      a.z -= dz * push;
      b.x += dx * push;
      b.y += dy * push;
      b.z += dz * push;
    }
  }

  /** Read-only snapshot of live active ragdoll telemetry (for HUDs, debug overlays, or audio triggers). */
  getTelemetry(): RagdollTelemetry {
    let weakened = 0;
    for (let i = 0; i < RAGDOLL_JOINTS.COUNT; i++) {
      if (this.jointIntegrity[i] < 0.7) weakened++;
    }
    return {
      mode: this.config.mode,
      muscleTone: this.muscleTone,
      braceWeight: this.braceWeight,
      headTuckWeight: this.headTuckWeight,
      airborneWeight: this.airborneWeight,
      heightAboveGround: this.heightAboveGround,
      lastImpactEnergy: this.lastImpactEnergy,
      weakenedJointCount: weakened,
    };
  }
}

/**
 * Tier-aware active ragdoll budget pool for crowds:
 * allows up to `RAGDOLL_ACTIVE_LIMIT[tier]` simultaneous full active ragdolls (e.g. 2 on `phone`,
 * 4 on `medium`, 8 on `ultra`), prioritizing high-priority actors (such as the player) and
 * downgrading overflow crowd ragdolls to `'simple'` mode automatically.
 */
export class RagdollBudgetPool {
  private limit: number;
  private readonly slots = new Map<object, { controller: ActiveRagdollController; priority: number; seq: number }>();
  private seq = 0;

  constructor(tier: QualityTier = 'medium', customLimit?: number) {
    this.limit = Math.max(1, customLimit ?? RAGDOLL_ACTIVE_LIMIT[tier]);
  }

  get maxActive(): number {
    return this.limit;
  }

  get activeCount(): number {
    let n = 0;
    for (const s of this.slots.values()) {
      if (s.controller.config.mode !== 'simple') n++;
    }
    return n;
  }

  /** Update the budget when the quality tier changes (re-evaluates active vs simple assignments). */
  setTier(tier: QualityTier, customLimit?: number): void {
    this.limit = Math.max(1, customLimit ?? RAGDOLL_ACTIVE_LIMIT[tier]);
    this.rebalance();
  }

  /**
   * Claim an active ragdoll slot for `owner` (`priority`: higher wins, e.g. player = 100, crowd = 0).
   * Returns `true` if granted full active mode, or `false` if downgraded to `'simple'` due to tier cap.
   */
  acquire(owner: object, controller: ActiveRagdollController, priority = 0, preferredMode: RagdollMode = 'active'): boolean {
    this.slots.set(owner, { controller, priority, seq: ++this.seq });
    this.rebalance(preferredMode);
    return controller.config.mode !== 'simple';
  }

  /** Release `owner`'s slot when it stands up or despawns, promoting waiting simple ragdolls if room opens. */
  release(owner: object): void {
    if (this.slots.delete(owner)) this.rebalance();
  }

  clear(): void {
    this.slots.clear();
  }

  private rebalance(preferredMode: RagdollMode = 'active'): void {
    const entries = Array.from(this.slots.values());
    entries.sort((a, b) => b.priority - a.priority || b.seq - a.seq);
    for (let i = 0; i < entries.length; i++) {
      const c = entries[i].controller;
      if (i < this.limit) {
        if (c.config.mode === 'simple') c.configure({ mode: preferredMode });
      } else if (c.config.mode !== 'simple') {
        c.configure({ mode: 'simple' });
      }
    }
  }
}
