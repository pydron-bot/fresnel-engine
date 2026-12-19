/**
 * Articulated Rigid-Body XPBD Solver (`src/physics/articulatedBody.ts`):
 *
 * Phase 0 foundation for Dynamic Motion Synthesis (DMS) in `fresnel-engine/characters`.
 * Implements Extended Position Based Dynamics (Müller et al., 2020) for an articulated
 * 15-body humanoid skeleton with:
 *  - True 3D rigid-body inertia tensors (anthropometric mass distribution, de Leva 1996, ~75 kg).
 *  - Ball-socket positional joints + 1-DOF hinge (knees/elbows) and 3-DOF swing-twist
 *    (spine, chest, neck, head, shoulders, hips, ankles) soft angular limits.
 *  - Force-limited angular orientation motors (torque-capped internal equal-and-opposite
 *    actuators, supporting both local-frame and world-frame targets for Phase 1 SIMBICON).
 *  - 3D environment contacts (heightfield, 3D AABB/OBB stairs/platforms/walls, cylinders)
 *    with static & dynamic Coulomb friction and non-adjacent self-collision.
 *  - Whole-body biomechanical sensors: COM position/velocity, whole-body angular momentum L
 *    (Liu & Popović 2002), foot contact state, and Instantaneous Capture Point (ICP).
 *  - Direct 18-bone `HumanoidRig` posing (including true limb twist) with zero per-frame
 *    heap allocations.
 */
import * as THREE from 'three';
import { humanoidDims, type HumanoidBone, type HumanoidDims, type HumanoidProportions } from '../assets/humanoid/rig';

/** 21 rigid-body links (R4: +hands, +toes, +clavicles) driving the engine's 18-bone humanoid hierarchy. */
export const ARTICULATED_BODY = {
  PELVIS: 0,
  SPINE: 1,
  CHEST: 2,
  NECK: 3,
  HEAD: 4,
  UPPER_ARM_L: 5,
  LOWER_ARM_L: 6,
  UPPER_ARM_R: 7,
  LOWER_ARM_R: 8,
  THIGH_L: 9,
  SHIN_L: 10,
  FOOT_L: 11,
  THIGH_R: 12,
  SHIN_R: 13,
  FOOT_R: 14,
  HAND_L: 15,
  HAND_R: 16,
  TOE_L: 17,
  TOE_R: 18,
  CLAVICLE_L: 19,
  CLAVICLE_R: 20,
  COUNT: 21,
} as const;

export type ArticulatedBodyIndex = Exclude<(typeof ARTICULATED_BODY)[keyof typeof ARTICULATED_BODY], 21>;

/** Named indices into `ArticulatedHumanoid.joints` and `ArticulatedHumanoid.motors`. */
export const ARTICULATED_JOINT = {
  SPINE: 0,
  CHEST: 1,
  NECK: 2,
  HEAD: 3,
  SHOULDER_L: 4,
  ELBOW_L: 5,
  SHOULDER_R: 6,
  ELBOW_R: 7,
  HIP_L: 8,
  KNEE_L: 9,
  ANKLE_L: 10,
  HIP_R: 11,
  KNEE_R: 12,
  ANKLE_R: 13,
  WRIST_L: 14,
  WRIST_R: 15,
  TOE_L: 16,
  TOE_R: 17,
  CLAVICLE_L: 18,
  CLAVICLE_R: 19,
  COUNT: 20,
} as const;

export interface BoxCollider3D {
  /** Center position in world space. */
  cx: number;
  cy: number;
  cz: number;
  /** Half-extents along local X, Y, Z. */
  hx: number;
  hy: number;
  hz: number;
  /** Optional yaw rotation around +Y (radians, default 0 for fast AABB). */
  yaw?: number;
  /** Surface friction override (default 0.85). */
  friction?: number;
}

export interface CylinderCollider3D {
  x: number;
  z: number;
  radius: number;
  minY?: number;
  maxY?: number;
  friction?: number;
}

/** A body of water the rig floats in (see `ArticulatedEnvironment.water`). */
export interface ArticulatedWater {
  /** Water surface height (m): a constant, or a function of world (x, z) for waves. */
  level: number | ((x: number, z: number) => number);
  /** Water density (kg/m³). Default `1000`. */
  density?: number;
  /** Average body density (kg/m³); below the water density the body floats. Default `985` (lungs half full). */
  bodyDensity?: number;
  /** Linear drag per second on fully submerged bodies (applied implicitly, stable at any step). Default `2.2`. */
  linearDrag?: number;
  /** Angular drag per second on fully submerged bodies. Default `3`. */
  angularDrag?: number;
}

export interface ArticulatedEnvironment {
  heightAt?: (x: number, z: number) => number;
  boxes?: readonly BoxCollider3D[];
  cylinders?: readonly CylinderCollider3D[];
  gravity?: number;
  groundFriction?: number;
  /** Optional water: each body gets buoyancy for the fraction of it below the surface, plus drag. */
  water?: ArticulatedWater;
}

export interface ArticulatedJointMotor {
  /** Target relative orientation (child relative to parent, or world-space when `worldSpace` is true). */
  readonly targetQuat: THREE.Quaternion;
  /** Use `targetQuat` in world frame (e.g. SIMBICON swing-hip & stance-hip control). Default `false`. */
  worldSpace: boolean;
  /**
   * When `worldSpace` is true, drive the *parent* body toward `targetQuat` (reacting internally
   * against the child body, e.g. stance hip driving pelvis upright against the planted stance leg).
   * Default `false`.
   */
  driveParentWorld: boolean;
  /** Motor stiffness scale [0..1] (0 = limp/off, 1 = full configured compliance). */
  strength: number;
  /** Maximum internal torque (N·m) this actuator can exert (force-limited actuator). */
  maxTorque: number;
  /** Relative angular velocity damping [0..1] between parent and child. */
  damping: number;
  /**
   * Optional muscle co-contraction [0..1] (R2): adds joint stiffness and damping without changing
   * the motor's target orientation (used for reflex stiffening, anticipation, and bracing).
   * Default `0`.
   */
  coContraction: number;
}

/** Asymmetric 4-direction swing limits (rad) in the parent-local frame. */
export interface AsymmetricSwingLimits {
  /** +X swing half-angle (rad). */
  posX: number;
  /** -X swing half-angle (rad). */
  negX: number;
  /** +Z (or +Y for Z-twist ankles) swing half-angle (rad). */
  posOther: number;
  /** -Z (or -Y for Z-twist ankles) swing half-angle (rad). */
  negOther: number;
}

export interface ArticulatedJointSpec {
  readonly name: string;
  readonly parent: number;
  readonly child: number;
  readonly kind: 'hinge' | 'swingTwist';
  /** Joint anchor in parent COM-local space. */
  readonly localAnchorA: THREE.Vector3;
  /** Joint anchor in child COM-local space. */
  readonly localAnchorB: THREE.Vector3;
  /** Primary hinge axis (for `'hinge'`) or twist axis (for `'swingTwist'`) in parent local space. */
  readonly axis: THREE.Vector3;
  /** For `'hinge'`: min/max angle (rad). For `'swingTwist'`: min/max twist (rad). */
  minAngle: number;
  maxAngle: number;
  /** For `'swingTwist'`: symmetric fallback / max swing cone half-angle (rad). */
  swingMax: number;
  /** Optional asymmetric elliptical swing limits (rad) in parent-local axes (R2, Soucie 2011 / OpenSim). */
  swingLimits?: AsymmetricSwingLimits;
  /** Soft limit compliance (m^2 / N or rad / N·m). Higher = softer tendon cushion. */
  limitCompliance: number;
  /** Default motor compliance when strength = 1. */
  motorCompliance: number;
  /** Default max internal torque (N·m). */
  defaultMaxTorque: number;
  /** Scale on `motor.maxTorque` for +X (local pitch) torque direction (R2, default `1`). */
  torquePosScale: number;
  /** Scale on `motor.maxTorque` for -X (local pitch) torque direction (R2, default `1`). */
  torqueNegScale: number;
}

export interface ArticulatedBodyLink {
  readonly index: number;
  readonly bone: HumanoidBone | null;
  readonly parent: number;
  mass: number;
  invMass: number;
  readonly inertiaLocal: THREE.Vector3;
  readonly invInertiaLocal: THREE.Vector3;
  /** Capsule/box half-extents (hx, hy, hz) in body-local space. */
  readonly halfSize: THREE.Vector3;
  /** Offset from this body's COM to its humanoid bone joint origin (local space). */
  readonly boneOriginLocal: THREE.Vector3;
  /** Local contact probe points [lx, ly, lz, radius] for 3D collision. */
  readonly probes: readonly (readonly [number, number, number, number])[];
  /** Live simulation state. */
  readonly pos: THREE.Vector3;
  readonly prevPos: THREE.Vector3;
  readonly vel: THREE.Vector3;
  readonly quat: THREE.Quaternion;
  readonly prevQuat: THREE.Quaternion;
  readonly angVel: THREE.Vector3;
  /**
   * Linear velocity averaged over the whole last `step(dt)` call (position change / dt). Unlike `vel`,
   * which is the last substep's velocity, it is free of intra-frame solver swing, which makes it the
   * better signal for measuring how much a body is really moving (e.g. settle / jitter checks).
   */
  readonly frameVel: THREE.Vector3;
  /** Angular velocity averaged over the whole last `step(dt)` call (orientation change / dt). See `frameVel`. */
  readonly frameAngVel: THREE.Vector3;
  /** True if any contact probe touched the environment on the last step. */
  inContact: boolean;
  /** Most recent world-space contact point on this body (valid when `inContact` is true). */
  readonly lastContactPoint: THREE.Vector3;
  /** When true, body acts as an infinite-mass kinematic anchor (e.g. lower body during partial-body physics). */
  kinematic: boolean;
}

export interface ArticulatedSensors {
  /** Whole-body center of mass (world space, m). */
  readonly com: THREE.Vector3;
  /** Whole-body COM linear velocity (m/s). */
  readonly comVel: THREE.Vector3;
  /** Whole-body angular momentum about COM (kg·m^2/s; Liu & Popović Eq. 14). */
  readonly angularMomentum: THREE.Vector3;
  /** Instantaneous Capture Point on the XZ plane (m): com_xz + comVel_xz * sqrt(h / g). */
  readonly capturePoint: THREE.Vector3;
  /** Pelvis height above ground (m). */
  pelvisHeight: number;
  /** Left / right foot ground contact flags. */
  leftFootContact: boolean;
  rightFootContact: boolean;
  /** Midpoint of grounded foot contacts (or feet midpoint when airborne). */
  readonly supportCenter: THREE.Vector3;
  /** Total mass (kg). */
  totalMass: number;
}

/**
 * Cumulative mechanical work and impulse injected by external "hand of god" assists
 * (`applyGroundAssistSubstep`, get-up lift/roll/centering, wall roll-over assist).
 * Used by `dms:batch` and Phase 0–3 realism tracking to measure how much physics relies on external help.
 */
export interface ArticulatedAssistStats {
  /** Cumulative absolute mechanical work (J) done by external assists (linear + rotational |ΔKE|). */
  work: number;
  /** Cumulative linear impulse magnitude (N·s) applied by external assists (∑ m·|Δv|). */
  linearImpulse: number;
  /** Cumulative angular impulse magnitude (N·m·s) applied by external assists (∑ |I·Δω|). */
  angularImpulse: number;
}

export interface ArticulatedConfig {
  /** XPBD substeps per `step(dt)` call. Default `4` (240 Hz at 60 fps). */
  substeps: number;
  /** Global motor strength multiplier [0..2]. Default `1.0`. */
  motorScale: number;
  /** Global joint angular damping multiplier [0..2]. Default `1.0`. */
  dampingScale: number;
  /** Global ground/obstacle friction coefficient. Default `0.85`. */
  friction: number;
  /** Enable non-adjacent body self-collision. Default `true`. */
  selfCollision: boolean;
  /** Gravity acceleration (m/s^2, negative = down). Default `-9.81`. */
  gravity: number;
  /** Enable R2 muscle model: directional torque caps, Hill-type torque-velocity scaling, and asymmetric swing cones. Default `true`. */
  muscleModel: boolean;
}

/** Force-limited world-space pin constraint (used by `Grab` / `Dangle` / `Yanked` DMS behaviors). */
export interface ArticulatedPin {
  active: boolean;
  bodyIndex: number;
  readonly localAnchor: THREE.Vector3;
  readonly worldTarget: THREE.Vector3;
  /** XPBD positional compliance (m/N). Lower = stiffer grip. Default `0.0004`. */
  compliance: number;
  /** Maximum grip force (N) before the pin slips or breaks. Default `650`. */
  maxForce: number;
  /** If true, pin automatically deactivates when required force exceeds `maxForce`. Default `true`. */
  breakOnOverload: boolean;
  /** Last measured constraint force (N). */
  lastForce: number;
}

export const DEFAULT_ARTICULATED_CONFIG: ArticulatedConfig = {
  substeps: 4,
  motorScale: 1.0,
  dampingScale: 1.0,
  friction: 0.85,
  selfCollision: true,
  gravity: -9.81,
  muscleModel: true,
};

const B = ARTICULATED_BODY;
/** Number of world pin slots (see `ArticulatedHumanoid.pins`). */
export const ARTICULATED_PIN_SLOTS = 10;
const PIN_SLOTS = ARTICULATED_PIN_SLOTS;
const MAX_ANG_VEL = 32;
/** Contact margin (m): probes this close to a surface keep friction even at zero penetration. */
const CONTACT_SLOP = 0.002;
/** Static-friction anchor slots per body (one per contact probe; bodies have at most 3 probes). */
const ANCHOR_SLOTS = 4;
const MAX_LIN_VEL = 40;
/**
 * Motor derivative time-constant scale (seconds at `m.damping = 1`, `dampingScale = 1`) for implicit
 * XPBD Rayleigh damping inside `solveJointMotor`. Gives `tauD = m.damping * dampingScale * MOTOR_DAMPING_TAU`
 * so active motors brake orbital limb momentum before `solveJointPosition` instead of ringing like
 * undamped springs.
 */
const MOTOR_DAMPING_TAU = 0.06;

/** Non-adjacent body pairs [bodyA, bodyB, minDist] for lightweight self-collision. */
const SELF_COLLISION_PAIRS: readonly (readonly [number, number, number])[] = [
  [B.LOWER_ARM_L, B.CHEST, 0.21],
  [B.LOWER_ARM_R, B.CHEST, 0.21],
  [B.LOWER_ARM_L, B.PELVIS, 0.20],
  [B.LOWER_ARM_R, B.PELVIS, 0.20],
  [B.LOWER_ARM_L, B.HEAD, 0.19],
  [B.LOWER_ARM_R, B.HEAD, 0.19],
  [B.SHIN_L, B.SHIN_R, 0.14],
  [B.FOOT_L, B.FOOT_R, 0.14],
  [B.THIGH_L, B.THIGH_R, 0.15],
  [B.HEAD, B.PELVIS, 0.42],
];

/** Principal inertia of a solid box (mass m, half-extents hx, hy, hz). */
function boxInertia(m: number, hx: number, hy: number, hz: number): THREE.Vector3 {
  const sx = hx * 2, sy = hy * 2, sz = hz * 2;
  const f = m / 12;
  return new THREE.Vector3(
    Math.max(1e-4, f * (sy * sy + sz * sz)),
    Math.max(1e-4, f * (sx * sx + sz * sz)),
    Math.max(1e-4, f * (sx * sx + sy * sy)),
  );
}

/**
 * Pure-TypeScript, zero-allocation 15-body XPBD Articulated Humanoid Ragdoll.
 * Provides rigid-body inertia, soft swing-twist & hinge limits, force-limited internal
 * joint motors, 3D contact friction (heightfield + boxes/stairs + cylinders), and
 * whole-body biomechanical sensors.
 */
export class ArticulatedHumanoid {
  readonly dims: HumanoidDims;
  readonly config: ArticulatedConfig;
  readonly bodies: readonly ArticulatedBodyLink[];
  readonly joints: readonly ArticulatedJointSpec[];
  readonly motors: readonly ArticulatedJointMotor[];
  /**
   * Per joint (index-aligned with `motors`): the largest fraction of the motor's torque cap (`maxTorque`) it
   * needed during the last `step()`'s substeps. ≥ 1 means the motor was saturated (asked for more torque than
   * it can give); 0 when it was off or already on target.
   */
  readonly motorLoad: Float32Array;
  /**
   * Reusable force-limited world-space pins. Slots used by DMS: 0 = left hand / 1 = right hand (grab, vault),
   * 4..5 = hand restraints, 6..7 = being carried (pelvis, chest), 8..9 = ankle restraints. Slots 2..3 are left
   * for custom use (e.g. the Fine Motor Inspector's limb-drag tether uses 3).
   */
  readonly pins: readonly ArticulatedPin[];
  /** Cumulative work (J) and impulse (N·s / N·m·s) injected by external assists since the last reset. */
  readonly assistStats: ArticulatedAssistStats = { work: 0, linearImpulse: 0, angularImpulse: 0 };
  totalMass: number;

  // Scratch math objects (zero per-step allocations)
  private readonly v1 = new THREE.Vector3();
  private readonly v2 = new THREE.Vector3();
  private readonly v3 = new THREE.Vector3();
  private readonly v4 = new THREE.Vector3();
  private readonly v5 = new THREE.Vector3();
  private readonly v6 = new THREE.Vector3();
  private readonly v7 = new THREE.Vector3();
  private readonly q1 = new THREE.Quaternion();
  private readonly q2 = new THREE.Quaternion();
  private readonly q3 = new THREE.Quaternion();
  private readonly q4 = new THREE.Quaternion();
  private readonly worldQuats: THREE.Quaternion[] = Array.from({ length: B.COUNT }, () => new THREE.Quaternion());
  private readonly restLocalQuats: THREE.Quaternion[] = Array.from({ length: B.COUNT }, () => new THREE.Quaternion());
  private readonly frameStartPos: THREE.Vector3[] = Array.from({ length: B.COUNT }, () => new THREE.Vector3());
  private readonly frameStartQuat: THREE.Quaternion[] = Array.from({ length: B.COUNT }, () => new THREE.Quaternion());
  /** Topological joint traversal order (parent-before-child) for `resetStanding()`. */
  private readonly jointTopoOrder: number[] = [];
  /** Sum of ground normal positional impulses on the body whose contacts are being solved. */
  private contactLambdaN = 0;
  /** Static-friction anchors per (body, probe): world xyz, and the substep they were last held. */
  private readonly anchors = new Float64Array(B.COUNT * ANCHOR_SLOTS * 3);
  private readonly anchorStamp = new Float64Array(B.COUNT * ANCHOR_SLOTS);
  private substepCount = 0;
  /** Per-probe share of half the body weight as a positional impulse for this substep (m·g·h² / 2 / 3). */
  private footWeightImpulse = 0;
  private lastGravity = -9.81;
  /** Ground normal impulse per body from this substep's contact pass (for the end-of-substep torsion pass). */
  private readonly groundLambda = new Float64Array(B.COUNT);
  /** Pre-contact vertical velocity per body in the current substep (gates inelastic rebound clamp). */
  private readonly preContactVy = new Float64Array(B.COUNT);
  /** Mass-weighted fraction of the body under water after the last `step()` (0 = dry, 1 = fully submerged). */
  private lastSubmersion = 0;
  /** Base (unloaded) mass and local inertia per body, for `attachObject` / `detachObjects`. */
  private readonly baseMass: number[] = [];
  private readonly baseInertia: THREE.Vector3[] = [];
  /** Pending grounded balance assist for the next `step()` (see `applyGroundedBalanceAssist`). */
  private readonly groundAssist = {
    active: false,
    supportScale: 1,
    targetQuat: new THREE.Quaternion(),
    kpOrient: 0,
    kdOrient: 0,
    hasHeight: false,
    targetY: 0,
    kpHeight: 0,
    kdHeight: 0,
    maxTorque: 260,
    /** Horizontal COM PD (see `setGroundedHorizontalAssist`). */
    hasHorizontal: false,
    anchorX: 0,
    anchorZ: 0,
    kpHoriz: 0,
    kdHoriz: 0,
    maxHoriz: 0,
  };

  constructor(proportions?: HumanoidProportions, config?: Partial<ArticulatedConfig>) {
    this.dims = humanoidDims(proportions);
    this.config = { ...DEFAULT_ARTICULATED_CONFIG, ...config };

    const d = this.dims;
    const h = d.h;
    const sw = d.sw;

    // Rest world positions of each humanoid bone joint (matching rig.ts offsets at identity rotation)
    const restJoint = new Map<HumanoidBone, THREE.Vector3>();
    const setBone = (name: HumanoidBone, parent?: HumanoidBone) => {
      const p = d.offsets[name].clone();
      if (parent) p.add(restJoint.get(parent)!);
      restJoint.set(name, p);
    };
    setBone('root');
    setBone('hips', 'root');
    setBone('spine', 'hips');
    setBone('chest', 'spine');
    setBone('neck', 'chest');
    setBone('head', 'neck');
    setBone('upperArmL', 'chest');
    setBone('lowerArmL', 'upperArmL');
    setBone('handL', 'lowerArmL');
    setBone('upperArmR', 'chest');
    setBone('lowerArmR', 'upperArmR');
    setBone('handR', 'lowerArmR');
    setBone('thighL', 'hips');
    setBone('shinL', 'thighL');
    setBone('footL', 'shinL');
    setBone('thighR', 'hips');
    setBone('shinR', 'thighR');
    setBone('footR', 'shinR');

    // Anthropometric segment definitions (de Leva 1996, ~75 kg adult; 21 bodies in R4)
    type BodyDef = {
      index: number;
      bone: HumanoidBone | null;
      parent: number;
      mass: number;
      comWorld: THREE.Vector3;
      halfSize: THREE.Vector3;
      probes: readonly (readonly [number, number, number, number])[];
    };

    const mid = (a: HumanoidBone, b: HumanoidBone, t = 0.5) =>
      restJoint.get(a)!.clone().lerp(restJoint.get(b)!, t);

    const headJ = restJoint.get('head')!;
    const handLJ = restJoint.get('handL')!;
    const handRJ = restJoint.get('handR')!;
    const upperArmLJ = restJoint.get('upperArmL')!;
    const upperArmRJ = restJoint.get('upperArmR')!;
    const footLJ = restJoint.get('footL')!;
    const footRJ = restJoint.get('footR')!;

    // Sternoclavicular anchors (near chest top-center) and metatarsal ball anchors (forefoot hinge)
    const clavAnchorL = new THREE.Vector3(0.035 * sw, upperArmLJ.y, upperArmLJ.z);
    const clavAnchorR = new THREE.Vector3(-0.035 * sw, upperArmRJ.y, upperArmRJ.z);
    const clavHalfLen = Math.max(0.04, Math.abs(upperArmLJ.x - clavAnchorL.x) * 0.5);
    const toeAnchorL = footLJ.clone().add(new THREE.Vector3(0, -d.ankle * 0.48, 0.115));
    const toeAnchorR = footRJ.clone().add(new THREE.Vector3(0, -d.ankle * 0.48, 0.115));

    const defs: BodyDef[] = [
      {
        index: B.PELVIS, bone: 'hips', parent: -1, mass: 11.2,
        comWorld: mid('hips', 'spine', 0.45),
        halfSize: new THREE.Vector3(0.145 * sw, 0.085 * h, 0.11),
        probes: [[0, 0, 0, 0.11], [0.10 * sw, 0, 0, 0.09], [-0.10 * sw, 0, 0, 0.09]],
      },
      {
        index: B.SPINE, bone: 'spine', parent: B.PELVIS, mass: 10.5,
        comWorld: mid('spine', 'chest', 0.5),
        halfSize: new THREE.Vector3(0.135 * sw, 0.10 * h, 0.105),
        probes: [[0, 0, 0, 0.11]],
      },
      {
        index: B.CHEST, bone: 'chest', parent: B.SPINE, mass: 13.7,
        comWorld: mid('chest', 'neck', 0.52),
        halfSize: new THREE.Vector3(0.175 * sw, 0.125 * h, 0.115),
        probes: [[0, 0, 0, 0.12], [0.14 * sw, 0.05 * h, 0, 0.085], [-0.14 * sw, 0.05 * h, 0, 0.085]],
      },
      {
        index: B.NECK, bone: 'neck', parent: B.CHEST, mass: 1.4,
        comWorld: mid('neck', 'head', 0.5),
        halfSize: new THREE.Vector3(0.055, 0.045 * h, 0.055),
        probes: [[0, 0, 0, 0.055]],
      },
      {
        index: B.HEAD, bone: 'head', parent: B.NECK, mass: 4.9,
        comWorld: headJ.clone().add(new THREE.Vector3(0, 0.095 * h, 0.01)),
        halfSize: new THREE.Vector3(0.085, 0.105 * h, 0.095),
        probes: [[0, 0.01, 0, 0.095], [0, 0.06, 0, 0.08]],
      },
      {
        index: B.UPPER_ARM_L, bone: 'upperArmL', parent: B.CLAVICLE_L, mass: 2.1,
        comWorld: mid('upperArmL', 'lowerArmL', 0.5),
        halfSize: new THREE.Vector3(0.048, d.upperArm * 0.48, 0.048),
        probes: [[0, d.upperArm * 0.35, 0, 0.05], [0, -d.upperArm * 0.35, 0, 0.045]],
      },
      {
        index: B.LOWER_ARM_L, bone: 'lowerArmL', parent: B.UPPER_ARM_L, mass: 1.15,
        comWorld: mid('lowerArmL', 'handL', 0.48),
        halfSize: new THREE.Vector3(0.042, d.lowerArm * 0.46, 0.042),
        probes: [[0, d.lowerArm * 0.30, 0, 0.042], [0, -d.lowerArm * 0.35, 0, 0.038]],
      },
      {
        index: B.UPPER_ARM_R, bone: 'upperArmR', parent: B.CLAVICLE_R, mass: 2.1,
        comWorld: mid('upperArmR', 'lowerArmR', 0.5),
        halfSize: new THREE.Vector3(0.048, d.upperArm * 0.48, 0.048),
        probes: [[0, d.upperArm * 0.35, 0, 0.05], [0, -d.upperArm * 0.35, 0, 0.045]],
      },
      {
        index: B.LOWER_ARM_R, bone: 'lowerArmR', parent: B.UPPER_ARM_R, mass: 1.15,
        comWorld: mid('lowerArmR', 'handR', 0.48),
        halfSize: new THREE.Vector3(0.042, d.lowerArm * 0.46, 0.042),
        probes: [[0, d.lowerArm * 0.30, 0, 0.042], [0, -d.lowerArm * 0.35, 0, 0.038]],
      },
      {
        index: B.THIGH_L, bone: 'thighL', parent: B.PELVIS, mass: 7.5,
        comWorld: mid('thighL', 'shinL', 0.46),
        halfSize: new THREE.Vector3(0.072, d.thigh * 0.48, 0.072),
        probes: [[0, d.thigh * 0.32, 0, 0.072], [0, -d.thigh * 0.38, 0, 0.062]],
      },
      {
        index: B.SHIN_L, bone: 'shinL', parent: B.THIGH_L, mass: 3.4,
        comWorld: mid('shinL', 'footL', 0.48),
        halfSize: new THREE.Vector3(0.054, d.shin * 0.48, 0.054),
        probes: [[0, d.shin * 0.35, 0, 0.055], [0, -d.shin * 0.38, 0, 0.048]],
      },
      {
        index: B.FOOT_L, bone: 'footL', parent: B.SHIN_L, mass: 0.85,
        comWorld: footLJ.clone().add(new THREE.Vector3(0, -d.ankle * 0.48, 0.030)),
        halfSize: new THREE.Vector3(0.052, d.ankle * 0.46, 0.095),
        // Heel + inner/outer metatarsal ball (toes extend forward via TOE_L hinge)
        probes: [
          [0, -d.ankle * 0.08, -0.090, 0.036],
          [0.045, -d.ankle * 0.08, 0.070, 0.036],
          [-0.045, -d.ankle * 0.08, 0.070, 0.036],
        ],
      },
      {
        index: B.THIGH_R, bone: 'thighR', parent: B.PELVIS, mass: 7.5,
        comWorld: mid('thighR', 'shinR', 0.46),
        halfSize: new THREE.Vector3(0.072, d.thigh * 0.48, 0.072),
        probes: [[0, d.thigh * 0.32, 0, 0.072], [0, -d.thigh * 0.38, 0, 0.062]],
      },
      {
        index: B.SHIN_R, bone: 'shinR', parent: B.THIGH_R, mass: 3.4,
        comWorld: mid('shinR', 'footR', 0.48),
        halfSize: new THREE.Vector3(0.054, d.shin * 0.48, 0.054),
        probes: [[0, d.shin * 0.35, 0, 0.055], [0, -d.shin * 0.38, 0, 0.048]],
      },
      {
        index: B.FOOT_R, bone: 'footR', parent: B.SHIN_R, mass: 0.85,
        comWorld: footRJ.clone().add(new THREE.Vector3(0, -d.ankle * 0.48, 0.030)),
        halfSize: new THREE.Vector3(0.052, d.ankle * 0.46, 0.095),
        probes: [
          [0, -d.ankle * 0.08, -0.090, 0.036],
          [0.045, -d.ankle * 0.08, 0.070, 0.036],
          [-0.045, -d.ankle * 0.08, 0.070, 0.036],
        ],
      },
      // R4: Hands (palm bracing, push-ups, grab targets)
      {
        index: B.HAND_L, bone: 'handL', parent: B.LOWER_ARM_L, mass: 0.55,
        comWorld: handLJ.clone().add(new THREE.Vector3(0, -d.hand * 0.45, 0)),
        halfSize: new THREE.Vector3(0.048, d.hand * 0.48, 0.036),
        probes: [[0, 0, 0, 0.034], [0, -d.hand * 0.40, 0, 0.028]],
      },
      {
        index: B.HAND_R, bone: 'handR', parent: B.LOWER_ARM_R, mass: 0.55,
        comWorld: handRJ.clone().add(new THREE.Vector3(0, -d.hand * 0.45, 0)),
        halfSize: new THREE.Vector3(0.048, d.hand * 0.48, 0.036),
        probes: [[0, 0, 0, 0.034], [0, -d.hand * 0.40, 0, 0.028]],
      },
      // R4: Toes (heel-off, push-off, tiptoe teeter)
      {
        index: B.TOE_L, bone: null, parent: B.FOOT_L, mass: 0.35,
        comWorld: toeAnchorL.clone().add(new THREE.Vector3(0, 0, 0.032)),
        halfSize: new THREE.Vector3(0.052, d.ankle * 0.38, 0.042),
        probes: [
          [0.034, -d.ankle * 0.08, 0.018, 0.036],
          [-0.034, -d.ankle * 0.08, 0.018, 0.036],
        ],
      },
      {
        index: B.TOE_R, bone: null, parent: B.FOOT_R, mass: 0.35,
        comWorld: toeAnchorR.clone().add(new THREE.Vector3(0, 0, 0.032)),
        halfSize: new THREE.Vector3(0.052, d.ankle * 0.38, 0.042),
        probes: [
          [0.034, -d.ankle * 0.08, 0.018, 0.036],
          [-0.034, -d.ankle * 0.08, 0.018, 0.036],
        ],
      },
      // R4: Clavicles / shoulder girdle (clavicle + scapula inertia so shoulder motors react cleanly without sag)
      {
        index: B.CLAVICLE_L, bone: null, parent: B.CHEST, mass: 1.4,
        comWorld: clavAnchorL.clone().lerp(upperArmLJ, 0.5),
        halfSize: new THREE.Vector3(0.095, 0.085, 0.085),
        probes: [[0, 0, 0, 0.045]],
      },
      {
        index: B.CLAVICLE_R, bone: null, parent: B.CHEST, mass: 1.4,
        comWorld: clavAnchorR.clone().lerp(upperArmRJ, 0.5),
        halfSize: new THREE.Vector3(0.095, 0.085, 0.085),
        probes: [[0, 0, 0, 0.045]],
      },
    ];

    let sumMass = 0;
    const bodies: ArticulatedBodyLink[] = [];
    for (const def of defs) {
      sumMass += def.mass;
      const inertia = boxInertia(def.mass, def.halfSize.x, def.halfSize.y, def.halfSize.z);
      const boneWorld = def.bone ? restJoint.get(def.bone)! : def.comWorld;
      bodies.push({
        index: def.index,
        bone: def.bone,
        parent: def.parent,
        mass: def.mass,
        invMass: 1 / def.mass,
        inertiaLocal: inertia,
        invInertiaLocal: new THREE.Vector3(1 / inertia.x, 1 / inertia.y, 1 / inertia.z),
        halfSize: def.halfSize,
        boneOriginLocal: boneWorld.clone().sub(def.comWorld),
        probes: def.probes,
        pos: def.comWorld.clone(),
        prevPos: def.comWorld.clone(),
        vel: new THREE.Vector3(),
        quat: new THREE.Quaternion(),
        prevQuat: new THREE.Quaternion(),
        angVel: new THREE.Vector3(),
        frameVel: new THREE.Vector3(),
        frameAngVel: new THREE.Vector3(),
        inContact: false,
        lastContactPoint: new THREE.Vector3(),
        kinematic: false,
      });
    }
    this.bodies = bodies;
    this.totalMass = sumMass;
    for (const b of this.bodies) {
      this.baseMass.push(b.mass);
      this.baseInertia.push(b.inertiaLocal.clone());
    }

    // 20 anatomical joints connecting the 21 bodies
    const mkJoint = (
      name: string,
      parent: number,
      child: number,
      anchor: HumanoidBone | THREE.Vector3,
      kind: 'hinge' | 'swingTwist',
      axis: [number, number, number],
      minAngle: number,
      maxAngle: number,
      swingMax: number,
      defaultMaxTorque: number,
      motorCompliance = 0.004,
      limitCompliance = 0.0008,
      torquePosScale = 1,
      torqueNegScale = 1,
      swingLimits?: AsymmetricSwingLimits,
    ): ArticulatedJointSpec => {
      const anchorWorld = typeof anchor === 'string' ? restJoint.get(anchor)! : anchor;
      return {
        name,
        parent,
        child,
        kind,
        localAnchorA: anchorWorld.clone().sub(bodies[parent].pos),
        localAnchorB: anchorWorld.clone().sub(bodies[child].pos),
        axis: new THREE.Vector3(axis[0], axis[1], axis[2]).normalize(),
        minAngle,
        maxAngle,
        swingMax,
        swingLimits,
        limitCompliance,
        motorCompliance,
        defaultMaxTorque,
        torquePosScale,
        torqueNegScale,
      };
    };

    // R2 directional torque scales (approximate adult male peak isometric ratios, replace with Anderson 2007 fits)
    // and asymmetric elliptical swing limits (approximate normative ROM, Soucie 2011 / OpenSim).
    const joints: ArticulatedJointSpec[] = [
      mkJoint('spine', B.PELVIS, B.SPINE, 'spine', 'swingTwist', [0, 1, 0], -0.45, 0.45, 0.55, 240, 0.0008, 0.0008, 0.85, 1.0,
        { posX: 0.55, negX: 0.35, posOther: 0.45, negOther: 0.45 }),
      mkJoint('chest', B.SPINE, B.CHEST, 'chest', 'swingTwist', [0, 1, 0], -0.45, 0.45, 0.55, 240, 0.0008, 0.0008, 0.85, 1.0,
        { posX: 0.55, negX: 0.35, posOther: 0.45, negOther: 0.45 }),
      mkJoint('neck', B.CHEST, B.NECK, 'neck', 'swingTwist', [0, 1, 0], -0.55, 0.55, 0.60, 75, 0.003, 0.0008, 1.0, 1.0,
        { posX: 0.70, negX: 0.65, posOther: 0.60, negOther: 0.60 }),
      mkJoint('head', B.NECK, B.HEAD, 'head', 'swingTwist', [0, 1, 0], -0.65, 0.65, 0.65, 65, 0.003, 0.0008, 1.0, 1.0,
        { posX: 0.70, negX: 0.65, posOther: 0.60, negOther: 0.60 }),
      mkJoint('shoulderL', B.CLAVICLE_L, B.UPPER_ARM_L, 'upperArmL', 'swingTwist', [0, -1, 0], -1.1, 1.1, 2.55, 110, 0.0025, 0.0008, 0.80, 1.0,
        { posX: 0.90, negX: 2.55, posOther: 2.50, negOther: 1.25 }),
      mkJoint('elbowL', B.UPPER_ARM_L, B.LOWER_ARM_L, 'lowerArmL', 'hinge', [1, 0, 0], -2.45, -0.06, 0, 75, 0.003, 0.0008, 0.75, 1.0),
      mkJoint('shoulderR', B.CLAVICLE_R, B.UPPER_ARM_R, 'upperArmR', 'swingTwist', [0, -1, 0], -1.1, 1.1, 2.55, 110, 0.0025, 0.0008, 0.80, 1.0,
        { posX: 0.90, negX: 2.55, posOther: 1.25, negOther: 2.50 }),
      mkJoint('elbowR', B.UPPER_ARM_R, B.LOWER_ARM_R, 'lowerArmR', 'hinge', [1, 0, 0], -2.45, -0.06, 0, 75, 0.003, 0.0008, 0.75, 1.0),
      mkJoint('hipL', B.PELVIS, B.THIGH_L, 'thighL', 'swingTwist', [0, -1, 0], -0.65, 0.65, 2.10, 300, 0.0007, 0.0008, 1.0, 0.72,
        { posX: 0.35, negX: 2.10, posOther: 0.80, negOther: 0.45 }),
      mkJoint('kneeL', B.THIGH_L, B.SHIN_L, 'shinL', 'hinge', [1, 0, 0], 0.04, 2.45, 0, 220, 0.0010, 0.0008, 0.55, 1.12),
      // Ankle: +X = plantarflexion (strong, 1.0), -X = dorsiflexion (weak, 0.28 ≈ 45/160 N·m)
      mkJoint('ankleL', B.SHIN_L, B.FOOT_L, 'footL', 'swingTwist', [0, 0, 1], -0.45, 0.45, 0.80, 160, 0.0012, 0.0008, 1.0, 0.28,
        { posX: 0.80, negX: 0.35, posOther: 0.45, negOther: 0.45 }),
      mkJoint('hipR', B.PELVIS, B.THIGH_R, 'thighR', 'swingTwist', [0, -1, 0], -0.65, 0.65, 2.10, 300, 0.0007, 0.0008, 1.0, 0.72,
        { posX: 0.35, negX: 2.10, posOther: 0.45, negOther: 0.80 }),
      mkJoint('kneeR', B.THIGH_R, B.SHIN_R, 'shinR', 'hinge', [1, 0, 0], 0.04, 2.45, 0, 220, 0.0010, 0.0008, 0.55, 1.12),
      mkJoint('ankleR', B.SHIN_R, B.FOOT_R, 'footR', 'swingTwist', [0, 0, 1], -0.45, 0.45, 0.80, 160, 0.0012, 0.0008, 1.0, 0.28,
        { posX: 0.80, negX: 0.35, posOther: 0.45, negOther: 0.45 }),
      // R4: Wrists (palm bracing, push-ups, grab orientation)
      mkJoint('wristL', B.LOWER_ARM_L, B.HAND_L, 'handL', 'swingTwist', [0, -1, 0], -0.35, 0.35, 1.25, 30, 0.006, 0.0012, 1.0, 0.85,
        { posX: 1.25, negX: 1.25, posOther: 0.55, negOther: 0.45 }),
      mkJoint('wristR', B.LOWER_ARM_R, B.HAND_R, 'handR', 'swingTwist', [0, -1, 0], -0.35, 0.35, 1.25, 30, 0.006, 0.0012, 1.0, 0.85,
        { posX: 1.25, negX: 1.25, posOther: 0.45, negOther: 0.55 }),
      // R4: Toes (metatarsophalangeal hinge: -X = toe dorsiflexion/heel-off, +X = plantarflexion/grip)
      mkJoint('toeL', B.FOOT_L, B.TOE_L, toeAnchorL, 'hinge', [1, 0, 0], -1.05, 0.35, 0, 35, 0.008, 0.0015, 1.0, 0.45),
      mkJoint('toeR', B.FOOT_R, B.TOE_R, toeAnchorR, 'hinge', [1, 0, 0], -1.05, 0.35, 0, 35, 0.008, 0.0015, 1.0, 0.45),
      // R4: Clavicles (sternoclavicular: shrug & protraction/retraction; tight X axial roll prevents arm sag)
      mkJoint('clavicleL', B.CHEST, B.CLAVICLE_L, clavAnchorL, 'swingTwist', [0, 1, 0], -0.35, 0.35, 0.35, 220, 0.0005, 0.0005, 1.0, 1.0,
        { posX: 0.06, negX: 0.06, posOther: 0.35, negOther: 0.20 }),
      mkJoint('clavicleR', B.CHEST, B.CLAVICLE_R, clavAnchorR, 'swingTwist', [0, 1, 0], -0.35, 0.35, 0.35, 220, 0.0005, 0.0005, 1.0, 1.0,
        { posX: 0.06, negX: 0.06, posOther: 0.20, negOther: 0.35 }),
    ];
    this.joints = joints;

    // Precompute topological joint order (parent-before-child) for `resetStanding()`
    const placed = new Uint8Array(B.COUNT);
    placed[B.PELVIS] = 1;
    while (this.jointTopoOrder.length < joints.length) {
      let progress = false;
      for (let ji = 0; ji < joints.length; ji++) {
        const j = joints[ji];
        if (!placed[j.child] && placed[j.parent]) {
          this.jointTopoOrder.push(ji);
          placed[j.child] = 1;
          progress = true;
        }
      }
      if (!progress) break;
    }

    this.motorLoad = new Float32Array(joints.length);
    this.motors = joints.map((j) => ({
      targetQuat: new THREE.Quaternion(),
      worldSpace: false,
      driveParentWorld: false,
      strength: 0.45,
      maxTorque: j.defaultMaxTorque,
      damping: 0.25,
      coContraction: 0,
    }));

    this.pins = Array.from({ length: PIN_SLOTS }, () => ({
      active: false,
      bodyIndex: B.LOWER_ARM_L,
      localAnchor: new THREE.Vector3(),
      worldTarget: new THREE.Vector3(),
      compliance: 0.0004,
      maxForce: 650,
      breakOnOverload: true,
      lastForce: 0,
    }));

    // Store rest poses relative to pelvis for fast reset
    for (let i = 0; i < B.COUNT; i++) {
      this.restLocalQuats[i].copy(bodies[i].quat);
    }
  }

  /** Reset all 15 rigid bodies to an upright standing pose at `(x, groundY, z)` facing `yaw`. */
  resetStanding(x = 0, groundY = 0, z = 0, yaw = 0, initialVel?: THREE.Vector3): void {
    const qYaw = this.q1.setFromAxisAngle(this.v1.set(0, 1, 0), yaw);
    const d = this.dims;

    // Reconstruct rest COM positions from humanoid dims
    const pelvisRestY = d.hipY + d.offsets.spine.y * 0.45;
    // Place pelvis first, then traverse parent-child via exact joint anchors
    const p0 = this.bodies[B.PELVIS];
    p0.pos.set(x, groundY + pelvisRestY, z);
    p0.prevPos.copy(p0.pos);
    p0.quat.copy(qYaw);
    p0.prevQuat.copy(qYaw);
    p0.vel.set(0, 0, 0);
    if (initialVel) p0.vel.copy(initialVel);
    p0.angVel.set(0, 0, 0);
    p0.frameVel.copy(p0.vel);
    p0.frameAngVel.set(0, 0, 0);
    p0.inContact = false;

    for (let k = 0; k < this.jointTopoOrder.length; k++) {
      const j = this.joints[this.jointTopoOrder[k]];
      const a = this.bodies[j.parent];
      const b = this.bodies[j.child];
      b.quat.copy(qYaw);
      b.prevQuat.copy(qYaw);
      // anchorWorld = a.pos + qYaw * localAnchorA = b.pos + qYaw * localAnchorB
      this.v2.copy(j.localAnchorA).applyQuaternion(qYaw).add(a.pos);
      this.v3.copy(j.localAnchorB).applyQuaternion(qYaw);
      b.pos.copy(this.v2).sub(this.v3);
      b.prevPos.copy(b.pos);
      b.vel.copy(p0.vel);
      b.angVel.set(0, 0, 0);
      b.frameVel.copy(p0.vel);
      b.frameAngVel.set(0, 0, 0);
      b.inContact = false;
    }

    // Teleported bodies must not be pulled back toward pre-reset static-friction anchors, and a pending
    // grounded assist or the last water sample describe the old pose.
    this.anchorStamp.fill(0);
    this.groundLambda.fill(0);
    this.groundAssist.active = false;
    this.lastSubmersion = 0;
    this.resetAssistStats();
    // No step since the teleport: interpolated poses (`getInterpolatedTransform`) start at the new pose.
    for (let i = 0; i < this.bodies.length; i++) {
      this.frameStartPos[i].copy(this.bodies[i].pos);
      this.frameStartQuat[i].copy(this.bodies[i].quat);
    }
  }

  /**
   * Body `i`'s pose `alpha` of the way through the last `step()` (0 = where it started, 1 = where it is now),
   * for rendering between fixed physics steps (`DmsSupervisor.interpolationAlpha`).
   */
  getInterpolatedTransform(i: number, alpha: number, outPos: THREE.Vector3, outQuat: THREE.Quaternion): void {
    const b = this.bodies[i];
    if (alpha >= 1) {
      outPos.copy(b.pos);
      outQuat.copy(b.quat);
      return;
    }
    const a = Math.max(0, alpha);
    outPos.lerpVectors(this.frameStartPos[i], b.pos, a);
    outQuat.slerpQuaternions(this.frameStartQuat[i], b.quat, a);
  }

  /** Mass-weighted fraction of the body that was under water during the last `step()` (0 = dry, 1 = fully under). */
  get submersion(): number {
    return this.lastSubmersion;
  }

  /** Fraction [0..1] of a body below the water surface, from the vertical extent of its oriented box. */
  submergedFraction(b: ArticulatedBodyLink, water: ArticulatedWater): number {
    const level = typeof water.level === 'number' ? water.level : water.level(b.pos.x, b.pos.z);
    const q = b.quat;
    const hs = b.halfSize;
    // World-Y extent of the oriented box: sum_i |(R e_i).y| * halfSize_i
    const ext =
      Math.abs(2 * (q.x * q.y + q.w * q.z)) * hs.x +
      Math.abs(1 - 2 * (q.x * q.x + q.z * q.z)) * hs.y +
      Math.abs(2 * (q.y * q.z - q.w * q.x)) * hs.z;
    const e = Math.max(0.02, ext);
    return THREE.MathUtils.clamp((level - (b.pos.y - e)) / (2 * e), 0, 1);
  }

  /**
   * Attach a carried object (weapon, bag, …) of `mass` kg to a body, at `localOffset` from its centre of mass
   * (body-local, metres). Adds the mass and its inertia (parallel-axis) to that body; calls accumulate.
   */
  attachObject(bodyIndex: number, mass: number, localOffset?: THREE.Vector3): void {
    const i = THREE.MathUtils.clamp(Math.round(bodyIndex), 0, B.COUNT - 1);
    if (!(mass > 0)) return;
    const b = this.bodies[i];
    const o = localOffset ?? this.v6.set(0, 0, 0);
    const newMass = b.mass + mass;
    // Point mass at offset o: I += m * (|o|² - o_i²) per principal axis
    const o2 = o.lengthSq();
    b.inertiaLocal.x += mass * (o2 - o.x * o.x) + mass * 0.002;
    b.inertiaLocal.y += mass * (o2 - o.y * o.y) + mass * 0.002;
    b.inertiaLocal.z += mass * (o2 - o.z * o.z) + mass * 0.002;
    b.invInertiaLocal.set(1 / b.inertiaLocal.x, 1 / b.inertiaLocal.y, 1 / b.inertiaLocal.z);
    b.mass = newMass;
    b.invMass = 1 / newMass;
    this.totalMass += mass;
  }

  /** Remove every attached object, restoring each body's original mass and inertia. */
  detachObjects(): void {
    let total = 0;
    for (let i = 0; i < this.bodies.length; i++) {
      const b = this.bodies[i];
      b.mass = this.baseMass[i];
      b.invMass = 1 / b.mass;
      b.inertiaLocal.copy(this.baseInertia[i]);
      b.invInertiaLocal.set(1 / b.inertiaLocal.x, 1 / b.inertiaLocal.y, 1 / b.inertiaLocal.z);
      total += b.mass;
    }
    this.totalMass = total;
  }

  /** Update a single rigid body's mass (kg) at runtime, recomputing inertia and `totalMass`. */
  setBodyMass(bodyIndex: number, mass: number): void {
    const b = this.bodies[bodyIndex];
    if (!b) return;
    const m = THREE.MathUtils.clamp(mass, 0.1, 80);
    b.mass = m;
    b.invMass = 1 / m;
    const inertia = boxInertia(m, b.halfSize.x, b.halfSize.y, b.halfSize.z);
    b.inertiaLocal.copy(inertia);
    b.invInertiaLocal.set(1 / inertia.x, 1 / inertia.y, 1 / inertia.z);
    // This becomes the body's own mass: `detachObjects()` restores to it (objects attached to this body
    // before the call are dropped from it; re-attach them if needed).
    this.baseMass[bodyIndex] = m;
    this.baseInertia[bodyIndex].copy(inertia);
    let sum = 0;
    for (let i = 0; i < this.bodies.length; i++) sum += this.bodies[i].mass;
    this.totalMass = sum;
  }

  /**
   * Update a single joint's anatomical limit & compliance constants at runtime.
   *
   * Limits stay ordered: a patch that would leave `minAngle > maxAngle` moves the *other* bound
   * to meet it (when both are given and reversed, they are swapped). `defaultMaxTorque` is the
   * joint's torque cap: setting it also applies it to the live motor (`motors[i].maxTorque`), since
   * nothing else reads the default after construction. Controllers (DMS, balance, hybrid) still
   * rewrite `motors[i].maxTorque` every step while they run.
   */
  setJointConstants(
    jointIndex: number,
    patch: Partial<Pick<ArticulatedJointSpec, 'minAngle' | 'maxAngle' | 'swingMax' | 'limitCompliance' | 'motorCompliance' | 'defaultMaxTorque'>>,
  ): void {
    const j = this.joints[jointIndex];
    if (!j) return;
    let lo = patch.minAngle ?? j.minAngle;
    let hi = patch.maxAngle ?? j.maxAngle;
    if (lo > hi) {
      if (patch.minAngle !== undefined && patch.maxAngle !== undefined) {
        const t = lo;
        lo = hi;
        hi = t;
      } else if (patch.minAngle !== undefined) {
        hi = lo;
      } else {
        lo = hi;
      }
    }
    j.minAngle = lo;
    j.maxAngle = hi;
    if (patch.swingMax !== undefined) {
      j.swingMax = Math.max(0, patch.swingMax);
      if (j.swingLimits) {
        j.swingLimits.posX = j.swingMax;
        j.swingLimits.negX = j.swingMax;
        j.swingLimits.posOther = j.swingMax;
        j.swingLimits.negOther = j.swingMax;
      }
    }
    if (patch.limitCompliance !== undefined) j.limitCompliance = Math.max(1e-6, patch.limitCompliance);
    if (patch.motorCompliance !== undefined) j.motorCompliance = Math.max(1e-6, patch.motorCompliance);
    if (patch.defaultMaxTorque !== undefined) {
      j.defaultMaxTorque = Math.max(0, patch.defaultMaxTorque);
      this.motors[jointIndex].maxTorque = j.defaultMaxTorque;
    }
  }

  /**
   * Set every motor's target to the rig's current relative pose (parent-local), so the motors
   * hold the body exactly as it is now instead of pulling back toward the rest pose. Switches
   * motors out of world-space drive. Optionally sets a uniform strength/damping.
   */
  holdCurrentPose(strength?: number, damping?: number): void {
    for (let i = 0; i < this.joints.length; i++) {
      const j = this.joints[i];
      const m = this.motors[i];
      m.worldSpace = false;
      m.driveParentWorld = false;
      m.targetQuat.copy(this.bodies[j.parent].quat).invert().multiply(this.bodies[j.child].quat).normalize();
    }
    if (strength !== undefined) this.setAllMotorStrength(strength, damping);
  }

  /** Set uniform motor strength [0..1] across all 14 joints (0 = completely limp, 1 = stiff hold). */
  setAllMotorStrength(strength: number, damping?: number): void {
    const s = THREE.MathUtils.clamp(strength, 0, 1);
    for (const m of this.motors) {
      m.strength = s;
      if (damping !== undefined) m.damping = THREE.MathUtils.clamp(damping, 0, 1);
    }
  }

  /**
   * Apply a physical linear + angular impulse (N·s) to a specific rigid body.
   * If `worldPoint` is provided, generates exact torque impulse `r × J` via the body's world inertia tensor.
   */
  applyImpulseAtBody(bodyIndex: number, impulse: THREE.Vector3, worldPoint?: THREE.Vector3): void {
    const b = this.bodies[THREE.MathUtils.clamp(Math.round(bodyIndex), 0, B.COUNT - 1)];
    if (b.kinematic) return;
    b.vel.addScaledVector(impulse, b.invMass);
    if (worldPoint) {
      const r = this.v1.subVectors(worldPoint, b.pos);
      const tau = this.v2.crossVectors(r, impulse);
      this.applyWorldInvInertia(b, tau, this.v3);
      b.angVel.add(this.v3);
    }
    this.clampVelocities(b);
  }

  /** Apply an external velocity delta uniformly across the whole body (e.g. blast wave). */
  applyWholeBodyImpulse(dir: THREE.Vector3, speedDelta: number): void {
    const d = this.v1.copy(dir);
    if (d.lengthSq() < 1e-8) return;
    d.normalize();
    for (const b of this.bodies) {
      if (b.kinematic) continue;
      b.vel.addScaledVector(d, speedDelta);
      this.clampVelocities(b);
    }
  }

  /**
   * Request a grounded stance-leg upright & anti-sag balance correction on the pelvis for the next
   * `step(dt)`, active **only** while at least one foot is in contact with the ground (zero force in
   * mid-air). Models the closed-chain ground reaction force that simultaneous LCP solvers produce
   * between a planted foot and the pelvis without flipping the lightweight 1.1 kg foot in sequential XPBD.
   *
   * The PD correction is applied inside every substep of the next `step()`, using that substep's
   * velocities. (Applying the whole frame's impulse at once, before the step, let the solver swing the
   * pelvis back within the frame; the damping term then read that swing as motion and kicked again
   * next frame, sustaining a 60 Hz buzz that made standing characters vibrate and slide.)
   * Returns `true` if a foot is in contact, i.e. the correction will be applied.
   */
  applyGroundedBalanceAssist(
    targetPelvisQuat: THREE.Quaternion,
    _dt: number,
    kpOrient = 140,
    kdOrient = 18,
    targetPelvisY?: number,
    kpHeight = 220,
    kdHeight = 28,
    maxTorque = 260,
  ): boolean {
    const lIn = this.bodies[B.FOOT_L].inContact || this.bodies[B.TOE_L].inContact;
    const rIn = this.bodies[B.FOOT_R].inContact || this.bodies[B.TOE_R].inContact;
    const a = this.groundAssist;
    if (!lIn && !rIn) {
      a.active = false;
      return false;
    }
    a.active = true;
    a.supportScale = lIn && rIn ? 1.0 : 0.72;
    a.targetQuat.copy(targetPelvisQuat);
    a.kpOrient = kpOrient;
    a.kdOrient = kdOrient;
    a.hasHeight = targetPelvisY !== undefined;
    a.targetY = targetPelvisY ?? 0;
    a.kpHeight = kpHeight;
    a.kdHeight = kdHeight;
    a.maxTorque = maxTorque;
    a.hasHorizontal = false;
    return true;
  }

  /**
   * Add a horizontal centre-of-mass PD force to the pending grounded assist (call after
   * `applyGroundedBalanceAssist` returned `true`): `F = -kp * (com_xz - anchor) - kd * comVel_xz`,
   * clamped to `maxForce` newtons and applied to the pelvis inside each substep of the next `step()`.
   * Use `kp = 0` for pure braking.
   */
  setGroundedHorizontalAssist(anchorX: number, anchorZ: number, kp: number, kd: number, maxForce: number): void {
    const a = this.groundAssist;
    if (!a.active) return;
    a.hasHorizontal = maxForce > 0 && (kp > 0 || kd > 0);
    a.anchorX = anchorX;
    a.anchorZ = anchorZ;
    a.kpHoriz = kp;
    a.kdHoriz = kd;
    a.maxHoriz = maxForce;
  }

  /** Zero the cumulative external-assist work and impulse counters. */
  resetAssistStats(): void {
    this.assistStats.work = 0;
    this.assistStats.linearImpulse = 0;
    this.assistStats.angularImpulse = 0;
  }

  /**
   * Record the mechanical work (|ΔKE|, J) and linear/angular impulse (N·s, N·m·s) of an external
   * assist that changed `bodies[bodyIndex]`'s velocity from `(oldVx, oldVy, oldVz)` / `(oldWx, oldWy, oldWz)`
   * to its current `vel` / `angVel`. Zero allocations.
   */
  recordAssistVelocityChange(
    bodyIndex: number,
    oldVx: number,
    oldVy: number,
    oldVz: number,
    oldWx: number,
    oldWy: number,
    oldWz: number,
  ): void {
    const b = this.bodies[bodyIndex];
    if (!b || b.kinematic) return;
    const vx1 = b.vel.x, vy1 = b.vel.y, vz1 = b.vel.z;
    const dvx = vx1 - oldVx, dvy = vy1 - oldVy, dvz = vz1 - oldVz;
    const dvSq = dvx * dvx + dvy * dvy + dvz * dvz;
    if (dvSq > 1e-12) {
      this.assistStats.linearImpulse += b.mass * Math.sqrt(dvSq);
      const v0Sq = oldVx * oldVx + oldVy * oldVy + oldVz * oldVz;
      const v1Sq = vx1 * vx1 + vy1 * vy1 + vz1 * vz1;
      this.assistStats.work += 0.5 * b.mass * Math.abs(v1Sq - v0Sq);
    }
    const wx1 = b.angVel.x, wy1 = b.angVel.y, wz1 = b.angVel.z;
    const dwx = wx1 - oldWx, dwy = wy1 - oldWy, dwz = wz1 - oldWz;
    const dwSq = dwx * dwx + dwy * dwy + dwz * dwz;
    if (dwSq > 1e-12) {
      const qInv = this.q4.copy(b.quat).invert();
      const w0L = this.v1.set(oldWx, oldWy, oldWz).applyQuaternion(qInv);
      const w1L = this.v2.set(wx1, wy1, wz1).applyQuaternion(qInv);
      const I = b.inertiaLocal;
      const dx = (w1L.x - w0L.x) * I.x;
      const dy = (w1L.y - w0L.y) * I.y;
      const dz = (w1L.z - w0L.z) * I.z;
      this.assistStats.angularImpulse += Math.hypot(dx, dy, dz);
      const ke0 = 0.5 * (I.x * w0L.x * w0L.x + I.y * w0L.y * w0L.y + I.z * w0L.z * w0L.z);
      const ke1 = 0.5 * (I.x * w1L.x * w1L.x + I.y * w1L.y * w1L.y + I.z * w1L.z * w1L.z);
      this.assistStats.work += Math.abs(ke1 - ke0);
    }
  }

  /** Apply the pending grounded balance assist for one substep of length `h`. */
  private applyGroundAssistSubstep(h: number): void {
    const a = this.groundAssist;
    const supportScale = a.supportScale;
    const pelvis = this.bodies[B.PELVIS];
    if (pelvis.kinematic) return;
    const vx0 = pelvis.vel.x, vy0 = pelvis.vel.y, vz0 = pelvis.vel.z;
    const wx0 = pelvis.angVel.x, wy0 = pelvis.angVel.y, wz0 = pelvis.angVel.z;

    // 1. World-frame upright orientation PD torque on pelvis (bounded by realistic hip/ankle capacity)
    const qErr = this.q1.copy(pelvis.quat).invert().premultiply(a.targetQuat);
    if (qErr.w < 0) qErr.set(-qErr.x, -qErr.y, -qErr.z, -qErr.w);
    const sinHalf = Math.hypot(qErr.x, qErr.y, qErr.z);
    if (sinHalf > 1e-6) {
      const angle = 2 * Math.atan2(sinHalf, qErr.w);
      this.v1.set(qErr.x / sinHalf, qErr.y / sinHalf, qErr.z / sinHalf).multiplyScalar(angle * a.kpOrient * supportScale);
    } else {
      this.v1.set(0, 0, 0);
    }
    const tauLen = this.v1.length();
    const maxTau = a.maxTorque * supportScale;
    if (tauLen > maxTau) this.v1.multiplyScalar(maxTau / tauLen);

    // Integrate in the pelvis frame with *implicit* damping, per principal axis:
    //   w' = (w + invI * tauP * h) / (1 + invI * kd * h)
    // Explicit damping (w -= invI * kd * w * h) overshoots once invI*kd*h > 1 and diverges past 2; for
    // the 11 kg pelvis at 240 Hz that limit sits near the gains balance needs, and it shifts with substep
    // size. The implicit form is stable for any gain and step.
    const kdh = a.kdOrient * supportScale * h;
    const qInv = this.q4.copy(pelvis.quat).invert();
    const w = this.v2.copy(pelvis.angVel).applyQuaternion(qInv);
    const tau = this.v1.applyQuaternion(qInv);
    const iI = pelvis.invInertiaLocal;
    w.x = (w.x + iI.x * tau.x * h) / (1 + iI.x * kdh);
    w.y = (w.y + iI.y * tau.y * h) / (1 + iI.y * kdh);
    w.z = (w.z + iI.z * tau.z * h) / (1 + iI.z * kdh);
    pelvis.angVel.copy(w.applyQuaternion(pelvis.quat));

    // 2. Optional anti-sag vertical stance-leg support (prevents knee collapse under 75 kg weight).
    //    Uses implicit vertical damping and a gentle upward speed cap so landings absorb energy
    //    instead of overshooting and launching the character back into the air.
    if (a.hasHeight) {
      const hErr = a.targetY - pelvis.pos.y;
      if (hErr > -0.05) {
        const springFy = THREE.MathUtils.clamp(hErr * a.kpHeight * supportScale, -180, 950 * supportScale);
        const kdhY = a.kdHeight * supportScale * h;
        let vyNext = (pelvis.vel.y + springFy * pelvis.invMass * h) / (1 + pelvis.invMass * kdhY);
        if (vyNext > pelvis.vel.y && vyNext > 0.8) vyNext = Math.max(pelvis.vel.y, 0.8);
        pelvis.vel.y = vyNext;
      }
    }

    // 3. Optional horizontal COM restoring / braking force on the pelvis
    if (a.hasHorizontal) {
      let mx = 0;
      let mz = 0;
      let vx = 0;
      let vz = 0;
      for (const b of this.bodies) {
        mx += b.pos.x * b.mass;
        mz += b.pos.z * b.mass;
        vx += b.vel.x * b.mass;
        vz += b.vel.z * b.mass;
      }
      const invM = 1 / this.totalMass;
      let fx = -a.kpHoriz * (mx * invM - a.anchorX) - a.kdHoriz * vx * invM;
      let fz = -a.kpHoriz * (mz * invM - a.anchorZ) - a.kdHoriz * vz * invM;
      const fl = Math.hypot(fx, fz);
      if (fl > a.maxHoriz) {
        fx *= a.maxHoriz / fl;
        fz *= a.maxHoriz / fl;
      }
      pelvis.vel.x += fx * pelvis.invMass * h;
      pelvis.vel.z += fz * pelvis.invMass * h;
    }

    this.clampVelocities(pelvis);
    this.recordAssistVelocityChange(B.PELVIS, vx0, vy0, vz0, wx0, wy0, wz0);
  }

  /** Activate a force-limited world pin (e.g. hand grabbing a railing or car hood edge). */
  setPin(
    slot: number,
    bodyIndex: number,
    localAnchor: THREE.Vector3,
    worldTarget: THREE.Vector3,
    maxForce = 650,
    compliance = 0.0004,
    breakOnOverload = true,
  ): void {
    const p = this.pins[slot];
    if (!p) return;
    p.active = true;
    p.bodyIndex = THREE.MathUtils.clamp(Math.round(bodyIndex), 0, B.COUNT - 1);
    p.localAnchor.copy(localAnchor);
    p.worldTarget.copy(worldTarget);
    p.maxForce = Math.max(10, maxForce);
    p.compliance = Math.max(1e-6, compliance);
    p.breakOnOverload = breakOnOverload;
    p.lastForce = 0;
  }

  /** Release a specific world pin slot. */
  clearPin(slot: number): void {
    const p = this.pins[slot];
    if (p) {
      p.active = false;
      p.lastForce = 0;
    }
  }

  /** Release all world pin constraints. */
  clearAllPins(): void {
    for (const p of this.pins) {
      p.active = false;
      p.lastForce = 0;
    }
  }

  /** Advance the articulated rigid-body simulation by `dt` seconds. */
  step(dt: number, env: ArticulatedEnvironment = {}): void {
    const safeDt = THREE.MathUtils.clamp(dt, 1e-4, 0.04);
    const substeps = Math.max(1, Math.round(this.config.substeps));
    const h = safeDt / substeps;
    const gravity = env.gravity ?? this.config.gravity;
    this.lastGravity = gravity;
    const groundFriction = env.groundFriction ?? this.config.friction;
    const heightAt = env.heightAt;
    const boxes = env.boxes;
    const cylinders = env.cylinders;
    const water = env.water;
    let submergedMass = 0;

    for (let i = 0; i < this.bodies.length; i++) {
      const b = this.bodies[i];
      b.inContact = false;
      this.frameStartPos[i].copy(b.pos);
      this.frameStartQuat[i].copy(b.quat);
    }

    this.footWeightImpulse = (this.totalMass * Math.abs(gravity) * h * h) / 6;
    this.motorLoad.fill(0);

    for (let s = 0; s < substeps; s++) {
      this.substepCount++;
      // 0. Pending grounded balance assist, applied per substep with current velocities
      if (this.groundAssist.active) this.applyGroundAssistSubstep(h);

      // 1. Semi-implicit integration of positions & orientations
      for (const b of this.bodies) {
        if (b.kinematic) continue;
        b.prevPos.copy(b.pos);
        b.prevQuat.copy(b.quat);

        b.vel.y += gravity * h;
        // Mild air drag
        const drag = Math.max(0, 1 - 0.12 * h);
        b.vel.multiplyScalar(drag);
        b.angVel.multiplyScalar(Math.max(0, 1 - 0.25 * h));
        if (water) {
          const f = this.submergedFraction(b, water);
          if (f > 0) {
            // Buoyancy: displaced water weight for the submerged fraction (volume = mass / body density).
            const rhoRatio = (water.density ?? 1000) / (water.bodyDensity ?? 985);
            b.vel.y += -gravity * rhoRatio * f * h;
            // Implicit drag (stable for any coefficient and step).
            b.vel.multiplyScalar(1 / (1 + (water.linearDrag ?? 2.2) * f * h));
            b.angVel.multiplyScalar(1 / (1 + (water.angularDrag ?? 3) * f * h));
            if (s === substeps - 1) submergedMass += f * b.mass;
          }
        }

        b.pos.addScaledVector(b.vel, h);
        this.preContactVy[b.index] = b.vel.y;
        this.integrateQuat(b.quat, b.angVel, h);
      }

      // 2. Solve joint positional constraints + angular limits + force-limited motors (topological order)
      for (let k = 0; k < this.jointTopoOrder.length; k++) {
        const i = this.jointTopoOrder[k];
        const j = this.joints[i];
        const m = this.motors[i];
        this.solveJointPosition(j, h);
        this.solveJointLimits(j, h);
        if (m.strength > 1e-4 && this.config.motorScale > 1e-4) {
          const load = this.solveJointMotor(j, m, h);
          if (load > this.motorLoad[i]) this.motorLoad[i] = load;
        }
      }

      // 3. Solve active force-limited world pin constraints (grab / dangle)
      for (let pi = 0; pi < this.pins.length; pi++) {
        const pin = this.pins[pi];
        if (pin.active) this.solvePinConstraint(pin, h);
      }

      this.groundLambda.fill(0);
      // 4. Solve 3D environment contacts (heightfield, boxes/stairs, cylinders) with Coulomb friction
      for (const b of this.bodies) {
        if (b.kinematic) continue;
        this.solveBodyContacts(b, heightAt, boxes, cylinders, groundFriction);
      }

      // 4. Non-adjacent self-collision separation
      if (this.config.selfCollision) {
        this.solveSelfCollisions();
      }

      // 5. Re-enforce joint positions lightly after contacts to keep skeleton watertight
      for (let k = 0; k < this.jointTopoOrder.length; k++) {
        this.solveJointPosition(this.joints[this.jointTopoOrder[k]], h);
      }

      // 5b. The joint pass above drags planted bodies (mostly the feet) a little each substep; with nothing
      //     opposing it that became a steady slide (and, through twist, a slow spin in place). Re-solve contacts
      //     for bodies resting on the ground so static friction and torsional friction get the last word.
      if (groundFriction > 0) {
        for (const b of this.bodies) {
          if (this.groundLambda[b.index] > 0 && !b.kinematic) {
            this.solveBodyContacts(b, heightAt, boxes, cylinders, groundFriction);
          }
        }
      }

      // 6. Derive velocities from XPBD position/orientation deltas + joint velocity damping
      const invH = 1 / h;
      for (const b of this.bodies) {
        if (b.kinematic) continue;
        b.vel.subVectors(b.pos, b.prevPos).multiplyScalar(invH);
        // Inelastic ground-contact restitution clamp (XPBD): positional projection turns impact depth
        // into spurious upward rebound; zero it only on real descending impacts (not quiet micro-contact).
        if (this.groundLambda[b.index] > 0 && this.preContactVy[b.index] < -0.4 && b.vel.y > 0) {
          b.vel.y = 0;
        }
        this.deriveAngVel(b.prevQuat, b.quat, invH, b.angVel);
        this.clampVelocities(b);
      }

      this.applyJointVelocityDamping(h);
    }

    this.lastSubmersion = water ? submergedMass / this.totalMass : 0;

    // The assist request covers one step() call; controllers re-issue it every frame.
    this.groundAssist.active = false;

    // Frame-averaged velocities (see `ArticulatedBodyLink.frameVel`)
    const invDt = 1 / safeDt;
    for (let i = 0; i < this.bodies.length; i++) {
      const b = this.bodies[i];
      b.frameVel.subVectors(b.pos, this.frameStartPos[i]).multiplyScalar(invDt);
      this.deriveAngVel(this.frameStartQuat[i], b.quat, invDt, b.frameAngVel);
    }
  }

  /** Compute whole-body biomechanical sensors (COM, momentum L, Capture Point, foot contacts). */
  computeSensors(out?: ArticulatedSensors, heightAt?: (x: number, z: number) => number): ArticulatedSensors {
    const res: ArticulatedSensors = out ?? {
      com: new THREE.Vector3(),
      comVel: new THREE.Vector3(),
      angularMomentum: new THREE.Vector3(),
      capturePoint: new THREE.Vector3(),
      pelvisHeight: 0,
      leftFootContact: false,
      rightFootContact: false,
      supportCenter: new THREE.Vector3(),
      totalMass: this.totalMass,
    };

    res.com.set(0, 0, 0);
    res.comVel.set(0, 0, 0);
    for (const b of this.bodies) {
      res.com.addScaledVector(b.pos, b.mass);
      res.comVel.addScaledVector(b.vel, b.mass);
    }
    const invM = 1 / this.totalMass;
    res.com.multiplyScalar(invM);
    res.comVel.multiplyScalar(invM);
    res.totalMass = this.totalMass;

    // Whole-body angular momentum about COM: L = sum_i (I_i * w_i + m_i * (x_i - c) x (v_i - c_dot))
    res.angularMomentum.set(0, 0, 0);
    for (const b of this.bodies) {
      this.applyWorldInertia(b, b.angVel, this.v1);
      res.angularMomentum.add(this.v1);

      this.v2.subVectors(b.pos, res.com);
      this.v3.subVectors(b.vel, res.comVel);
      this.v4.crossVectors(this.v2, this.v3).multiplyScalar(b.mass);
      res.angularMomentum.add(this.v4);
    }

    const pelvis = this.bodies[B.PELVIS];
    const gY = heightAt ? heightAt(pelvis.pos.x, pelvis.pos.z) : 0;
    res.pelvisHeight = Math.max(0, pelvis.pos.y - gY);

    const lFoot = this.bodies[B.FOOT_L];
    const rFoot = this.bodies[B.FOOT_R];
    const lToe = this.bodies[B.TOE_L];
    const rToe = this.bodies[B.TOE_R];
    const lIn = lFoot.inContact || lToe.inContact;
    const rIn = rFoot.inContact || rToe.inContact;
    res.leftFootContact = lIn;
    res.rightFootContact = rIn;

    const lSupport = lFoot.inContact ? lFoot.pos : lToe.inContact ? lToe.pos : lFoot.pos;
    const rSupport = rFoot.inContact ? rFoot.pos : rToe.inContact ? rToe.pos : rFoot.pos;
    if (lIn && rIn) {
      res.supportCenter.addVectors(lSupport, rSupport).multiplyScalar(0.5);
    } else if (lIn) {
      res.supportCenter.copy(lSupport);
    } else if (rIn) {
      res.supportCenter.copy(rSupport);
    } else {
      res.supportCenter.addVectors(lFoot.pos, rFoot.pos).multiplyScalar(0.5);
    }

    // Instantaneous Capture Point (inverted pendulum): r_icp = com_xz + comVel_xz * sqrt(h_com / g)
    const hCom = Math.max(0.25, res.com.y - gY);
    const gAbs = Math.max(1, Math.abs(this.lastGravity));
    const omegaInv = Math.sqrt(hCom / gAbs);
    res.capturePoint.set(
      res.com.x + res.comVel.x * omegaInv,
      gY,
      res.com.z + res.comVel.z * omegaInv,
    );

    return res;
  }

  /**
   * Pose a standard 18-bone `HumanoidRig` directly from the 15 rigid bodies,
   * preserving exact 3D rotations (including twist) on every limb and torso bone.
   * `alpha` < 1 poses the bodies that far through the last `step()` (see {@link getInterpolatedTransform}).
   */
  poseHumanoidRig(bones: Readonly<Record<HumanoidBone, THREE.Object3D>>, alpha = 1): void {
    const root = bones.root;
    const hips = bones.hips;
    if (!root || !hips) return;

    const pelvis = this.bodies[B.PELVIS];
    // Place root at origin with identity rotation so hips carries world position & orientation
    root.position.set(0, 0, 0);
    root.quaternion.identity();

    // Hips world position = pelvis.pos + pelvis.quat * pelvis.boneOriginLocal
    const pelvisQuat = this.worldQuats[B.PELVIS];
    this.getInterpolatedTransform(B.PELVIS, alpha, this.v2, pelvisQuat);
    this.v1.copy(pelvis.boneOriginLocal).applyQuaternion(pelvisQuat).add(this.v2);
    hips.position.copy(this.v1);
    hips.quaternion.copy(pelvisQuat);

    // Compute interpolated world orientations for all 21 bodies first (independent of parent index order)
    for (let i = 1; i < B.COUNT; i++) {
      this.getInterpolatedTransform(i, alpha, this.v2, this.worldQuats[i]);
    }
    for (let i = 1; i < B.COUNT; i++) {
      const b = this.bodies[i];
      if (!b.bone) continue;
      const bone = bones[b.bone];
      if (!bone) continue;
      // Upper arms attach to `chest` in the 18-bone visual skeleton (absorbing clavicle motion)
      const visParent =
        i === B.UPPER_ARM_L || i === B.UPPER_ARM_R ? B.CHEST : b.parent;
      this.q1.copy(this.worldQuats[visParent]).invert().multiply(this.worldQuats[i]);
      bone.quaternion.copy(this.q1);
    }

    root.updateMatrixWorld(true);
  }

  // ---- Internal XPBD helpers ------------------------------------------------------------------

  private integrateQuat(q: THREE.Quaternion, w: THREE.Vector3, h: number): void {
    const wx = w.x * 0.5 * h;
    const wy = w.y * 0.5 * h;
    const wz = w.z * 0.5 * h;
    const qx = q.x, qy = q.y, qz = q.z, qw = q.w;
    q.set(
      qx + (wx * qw + wy * qz - wz * qy),
      qy + (wy * qw + wz * qx - wx * qz),
      qz + (wz * qw + wx * qy - wy * qx),
      qw + (-wx * qx - wy * qy - wz * qz),
    );
    q.normalize();
  }

  private applyAngularDelta(q: THREE.Quaternion, dTheta: THREE.Vector3): void {
    const dx = dTheta.x * 0.5;
    const dy = dTheta.y * 0.5;
    const dz = dTheta.z * 0.5;
    const qx = q.x, qy = q.y, qz = q.z, qw = q.w;
    q.set(
      qx + (dx * qw + dy * qz - dz * qy),
      qy + (dy * qw + dz * qx - dx * qz),
      qz + (dz * qw + dx * qy - dy * qx),
      qw + (-dx * qx - dy * qy - dz * qz),
    );
    q.normalize();
  }

  private deriveAngVel(qPrev: THREE.Quaternion, qCur: THREE.Quaternion, invH: number, out: THREE.Vector3): void {
    // dq = qCur * inv(qPrev)
    this.q1.copy(qPrev).invert();
    this.q2.multiplyQuaternions(qCur, this.q1);
    const sign = this.q2.w < 0 ? -2 * invH : 2 * invH;
    out.set(this.q2.x * sign, this.q2.y * sign, this.q2.z * sign);
  }

  private clampVelocities(b: ArticulatedBodyLink): void {
    const l2 = b.vel.lengthSq();
    if (l2 > MAX_LIN_VEL * MAX_LIN_VEL) b.vel.multiplyScalar(MAX_LIN_VEL / Math.sqrt(l2));
    const a2 = b.angVel.lengthSq();
    if (a2 > MAX_ANG_VEL * MAX_ANG_VEL) b.angVel.multiplyScalar(MAX_ANG_VEL / Math.sqrt(a2));
  }

  /** out = R * diag(invInertiaLocal) * R^T * v */
  private applyWorldInvInertia(b: ArticulatedBodyLink, v: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    this.q4.copy(b.quat).invert();
    out.copy(v).applyQuaternion(this.q4);
    out.x *= b.invInertiaLocal.x;
    out.y *= b.invInertiaLocal.y;
    out.z *= b.invInertiaLocal.z;
    out.applyQuaternion(b.quat);
    return out;
  }

  /** out = R * diag(inertiaLocal) * R^T * v */
  private applyWorldInertia(b: ArticulatedBodyLink, v: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    this.q4.copy(b.quat).invert();
    out.copy(v).applyQuaternion(this.q4);
    out.x *= b.inertiaLocal.x;
    out.y *= b.inertiaLocal.y;
    out.z *= b.inertiaLocal.z;
    out.applyQuaternion(b.quat);
    return out;
  }

  /** Generalized inverse mass for an angular constraint along world unit axis `n`. */
  private angularInvMass(b: ArticulatedBodyLink, n: THREE.Vector3): number {
    if (b.kinematic) return 0;
    this.q4.copy(b.quat).invert();
    const localN = this.v7.copy(n).applyQuaternion(this.q4);
    return (
      localN.x * localN.x * b.invInertiaLocal.x +
      localN.y * localN.y * b.invInertiaLocal.y +
      localN.z * localN.z * b.invInertiaLocal.z
    );
  }

  /** Generalized inverse mass for a positional constraint at world offset `r` along unit normal `n`. */
  private positionalInvMass(b: ArticulatedBodyLink, r: THREE.Vector3, n: THREE.Vector3): number {
    if (b.kinematic) return 0;
    const rxn = this.v6.crossVectors(r, n);
    return b.invMass + this.angularInvMass(b, rxn);
  }

  private solveJointPosition(j: ArticulatedJointSpec, h: number): void {
    const a = this.bodies[j.parent];
    const b = this.bodies[j.child];
    const rA = this.v1.copy(j.localAnchorA).applyQuaternion(a.quat);
    const rB = this.v2.copy(j.localAnchorB).applyQuaternion(b.quat);
    // Error dx = (b.pos + rB) - (a.pos + rA)
    const dx = this.v3.copy(b.pos).add(rB).sub(a.pos).sub(rA);
    const c = dx.length();
    if (c < 1e-6) return;
    const n = dx.multiplyScalar(1 / c);

    const wA = this.positionalInvMass(a, rA, n);
    const wB = this.positionalInvMass(b, rB, n);
    if (wA + wB < 1e-10) return;
    const denom = wA + wB + 1e-6 / (h * h);
    const lambda = -c / denom;

    // p = lambda * n (impulse applied to B; -p applied to A)
    const p = this.v4.copy(n).multiplyScalar(lambda);
    if (!b.kinematic) {
      b.pos.addScaledVector(p, b.invMass);
      const rBxP = this.v5.crossVectors(rB, p);
      this.applyWorldInvInertia(b, rBxP, this.v6);
      this.applyAngularDelta(b.quat, this.v6);
    }
    if (!a.kinematic) {
      a.pos.addScaledVector(p, -a.invMass);
      const rAxP = this.v5.crossVectors(rA, p).negate();
      this.applyWorldInvInertia(a, rAxP, this.v6);
      this.applyAngularDelta(a.quat, this.v6);
    }
  }

  /** Apply an XPBD angular correction `corr` (world-space axis * angle) between A and B. */
  private applyAngularConstraint(
    a: ArticulatedBodyLink,
    b: ArticulatedBodyLink,
    corr: THREE.Vector3,
    compliance: number,
    h: number,
    maxImpulse = Infinity,
  ): number {
    const theta = corr.length();
    if (theta < 1e-6) return 0;
    const n = this.v5.copy(corr).multiplyScalar(1 / theta);
    const wA = this.angularInvMass(a, n);
    const wB = this.angularInvMass(b, n);
    const denom = wA + wB + compliance / (h * h);
    if (denom < 1e-10) return 0;

    let dLambda = theta / denom;
    // Fraction of the cap this correction asked for (≥ 1 = clamped), for `motorLoad`.
    const load = maxImpulse < Infinity && maxImpulse > 0 ? dLambda / maxImpulse : 0;
    if (dLambda > maxImpulse) dLambda = maxImpulse;

    const p = this.v6.copy(n).multiplyScalar(dLambda);
    // Apply +p to B and -p to A (equal and opposite internal torque)
    if (!b.kinematic) {
      this.applyWorldInvInertia(b, p, this.v7);
      this.applyAngularDelta(b.quat, this.v7);
    }
    if (!a.kinematic) {
      p.negate();
      this.applyWorldInvInertia(a, p, this.v7);
      this.applyAngularDelta(a.quat, this.v7);
    }
    return load;
  }

  private solveJointLimits(j: ArticulatedJointSpec, h: number): void {
    const a = this.bodies[j.parent];
    const b = this.bodies[j.child];

    if (j.kind === 'hinge') {
      // 1. Align hinge axis on child with hinge axis on parent
      let axA = this.v1.copy(j.axis).applyQuaternion(a.quat);
      const axB = this.v2.copy(j.axis).applyQuaternion(b.quat);
      const alignCorr = this.v3.crossVectors(axB, axA);
      const alignSin = alignCorr.length();
      const alignCos = axB.dot(axA);
      if (alignSin > 1e-6) {
        // Rotate by the true misalignment angle (the bare cross product is only sin(angle)).
        alignCorr.multiplyScalar(Math.atan2(alignSin, alignCos) / alignSin);
      } else if (alignCos < 0) {
        // Antiparallel (180°): the cross product vanishes; flip about any axis perpendicular to axA.
        alignCorr.crossVectors(axA, Math.abs(axA.y) < 0.9 ? this.v4.set(0, 1, 0) : this.v4.set(1, 0, 0));
        alignCorr.normalize().multiplyScalar(Math.PI);
      }
      this.applyAngularConstraint(a, b, alignCorr, j.limitCompliance * 0.25, h);
      // The alignment pass may have rotated the parent: measure the hinge angle about its current axis.
      axA = this.v1.copy(j.axis).applyQuaternion(a.quat);

      // 2. Measure hinge angle around axA using perpendicular reference (0, -1, 0)
      const refA = this.v3.set(0, -1, 0).applyQuaternion(a.quat);
      const refB = this.v4.set(0, -1, 0).applyQuaternion(b.quat);
      const sinA = this.v5.crossVectors(refA, refB).dot(axA);
      const cosA = THREE.MathUtils.clamp(refA.dot(refB), -1, 1);
      const angle = Math.atan2(sinA, cosA);

      if (angle < j.minAngle) {
        const corr = this.v4.copy(axA).multiplyScalar(j.minAngle - angle);
        this.applyAngularConstraint(a, b, corr, j.limitCompliance, h);
      } else if (angle > j.maxAngle) {
        const corr = this.v4.copy(axA).multiplyScalar(j.maxAngle - angle);
        this.applyAngularConstraint(a, b, corr, j.limitCompliance, h);
      }
      return;
    }

    // 3-DOF Swing-Twist decomposition in parent local frame: qRel = inv(qA) * qB
    const qRel = this.q1.copy(a.quat).invert().multiply(b.quat);
    if (qRel.w < 0) qRel.set(-qRel.x, -qRel.y, -qRel.z, -qRel.w);

    // Project vector part onto twist axis to extract twist quaternion
    const dot = qRel.x * j.axis.x + qRel.y * j.axis.y + qRel.z * j.axis.z;
    const qTwist = this.q2.set(j.axis.x * dot, j.axis.y * dot, j.axis.z * dot, qRel.w);
    if (qTwist.lengthSq() > 1e-12) qTwist.normalize();
    else qTwist.identity();

    // Swing = qRel * inv(qTwist)
    const qSwing = this.q3.copy(qTwist).invert().premultiply(qRel);
    if (qSwing.w < 0) qSwing.set(-qSwing.x, -qSwing.y, -qSwing.z, -qSwing.w);

    // Enforce swing cone limit (elliptical asymmetric cone when `muscleModel` is enabled and `swingLimits` exists)
    const swingSin = Math.hypot(qSwing.x, qSwing.y, qSwing.z);
    const swingAngle = 2 * Math.atan2(swingSin, qSwing.w);
    if (swingSin > 1e-6) {
      let swingLimit = j.swingMax;
      const sl = j.swingLimits;
      if (this.config.muscleModel && sl) {
        const ux = qSwing.x / swingSin;
        const uOther = (Math.abs(j.axis.z) > 0.5 ? qSwing.y : qSwing.z) / swingSin;
        const uLen = Math.hypot(ux, uOther);
        if (uLen > 1e-6) {
          const lx = ux >= 0 ? sl.posX : sl.negX;
          const lOther = uOther >= 0 ? sl.posOther : sl.negOther;
          const nx = ux / (uLen * Math.max(1e-4, lx));
          const no = uOther / (uLen * Math.max(1e-4, lOther));
          const denom = Math.hypot(nx, no);
          if (denom > 1e-6) swingLimit = 1 / denom;
        }
      }
      if (swingAngle > swingLimit) {
        const excess = swingAngle - swingLimit;
        // Correction axis in world space (pull B back toward cone boundary)
        const corr = this.v1
          .set(qSwing.x / swingSin, qSwing.y / swingSin, qSwing.z / swingSin)
          .applyQuaternion(a.quat)
          .multiplyScalar(-excess);
        this.applyAngularConstraint(a, b, corr, j.limitCompliance, h);
      }
    }

    // Enforce twist angle limit. `dot` and `qRel.w` share qRel's scale (qTwist is normalized), so the
    // twist angle comes from them; qTwist.w alone would underestimate it once the joint swings far.
    // The twist axis in world space is the child's axis: qB = qA * qSwing * qTwist leaves it at qB * axis.
    const twistAngle = 2 * Math.atan2(dot, qRel.w);
    if (twistAngle < j.minAngle) {
      const corr = this.v1.copy(j.axis).applyQuaternion(b.quat).multiplyScalar(j.minAngle - twistAngle);
      this.applyAngularConstraint(a, b, corr, j.limitCompliance, h);
    } else if (twistAngle > j.maxAngle) {
      const corr = this.v1.copy(j.axis).applyQuaternion(b.quat).multiplyScalar(j.maxAngle - twistAngle);
      this.applyAngularConstraint(a, b, corr, j.limitCompliance, h);
    }
  }

  /**
   * Apply a force-limited implicit PD angular impulse between `a` and `b` (`+p` on `b`, `-p` on `a`).
   * The proportional term (`corr`) and derivative term (`wRel`) each use their own exact implicit
   * XPBD denominator so damping never weakens the motor's proportional stiffness on light limbs
   * (feet, forearms, neck) while staying unconditionally stable for any `tauD`, `h`, and inertia.
   */
  private applyPdAngularConstraint(
    a: ArticulatedBodyLink,
    b: ArticulatedBodyLink,
    corr: THREE.Vector3,
    wRel: THREE.Vector3,
    compliance: number,
    tauD: number,
    h: number,
    maxImpulse: number,
  ): number {
    const alphaTilde = compliance / (h * h);
    const p = this.v4.set(0, 0, 0);

    // 1. Proportional (spring) angular impulse: lambdaP = theta / (wA + wB + alpha / h^2)
    const theta = corr.length();
    if (theta > 1e-6) {
      const nP = this.v5.copy(corr).multiplyScalar(1 / theta);
      const denomP = this.angularInvMass(a, nP) + this.angularInvMass(b, nP) + alphaTilde;
      if (denomP > 1e-10) p.addScaledVector(nP, theta / denomP);
    }

    // 2. Derivative (damper) angular impulse: lambdaD = -(tauD * |wRel|) / ((2 * tauD / h)*(wA + wB) + alpha / h^2).
    //    The factor of 2 caps single-substep velocity removal at 50% on ultra-light bodies (neck, head,
    //    limb twist) so the D-term never overshoots or buzzes against joint limits, while still delivering
    //    full PD braking torque on heavy limbs where `alphaTilde` dominates.
    if (tauD > 1e-6) {
      const wLen = wRel.length();
      if (wLen > 1e-6) {
        const nD = this.v5.copy(wRel).multiplyScalar(1 / wLen);
        const denomD = ((2 * tauD) / h) * (this.angularInvMass(a, nD) + this.angularInvMass(b, nD)) + alphaTilde;
        if (denomD > 1e-10) p.addScaledVector(nD, -(tauD * wLen) / denomD);
      }
    }

    const pLen = p.length();
    if (pLen < 1e-10) return 0;
    const load = maxImpulse < Infinity && maxImpulse > 0 ? pLen / maxImpulse : 0;
    if (pLen > maxImpulse) p.multiplyScalar(maxImpulse / pLen);

    if (!b.kinematic) {
      this.applyWorldInvInertia(b, p, this.v7);
      this.applyAngularDelta(b.quat, this.v7);
    }
    if (!a.kinematic) {
      p.negate();
      this.applyWorldInvInertia(a, p, this.v7);
      this.applyAngularDelta(a.quat, this.v7);
    }
    return load;
  }

  /**
   * Compute the effective torque cap scale from R2's directional asymmetry (about parent-local X)
   * and Hill-type torque-velocity curve (concentric shortening weakens torque toward zero;
   * eccentric lengthening boosts it up to 1.4×). Returns `1` when `muscleModel` is false.
   */
  private muscleCapScale(
    j: ArticulatedJointSpec,
    parentQuat: THREE.Quaternion,
    corr: THREE.Vector3,
    wRel: THREE.Vector3,
  ): number {
    if (!this.config.muscleModel) return 1;
    let scale = 1;
    const cLen = corr.length();
    if (cLen > 1e-6) {
      const nx = corr.x / cLen;
      const ny = corr.y / cLen;
      const nz = corr.z / cLen;
      // Directional asymmetry along parent-local +X (pitch / flexion-extension axis)
      if (j.torquePosScale !== 1 || j.torqueNegScale !== 1) {
        const pxAxis = this.v6.set(1, 0, 0).applyQuaternion(parentQuat);
        const align = pxAxis.x * nx + pxAxis.y * ny + pxAxis.z * nz;
        if (align > 0) {
          scale *= 1 + (j.torquePosScale - 1) * align * align;
        } else {
          scale *= 1 + (j.torqueNegScale - 1) * align * align;
        }
      }
      // Hill-type torque-velocity curve along the requested torque direction
      const wAlong = wRel.x * nx + wRel.y * ny + wRel.z * nz;
      if (wAlong > 0) {
        // Concentric (shortening): falls smoothly toward zero at high speed (half-torque at 18 rad/s)
        scale *= Math.max(0.15, 1 / (1 + wAlong / 18));
      } else if (wAlong < 0) {
        // Eccentric (lengthening): rises smoothly up to 1.35×
        const vLen = -wAlong;
        scale *= Math.min(1.35, 1 + 0.35 * (vLen / (4 + vLen)));
      }
    }
    return scale;
  }

  /**
   * Force-limited internal orientation motor (XPBD angular PD constraint capped at `maxTorque * h^2`).
   * Includes implicit XPBD derivative damping (`tauD = (m.damping + m.coContraction * 0.5) * dampingScale * MOTOR_DAMPING_TAU`)
   * using the substep's rigid-body angular velocity (projected onto the hinge axis for 1-DOF hinges
   * so it never fights hinge alignment limits). Runs before `solveJointPosition` so braking torque
   * transmits through the limb chain and damps orbital limb momentum too.
   * When `config.muscleModel` is enabled, caps torque using per-direction asymmetry and Hill-type
   * torque-velocity scaling so `motorLoad` reports the share of the cap available *in that direction
   * at that speed*.
   */
  private solveJointMotor(j: ArticulatedJointSpec, m: ArticulatedJointMotor, h: number): number {
    const a = this.bodies[j.parent];
    const b = this.bodies[j.child];
    const co = Math.max(0, m.coContraction);
    const tauD = (m.damping + co * 0.5) * this.config.dampingScale * MOTOR_DAMPING_TAU;
    const effStrength = Math.max(1e-3, (m.strength + co) * this.config.motorScale);
    const compliance = j.motorCompliance / effStrength;
    // Force-limited velocity/torque cap: max positional-level angular impulse = tau_max * h^2
    const baseMaxImpulse = m.maxTorque * h * h;

    if (m.worldSpace && m.driveParentWorld) {
      // Drive parent `a` toward world `targetQuat`, reacting equally and oppositely against child `b`
      // (SIMBICON stance-hip internal torso stabilization: tau_A = -tau_torso).
      const qErr = this.q2.copy(a.quat).invert().premultiply(m.targetQuat);
      if (qErr.w < 0) qErr.set(-qErr.x, -qErr.y, -qErr.z, -qErr.w);
      const sinHalf = Math.hypot(qErr.x, qErr.y, qErr.z);
      const corr = this.v1.set(0, 0, 0);
      if (sinHalf > 1e-6) {
        const angle = 2 * Math.atan2(sinHalf, qErr.w);
        corr.set(qErr.x / sinHalf, qErr.y / sinHalf, qErr.z / sinHalf).multiplyScalar(angle);
      }
      const wRel = a.kinematic ? this.v2.set(0, 0, 0) : this.v2.copy(a.angVel);
      const maxImpulse = baseMaxImpulse * this.muscleCapScale(j, a.quat, corr, wRel);
      // Swap (b, a) so +p applies to parent `a` and -p to child `b`
      return this.applyPdAngularConstraint(b, a, corr, wRel, compliance, tauD, h, maxImpulse);
    }

    // Desired world orientation for child B
    const qDes = m.worldSpace
      ? this.q1.copy(m.targetQuat)
      : this.q1.multiplyQuaternions(a.quat, m.targetQuat);

    // Shortest-arc error quaternion: qErr = qDes * inv(b.quat)
    const qErr = this.q2.copy(b.quat).invert().premultiply(qDes);
    if (qErr.w < 0) qErr.set(-qErr.x, -qErr.y, -qErr.z, -qErr.w);

    const sinHalf = Math.hypot(qErr.x, qErr.y, qErr.z);
    const corr = this.v1.set(0, 0, 0);
    if (sinHalf > 1e-6) {
      const angle = 2 * Math.atan2(sinHalf, qErr.w);
      corr.set(qErr.x / sinHalf, qErr.y / sinHalf, qErr.z / sinHalf).multiplyScalar(angle);
    }
    const wRel = this.v2.set(0, 0, 0);
    if (tauD > 1e-6 || this.config.muscleModel) {
      if (!b.kinematic) wRel.copy(b.angVel);
      if (!m.worldSpace && !a.kinematic) wRel.sub(a.angVel);
      if (j.kind === 'hinge') {
        // Only damp along the free hinge axis so the D-term never fights hinge alignment limits.
        const axA = this.v3.copy(j.axis).applyQuaternion(a.quat);
        const proj = wRel.dot(axA);
        wRel.copy(axA).multiplyScalar(proj);
      }
    }
    const maxImpulse = baseMaxImpulse * this.muscleCapScale(j, a.quat, corr, wRel);

    return this.applyPdAngularConstraint(a, b, corr, wRel, compliance, tauD, h, maxImpulse);
  }

  private solveBodyContacts(
    b: ArticulatedBodyLink,
    heightAt: ((x: number, z: number) => number) | undefined,
    boxes: readonly BoxCollider3D[] | undefined,
    cylinders: readonly CylinderCollider3D[] | undefined,
    groundFriction: number,
  ): void {
    this.contactLambdaN = 0;
    for (let pi = 0; pi < b.probes.length; pi++) {
      const [lx, ly, lz, radius] = b.probes[pi];
      // Current world probe position & previous world probe position (for static friction)
      const rCur = this.v1.set(lx, ly, lz).applyQuaternion(b.quat);
      const pWorld = this.v2.copy(b.pos).add(rCur);

      // 1. Heightfield ground contact
      const gy = heightAt ? heightAt(pWorld.x, pWorld.z) : 0;
      const penG = gy + radius - pWorld.y;
      // Within CONTACT_SLOP of the surface still counts for friction (resting contact sits at ~0 penetration
      // and would otherwise lose its grip on alternate substeps).
      if (penG > -CONTACT_SLOP) {
        this.v3.set(0, 1, 0);
        this.resolvePointContact(b, lx, ly, lz, pWorld, this.v3, Math.max(0, penG), groundFriction, pi);
      }

      // 2. 3D Box colliders (stairs, platforms, walls, car hoods)
      if (boxes) {
        for (let bi = 0; bi < boxes.length; bi++) {
          const box = boxes[bi];
          const yaw = box.yaw ?? 0;
          // Refresh probe world pos after prior contact
          rCur.set(lx, ly, lz).applyQuaternion(b.quat);
          pWorld.copy(b.pos).add(rCur);

          let relX = pWorld.x - box.cx;
          const relY = pWorld.y - box.cy;
          let relZ = pWorld.z - box.cz;
          let cosY = 1, sinY = 0;
          if (yaw !== 0) {
            // Three.js +yaw about +Y maps local (x, z) to world (x c + z s, -x s + z c); world → local is the
            // transpose below, and the normal goes back with the forward rotation further down.
            cosY = Math.cos(yaw);
            sinY = Math.sin(yaw);
            const rx = relX * cosY - relZ * sinY;
            const rz = relX * sinY + relZ * cosY;
            relX = rx;
            relZ = rz;
          }

          // Closest point on box to probe
          const cx = THREE.MathUtils.clamp(relX, -box.hx, box.hx);
          const cy = THREE.MathUtils.clamp(relY, -box.hy, box.hy);
          const cz = THREE.MathUtils.clamp(relZ, -box.hz, box.hz);
          const dx = relX - cx;
          const dy = relY - cy;
          const dz = relZ - cz;
          const dSq = dx * dx + dy * dy + dz * dz;
          const rs = radius + CONTACT_SLOP;
          if (dSq >= rs * rs) continue;

          let nx = 0, ny = 1, nz = 0, pen = 0;
          if (dSq > 1e-8) {
            const d = Math.sqrt(dSq);
            nx = dx / d;
            ny = dy / d;
            nz = dz / d;
            pen = Math.max(0, radius - d);
          } else {
            // Inside box: push out along shallowest face
            const px = box.hx - Math.abs(relX);
            const py = box.hy - Math.abs(relY);
            const pz = box.hz - Math.abs(relZ);
            if (py <= px && py <= pz) {
              ny = relY >= 0 ? 1 : -1;
              pen = py + radius;
            } else if (px <= pz) {
              nx = relX >= 0 ? 1 : -1;
              pen = px + radius;
            } else {
              nz = relZ >= 0 ? 1 : -1;
              pen = pz + radius;
            }
          }

          if (yaw !== 0) {
            const wx = nx * cosY + nz * sinY;
            const wz = -nx * sinY + nz * cosY;
            nx = wx;
            nz = wz;
          }

          this.v3.set(nx, ny, nz);
          this.resolvePointContact(b, lx, ly, lz, pWorld, this.v3, pen, box.friction ?? groundFriction, pi);
        }
      }

      // 3. Cylinder colliders (pillars, poles)
      if (cylinders) {
        for (let ci = 0; ci < cylinders.length; ci++) {
          const cyl = cylinders[ci];
          rCur.set(lx, ly, lz).applyQuaternion(b.quat);
          pWorld.copy(b.pos).add(rCur);
          if (cyl.minY !== undefined && pWorld.y + radius < cyl.minY) continue;
          if (cyl.maxY !== undefined && pWorld.y - radius > cyl.maxY) continue;
          let dx = pWorld.x - cyl.x;
          let dz = pWorld.z - cyl.z;
          const minR = cyl.radius + radius;
          let dSq = dx * dx + dz * dz;
          if (dSq >= minR * minR) continue;
          if (dSq < 1e-8) {
            // On the centerline: push out away from the body centre, or along +X if that is centred too.
            dx = b.pos.x - cyl.x;
            dz = b.pos.z - cyl.z;
            dSq = dx * dx + dz * dz;
            if (dSq < 1e-8) {
              dx = 1;
              dz = 0;
              dSq = 1;
            }
            const inv = 1 / Math.sqrt(dSq);
            dx *= inv;
            dz *= inv;
            dSq = 0;
          }
          const d = Math.sqrt(dSq);
          const radialPen = minR - d;
          // Finite cylinders: resolve through the top / bottom cap when that is the shallower way out.
          const topPen = cyl.maxY !== undefined ? cyl.maxY + radius - pWorld.y : Infinity;
          const botPen = cyl.minY !== undefined ? pWorld.y + radius - cyl.minY : Infinity;
          const friction = cyl.friction ?? groundFriction;
          if (topPen <= radialPen && topPen <= botPen) {
            this.v3.set(0, 1, 0);
            this.resolvePointContact(b, lx, ly, lz, pWorld, this.v3, Math.max(0, topPen), friction, pi);
          } else if (botPen < radialPen) {
            this.v3.set(0, -1, 0);
            this.resolvePointContact(b, lx, ly, lz, pWorld, this.v3, Math.max(0, botPen), friction, -1);
          } else {
            if (d > 1e-8) this.v3.set(dx / d, 0, dz / d);
            else this.v3.set(dx, 0, dz);
            this.resolvePointContact(b, lx, ly, lz, pWorld, this.v3, radialPen, friction, -1);
          }
        }
      }
    }

    // Torsional friction: a body resting on the ground (normal mostly up) resists twisting about the vertical,
    // up to what friction over its contact patch can hold. Without it, small heel/toe rocking of a planted
    // foot ratcheted into a steady yaw spin (the whole standing character slowly turned in place).
    this.groundLambda[b.index] = this.contactLambdaN;
    if (this.contactLambdaN > 0 && groundFriction > 0) this.solveTorsionalFriction(b, groundFriction);
  }

  /** Cancel a body's twist about world-up since the substep began, limited by torsional friction. */
  private solveTorsionalFriction(b: ArticulatedBodyLink, friction: number): void {
    // Twist about +Y: yaw part of qCur * inv(qPrev)
    const dq = this.q3.copy(b.prevQuat).invert().premultiply(b.quat);
    if (dq.w < 0) dq.set(-dq.x, -dq.y, -dq.z, -dq.w);
    const twist = 2 * Math.atan2(dq.y, dq.w);
    if (Math.abs(twist) < 1e-7) return;
    // Positional-level torsional impulse limit: mu * lambdaN * patch radius (contact patch ~ probe spread).
    const patch = Math.max(0.03, b.halfSize.z * 0.6);
    const maxImpulse = friction * this.contactLambdaN * patch;
    const invI = this.angularInvMass(b, this.v6.set(0, 1, 0));
    if (invI < 1e-9) return;
    const need = Math.abs(twist) / invI;
    const corr = (Math.min(need, maxImpulse) * invI) * -Math.sign(twist);
    this.applyAngularDelta(b.quat, this.v6.set(0, corr, 0));
  }

  private resolvePointContact(
    b: ArticulatedBodyLink,
    lx: number,
    ly: number,
    lz: number,
    pWorld: THREE.Vector3,
    normal: THREE.Vector3,
    pen: number,
    friction: number,
    probeIndex: number,
  ): void {
    b.inContact = true;
    b.lastContactPoint.copy(pWorld);

    const r = this.v4.set(lx, ly, lz).applyQuaternion(b.quat);
    const w = this.positionalInvMass(b, r, normal);
    if (w < 1e-9) return;

    const lambdaN = pen / w;
    // Friction limit: a foot carries the body's weight through the leg, but its contact correction only sees
    // the foot's own mass, so its static grip would be ~70x too weak and a planted foot creeps under any
    // steady sideways load. On ground-facing contacts of the feet, use at least a share of the weight impulse.
    const lambdaF = normal.y > 0.7 && (b.index === B.FOOT_L || b.index === B.FOOT_R)
      ? Math.max(lambdaN, this.footWeightImpulse)
      : lambdaN;
    if (normal.y > 0.7) this.contactLambdaN += lambdaF;
    // Normal positional correction
    const pN = this.v5.copy(normal).multiplyScalar(lambdaN);
    b.pos.addScaledVector(pN, b.invMass);
    const rxP = this.v6.crossVectors(r, pN);
    this.applyWorldInvInertia(b, rxP, this.v7);
    this.applyAngularDelta(b.quat, this.v7);
    // Friction and the static-friction anchor work from where the probe is after the normal correction.
    r.set(lx, ly, lz).applyQuaternion(b.quat);
    pWorld.copy(b.pos).add(r);

    // Tangential Coulomb friction. On ground-facing contacts, static friction holds the probe at the anchor
    // where it touched down (so tiny per-substep residuals can't accumulate into a creep); a slip re-anchors.
    // Elsewhere it cancels the displacement since the substep began.
    if (friction <= 0) return;
    const slot = probeIndex >= 0 && probeIndex < ANCHOR_SLOTS && normal.y > 0.7 ? b.index * ANCHOR_SLOTS + probeIndex : -1;
    const anchored = slot >= 0 && this.anchorStamp[slot] >= this.substepCount - 1 && this.anchorStamp[slot] > 0;
    const pPrev = anchored
      ? this.v6.set(this.anchors[slot * 3], this.anchors[slot * 3 + 1], this.anchors[slot * 3 + 2])
      : this.v6.set(lx, ly, lz).applyQuaternion(b.prevQuat).add(b.prevPos);
    const disp = this.v5.subVectors(pWorld, pPrev);
    // Remove normal component
    disp.addScaledVector(normal, -disp.dot(normal));
    const tLen = disp.length();
    if (tLen < 1e-6) {
      if (slot >= 0) this.setAnchor(slot, pWorld);
      return;
    }

    const tDir = disp.multiplyScalar(1 / tLen);
    const wT = this.positionalInvMass(b, r, tDir);
    if (wT < 1e-9) return;
    const cap = friction * lambdaF;
    const slipping = tLen / wT > cap;
    const lambdaT = slipping ? cap : tLen / wT;
    const pT = this.v5.copy(tDir).multiplyScalar(-lambdaT);
    b.pos.addScaledVector(pT, b.invMass);
    const rxPt = this.v6.crossVectors(r, pT);
    this.applyWorldInvInertia(b, rxPt, this.v7);
    this.applyAngularDelta(b.quat, this.v7);
    if (slot >= 0) {
      if (slipping || !anchored) {
        // (Re-)anchor at where the probe is now.
        this.setAnchor(slot, this.v6.set(lx, ly, lz).applyQuaternion(b.quat).add(b.pos));
      } else {
        this.anchorStamp[slot] = this.substepCount;
      }
    }
  }

  private setAnchor(slot: number, p: THREE.Vector3): void {
    this.anchors[slot * 3] = p.x;
    this.anchors[slot * 3 + 1] = p.y;
    this.anchors[slot * 3 + 2] = p.z;
    this.anchorStamp[slot] = this.substepCount;
  }

  private solvePinConstraint(pin: ArticulatedPin, h: number): void {
    const b = this.bodies[pin.bodyIndex];
    if (b.kinematic) {
      pin.lastForce = 0;
      return;
    }
    const r = this.v1.copy(pin.localAnchor).applyQuaternion(b.quat);
    const pWorld = this.v2.copy(b.pos).add(r);
    const dx = this.v3.subVectors(pin.worldTarget, pWorld);
    const dist = dx.length();
    if (dist < 1e-6) {
      pin.lastForce = 0;
      return;
    }
    const n = dx.multiplyScalar(1 / dist);
    const w = this.positionalInvMass(b, r, n);
    const h2 = h * h;
    const denom = w + pin.compliance / h2;
    if (denom < 1e-10) return;

    let dLambda = dist / denom;
    const reqForce = dLambda / h2;
    pin.lastForce = reqForce;

    if (reqForce > pin.maxForce) {
      if (pin.breakOnOverload) {
        pin.active = false;
        return;
      }
      dLambda = pin.maxForce * h2;
    }

    const p = this.v4.copy(n).multiplyScalar(dLambda);
    b.pos.addScaledVector(p, b.invMass);
    const rxP = this.v5.crossVectors(r, p);
    this.applyWorldInvInertia(b, rxP, this.v6);
    this.applyAngularDelta(b.quat, this.v6);
  }

  private solveSelfCollisions(): void {
    for (let i = 0; i < SELF_COLLISION_PAIRS.length; i++) {
      const [ia, ib, minDist] = SELF_COLLISION_PAIRS[i];
      const a = this.bodies[ia];
      const b = this.bodies[ib];
      const dx = b.pos.x - a.pos.x;
      const dy = b.pos.y - a.pos.y;
      const dz = b.pos.z - a.pos.z;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq >= minDist * minDist || dSq < 1e-8) continue;
      const wa = a.kinematic ? 0 : a.invMass;
      const wb = b.kinematic ? 0 : b.invMass;
      const wSum = wa + wb;
      if (wSum < 1e-10) continue;
      const d = Math.sqrt(dSq);
      const corr = ((minDist - d) * 0.45) / (d * wSum);
      a.pos.x -= dx * corr * wa;
      a.pos.y -= dy * corr * wa;
      a.pos.z -= dz * corr * wa;
      b.pos.x += dx * corr * wb;
      b.pos.y += dy * corr * wb;
      b.pos.z += dz * corr * wb;
    }
  }

  private applyJointVelocityDamping(h: number): void {
    const dScale = this.config.dampingScale;
    if (dScale <= 0) return;
    for (let i = 0; i < this.joints.length; i++) {
      const j = this.joints[i];
      const m = this.motors[i];
      const damp = Math.min(0.85, m.damping * dScale * 6 * h);
      if (damp <= 1e-5) continue;
      const a = this.bodies[j.parent];
      const b = this.bodies[j.child];
      // Relative angular velocity damped by equal and opposite angular impulses: each body's share of the
      // velocity change follows its inverse inertia, so angular momentum is conserved (the light neck takes
      // most of the change, the heavy chest little; equal ±half splits created spin from nothing). Kinematic bodies
      // have zero inverse inertia and keep their velocity.
      const rel = this.v1.subVectors(b.angVel, a.angVel);
      const relLen = rel.length();
      if (relLen < 1e-9) continue;
      const n = this.v2.copy(rel).multiplyScalar(1 / relLen);
      const wA = this.angularInvMass(a, n);
      const wB = this.angularInvMass(b, n);
      const wSum = wA + wB;
      if (wSum < 1e-12) continue;
      // Angular impulse p along n that removes `damp` of the relative spin: (wA + wB) * |p| = damp * |rel|.
      const p = n.multiplyScalar((damp * relLen) / wSum);
      if (!b.kinematic) {
        this.applyWorldInvInertia(b, p, this.v3);
        b.angVel.sub(this.v3);
      }
      if (!a.kinematic) {
        this.applyWorldInvInertia(a, p, this.v3);
        a.angVel.add(this.v3);
      }
    }
  }

  /**
   * Lightweight bilateral actor-actor collision solver (zero heap allocations):
   * broad-phase pelvis distance check (2.2 m), then sphere-sphere limb separation with
   * mass-weighted positional correction and normal + Coulomb friction velocity impulses.
   * Returns the number of overlapping body pairs resolved.
   */
  static solvePairCollisions(a: ArticulatedHumanoid, b: ArticulatedHumanoid, friction = 0.6): number {
    const pa = a.bodies[B.PELVIS].pos;
    const pb = b.bodies[B.PELVIS].pos;
    const bdx = pb.x - pa.x;
    const bdy = pb.y - pa.y;
    const bdz = pb.z - pa.z;
    if (bdx * bdx + bdy * bdy + bdz * bdz > 2.2 * 2.2) return 0;

    const mu = Math.max(0, friction);
    let contacts = 0;
    for (let i = 0; i < PAIR_COLLISION_BODIES.length; i++) {
      const idxA = PAIR_COLLISION_BODIES[i];
      const ba = a.bodies[idxA];
      const ra = PAIR_COLLISION_RADII[i];
      for (let j = 0; j < PAIR_COLLISION_BODIES.length; j++) {
        const idxB = PAIR_COLLISION_BODIES[j];
        const bb = b.bodies[idxB];
        const wa = ba.kinematic ? 0 : ba.invMass;
        const wb = bb.kinematic ? 0 : bb.invMass;
        const wSum = wa + wb;
        if (wSum < 1e-10) continue;

        const minDist = ra + PAIR_COLLISION_RADII[j];
        const dx = bb.pos.x - ba.pos.x;
        const dy = bb.pos.y - ba.pos.y;
        const dz = bb.pos.z - ba.pos.z;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq >= minDist * minDist || dSq < 1e-10) continue;

        const d = Math.sqrt(dSq);
        const nx = dx / d;
        const ny = dy / d;
        const nz = dz / d;
        const pen = minDist - d;

        // Mass-weighted positional separation (softened slightly for XPBD stability)
        const pCorr = (pen * 0.55) / wSum;
        ba.pos.x -= nx * pCorr * wa;
        ba.pos.y -= ny * pCorr * wa;
        ba.pos.z -= nz * pCorr * wa;
        bb.pos.x += nx * pCorr * wb;
        bb.pos.y += ny * pCorr * wb;
        bb.pos.z += nz * pCorr * wb;

        // Bilateral inelastic normal impulse + Coulomb tangential friction
        const rvx = bb.vel.x - ba.vel.x;
        const rvy = bb.vel.y - ba.vel.y;
        const rvz = bb.vel.z - ba.vel.z;
        const vn = rvx * nx + rvy * ny + rvz * nz;
        if (vn < 0) {
          const jn = -vn / wSum;
          ba.vel.x -= nx * jn * wa;
          ba.vel.y -= ny * jn * wa;
          ba.vel.z -= nz * jn * wa;
          bb.vel.x += nx * jn * wb;
          bb.vel.y += ny * jn * wb;
          bb.vel.z += nz * jn * wb;

          if (mu > 0) {
            const tx = rvx - vn * nx;
            const ty = rvy - vn * ny;
            const tz = rvz - vn * nz;
            const tLen = Math.hypot(tx, ty, tz);
            if (tLen > 1e-6) {
              const jt = Math.min(tLen / wSum, mu * jn);
              const tnx = tx / tLen;
              const tny = ty / tLen;
              const tnz = tz / tLen;
              ba.vel.x += tnx * jt * wa;
              ba.vel.y += tny * jt * wa;
              ba.vel.z += tnz * jt * wa;
              bb.vel.x -= tnx * jt * wb;
              bb.vel.y -= tny * jt * wb;
              bb.vel.z -= tnz * jt * wb;
            }
          }
        }
        contacts++;
      }
    }
    return contacts;
  }
}

const PAIR_COLLISION_BODIES: readonly number[] = [
  B.PELVIS, B.SPINE, B.CHEST, B.HEAD,
  B.UPPER_ARM_L, B.LOWER_ARM_L, B.UPPER_ARM_R, B.LOWER_ARM_R,
  B.THIGH_L, B.SHIN_L, B.FOOT_L, B.THIGH_R, B.SHIN_R, B.FOOT_R,
];

const PAIR_COLLISION_RADII: readonly number[] = [
  0.145, 0.135, 0.155, 0.115,
  0.075, 0.065, 0.075, 0.065,
  0.095, 0.075, 0.075, 0.095, 0.075, 0.075,
];
