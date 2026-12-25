/**
 * Humanoid posing (`src/assets/humanoid/pose.ts`): turns an authored key — bone rotations in degrees, two-bone IK
 * targets for hands and feet, a root offset, "rest on the ground" — into the rig's local quaternions. Used to author
 * the standard clips ({@link buildHumanoidClips}) and by tests to measure poses.
 *
 * Rotations are Euler degrees in the bone's parent frame (the model frame at rest), applied X first, then Y, then Z
 * (three's `'ZYX'` order). Conventions: see `rig.ts`.
 */
import * as THREE from 'three';
import { buildHumanoidRig, HUMANOID_BONES, type HumanoidBone, type HumanoidDims, type HumanoidRig } from './rig';

export type Deg3 = readonly [number, number, number];

/** A two-bone chain reaching for `target` (model space), its middle joint bending toward `pole`. */
export interface LimbTarget {
  readonly target: THREE.Vector3Like | readonly [number, number, number];
  readonly pole: readonly [number, number, number];
  /** The end bone's (hand / foot) rotation in model space (degrees); else its `rot` stays, relative to its parent. */
  readonly end?: Deg3;
  /** `target` is in this bone's frame (posed), not model space. */
  readonly frame?: HumanoidBone;
}

export type HumanoidLimb = 'armL' | 'armR' | 'legL' | 'legR';

export interface PoseKey {
  /** Root translation (m, model space). */
  readonly root?: readonly [number, number, number];
  readonly rot?: Partial<Record<HumanoidBone, Deg3>>;
  readonly ik?: Partial<Record<HumanoidLimb, LimbTarget>>;
  /** Lift or drop the root so the lowest body point is this high (true: 0). After the legs' IK, before the arms'. */
  readonly ground?: boolean | number;
}

export const HUMANOID_LIMBS: Readonly<Record<HumanoidLimb, readonly [HumanoidBone, HumanoidBone, HumanoidBone]>> = {
  armL: ['upperArmL', 'lowerArmL', 'handL'],
  armR: ['upperArmR', 'lowerArmR', 'handR'],
  legL: ['thighL', 'shinL', 'footL'],
  legR: ['thighR', 'shinR', 'footR'],
};

export interface PoseResult {
  readonly root: THREE.Vector3;
  readonly q: Record<HumanoidBone, THREE.Quaternion>;
}

/** A point on the body (bone frame) used to rest poses on the ground. */
export interface BodyPoint {
  readonly bone: HumanoidBone;
  readonly p: THREE.Vector3;
  /** A second bone the skin follows here (a bending joint): the same point in its frame, and its share. */
  blend?: { bone: HumanoidBone; p: THREE.Vector3; weight: number };
}

const D2R = Math.PI / 180;
const _e = new THREE.Euler();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _q3 = new THREE.Quaternion();

/** Quaternion of Euler degrees (X, then Y, then Z). */
export function degQuat(r: Deg3, out = new THREE.Quaternion()): THREE.Quaternion {
  return out.setFromEuler(_e.set(r[0] * D2R, r[1] * D2R, r[2] * D2R, 'ZYX'));
}

function vec(t: LimbTarget['target'], out: THREE.Vector3): THREE.Vector3 {
  return Array.isArray(t) ? out.set(t[0], t[1], t[2]) : out.copy(t as THREE.Vector3Like);
}

function worldQuat(o: THREE.Object3D, out: THREE.Quaternion): THREE.Quaternion {
  return o.getWorldQuaternion(out);
}

/** Rotate bone `b` (in place, keeping its parent) so its axis toward `restChild` points along world `dir`. */
export function aimBone(b: THREE.Object3D, restAxis: THREE.Vector3, dir: THREE.Vector3): void {
  worldQuat(b, _q1);
  const cur = _v3.copy(restAxis).applyQuaternion(_q1).normalize();
  _q2.setFromUnitVectors(cur, _v2.copy(dir).normalize());
  _q1.premultiply(_q2);
  const parentQ = b.parent ? worldQuat(b.parent, _q3) : _q3.identity();
  b.quaternion.copy(parentQ.invert().multiply(_q1));
  b.updateMatrixWorld(true);
}

/** Set bone `b`'s world rotation (its parent's kept). */
export function setWorldQuat(b: THREE.Object3D, q: THREE.Quaternion): void {
  const parentQ = b.parent ? worldQuat(b.parent, _q3) : _q3.identity();
  b.quaternion.copy(parentQ.invert().multiply(q));
  b.updateMatrixWorld(true);
}

/**
 * Analytic two-bone IK on a live hierarchy: `upper` → `mid` → `end` reaching `target` (world), the middle joint bent
 * toward `pole` (world direction). Leaves the end bone's local rotation as it was.
 */
export function solveTwoBone(
  upper: THREE.Object3D,
  mid: THREE.Object3D,
  end: THREE.Object3D,
  target: THREE.Vector3,
  pole: THREE.Vector3,
): void {
  const j = upper.getWorldPosition(new THREE.Vector3());
  const m = new THREE.Vector3();
  const reach = target.clone();
  twoBoneJoint(mid.position.length(), end.position.length(), j, reach, pole, m);
  aimBone(upper, mid.position.clone().normalize(), m.sub(j));
  const mj = mid.getWorldPosition(new THREE.Vector3());
  aimBone(mid, end.position.clone().normalize(), reach.sub(mj));
}

const _to = new THREE.Vector3();
const _bend = new THREE.Vector3();

/**
 * Where the middle joint of a two-bone chain goes: `from` its root, bones `l1` and `l2` long, bent toward `pole`. Brings
 * `target` within reach when it isn't. `bend` receives the unit direction the joint sticks out in.
 */
export function twoBoneJoint(l1: number, l2: number, from: THREE.Vector3, target: THREE.Vector3, pole: THREE.Vector3, out: THREE.Vector3, bend = _bend): THREE.Vector3 {
  _to.subVectors(target, from);
  const raw = _to.length();
  const d = THREE.MathUtils.clamp(raw, Math.abs(l1 - l2) + 1e-3, (l1 + l2) * 0.9995);
  if (raw > 1e-6) _to.multiplyScalar(1 / raw);
  else _to.set(0, -1, 0);
  const cosA = THREE.MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  bend.copy(pole).addScaledVector(_to, -pole.dot(_to));
  if (bend.lengthSq() < 1e-8) bend.set(0, 0, 1).addScaledVector(_to, -_to.z);
  bend.normalize();
  target.copy(from).addScaledVector(_to, d);
  return out.copy(from).addScaledVector(_to, l1 * cosA).addScaledVector(bend, l1 * sinA);
}

const _ax = new THREE.Vector3();
const _ay = new THREE.Vector3();
const _az = new THREE.Vector3();
const _am = new THREE.Matrix4();

/** The rotation whose +Y runs along `along` and whose +Z leans toward `toward` (neither need be unit, nor square to the other). */
export function axesQuat(along: ArrayLike<number>, toward: ArrayLike<number>, out = new THREE.Quaternion()): THREE.Quaternion {
  _ay.set(along[0], along[1], along[2]).normalize();
  _az.set(toward[0], toward[1], toward[2]);
  _az.addScaledVector(_ay, -_az.dot(_ay));
  // Parallel: any square direction will do.
  if (_az.lengthSq() < 1e-10) _az.set(Math.abs(_ay.x) < 0.9 ? 1 : 0, Math.abs(_ay.x) < 0.9 ? 0 : 1, 0).addScaledVector(_ay, Math.abs(_ay.x) < 0.9 ? -_ay.x : -_ay.y);
  _az.normalize();
  _ax.crossVectors(_ay, _az);
  return out.setFromRotationMatrix(_am.makeBasis(_ax, _ay, _az));
}

/** Evaluates {@link PoseKey}s on one body's rig. */
export class HumanoidPoser {
  readonly rig: HumanoidRig;
  private readonly bones: Record<HumanoidBone, THREE.Object3D>;

  constructor(
    readonly dims: HumanoidDims,
    private readonly groundPoints: readonly BodyPoint[] = [],
  ) {
    this.rig = buildHumanoidRig(dims, THREE.Object3D);
    this.bones = this.rig.bones as Record<HumanoidBone, THREE.Object3D>;
  }

  /** Put the rig in `key`'s pose (live: read bones' world transforms after). */
  apply(key: PoseKey): void {
    const b = this.bones;
    for (const name of HUMANOID_BONES) {
      b[name].position.copy(this.dims.offsets[name]);
      b[name].quaternion.identity();
      const r = key.rot?.[name];
      if (r) degQuat(r, b[name].quaternion);
    }
    if (key.root) b.root.position.set(key.root[0], key.root[1], key.root[2]);
    b.root.updateMatrixWorld(true);
    const t = new THREE.Vector3();
    const pole = new THREE.Vector3();
    const solve = (limb: HumanoidLimb) => {
      const spec = key.ik?.[limb];
      if (!spec) return;
      const [u, m, e] = HUMANOID_LIMBS[limb];
      vec(spec.target, t);
      if (spec.frame) t.applyMatrix4(b[spec.frame].matrixWorld);
      pole.set(spec.pole[0], spec.pole[1], spec.pole[2]);
      solveTwoBone(b[u], b[m], b[e], t, pole);
      if (spec.end) setWorldQuat(b[e], degQuat(spec.end, new THREE.Quaternion()));
    };
    solve('legL');
    solve('legR');
    if (key.ground !== undefined && key.ground !== false && this.groundPoints.length) {
      const want = key.ground === true ? 0 : key.ground;
      b.root.position.y += want - this.lowest();
      b.root.updateMatrixWorld(true);
    }
    solve('armL');
    solve('armR');
  }

  /** Lowest ground point of the current pose (m). */
  lowest(): number {
    let min = Infinity;
    for (const gp of this.groundPoints) {
      let y = _v1.copy(gp.p).applyMatrix4(this.bones[gp.bone].matrixWorld).y;
      const b = gp.blend;
      if (b) y += (_v1.copy(b.p).applyMatrix4(this.bones[b.bone].matrixWorld).y - y) * b.weight;
      if (y < min) min = y;
    }
    return min;
  }

  /** `key`'s local rotations and root translation. */
  pose(key: PoseKey): PoseResult {
    this.apply(key);
    const q = {} as Record<HumanoidBone, THREE.Quaternion>;
    for (const name of HUMANOID_BONES) q[name] = this.bones[name].quaternion.clone();
    return { root: this.bones.root.position.clone(), q };
  }

  /** World position (model space) of a bone in the current pose. */
  jointPosition(bone: HumanoidBone, out = new THREE.Vector3()): THREE.Vector3 {
    return this.bones[bone].getWorldPosition(out);
  }

  bone(name: HumanoidBone): THREE.Object3D {
    return this.bones[name];
  }
}

/** Clip from posed keys: `keys[i]` at `frames[i] / fps` s; quaternion tracks for every bone + the root's position. */
export function clipFromPoses(name: string, fps: number, frames: readonly number[], poses: readonly PoseResult[]): THREE.AnimationClip {
  const times = frames.map((f) => f / fps);
  const tracks: THREE.KeyframeTrack[] = [];
  tracks.push(new THREE.VectorKeyframeTrack('root.position', times, poses.flatMap((p) => p.root.toArray())));
  for (const bone of HUMANOID_BONES) {
    const values: number[] = [];
    let prev: THREE.Quaternion | null = null;
    for (const p of poses) {
      const q = p.q[bone].clone();
      // Keep consecutive keys in the same hemisphere (shortest path between keys).
      if (prev && prev.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
      values.push(q.x, q.y, q.z, q.w);
      prev = q;
    }
    tracks.push(new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, times, values));
  }
  return new THREE.AnimationClip(name, times[times.length - 1], tracks);
}
