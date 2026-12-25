/**
 * BVH reference clips for DMS (`src/physics/bvhRetarget.ts`, realism plan R0.4).
 *
 * Parses BVH text with three's `BVHLoader` (its `parse()` touches no DOM and no network), maps the usual CMU / Mixamo /
 * Biovision / OpenSim bone names onto the 15 `ARTICULATED_BODY` segments, and samples the clip as the 14 parent-relative
 * joint quaternions (`ARTICULATED_JOINT`, the same quantity `captureDmsPose` reads off a live rig). Because both sides
 * are joint-local quaternions, the per-joint geodesic angle error and its RMS are just the angle between two rotations.
 *
 * **Retargeting.** BVH rest poses differ (CMU stands in a T-pose, ours hangs the arms). A BVH rest pose has identity
 * rotations everywhere, so a bone's world rotation at time `t` is the chain product of its local quaternions. Limbs get a
 * rest alignment `A` (shortest arc from our rest direction, straight down, to the BVH rest direction of that bone), then
 * `ourWorld = facing · bvhWorld · A`, and each joint is `inv(ourWorld(parent)) · ourWorld(child)`. Torso, neck, head and
 * feet are upright in every common rest pose and use `A = identity`. Bones that are absent are reported in
 * {@link BvhClip.missing} and read as identity (the rest pose) so a partial skeleton still compares.
 *
 * The module is a pure function of its inputs: no DOM, no globals, no allocation inside `sample*` beyond a scratch
 * set made at load.
 */
import * as THREE from 'three';
import { BVHLoader } from 'three/examples/jsm/loaders/BVHLoader.js';
import type { HumanoidBone } from '../assets/humanoid/rig';
import { ARTICULATED_BODY, ARTICULATED_JOINT, type ArticulatedHumanoid } from './articulatedBody';
import { DMS_JOINT_NAMES, type DmsJointName, type DmsPose } from './dmsRecipe';

const B = ARTICULATED_BODY;
const N_JOINTS = ARTICULATED_JOINT.COUNT;

/** Our 21 body segments' parents (`-1` for pelvis). */
const BODY_PARENT: readonly number[] = [
  -1, B.PELVIS, B.SPINE, B.CHEST, B.NECK, B.CLAVICLE_L, B.UPPER_ARM_L, B.CLAVICLE_R, B.UPPER_ARM_R,
  B.PELVIS, B.THIGH_L, B.SHIN_L, B.PELVIS, B.THIGH_R, B.SHIN_R,
  B.LOWER_ARM_L, B.LOWER_ARM_R, B.FOOT_L, B.FOOT_R, B.CHEST, B.CHEST,
];

/** Topological body order (parent-before-child) so missing bones inherit their parent cleanly. */
const BODY_TOPO_ORDER: readonly number[] = [
  B.PELVIS, B.SPINE, B.CHEST, B.NECK, B.HEAD,
  B.CLAVICLE_L, B.UPPER_ARM_L, B.LOWER_ARM_L, B.HAND_L,
  B.CLAVICLE_R, B.UPPER_ARM_R, B.LOWER_ARM_R, B.HAND_R,
  B.THIGH_L, B.SHIN_L, B.FOOT_L, B.TOE_L,
  B.THIGH_R, B.SHIN_R, B.FOOT_R, B.TOE_R,
];

/** The body each joint rotates (its child), by joint name. */
const JOINT_BODY: Readonly<Record<DmsJointName, number>> = {
  SPINE: B.SPINE,
  CHEST: B.CHEST,
  NECK: B.NECK,
  HEAD: B.HEAD,
  SHOULDER_L: B.UPPER_ARM_L,
  ELBOW_L: B.LOWER_ARM_L,
  SHOULDER_R: B.UPPER_ARM_R,
  ELBOW_R: B.LOWER_ARM_R,
  HIP_L: B.THIGH_L,
  KNEE_L: B.SHIN_L,
  ANKLE_L: B.FOOT_L,
  HIP_R: B.THIGH_R,
  KNEE_R: B.SHIN_R,
  ANKLE_R: B.FOOT_R,
  WRIST_L: B.HAND_L,
  WRIST_R: B.HAND_R,
  TOE_L: B.TOE_L,
  TOE_R: B.TOE_R,
  CLAVICLE_L: B.CLAVICLE_L,
  CLAVICLE_R: B.CLAVICLE_R,
};

/** Humanoid bone driven by each body (null for physics-only R4 links: toes, clavicles). */
export const BODY_BONE: readonly (HumanoidBone | null)[] = [
  'hips', 'spine', 'chest', 'neck', 'head', 'upperArmL', 'lowerArmL', 'upperArmR', 'lowerArmR',
  'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR',
  'handL', 'handR', null, null, null, null,
];

/** Human-readable name per body (for `missing`). */
const BODY_LABEL: readonly string[] = [
  'hips', 'spine', 'chest', 'neck', 'head', 'upperArmL', 'lowerArmL', 'upperArmR', 'lowerArmR',
  'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR',
  'handL', 'handR', 'toeL', 'toeR', 'clavicleL', 'clavicleR',
];

/** Limb bodies get a rest alignment (their rest direction is straight down); everything else stays identity. */
const LIMB_BODIES: ReadonlySet<number> = new Set([
  B.UPPER_ARM_L, B.LOWER_ARM_L, B.UPPER_ARM_R, B.LOWER_ARM_R, B.THIGH_L, B.SHIN_L, B.THIGH_R, B.SHIN_R,
]);

/** Lower-case alphanumerics only, with the common exporter prefixes dropped (`mixamorig:LeftArm` → `leftarm`). */
export function normalizeBvhBoneName(name: string): string {
  return name
    .toLowerCase()
    .replace(/^(mixamorig|bip0*1|biped)/, '')
    .replace(/[^a-z0-9]/g, '');
}

/** Alias bases per body, tried in order. Sided bases get `left…/right…`, `…l/…r`, `l…/r…` forms. */
const ALIASES: Readonly<Record<string, readonly string[]>> = {
  upperArm: ['arm', 'upperarm', 'humerus', 'shoulder'],
  lowerArm: ['forearm', 'lowerarm', 'radius', 'elbow'],
  hand: ['hand', 'wrist'],
  thigh: ['upleg', 'upperleg', 'thigh', 'femur', 'hip'],
  shin: ['leg', 'lowerleg', 'shin', 'calf', 'tibia', 'knee'],
  foot: ['foot', 'ankle', 'talus', 'calcn'],
  toe: ['toe', 'toebase', 'toes', 'toe0'],
  clavicle: ['clavicle', 'collar', 'shoulderblade'],
};
const HIPS_NAMES = ['hips', 'pelvis', 'root', 'hip'];
const NECK_NAMES = ['neck', 'neck1'];
const HEAD_NAMES = ['head'];
const CHEST_NAMES = ['chest', 'spine3', 'spine2', 'upperback', 'thorax'];

function sided(base: string, side: 'l' | 'r'): string[] {
  const word = side === 'l' ? 'left' : 'right';
  return [`${word}${base}`, `${base}${side}`, `${base}${word}`, `${side}${base}`];
}

/** For each of our bodies, which of a skeleton's bones it is, by the names CMU, Mixamo, Biped and OpenSim use (-1: none). */
export function mapBvhBones(names: readonly string[], parents: ArrayLike<number>, overrides: Partial<Record<number, string>> = {}): number[] {
  const norm = names.map(normalizeBvhBoneName);
  const root = Array.prototype.findIndex.call(parents, (p: number) => p < 0);
  const find = (wanted: readonly string[]): number => {
    for (const n of wanted) {
      const i = norm.indexOf(n);
      if (i >= 0) return i;
    }
    return -1;
  };
  const sidedFind = (key: string, side: 'l' | 'r'): number => {
    for (const base of ALIASES[key]) {
      const i = find(sided(base, side));
      if (i >= 0) return i;
    }
    return -1;
  };
  const out: number[] = new Array<number>(B.COUNT).fill(-1);
  let hips = find(HIPS_NAMES);
  if (hips < 0) hips = root;
  out[B.PELVIS] = hips;
  const head = find(HEAD_NAMES);
  let neck = find(NECK_NAMES);
  if (neck < 0 && head >= 0) neck = parents[head];
  out[B.NECK] = neck;
  out[B.HEAD] = head;
  // trunk = bones strictly between hips and neck
  const trunk: number[] = [];
  for (let i = neck >= 0 ? parents[neck] : find(CHEST_NAMES); i >= 0 && i !== hips; i = parents[i]) trunk.unshift(i);
  if (trunk.length) {
    out[B.CHEST] = trunk[trunk.length - 1];
    out[B.SPINE] = trunk[Math.floor((trunk.length - 1) / 2)];
  }
  out[B.UPPER_ARM_L] = sidedFind('upperArm', 'l');
  out[B.LOWER_ARM_L] = sidedFind('lowerArm', 'l');
  out[B.UPPER_ARM_R] = sidedFind('upperArm', 'r');
  out[B.LOWER_ARM_R] = sidedFind('lowerArm', 'r');
  out[B.THIGH_L] = sidedFind('thigh', 'l');
  out[B.SHIN_L] = sidedFind('shin', 'l');
  out[B.FOOT_L] = sidedFind('foot', 'l');
  out[B.THIGH_R] = sidedFind('thigh', 'r');
  out[B.SHIN_R] = sidedFind('shin', 'r');
  out[B.FOOT_R] = sidedFind('foot', 'r');
  out[B.HAND_L] = sidedFind('hand', 'l');
  out[B.HAND_R] = sidedFind('hand', 'r');
  out[B.TOE_L] = sidedFind('toe', 'l');
  out[B.TOE_R] = sidedFind('toe', 'r');
  out[B.CLAVICLE_L] = sidedFind('clavicle', 'l');
  out[B.CLAVICLE_R] = sidedFind('clavicle', 'r');
  // CMU / Mixamo name the clavicle `LeftShoulder` / `RightShoulder` above `LeftArm` / `RightArm`.
  if (out[B.CLAVICLE_L] < 0) {
    const shL = find(sided('shoulder', 'l'));
    if (shL >= 0 && shL !== out[B.UPPER_ARM_L]) out[B.CLAVICLE_L] = shL;
  }
  if (out[B.CLAVICLE_R] < 0) {
    const shR = find(sided('shoulder', 'r'));
    if (shR >= 0 && shR !== out[B.UPPER_ARM_R]) out[B.CLAVICLE_R] = shR;
  }
  for (const [k, name] of Object.entries(overrides)) {
    const i = names.indexOf(name as string);
    if (i >= 0) out[+k] = i;
  }
  return out;
}

/** One mapped bone: index into the parsed skeleton, and the rest alignment applied on the world rotation. */
interface MappedBody {
  /** Skeleton bone index, or -1 when the clip has no such bone. */
  bone: number;
  align: THREE.Quaternion;
}

export interface BvhRetargetOptions {
  /** Extra yaw (rad, about +Y) applied to the whole clip so it faces +Z like our rig. Default 0 (CMU / Mixamo face +Z). */
  facingYaw?: number;
  /** Height (m) of our standing hips, used to scale the root translation. Default 0.95. */
  restHipsY?: number;
  /** Override bone-name lookup: our body index → BVH bone name. */
  boneNames?: Partial<Record<number, string>>;
}

/** Per-joint comparison result. */
export interface BvhJointError {
  /** Geodesic angle (rad) per joint, in `DMS_JOINT_NAMES` order. */
  readonly perJoint: Float32Array;
  /** sqrt(mean(angle²)) over the 14 joints (rad). */
  readonly rms: number;
  /** Worst joint's index in `DMS_JOINT_NAMES` and its angle (rad). */
  readonly worstJoint: number;
  readonly worst: number;
}

export class BvhClip {
  /** Seconds. */
  readonly duration: number;
  readonly frameTime: number;
  readonly frames: number;
  /** BVH bone names, skeleton order. */
  readonly boneNames: readonly string[];
  /** Our bodies that had no matching BVH bone (read as rest pose). */
  readonly missing: readonly string[];
  /** Metres per BVH unit for the root translation (so hips stand at `restHipsY`). */
  readonly positionScale: number;

  private readonly parents: Int32Array;
  private readonly boneOrder: number[];
  private readonly times: Float32Array;
  /** Per skeleton bone: frame-major quaternion values (x y z w), or null when the bone has no track. */
  private readonly rot: (Float32Array | null)[];
  private readonly rootPos: Float32Array | null;
  private readonly rootIndex: number;
  private readonly mapped: MappedBody[] = [];
  private readonly facing: THREE.Quaternion;
  private readonly restHipsY: number;

  // scratch
  private readonly world: THREE.Quaternion[];
  private readonly ourWorld: THREE.Quaternion[] = Array.from({ length: B.COUNT }, () => new THREE.Quaternion());
  private readonly qa = new THREE.Quaternion();
  private readonly qb = new THREE.Quaternion();
  private readonly e = new THREE.Euler(0, 0, 0, 'YXZ');

  constructor(bvhText: string, opts: BvhRetargetOptions = {}) {
    const { skeleton, clip } = new BVHLoader().parse(bvhText);
    const bones = skeleton.bones;
    this.boneNames = bones.map((b) => b.name);
    this.parents = Int32Array.from(bones.map((b) => (b.parent && (b.parent as THREE.Bone).isBone ? bones.indexOf(b.parent as THREE.Bone) : -1)));
    this.rootIndex = this.parents.findIndex((p) => p < 0);
    this.facing = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), opts.facingYaw ?? 0);
    this.restHipsY = opts.restHipsY ?? 0.95;

    // tracks
    this.rot = bones.map(() => null);
    let times: Float32Array | null = null;
    let rootPos: Float32Array | null = null;
    for (const tr of clip.tracks) {
      const dot = tr.name.lastIndexOf('.');
      const name = tr.name.slice(0, dot);
      const prop = tr.name.slice(dot + 1);
      const bi = this.boneNames.indexOf(name);
      if (bi < 0) continue;
      if (prop === 'quaternion') {
        this.rot[bi] = tr.values as Float32Array;
        times = tr.times as Float32Array;
      } else if (prop === 'position' && bi === this.rootIndex) {
        rootPos = tr.values as Float32Array;
        times ??= tr.times as Float32Array;
      }
    }
    if (!times || times.length === 0) throw new Error('BVH has no motion frames');
    this.times = times;
    this.frames = times.length;
    this.frameTime = this.frames > 1 ? (times[this.frames - 1] - times[0]) / (this.frames - 1) : 0;
    this.duration = Math.max(0, times[this.frames - 1] - times[0]);
    this.rootPos = rootPos;
    this.world = bones.map(() => new THREE.Quaternion());

    // Rest world positions: BVH rest rotations are identity, so they are summed offsets.
    const restPos = bones.map(() => new THREE.Vector3());
    const order = [...bones.keys()].sort((a, b) => depth(a, this.parents) - depth(b, this.parents));
    this.boneOrder = order;
    for (const i of order) {
      restPos[i].copy(bones[i].position);
      if (this.parents[i] >= 0) restPos[i].add(restPos[this.parents[i]]);
    }
    // Use skeleton rest hips height (not frame 0 rootPos[1], which breaks crouched/prone/falling clips).
    const restHy = restPos[this.rootIndex].y;
    const hy = restHy > 1e-6 ? restHy : (rootPos ? rootPos[1] : 0);
    this.positionScale = hy > 1e-6 ? this.restHipsY / hy : 1;

    const lookup = mapBvhBones(this.boneNames, this.parents, opts.boneNames);
    const missing: string[] = [];
    const down = new THREE.Vector3(0, -1, 0);
    const dir = new THREE.Vector3();
    for (let body = 0; body < B.COUNT; body++) {
      const bone = lookup[body];
      const align = new THREE.Quaternion();
      if (bone < 0) missing.push(BODY_LABEL[body]);
      else if (LIMB_BODIES.has(body)) {
        const tip = lookup[tipBody(body)];
        if (tip >= 0) {
          dir.copy(restPos[tip]).sub(restPos[bone]);
          if (dir.lengthSq() > 1e-12) align.setFromUnitVectors(down, dir.normalize());
        }
      }
      this.mapped.push({ bone, align });
    }
    // Hands without finger tips inherit their forearm's rest alignment so T-pose wrists read as rest (0)
    if (this.mapped[B.HAND_L].bone >= 0) this.mapped[B.HAND_L].align.copy(this.mapped[B.LOWER_ARM_L].align);
    if (this.mapped[B.HAND_R].bone >= 0) this.mapped[B.HAND_R].align.copy(this.mapped[B.LOWER_ARM_R].align);
    this.missing = missing;
  }

  /** Our joint-local quaternions at time `t` (seconds). `loop` wraps `t` around the clip. */
  sampleJointQuats(t: number, out: THREE.Quaternion[], loop = true): THREE.Quaternion[] {
    this.computeWorld(t, loop);
    for (let j = 0; j < N_JOINTS; j++) {
      const body = JOINT_BODY[DMS_JOINT_NAMES[j]];
      const parent = BODY_PARENT[body];
      (out[j] ??= new THREE.Quaternion()).copy(this.ourWorld[parent]).invert().multiply(this.ourWorld[body]);
    }
    return out;
  }

  /** The retargeted pose at `t` as a `DmsPose` (parent-relative Euler YXZ, the convention of every DMS behavior). */
  samplePose(t: number, name = 'bvh', loop = true): DmsPose {
    const q = this.sampleJointQuats(t, [], loop);
    const joints: Partial<Record<DmsJointName, readonly [number, number, number]>> = {};
    DMS_JOINT_NAMES.forEach((jn, i) => {
      this.e.setFromQuaternion(q[i], 'YXZ');
      joints[jn] = [this.e.x, this.e.y, this.e.z];
    });
    return { name, joints };
  }

  /** World orientation of the pelvis (hips) at `t`, and its root translation scaled to metres. */
  samplePelvis(t: number, outQuat: THREE.Quaternion, outPos?: THREE.Vector3, loop = true): void {
    this.computeWorld(t, loop);
    outQuat.copy(this.ourWorld[B.PELVIS]);
    if (outPos) {
      if (!this.rootPos) outPos.set(0, this.restHipsY, 0);
      else {
        const { i0, f } = this.locate(t, loop);
        const i1 = Math.min(i0 + 1, this.frames - 1);
        const p = this.rootPos;
        outPos.set(
          lerp(p[i0 * 3], p[i1 * 3], f),
          lerp(p[i0 * 3 + 1], p[i1 * 3 + 1], f),
          lerp(p[i0 * 3 + 2], p[i1 * 3 + 2], f),
        ).multiplyScalar(this.positionScale).applyQuaternion(this.facing);
      }
    }
  }

  /**
   * Pose a visual rig's bones from the clip at `t` (hips world transform plus joint-local bone quaternions), the same
   * data `ArticulatedHumanoid.poseHumanoidRig` writes. `origin` offsets the hips in world space (`x`, `y`, `z`).
   */
  poseBones(bones: Readonly<Record<HumanoidBone, THREE.Object3D>>, t: number, origin?: THREE.Vector3, loop = true): void {
    const root = bones.root;
    const hips = bones.hips;
    if (!root || !hips) return;
    this.computeWorld(t, loop);
    root.position.set(0, 0, 0);
    root.quaternion.identity();
    this.samplePelvis(t, hips.quaternion, hips.position, loop);
    if (origin) hips.position.add(origin);
    for (let body = 1; body < B.COUNT; body++) {
      const bn = BODY_BONE[body];
      if (!bn) continue;
      const bone = bones[bn];
      if (!bone) continue;
      const visParent = body === B.UPPER_ARM_L || body === B.UPPER_ARM_R ? B.CHEST : BODY_PARENT[body];
      bone.quaternion.copy(this.qa.copy(this.ourWorld[visParent]).invert().multiply(this.ourWorld[body]));
    }
    root.updateMatrixWorld(true);
  }

  private locate(t: number, loop: boolean): { i0: number; f: number } {
    const n = this.frames;
    if (n === 1) return { i0: 0, f: 0 };
    const t0 = this.times[0];
    const dur = this.times[n - 1] - t0;
    let x = t - t0;
    x = loop && dur > 0 ? ((x % dur) + dur) % dur : Math.min(Math.max(x, 0), dur);
    const fi = this.frameTime > 0 ? x / this.frameTime : 0;
    const i0 = Math.min(Math.floor(fi), n - 2);
    return { i0, f: Math.min(fi - i0, 1) };
  }

  private computeWorld(t: number, loop: boolean): void {
    const { i0, f } = this.locate(t, loop);
    const i1 = Math.min(i0 + 1, this.frames - 1);
    const order = this.boneOrder;
    // Walk cached topological parent-before-child order (handles arbitrary BVH bone ordering).
    for (let k = 0; k < order.length; k++) {
      const i = order[k];
      const v = this.rot[i];
      const q = this.world[i];
      if (v) {
        this.qa.set(v[i0 * 4], v[i0 * 4 + 1], v[i0 * 4 + 2], v[i0 * 4 + 3]);
        this.qb.set(v[i1 * 4], v[i1 * 4 + 1], v[i1 * 4 + 2], v[i1 * 4 + 3]);
        q.copy(this.qa).slerp(this.qb, f);
      } else q.identity();
      const p = this.parents[i];
      if (p >= 0) q.premultiply(this.world[p]);
    }
    for (let k = 0; k < BODY_TOPO_ORDER.length; k++) {
      const body = BODY_TOPO_ORDER[k];
      const m = this.mapped[body];
      const o = this.ourWorld[body];
      if (m.bone < 0) {
        // Missing bone: follow the parent (already facing-rotated) so the joint reads as the rest pose.
        if (BODY_PARENT[body] >= 0) o.copy(this.ourWorld[BODY_PARENT[body]]);
        else o.copy(this.facing);
      } else {
        o.copy(this.world[m.bone]).multiply(m.align).premultiply(this.facing);
      }
    }
  }

  /** Per-joint geodesic angle between a live rig and a reference joint-quaternion frame (see `sampleJointQuats`). */
  compare(rig: ArticulatedHumanoid, reference: readonly THREE.Quaternion[], out?: BvhJointError): BvhJointError {
    const perJoint = out ? (out.perJoint as Float32Array) : new Float32Array(N_JOINTS);
    for (let j = 0; j < N_JOINTS; j++) {
      const jt = rig.joints[j];
      this.qa.copy(rig.bodies[jt.parent].quat).invert().multiply(rig.bodies[jt.child].quat);
      perJoint[j] = quatAngle(this.qa, reference[j]);
    }
    return summarize(perJoint);
  }
}

/** Geodesic angle (rad, 0..π) between two rotations. Uses atan2 of the relative rotation, accurate near 0. */
export function quatAngle(a: THREE.Quaternion, b: THREE.Quaternion): number {
  // r = conj(a) · b
  const w = a.w * b.w + a.x * b.x + a.y * b.y + a.z * b.z;
  const x = a.w * b.x - a.x * b.w - a.y * b.z + a.z * b.y;
  const y = a.w * b.y + a.x * b.z - a.y * b.w - a.z * b.x;
  const z = a.w * b.z - a.x * b.y + a.y * b.x - a.z * b.w;
  return 2 * Math.atan2(Math.hypot(x, y, z), Math.abs(w));
}

/** Per-joint angle errors between two sets of joint-local quaternions (e.g. two clip frames). */
export function jointAngleErrors(a: readonly THREE.Quaternion[], b: readonly THREE.Quaternion[]): BvhJointError {
  const per = new Float32Array(N_JOINTS);
  for (let j = 0; j < N_JOINTS; j++) per[j] = quatAngle(a[j], b[j]);
  return summarize(per);
}

function summarize(perJoint: Float32Array): BvhJointError {
  let s = 0;
  let worst = 0;
  let worstJoint = 0;
  for (let j = 0; j < perJoint.length; j++) {
    s += perJoint[j] * perJoint[j];
    if (perJoint[j] > worst) {
      worst = perJoint[j];
      worstJoint = j;
    }
  }
  return { perJoint, rms: Math.sqrt(s / perJoint.length), worstJoint, worst };
}

/** Parse BVH text into a retargeted clip. */
export function parseBvhClip(text: string, opts?: BvhRetargetOptions): BvhClip {
  return new BvhClip(text, opts);
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function depth(i: number, parents: Int32Array): number {
  let d = 0;
  for (let p = parents[i]; p >= 0; p = parents[p]) d++;
  return d;
}

/** Lookup slot whose bone supplies the rest direction of a limb body (its child segment, or the hand). */
function tipBody(body: number): number {
  switch (body) {
    case B.UPPER_ARM_L: return B.LOWER_ARM_L;
    case B.UPPER_ARM_R: return B.LOWER_ARM_R;
    case B.THIGH_L: return B.SHIN_L;
    case B.THIGH_R: return B.SHIN_R;
    case B.LOWER_ARM_L: return B.HAND_L;
    case B.LOWER_ARM_R: return B.HAND_R;
    case B.SHIN_L: return B.FOOT_L;
    default: return B.FOOT_R;
  }
}
