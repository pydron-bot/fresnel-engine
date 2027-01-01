/**
 * Car-entry (mirrored RHD -> LHD, false start removed, steady final 1.5 s driving pose) and
 * apple-pickup (frames 71..143 side shot only) video-motion converters for Job 336.
 *
 * Raw video clips stay strictly outside git, `main`, `feat/*`, and published bundles.
 */
import * as THREE from 'three';
import { AnimLimb } from '../../src/animation/ik';
import { AnimModel, ANIM_STRIDE, type AnimSkeleton } from '../../src/animation/pose';
import { humanoidDims, HUMANOID_BONES, type HumanoidBone, type HumanoidDims, type HumanoidProportions } from '../../src/assets/humanoid/rig';
import { humanoidSkeleton } from '../../src/kits/characters/animatedPerson';
import type { MotionFile } from '../../examples/studio/motion/document';
import {
  bridgeLowVis,
  clamp,
  jitterMm,
  median,
  MP,
  oneEuro1D,
  smoothstep,
  toModelFrames,
  vdist,
  vmid,
  vscale,
  vsub,
  type MediaPipeClipJSON,
  type Vec3,
} from './convert';

const S = ANIM_STRIDE;

export interface ActionConvertMetrics {
  readonly kind: 'car' | 'apple';
  readonly frames: number;
  readonly sourceRange: readonly [number, number];
  readonly mirrored: boolean;
  readonly fps: number;
  readonly deLeanDeg: number;
  readonly jitterMmBefore: { readonly shoulders: number; readonly wrists: number; readonly knees: number };
  readonly jitterMmAfter: { readonly shoulders: number; readonly wrists: number; readonly knees: number };
  readonly minFootBelowFloorMm: number;
  readonly boneLengthErrorMm: number;
  readonly startKneeAheadCm: number;
  readonly endKneeAheadCm: number;
  readonly minHandHeightCm: number;
  readonly drivingHipCm?: number;
  readonly drivingWristSpreadCm?: number;
  readonly startHipXCm?: number;
  readonly maxHeadCrownCrossingM?: number;
  readonly minHandToTargetCm?: number;
}

export interface ActionConvertResult {
  readonly motion: MotionFile;
  readonly metrics: ActionConvertMetrics;
  readonly rawLandmarks: readonly (readonly [number, number, number][])[];
  readonly cleanedLandmarks: readonly (readonly [number, number, number][])[];
  readonly solvedBones: readonly Record<HumanoidBone, [number, number, number]>[];
}

export interface ConvertCarOptions {
  /** Target car seat hip height in metres (Curbside uses HIPS = 0.50 m above car floor; seat cushion ~0.42 m). */
  seatHipY?: number;
  /** Default `[48, 192]` cuts the false start lift at 1–2 s (frames ~24–46). */
  frameRange?: readonly [number, number];
  /** Default `true`: mirrors right-hand drive clip into left-hand drive (+X driver's left door). */
  mirror?: boolean;
  proportions?: HumanoidProportions;
  fps?: number;
}

export interface ConvertAppleOptions {
  /** Strict side-shot window: frames 71..143 inclusive (`[71, 144)`). Never mix shots! */
  frameRange?: readonly [number, number];
  /** Optional world-space grab target (e.g. ground apple `[−0.18, 0.055, 0.34]` or low-wall apple `[−0.18, 0.72, 0.38]`). */
  grabTarget?: readonly [number, number, number];
  /** Which hand reaches to `grabTarget` (default `'R'`). */
  grabHand?: 'L' | 'R';
  /** Smooth in/out blend window around the grab peak in seconds (default `0.2`). */
  grabBlendSec?: number;
  /** Optional squat scale (e.g. `0.22` when picking from a low wall at hip height, `1` for ground). */
  squatScale?: number;
  proportions?: HumanoidProportions;
  fps?: number;
}

/**
 * Arm-only IK grab target overlay (`Job 336`): smoothly leads the picking hand onto `target`
 * without altering the legs or hips, keeping bone lengths exact.
 */
export function applyGrabTarget(
  pose: Float64Array,
  model: AnimModel,
  armLimb: AnimLimb,
  side: 'L' | 'R',
  target: readonly [number, number, number],
  weight: number,
): void {
  if (weight <= 0.001) return;
  const s = side === 'L' ? 1 : -1;
  const handIdx = armLimb.end;
  const curO = handIdx * S;
  const curX = model.at[curO], curY = model.at[curO + 1], curZ = model.at[curO + 2];
  const gx = curX + (target[0] - curX) * weight;
  const gy = curY + (target[1] - curY) * weight;
  const gz = curZ + (target[2] - curZ) * weight;
  const goal = new Float64Array(7);
  const pole = new Float64Array([s * 0.48, -0.25, -0.35]);
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.35 * weight, 0, s * 0.08));
  goal[0] = gx; goal[1] = gy; goal[2] = gz;
  goal[3] = q.x; goal[4] = q.y; goal[5] = q.z; goal[6] = q.w;
  armLimb.solve(pose, model, goal, 0, pole, true);
}

function filterAndDeLean(
  slice: MediaPipeClipJSON['frames'],
  fps: number,
  mirror: boolean,
  faceRefSlice: readonly [number, number],
  standIndices: (filt: Vec3[][]) => number[],
) {
  const n = slice.length;
  const { pts: rawPts, vis } = toModelFrames(slice, mirror, faceRefSlice);
  const jBefore = {
    shoulders: jitterMm(rawPts, [MP.L_SH, MP.R_SH]),
    wrists: jitterMm(rawPts, [MP.L_WR, MP.R_WR]),
    knees: jitterMm(rawPts, [MP.L_KN, MP.R_KN]),
  };

  const filt: Vec3[][] = Array.from({ length: n }, () => Array.from({ length: 33 }, () => [0, 0, 0] as Vec3));
  const buf = new Float64Array(n);
  const vbuf = new Float64Array(n);
  for (let k = 0; k < 33; k++) {
    for (let i = 0; i < n; i++) vbuf[i] = vis[i][k];
    for (let c = 0; c < 3; c++) {
      for (let i = 0; i < n; i++) buf[i] = rawPts[i][k][c];
      const sm = oneEuro1D(bridgeLowVis(buf, vbuf, 0.4), fps, 1.5, 0.05, 1.0);
      for (let i = 0; i < n; i++) filt[i][k][c] = sm[i];
    }
  }

  const refStand = standIndices(filt);
  let ux = 0;
  let uy = 0;
  for (const i of refStand) {
    const sh = vmid(filt[i][MP.L_SH], filt[i][MP.R_SH]);
    const ak = vmid(filt[i][MP.L_AK], filt[i][MP.R_AK]);
    ux += sh[0] - ak[0];
    uy += sh[1] - ak[1];
  }
  const leanRad = Math.atan2(ux, uy);
  const cl = Math.cos(leanRad);
  const sl = Math.sin(leanRad);
  const deLean = (arr: Vec3[][]) => {
    for (let i = 0; i < arr.length; i++) {
      for (let k = 0; k < 33; k++) {
        const [x, y, z] = arr[i][k];
        arr[i][k] = [x * cl - y * sl, x * sl + y * cl, z];
      }
    }
  };
  const rawAligned: Vec3[][] = rawPts.map((f) => f.map((p) => [p[0], p[1], p[2]] as Vec3));
  deLean(rawAligned);
  deLean(filt);

  const standAnkleZ = median(refStand.map((i) => 0.5 * (filt[i][MP.L_AK][2] + filt[i][MP.R_AK][2])));
  const rawAnkleZ = median(refStand.map((i) => 0.5 * (rawAligned[i][MP.L_AK][2] + rawAligned[i][MP.R_AK][2])));
  const floorAlign = (arr: Vec3[][], zRef: number) =>
    arr.map((f) => {
      const zOff = -(0.5 * (f[MP.L_AK][2] + f[MP.R_AK][2]) - zRef);
      const yMin = Math.min(f[MP.L_HL][1], f[MP.R_HL][1]);
      return f.map((p) => [p[0], p[1] - yMin, p[2] + zOff] as Vec3);
    });

  return {
    rawLandmarks: floorAlign(rawAligned, rawAnkleZ),
    cleanedLandmarks: floorAlign(filt, standAnkleZ),
    filt,
    refStand,
    leanRad,
    jBefore,
  };
}

function compactClip(clipObj: THREE.AnimationClip) {
  const json = THREE.AnimationClip.toJSON(clipObj);
  json.duration = Math.round(json.duration * 1e4) / 1e4;
  for (const t of json.tracks) {
    t.times = Array.from(t.times, (v) => Math.round(v * 1e4) / 1e4);
    t.values = Array.from(t.values, (v) => Math.round(v * 1e4) / 1e4);
  }
  return json;
}

function buildClip(
  name: string,
  times: readonly number[],
  hipsPos: readonly number[],
  tracksByBone: Map<HumanoidBone, number[]>,
  i0: number,
  i1: number,
): THREE.AnimationClip {
  const n = times.length;
  const count = Math.max(2, i1 - i0 + 1);
  const t0 = times[i0];
  const tArr = new Float32Array(count);
  const hpArr = new Float32Array(count * 3);
  for (let j = 0; j < count; j++) {
    const k = Math.min(n - 1, i0 + j);
    tArr[j] = times[k] - t0;
    hpArr[j * 3] = hipsPos[k * 3];
    hpArr[j * 3 + 1] = hipsPos[k * 3 + 1];
    hpArr[j * 3 + 2] = hipsPos[k * 3 + 2];
  }
  const tracks: THREE.KeyframeTrack[] = [new THREE.VectorKeyframeTrack('hips.position', tArr, hpArr)];
  for (const b of HUMANOID_BONES) {
    if (b === 'root') continue;
    const src = tracksByBone.get(b)!;
    const arr = new Float32Array(count * 4);
    for (let j = 0; j < count; j++) {
      const k = Math.min(n - 1, i0 + j);
      arr[j * 4] = src[k * 4];
      arr[j * 4 + 1] = src[k * 4 + 1];
      arr[j * 4 + 2] = src[k * 4 + 2];
      arr[j * 4 + 3] = src[k * 4 + 3];
    }
    tracks.push(new THREE.QuaternionKeyframeTrack(`${b}.quaternion`, tArr, arr));
  }
  return new THREE.AnimationClip(name, tArr[count - 1], tracks);
}

function hipAboveFloor(f: Vec3[]): number {
  return 0.5 * (f[MP.L_HI][1] + f[MP.R_HI][1]) - Math.min(f[MP.L_HL][1], f[MP.R_HL][1]);
}

function setLocalFromWorld(
  skeleton: AnimSkeleton,
  model: AnimModel,
  pose: Float64Array,
  boneName: HumanoidBone,
  worldQ: THREE.Quaternion,
  qParent: THREE.Quaternion,
  qLocal: THREE.Quaternion,
) {
  const bi = skeleton.bone(boneName);
  const pi = skeleton.parents[bi];
  if (pi >= 0) {
    const po = pi * S + 3;
    qParent.set(model.at[po], model.at[po + 1], model.at[po + 2], model.at[po + 3]);
    qLocal.copy(qParent).invert().multiply(worldQ).normalize();
  } else {
    qLocal.copy(worldQ).normalize();
  }
  const o = bi * S + 3;
  pose[o] = qLocal.x;
  pose[o + 1] = qLocal.y;
  pose[o + 2] = qLocal.z;
  pose[o + 3] = qLocal.w;
  model.updateSome(pose, [bi]);
}

function blendPoseToRest(
  pose: Float64Array,
  hipIndex: number,
  hipsRest: readonly [number, number, number],
  boneIndices: Record<HumanoidBone, number>,
  w: number,
  qLocal: THREE.Quaternion,
  qCur: THREE.Quaternion,
) {
  if (w >= 1) return;
  pose[hipIndex * S + 0] = hipsRest[0] + (pose[hipIndex * S + 0] - hipsRest[0]) * w;
  pose[hipIndex * S + 1] = hipsRest[1] + (pose[hipIndex * S + 1] - hipsRest[1]) * w;
  pose[hipIndex * S + 2] = hipsRest[2] + (pose[hipIndex * S + 2] - hipsRest[2]) * w;
  for (const b of HUMANOID_BONES) {
    if (b === 'root') continue;
    const o = boneIndices[b] * S + 3;
    qLocal.set(0, 0, 0, 1);
    qCur.set(pose[o], pose[o + 1], pose[o + 2], pose[o + 3]);
    qLocal.slerp(qCur, w).normalize();
    pose[o] = qLocal.x;
    pose[o + 1] = qLocal.y;
    pose[o + 2] = qLocal.z;
    pose[o + 3] = qLocal.w;
  }
}

/**
 * Convert `car.mp4` pose JSON into a mirrored (LHD) boarding + steady driving `fresnel-motion-v1` file.
 * Defaults slice `[48, 192)` to cut the false-start foot lift at 1–2 s while keeping the clean standing
 * lead-in, leg-in ducked entry, and final 1.5 s steady driving pose.
 */
export function convertCarMotion(clip: MediaPipeClipJSON, options: ConvertCarOptions = {}): ActionConvertResult {
  const fps = options.fps ?? clip.fps ?? 24;
  const [start, end] = options.frameRange ?? [48, Math.min(clip.frames.length, 192)];
  const mirror = options.mirror ?? true;
  const seatHipY = options.seatHipY ?? 0.50;
  const slice = clip.frames.slice(start, end);
  if (slice.length < 48) throw new RangeError('Car clip too short after cutting false start');
  const n = slice.length;

  const dims: HumanoidDims = humanoidDims(options.proportions);
  const skeleton = humanoidSkeleton(dims);

  // Align forward (+Z) to the seated driving pose at the end of the clip (never the doorway side-turn).
  const driveRefStart = Math.max(0, n - Math.round(fps * 1.5));
  const { rawLandmarks, cleanedLandmarks, filt, refStand, leanRad, jBefore } = filterAndDeLean(
    slice,
    fps,
    mirror,
    [driveRefStart, n],
    () => [...Array(Math.min(10, n)).keys()],
  );

  const clipThigh = median(filt.flatMap((f) => [vdist(f[MP.L_HI], f[MP.L_KN]), vdist(f[MP.R_HI], f[MP.R_KN])]));
  const clipShin = median(filt.flatMap((f) => [vdist(f[MP.L_KN], f[MP.L_AK]), vdist(f[MP.R_KN], f[MP.R_AK])]));
  const clipUpperArm = median(filt.flatMap((f) => [vdist(f[MP.L_SH], f[MP.L_EL]), vdist(f[MP.R_SH], f[MP.R_EL])]));
  const clipLowerArm = median(filt.flatMap((f) => [vdist(f[MP.L_EL], f[MP.L_WR]), vdist(f[MP.R_EL], f[MP.R_WR])]));
  const legScale = (dims.thigh + dims.shin) / Math.max(0.2, clipThigh + clipShin);
  const armScale = (dims.upperArm + dims.lowerArm) / Math.max(0.2, clipUpperArm + clipLowerArm);

  const clipStandHip = median(refStand.map((i) => hipAboveFloor(filt[i])));
  const clipDriveHip = median(filt.slice(driveRefStart).map(hipAboveFloor));
  const clipDropSpan = Math.max(0.15, clipStandHip - clipDriveHip);
  const dropCurve = filt.map((f) => clamp((clipStandHip - hipAboveFloor(f)) / clipDropSpan, 0, 1));

  // Facing yaw smoothly turns from facing into the doorway (-90 deg) to facing forward along the car (+Z, 0 deg).
  const driveFrames = filt.slice(driveRefStart);
  const steadyLen = Math.max(12, Math.round(fps * 1.5));
  const steadyStart = Math.max(0, n - steadyLen);
  const hipBaseYaw = (f: Vec3[]) => {
    const sh = vsub(f[MP.L_SH], f[MP.R_SH]);
    const h = vsub(f[MP.L_HI], f[MP.R_HI]);
    const lx = 0.5 * (sh[0] + h[0]);
    const lz = 0.5 * (sh[2] + h[2]);
    // +X is person's left; facing +Z has left vector (+1, 0, 0).
    return Math.atan2(-lz, lx);
  };
  const driveYawRef = median(driveFrames.map(hipBaseYaw));

  // Solve on exact humanoid skeleton with AnimLimb 2-bone IK.
  const legL = new AnimLimb(skeleton, 'thighL', 'shinL', 'footL');
  const legR = new AnimLimb(skeleton, 'thighR', 'shinR', 'footR');
  const armL = new AnimLimb(skeleton, 'upperArmL', 'lowerArmL', 'handL');
  const armR = new AnimLimb(skeleton, 'upperArmR', 'lowerArmR', 'handR');

  const model = new AnimModel(skeleton);
  const pose = skeleton.pose();
  const times: number[] = [];
  const hipsPos: number[] = [];
  const tracksByBone = new Map<HumanoidBone, number[]>();
  for (const b of HUMANOID_BONES) tracksByBone.set(b, []);
  const solvedBones: Record<HumanoidBone, Vec3>[] = [];

  const hipIndex = skeleton.bone('hips');
  const boneIndices = Object.fromEntries(HUMANOID_BONES.map((b) => [b, skeleton.bone(b)])) as Record<HumanoidBone, number>;
  const tmpGoal = new Float64Array(7);
  const tmpPole = new Float64Array(3);
  const tmpQ = new THREE.Quaternion();
  const tmpQParent = new THREE.Quaternion();
  const tmpQWorld = new THREE.Quaternion();
  const tmpQLocal = new THREE.Quaternion();
  const tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');

  // Target driving pose targets: feet on the car floor pedals (below seat cushion!), hands at 10-and-2 on steering wheel.
  const driveFootZ = 0.56 * dims.h;
  const driveFootY = 0.20 * dims.h;
  const driveFootX = 0.14 * dims.h;
  const driveWheelY = seatHipY + 0.37 * dims.h;
  const driveWheelZ = 0.36 * dims.h;
  const driveWheelX = 0.175 * dims.h;

  // Curbside sedan profile (`coachwork.ts:15`): half-width out=0.95, seat x=0.40 -> outer sill sits at x=+0.55 m,
  // roof rail at y=1.415 m in seat-centered space (`x=0` at driver seat center).
  const SILL_X = 0.55;
  const STAND_OUTSIDE_X = 0.90;
  const ROOF_RAIL_Y = 1.415;
  const HEAD_CROWN = 0.145;
  const restHipX = Math.abs(dims.offsets.thighL.x);
  const entryEnd = Math.min(steadyStart, Math.round(n * 0.62));
  let maxBoneErrMm = 0;
  let minFootBelowFloorMm = 0;
  let minHandHeightCm = Infinity;
  let maxHeadCrownCrossingM = 0;
  const edgeFrames = Math.max(2, Math.round(fps * 0.25));
  const rawClip = new Array<number>(n);

  // Measure clip foot lift relative to lowest heel while standing/entering.
  const lStandAkY = median(refStand.map((i) => filt[i][MP.L_AK][1] - Math.min(filt[i][MP.L_HL][1], filt[i][MP.R_HL][1])));
  const rStandAkY = median(refStand.map((i) => filt[i][MP.R_AK][1] - Math.min(filt[i][MP.L_HL][1], filt[i][MP.R_HL][1])));

  for (let i = 0; i < n; i++) {
    const f = filt[i];
    const drop = dropCurve[i];
    const settle = smoothstep(entryEnd - 10, steadyStart + 2, i);
    const stepT = smoothstep(Math.round(fps * 0.18), entryEnd, i);
    // Lateral entry stays outside until the leading leg clears the sill, then slides hips smoothly into the seat (x=0)
    // so both legs move together naturally without a wide split across the door frame.
    const enterLat = smoothstep(0.24, 0.80, stepT);
    const hipX = STAND_OUTSIDE_X * (1 - enterLat);
    // Smooth turn from facing sideways into the door (-pi/2) to facing forward along +Z (0).
    const bodyYaw = (1 - settle) * clamp(hipBaseYaw(f) - driveYawRef, -1.45, 0.35);
    times.push(i / fps);
    pose.set(skeleton.rest);

    // Crouch hips low early while crossing the door opening so head crown stays strictly under the 1.415 m roof rail!
    const crossDoor = smoothstep(0.06, 0.28, stepT) * (1 - settle);
    const crouchDrop = Math.max(drop, crossDoor * 0.74);
    const hipY = dims.hipY - (dims.hipY - seatHipY) * crouchDrop;
    const hipZ = -0.05 * Math.sin(drop * Math.PI);
    rawClip[i] = bodyYaw;
    pose[hipIndex * S + 0] = hipX;
    pose[hipIndex * S + 1] = hipY;
    pose[hipIndex * S + 2] = hipZ;

    // Duck torso and head deeply under the 1.415 m sedan roof rail from door entry until seated (never worse than BoardLeft!).
    const midHip = vmid(f[MP.L_HI], f[MP.R_HI]);
    const midSh = vmid(f[MP.L_SH], f[MP.R_SH]);
    const trunk = vsub(midSh, midHip);
    const rawPitch = clamp(Math.atan2(trunk[2], Math.max(0.05, trunk[1])), -0.15, 0.85);
    const duckEnv = smoothstep(0.10, 0.30, stepT) * (1 - smoothstep(0.76, 0.98, settle));
    const trunkPitch = rawPitch * (1 - settle) * 0.45 + duckEnv * 0.92 + 0.12 * settle;
    const headPitch = -0.22 * duckEnv - 0.08 * settle;

    model.update(pose);
    setLocalFromWorld(skeleton, model, pose, 'hips', tmpQ.setFromEuler(tmpEuler.set(trunkPitch * 0.26, bodyYaw, 0)), tmpQParent, tmpQLocal);
    setLocalFromWorld(skeleton, model, pose, 'spine', tmpQ.setFromEuler(tmpEuler.set(trunkPitch * 0.62, bodyYaw, 0)), tmpQParent, tmpQLocal);
    setLocalFromWorld(skeleton, model, pose, 'chest', tmpQ.setFromEuler(tmpEuler.set(trunkPitch * 0.96, bodyYaw, 0)), tmpQParent, tmpQLocal);
    setLocalFromWorld(skeleton, model, pose, 'neck', tmpQ.setFromEuler(tmpEuler.set(trunkPitch * 0.50 + headPitch * 0.35, bodyYaw, 0)), tmpQParent, tmpQLocal);
    setLocalFromWorld(skeleton, model, pose, 'head', tmpQ.setFromEuler(tmpEuler.set(headPitch, bodyYaw, 0)), tmpQParent, tmpQLocal);
    model.update(pose);

    // Guarantee exact geometric clearance under Curbside sedan's 1.415 m roof rail while crossing the doorway.
    const headIdx = boneIndices.head * S;
    if (hipX < STAND_OUTSIDE_X - 0.05 && hipX > 0.05) {
      const crown = model.at[headIdx + 1] + HEAD_CROWN;
      const limit = ROOF_RAIL_Y - 0.04;
      if (crown > limit) {
        pose[hipIndex * S + 1] -= crown - limit;
        model.update(pose);
      }
      maxHeadCrownCrossingM = Math.max(maxHeadCrownCrossingM, model.at[headIdx + 1] + HEAD_CROWN);
    }

    // Legs: stand OUTSIDE at hipX = +0.90 m, lift leading leg (R after mirroring) over the +0.55 m sill first,
    // follow promptly with trailing leg (L) as hips slide inward (clamped relative to hipX so knees never do a wide split!).
    legL.soft = legR.soft = 0.001 + 0.024 * smoothstep(0.15, 0.45, crouchDrop);
    const yMin = Math.min(f[MP.L_HL][1], f[MP.R_HL][1]);
    for (const side of ['L', 'R'] as const) {
      const s = side === 'L' ? 1 : -1;
      const limb = side === 'L' ? legL : legR;
      const akIdx = side === 'L' ? MP.L_AK : MP.R_AK;
      const standAkY = side === 'L' ? lStandAkY : rStandAkY;
      // Mirroring swapped RHD -> LHD so far leg entering over the sill first is R (s = -1).
      const leadLift = Math.max(0, (f[akIdx][1] - yMin - standAkY) * legScale);
      const stepPhase = side === 'R' ? smoothstep(0.06, 0.56, stepT) : smoothstep(0.28, 0.80, stepT);
      const sillArc = Math.sin(stepPhase * Math.PI) * (side === 'R' ? 0.30 : 0.28);
      const footLiftY = Math.max(dims.ankle + 0.002 + clamp(leadLift, 0, 0.42 * dims.h) * (1 - settle), dims.ankle + sillArc * (1 - settle));
      const startFootX = STAND_OUTSIDE_X + s * restHipX;
      const endFootX = s * driveFootX;
      const rawGx = startFootX + (endFootX - startFootX) * stepPhase;
      const gx = hipX + clamp(rawGx - hipX, -0.34, 0.34);
      const gy = Math.max(dims.ankle, footLiftY * (1 - settle) + driveFootY * settle);
      const gz = Math.max(0, (side === 'R' ? 0.26 : 0.16) * Math.sin(stepPhase * Math.PI) * (1 - settle)) + driveFootZ * Math.max(settle, smoothstep(0.25, 0.85, stepPhase) * drop);

      tmpPole[0] = s * (0.12 + 0.18 * settle);
      tmpPole[1] = 0.15 * settle;
      tmpPole[2] = 1.0;
      tmpGoal[0] = gx;
      tmpGoal[1] = gy;
      tmpGoal[2] = gz;
      tmpQWorld.setFromEuler(tmpEuler.set(-0.14 * settle, s * 0.05, 0));
      tmpGoal[3] = tmpQWorld.x;
      tmpGoal[4] = tmpQWorld.y;
      tmpGoal[5] = tmpQWorld.z;
      tmpGoal[6] = tmpQWorld.w;
      limb.solve(pose, model, tmpGoal, 0, tmpPole, true);
    }
    void SILL_X;

    // Arms: follow clip wrists smoothly onto a steady 10-and-2 steering wheel grip!
    for (const side of ['L', 'R'] as const) {
      const s = side === 'L' ? 1 : -1;
      const limb = side === 'L' ? armL : armR;
      const shIdx = side === 'L' ? MP.L_SH : MP.R_SH;
      const wrIdx = side === 'L' ? MP.L_WR : MP.R_WR;
      const elIdx = side === 'L' ? MP.L_EL : MP.R_EL;
      const uB = limb.upper * S;
      const shW: Vec3 = [model.at[uB], model.at[uB + 1], model.at[uB + 2]];
      const relWr = vscale(vsub(f[wrIdx], f[shIdx]), armScale);
      const relEl = vscale(vsub(f[elIdx], f[shIdx]), armScale);

      const freeX = shW[0] + relWr[0];
      const freeY = shW[1] + relWr[1];
      const freeZ = shW[2] + relWr[2];
      // Blend toward wheel grip steadily as seated/driving kicks in.
      const wheelW = Math.max(settle, smoothstep(0.65, 0.98, drop) * smoothstep(0.55, 0.85, stepT));
      const gx = freeX + (s * driveWheelX - freeX) * wheelW;
      const gy = freeY + (driveWheelY - freeY) * wheelW;
      const gz = freeZ + (driveWheelZ - freeZ) * wheelW;

      tmpPole[0] = s * Math.max(0.45, Math.abs(relEl[0]) * 2 + 0.35);
      tmpPole[1] = -0.35;
      tmpPole[2] = -0.35;
      tmpQWorld.setFromEuler(tmpEuler.set(-0.65 * wheelW, -s * 0.25 * wheelW, s * 0.12));
      tmpGoal[0] = gx;
      tmpGoal[1] = gy;
      tmpGoal[2] = gz;
      tmpGoal[3] = tmpQWorld.x;
      tmpGoal[4] = tmpQWorld.y;
      tmpGoal[5] = tmpQWorld.z;
      tmpGoal[6] = tmpQWorld.w;
      limb.solve(pose, model, tmpGoal, 0, tmpPole, true);
    }

    // Blend first 0.25 s cleanly into straight rest standing pose OUTSIDE the door sill (+0.90 m)!
    const startW = i < edgeFrames ? smoothstep(0, edgeFrames, i) : 1;
    blendPoseToRest(pose, hipIndex, [STAND_OUTSIDE_X, dims.hipY, 0], boneIndices, startW, tmpQLocal, tmpQWorld);
    model.update(pose);

    hipsPos.push(pose[hipIndex * S], pose[hipIndex * S + 1], pose[hipIndex * S + 2]);
    const snap = {} as Record<HumanoidBone, Vec3>;
    for (const b of HUMANOID_BONES) {
      const bi = boneIndices[b];
      const o = bi * S;
      snap[b] = [model.at[o], model.at[o + 1], model.at[o + 2]];
      const tr = tracksByBone.get(b)!;
      let qx = pose[o + 3], qy = pose[o + 4], qz = pose[o + 5], qw = pose[o + 6];
      if (tr.length >= 4) {
        const dot = tr[tr.length - 4] * qx + tr[tr.length - 3] * qy + tr[tr.length - 2] * qz + tr[tr.length - 1] * qw;
        if (dot < 0) { qx = -qx; qy = -qy; qz = -qz; qw = -qw; }
      }
      tr.push(qx, qy, qz, qw);
      const pi = skeleton.parents[bi];
      if (pi >= 0 && b !== 'hips' && b !== 'root') {
        maxBoneErrMm = Math.max(maxBoneErrMm, Math.abs(vdist(snap[b], [model.at[pi * S], model.at[pi * S + 1], model.at[pi * S + 2]]) - dims.offsets[b].length()) * 1000);
      }
    }
    solvedBones.push(snap);
    minFootBelowFloorMm = Math.max(minFootBelowFloorMm, Math.max(0, dims.ankle - snap.footL[1]) * 1000, Math.max(0, dims.ankle - snap.footR[1]) * 1000);
    minHandHeightCm = Math.min(minHandHeightCm, snap.handL[1] * 100, snap.handR[1] * 100);
  }
  void rawClip;

  const boardClip = buildClip('Get in car (video)', times, hipsPos, tracksByBone, 0, Math.min(n - 1, steadyStart));
  const driveClip = buildClip('Driving (video)', times, hipsPos, tracksByBone, steadyStart, n - 1);
  const motion: MotionFile = {
    format: 'fresnel-motion-v1',
    params: { seated: false },
    layers: [
      {
        name: 'Body',
        start: 'Board',
        states: {
          Board: { motion: 'Get in car (video)' },
          Drive: { motion: 'Driving (video)' },
        },
        transitions: [
          { from: 'Board', to: 'Drive', when: { seated: true }, fade: 0.14 },
        ],
      },
    ],
    clips: [compactClip(boardClip), compactClip(driveClip)],
  };

  const solvedAsPts: Vec3[][] = solvedBones.map((s) => {
    const a: Vec3[] = Array.from({ length: 33 }, () => [0, 0, 0] as Vec3);
    a[MP.L_SH] = s.upperArmL; a[MP.R_SH] = s.upperArmR;
    a[MP.L_WR] = s.handL; a[MP.R_WR] = s.handR;
    a[MP.L_KN] = s.shinL; a[MP.R_KN] = s.shinR;
    return a;
  });
  const round2 = (v: number) => Math.round(v * 100) / 100;
  const endSnap = solvedBones[n - 1];
  const drivingHipCm = round2(median(solvedBones.slice(steadyStart).map((s) => s.hips[1] * 100)));
  const drivingWristSpreadCm = round2(vdist(endSnap.handL, endSnap.handR) * 100);

  return {
    motion,
    metrics: {
      kind: 'car',
      frames: n,
      sourceRange: [start, end],
      mirrored: mirror,
      fps,
      deLeanDeg: round2((leanRad * 180) / Math.PI),
      jitterMmBefore: {
        shoulders: round2(jBefore.shoulders),
        wrists: round2(jBefore.wrists),
        knees: round2(jBefore.knees),
      },
      jitterMmAfter: {
        shoulders: round2(jitterMm(solvedAsPts, [MP.L_SH, MP.R_SH])),
        wrists: round2(jitterMm(solvedAsPts, [MP.L_WR, MP.R_WR])),
        knees: round2(jitterMm(solvedAsPts, [MP.L_KN, MP.R_KN])),
      },
      minFootBelowFloorMm: round2(minFootBelowFloorMm),
      boneLengthErrorMm: round2(maxBoneErrMm),
      startKneeAheadCm: round2((solvedBones[0].shinL[2] - solvedBones[0].thighL[2]) * 100),
      endKneeAheadCm: round2((endSnap.shinL[2] - endSnap.thighL[2]) * 100),
      minHandHeightCm: round2(minHandHeightCm),
      drivingHipCm,
      drivingWristSpreadCm,
      startHipXCm: round2(solvedBones[0].hips[0] * 100),
      maxHeadCrownCrossingM: round2(maxHeadCrownCrossingM),
    },
    rawLandmarks,
    cleanedLandmarks,
    solvedBones,
  };
}

/**
 * Convert `apple.mp4` side-shot pose JSON (`frames 71..143` inclusive ONLY — never mixes shots!)
 * into a clean `fresnel-motion-v1` pickup action.
 */
export function convertAppleMotion(clip: MediaPipeClipJSON, options: ConvertAppleOptions = {}): ActionConvertResult {
  const fps = options.fps ?? clip.fps ?? 24;
  const [start, end] = options.frameRange ?? [71, Math.min(clip.frames.length, 144)];
  const slice = clip.frames.slice(start, end);
  if (slice.length < 36) throw new RangeError('Apple side-shot slice too short');
  const n = slice.length;

  const dims: HumanoidDims = humanoidDims(options.proportions);
  const skeleton = humanoidSkeleton(dims);

  const standRef = (filt: Vec3[][]) => {
    const hs = filt.map(hipAboveFloor);
    const maxH = Math.max(...hs);
    const minH = Math.min(...hs);
    const idx: number[] = [];
    for (let i = 0; i < hs.length; i++) if (hs[i] >= maxH - (maxH - minH) * 0.14) idx.push(i);
    return idx.length >= 4 ? idx : [...Array(Math.min(10, n)).keys()];
  };
  const { rawLandmarks, cleanedLandmarks, filt, refStand, leanRad, jBefore } = filterAndDeLean(
    slice,
    fps,
    false,
    [0, n],
    standRef,
  );

  const clipThigh = median(filt.flatMap((f) => [vdist(f[MP.L_HI], f[MP.L_KN]), vdist(f[MP.R_HI], f[MP.R_KN])]));
  const clipShin = median(filt.flatMap((f) => [vdist(f[MP.L_KN], f[MP.L_AK]), vdist(f[MP.R_KN], f[MP.R_AK])]));
  const clipUpperArm = median(filt.flatMap((f) => [vdist(f[MP.L_SH], f[MP.L_EL]), vdist(f[MP.R_SH], f[MP.R_EL])]));
  const clipLowerArm = median(filt.flatMap((f) => [vdist(f[MP.L_EL], f[MP.L_WR]), vdist(f[MP.R_EL], f[MP.R_WR])]));
  const legScale = (dims.thigh + dims.shin) / Math.max(0.2, clipThigh + clipShin);
  const armScale = (dims.upperArm + dims.lowerArm) / Math.max(0.2, clipUpperArm + clipLowerArm);

  const clipStandHip = median(refStand.map((i) => hipAboveFloor(filt[i])));
  const clipLowHip = Math.min(...filt.map(hipAboveFloor));
  const clipDropSpan = Math.max(0.08, clipStandHip - clipLowHip);
  const dropCurve = filt.map((f) => clamp((clipStandHip - hipAboveFloor(f)) / clipDropSpan, 0, 1));
  const standAnkleZ = median(refStand.map((i) => 0.5 * (filt[i][MP.L_AK][2] + filt[i][MP.R_AK][2])));

  const legL = new AnimLimb(skeleton, 'thighL', 'shinL', 'footL');
  const legR = new AnimLimb(skeleton, 'thighR', 'shinR', 'footR');
  const armL = new AnimLimb(skeleton, 'upperArmL', 'lowerArmL', 'handL');
  const armR = new AnimLimb(skeleton, 'upperArmR', 'lowerArmR', 'handR');
  const model = new AnimModel(skeleton);
  const pose = skeleton.pose();

  const times: number[] = [];
  const hipsPos: number[] = [];
  const tracksByBone = new Map<HumanoidBone, number[]>();
  for (const b of HUMANOID_BONES) tracksByBone.set(b, []);
  const solvedBones: Record<HumanoidBone, Vec3>[] = [];

  const hipIndex = skeleton.bone('hips');
  const boneIndices = Object.fromEntries(HUMANOID_BONES.map((b) => [b, skeleton.bone(b)])) as Record<HumanoidBone, number>;
  const restHipX = Math.abs(dims.offsets.thighL.x);
  const tmpGoal = new Float64Array(7);
  const tmpPole = new Float64Array(3);
  const tmpQ = new THREE.Quaternion();
  const tmpQParent = new THREE.Quaternion();
  const tmpQWorld = new THREE.Quaternion();
  const tmpQLocal = new THREE.Quaternion();
  const tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');

  // Full squat reaches ground apples cleanly (shoulder ~0.68 m -> wrist ~0.14 m, fingertips touch the 0.05 m apple);
  // scale `squatScale` down for raised surfaces like a low wall.
  const squatScale = options.squatScale ?? 1;
  const grabTarget = options.grabTarget ?? null;
  const grabHand = options.grabHand ?? 'R';
  const grabBlendFrames = Math.max(2, Math.round(fps * (options.grabBlendSec ?? 0.2)));
  const lowHip = Math.min(0.50 * dims.h, dims.hipY * (clipLowHip / Math.max(0.25, clipStandHip)) * 0.62);
  const targetLowHipY = dims.hipY - (dims.hipY - Math.max(0.42 * dims.h, lowHip)) * squatScale;
  const edgeFrames = Math.max(2, Math.round(fps * 0.25));
  let maxBoneErrMm = 0;
  let minFootBelowFloorMm = 0;
  let minHandHeightCm = Infinity;
  let minHandToTargetCm = grabTarget ? Infinity : undefined;
  let peakIdx = 0;
  for (let i = 1; i < n; i++) if (dropCurve[i] > dropCurve[peakIdx]) peakIdx = i;

  for (let i = 0; i < n; i++) {
    const f = filt[i];
    const drop = dropCurve[i];
    times.push(i / fps);
    pose.set(skeleton.rest);

    const hipZ = -clamp((0.5 * (f[MP.L_AK][2] + f[MP.R_AK][2]) - standAnkleZ) * legScale, -0.22, 0.22) * smoothstep(0.05, 0.35, drop);
    const hipY = dims.hipY - (dims.hipY - targetLowHipY) * drop;
    pose[hipIndex * S + 0] = 0;
    pose[hipIndex * S + 1] = hipY;
    pose[hipIndex * S + 2] = hipZ;

    const midHip = vmid(f[MP.L_HI], f[MP.R_HI]);
    const midSh = vmid(f[MP.L_SH], f[MP.R_SH]);
    const trunk = vsub(midSh, midHip);
    // Allow full natural hip hinge (~82 deg) — clamping at 56 deg kept the right hand floating half a meter above the apple!
    const trunkPitch = clamp(Math.atan2(trunk[2], Math.max(0.03, trunk[1])), -0.15, 1.44) * squatScale;
    // Keep gaze aimed down toward the apple during the reach (avoid tipping the chin up at the sky).
    const headPitch = clamp(0.18 * drop - trunkPitch * 0.12, -0.15, 0.32);

    model.update(pose);
    setLocalFromWorld(skeleton, model, pose, 'hips', tmpQ.setFromEuler(tmpEuler.set(trunkPitch * 0.42, 0, 0)), tmpQParent, tmpQLocal);
    setLocalFromWorld(skeleton, model, pose, 'spine', tmpQ.setFromEuler(tmpEuler.set(trunkPitch * 0.72, 0, 0)), tmpQParent, tmpQLocal);
    setLocalFromWorld(skeleton, model, pose, 'chest', tmpQ.setFromEuler(tmpEuler.set(trunkPitch * 1.0, 0, 0)), tmpQParent, tmpQLocal);
    setLocalFromWorld(skeleton, model, pose, 'neck', tmpQ.setFromEuler(tmpEuler.set(trunkPitch * 0.78 + headPitch * 0.5, 0, 0)), tmpQParent, tmpQLocal);
    setLocalFromWorld(skeleton, model, pose, 'head', tmpQ.setFromEuler(tmpEuler.set(headPitch + trunkPitch * 0.45, 0, 0)), tmpQParent, tmpQLocal);
    model.update(pose);

    // Feet stay flat and planted side-by-side on y = dims.ankle (zero dipping, zero slide).
    legL.soft = legR.soft = 0.001 + 0.020 * smoothstep(0.10, 0.40, drop);
    for (const side of ['L', 'R'] as const) {
      const s = side === 'L' ? 1 : -1;
      const limb = side === 'L' ? legL : legR;
      tmpPole[0] = s * 0.10;
      tmpPole[1] = 0.05;
      tmpPole[2] = 1.0;
      tmpGoal[0] = s * (restHipX + 0.02 * smoothstep(0.2, 0.8, drop));
      tmpGoal[1] = dims.ankle + 0.002;
      tmpGoal[2] = 0;
      tmpQWorld.setFromEuler(tmpEuler.set(0, s * 0.06, 0));
      tmpGoal[3] = tmpQWorld.x;
      tmpGoal[4] = tmpQWorld.y;
      tmpGoal[5] = tmpQWorld.z;
      tmpGoal[6] = tmpQWorld.w;
      limb.solve(pose, model, tmpGoal, 0, tmpPole, true);
    }

    // Arms: right hand follows clip downward to apple height (~12–16 cm), left hand balances near thigh.
    const yFloor = Math.min(f[MP.L_HL][1], f[MP.R_HL][1]);
    for (const side of ['L', 'R'] as const) {
      const s = side === 'L' ? 1 : -1;
      const limb = side === 'L' ? armL : armR;
      const shIdx = side === 'L' ? MP.L_SH : MP.R_SH;
      const elIdx = side === 'L' ? MP.L_EL : MP.R_EL;
      const wrIdx = side === 'L' ? MP.L_WR : MP.R_WR;
      const uB = limb.upper * S;
      const shW: Vec3 = [model.at[uB], model.at[uB + 1], model.at[uB + 2]];
      const relWr = vscale(vsub(f[wrIdx], f[shIdx]), armScale);
      const relEl = vscale(vsub(f[elIdx], f[shIdx]), armScale);
      const clipWrH = Math.max(0.08, (f[wrIdx][1] - yFloor) * armScale);
      const reachApple = side === 'R' ? smoothstep(0.50, 0.95, drop) : 0;

      const freeX = shW[0] + (side === 'R' ? clamp(relWr[0], -0.22, 0.08) : clamp(relWr[0], -0.05, 0.25));
      const freeY = shW[1] + relWr[1];
      const freeZ = shW[2] + clamp(relWr[2], -0.15, 0.58);
      // Ground apple sits ahead of the toes (~0.36 m forward, ~0.10 m above floor).
      const gx = freeX + (shW[0] - 0.03 - freeX) * reachApple * 0.6;
      const gy = Math.max(0.08, freeY + (Math.min(clipWrH, 0.14) - freeY) * reachApple);
      const gz = freeZ + (0.36 - freeZ) * reachApple * 0.75;

      tmpPole[0] = s * Math.max(0.45, Math.abs(relEl[0]) * 2 + 0.35);
      tmpPole[1] = -0.35;
      tmpPole[2] = Math.min(-0.30, relEl[2] - 0.25);
      tmpQWorld.setFromEuler(tmpEuler.set(-0.2 * drop, 0, s * 0.08));
      tmpGoal[0] = gx;
      tmpGoal[1] = gy;
      tmpGoal[2] = gz;
      tmpGoal[3] = tmpQWorld.x;
      tmpGoal[4] = tmpQWorld.y;
      tmpGoal[5] = tmpQWorld.z;
      tmpGoal[6] = tmpQWorld.w;
      limb.solve(pose, model, tmpGoal, 0, tmpPole, true);
    }

    // Optional arm-only grab target blend (0.2 s in and 0.2 s out around the grab peak!).
    if (grabTarget) {
      const dist = Math.abs(i - peakIdx);
      const holdFrames = 3;
      const grabW = dist <= holdFrames ? 1 : dist < holdFrames + grabBlendFrames ? 1 - smoothstep(holdFrames, holdFrames + grabBlendFrames, dist) : 0;
      applyGrabTarget(pose, model, grabHand === 'L' ? armL : armR, grabHand, grabTarget, grabW);
      model.update(pose);
    }

    // Blend first & last 0.25 s cleanly into our straight-legged rest standing pose.
    const edgeW = i < edgeFrames ? smoothstep(0, edgeFrames, i) : i >= n - edgeFrames ? smoothstep(0, edgeFrames, n - 1 - i) : 1;
    blendPoseToRest(pose, hipIndex, [0, dims.hipY, 0], boneIndices, edgeW, tmpQLocal, tmpQWorld);
    model.update(pose);

    hipsPos.push(pose[hipIndex * S], pose[hipIndex * S + 1], pose[hipIndex * S + 2]);
    const snap = {} as Record<HumanoidBone, Vec3>;
    for (const b of HUMANOID_BONES) {
      const bi = boneIndices[b];
      const o = bi * S;
      snap[b] = [model.at[o], model.at[o + 1], model.at[o + 2]];
      const tr = tracksByBone.get(b)!;
      let qx = pose[o + 3], qy = pose[o + 4], qz = pose[o + 5], qw = pose[o + 6];
      if (tr.length >= 4) {
        const dot = tr[tr.length - 4] * qx + tr[tr.length - 3] * qy + tr[tr.length - 2] * qz + tr[tr.length - 1] * qw;
        if (dot < 0) { qx = -qx; qy = -qy; qz = -qz; qw = -qw; }
      }
      tr.push(qx, qy, qz, qw);
      const pi = skeleton.parents[bi];
      if (pi >= 0 && b !== 'hips' && b !== 'root') {
        maxBoneErrMm = Math.max(maxBoneErrMm, Math.abs(vdist(snap[b], [model.at[pi * S], model.at[pi * S + 1], model.at[pi * S + 2]]) - dims.offsets[b].length()) * 1000);
      }
    }
    solvedBones.push(snap);
    minFootBelowFloorMm = Math.max(minFootBelowFloorMm, Math.max(0, dims.ankle - snap.footL[1]) * 1000, Math.max(0, dims.ankle - snap.footR[1]) * 1000);
    minHandHeightCm = Math.min(minHandHeightCm, snap.handL[1] * 100, snap.handR[1] * 100);
    if (grabTarget && minHandToTargetCm !== undefined) {
      const h = grabHand === 'L' ? snap.handL : snap.handR;
      minHandToTargetCm = Math.min(minHandToTargetCm, Math.hypot(h[0] - grabTarget[0], h[1] - grabTarget[1], h[2] - grabTarget[2]) * 100);
    }
  }

  const pickClip = buildClip('Pick up (video)', times, hipsPos, tracksByBone, 0, n - 1);
  const motion: MotionFile = {
    format: 'fresnel-motion-v1',
    params: {},
    layers: [
      {
        name: 'Body',
        start: 'PickUp',
        states: {
          PickUp: { motion: 'Pick up (video)' },
        },
        transitions: [],
      },
    ],
    clips: [compactClip(pickClip)],
  };

  const solvedAsPts: Vec3[][] = solvedBones.map((s) => {
    const a: Vec3[] = Array.from({ length: 33 }, () => [0, 0, 0] as Vec3);
    a[MP.L_SH] = s.upperArmL; a[MP.R_SH] = s.upperArmR;
    a[MP.L_WR] = s.handL; a[MP.R_WR] = s.handR;
    a[MP.L_KN] = s.shinL; a[MP.R_KN] = s.shinR;
    return a;
  });
  const round2 = (v: number) => Math.round(v * 100) / 100;
  const endSnap = solvedBones[n - 1];

  return {
    motion,
    metrics: {
      kind: 'apple',
      frames: n,
      sourceRange: [start, end],
      mirrored: false,
      fps,
      deLeanDeg: round2((leanRad * 180) / Math.PI),
      jitterMmBefore: {
        shoulders: round2(jBefore.shoulders),
        wrists: round2(jBefore.wrists),
        knees: round2(jBefore.knees),
      },
      jitterMmAfter: {
        shoulders: round2(jitterMm(solvedAsPts, [MP.L_SH, MP.R_SH])),
        wrists: round2(jitterMm(solvedAsPts, [MP.L_WR, MP.R_WR])),
        knees: round2(jitterMm(solvedAsPts, [MP.L_KN, MP.R_KN])),
      },
      minFootBelowFloorMm: round2(minFootBelowFloorMm),
      boneLengthErrorMm: round2(maxBoneErrMm),
      startKneeAheadCm: round2((solvedBones[0].shinL[2] - solvedBones[0].thighL[2]) * 100),
      endKneeAheadCm: round2((endSnap.shinL[2] - endSnap.thighL[2]) * 100),
      minHandHeightCm: round2(minHandHeightCm),
      ...(minHandToTargetCm !== undefined ? { minHandToTargetCm: round2(minHandToTargetCm) } : {}),
    },
    rawLandmarks,
    cleanedLandmarks,
    solvedBones,
  };
}
