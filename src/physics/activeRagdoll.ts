/**
 * Active Ragdoll Physics Module (inspired by Lincoln Margison's "Improving ragdolls forever"):
 *
 * Moves beyond lifeless "sack-of-potatoes" ragdolls by combining:
 *  1. Soft Joint Limits — progressive spring-damper tendon/ligament resistance near anatomical
 *     hinge (knees, elbows) and cone (neck, spine, shoulders, hips) boundaries instead of hard snapping.
 *  2. NASA Neutral Body Posture (NBP) — resting microgravity muscle/tendon tension pulling joints
 *     into a natural relaxed human posture (slight torso curve, bent elbows/knees, rolled shoulders).
 *  3. Active PD Muscle Drives — Proportional-Derivative spring-damper forces tracking NBP,
 *     self-preservation poses, or live animation/IK targets (physics-animation blending).
 *  4. Rotational Impacts & Localized Joint Stress — blast/hit impulses cascade through the
 *     skeleton with rotational whip (ground-anchored feet lag while upper body pitches),
 *     temporarily weakening muscle tone and loosening heavily stressed limbs before recovery.
 *  5. Self-Preservation Reactions — impending-fall detection that extends hands toward the
 *     ground to brace, tucks the head/chin during tumbles, and curls/flails while airborne.
 *  6. Self-Collision Separation — lightweight non-adjacent sphere separation keeping limbs from
 *     clipping through the torso or each other.
 */
import * as THREE from 'three';

export const RAGDOLL_JOINTS = {
  PELVIS: 0,
  SPINE: 1,
  CHEST: 2,
  NECK: 3,
  HEAD: 4,
  L_SH: 5,
  L_EL: 6,
  L_HN: 7,
  R_SH: 8,
  R_EL: 9,
  R_HN: 10,
  L_HP: 11,
  L_KN: 12,
  L_FT: 13,
  R_HP: 14,
  R_KN: 15,
  R_FT: 16,
  COUNT: 17,
} as const;

export type RagdollJointIndex = (typeof RAGDOLL_JOINTS)[Exclude<keyof typeof RAGDOLL_JOINTS, 'COUNT'>];

/**
 * Operating mode for the active ragdoll solver:
 *  - `'active'`   : Full active ragdoll — soft limits + NASA NBP + self-preservation bracing + impact muscle weakening.
 *  - `'animated'` : Physics-animation blending — strong PD muscle drive tracking the live IK/animation pose while reacting to hits.
 *  - `'bracing'`  : Heightened defensive self-preservation & protective muscle tension.
 *  - `'limp'`     : Classic zero-muscle ragdoll (soft limits optional via config) for direct A/B comparison.
 */
export type RagdollMode = 'active' | 'animated' | 'bracing' | 'limp';

export interface ActiveRagdollConfig {
  /** Active ragdoll behavior mode. Default `'active'`. */
  mode: RagdollMode;
  /** Enable progressive spring-damper soft joint limits (vs. unconstrained). Default `true`. */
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
  softLimitDamping: 0.42,
  neutralPosture: true,
  neutralPostureStrength: 0.38,
  selfPreservation: true,
  muscleStrength: 1.0,
  muscleDamping: 0.32,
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

interface HingeSpec {
  parent: number;
  mid: number;
  child: number;
  /** Local bend direction sign relative to torso forward (+1 = knee bends backward so mid goes forward; -1 = elbow bends forward). */
  bendSign: 1 | -1;
  /** Minimum interior angle (rad) — prevents folding completely flat. */
  minAngle: number;
  /** Maximum interior angle (rad) — prevents hyperextension (straight = π). */
  maxAngle: number;
  /** Soft zone width (rad) before the boundary where spring-damper ramps in. */
  softMargin: number;
}

interface ConeSpec {
  base: number;
  pivot: number;
  tip: number;
  /** Maximum bend angle (rad) away from the continuation of (pivot - base). */
  maxAngle: number;
  /** Soft zone width (rad) before maxAngle. */
  softMargin: number;
}

const J = RAGDOLL_JOINTS;

const HINGE_LIMITS: readonly HingeSpec[] = [
  // Knees: thigh -> knee -> foot. Knee bends so shin goes backward (knee joint stays forward of hip-foot line).
  { parent: J.L_HP, mid: J.L_KN, child: J.L_FT, bendSign: 1, minAngle: 0.55, maxAngle: 2.98, softMargin: 0.38 },
  { parent: J.R_HP, mid: J.R_KN, child: J.R_FT, bendSign: 1, minAngle: 0.55, maxAngle: 2.98, softMargin: 0.38 },
  // Elbows: shoulder -> elbow -> hand. Elbow bends so forearm goes forward (elbow joint stays behind shoulder-hand line).
  { parent: J.L_SH, mid: J.L_EL, child: J.L_HN, bendSign: -1, minAngle: 0.50, maxAngle: 2.96, softMargin: 0.36 },
  { parent: J.R_SH, mid: J.R_EL, child: J.R_HN, bendSign: -1, minAngle: 0.50, maxAngle: 2.96, softMargin: 0.36 },
];

const CONE_LIMITS: readonly ConeSpec[] = [
  // Spine curvature (pelvis -> spine -> chest)
  { base: J.PELVIS, pivot: J.SPINE, tip: J.CHEST, maxAngle: 0.68, softMargin: 0.24 },
  // Neck bend (spine -> chest -> neck)
  { base: J.SPINE, pivot: J.CHEST, tip: J.NECK, maxAngle: 0.72, softMargin: 0.25 },
  // Head tilt (chest -> neck -> head)
  { base: J.CHEST, pivot: J.NECK, tip: J.HEAD, maxAngle: 0.88, softMargin: 0.28 },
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

/** Skeleton adjacency hops from each joint (used for localized impulse cascade). */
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
 * Derived from NASA-STD-3000 microgravity neutral posture: relaxed ~128° elbow/knee bend,
 * slightly rolled-forward shoulders, gentle lumbar/cervical curve, hands in front of abdomen.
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

/** Per-joint relative muscle authority (limbs have lighter mass & quicker response than torso core). */
const JOINT_MUSCLE_WEIGHT: readonly number[] = [
  /* 0 PELVIS */ 0.15,
  /* 1 SPINE  */ 0.65,
  /* 2 CHEST  */ 0.55,
  /* 3 NECK   */ 0.85,
  /* 4 HEAD   */ 0.90,
  /* 5 L_SH   */ 0.65,
  /* 6 L_EL   */ 1.05,
  /* 7 L_HN   */ 1.15,
  /* 8 R_SH   */ 0.65,
  /* 9 R_EL   */ 1.05,
  /* 10 R_HN  */ 1.15,
  /* 11 L_HP  */ 0.45,
  /* 12 L_KN  */ 0.95,
  /* 13 L_FT  */ 0.85,
  /* 14 R_HP  */ 0.45,
  /* 15 R_KN  */ 0.95,
  /* 16 R_FT  */ 0.85,
];

/**
 * Stateful Active Ragdoll controller operating directly on a 17-joint Velocity-Verlet skeleton.
 * Zero per-frame heap allocations (all vectors and hop buffers are pre-allocated).
 */
export class ActiveRagdollController {
  readonly config: ActiveRagdollConfig;
  /** Global muscle tone [0..1]; stunned downward on heavy hits and recovers smoothly. */
  muscleTone = 1.0;
  /** Per-joint integrity [0..1]; drops on localized high-stress hits to simulate loose/dislocated limbs. */
  readonly jointIntegrity = new Float32Array(J.COUNT).fill(1.0);

  private braceWeight = 0;
  private headTuckWeight = 0;
  private airborneWeight = 0;
  private heightAboveGround = 0;
  private lastImpactEnergy = 0;
  private timeAccum = 0;

  // Pre-allocated target pose & scratch buffers (zero GC per frame)
  private readonly targetPose = Array.from({ length: J.COUNT }, () => new THREE.Vector3());
  private readonly basisX = new THREE.Vector3(1, 0, 0);
  private readonly basisY = new THREE.Vector3(0, 1, 0);
  private readonly basisZ = new THREE.Vector3(0, 0, 1);
  private readonly vA = new THREE.Vector3();
  private readonly vB = new THREE.Vector3();
  private readonly vC = new THREE.Vector3();
  private readonly vD = new THREE.Vector3();
  private readonly com = new THREE.Vector3();
  private readonly comVel = new THREE.Vector3();
  private readonly hopDist = new Int8Array(J.COUNT);
  private readonly bfsQueue = new Int8Array(J.COUNT);

  constructor(config?: Partial<ActiveRagdollConfig>) {
    this.config = { ...DEFAULT_ACTIVE_RAGDOLL_CONFIG, ...config };
  }

  /** Update partial configuration live (e.g. from HUD sliders or game state). */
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
    if (jointIndex < 0 || jointIndex >= J.COUNT) return;
    this.jointIntegrity[jointIndex] = THREE.MathUtils.clamp(integrity, 0, 1);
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
    const idx = THREE.MathUtils.clamp(Math.round(jointIndex), 0, J.COUNT - 1);
    const d = this.vA.copy(impulseDir);
    if (d.lengthSq() < 1e-8) d.set(0, 0, 1);
    else d.normalize();

    // BFS hop distances across the 17-joint skeleton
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

    // Compute center of mass for rotational whip
    this.com.set(0, 0, 0);
    for (let i = 0; i < J.COUNT; i++) this.com.add(joints[i]);
    this.com.multiplyScalar(1 / J.COUNT);

    // Rotational axis = (struckJoint - com) × impulseDir
    const rHit = this.vB.subVectors(joints[idx], this.com);
    const torqueAxis = this.vC.crossVectors(rHit, d);
    const hasTorque = this.config.rotationalImpacts && torqueAxis.lengthSq() > 1e-4;
    if (hasTorque) torqueAxis.normalize();

    for (let i = 0; i < J.COUNT; i++) {
      const hops = this.hopDist[i] < 0 ? 5 : this.hopDist[i];
      let w = Math.pow(0.72, hops);
      // Ground-anchored feet resist initial linear shove, amplifying realistic rotational tumble
      if (this.config.rotationalImpacts && heightAt && (i === J.L_FT || i === J.R_FT)) {
        const clearance = joints[i].y - heightAt(joints[i].x, joints[i].z);
        if (clearance < 0.22) w *= 0.32;
      }

      let ix = d.x * strength * w;
      let iy = d.y * strength * w;
      let iz = d.z * strength * w;

      if (hasTorque) {
        // Add rotational whip velocity: ω × (joint - com)
        const rel = this.vD.subVectors(joints[i], this.com);
        const whip = strength * 0.42;
        const wx = torqueAxis.y * rel.z - torqueAxis.z * rel.y;
        const wy = torqueAxis.z * rel.x - torqueAxis.x * rel.z;
        const wz = torqueAxis.x * rel.y - torqueAxis.y * rel.x;
        ix += wx * whip;
        iy += wy * whip;
        iz += wz * whip;
      }

      prevJoints[i].x -= ix * substepDt;
      prevJoints[i].y -= iy * substepDt;
      prevJoints[i].z -= iz * substepDt;
    }

    this.recordImpact(idx, strength);
  }

  /**
   * Register an impact event (e.g. from `triggerRagdoll` or wall/ground collision) to drive
   * impact-based muscle weakening and localized limb looseness.
   */
  recordImpact(jointIndex: number, energy: number): void {
    const absE = Math.abs(energy);
    this.lastImpactEnergy = absE;
    if (!this.config.impactWeakening || absE < 1.5) return;

    // Stun global muscle tone proportionally to impact energy (e.g. 9 m/s hit drops tone to ~0.35)
    const stun = THREE.MathUtils.clamp((absE - 1.5) / 11.0, 0, 0.85);
    this.muscleTone = Math.max(0.12, this.muscleTone - stun);

    // High-energy localized impact temporarily loosens / dislocates the struck joint & immediate neighbors
    if (absE >= 6.5 && jointIndex >= 0 && jointIndex < J.COUNT) {
      const dmg = THREE.MathUtils.clamp((absE - 5.5) / 9.0, 0.15, 0.85);
      this.jointIntegrity[jointIndex] = Math.max(0.12, this.jointIntegrity[jointIndex] - dmg);
      for (const nb of ADJACENCY[jointIndex]) {
        this.jointIntegrity[nb] = Math.max(0.25, this.jointIntegrity[nb] - dmg * 0.45);
      }
    }
  }

  /**
   * Compute orthonormal torso basis (+X left, +Y torso up, +Z forward) from current ragdoll joints.
   */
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

    // Re-orthogonalize X = Y × Z
    this.basisX.crossVectors(this.basisY, this.basisZ).normalize();
  }

  /**
   * Build the world-space target pose combining:
   *  1. NASA Neutral Body Posture (NBP) in the ragdoll's torso frame,
   *  2. Optional animation/IK pose blending (`ikJoints`),
   *  3. Self-preservation reactions (hand reach toward ground, head tuck, airborne curl/flail).
   */
  private evaluateTargetPose(
    joints: readonly THREE.Vector3[],
    prevJoints: readonly THREE.Vector3[],
    substepDt: number,
    heightAt: (x: number, z: number) => number,
    ikJoints?: readonly THREE.Vector3[],
  ): void {
    this.computeTorsoBasis(joints);
    const pelvis = joints[J.PELVIS];

    // 1. Base NASA Neutral Body Posture in world space
    for (let i = 0; i < J.COUNT; i++) {
      const [lx, ly, lz] = NBP_LOCAL[i];
      this.targetPose[i]
        .copy(pelvis)
        .addScaledVector(this.basisX, lx)
        .addScaledVector(this.basisY, ly)
        .addScaledVector(this.basisZ, lz);
    }

    // 2. Layer animation/IK pose when requested (physics-animation blending)
    const animBlend =
      this.config.mode === 'animated'
        ? Math.max(0.72, this.config.animationBlend)
        : THREE.MathUtils.clamp(this.config.animationBlend, 0, 1);
    if (ikJoints && animBlend > 0.001) {
      // Anchor IK pose at current ragdoll pelvis so muscles drive relative posture without teleporting root
      const ikPelvis = ikJoints[J.PELVIS];
      for (let i = 0; i < J.COUNT; i++) {
        this.vA.subVectors(ikJoints[i], ikPelvis).add(pelvis);
        this.targetPose[i].lerp(this.vA, animBlend);
      }
    }

    // 3. Evaluate self-preservation state (falling, tumbling, airborne)
    const invDt = 1 / Math.max(1e-4, substepDt);
    this.comVel.subVectors(joints[J.PELVIS], prevJoints[J.PELVIS]).multiplyScalar(invDt);
    const speed = this.comVel.length();
    const gY = heightAt(pelvis.x, pelvis.z);
    this.heightAboveGround = Math.max(0, pelvis.y - gY);

    const uprightDot = this.basisY.y; // +1 upright, 0 horizontal, -1 inverted
    const fallingFast = this.comVel.y < -1.1;
    const bracingBias = this.config.mode === 'bracing' ? 1.35 : 1.0;

    if (this.config.selfPreservation && this.config.mode !== 'limp') {
      // Hand bracing: active when falling downward or tipping close to the ground
      const fallUrgency = fallingFast ? THREE.MathUtils.clamp((-this.comVel.y - 1.0) / 4.5, 0, 1) : 0;
      const tipUrgency = this.heightAboveGround < 1.35 && uprightDot < 0.72
        ? THREE.MathUtils.clamp((0.72 - uprightDot) * 1.4, 0, 1)
        : 0;
      const targetBrace = THREE.MathUtils.clamp(Math.max(fallUrgency, tipUrgency) * bracingBias, 0, 1);
      this.braceWeight += (targetBrace - this.braceWeight) * Math.min(1, substepDt * 14);

      // Head tuck: active during high-speed tumbles or inverted/horizontal falls
      const tumbleUrgency = speed > 2.4 || uprightDot < 0.35
        ? THREE.MathUtils.clamp((speed - 2.0) / 6.0 + Math.max(0, 0.35 - uprightDot), 0, 1)
        : 0;
      const targetTuck = THREE.MathUtils.clamp(tumbleUrgency * bracingBias, 0, 1);
      this.headTuckWeight += (targetTuck - this.headTuckWeight) * Math.min(1, substepDt * 12);

      // Airborne curl / flail when launched well above terrain
      const targetAir = this.heightAboveGround > 1.25
        ? THREE.MathUtils.clamp((this.heightAboveGround - 1.25) / 1.8, 0, 1)
        : 0;
      this.airborneWeight += (targetAir - this.airborneWeight) * Math.min(1, substepDt * 10);

      // Apply hand-reach bracing toward predicted ground impact point
      if (this.braceWeight > 0.02) {
        const bw = this.braceWeight;
        const reachDist = 0.50;
        const lookAheadX = THREE.MathUtils.clamp(this.comVel.x * 0.14, -0.45, 0.45);
        const lookAheadZ = THREE.MathUtils.clamp(this.comVel.z * 0.14, -0.45, 0.45);

        // Left & right hands reach down & slightly outward toward the ground beneath shoulders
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
        // Elbows stay slightly bent to absorb shock rather than locking straight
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

      // Apply chin/head tuck toward chest to protect the skull during tumbles
      if (this.headTuckWeight > 0.02) {
        const tw = this.headTuckWeight;
        this.vA
          .copy(joints[J.NECK])
          .addScaledVector(this.basisY, 0.085)
          .addScaledVector(this.basisZ, 0.095);
        this.targetPose[J.HEAD].lerp(this.vA, tw * 0.8);
      }

      // Apply organic airborne flail & slight knee curl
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

  /**
   * Step 1 (pre-constraint): Recover muscle tone/joint integrity, evaluate target posture,
   * and apply PD spring-damper muscle forces to Verlet joints.
   */
  applyMuscleDrives(
    joints: readonly THREE.Vector3[],
    prevJoints: readonly THREE.Vector3[],
    substepDt: number,
    heightAt: (x: number, z: number) => number,
    ikJoints?: readonly THREE.Vector3[],
  ): void {
    this.timeAccum += substepDt;

    // Smooth recovery of global muscle tone & per-joint integrity
    if (this.muscleTone < 1.0) {
      this.muscleTone = Math.min(1.0, this.muscleTone + this.config.muscleRecoveryRate * substepDt);
    }
    for (let i = 0; i < J.COUNT; i++) {
      if (this.jointIntegrity[i] < 1.0) {
        this.jointIntegrity[i] = Math.min(1.0, this.jointIntegrity[i] + this.config.jointRecoveryRate * substepDt);
      }
    }

    this.evaluateTargetPose(joints, prevJoints, substepDt, heightAt, ikJoints);

    // In 'limp' mode, skip active muscle drives (unless neutralPosture is explicitly kept as ultra-subtle tendon pull)
    const isLimp = this.config.mode === 'limp';
    if (isLimp && !this.config.neutralPosture) return;

    const baseGain = isLimp
      ? this.config.neutralPostureStrength * 0.22
      : (this.config.mode === 'animated' ? 1.55 : this.config.mode === 'bracing' ? 1.25 : 1.0)
        * this.config.muscleStrength
        * (this.config.neutralPosture ? Math.max(0.25, this.config.neutralPostureStrength + 0.45) : 0.65);

    const effectiveTone = isLimp ? 0.35 : this.muscleTone;
    const h2 = substepDt * substepDt;
    const kpBase = 42.0 * baseGain * effectiveTone;
    const kdBase = THREE.MathUtils.clamp(this.config.muscleDamping * (0.4 + 0.6 * effectiveTone), 0, 0.65);

    for (let i = 1; i < J.COUNT; i++) {
      const integrity = this.jointIntegrity[i];
      const w = JOINT_MUSCLE_WEIGHT[i] * integrity;
      const p = joints[i];
      const pv = prevJoints[i];
      const tgt = this.targetPose[i];

      const errX = tgt.x - p.x;
      const errY = tgt.y - p.y;
      const errZ = tgt.z - p.z;

      // Clamp displacement error to prevent instability under extreme stretching
      const errLen = Math.hypot(errX, errY, errZ);
      const scale = errLen > 0.65 ? 0.65 / errLen : 1.0;

      // Proportional spring acceleration (scaled by h² for Verlet position update)
      const k = Math.min(0.32, kpBase * w * h2);
      p.x += errX * scale * k;
      p.y += errY * scale * k;
      p.z += errZ * scale * k;

      // Derivative damping on relative velocity toward target (suppresses muscle oscillation)
      const vx = p.x - pv.x;
      const vy = p.y - pv.y;
      const vz = p.z - pv.z;
      const damp = kdBase * w * 0.08;
      pv.x += vx * damp;
      pv.y += vy * damp;
      pv.z += vz * damp;
    }
  }

  /**
   * Step 2 (inside constraint solver): Enforce progressive spring-damper **Soft Joint Limits**
   * on hinges (knees, elbows) and cones (spine, neck, head), plus optional self-collision separation.
   */
  solveConstraints(
    joints: readonly THREE.Vector3[],
    prevJoints: readonly THREE.Vector3[],
    isFinalIteration: boolean,
  ): void {
    if (this.config.softLimits) {
      this.computeTorsoBasis(joints);
      this.solveSoftHinges(joints, prevJoints, isFinalIteration);
      this.solveSoftCones(joints, prevJoints, isFinalIteration);
    }
    if (this.config.selfCollision && isFinalIteration) {
      this.solveSelfCollisions(joints);
    }
  }

  /**
   * Progressive soft hinge limits for knees and elbows:
   *  - Computes interior angle θ between upper segment (mid -> parent) and lower segment (mid -> child).
   *  - Enforces anatomical bend direction (knees bend backward, elbows bend forward) via soft spring.
   *  - Inside `[minAngle, minAngle + softMargin]` or `[maxAngle - softMargin, maxAngle]`, applies
   *    a smooth quadratic (`t²`) tendon resistance and velocity damping instead of hard snapping.
   */
  private solveSoftHinges(
    joints: readonly THREE.Vector3[],
    prevJoints: readonly THREE.Vector3[],
    applyDamping: boolean,
  ): void {
    const stiffBase = THREE.MathUtils.clamp(this.config.softLimitStiffness, 0.05, 1.0);
    const dampBase = THREE.MathUtils.clamp(this.config.softLimitDamping, 0, 0.85);

    for (const h of HINGE_LIMITS) {
      const pA = joints[h.parent];
      const pM = joints[h.mid];
      const pC = joints[h.child];

      // Integrity widens/softens the limit when a joint is temporarily loose/dislocated
      const integrity = this.jointIntegrity[h.mid];
      const effectiveStiff = stiffBase * (0.25 + 0.75 * integrity);

      const u = this.vA.subVectors(pA, pM);
      const v = this.vB.subVectors(pC, pM);
      const lu = u.length();
      const lv = v.length();
      if (lu < 1e-4 || lv < 1e-4) continue;
      u.multiplyScalar(1 / lu);
      v.multiplyScalar(1 / lv);

      const cosTheta = THREE.MathUtils.clamp(u.dot(v), -1, 1);
      const theta = Math.acos(cosTheta);

      // 1. Prevent wrong-way hyperextension by checking midpoint offset relative to torso forward
      // Midpoint of parent-child chord:
      const chordMid = this.vC.addVectors(pA, pC).multiplyScalar(0.5);
      const midOffset = this.vD.subVectors(pM, chordMid);
      const fwdProj = midOffset.dot(this.basisZ) * h.bendSign;
      if (fwdProj < 0.015) {
        // Joint is bending backward (hyperextending): push mid gently toward valid anatomical bend side
        const push = (0.015 - fwdProj) * effectiveStiff * 0.45;
        pM.addScaledVector(this.basisZ, push * h.bendSign);
        pC.addScaledVector(this.basisZ, -push * 0.5 * h.bendSign);
        if (applyDamping) {
          const pvM = prevJoints[h.mid];
          pvM.x = pM.x - (pM.x - pvM.x) * (1 - dampBase * 0.5);
          pvM.y = pM.y - (pM.y - pvM.y) * (1 - dampBase * 0.5);
          pvM.z = pM.z - (pM.z - pvM.z) * (1 - dampBase * 0.5);
        }
      }

      // 2. Soft angular range resistance (minAngle .. maxAngle with progressive softMargin)
      const softMin = h.minAngle + h.softMargin;
      const softMax = h.maxAngle - h.softMargin;
      let targetDistDelta = 0;
      let zoneT = 0;

      if (theta < softMin) {
        zoneT = THREE.MathUtils.clamp((softMin - theta) / Math.max(0.05, h.softMargin), 0, 1.5);
        // Too folded: push child away from parent
        const desiredTheta = h.minAngle + h.softMargin * 0.35;
        const desiredChord = Math.sqrt(Math.max(1e-4, lu * lu + lv * lv - 2 * lu * lv * Math.cos(desiredTheta)));
        const curChord = pA.distanceTo(pC);
        targetDistDelta = Math.max(0, desiredChord - curChord) * Math.min(1, zoneT * zoneT) * effectiveStiff * 0.35;
      } else if (theta > softMax) {
        zoneT = THREE.MathUtils.clamp((theta - softMax) / Math.max(0.05, h.softMargin), 0, 1.5);
        // Too straight (approaching hyperextension): pull child slightly toward parent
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

  /**
   * Progressive soft cone limits for spine, neck, and head:
   * keeps the child bone within `maxAngle` of the parent bone's continuation axis,
   * ramping spring-damper resistance smoothly across `softMargin`.
   */
  private solveSoftCones(
    joints: readonly THREE.Vector3[],
    prevJoints: readonly THREE.Vector3[],
    applyDamping: boolean,
  ): void {
    const stiffBase = THREE.MathUtils.clamp(this.config.softLimitStiffness, 0.05, 1.0);
    const dampBase = THREE.MathUtils.clamp(this.config.softLimitDamping, 0, 0.85);

    for (const c of CONE_LIMITS) {
      const pBase = joints[c.base];
      const pPivot = joints[c.pivot];
      const pTip = joints[c.tip];

      const integrity = this.jointIntegrity[c.pivot];
      const effectiveStiff = stiffBase * (0.25 + 0.75 * integrity);

      const axis = this.vA.subVectors(pPivot, pBase);
      const limb = this.vB.subVectors(pTip, pPivot);
      const axisLen = axis.length();
      const limbLen = limb.length();
      if (axisLen < 1e-4 || limbLen < 1e-4) continue;
      axis.multiplyScalar(1 / axisLen);
      const limbDir = this.vC.copy(limb).multiplyScalar(1 / limbLen);

      const cosAng = THREE.MathUtils.clamp(axis.dot(limbDir), -1, 1);
      const ang = Math.acos(cosAng);
      const softStart = c.maxAngle - c.softMargin;
      if (ang <= softStart) continue;

      const t = THREE.MathUtils.clamp((ang - softStart) / Math.max(0.05, c.softMargin), 0, 1.5);
      // Desired target position on the cone boundary
      const clampedAng = Math.min(ang, c.maxAngle);
      const blend = Math.min(1, t * t) * effectiveStiff * 0.45;
      const desiredAng = THREE.MathUtils.lerp(ang, Math.max(softStart, clampedAng * 0.92), blend);

      // Perpendicular component of limbDir relative to axis
      const perp = this.vD.copy(limbDir).addScaledVector(axis, -cosAng);
      const perpLen = perp.length();
      if (perpLen < 1e-5) continue;
      perp.multiplyScalar(1 / perpLen);

      // Reconstruct constrained tip direction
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

  /** Lightweight sphere-pair separation keeping limbs from clipping through the torso or opposite limbs. */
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
      const push = (minDist - d) * 0.35 / d;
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
    for (let i = 0; i < J.COUNT; i++) {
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
