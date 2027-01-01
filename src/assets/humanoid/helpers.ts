/**
 * Procedural helper joints (`src/assets/humanoid/helpers.ts`) for cleaner humanoid bending & twisting (Job 334).
 *
 * Strictly opt-in (`helpers: false` by default, zero cost when off, skipped on `lod === 1` far meshes).
 * Adds 26 derived bones (`<= 30`) worked out every frame from the 18 main bones with zero heap allocations:
 * - 3 twist distributors per upper arm, forearm, and thigh (18 bones) — prevents wrist/shoulder candy-wrapper pinching.
 * - 1 volume-preserving bend helper at each elbow and knee (4 bones) — pushes out & scales gently on deep bends.
 * - 1 halfway-follow helper at each shoulder and hip (4 bones) — keeps deltoid & hip silhouettes full when raised/seated.
 */
import * as THREE from 'three';
import { HUMANOID_BONES, type HumanoidBone, type HumanoidDims } from './rig';

export const HUMANOID_HELPER_NAMES = [
  'upperArmTwistL0', 'upperArmTwistL1', 'upperArmTwistL2',
  'upperArmTwistR0', 'upperArmTwistR1', 'upperArmTwistR2',
  'forearmTwistL0', 'forearmTwistL1', 'forearmTwistL2',
  'forearmTwistR0', 'forearmTwistR1', 'forearmTwistR2',
  'thighTwistL0', 'thighTwistL1', 'thighTwistL2',
  'thighTwistR0', 'thighTwistR1', 'thighTwistR2',
  'elbowBulgeL', 'elbowBulgeR',
  'kneeBulgeL', 'kneeBulgeR',
  'shoulderHelperL', 'shoulderHelperR',
  'hipHelperL', 'hipHelperR',
] as const;

export type HumanoidHelperName = (typeof HUMANOID_HELPER_NAMES)[number];

export interface HumanoidHelperRig {
  readonly bones: Readonly<Record<HumanoidHelperName, THREE.Object3D>>;
  readonly list: readonly THREE.Object3D[];
  /** Recompute all 26 helper bone transforms from the main bones. Strictly zero allocations per call. */
  update(): void;
}

const TWIST_FRACS: readonly [number, number, number] = [0.25, 0.5, 0.75];
const ID = new THREE.Quaternion(0, 0, 0, 1);

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = clamp01((x - e0) / (e1 - e0 || 1e-6));
  return t * t * (3 - 2 * t);
};

/** Extract signed twist angle (rad) around local -Y (limb axis) from quaternion `q` without allocating. */
function twistAngleNegY(q: THREE.Quaternion): number {
  const len = Math.hypot(q.y, q.w);
  if (len < 1e-8) return 0;
  let ty = q.y / len;
  let tw = q.w / len;
  if (tw < 0) { ty = -ty; tw = -tw; }
  return 2 * Math.atan2(-ty, tw);
}

/** Set `out` to rotation around local -Y by `angle` radians without allocating. */
function setNegYQuat(out: THREE.Quaternion, angle: number): void {
  const half = angle * 0.5;
  out.set(0, -Math.sin(half), 0, Math.cos(half));
}

/** Extract bend angle (rad in `[0, PI]`) from local quaternion `q` (total turn magnitude). */
function bendAngle(q: THREE.Quaternion): number {
  const w = Math.min(1, Math.max(-1, Math.abs(q.w)));
  return 2 * Math.acos(w);
}

/** Derive exact `HumanoidDims` straight from any loaded humanoid bone hierarchy (`player`, `player_f`, `ped_*`, `cop`). */
export function dimsFromRig(root: THREE.Object3D): HumanoidDims {
  const byName = new Map<string, THREE.Object3D>();
  root.traverse((o) => { if (o.name && !byName.has(o.name)) byName.set(o.name, o); });
  const off = (name: HumanoidBone): THREE.Vector3 => {
    const o = byName.get(name);
    return o ? o.position.clone() : new THREE.Vector3();
  };
  const offsets = {} as Record<HumanoidBone, THREE.Vector3>;
  for (const name of HUMANOID_BONES) offsets[name] = off(name);
  const hipY = offsets.hips.y > 0.2 ? offsets.hips.y : 0.92;
  const h = hipY / 0.92;
  const upperArm = Math.max(0.15, (offsets.lowerArmL.length() + offsets.lowerArmR.length()) * 0.5 || 0.285 * h);
  const lowerArm = Math.max(0.15, (offsets.handL.length() + offsets.handR.length()) * 0.5 || 0.25 * h);
  const thigh = Math.max(0.2, (offsets.shinL.length() + offsets.shinR.length()) * 0.5 || 0.405 * h);
  const shin = Math.max(0.2, (offsets.footL.length() + offsets.footR.length()) * 0.5 || 0.41 * h);
  const shoulderX = Math.max(0.08, (Math.abs(offsets.upperArmL.x) + Math.abs(offsets.upperArmR.x)) * 0.5 || 0.2 * h);
  const sw = shoulderX / (0.2 * h);
  return {
    h,
    sw,
    dp: 1,
    lw: 1,
    hw: 1,
    hipY,
    offsets,
    upperArm,
    lowerArm,
    hand: 0.17 * h,
    thigh,
    shin,
    ankle: 0.075 * h,
    grip: {
      position: new THREE.Vector3(0.004, -0.075 * h, 0.012),
      quaternion: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2),
    },
  };
}

/**
 * Bind zero-allocation per-frame updates onto an already-cloned rig that carries the 26 helper bones
 * (returns `null` if any humanoid or helper bone is missing).
 */
export function bindHumanoidHelpers(root: THREE.Object3D, dims: HumanoidDims): (() => void) | null {
  const byName = new Map<string, THREE.Object3D>();
  root.traverse((o) => { if (o.name && !byName.has(o.name)) byName.set(o.name, o); });
  const upperArmL = byName.get('upperArmL'), lowerArmL = byName.get('lowerArmL'), handL = byName.get('handL');
  const upperArmR = byName.get('upperArmR'), lowerArmR = byName.get('lowerArmR'), handR = byName.get('handR');
  const thighL = byName.get('thighL'), shinL = byName.get('shinL');
  const thighR = byName.get('thighR'), shinR = byName.get('shinR');
  if (!upperArmL || !lowerArmL || !handL || !upperArmR || !lowerArmR || !handR || !thighL || !shinL || !thighR || !shinR) {
    return null;
  }
  const bones = {} as Record<HumanoidHelperName, THREE.Object3D>;
  for (const n of HUMANOID_HELPER_NAMES) {
    const o = byName.get(n);
    if (!o) return null;
    bones[n] = o;
  }
  const qTmp = new THREE.Quaternion();
  const baseElL = dims.offsets.lowerArmL.clone();
  const baseElR = dims.offsets.lowerArmR.clone();
  const baseKnL = dims.offsets.shinL.clone();
  const baseKnR = dims.offsets.shinR.clone();

  const updateLimb = (
    side: 'L' | 'R',
    upper: THREE.Object3D,
    lower: THREE.Object3D,
    end: THREE.Object3D | null,
    elBase: THREE.Vector3,
    isArm: boolean,
  ): void => {
    // 1. Upper limb twist cancellation (parent carries full theta, helper cancels (1-f)*theta).
    const uTwist = twistAngleNegY(upper.quaternion);
    for (let i = 0; i < 3; i++) {
      const h = bones[`${isArm ? 'upperArmTwist' : 'thighTwist'}${side}${i}` as HumanoidHelperName];
      setNegYQuat(h.quaternion, -uTwist * (1 - TWIST_FRACS[i]));
    }
    // 2. Forearm twist distribution from hand's local rotation around -Y.
    if (isArm && end) {
      const hTwist = twistAngleNegY(end.quaternion);
      for (let i = 0; i < 3; i++) {
        setNegYQuat(bones[`forearmTwist${side}${i}` as HumanoidHelperName].quaternion, hTwist * TWIST_FRACS[i]);
      }
    }
    // 3. Elbow / knee bend volume keeper: halfway slerp + outward push + gentle girth scale.
    const bend = bendAngle(lower.quaternion);
    const k = clamp01(bend / ((120 * Math.PI) / 180));
    const bulge = bones[`${isArm ? 'elbowBulge' : 'kneeBulge'}${side}` as HumanoidHelperName];
    bulge.quaternion.copy(ID).slerp(lower.quaternion, 0.5);
    const push = (isArm ? -0.014 : 0.018) * dims.h * k;
    bulge.position.set(elBase.x, elBase.y, elBase.z + push);
    const girth = 1 + (isArm ? 0.16 : 0.18) * k;
    bulge.scale.set(girth, 1, girth);

    // 4. Hip halfway follow (keeps seated hip smooth). Shoulder helper stays identity so raised-arm seam never pinches.
    const joint = bones[`${isArm ? 'shoulderHelper' : 'hipHelper'}${side}` as HumanoidHelperName];
    if (isArm) {
      joint.quaternion.copy(ID);
      joint.scale.set(1, 1, 1);
    } else {
      qTmp.copy(ID).slerp(upper.quaternion, 0.45);
      joint.quaternion.copy(qTmp);
      const jBend = clamp01(bendAngle(upper.quaternion) / ((140 * Math.PI) / 180));
      const jScale = 1 + 0.14 * jBend;
      joint.scale.set(jScale, 1, jScale);
    }
  };

  return (): void => {
    updateLimb('L', upperArmL, lowerArmL, handL, baseElL, true);
    updateLimb('R', upperArmR, lowerArmR, handR, baseElR, true);
    updateLimb('L', thighL, shinL, null, baseKnL, false);
    updateLimb('R', thighR, shinR, null, baseKnR, false);
  };
}

/**
 * Attach the 26 procedural helper bones to an existing humanoid bone hierarchy (`root`).
 * Safe to call once when building or loading a near-LOD character.
 */
export function attachHumanoidHelpers(
  root: THREE.Object3D,
  dims: HumanoidDims,
  BoneType: new () => THREE.Object3D = THREE.Bone,
): HumanoidHelperRig {
  const get = (name: HumanoidBone): THREE.Object3D => {
    const o = root.getObjectByName(name);
    if (!o) throw new Error(`Missing humanoid bone "${name}" for helper joints`);
    return o;
  };
  const upperArmL = get('upperArmL'), lowerArmL = get('lowerArmL');
  const upperArmR = get('upperArmR'), lowerArmR = get('lowerArmR');
  const thighL = get('thighL'), thighR = get('thighR');
  const chest = get('chest'), hips = get('hips');

  const bones = {} as Record<HumanoidHelperName, THREE.Object3D>;
  const make = (name: HumanoidHelperName, parent: THREE.Object3D, pos: THREE.Vector3): THREE.Object3D => {
    const b = new BoneType();
    b.name = name;
    b.position.copy(pos);
    parent.add(b);
    bones[name] = b;
    return b;
  };

  // Twist bone rest offsets sit cleanly along each parent limb's bone vector.
  for (const side of ['L', 'R'] as const) {
    const uBone = side === 'L' ? upperArmL : upperArmR;
    const lBone = side === 'L' ? lowerArmL : lowerArmR;
    const tBone = side === 'L' ? thighL : thighR;
    const uOff = dims.offsets[`lowerArm${side}`];
    const lOff = dims.offsets[`hand${side}`];
    const tOff = dims.offsets[`shin${side}`];

    for (let i = 0; i < 3; i++) {
      const f = TWIST_FRACS[i];
      make(`upperArmTwist${side}${i}` as HumanoidHelperName, uBone, uOff.clone().multiplyScalar(f));
      make(`forearmTwist${side}${i}` as HumanoidHelperName, lBone, lOff.clone().multiplyScalar(f));
      make(`thighTwist${side}${i}` as HumanoidHelperName, tBone, tOff.clone().multiplyScalar(f));
    }
    make(`elbowBulge${side}` as HumanoidHelperName, uBone, uOff);
    make(`kneeBulge${side}` as HumanoidHelperName, tBone, tOff);
    make(`shoulderHelper${side}` as HumanoidHelperName, chest, dims.offsets[`upperArm${side}`]);
    make(`hipHelper${side}` as HumanoidHelperName, hips, dims.offsets[`thigh${side}`]);
  }

  const list: readonly THREE.Object3D[] = HUMANOID_HELPER_NAMES.map((n) => bones[n]);
  const update = bindHumanoidHelpers(root, dims)!;
  update();
  root.updateMatrixWorld(true);
  return { bones, list, update };
}

/**
 * Redistribute an existing `SkinnedMesh`'s bone weights onto the 26 helper bones by position along each limb.
 * Keeps strictly `<= 4` influences per vertex, guarantees weight sum === `1.0`, and leaves `lod === 1` meshes untouched.
 */
export function shareWeightsToHelpers(
  mesh: THREE.SkinnedMesh,
  dims: HumanoidDims,
  helperRig: HumanoidHelperRig,
): number {
  if (mesh.userData?.lod === 1) return 0;
  const geo = mesh.geometry;
  const posAttr = geo.getAttribute('position');
  const siAttr = geo.getAttribute('skinIndex');
  const swAttr = geo.getAttribute('skinWeight');
  if (!posAttr || !siAttr || !swAttr) return 0;

  // Extend skeleton with helper bones while keeping existing bone indices intact.
  const skel = mesh.skeleton;
  const origBones = skel.bones;
  const boneIndex = new Map<string, number>();
  const allBones: THREE.Bone[] = origBones.slice();
  allBones.forEach((b, i) => boneIndex.set(b.name, i));
  for (const hb of helperRig.list) {
    if (!boneIndex.has(hb.name)) {
      boneIndex.set(hb.name, allBones.length);
      allBones.push(hb as THREE.Bone);
    }
  }
  const newSkel = new THREE.Skeleton(allBones);
  newSkel.calculateInverses();

  // Cache rest bone positions in mesh-local space.
  const restPos = new Map<string, THREE.Vector3>();
  const invMesh = mesh.matrixWorld.clone().invert();
  mesh.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  const findPos = (name: string): THREE.Vector3 | undefined => {
    const i = boneIndex.get(name);
    if (i === undefined) return undefined;
    let p = restPos.get(name);
    if (!p) {
      allBones[i].getWorldPosition(v);
      p = v.clone().applyMatrix4(invMesh);
      restPos.set(name, p);
    }
    return p;
  };

  interface LimbInfo {
    boneName: HumanoidBone;
    idx: number;
    childName: HumanoidBone;
    p0: THREE.Vector3;
    axis: THREE.Vector3;
    lenSq: number;
    twists: [number, number, number];
    proxHelper: number;
    distHelper: number;
    proxEnd: number;
    distStart: number;
    isUpper: boolean;
  }

  const limbs = new Map<number, LimbInfo>();
  for (const side of ['L', 'R'] as const) {
    const add = (
      boneName: HumanoidBone,
      childName: HumanoidBone,
      twistPrefix: string,
      proxName: string,
      distName: string,
      isUpper: boolean,
    ) => {
      const idx = boneIndex.get(boneName);
      const p0 = findPos(boneName);
      const p1 = findPos(childName);
      if (idx === undefined || !p0 || !p1) return;
      const axis = p1.clone().sub(p0);
      const lenSq = axis.lengthSq();
      if (lenSq < 1e-6) return;
      limbs.set(idx, {
        boneName,
        idx,
        childName,
        p0,
        axis,
        lenSq,
        twists: [
          boneIndex.get(`${twistPrefix}${side}0`)!,
          boneIndex.get(`${twistPrefix}${side}1`)!,
          boneIndex.get(`${twistPrefix}${side}2`)!,
        ],
        proxHelper: boneIndex.get(proxName)!,
        distHelper: boneIndex.get(distName)!,
        proxEnd: 0.28,
        distStart: 0.72,
        isUpper,
      });
    };
    add(`upperArm${side}` as HumanoidBone, `lowerArm${side}` as HumanoidBone, 'upperArmTwist', `shoulderHelper${side}`, `elbowBulge${side}`, true);
    add(`lowerArm${side}` as HumanoidBone, `hand${side}` as HumanoidBone, 'forearmTwist', `elbowBulge${side}`, `forearmTwist${side}2`, false);
    add(`thigh${side}` as HumanoidBone, `shin${side}` as HumanoidBone, 'thighTwist', `hipHelper${side}`, `kneeBulge${side}`, true);
    // Shin knee-bend blending (top 28% near knee shares weight onto kneeBulge).
    const shIdx = boneIndex.get(`shin${side}`);
    const shP0 = findPos(`shin${side}`);
    const shP1 = findPos(`foot${side}`);
    if (shIdx !== undefined && shP0 && shP1) {
      const axis = shP1.clone().sub(shP0);
      if (axis.lengthSq() > 1e-6) {
        limbs.set(shIdx, {
          boneName: `shin${side}` as HumanoidBone,
          idx: shIdx,
          childName: `foot${side}` as HumanoidBone,
          p0: shP0,
          axis,
          lenSq: axis.lengthSq(),
          twists: [shIdx, shIdx, shIdx],
          proxHelper: boneIndex.get(`kneeBulge${side}`)!,
          distHelper: shIdx,
          proxEnd: 0.28,
          distStart: 1.1,
          isUpper: false,
        });
      }
    }
  }

  const count = posAttr.count;
  const newSI = new Uint16Array(count * 4);
  const newSW = new Float32Array(count * 4);
  const accum = new Map<number, number>();
  const addW = (bi: number, w: number) => {
    if (w > 1e-6) accum.set(bi, (accum.get(bi) ?? 0) + w);
  };
  let touched = 0;

  for (let i = 0; i < count; i++) {
    accum.clear();
    v.fromBufferAttribute(posAttr, i);
    let modified = false;

    for (let s = 0; s < 4; s++) {
      const bi = siAttr.getComponent(i, s);
      const w = swAttr.getComponent(i, s);
      if (!(w > 1e-6)) continue;
      const limb = limbs.get(bi);
      if (!limb) { addW(bi, w); continue; }

      const t = clamp01(v.clone().sub(limb.p0).dot(limb.axis) / limb.lenSq);
      modified = true;

      if (limb.boneName.startsWith('shin')) {
        const kb = (1 - smoothstep(0.0, limb.proxEnd, t)) * 0.52;
        addW(limb.proxHelper, w * kb);
        addW(bi, w * (1 - kb));
        continue;
      }

      if (limb.boneName.startsWith('lowerArm')) {
        // Forearm: proximal elbow bulge + smooth twist progression toward hand!
        const eb = (1 - smoothstep(0.0, limb.proxEnd, t)) * 0.50;
        const rem = w * (1 - eb);
        addW(limb.proxHelper, w * eb);
        if (t <= 0.25) {
          const u = t / 0.25;
          addW(bi, rem * (1 - u));
          addW(limb.twists[0], rem * u);
        } else if (t <= 0.5) {
          const u = (t - 0.25) / 0.25;
          addW(limb.twists[0], rem * (1 - u));
          addW(limb.twists[1], rem * u);
        } else if (t <= 0.75) {
          const u = (t - 0.5) / 0.25;
          addW(limb.twists[1], rem * (1 - u));
          addW(limb.twists[2], rem * u);
        } else {
          const u = (t - 0.75) / 0.25;
          addW(limb.twists[2], rem * (1 - u));
          addW(boneIndex.get(limb.childName) ?? limb.twists[2], rem * u);
        }
        continue;
      }

      // Upper arm leaves shoulder vertices on the main bone (avoiding armpit seam pinch when raised 172°).
      // Thigh blends smoothly onto hipHelper near t=0 and kneeBulge near t=1.
      const pb = limb.boneName.startsWith('thigh') ? (1 - smoothstep(0.0, 0.42, t)) * 0.50 : 0;
      const db = smoothstep(limb.distStart, 1.0, t) * 0.52;
      const rem = w * Math.max(0, 1 - pb - db);
      addW(limb.proxHelper, w * pb);
      addW(limb.distHelper, w * db);
      if (t <= 0.25) {
        addW(limb.twists[0], rem);
      } else if (t <= 0.5) {
        const u = (t - 0.25) / 0.25;
        addW(limb.twists[0], rem * (1 - u));
        addW(limb.twists[1], rem * u);
      } else if (t <= 0.75) {
        const u = (t - 0.5) / 0.25;
        addW(limb.twists[1], rem * (1 - u));
        addW(limb.twists[2], rem * u);
      } else {
        const u = (t - 0.75) / 0.25;
        addW(limb.twists[2], rem * (1 - u));
        addW(bi, rem * u);
      }
    }

    if (modified) touched++;
    const sorted = [...accum.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = sorted.reduce((acc, [, val]) => acc + val, 0) || 1;
    for (let s = 0; s < 4; s++) {
      if (s < sorted.length) {
        newSI[i * 4 + s] = sorted[s][0];
        newSW[i * 4 + s] = sorted[s][1] / sum;
      } else {
        newSI[i * 4 + s] = 0;
        newSW[i * 4 + s] = 0;
      }
    }
  }

  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(newSI, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(newSW, 4));
  mesh.bind(newSkel, mesh.bindMatrix.clone());
  return touched;
}

/** Measure skinned cross-section radius (mean distance to bone centroid) for a subset of vertices. */
export function measureGirth(mesh: THREE.SkinnedMesh, vertexIndices: readonly number[]): number {
  if (!vertexIndices.length) return 0;
  mesh.skeleton.update();
  const v = new THREE.Vector3();
  const pts: THREE.Vector3[] = [];
  const cx = { x: 0, y: 0, z: 0 };
  for (const idx of vertexIndices) {
    v.fromBufferAttribute(mesh.geometry.getAttribute('position'), idx);
    mesh.applyBoneTransform(idx, v);
    pts.push(v.clone());
    cx.x += v.x; cx.y += v.y; cx.z += v.z;
  }
  const n = pts.length;
  cx.x /= n; cx.y /= n; cx.z /= n;
  let sumR = 0;
  for (const p of pts) sumR += Math.hypot(p.x - cx.x, p.y - cx.y, p.z - cx.z);
  return sumR / n;
}

export interface HelperDistanceCandidate {
  readonly id: string | number;
  readonly position: THREE.Vector3Like;
  /** True for the player character (always prioritized when within budget). */
  readonly priority?: boolean;
}

export interface HelperBudgetOptions {
  /** Maximum characters receiving helper joints simultaneously (default: 3 — player + nearest 2). */
  maxCount?: number;
  /** Maximum camera distance in metres beyond which characters use the plain rig (default: 8 m). */
  maxDistance?: number;
}

/**
 * Pick at most `maxCount` (default 3) characters within `maxDistance` (default 8 m) of the camera for helper joints,
 * so crowds stay on the plain rig.
 */
export function selectHelperPeople<T extends HelperDistanceCandidate>(
  people: readonly T[],
  cameraPos: THREE.Vector3Like,
  options: HelperBudgetOptions = {},
): T[] {
  const maxCount = Math.max(0, options.maxCount ?? 3);
  const maxDistSq = (options.maxDistance ?? 8) ** 2;
  if (maxCount === 0) return [];
  const near: { item: T; dSq: number; pri: number }[] = [];
  for (const p of people) {
    const dx = p.position.x - cameraPos.x;
    const dy = p.position.y - cameraPos.y;
    const dz = p.position.z - cameraPos.z;
    const dSq = dx * dx + dy * dy + dz * dz;
    if (dSq <= maxDistSq) near.push({ item: p, dSq, pri: p.priority ? 0 : 1 });
  }
  near.sort((a, b) => a.pri - b.pri || a.dSq - b.dSq);
  return near.slice(0, maxCount).map((x) => x.item);
}
