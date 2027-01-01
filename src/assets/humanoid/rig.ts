/**
 * Humanoid rig (`src/assets/humanoid/rig.ts`): the engine's standard person skeleton.
 *
 * 18 bones, every one at rest with an identity rotation (bone frames = model frame: +Y up, +Z the way the person
 * faces, +X their left), so a pose is just rotations in model axes: about X a hanging limb swings back (negative:
 * forward) and an upright bone tips forward; about Y the body turns left; about Z an upright bone leans to the
 * person's right and a hanging left limb lifts out to the side.
 *
 * ```
 * root ─ hips ─┬─ spine ─ chest ─┬─ neck ─ head
 *              │                 ├─ upperArmL ─ lowerArmL ─ handL (─ gripL)
 *              │                 └─ upperArmR ─ lowerArmR ─ handR (─ gripR)
 *              ├─ thighL ─ shinL ─ footL
 *              └─ thighR ─ shinR ─ footR
 * ```
 *
 * The joints line up with the 17-particle ragdoll (`CharacterActor`; pelvis, spine, chest, neck, head, shoulders,
 * elbows, hands, hips, knees, feet — the same set the active-ragdoll controller drives), see {@link HUMANOID_RAGDOLL}.
 * `gripR` / `gripL` are not bones but attachment frames in the hands: a held item's origin and axes (+Z barrel /
 * blade, +Y its top) when the hand holds it.
 */
import * as THREE from 'three';

export const HUMANOID_BONES = [
  'root',
  'hips',
  'spine',
  'chest',
  'neck',
  'head',
  'upperArmL',
  'lowerArmL',
  'handL',
  'upperArmR',
  'lowerArmR',
  'handR',
  'thighL',
  'shinL',
  'footL',
  'thighR',
  'shinR',
  'footR',
] as const;

export type HumanoidBone = (typeof HUMANOID_BONES)[number];

export const HUMANOID_PARENT: Readonly<Record<HumanoidBone, HumanoidBone | null>> = {
  root: null,
  hips: 'root',
  spine: 'hips',
  chest: 'spine',
  neck: 'chest',
  head: 'neck',
  upperArmL: 'chest',
  lowerArmL: 'upperArmL',
  handL: 'lowerArmL',
  upperArmR: 'chest',
  lowerArmR: 'upperArmR',
  handR: 'lowerArmR',
  thighL: 'hips',
  shinL: 'thighL',
  footL: 'shinL',
  thighR: 'hips',
  shinR: 'thighR',
  footR: 'shinR',
};

/** Bones an upper-body layer (aim, shoot, punch, throw) drives over the legs' locomotion. */
export const HUMANOID_UPPER_BONES: readonly HumanoidBone[] = [
  'chest',
  'neck',
  'head',
  'upperArmL',
  'lowerArmL',
  'handL',
  'upperArmR',
  'lowerArmR',
  'handR',
];

/** Attachment frames (children of the hands): a held item's origin, +Z its barrel, +Y its top. */
export const HUMANOID_GRIP_R = 'gripR';
export const HUMANOID_GRIP_L = 'gripL';

/** Body proportions: `height` scales the skeleton, the rest scale widths (all default 1). */
export interface HumanoidProportions {
  height?: number;
  /** Shoulder / torso width. */
  shoulders?: number;
  /** Torso depth. */
  depth?: number;
  /** Limb thickness. */
  limbs?: number;
  /** Hip width (on top of `shoulders`). */
  hips?: number;
}

/** Resolved proportions, joint offsets and segment lengths (m) for one body. */
export interface HumanoidDims {
  readonly h: number;
  readonly sw: number;
  readonly dp: number;
  readonly lw: number;
  readonly hw: number;
  /** Hips bone height above the feet at rest. */
  readonly hipY: number;
  /** Each bone's rest offset from its parent (model axes). */
  readonly offsets: Readonly<Record<HumanoidBone, THREE.Vector3>>;
  readonly upperArm: number;
  readonly lowerArm: number;
  readonly hand: number;
  readonly thigh: number;
  readonly shin: number;
  /** Ankle height (= the foot bone above the sole). */
  readonly ankle: number;
  /** Grip point and axes in the right hand's frame. */
  readonly grip: { readonly position: THREE.Vector3; readonly quaternion: THREE.Quaternion };
}

/** Joint layout of a 1.77 m person (`height` 1); see {@link humanoidDims}. */
export function humanoidDims(p: HumanoidProportions = {}): HumanoidDims {
  const h = p.height ?? 1;
  const sw = p.shoulders ?? 1;
  const dp = p.depth ?? 1;
  const lw = p.limbs ?? 1;
  const hw = p.hips ?? 1;
  const hipY = 0.92 * h;
  const shoulderX = 0.165 * sw + 0.035 * lw;
  const hipX = 0.088 * Math.sqrt(sw) * hw;
  const upperArm = 0.285 * h;
  const lowerArm = 0.25 * h;
  const thigh = 0.405 * h;
  const shin = 0.41 * h;
  const ankle = 0.075 * h;
  const o = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const offsets: Record<HumanoidBone, THREE.Vector3> = {
    root: o(0, 0, 0),
    hips: o(0, hipY, 0),
    spine: o(0, 0.1 * h, 0),
    chest: o(0, 0.2 * h, -0.005),
    neck: o(0, 0.24 * h, -0.01),
    head: o(0, 0.085 * h, 0.012),
    upperArmL: o(shoulderX, 0.18 * h, -0.005),
    lowerArmL: o(0.018, -upperArm, 0),
    handL: o(0.006, -lowerArm, 0.004),
    upperArmR: o(-shoulderX, 0.18 * h, -0.005),
    lowerArmR: o(-0.018, -upperArm, 0),
    handR: o(-0.006, -lowerArm, 0.004),
    thighL: o(hipX, -0.03 * h, 0),
    shinL: o(0, -thigh, 0.004),
    footL: o(0, -shin, -0.006),
    thighR: o(-hipX, -0.03 * h, 0),
    shinR: o(0, -thigh, 0.004),
    footR: o(0, -shin, -0.006),
  };
  // Grip: in the fist, a little in from the knuckles; barrel along the fingers (-Y at rest), top toward the thumb (+Z).
  const grip = {
    position: new THREE.Vector3(0.004, -0.075 * h, 0.012),
    quaternion: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2),
  };
  return { h, sw, dp, lw, hw, hipY, offsets, upperArm, lowerArm, hand: 0.17 * h, thigh, shin, ankle, grip };
}

import { attachHumanoidHelpers, type HumanoidHelperRig } from './helpers';

export interface HumanoidRig {
  readonly root: THREE.Object3D;
  readonly bones: Readonly<Record<HumanoidBone, THREE.Object3D>>;
  readonly gripR: THREE.Object3D;
  readonly gripL: THREE.Object3D;
  /** Optional 26 derived helper joints (only created when `options.helpers === true`). */
  readonly helpers?: HumanoidHelperRig;
}

export interface BuildHumanoidRigOptions {
  /** Opt-in procedural twist/bulge/follow helper joints (default: `false`). */
  helpers?: boolean;
}

/** Build the bone hierarchy (plain `Object3D`s named as {@link HUMANOID_BONES}) at rest. */
export function buildHumanoidRig(
  dims: HumanoidDims,
  BoneType: new () => THREE.Object3D = THREE.Bone,
  options?: BuildHumanoidRigOptions,
): HumanoidRig {
  const bones = {} as Record<HumanoidBone, THREE.Object3D>;
  for (const name of HUMANOID_BONES) {
    const b = new BoneType();
    b.name = name;
    b.position.copy(dims.offsets[name]);
    bones[name] = b;
    const parent = HUMANOID_PARENT[name];
    if (parent) bones[parent].add(b);
  }
  const gripR = new THREE.Object3D();
  gripR.name = HUMANOID_GRIP_R;
  gripR.position.copy(dims.grip.position);
  gripR.quaternion.copy(dims.grip.quaternion);
  bones.handR.add(gripR);
  const gripL = new THREE.Object3D();
  gripL.name = HUMANOID_GRIP_L;
  gripL.position.set(-dims.grip.position.x, dims.grip.position.y, dims.grip.position.z);
  gripL.quaternion.copy(dims.grip.quaternion);
  bones.handL.add(gripL);
  bones.root.updateMatrixWorld(true);
  const helpers = options?.helpers ? attachHumanoidHelpers(bones.root, dims, BoneType) : undefined;
  return helpers ? { root: bones.root, bones, gripR, gripL, helpers } : { root: bones.root, bones, gripR, gripL };
}

/** True when `root` holds the standard humanoid bones (by name). */
export function isHumanoidRig(root: THREE.Object3D): boolean {
  return !!(root.getObjectByName('thighL') && root.getObjectByName('lowerArmR') && root.getObjectByName('handR'));
}

/** Ragdoll particle indices (the 17-joint layout of `CharacterActor` and the active-ragdoll controller). */
export const RAGDOLL_JOINT = {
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
} as const;

/**
 * How each bone follows the ragdoll's particles: its axis runs `from` → `to` (the rest direction is its child's
 * offset), the twist about it taken from the `side` pair (left minus right) where given. In parent-before-child order.
 */
export interface HumanoidRagdollSegment {
  readonly bone: HumanoidBone;
  /** Particle at the bone's joint (its position drives the hips only). */
  readonly from: number;
  readonly to: number;
  /** The bone's rest axis points at this child bone's rest offset. */
  readonly restChild: HumanoidBone;
  readonly side?: readonly [number, number];
}

const J = RAGDOLL_JOINT;
export const HUMANOID_RAGDOLL: readonly HumanoidRagdollSegment[] = [
  { bone: 'hips', from: J.PELVIS, to: J.SPINE, restChild: 'spine', side: [J.L_HP, J.R_HP] },
  { bone: 'spine', from: J.SPINE, to: J.CHEST, restChild: 'chest', side: [J.L_SH, J.R_SH] },
  { bone: 'chest', from: J.CHEST, to: J.NECK, restChild: 'neck', side: [J.L_SH, J.R_SH] },
  { bone: 'neck', from: J.NECK, to: J.HEAD, restChild: 'head' },
  { bone: 'upperArmL', from: J.L_SH, to: J.L_EL, restChild: 'lowerArmL' },
  { bone: 'lowerArmL', from: J.L_EL, to: J.L_HN, restChild: 'handL' },
  { bone: 'upperArmR', from: J.R_SH, to: J.R_EL, restChild: 'lowerArmR' },
  { bone: 'lowerArmR', from: J.R_EL, to: J.R_HN, restChild: 'handR' },
  { bone: 'thighL', from: J.L_HP, to: J.L_KN, restChild: 'shinL' },
  { bone: 'shinL', from: J.L_KN, to: J.L_FT, restChild: 'footL' },
  { bone: 'thighR', from: J.R_HP, to: J.R_KN, restChild: 'shinR' },
  { bone: 'shinR', from: J.R_KN, to: J.R_FT, restChild: 'footR' },
];
