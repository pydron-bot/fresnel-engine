/**
 * Playable & AI-Ready Articulated 17-Joint Character Actor (`CharacterActor`):
 *  - Only 4 draw calls (instanced limb capsules + instanced titanium joints/boots + sculpted torso + head/visor)
 *  - Analytic 2-bone foot-planted leg IK adapting smoothly to arbitrary terrain `heightAt(x, z)`
 *  - Player-controlled walking/sprinting/jumping OR idle reactive look-at mode
 *  - Full 17-particle Velocity-Verlet/PBD ragdoll physics with smooth cubic stand-up recovery!
 */
import * as THREE from 'three/webgpu';
import type { CollisionWorld, ResolveResult } from './collision';
import { InterpolatedPose } from './interpolation';
import { HUMANOID_GRIP_R, HUMANOID_RAGDOLL, HUMANOID_UPPER_BONES, isHumanoidRig, type HumanoidBone } from '../assets/humanoid/rig';
import { aimBone } from '../assets/humanoid/pose';
import {
  ActiveRagdollController,
  type ActiveRagdollConfig,
  type RagdollMode,
  type RagdollTelemetry,
} from './activeRagdoll';

const J_PELVIS = 0, J_SPINE = 1, J_CHEST = 2, J_NECK = 3, J_HEAD = 4;
const J_L_SH = 5, J_L_EL = 6, J_L_HN = 7, J_R_SH = 8, J_R_EL = 9, J_R_HN = 10;
const J_L_HP = 11, J_L_KN = 12, J_L_FT = 13, J_R_HP = 14, J_R_KN = 15, J_R_FT = 16;
const J_COUNT = 17;

const LEN_THIGH = 0.44, LEN_SHIN = 0.43, LEN_UARM = 0.30, LEN_FARM = 0.28;
const HALF_SH = 0.21, HALF_HP = 0.115, FOOT_SOLE = 0.06;
/** Verlet half-steps per ragdoll update (impulses must be scaled by the same sub-step). */
const RAGDOLL_SUBSTEPS = 2;
/** Max drop (m) the character snaps down to while walking (stairs / downhill) before it counts as a ledge. */
const STEP_DOWN = 0.3;
const IDENTITY_QUAT = new THREE.Quaternion();
/**
 * v6.6.1: how far each ragdoll joint's particle rests above the ground (m): the body's half-thickness there, so a body
 * lying flat lies ON the road (it used to rest every particle 8 cm up, and the body sank half into the road).
 */
export const RAGDOLL_REST_HEIGHT: readonly number[] = [
  0.13, 0.13, 0.14, 0.08, 0.11, // pelvis, spine, chest, neck, head
  0.07, 0.05, 0.04, 0.07, 0.05, 0.04, // left shoulder / elbow / hand, right shoulder / elbow / hand
  0.1, 0.07, 0.06, 0.1, 0.07, 0.06, // left hip / knee / foot, right hip / knee / foot
];
/**
 * v6.6.1: points of an attached skinned model (its own space: y up, feet at 0, facing +Z) that must stay above the
 * ground while it tumbles as one rigid body: soles, knees, the pelvis and chest front and back, the top of the head.
 */
const SKIN_FIT_POINTS: readonly (readonly [number, number, number])[] = [
  [0.12, 0.02, 0], [-0.12, 0.02, 0], [0.12, 0.5, 0], [-0.12, 0.5, 0],
  [0, 0.9, 0.13], [0, 0.9, -0.13], [0.18, 0.9, 0], [-0.18, 0.9, 0],
  [0, 1.32, 0.14], [0, 1.32, -0.14], [0.24, 1.38, 0], [-0.24, 1.38, 0],
  [0, 1.62, 0.1], [0, 1.62, -0.1], [0, 1.78, 0],
];

interface Link { a: number; b: number; len: number; stiff: number }

/**
 * Knees and elbows of the ragdoll as hinges: the chain never straightens past `reach` of its full length (a limp
 * body's knees and elbows stay bent), and the middle joint stays on its side (`side` +1: knees, ahead of the
 * hip-foot line along the torso's forward; -1: elbows, behind the shoulder-hand line).
 */
const RAGDOLL_HINGES: readonly { a: number; m: number; b: number; reach: number; side: 1 | -1 }[] = [
  { a: J_L_HP, m: J_L_KN, b: J_L_FT, reach: 0.965, side: 1 },
  { a: J_R_HP, m: J_R_KN, b: J_R_FT, reach: 0.965, side: 1 },
  { a: J_L_SH, m: J_L_EL, b: J_L_HN, reach: 0.93, side: -1 },
  { a: J_R_SH, m: J_R_EL, b: J_R_HN, reach: 0.93, side: -1 },
];

/** Thickness (m) round humanoid bone joints: what must stay above the ground when the body follows the ragdoll. */
const HUMANOID_CLEARANCE: Partial<Record<HumanoidBone, number>> = {
  hips: 0.11, spine: 0.11, chest: 0.12, neck: 0.06, head: 0.07,
  upperArmL: 0.055, lowerArmL: 0.045, handL: 0.035, upperArmR: 0.055, lowerArmR: 0.045, handR: 0.035,
  thighL: 0.075, shinL: 0.055, footL: 0.05, thighR: 0.075, shinR: 0.055, footR: 0.05,
};

function solveTwoBoneIK(
  root: THREE.Vector3,
  target: THREE.Vector3,
  l1: number,
  l2: number,
  pole: THREE.Vector3,
  outMid: THREE.Vector3,
  outEnd: THREE.Vector3,
  tmpA: THREE.Vector3,
  tmpB: THREE.Vector3,
): void {
  tmpA.subVectors(target, root);
  const raw = tmpA.length();
  const d = THREE.MathUtils.clamp(raw, Math.abs(l1 - l2) + 0.02, (l1 + l2) * 0.995);
  if (raw > 1e-5) tmpA.multiplyScalar(1 / raw);
  else tmpA.set(0, -1, 0);
  outEnd.copy(root).addScaledVector(tmpA, d);
  const cosA = THREE.MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  tmpB.copy(pole).addScaledVector(tmpA, -pole.dot(tmpA));
  if (tmpB.lengthSq() < 1e-6) tmpB.set(0, 0, 1);
  tmpB.normalize();
  outMid.copy(root).addScaledVector(tmpA, l1 * cosA).addScaledVector(tmpB, l1 * sinA);
}

export interface CharacterControlInput {
  moveX: number;
  moveY: number;
  cameraYaw: number;
  sprint: boolean;
  jump: boolean;
  /**
   * Optional independent facing/aim yaw (rad). When set (e.g. top-down mouse or twin-stick aim),
   * movement stays screen/camera-relative along `(moveX, moveY)` while the body turns to `aimYaw`.
   */
  aimYaw?: number;
}

export class CharacterActor {
  readonly group = new THREE.Group();
  readonly position = new THREE.Vector3();
  yaw = 0;
  speed = 0;
  ragdoll = false;
  /**
   * A full-body clip held in place of the locomotion clips while upright (e.g. `'Arrested'`: kneeling, hands on the
   * head), or null. Ignored when the model has no such clip.
   */
  poseClip: string | null = null;
  /** Active ragdoll controller (soft limits, NASA NBP, PD muscles, self-preservation, rotational impacts). */
  readonly activeRagdoll = new ActiveRagdollController();

  private velX = 0;
  private velZ = 0;
  private velY = 0;
  private grounded = true;
  private gaitPhase = 0;
  private recoveryT = 1;
  private readonly ragStartPos = new THREE.Vector3();
  private readonly ragStartQuat = new THREE.Quaternion();
  private readonly ragLastPos = new THREE.Vector3();
  private readonly ragLastQuat = new THREE.Quaternion();
  private readonly uprightQuat = new THREE.Quaternion();

  get isGrounded(): boolean {
    return this.grounded;
  }

  /**
   * Interpolated render position / yaw. Equal to the latest simulated pose after every `update()` and
   * refined by `interpolate(alpha)` each render frame — feed these (not `position`) to cameras.
   */
  readonly renderPosition = new THREE.Vector3();
  renderYaw = 0;
  private readonly bodyPose = new InterpolatedPose();
  private readonly rootPose = new InterpolatedPose();
  private readonly prevVisJoints = Array.from({ length: J_COUNT }, () => new THREE.Vector3());
  private readonly currVisJoints = Array.from({ length: J_COUNT }, () => new THREE.Vector3());
  private readonly renderJoints = Array.from({ length: J_COUNT }, () => new THREE.Vector3());
  private snapNext = false;
  private lastStepDt = 1 / 60;
  /** {@link setJointPin} state: held joint (`-1` = none), its world target and pull per iteration. */
  private pinJoint = -1;
  private readonly pinTarget = new THREE.Vector3();
  private pinStiffness = 0.35;
  private readonly resolveScratch: ResolveResult = {
    x: 0, z: 0, hit: false, normalX: 0, normalZ: 0, penetration: 0, hitId: null, hitTag: null,
  };

  private readonly joints = Array.from({ length: J_COUNT }, () => new THREE.Vector3());
  private readonly prevJoints = Array.from({ length: J_COUNT }, () => new THREE.Vector3());
  private readonly ikJoints = Array.from({ length: J_COUNT }, () => new THREE.Vector3());
  private readonly blendFrom = Array.from({ length: J_COUNT }, () => new THREE.Vector3());
  private readonly links: Link[];

  private readonly limbsMesh: THREE.InstancedMesh;
  private readonly jointsMesh: THREE.InstancedMesh;
  private readonly torsoMesh: THREE.Mesh;
  private readonly headGroup: THREE.Group;
  private readonly statusMat: THREE.MeshStandardNodeMaterial;
  // Optional attached skeletal GLB human model (`player.glb`, etc.) with automatic Idle/Walk/Run + Upper-Body Combat clips
  private skinnedRoot: THREE.Object3D | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private actions: Record<string, THREE.AnimationAction> = {};
  private upperActions: Record<string, THREE.AnimationAction> = {};
  private activeClip = '';
  private activeAimClip: string | null = null;
  private aimWeight = 0;
  private oneShotAction: THREE.AnimationAction | null = null;
  private oneShotTimer = 0;
  private handMountCache: { bone: THREE.Object3D; localPos: THREE.Vector3; gripQuat: THREE.Quaternion } | null = null;
  /** Humanoid rig bones of the attached model (by name), when it has the standard skeleton. */
  private humanoid: Map<HumanoidBone, THREE.Object3D> | null = null;
  /** Each humanoid bone's axis toward its child at rest (bone frame), for following the ragdoll. */
  private readonly humanoidAxis = new Map<HumanoidBone, THREE.Vector3>();
  /** Hips height above the model's root at rest. */
  private humanoidHipY = 0.9;
  /** Bone rotations when the ragdoll ended: the stand-up blends from these to the clip. */
  private readonly ragdollLocal = new Map<HumanoidBone, THREE.Quaternion>();
  /** Unmodified mixer pose under the current ragdoll or recovery overlay. */
  private readonly clipRotations = new Map<THREE.Object3D, THREE.Quaternion>();
  private overlayActive = false;
  /** Initial rest-pose local position & quaternion per bone (captured on attach for clean `resetPose()`). */
  private readonly humanoidRestPos = new Map<HumanoidBone, THREE.Vector3>();
  private readonly humanoidRestQuat = new Map<HumanoidBone, THREE.Quaternion>();
  /** Riding (`mount`): what the skinned model sits on, and its meshes' own shadow flags to give back. */
  private mountParent: THREE.Object3D | null = null;
  private readonly mountShadows = new Map<THREE.Object3D, boolean>();

  private readonly LIMBS: [number, number, number][] = [
    [J_PELVIS, J_SPINE, 0.125], [J_CHEST, J_NECK, 0.056], [J_NECK, J_HEAD, 0.048],
    [J_L_SH, J_L_EL, 0.052], [J_L_EL, J_L_HN, 0.042],
    [J_R_SH, J_R_EL, 0.052], [J_R_EL, J_R_HN, 0.042],
    [J_L_HP, J_L_KN, 0.072], [J_L_KN, J_L_FT, 0.052],
    [J_R_HP, J_R_KN, 0.072], [J_R_KN, J_R_FT, 0.052],
    [J_L_HP, J_R_HP, 0.085], [J_L_SH, J_R_SH, 0.065],
  ];
  private readonly J_DRAWS: [number, number][] = [
    [J_L_SH, 0.066], [J_L_EL, 0.05], [J_L_HN, 0.046],
    [J_R_SH, 0.066], [J_R_EL, 0.05], [J_R_HN, 0.046],
    [J_L_HP, 0.072], [J_L_KN, 0.06], [J_L_FT, 0.06],
    [J_R_HP, 0.072], [J_R_KN, 0.06], [J_R_FT, 0.06],
    [J_PELVIS, 0.09], [J_NECK, 0.052],
  ];

  // Scratch math
  private readonly v1 = new THREE.Vector3();
  private readonly v2 = new THREE.Vector3();
  private readonly v3 = new THREE.Vector3();
  private readonly v4 = new THREE.Vector3();
  private readonly vFL = new THREE.Vector3();
  private readonly vFR = new THREE.Vector3();
  private readonly vHL = new THREE.Vector3();
  private readonly vHR = new THREE.Vector3();
  private readonly vPL = new THREE.Vector3();
  private readonly vPR = new THREE.Vector3();
  private readonly mtx = new THREE.Matrix4();
  private readonly rotM = new THREE.Matrix4();
  private readonly quat = new THREE.Quaternion();
  private readonly quat2 = new THREE.Quaternion();
  private readonly quat3 = new THREE.Quaternion();
  private readonly euler = new THREE.Euler(0, 0, 0, 'ZYX');
  private readonly scl = new THREE.Vector3();
  private readonly upAxis = new THREE.Vector3(0, 1, 0);

  constructor(
    scene: THREE.Scene,
    private readonly heightAt: (x: number, z: number) => number,
    startPos = new THREE.Vector3(4, 0, 4),
  ) {
    this.position.set(startPos.x, heightAt(startPos.x, startPos.z), startPos.z);

    const suitMat = new THREE.MeshStandardNodeMaterial({ color: 0x2b3c4f, roughness: 0.72, metalness: 0.08 });
    const jointMat = new THREE.MeshStandardNodeMaterial({ color: 0xcda262, roughness: 0.32, metalness: 0.8 });
    const skinMat = new THREE.MeshStandardNodeMaterial({ color: 0xdab294, roughness: 0.55, metalness: 0.0 });
    const visorMat = new THREE.MeshStandardNodeMaterial({ color: 0x0e1824, roughness: 0.08, metalness: 0.9 });
    this.statusMat = new THREE.MeshStandardNodeMaterial({ color: 0x38d8ff, emissive: 0x38d8ff, emissiveIntensity: 1.8 });

    this.limbsMesh = new THREE.InstancedMesh(new THREE.CapsuleGeometry(1, 1, 5, 10), suitMat, this.LIMBS.length);
    this.limbsMesh.castShadow = true;
    this.limbsMesh.receiveShadow = true;
    this.limbsMesh.frustumCulled = false;

    this.jointsMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 10), jointMat, this.J_DRAWS.length);
    this.jointsMesh.castShadow = true;
    this.jointsMesh.receiveShadow = true;
    this.jointsMesh.frustumCulled = false;

    const torsoGeo = new THREE.CylinderGeometry(0.18, 0.135, 0.52, 16);
    torsoGeo.scale(1.18, 1.0, 0.72);
    this.torsoMesh = new THREE.Mesh(torsoGeo, suitMat);
    this.torsoMesh.castShadow = true;
    this.torsoMesh.receiveShadow = true;
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.016, 8, 20), this.statusMat);
    collar.rotation.x = Math.PI * 0.5;
    collar.position.set(0, 0.24, 0.01);
    const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.148, 0.148, 0.055, 14), visorMat);
    belt.scale.set(1.16, 1.0, 0.74);
    belt.position.set(0, -0.22, 0);
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.30, 0.11), new THREE.MeshStandardNodeMaterial({ color: 0x1b2430, roughness: 0.72 }));
    pack.position.set(0, 0.02, -0.15);
    pack.castShadow = true;
    this.torsoMesh.add(collar, belt, pack);

    this.headGroup = new THREE.Group();
    const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.112, 18, 14), skinMat);
    cranium.scale.set(0.9, 1.12, 0.98);
    cranium.position.y = 0.02;
    cranium.castShadow = true;
    const hair = new THREE.Mesh(
      new THREE.SphereGeometry(0.116, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
      new THREE.MeshStandardNodeMaterial({ color: 0x221b16, roughness: 0.85 }),
    );
    hair.scale.set(0.92, 1.08, 1.02);
    hair.position.set(0, 0.032, -0.008);
    const visor = new THREE.Mesh(new THREE.CylinderGeometry(0.104, 0.102, 0.055, 16, 1, false, -Math.PI * 0.34, Math.PI * 0.68), visorMat);
    visor.position.set(0, 0.036, 0.012);
    this.headGroup.add(cranium, hair, visor);

    this.group.add(this.limbsMesh, this.jointsMesh, this.torsoMesh, this.headGroup);
    scene.add(this.group);

    const diagTorso = Math.hypot(HALF_SH + HALF_HP, 0.48);
    this.links = [
      { a: J_PELVIS, b: J_SPINE, len: 0.22, stiff: 1 }, { a: J_SPINE, b: J_CHEST, len: 0.26, stiff: 1 },
      { a: J_CHEST, b: J_NECK, len: 0.10, stiff: 1 }, { a: J_NECK, b: J_HEAD, len: 0.13, stiff: 1 },
      { a: J_CHEST, b: J_L_SH, len: HALF_SH, stiff: 1 }, { a: J_CHEST, b: J_R_SH, len: HALF_SH, stiff: 1 },
      { a: J_L_SH, b: J_L_EL, len: LEN_UARM, stiff: 1 }, { a: J_L_EL, b: J_L_HN, len: LEN_FARM, stiff: 1 },
      { a: J_R_SH, b: J_R_EL, len: LEN_UARM, stiff: 1 }, { a: J_R_EL, b: J_R_HN, len: LEN_FARM, stiff: 1 },
      { a: J_PELVIS, b: J_L_HP, len: HALF_HP, stiff: 1 }, { a: J_PELVIS, b: J_R_HP, len: HALF_HP, stiff: 1 },
      { a: J_L_HP, b: J_L_KN, len: LEN_THIGH, stiff: 1 }, { a: J_L_KN, b: J_L_FT, len: LEN_SHIN, stiff: 1 },
      { a: J_R_HP, b: J_R_KN, len: LEN_THIGH, stiff: 1 }, { a: J_R_KN, b: J_R_FT, len: LEN_SHIN, stiff: 1 },
      { a: J_L_SH, b: J_R_SH, len: HALF_SH * 2, stiff: 0.95 }, { a: J_L_HP, b: J_R_HP, len: HALF_HP * 2, stiff: 0.95 },
      { a: J_PELVIS, b: J_CHEST, len: 0.48, stiff: 0.85 },
      { a: J_L_SH, b: J_R_HP, len: diagTorso, stiff: 0.72 }, { a: J_R_SH, b: J_L_HP, len: diagTorso, stiff: 0.72 },
    ];

    this.evaluateIK(this.joints, 0);
    for (let i = 0; i < J_COUNT; i++) this.prevJoints[i].copy(this.joints[i]);
    this.syncVisuals(0);
    this.snapNext = true;
    this.commitVisualPose();
  }

  /** Shift the latest committed pose into the "previous" slot. Called automatically at the start of `update()`. */
  capturePrevious(): void {
    this.bodyPose.capturePrevious();
    this.rootPose.capturePrevious();
    for (let i = 0; i < J_COUNT; i++) this.prevVisJoints[i].copy(this.currVisJoints[i]);
  }

  /** Record the current simulated/visual pose as the latest fixed-step pose (automatic at the end of `update()`). */
  commitVisualPose(): void {
    this.bodyPose.commit(this.position, IDENTITY_QUAT, this.yaw);
    if (this.skinnedRoot) this.rootPose.commit(this.skinnedRoot.position, this.skinnedRoot.quaternion, this.yaw);
    for (let i = 0; i < J_COUNT; i++) this.currVisJoints[i].copy(this.joints[i]);
    this.renderPosition.copy(this.position);
    this.renderYaw = this.yaw;
    if (this.snapNext) {
      this.snapNext = false;
      this.bodyPose.snap();
      this.rootPose.snap();
      for (let i = 0; i < J_COUNT; i++) this.prevVisJoints[i].copy(this.currVisJoints[i]);
    }
  }

  /**
   * Render-frame hook: draw the character at `lerp(previous, current, alpha)` (alpha from `EngineLoop.onRender`).
   * Interpolates the skinned GLB root transform, or every procedural joint, plus `renderPosition` / `renderYaw`.
   */
  interpolate(alpha: number): void {
    const a = THREE.MathUtils.clamp(alpha, 0, 1);
    this.bodyPose.positionAt(a, this.renderPosition);
    this.renderYaw = this.bodyPose.yawAt(a);
    if (!this.group.visible || this.mountParent) return;
    if (this.skinnedRoot) {
      this.rootPose.apply(this.skinnedRoot, a);
    } else {
      for (let i = 0; i < J_COUNT; i++) this.renderJoints[i].lerpVectors(this.prevVisJoints[i], this.currVisJoints[i], a);
      this.drawProcedural(this.renderJoints, this.renderYaw);
    }
  }

  /** Call after teleporting (setting `position` directly): the next fixed step will not be smeared from the old pose. */
  resetInterpolation(): void {
    this.snapNext = true;
  }

  triggerRagdoll(impulseDir: THREE.Vector3, strength = 9.0): void {
    // Verlet velocity is (p - prev) per SUB-step, so impulses/momentum must use the sub-step length.
    const h = this.lastStepDt / RAGDOLL_SUBSTEPS, falls = !this.ragdoll;
    if (falls) {
      this.ragdoll = true;
      this.evaluateIK(this.joints, 0);
      // Carry the current walking / jumping momentum into the ragdoll instead of starting from rest
      const vx = Math.sin(this.yaw) * this.speed;
      const vz = Math.cos(this.yaw) * this.speed;
      const vy = this.velY;
      for (let i = 0; i < J_COUNT; i++) {
        const j = this.joints[i];
        this.prevJoints[i].set(j.x - vx * h, j.y - vy * h, j.z - vz * h);
      }
    }
    const d = this.v1.copy(impulseDir).normalize();
    const step = h;
    for (let i = 0; i < J_COUNT; i++) {
      const w = i === J_CHEST || i === J_HEAD ? 1.15 : i === J_L_FT || i === J_R_FT ? 0.25 : 0.7;
      this.prevJoints[i].x -= d.x * strength * w * step;
      this.prevJoints[i].y -= Math.max(0.28, d.y + 0.35) * strength * w * step;
      this.prevJoints[i].z -= d.z * strength * w * step;
    }
    this.activeRagdoll.recordImpact(J_CHEST, strength);
    if (falls && !this.mountParent) {
      // Posed here at once: a skeleton that fell somewhere else last still lies there until the next step.
      this.syncVisuals(0);
      this.snapNext = true;
      this.commitVisualPose();
    }
  }

  /**
   * Apply a localized impulse to a specific skeleton joint (e.g. `RAGDOLL_JOINTS.HEAD`, `L_SH`, `L_KN`),
   * automatically entering ragdoll mode with carried momentum, skeleton-graph cascade, rotational whip,
   * and impact-induced muscle weakening / temporary joint looseness.
   */
  applyImpulseAtJoint(jointIndex: number, impulseDir: THREE.Vector3, strength = 9.0): void {
    const h = this.lastStepDt / RAGDOLL_SUBSTEPS;
    if (!this.ragdoll) {
      this.ragdoll = true;
      this.evaluateIK(this.joints, 0);
      const vx = Math.sin(this.yaw) * this.speed;
      const vz = Math.cos(this.yaw) * this.speed;
      const vy = this.velY;
      for (let i = 0; i < J_COUNT; i++) {
        const j = this.joints[i];
        this.prevJoints[i].set(j.x - vx * h, j.y - vy * h, j.z - vz * h);
      }
    }
    this.activeRagdoll.applyImpulseAtJoint(
      this.joints,
      this.prevJoints,
      jointIndex,
      impulseDir,
      strength,
      h,
      this.heightAt,
    );
  }

  /** Switch active ragdoll behavior mode (`'active' | 'animated' | 'bracing' | 'limp' | 'simple'`). */
  setRagdollMode(mode: RagdollMode): void {
    this.activeRagdoll.configure({ mode });
  }

  /** Update active ragdoll tuning parameters live. */
  configureRagdoll(config: Partial<ActiveRagdollConfig>): void {
    this.activeRagdoll.configure(config);
  }

  /** Read live active ragdoll telemetry (muscle tone, hand bracing, head tuck, weakened joints, etc.). */
  getRagdollTelemetry(): RagdollTelemetry {
    return this.activeRagdoll.getTelemetry();
  }

  /** Copy the world-space position of any of the 17 skeleton joints. */
  getJointPosition(jointIndex: number, out = new THREE.Vector3()): THREE.Vector3 {
    const idx = THREE.MathUtils.clamp(Math.round(jointIndex), 0, J_COUNT - 1);
    return out.copy(this.joints[idx]);
  }

  /**
   * Hold one ragdoll joint at a world position (mouse/touch puppeteering). While set, every solver
   * iteration pulls the joint `stiffness` (0..1) of the way to `target`, after the bone-length and
   * limit constraints, so the rest of the body hangs off it; the pinned joint's velocity is damped
   * each sub-step so it does not overshoot or fling on release. Unlike {@link applyImpulseAtJoint}
   * it records no impact (no muscle stun / joint weakening). Pass `null` to release. Only acts
   * while the actor is ragdolled; cleared by {@link resetPose} and {@link standUp}.
   */
  setJointPin(jointIndex: number, target: THREE.Vector3 | null, stiffness = 0.35): void {
    if (!target) {
      this.pinJoint = -1;
      return;
    }
    this.pinJoint = THREE.MathUtils.clamp(Math.round(jointIndex), 0, J_COUNT - 1);
    this.pinTarget.copy(target);
    this.pinStiffness = THREE.MathUtils.clamp(stiffness, 0, 1);
  }

  /** Index of the joint held by {@link setJointPin}, or `-1`. */
  get pinnedJoint(): number {
    return this.pinJoint;
  }

  /** Immediately exit ragdoll / get-up recovery and snap cleanly to an upright idle pose at `position` & `yaw`. */
  resetPose(): void {
    this.restoreClipRotations();
    this.activeAimClip = null;
    this.aimWeight = 0;
    this.oneShotAction = null;
    this.oneShotTimer = 0;
    this.ragdoll = false;
    this.pinJoint = -1;
    this.activeRagdoll.reset();
    this.recoveryT = 1;
    this.speed = 0;
    this.velX = 0;
    this.velY = 0;
    this.velZ = 0;
    this.gaitPhase = 0;
    this.grounded = true;
    this.ragdollLocal.clear();
    if (this.humanoid) {
      for (const [name, bone] of this.humanoid) {
        const rp = this.humanoidRestPos.get(name);
        const rq = this.humanoidRestQuat.get(name);
        if (rp) bone.position.copy(rp);
        if (rq) bone.quaternion.copy(rq);
      }
    }
    if (this.mixer) {
      this.mixer.stopAllAction();
      if (this.actions['idle']) {
        this.activeClip = '';
        this.playClip('idle', 0, 1);
      }
      this.mixer.update(0.016);
    }
    if (this.skinnedRoot) {
      this.skinnedRoot.position.set(0, 0, 0);
      this.skinnedRoot.quaternion.identity();
      this.skinnedRoot.updateMatrixWorld(true);
    }
    this.evaluateIK(this.joints, 0);
    for (let i = 0; i < J_COUNT; i++) {
      this.prevJoints[i].copy(this.joints[i]);
      this.blendFrom[i].copy(this.joints[i]);
    }
    this.syncVisuals(0);
    this.snapNext = true;
    this.commitVisualPose();
  }

  standUp(): void {
    if (!this.ragdoll) return;
    // Query ground while still flagged ragdolled: environment-aware `heightAt` callbacks (e.g.
    // `EnvironmentReactionController.walkableHeightAt`) measure step-up reach from the last support
    // height while ragdolled, but from `position.y` (still the ragdolled pelvis) once upright.
    const px = this.joints[J_PELVIS].x;
    const pz = this.joints[J_PELVIS].z;
    const groundY = this.heightAt(px, pz);
    this.ragdoll = false;
    this.pinJoint = -1;
    this.activeRagdoll.reset();
    this.ragStartPos.copy(this.ragLastPos);
    this.ragStartQuat.copy(this.ragLastQuat);
    this.position.set(px, groundY, pz);
    for (let i = 0; i < J_COUNT; i++) this.blendFrom[i].copy(this.joints[i]);
    this.recoveryT = 0;
    this.speed = 0;
    this.velY = 0;
    this.grounded = true;
    if (this.humanoid) {
      for (const [name, bone] of this.humanoid) {
        const q = this.ragdollLocal.get(name) ?? new THREE.Quaternion();
        this.ragdollLocal.set(name, q.copy(bone.quaternion));
      }
    }
    if (this.actions['getupfast']) {
      const act = this.actions['getupfast'];
      act.setLoop(THREE.LoopOnce, 1);
      act.clampWhenFinished = true;
      if (this.activeClip === 'getupfast') act.reset(); // Another hit interrupted the previous recovery.
      this.playClip('getupfast', 0.08, 1.15);
    }
  }

  update(dt: number, time: number, ctrl: CharacterControlInput | null, collisionWorld?: CollisionWorld): void {
    const safeDt = Math.min(Math.max(dt, 0.001), 0.04);
    this.unpose();
    this.capturePrevious();
    if (this.mountParent) {
      // Riding: the vehicle carries the model; only the Ride clip plays.
      if (this.mixer) {
        this.playClip('ride', 0.15);
        this.mixer.update(safeDt);
      }
      return;
    }
    if (!this.group.visible && !ctrl) return;
    this.lastStepDt = safeDt;

    if (this.ragdoll) {
      this.stepRagdoll(safeDt, time, collisionWorld);
      const mode = this.activeRagdoll.config.mode;
      const ragHex = mode === 'limp' ? 0xff4d4d : mode === 'animated' ? 0xa37dff : 0xff8b3d;
      this.statusMat.color.setHex(ragHex);
      this.statusMat.emissive.setHex(ragHex);
      this.syncVisuals(safeDt);
      this.commitVisualPose();
      return;
    }

    if (ctrl && this.recoveryT >= 0.99) {
      const len = Math.hypot(ctrl.moveX, ctrl.moveY);
      const maxSpd = ctrl.sprint ? 7.4 : 4.2;
      const prevX = this.position.x;
      const prevZ = this.position.z;

      if (ctrl.aimYaw !== undefined && Number.isFinite(ctrl.aimYaw)) {
        // Decoupled strafing (top-down mouse / twin-stick): move along screen-relative input while facing aimYaw.
        const fwdX = -Math.sin(ctrl.cameraYaw);
        const fwdZ = -Math.cos(ctrl.cameraYaw);
        const rightX = Math.cos(ctrl.cameraYaw);
        const rightZ = -Math.sin(ctrl.cameraYaw);
        const scale = len > 0.05 ? (maxSpd * Math.min(1, len)) / Math.max(1, len) : 0;
        const targetVx = len > 0.05 ? (fwdX * ctrl.moveY + rightX * ctrl.moveX) * scale : 0;
        const targetVz = len > 0.05 ? (fwdZ * ctrl.moveY + rightZ * ctrl.moveX) * scale : 0;
        const blend = Math.min(1, safeDt * (len > 0.05 ? 15 : 16));
        this.velX += (targetVx - this.velX) * blend;
        this.velZ += (targetVz - this.velZ) * blend;
        this.speed = Math.hypot(this.velX, this.velZ);
        let diff = ctrl.aimYaw - this.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.yaw += diff * Math.min(1, safeDt * 18);
        this.position.x += this.velX * safeDt;
        this.position.z += this.velZ * safeDt;
      } else {
        if (len > 0.05) {
          const fwdX = -Math.sin(ctrl.cameraYaw);
          const fwdZ = -Math.cos(ctrl.cameraYaw);
          const rightX = Math.cos(ctrl.cameraYaw);
          const rightZ = -Math.sin(ctrl.cameraYaw);
          const wx = (fwdX * ctrl.moveY + rightX * ctrl.moveX) / Math.max(1, len);
          const wz = (fwdZ * ctrl.moveY + rightZ * ctrl.moveX) / Math.max(1, len);
          const desiredYaw = Math.atan2(wx, wz);
          let diff = desiredYaw - this.yaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          this.yaw += diff * Math.min(1, safeDt * 16);
          this.speed += (maxSpd * Math.min(1, len) - this.speed) * Math.min(1, safeDt * 15);
        } else {
          this.speed += (0 - this.speed) * Math.min(1, safeDt * 16);
        }
        this.velX = Math.sin(this.yaw) * this.speed;
        this.velZ = Math.cos(this.yaw) * this.speed;
        this.position.x += this.velX * safeDt;
        this.position.z += this.velZ * safeDt;
      }
      if (collisionWorld) {
        const res = collisionWorld.resolveSweptCircle(prevX, prevZ, this.position.x, this.position.z, 0.45, undefined, this.resolveScratch);
        if (res.hit) {
          this.position.x = res.x;
          this.position.z = res.z;
        }
      }
      this.gaitPhase += this.speed * safeDt * 2.85;

      const wasGrounded = this.grounded;
      let jumped = false;
      if (ctrl.jump && this.grounded) {
        this.velY = 6.2;
        this.grounded = false;
        jumped = true;
      }
      this.velY -= 17.5 * safeDt;
      this.position.y += this.velY * safeDt;
      const gY = this.heightAt(this.position.x, this.position.z);
      if (this.position.y <= gY) {
        this.position.y = gY;
        this.velY = 0;
        this.grounded = true;
      } else if (wasGrounded && !jumped && this.position.y - gY <= STEP_DOWN) {
        // Stick to the ground walking downhill / down small steps
        this.position.y = gY;
        this.velY = 0;
        this.grounded = true;
      } else {
        // Walked off a ledge (or mid-jump): airborne until we land again
        this.grounded = false;
      }
    } else {
      this.speed *= Math.exp(-safeDt * 8);
      this.position.y = this.heightAt(this.position.x, this.position.z);
      this.velY = 0;
      this.grounded = true;
    }

    this.evaluateIK(this.ikJoints, time);
    if (this.recoveryT < 1) {
      this.recoveryT = Math.min(1, this.recoveryT + safeDt * 1.25);
      const u = 1 - Math.pow(1 - this.recoveryT, 3);
      for (let i = 0; i < J_COUNT; i++) {
        this.joints[i].lerpVectors(this.blendFrom[i], this.ikJoints[i], u);
        this.prevJoints[i].copy(this.joints[i]);
      }
    } else {
      for (let i = 0; i < J_COUNT; i++) {
        this.prevJoints[i].copy(this.joints[i]);
        this.joints[i].copy(this.ikJoints[i]);
      }
    }

    const colHex = this.speed > 5.0 ? 0x3ef0a0 : 0x38d8ff;
    this.statusMat.color.setHex(colHex);
    this.statusMat.emissive.setHex(colHex);
    this.syncVisuals(safeDt);
    this.commitVisualPose();
  }

  private evaluateIK(out: THREE.Vector3[], time: number): void {
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    const fx = sy, fz = cy, rx = cy, rz = -sy;
    const walkB = THREE.MathUtils.clamp(this.speed / 4.2, 0, 1.35);
    const sinG = Math.sin(this.gaitPhase), cosG = Math.cos(this.gaitPhase);
    const stride = 0.34 * Math.min(1.2, walkB);
    const lift = 0.14 * Math.min(1.2, walkB);
    const airOff = Math.max(0, this.position.y - this.heightAt(this.position.x, this.position.z));

    const lx = this.position.x + rx * HALF_HP * 1.1 + fx * sinG * stride;
    const lz = this.position.z + rz * HALF_HP * 1.1 + fz * sinG * stride;
    const rxp = this.position.x - rx * HALF_HP * 1.1 - fx * sinG * stride;
    const rzp = this.position.z - rz * HALF_HP * 1.1 - fz * sinG * stride;
    const lg = this.heightAt(lx, lz) + airOff;
    const rg = this.heightAt(rxp, rzp) + airOff;
    this.vFL.set(lx, lg + FOOT_SOLE + Math.max(0, cosG) * lift, lz);
    this.vFR.set(rxp, rg + FOOT_SOLE + Math.max(0, -cosG) * lift, rzp);

    const baseG = Math.min(lg, rg);
    const bob = Math.abs(sinG) * 0.035 * Math.min(1, walkB);
    const pelY = baseG + FOOT_SOLE + LEN_THIGH + LEN_SHIN - 0.06 + bob;
    out[J_PELVIS].set(this.position.x, pelY, this.position.z);
    out[J_L_HP].set(this.position.x + rx * HALF_HP, pelY, this.position.z + rz * HALF_HP);
    out[J_R_HP].set(this.position.x - rx * HALF_HP, pelY, this.position.z - rz * HALF_HP);

    const lean = walkB * 0.08;
    const br = Math.sin(time * 2.2) * 0.008;
    out[J_SPINE].set(this.position.x + fx * lean * 0.5, pelY + 0.22 + br, this.position.z + fz * lean * 0.5);
    out[J_CHEST].set(this.position.x + fx * lean, pelY + 0.48 + br, this.position.z + fz * lean);
    out[J_NECK].set(out[J_CHEST].x, out[J_CHEST].y + 0.10, out[J_CHEST].z);
    out[J_HEAD].set(out[J_NECK].x, out[J_NECK].y + 0.13, out[J_NECK].z);
    out[J_L_SH].set(out[J_CHEST].x + rx * HALF_SH, out[J_CHEST].y - 0.02, out[J_CHEST].z + rz * HALF_SH);
    out[J_R_SH].set(out[J_CHEST].x - rx * HALF_SH, out[J_CHEST].y - 0.02, out[J_CHEST].z - rz * HALF_SH);

    this.vPL.set(fx + rx * 0.15, 0, fz + rz * 0.15).normalize();
    this.vPR.set(fx - rx * 0.15, 0, fz - rz * 0.15).normalize();
    solveTwoBoneIK(out[J_L_HP], this.vFL, LEN_THIGH, LEN_SHIN, this.vPL, out[J_L_KN], out[J_L_FT], this.v1, this.v2);
    solveTwoBoneIK(out[J_R_HP], this.vFR, LEN_THIGH, LEN_SHIN, this.vPR, out[J_R_KN], out[J_R_FT], this.v1, this.v2);

    const aSw = 0.28 * Math.min(1.2, walkB);
    this.vHL.set(out[J_L_SH].x + rx * 0.08 - fx * sinG * aSw, out[J_L_SH].y - 0.46 + Math.abs(sinG) * 0.06, out[J_L_SH].z + rz * 0.08 - fz * sinG * aSw);
    this.vHR.set(out[J_R_SH].x - rx * 0.08 + fx * sinG * aSw, out[J_R_SH].y - 0.46 + Math.abs(sinG) * 0.06, out[J_R_SH].z - rz * 0.08 + fz * sinG * aSw);
    this.vPL.set(-fx + rx * 0.6, -0.3, -fz + rz * 0.6).normalize();
    this.vPR.set(-fx - rx * 0.6, -0.3, -fz - rz * 0.6).normalize();
    solveTwoBoneIK(out[J_L_SH], this.vHL, LEN_UARM, LEN_FARM, this.vPL, out[J_L_EL], out[J_L_HN], this.v1, this.v2);
    solveTwoBoneIK(out[J_R_SH], this.vHR, LEN_UARM, LEN_FARM, this.vPR, out[J_R_EL], out[J_R_HN], this.v1, this.v2);
  }

  private stepRagdoll(dt: number, time: number, collisionWorld?: CollisionWorld): void {
    const sub = RAGDOLL_SUBSTEPS, h = dt / sub, h2 = h * h;
    const needsIkTarget =
      this.activeRagdoll.config.mode !== 'simple' &&
      (this.activeRagdoll.config.mode === 'animated' || this.activeRagdoll.config.animationBlend > 0.001);
    if (needsIkTarget) {
      this.evaluateIK(this.ikJoints, time);
    }
    const ikRef = needsIkTarget ? this.ikJoints : undefined;
    const useSoft = this.activeRagdoll.usesSoftLimits;

    for (let s = 0; s < sub; s++) {
      for (let i = 0; i < J_COUNT; i++) {
        const p = this.joints[i], pv = this.prevJoints[i];
        const vx = (p.x - pv.x) * 0.992, vy = (p.y - pv.y) * 0.992, vz = (p.z - pv.z) * 0.992;
        pv.copy(p);
        p.x += vx;
        p.y += vy - 9.81 * h2;
        p.z += vz;
      }

      // Active ragdoll PD muscle drives (NASA NBP + self-preservation bracing/tuck + optional animation blend)
      this.activeRagdoll.applyMuscleDrives(this.joints, this.prevJoints, h, this.heightAt, ikRef);

      for (let it = 0; it < 8; it++) {
        for (const ln of this.links) {
          const a = this.joints[ln.a], b = this.joints[ln.b];
          const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
          const d = Math.hypot(dx, dy, dz) || 1e-5;
          const f = ((d - ln.len) / d) * ln.stiff * 0.5;
          a.x += dx * f; a.y += dy * f; a.z += dz * f;
          b.x -= dx * f; b.y -= dy * f; b.z -= dz * f;
        }
        if (useSoft) {
          this.activeRagdoll.solveConstraints(this.joints, this.prevJoints, it === 7);
        } else {
          this.applyHinges();
          if (this.activeRagdoll.config.mode !== 'simple' && this.activeRagdoll.config.selfCollision && it === 7) {
            this.activeRagdoll.solveConstraints(this.joints, this.prevJoints, true);
          }
        }
        if (this.pinJoint >= 0) {
          // Puppeteer pin: positional pull toward the target, capped per iteration so a far target drags instead of teleporting.
          const p = this.joints[this.pinJoint];
          const dx = this.pinTarget.x - p.x, dy = this.pinTarget.y - p.y, dz = this.pinTarget.z - p.z;
          const d = Math.hypot(dx, dy, dz);
          if (d > 1e-5) {
            const move = Math.min(d * this.pinStiffness, 0.06);
            p.x += (dx / d) * move;
            p.y += (dy / d) * move;
            p.z += (dz / d) * move;
          }
        }
        let groundedCount = 0;
        for (let i = 0; i < J_COUNT; i++) {
          const p = this.joints[i], pv = this.prevJoints[i];
          const gy = this.heightAt(p.x, p.z) + RAGDOLL_REST_HEIGHT[i];
          if (p.y < gy) {
            p.y = gy;
            if (it === 7) {
              groundedCount++;
              const isGripJoint = i === J_L_FT || i === J_R_FT || i === J_L_HN || i === J_R_HN;
              const slideKeep =
                isGripJoint && this.activeRagdoll.config.mode !== 'limp' && this.activeRagdoll.config.mode !== 'simple'
                  ? 0.52
                  : 0.65;
              const dx = p.x - pv.x;
              const dz = p.z - pv.z;
              // Static friction deadzone: stick to zero horizontal velocity below 0.38 m/s so grounded bodies come to full rest.
              if (dx * dx + dz * dz < (0.38 * h) * (0.38 * h)) {
                pv.x = p.x;
                pv.z = p.z;
              } else {
                pv.x = p.x - dx * slideKeep;
                pv.z = p.z - dz * slideKeep;
              }
            }
          }
          // Collide ragdoll body joints against solid walls, buildings & street props!
          if (collisionWorld && it === 7) {
            const res = collisionWorld.resolveCircle(p.x, p.z, 0.24, undefined, this.resolveScratch);
            if (res.hit) {
              p.x = res.x;
              p.z = res.z;
              pv.x = p.x - (p.x - pv.x) * 0.45;
              pv.z = p.z - (p.z - pv.z) * 0.45;
            }
          }
        }
        // Whole-body grounded sleep: once resting on the ground at low speed, damp residual micro-creep to zero.
        if (it === 7 && groundedCount >= 3) {
          let maxSpdSq = 0;
          for (let i = 0; i < J_COUNT; i++) {
            const dx = this.joints[i].x - this.prevJoints[i].x;
            const dy = this.joints[i].y - this.prevJoints[i].y;
            const dz = this.joints[i].z - this.prevJoints[i].z;
            const s2 = dx * dx + dy * dy + dz * dz;
            if (s2 > maxSpdSq) maxSpdSq = s2;
          }
          const sleepThr = (0.32 * h) * (0.32 * h);
          const hardStopThr = (0.12 * h) * (0.12 * h);
          if (maxSpdSq < hardStopThr) {
            for (let i = 0; i < J_COUNT; i++) this.prevJoints[i].copy(this.joints[i]);
          } else if (maxSpdSq < sleepThr) {
            for (let i = 0; i < J_COUNT; i++) this.prevJoints[i].lerp(this.joints[i], 0.35);
          }
        }
      }
      if (this.pinJoint >= 0) {
        // Damp the held joint's velocity so it settles on the target instead of oscillating around it.
        this.prevJoints[this.pinJoint].lerp(this.joints[this.pinJoint], 0.6);
      }
    }
    this.position.copy(this.joints[J_PELVIS]);
  }

  /** Knee / elbow hinge limits on the ragdoll's particles (see {@link RAGDOLL_HINGES}). */
  private applyHinges(): void {
    const j = this.joints;
    // Torso forward: left shoulder minus right × up the spine.
    const fwd = this.v4.crossVectors(
      this.v1.subVectors(j[J_L_SH], j[J_R_SH]),
      this.v2.subVectors(j[J_CHEST], j[J_PELVIS]),
    );
    if (fwd.lengthSq() < 1e-8) return;
    fwd.normalize();
    for (const hg of RAGDOLL_HINGES) {
      const a = j[hg.a], m = j[hg.m], b = j[hg.b];
      const l1 = hg.a === J_L_HP || hg.a === J_R_HP ? LEN_THIGH : LEN_UARM;
      const l2 = hg.a === J_L_HP || hg.a === J_R_HP ? LEN_SHIN : LEN_FARM;
      // Never straight: pull the ends together past `reach`.
      const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
      const d = Math.hypot(dx, dy, dz) || 1e-5;
      const max = (l1 + l2) * hg.reach;
      if (d > max) {
        const f = ((d - max) / d) * 0.5;
        a.x += dx * f; a.y += dy * f; a.z += dz * f;
        b.x -= dx * f; b.y -= dy * f; b.z -= dz * f;
      }
      // Bend the right way: the middle joint on its side of the end-to-end line.
      const mx = m.x - (a.x + b.x) * 0.5, my = m.y - (a.y + b.y) * 0.5, mz = m.z - (a.z + b.z) * 0.5;
      const off = (mx * fwd.x + my * fwd.y + mz * fwd.z) * hg.side;
      if (off < 0.02) {
        const k = (0.02 - off) * 0.5 * hg.side;
        m.x += fwd.x * k; m.y += fwd.y * k; m.z += fwd.z * k;
      }
    }
  }

  /**
   * Attach a skeletal GLB character (e.g. a `player.glb` rig with Idle/Walk/Run + Combat clips).
   * Keeps the skeletal GLB visible at all times — including during Verlet ragdoll tumbles and
   * upright jumps (never reverts to the procedural mannequin or plays knockdown clips on jump).
   */
  attachSkinnedModel(root: THREE.Object3D | null, clips: readonly THREE.AnimationClip[] = []): void {
    this.restoreClipRotations();
    this.clipRotations.clear();
    if (this.skinnedRoot) {
      this.dismount();
      this.skinnedRoot.removeFromParent();
    }
    this.posedBy = null;
    this.mixer?.stopAllAction();
    this.mixer = null;
    this.actions = {};
    this.upperActions = {};
    this.activeClip = '';
    this.activeAimClip = null;
    this.aimWeight = 0;
    this.oneShotAction = null;
    this.oneShotTimer = 0;
    this.handMountCache = null;
    this.skinnedRoot = root;
    // Detach the procedural capsule mannequin while a GLB character is attached so shader prewarm doesn't compile it.
    if (root) this.group.remove(this.limbsMesh, this.jointsMesh, this.torsoMesh, this.headGroup);
    else this.group.add(this.limbsMesh, this.jointsMesh, this.torsoMesh, this.headGroup);
    this.humanoid = null;
    this.humanoidAxis.clear();
    this.ragdollLocal.clear();
    this.humanoidRestPos.clear();
    this.humanoidRestQuat.clear();
    if (root && isHumanoidRig(root)) {
      const map = new Map<HumanoidBone, THREE.Object3D>();
      root.traverse((o) => {
        if (o.name in HUMANOID_CLEARANCE || o.name === 'root') {
          const bn = o.name as HumanoidBone;
          map.set(bn, o);
          this.clipRotations.set(o, o.quaternion.clone());
          this.humanoidRestPos.set(bn, o.position.clone());
          this.humanoidRestQuat.set(bn, o.quaternion.clone());
        }
      });
      this.humanoid = map;
      for (const seg of HUMANOID_RAGDOLL) {
        const child = map.get(seg.restChild);
        if (child) this.humanoidAxis.set(seg.bone, child.position.clone().normalize());
      }
      const hips = map.get('hips');
      const rootBone = map.get('root');
      this.humanoidHipY = (hips?.position.y ?? 0.9) + (rootBone?.position.y ?? 0);
    }

    if (root) {
      this.group.add(root);
      if (clips.length > 0) {
        this.mixer = new THREE.AnimationMixer(root);
        const UPPER_BONES = new Set(['armr', 'arml', ...HUMANOID_UPPER_BONES.map((b) => b.toLowerCase())]);
        const UPPER_CLIPS = new Set([
          'aim', 'aimboth', 'aimrocket',
          'shoot', 'shootboth', 'shootrocket',
          'punch', 'punch2', 'uppercut', 'throw',
        ]);
        for (const clip of clips) {
          const key = clip.name.toLowerCase();
          this.actions[key] = this.mixer.clipAction(clip);
          if (UPPER_CLIPS.has(key)) {
            const upperTracks = clip.tracks.filter((tr) => {
              const bone = tr.name.replace(/\.(position|quaternion|scale)$/, '').replace(/\./g, '').toLowerCase();
              return UPPER_BONES.has(bone);
            });
            if (upperTracks.length > 0) {
              const upperClip = new THREE.AnimationClip(`${clip.name}_upper`, clip.duration, upperTracks);
              this.upperActions[key] = this.mixer.clipAction(upperClip);
            }
          }
        }
        const idle = this.actions['idle'] ?? Object.values(this.actions)[0];
        if (idle) {
          idle.play();
          this.activeClip = idle.getClip().name.toLowerCase();
        }
      }
    }
    this.syncVisuals(0);
    this.snapNext = true;
    this.commitVisualPose();
  }

  /** Is the skinned model sitting on a vehicle (`mount`)? */
  get mounted(): boolean {
    return this.mountParent !== null;
  }

  /**
   * Ride a vehicle (a bike, a quad, a snowmobile): the skinned model sits on `parent` (the vehicle's model root, so
   * it leans and tips with it) with its root at local (x, y, z) (the seat, less the `Ride` clip's hip height:
   * `RIDE_HIP`), facing the vehicle's way, playing its `Ride` clip and casting no shadow (as the original's riders).
   * Shown (`visible`, e.g. not from a first-person camera) whatever `group` is. Call again each step to move the
   * seat; `dismount` puts it back. False without a skinned model.
   */
  mount(parent: THREE.Object3D, x: number, y: number, z: number, visible = true): boolean {
    const root = this.skinnedRoot;
    if (!root) return false;
    this.unpose();
    if (this.mountParent !== parent) {
      if (!this.mountParent) {
        this.mountShadows.clear();
        root.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) {
            this.mountShadows.set(o, o.castShadow);
            o.castShadow = false;
          }
        });
      }
      this.restoreClipRotations();
      parent.add(root);
      this.mountParent = parent;
      this.ragdoll = false;
      this.recoveryT = 1;
      if (this.activeAimClip && this.upperActions[this.activeAimClip]) this.upperActions[this.activeAimClip].setEffectiveWeight(0);
      this.playClip('ride', 0.15);
    }
    root.position.set(x, y, z);
    root.quaternion.identity();
    root.visible = visible;
    return true;
  }

  /** Off the vehicle: the skinned model goes back to the character (stood at `position`, facing `yaw`). */
  dismount(): void {
    const root = this.skinnedRoot;
    this.unpose();
    if (!this.mountParent || !root) {
      this.mountParent = null;
      return;
    }
    this.mountParent = null;
    this.group.add(root);
    for (const [o, cast] of this.mountShadows) o.castShadow = cast;
    this.mountShadows.clear();
    root.position.copy(this.position);
    root.quaternion.setFromAxisAngle(this.upAxis, this.yaw);
    this.snapNext = true;
  }

  /**
   * Show the skinned model as `rig` stands in the world, not as its clips have it: a `HumanoidPuppet`'s rig, for hands
   * and feet on things that move (climbing into a boat). Call it every rendered frame after `interpolate`; the next
   * `update` gives the body back to the clips. Changes nothing but the picture. False without a humanoid model, and
   * while it tumbles.
   */
  poseAs(rig: THREE.Object3D): boolean {
    const root = this.skinnedRoot;
    if (!root?.parent || !this.humanoid || this.ragdoll) return false;
    if (!this.posed.length) for (const o of [root, ...this.humanoid.values()]) this.posed.push({ o, at: o.position.clone(), turn: o.quaternion.clone() });
    if (this.posedBy !== rig) {
      this.posedBy = rig;
      this.posedFrom.length = 0;
      for (const [name, bone] of this.humanoid) {
        const from = rig.name === name ? rig : rig.getObjectByName(name);
        if (from && from !== rig && bone !== root) this.posedFrom.push([bone, from]);
      }
    }
    for (const [bone, from] of this.posedFrom) {
      bone.position.copy(from.position);
      bone.quaternion.copy(from.quaternion);
    }
    root.parent.updateWorldMatrix(true, false);
    this.rotM.copy(root.parent.matrixWorld).invert().multiply(this.poseM.compose(rig.position, rig.quaternion, root.scale));
    this.rotM.decompose(root.position, root.quaternion, this.poseScale);
    return true;
  }
  private readonly posed: { o: THREE.Object3D; at: THREE.Vector3; turn: THREE.Quaternion }[] = [];
  private readonly posedFrom: [THREE.Object3D, THREE.Object3D][] = [];
  private posedBy: THREE.Object3D | null = null;
  private readonly poseM = new THREE.Matrix4();
  private readonly poseScale = new THREE.Vector3();
  /** The bones as the clips left them: the mixer doesn't write again what it thinks hasn't changed. */
  private unpose(): void {
    for (const p of this.posed) {
      p.o.position.copy(p.at);
      p.o.quaternion.copy(p.turn);
    }
    this.posed.length = 0;
  }

  /** Set or clear an upper-body aim stance (`'aim' | 'aimboth' | 'aimrocket' | null`) that layers over Walk/Run. */
  setAimClip(name: string | null): void {
    const nextKey = name ? name.toLowerCase() : null;
    if (nextKey === this.activeAimClip) return;
    if (this.activeAimClip && this.upperActions[this.activeAimClip]) {
      this.upperActions[this.activeAimClip].stop();
    }
    this.activeAimClip = nextKey;
    if (nextKey && this.upperActions[nextKey]) {
      const act = this.upperActions[nextKey];
      act.reset().setLoop(THREE.LoopRepeat, Infinity).play();
      act.setEffectiveWeight(this.aimWeight * 12);
    }
  }

  /** Play an upper-body combat one-shot (`'shoot' | 'shootboth' | 'shootrocket' | 'punch' | 'punch2' | 'uppercut' | 'throw'`). */
  playActionClip(name: string, speed = 1.15): void {
    const key = name.toLowerCase();
    const act = this.upperActions[key] ?? this.actions[key];
    if (!act) return;
    if (this.oneShotAction && this.oneShotAction !== act) {
      this.oneShotAction.stop();
    }
    act.reset();
    act.setLoop(THREE.LoopOnce, 1);
    act.clampWhenFinished = false;
    act.timeScale = speed;
    act.setEffectiveWeight(18);
    act.play();
    this.oneShotAction = act;
    this.oneShotTimer = act.getClip().duration / Math.max(0.2, speed);
  }

  /** Find the right-hand bone & local grip point/orientation on the attached GLB for holding weapons. */
  getHandMount(): { bone: THREE.Object3D; localPos: THREE.Vector3; gripQuat: THREE.Quaternion } | null {
    if (!this.skinnedRoot) return null;
    if (this.handMountCache) return this.handMountCache;
    // Humanoid rig: the right hand's grip node (held item's origin, +Z barrel, +Y top) in the hand's frame.
    const grip = this.skinnedRoot.getObjectByName(HUMANOID_GRIP_R);
    if (grip?.parent) {
      this.handMountCache = { bone: grip.parent, localPos: grip.position.clone(), gripQuat: grip.quaternion.clone() };
      return this.handMountCache;
    }
    let armR: THREE.Object3D | null = null;
    let handMesh: THREE.Mesh | null = null;
    this.skinnedRoot.traverse((o) => {
      const n = o.name.replace(/\./g, '').toLowerCase();
      if (!armR && (n === 'armr' || n === 'rightarm' || n === 'handr')) armR = o;
      if (!handMesh && (o as THREE.Mesh).isMesh && /hand\.?r$/i.test(o.name)) {
        handMesh = o as THREE.Mesh;
      }
    });
    if (!armR) return null;
    const localPos = new THREE.Vector3(-0.031, 0.581, 0.001);
    if (handMesh) {
      const hm = handMesh as THREE.Mesh;
      if (hm.position.lengthSq() > 1e-4) {
        localPos.copy(hm.position);
      }
    }
    // In the supported character rig, armR rests at Rx(180°) with +Y down the arm to the fist; when raised to aim (Rx(+90°)),
    // Rx(-90°) aligns weapon +Z (barrel) along armR +Y (straight forward) and weapon +Y (top) along armR -Z (straight up)!
    const gripQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI * 0.5);
    this.handMountCache = { bone: armR, localPos, gripQuat };
    return this.handMountCache;
  }

  private playClip(name: string, fadeSec = 0.16, timeScale = 1): void {
    const key = name.toLowerCase();
    const next = this.actions[key];
    if (!next) return;
    next.timeScale = timeScale;
    if (this.activeClip === key) return;
    const prev = this.actions[this.activeClip];
    next.reset().setEffectiveWeight(1).play();
    if (prev) prev.crossFadeTo(next, fadeSec, false);
    this.activeClip = key;
  }

  // Three's mixer skips writes for tracks whose values haven't changed (e.g. idle knees).
  // Restore its exact last output before advancing it, so manual edits cannot become the next
  // blend target. Hold the same snapshot throughout a tumble because the mixer is paused.
  private saveClipRotations(): void {
    if (this.overlayActive) return;
    for (const [bone, q] of this.clipRotations) q.copy(bone.quaternion);
    this.overlayActive = true;
  }

  private restoreClipRotations(): void {
    this.unpose();
    if (!this.overlayActive) return;
    for (const [bone, q] of this.clipRotations) bone.quaternion.copy(q);
    this.overlayActive = false;
  }

  private syncVisuals(dt = 0): void {
    const hasSkinned = this.skinnedRoot !== null;
    // Never expose the procedural capsule/sphere mannequin when a GLB character is attached!
    this.limbsMesh.visible = !hasSkinned;
    this.jointsMesh.visible = !hasSkinned;
    this.torsoMesh.visible = !hasSkinned;
    this.headGroup.visible = !hasSkinned;

    if (this.skinnedRoot) {
      this.skinnedRoot.visible = true;
      if (this.ragdoll) {
        // Drive the GLB character's full 3D tumbling pose directly from the 17-particle Verlet ragdoll!
        this.v2.subVectors(this.joints[J_CHEST], this.joints[J_PELVIS]);
        if (this.v2.lengthSq() < 1e-6) this.v2.set(0, 1, 0);
        else this.v2.normalize(); // +Y (torso up)
        this.v3.subVectors(this.joints[J_L_SH], this.joints[J_R_SH]);
        if (this.v3.lengthSq() < 1e-6) this.v3.set(1, 0, 0);
        else this.v3.normalize(); // +X (character left)
        this.v4.crossVectors(this.v3, this.v2); // X x Y = +Z (character forward)
        if (this.v4.lengthSq() < 1e-6) this.v4.set(0, 0, 1);
        else this.v4.normalize();
        this.v3.crossVectors(this.v2, this.v4).normalize(); // Y x Z = +X
        this.rotM.makeBasis(this.v3, this.v2, this.v4);
        this.ragLastQuat.setFromRotationMatrix(this.rotM);

        // Align GLB pelvis (local y ≈ 0.90) onto the Verlet pelvis particle so tumble pivots around center of mass
        this.v1.set(0, this.humanoid ? this.humanoidHipY : 0.90, 0).applyQuaternion(this.ragLastQuat);
        this.ragLastPos.subVectors(this.joints[J_PELVIS], this.v1);
        if (this.humanoid) {
          // Every limb follows its particles: knees, elbows, spine and neck bend as the ragdoll does.
          this.skinnedRoot.position.copy(this.ragLastPos);
          this.skinnedRoot.quaternion.copy(this.ragLastQuat);
          this.saveClipRotations();
          this.poseHumanoidFromRagdoll();
          return;
        }
        // v6.6.1: one rigid body, so keep every part of it above the ground under it (the soles, knees, back,
        // shoulders and head): lying flat it rests on the road, never half sunk into it.
        let lift = 0;
        for (const [px, py, pz] of SKIN_FIT_POINTS) {
          this.v1.set(px, py, pz).applyQuaternion(this.ragLastQuat).add(this.ragLastPos);
          const under = this.heightAt(this.v1.x, this.v1.z) + 0.015 - this.v1.y;
          if (under > lift) lift = under;
        }
        this.ragLastPos.y += lift;

        this.skinnedRoot.position.copy(this.ragLastPos);
        this.skinnedRoot.quaternion.copy(this.ragLastQuat);

        // Pause upper-body aiming while ragdolled and hold limp stagger/idle pose (no double-rotation from Fall clip!)
        if (this.activeAimClip && this.upperActions[this.activeAimClip]) {
          this.upperActions[this.activeAimClip].setEffectiveWeight(0);
        }
        if (this.mixer && dt > 0) {
          if (this.actions['stagger']) this.playClip('stagger', 0.08, 0.25);
          else if (this.actions['idle']) this.playClip('idle', 0.12, 0.5);
          this.mixer.update(dt);
        }
        return;
      }

      // Upright locomotion, athletic jump (NEVER plays knockdown `fall` clip!), or smooth ragdoll stand-up recovery
      this.uprightQuat.setFromAxisAngle(this.upAxis, this.yaw);
      if (!this.grounded) {
        // Subtle athletic upright pitch while jumping
        const jumpPitch = THREE.MathUtils.clamp(-this.velY * 0.018, -0.10, 0.12);
        this.quat.setFromAxisAngle(this.v1.set(1, 0, 0), jumpPitch);
        this.uprightQuat.multiply(this.quat);
      }

      if (this.recoveryT < 1) {
        const u = 1 - Math.pow(1 - this.recoveryT, 3);
        this.skinnedRoot.position.lerpVectors(this.ragStartPos, this.position, u);
        this.skinnedRoot.quaternion.slerpQuaternions(this.ragStartQuat, this.uprightQuat, u);
      } else {
        this.skinnedRoot.position.copy(this.position);
        this.skinnedRoot.quaternion.copy(this.uprightQuat);
      }

      this.restoreClipRotations();
      if (this.mixer && dt > 0) {
        if (this.recoveryT < 0.82 && this.actions['getupfast']) {
          // Let GetUpFast finish cleanly
        } else if (this.poseClip && this.actions[this.poseClip.toLowerCase()]) {
          this.playClip(this.poseClip, 0.2, 1.0);
        } else if (!this.grounded) {
          if (this.actions['jump']) {
            this.playClip('jump', 0.08, 1.0);
          } else if (this.speed > 1.0 && this.actions['run']) {
            // Upright mid-air athletic stride — never plays knockdown `fall`!
            this.playClip('run', 0.10, 0.42);
          } else if (this.actions['idle']) {
            this.playClip('idle', 0.10, 0.75);
          }
        } else if (this.speed > 4.6 && this.actions['run']) {
          this.playClip('run', 0.16, THREE.MathUtils.clamp(this.speed / 5.5, 0.85, 1.45));
        } else if (this.speed > 0.35 && this.actions['walk']) {
          this.playClip('walk', 0.16, THREE.MathUtils.clamp(this.speed / 1.9, 0.75, 1.8));
        } else if (this.actions['idle']) {
          this.playClip('idle', 0.2, 1.0);
        }

        // Smoothly fade upper-body Aim stance & expire one-shot combat clips
        const targetAim = this.activeAimClip ? 1 : 0;
        this.aimWeight += (targetAim - this.aimWeight) * Math.min(1, dt * 12);
        if (this.activeAimClip && this.upperActions[this.activeAimClip]) {
          this.upperActions[this.activeAimClip].setEffectiveWeight(this.aimWeight * 12);
        }
        if (this.oneShotTimer > 0) {
          this.oneShotTimer -= dt;
          if (this.oneShotTimer <= 0 && this.oneShotAction) {
            this.oneShotAction.stop();
            this.oneShotAction = null;
          }
        }
        this.mixer.update(dt);
      }
      if (this.humanoid && this.recoveryT < 1 && this.ragdollLocal.size) {
        this.saveClipRotations();
        // Stand-up: the limbs ease out of the pose they lay in into the clip's.
        const u = 1 - Math.pow(1 - this.recoveryT, 3);
        for (const [name, bone] of this.humanoid) {
          const from = this.ragdollLocal.get(name);
          if (from) bone.quaternion.slerpQuaternions(from, this.quat.copy(bone.quaternion), u);
        }
      }
      return;
    }
    this.drawProcedural(this.joints, this.yaw);
  }

  /**
   * Humanoid model on the ragdoll: the root carries the torso's frame (pelvis on its particle), then every bone in
   * {@link HUMANOID_RAGDOLL} is aimed down its particle segment (shortest turn from its rest, so no spurious twist);
   * the head, hands and feet keep their rest angle to their parent. Finally the whole body is lifted so no joint is in
   * the ground (each with its thickness): lying flat it rests on the road.
   */
  private poseHumanoidFromRagdoll(): void {
    const map = this.humanoid;
    const root = this.skinnedRoot;
    if (!map || !root) return;
    for (const [name, bone] of map) if (name !== 'root') bone.quaternion.identity();
    root.updateMatrixWorld(true);
    for (const seg of HUMANOID_RAGDOLL) {
      const bone = map.get(seg.bone);
      const axis = this.humanoidAxis.get(seg.bone);
      if (!bone || !axis) continue;
      this.v1.subVectors(this.joints[seg.to], this.joints[seg.from]);
      if (this.v1.lengthSq() < 1e-8) continue;
      aimBone(bone, axis, this.v1);
      // Apply anatomical roll/twist about the bone axis from `seg.side` (left - right) for hips, spine & chest
      if (seg.side) {
        this.v2.subVectors(this.joints[seg.side[0]], this.joints[seg.side[1]]);
        if (this.v2.lengthSq() > 1e-6) {
          this.v1.normalize(); // world bone axis
          this.v2.addScaledVector(this.v1, -this.v2.dot(this.v1));
          if (this.v2.lengthSq() > 1e-6) {
            this.v2.normalize(); // desired world +X perpendicular to bone axis
            bone.getWorldQuaternion(this.quat2);
            this.v3.set(1, 0, 0).applyQuaternion(this.quat2);
            this.v3.addScaledVector(this.v1, -this.v3.dot(this.v1));
            if (this.v3.lengthSq() > 1e-6) {
              this.v3.normalize();
              const sinT = this.v4.crossVectors(this.v3, this.v2).dot(this.v1);
              const cosT = THREE.MathUtils.clamp(this.v3.dot(this.v2), -1, 1);
              const twist = THREE.MathUtils.clamp(Math.atan2(sinT, cosT), -0.65, 0.65);
              if (Math.abs(twist) > 1e-4) {
                this.quat3.setFromAxisAngle(this.v1, twist);
                this.quat2.premultiply(this.quat3);
                const parentQ = bone.parent ? bone.parent.getWorldQuaternion(this.quat) : this.quat.identity();
                bone.quaternion.copy(parentQ.invert().multiply(this.quat2));
                bone.updateMatrixWorld(true);
              }
            }
          }
        }
      }
    }

    // Drive anatomical twist & reaction angles on terminal bones: head, handL/R, footL/R
    const tel = this.activeRagdoll.getTelemetry();
    const isSimple = tel.mode === 'simple';
    const vel = this.activeRagdoll.getPelvisVelocity(this.v4);
    const torsoRight = this.v3.subVectors(this.joints[J_L_SH], this.joints[J_R_SH]);
    if (torsoRight.lengthSq() > 1e-6) torsoRight.normalize();
    else torsoRight.set(1, 0, 0);

    const head = map.get('head');
    if (head && !isSimple) {
      const latVel = vel.dot(torsoRight);
      const tuckPitch = tel.headTuckWeight * 0.48 + (tel.mode !== 'limp' ? 0.08 * tel.muscleTone : 0.14);
      const headYaw = THREE.MathUtils.clamp(-latVel * 0.055, -0.32, 0.32);
      const headRoll = THREE.MathUtils.clamp(latVel * 0.032, -0.22, 0.22);
      head.quaternion.setFromEuler(this.euler.set(tuckPitch, headYaw, headRoll, 'ZYX'));
      head.updateMatrixWorld(true);
    }

    // Hands: pronation/supination twist from elbow-bend plane + wrist dorsiflexion when bracing a fall
    const handPairs: readonly [HumanoidBone, number, number, number, 1 | -1][] = [
      ['handL', J_L_SH, J_L_EL, J_L_HN, 1],
      ['handR', J_R_SH, J_R_EL, J_R_HN, -1],
    ];
    for (const [handName, shIdx, elIdx, hnIdx, sign] of handPairs) {
      const hand = map.get(handName);
      if (!hand || isSimple) continue;
      this.v1.subVectors(this.joints[elIdx], this.joints[shIdx]);
      this.v2.subVectors(this.joints[hnIdx], this.joints[elIdx]);
      const bendCross = this.v1.cross(this.v2);
      const bendMag = THREE.MathUtils.clamp(bendCross.length() * 6.0, 0, 1);
      // Pronate palms slightly inward/downward when elbow bends or bracing
      const pronation = sign * (0.26 * bendMag + 0.34 * tel.braceWeight);
      // Dorsiflex wrists backward (-X) when bracing toward ground, or gentle relaxed droop (+X) otherwise
      const wristPitch = -0.82 * tel.braceWeight + 0.16 * (1 - tel.braceWeight);
      const wristDev = sign * (0.12 * tel.braceWeight - 0.06 * tel.airborneWeight);
      hand.quaternion.setFromEuler(this.euler.set(wristPitch, pronation, wristDev, 'ZYX'));
      hand.updateMatrixWorld(true);
    }

    // Feet: ankle plantarflexion in air, slight NBP inward toe-relax, and ground-plane relaxation when near terrain
    const footPairs: readonly [HumanoidBone, number, number, number, 1 | -1][] = [
      ['footL', J_L_HP, J_L_KN, J_L_FT, 1],
      ['footR', J_R_HP, J_R_KN, J_R_FT, -1],
    ];
    for (const [footName, hpIdx, knIdx, ftIdx, sign] of footPairs) {
      const foot = map.get(footName);
      if (!foot || isSimple) continue;
      const ftPos = this.joints[ftIdx];
      const clearance = ftPos.y - this.heightAt(ftPos.x, ftPos.z);
      const onGround = THREE.MathUtils.clamp(1 - clearance / 0.18, 0, 1);
      // Knee bend plane indicates natural outward/inward ankle splay
      this.v1.subVectors(this.joints[knIdx], this.joints[hpIdx]);
      this.v2.subVectors(ftPos, this.joints[knIdx]);
      const legSplay = THREE.MathUtils.clamp(this.v1.cross(this.v2).length() * 2.5, 0, 1);
      // Plantarflex (+X) when airborne/limp; relax flatter when touching ground
      const anklePitch = (0.38 * tel.airborneWeight + 0.16 * (1 - onGround)) - 0.14 * onGround;
      const ankleTwist = -sign * (0.14 * tel.muscleTone + 0.12 * legSplay * (1 - onGround));
      const ankleRoll = sign * (0.12 * onGround + 0.06 * (1 - tel.muscleTone));
      foot.quaternion.setFromEuler(this.euler.set(anklePitch, ankleTwist, ankleRoll, 'ZYX'));
      foot.updateMatrixWorld(true);
    }

    let lift = 0;
    for (const [name, bone] of map) {
      const r = HUMANOID_CLEARANCE[name];
      if (r === undefined) continue;
      bone.getWorldPosition(this.v1);
      const under = this.heightAt(this.v1.x, this.v1.z) + r - this.v1.y;
      if (under > lift) lift = under;
    }
    // The head's crown and the toes stick out past their joints.
    if (head) {
      this.v1.set(0, 0.1, 0.02).applyMatrix4(head.matrixWorld);
      lift = Math.max(lift, this.heightAt(this.v1.x, this.v1.z) + 0.1 - this.v1.y);
    }
    for (const foot of ['footL', 'footR'] as const) {
      const f = map.get(foot);
      if (!f) continue;
      this.v1.set(0, -0.05, 0.16).applyMatrix4(f.matrixWorld);
      lift = Math.max(lift, this.heightAt(this.v1.x, this.v1.z) + 0.025 - this.v1.y);
    }
    if (lift > 0) {
      this.ragLastPos.y += lift;
      root.position.y += lift;
      root.updateMatrixWorld(true);
    }
  }

  /** Write the procedural mannequin's instance matrices / torso / head from a joint set (sim or interpolated). */
  private drawProcedural(joints: readonly THREE.Vector3[], yaw: number): void {
    for (let i = 0; i < this.LIMBS.length; i++) {
      const [ia, ib, r] = this.LIMBS[i];
      const a = joints[ia], b = joints[ib];
      this.v1.subVectors(b, a);
      const len = this.v1.length();
      this.v2.addVectors(a, b).multiplyScalar(0.5);
      if (len > 1e-4) this.quat.setFromUnitVectors(this.upAxis, this.v1.multiplyScalar(1 / len));
      else this.quat.identity();
      this.scl.set(r, Math.max(0.02, len / 2.75), r);
      this.mtx.compose(this.v2, this.quat, this.scl);
      this.limbsMesh.setMatrixAt(i, this.mtx);
    }
    this.limbsMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < this.J_DRAWS.length; i++) {
      const [ji, r] = this.J_DRAWS[i];
      if (!this.ragdoll && (ji === J_L_FT || ji === J_R_FT)) {
        this.quat.setFromAxisAngle(this.upAxis, yaw);
        this.scl.set(r * 1.05, r * 0.82, r * 1.85);
        this.v1.copy(joints[ji]);
        this.v1.x += Math.sin(yaw) * 0.04;
        this.v1.z += Math.cos(yaw) * 0.04;
        this.mtx.compose(this.v1, this.quat, this.scl);
      } else {
        this.quat.identity();
        this.scl.setScalar(r);
        this.mtx.compose(joints[ji], this.quat, this.scl);
      }
      this.jointsMesh.setMatrixAt(i, this.mtx);
    }
    this.jointsMesh.instanceMatrix.needsUpdate = true;

    this.v1.addVectors(joints[J_PELVIS], joints[J_CHEST]).multiplyScalar(0.5);
    this.v2.subVectors(joints[J_CHEST], joints[J_PELVIS]).normalize();
    this.v3.subVectors(joints[J_L_SH], joints[J_R_SH]).normalize();
    this.v4.crossVectors(this.v2, this.v3).normalize();
    this.v3.crossVectors(this.v4, this.v2).normalize();
    this.rotM.makeBasis(this.v3, this.v2, this.v4);
    this.torsoMesh.position.copy(this.v1);
    this.torsoMesh.quaternion.setFromRotationMatrix(this.rotM);

    this.headGroup.position.copy(joints[J_HEAD]);
    if (this.ragdoll) {
      this.headGroup.quaternion.setFromRotationMatrix(this.rotM);
    } else {
      this.headGroup.quaternion.setFromAxisAngle(this.upAxis, yaw);
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.limbsMesh.geometry.dispose();
    this.jointsMesh.geometry.dispose();
    this.torsoMesh.geometry.dispose();
  }
}
