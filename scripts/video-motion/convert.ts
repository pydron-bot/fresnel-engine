/**
 * Convert 33-point MediaPipe Pose JSON (`{ fps, size, frames: [{ picture, meters }] }`) into
 * a clean `fresnel-motion-v1` `MotionFile` on our standard humanoid skeleton (`src/assets/humanoid/rig.ts`).
 *
 * Designed around real monocular video-pose lessons (Job 336):
 * - Zero-phase One Euro filtering + visibility-weighted bridging kills frame-to-frame tremor without lag.
 * - Automatic depth de-lean removes the monocular guessed lean from standing reference frames.
 * - Fixed bone lengths via `AnimLimb` 2-bone IK: zero limb stretching.
 * - Both feet locked flat to `y = dims.ankle` (zero below-floor dipping; deadzoned foot shifts preserved).
 * - Parametric `seatHeight` maps any chair/sofa height cleanly from the clip's sitting drop.
 * - Hands reach cleanly onto the solved knees/thigh tops when seated (never floating beside them).
 */
import * as THREE from 'three';
import { AnimLimb } from '../../src/animation/ik';
import { AnimModel, ANIM_STRIDE, type AnimSkeleton } from '../../src/animation/pose';
import { humanoidDims, HUMANOID_BONES, type HumanoidBone, type HumanoidDims, type HumanoidProportions } from '../../src/assets/humanoid/rig';
import { humanoidSkeleton } from '../../src/kits/characters/animatedPerson';
import type { MotionFile } from '../../examples/studio/motion/document';

export interface MediaPipePointFrame {
  readonly picture?: readonly (readonly [number, number, number, number])[];
  readonly meters: readonly (readonly [number, number, number, number])[];
}

export interface MediaPipeClipJSON {
  readonly fps: number;
  readonly size?: readonly [number, number];
  readonly frames: readonly MediaPipePointFrame[];
}

export interface ConvertSitOptions {
  /** Target seat surface height in metres (default 0.45 m; clip hips drop to ~0.44 m). */
  seatHeight?: number;
  /** Optional body proportions (defaults to standard 1.77 m humanoid). */
  proportions?: HumanoidProportions;
  /** Optional slice `[start, end)` (inclusive start, exclusive end). */
  frameRange?: readonly [number, number];
  /** Mirror left/right across the sagittal plane (e.g. RHD -> LHD car clips). */
  mirror?: boolean;
  /** Target sample rate for output tracks (default = clip fps, typically 24). */
  fps?: number;
}

export interface ConvertMetrics {
  readonly frames: number;
  readonly fps: number;
  readonly seatHeight: number;
  readonly deLeanDeg: number;
  readonly jitterMmBefore: { readonly shoulders: number; readonly wrists: number; readonly knees: number };
  readonly jitterMmAfter: { readonly shoulders: number; readonly wrists: number; readonly knees: number };
  readonly standingHipCm: number;
  readonly seatedHipCm: number;
  readonly farFootBelowFloorMm: number;
  readonly maxFootSlideStandingCm: number;
  readonly maxFootSlideSeatedCm: number;
  readonly maxHandToKneeMmSeated: number;
  readonly boneLengthErrorMm: number;
  readonly sitFrames: readonly [number, number];
  readonly standFrames: readonly [number, number];
}

export interface ConvertSitResult {
  readonly motion: MotionFile;
  readonly metrics: ConvertMetrics;
  /** Cleaned clip landmarks in our model frame (for red-over-blue comparison rendering). */
  readonly cleanedLandmarks: readonly (readonly [number, number, number][])[];
  /** Raw de-leaned clip landmarks aligned to floor origin (for blue overlay). */
  readonly rawLandmarks: readonly (readonly [number, number, number][])[];
  /** Solved skeleton joint world positions per frame (for red overlay & diagnostics). */
  readonly solvedBones: readonly Record<HumanoidBone, [number, number, number]>[];
}

const S = ANIM_STRIDE;

// MediaPipe 33-point indices
export const MP = {
  NOSE: 0,
  L_EAR: 7, R_EAR: 8,
  L_SH: 11, R_SH: 12,
  L_EL: 13, R_EL: 14,
  L_WR: 15, R_WR: 16,
  L_HI: 23, R_HI: 24,
  L_KN: 25, R_KN: 26,
  L_AK: 27, R_AK: 28,
  L_HL: 29, R_HL: 30,
  L_TO: 31, R_TO: 32,
} as const;

export const SWAP_PAIRS: readonly (readonly [number, number])[] = [
  [1, 4], [2, 5], [3, 6], [7, 8], [9, 10],
  [11, 12], [13, 14], [15, 16], [17, 18], [19, 20], [21, 22],
  [23, 24], [25, 26], [27, 28], [29, 30], [31, 32],
];

export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
export const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = clamp((x - e0) / (e1 - e0 || 1e-6), 0, 1);
  return t * t * (3 - 2 * t);
};
export const median = (xs: readonly number[]): number => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : 0.5 * (s[m - 1] + s[m]);
};

export function oneEuro1D(vals: Float64Array, fps: number, minCutoff = 1.6, beta = 0.04, dCutoff = 1.0): Float64Array {
  const dt = 1 / fps;
  const alpha = (cutoff: number) => {
    const r = 2 * Math.PI * cutoff * dt;
    return r / (r + 1);
  };
  const pass = (src: Float64Array): Float64Array => {
    const out = new Float64Array(src.length);
    out[0] = src[0];
    let dxPrev = 0;
    const ad = alpha(dCutoff);
    for (let i = 1; i < src.length; i++) {
      const dx = (src[i] - out[i - 1]) / dt;
      dxPrev = dxPrev + ad * (dx - dxPrev);
      const a = alpha(minCutoff + beta * Math.abs(dxPrev));
      out[i] = out[i - 1] + a * (src[i] - out[i - 1]);
    }
    return out;
  };
  const fwd = pass(vals);
  const rev = new Float64Array(fwd).reverse();
  return pass(rev).reverse();
}

/** Bridge low-visibility dropouts softly via linear interpolation between confident neighbours. */
export function bridgeLowVis(vals: Float64Array, vis: Float64Array, minVis = 0.35): Float64Array {
  const n = vals.length;
  const out = new Float64Array(vals);
  let lastGood = -1;
  for (let i = 0; i < n; i++) {
    if (vis[i] >= minVis) {
      if (lastGood >= 0 && i - lastGood > 1) {
        for (let j = lastGood + 1; j < i; j++) {
          const t = (j - lastGood) / (i - lastGood);
          const blend = 1 - clamp(vis[j] / minVis, 0, 1);
          const interp = vals[lastGood] + (vals[i] - vals[lastGood]) * t;
          out[j] = vals[j] * (1 - blend) + interp * blend;
        }
      }
      lastGood = i;
    }
  }
  return out;
}

export type Vec3 = [number, number, number];
export const vadd = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const vsub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const vscale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const vmid = (a: Vec3, b: Vec3): Vec3 => [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5, (a[2] + b[2]) * 0.5];
export const vlen = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
export const vdist = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const vnorm = (a: Vec3): Vec3 => {
  const l = vlen(a);
  return l > 1e-8 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0];
};

export function jitterMm(pts: readonly Vec3[][], indices: readonly number[]): number {
  const d: number[] = [];
  for (let f = 1; f < pts.length - 1; f++) {
    for (const k of indices) {
      const ax = pts[f + 1][k][0] - 2 * pts[f][k][0] + pts[f - 1][k][0];
      const ay = pts[f + 1][k][1] - 2 * pts[f][k][1] + pts[f - 1][k][1];
      const az = pts[f + 1][k][2] - 2 * pts[f][k][2] + pts[f - 1][k][2];
      d.push(Math.hypot(ax, ay, az) * 1000);
    }
  }
  return median(d);
}

/**
 * Convert MediaPipe `meters` (`[xRight, yDown, zAway, vis]`) into our engine humanoid frame
 * (`+Y` up, `+Z` forward facing, `+X` person's left). Automatically determines which way the
 * person faces in the side view (left vs right) so `+Z` is always forward.
 */
export function toModelFrames(frames: readonly MediaPipePointFrame[], mirror: boolean, faceRefSlice?: readonly [number, number]): { pts: Vec3[][]; vis: number[][] } {
  // Flip Y/Z first (matches clean.py: +Y up, camera viewer at +Z).
  const raw: Vec3[][] = frames.map((fr) => fr.meters.map((p) => [p[0], -p[1], -p[2]]));
  const vis: number[][] = frames.map((fr) => fr.meters.map((p) => p[3] ?? 1));

  // Determine facing direction in camera X from toes minus heels over the reference window (or whole clip).
  const ref = faceRefSlice ? raw.slice(faceRefSlice[0], faceRefSlice[1]) : raw;
  const toeDx = median(ref.map((r) => 0.5 * ((r[MP.L_TO][0] - r[MP.L_HL][0]) + (r[MP.R_TO][0] - r[MP.R_HL][0]))));
  const faceSign = toeDx >= 0 ? 1 : -1;

  // Map old (+faceSign * X -> +Z forward), (+Y -> +Y up), right-handed (+X left = old -faceSign * Z).
  const out: Vec3[][] = raw.map((r) => {
    const mapped: Vec3[] = r.map((p) => [-faceSign * p[2], p[1], faceSign * p[0]]);
    if (!mirror) return mapped;
    const mirrored: Vec3[] = mapped.map((p) => [-p[0], p[1], p[2]]);
    for (const [a, b] of SWAP_PAIRS) {
      const tmp = mirrored[a];
      mirrored[a] = mirrored[b];
      mirrored[b] = tmp;
    }
    return mirrored;
  });
  if (mirror) {
    for (const fv of vis) {
      for (const [a, b] of SWAP_PAIRS) {
        const tmp = fv[a];
        fv[a] = fv[b];
        fv[b] = tmp;
      }
    }
  }
  return { pts: out, vis };
}

/** Build the palm-down seated hand quaternion matching `body.ts` rest axes (fingers -Y, palm -X/+X, thumb +Z). */
function seatedHandQuat(side: 'L' | 'R', thighDir: Vec3): THREE.Quaternion {
  const s = side === 'L' ? 1 : -1;
  // Target fingers forward along the thigh and slightly inward; palm flat on top of thigh (-Y).
  const f = new THREE.Vector3(thighDir[0] - 0.18 * s, Math.min(-0.04, thighDir[1]), Math.max(0.5, thighDir[2])).normalize();
  const up = new THREE.Vector3(0, 1, 0);
  // Rest left hand: thumb=+Z, fingers=-Y, palm=-X (right: thumb=+Z, fingers=-Y, palm=+X).
  const targetThumb = new THREE.Vector3().crossVectors(f, new THREE.Vector3(0, -1, 0)).normalize();
  if (side === 'R') targetThumb.negate();
  const targetPalm = new THREE.Vector3(0, -1, 0).addScaledVector(up, 0).normalize();
  const targetFingers = new THREE.Vector3().copy(f);
  // Orthonormalize right-handed basis matching rest (eX, eY, eZ):
  // Left rest:  eX = -palm, eY = -fingers, eZ = +thumb
  // Right rest: eX = +palm, eY = -fingers, eZ = +thumb
  const eY = targetFingers.clone().negate().normalize();
  const eX = (side === 'L' ? targetPalm.clone().negate() : targetPalm.clone()).normalize();
  eX.addScaledVector(eY, -eX.dot(eY)).normalize();
  const eZ = new THREE.Vector3().crossVectors(eX, eY).normalize();
  const mat = new THREE.Matrix4().makeBasis(eX, eY, eZ);
  return new THREE.Quaternion().setFromRotationMatrix(mat);
}

/** Compute an AnimationClip track bundle (`fresnel-motion-v1`) from cleaned MediaPipe landmarks. */
export function convertSitMotion(clip: MediaPipeClipJSON, options: ConvertSitOptions = {}): ConvertSitResult {
  const fps = options.fps ?? clip.fps ?? 24;
  const seatHeight = options.seatHeight ?? 0.45;
  const dims: HumanoidDims = humanoidDims(options.proportions);
  const skeleton: AnimSkeleton = humanoidSkeleton(dims);
  const [start, end] = options.frameRange ?? [0, clip.frames.length];
  const slice = clip.frames.slice(start, end);
  if (slice.length < 12) throw new RangeError('Clip too short (need at least 12 frames)');
  const n = slice.length;

  const { pts: rawPts, vis } = toModelFrames(slice, !!options.mirror);
  const jBefore = {
    shoulders: jitterMm(rawPts, [MP.L_SH, MP.R_SH]),
    wrists: jitterMm(rawPts, [MP.L_WR, MP.R_WR]),
    knees: jitterMm(rawPts, [MP.L_KN, MP.R_KN]),
  };

  // Visibility-bridged zero-phase One Euro filtering per landmark axis.
  const filt: Vec3[][] = Array.from({ length: n }, () => Array.from({ length: 33 }, () => [0, 0, 0] as Vec3));
  const buf = new Float64Array(n);
  const vbuf = new Float64Array(n);
  for (let k = 0; k < 33; k++) {
    for (let i = 0; i < n; i++) vbuf[i] = vis[i][k];
    for (let c = 0; c < 3; c++) {
      for (let i = 0; i < n; i++) buf[i] = rawPts[i][k][c];
      const bridged = bridgeLowVis(buf, vbuf, 0.4);
      const sm = oneEuro1D(bridged, fps, 1.5, 0.05, 1.0);
      for (let i = 0; i < n; i++) filt[i][k][c] = sm[i];
    }
  }

  // Detect standing frames from hip-above-lowest-heel height.
  const rawHipH = filt.map((f) => {
    const hip = vmid(f[MP.L_HI], f[MP.R_HI]);
    const heel = Math.min(f[MP.L_HL][1], f[MP.R_HL][1]);
    return hip[1] - heel;
  });
  const maxHipH = Math.max(...rawHipH);
  const minHipH = Math.min(...rawHipH);
  const standIdx: number[] = [];
  for (let i = 0; i < n; i++) if (rawHipH[i] >= maxHipH - (maxHipH - minHipH) * 0.14) standIdx.push(i);
  const refStand = standIdx.length >= 4 ? standIdx : [...Array(Math.min(12, n)).keys()];

  // Depth de-lean: in standing frames, midShoulder - midHip should be vertical in the guessed depth plane (X, Y).
  let ux = 0, uy = 0;
  for (const i of refStand) {
    const sh = vmid(filt[i][MP.L_SH], filt[i][MP.R_SH]);
    const ak = vmid(filt[i][MP.L_AK], filt[i][MP.R_AK]);
    ux += sh[0] - ak[0];
    uy += sh[1] - ak[1];
  }
  const leanRad = Math.atan2(ux, uy);
  const cl = Math.cos(leanRad), sl = Math.sin(leanRad);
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

  // Measure clip proportions for scaling hips, legs and arms onto our skeleton.
  const clipThigh = median(filt.flatMap((f) => [vdist(f[MP.L_HI], f[MP.L_KN]), vdist(f[MP.R_HI], f[MP.R_KN])]));
  const clipShin = median(filt.flatMap((f) => [vdist(f[MP.L_KN], f[MP.L_AK]), vdist(f[MP.R_KN], f[MP.R_AK])]));
  const clipUpperArm = median(filt.flatMap((f) => [vdist(f[MP.L_SH], f[MP.L_EL]), vdist(f[MP.R_SH], f[MP.R_EL])]));
  const clipLowerArm = median(filt.flatMap((f) => [vdist(f[MP.L_EL], f[MP.L_WR]), vdist(f[MP.R_EL], f[MP.R_WR])]));
  const legScale = (dims.thigh + dims.shin) / Math.max(0.2, clipThigh + clipShin);
  const armScale = (dims.upperArm + dims.lowerArm) / Math.max(0.2, clipUpperArm + clipLowerArm);

  // In MediaPipe `meters`, hips sit near y=0 on every frame, so measure hip height above the lowest heel per frame!
  const hipAboveFloor = (f: Vec3[]): number => 0.5 * (f[MP.L_HI][1] + f[MP.R_HI][1]) - Math.min(f[MP.L_HL][1], f[MP.R_HL][1]);
  const standAnkleZ = median(refStand.map((i) => 0.5 * (filt[i][MP.L_AK][2] + filt[i][MP.R_AK][2])));
  const floorY = median(refStand.map((i) => Math.min(filt[i][MP.L_HL][1], filt[i][MP.R_HL][1])));
  const clipStandHip = median(refStand.map((i) => hipAboveFloor(filt[i])));
  const clipSitHip = Math.min(...filt.map(hipAboveFloor));
  const clipDropSpan = Math.max(0.08, clipStandHip - clipSitHip);
  const targetSitHipY = seatHeight + 0.08 * dims.h;

  // Determine exact stand/sit transition windows for clip splitting & metrics.
  const dropCurve = filt.map((f) => clamp((clipStandHip - hipAboveFloor(f)) / clipDropSpan, 0, 1));
  let sitStart = 0;
  for (let i = 0; i < n; i++) if (dropCurve[i] > 0.04) { sitStart = Math.max(0, i - 4); break; }
  let sitEnd = Math.floor(n * 0.45);
  for (let i = sitStart; i < n; i++) if (dropCurve[i] > 0.94) { sitEnd = i; break; }
  let riseStart = sitEnd;
  for (let i = n - 1; i >= sitEnd; i--) if (dropCurve[i] > 0.94) { riseStart = i; break; }
  let riseEnd = n - 1;
  for (let i = riseStart; i < n; i++) if (dropCurve[i] < 0.04) { riseEnd = Math.min(n - 1, i + 4); break; }

  // Align raw landmarks to the same floor origin (for blue comparison overlay).
  const rawHipZRef = median(refStand.map((i) => 0.5 * (rawAligned[i][MP.L_AK][2] + rawAligned[i][MP.R_AK][2])));
  const rawLandmarks: Vec3[][] = rawAligned.map((f) => {
    const hipOffZ = -(0.5 * (f[MP.L_AK][2] + f[MP.R_AK][2]) - rawHipZRef);
    const frameFloor = Math.min(f[MP.L_HL][1], f[MP.R_HL][1]);
    return f.map((p) => [p[0], p[1] - frameFloor, p[2] + hipOffZ] as Vec3);
  });

  // Shift filtered landmarks to floor origin (per-frame floor offset from lowest heel keeps feet grounded).
  const cleanedLandmarks: Vec3[][] = filt.map((f) => {
    const hipOffZ = -(0.5 * (f[MP.L_AK][2] + f[MP.R_AK][2]) - standAnkleZ);
    const frameFloor = Math.min(f[MP.L_HL][1], f[MP.R_HL][1]);
    return f.map((p) => [p[0], p[1] - frameFloor, p[2] + hipOffZ] as Vec3);
  });

  // Anchor standing foot Z directly under the rest hip/leg axis so standing knees stay dead straight and foot slide is 0.00 cm.
  const lStandZ = median(refStand.map((i) => filt[i][MP.L_AK][2] - standAnkleZ));
  const rStandZ = median(refStand.map((i) => filt[i][MP.R_AK][2] - standAnkleZ));
  const footStanceX = 0.115 * dims.h;
  const restFootZ = dims.offsets.thighL.z + dims.offsets.shinL.z + dims.offsets.footL.z;
  const footTargetZ = (side: 'L' | 'R'): number[] => {
    const refZ = side === 'L' ? lStandZ : rStandZ;
    const ak = side === 'L' ? MP.L_AK : MP.R_AK;
    const out: number[] = [];
    for (let i = 0; i < n; i++) {
      // Shift from hip-centered frame onto world floor using the smoothed hip Z offset.
      const rel = (filt[i][ak][2] - standAnkleZ) - (0.5 * (filt[i][MP.L_AK][2] + filt[i][MP.R_AK][2]) - standAnkleZ);
      const rawShift = (rel - refZ) * legScale;
      // Deadzone keeps standing feet locked with 0 drift; seated foot scoot eases softly.
      const dz = 0.022 * dims.h;
      const shift = Math.abs(rawShift) <= dz ? 0 : Math.sign(rawShift) * (Math.abs(rawShift) - dz);
      // Only allow seated foot stagger/drift once seated; standing stays side-by-side under hips (zero knee bend!).
      const allow = smoothstep(0.7, 0.95, dropCurve[i]);
      const baseZ = restFootZ + (refZ * legScale - restFootZ) * smoothstep(0.18, 0.72, dropCurve[i]);
      out.push(baseZ + clamp(shift * allow, -0.05 * dims.h, 0.10 * dims.h));
    }
    return out;
  };
  const footZL = footTargetZ('L');
  const footZR = footTargetZ('R');
  // Also detect real seated ankle lift above the frame's lowest heel (> 1.8 cm) without dipping below floor.
  const footLift = (side: 'L' | 'R', i: number): number => {
    const ak = side === 'L' ? MP.L_AK : MP.R_AK;
    const hl = side === 'L' ? MP.L_HL : MP.R_HL;
    const frameFloor = Math.min(filt[i][MP.L_HL][1], filt[i][MP.R_HL][1]);
    const standAnk = median(refStand.map((j) => filt[j][ak][1] - filt[j][hl][1]));
    const cur = (filt[i][ak][1] - frameFloor) - standAnk;
    return cur > 0.018 && dropCurve[i] > 0.75 ? Math.min(0.04, (cur - 0.018) * legScale) : 0;
  };
  void floorY;

  // Solve every frame on our exact humanoid skeleton using `AnimLimb` 2-bone IK.
  const legL = new AnimLimb(skeleton, 'thighL', 'shinL', 'footL');
  const legR = new AnimLimb(skeleton, 'thighR', 'shinR', 'footR');
  const armL = new AnimLimb(skeleton, 'upperArmL', 'lowerArmL', 'handL');
  const armR = new AnimLimb(skeleton, 'upperArmR', 'lowerArmR', 'handR');
  legL.soft = legR.soft = 0.025;
  armL.soft = armR.soft = 0.025;

  const model = new AnimModel(skeleton);
  const pose = skeleton.pose();
  const times: number[] = [];
  const hipsPos: number[] = [];
  const tracksByBone = new Map<HumanoidBone, number[]>();
  for (const b of HUMANOID_BONES) tracksByBone.set(b, []);

  const solvedBones: Record<HumanoidBone, Vec3>[] = [];
  const tmpGoal = new Float64Array(7);
  const tmpPole = new Float64Array(3);
  const tmpQ = new THREE.Quaternion();
  const tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const tmpQParent = new THREE.Quaternion();
  const tmpQWorld = new THREE.Quaternion();
  const tmpQLocal = new THREE.Quaternion();
  const tmpP = new THREE.Vector3();

  let farFootBelowFloorMm = 0;
  let maxBoneErrMm = 0;
  const handKneeDists: number[] = [];
  const standFootZL: number[] = [];
  const standFootZR: number[] = [];
  const sitFootZL: number[] = [];
  const sitFootZR: number[] = [];

  const setLocalFromWorld = (boneName: HumanoidBone, worldQ: THREE.Quaternion) => {
    const bi = skeleton.bone(boneName);
    const pi = skeleton.parents[bi];
    if (pi >= 0) {
      const po = pi * S + 3;
      tmpQParent.set(model.at[po], model.at[po + 1], model.at[po + 2], model.at[po + 3]);
      tmpQLocal.copy(tmpQParent).invert().multiply(worldQ).normalize();
    } else {
      tmpQLocal.copy(worldQ).normalize();
    }
    const o = bi * S + 3;
    pose[o] = tmpQLocal.x;
    pose[o + 1] = tmpQLocal.y;
    pose[o + 2] = tmpQLocal.z;
    pose[o + 3] = tmpQLocal.w;
    model.updateSome(pose, [bi]);
  };

  const hipIndex = skeleton.bone('hips');
  const boneIndices = Object.fromEntries(HUMANOID_BONES.map((b) => [b, skeleton.bone(b)])) as Record<HumanoidBone, number>;
  const ankleStandY = dims.ankle;
  const hipBaseZ = median(refStand.map((i) => -(0.5 * (filt[i][MP.L_AK][2] + filt[i][MP.R_AK][2]) - standAnkleZ) * legScale));

  for (let i = 0; i < n; i++) {
    const f = filt[i];
    const drop = dropCurve[i];
    times.push(i / fps);
    pose.set(skeleton.rest);

    // Hips world position: exact seat-height adaptation, true backward Z shift from ankle displacement (locked at 0 while standing).
    const rawHipZ = -(0.5 * (f[MP.L_AK][2] + f[MP.R_AK][2]) - standAnkleZ) * legScale;
    const hipZ = (rawHipZ - hipBaseZ) * smoothstep(0.06, 0.30, drop);
    const hipY = dims.hipY - (dims.hipY - targetSitHipY) * drop;
    pose[hipIndex * S + 0] = 0;
    pose[hipIndex * S + 1] = hipY;
    pose[hipIndex * S + 2] = hipZ;

    // Spine curve from cleaned side-view torso vector (forward pitch accurate; depth roll damped; eyes stay level).
    const midHip = vmid(f[MP.L_HI], f[MP.R_HI]);
    const midSh = vmid(f[MP.L_SH], f[MP.R_SH]);
    const trunk = vsub(midSh, midHip);
    const trunkPitch = clamp(Math.atan2(trunk[2], Math.max(0.05, trunk[1])), -0.22, 0.90);
    const trunkRoll = clamp(Math.atan2(-trunk[0], Math.max(0.05, trunk[1])) * 0.25, -0.08, 0.08);
    const headBase = midSh;
    const nose = f[MP.NOSE];
    const headPitchRaw = Math.atan2(nose[2] - headBase[2], Math.max(0.05, nose[1] - headBase[1])) - 0.55;
    const headPitch = clamp(headPitchRaw * 0.30 - trunkPitch * 0.65, -0.45, 0.35);

    model.update(pose);
    setLocalFromWorld('hips', tmpQ.setFromEuler(tmpEuler.set(trunkPitch * 0.28, 0, trunkRoll * 0.4)));
    setLocalFromWorld('spine', tmpQ.setFromEuler(tmpEuler.set(trunkPitch * 0.62, 0, trunkRoll * 0.8)));
    setLocalFromWorld('chest', tmpQ.setFromEuler(tmpEuler.set(trunkPitch * 0.88, 0, trunkRoll * 1.0)));
    setLocalFromWorld('neck', tmpQ.setFromEuler(tmpEuler.set(trunkPitch * 0.36 + headPitch * 0.40, 0, 0)));
    setLocalFromWorld('head', tmpQ.setFromEuler(tmpEuler.set(headPitch, 0, 0)));
    model.update(pose);

    // Feet: floor-locked flat (y >= dims.ankle ALWAYS!), subtle natural toe-out yaw (±4°).
    // Turn IK softness near zero while standing so legs stand straight with zero knee bend!
    legL.soft = legR.soft = 0.001 + 0.024 * smoothstep(0.06, 0.35, drop);
    for (const side of ['L', 'R'] as const) {
      const s = side === 'L' ? 1 : -1;
      const limb = side === 'L' ? legL : legR;
      const fz = side === 'L' ? footZL[i] : footZR[i];
      const fy = ankleStandY + footLift(side, i) + (drop < 0.08 ? 0.0002 : 0);
      const kneeIdx = side === 'L' ? MP.L_KN : MP.R_KN;
      const hipIdx = side === 'L' ? MP.L_HI : MP.R_HI;
      const knOff = vsub(f[kneeIdx], f[hipIdx]);
      // Pole stays forward (+Z) and slightly outward (±X).
      tmpPole[0] = clamp(knOff[0] * 0.35 + s * 0.08, s > 0 ? 0.03 : -0.25, s > 0 ? 0.25 : -0.03);
      tmpPole[1] = 0.05;
      tmpPole[2] = 1.0;

      // Match rest hip lateral offset while standing so legs stay perfectly straight vertically under the hips.
      const restHipX = Math.abs(dims.offsets.thighL.x);
      tmpGoal[0] = s * (restHipX + (footStanceX - restHipX) * smoothstep(0.15, 0.65, drop));
      tmpGoal[1] = fy;
      tmpGoal[2] = fz;
      tmpQWorld.setFromEuler(tmpEuler.set(0, s * 0.07, 0));
      tmpGoal[3] = tmpQWorld.x;
      tmpGoal[4] = tmpQWorld.y;
      tmpGoal[5] = tmpQWorld.z;
      tmpGoal[6] = tmpQWorld.w;
      limb.solve(pose, model, tmpGoal, 0, tmpPole, true);
    }

    // Solve arms: clip wrist vectors relative to shoulders, blended cleanly onto top of solved thighs/knees when seated!
    for (const side of ['L', 'R'] as const) {
      const s = side === 'L' ? 1 : -1;
      const limb = side === 'L' ? armL : armR;
      const shIdx = side === 'L' ? MP.L_SH : MP.R_SH;
      const elIdx = side === 'L' ? MP.L_EL : MP.R_EL;
      const wrIdx = side === 'L' ? MP.L_WR : MP.R_WR;
      const knIdx = side === 'L' ? MP.L_KN : MP.R_KN;
      const hiIdx = side === 'L' ? MP.L_HI : MP.R_HI;

      const uBone = limb.upper * S;
      const shW: Vec3 = [model.at[uBone], model.at[uBone + 1], model.at[uBone + 2]];
      const rawWrRel = vscale(vsub(f[wrIdx], f[shIdx]), armScale);
      const rawElRel = vscale(vsub(f[elIdx], f[shIdx]), armScale);

      // Keep wrist outside torso lateral radius when swinging naturally.
      const freeGoal: Vec3 = [
        shW[0] + (s > 0 ? Math.max(-0.04 * dims.h, rawWrRel[0]) : Math.min(0.04 * dims.h, rawWrRel[0])),
        shW[1] + rawWrRel[1],
        shW[2] + rawWrRel[2],
      ];

      // Actual solved knee & hip on our skeleton!
      const thB = boneIndices[`thigh${side}`] * S;
      const knB = boneIndices[`shin${side}`] * S;
      const hipW: Vec3 = [model.at[thB], model.at[thB + 1], model.at[thB + 2]];
      const kneeW: Vec3 = [model.at[knB], model.at[knB + 1], model.at[knB + 2]];
      const thighDir = vnorm(vsub(kneeW, hipW));
      // Rest palm on top of the thigh just behind the knee (~13.5 cm back along thigh, +6.6 cm above axis) so elbows bend naturally.
      const kneeRest: Vec3 = [
        kneeW[0] - thighDir[0] * (0.135 * dims.h),
        kneeW[1] - thighDir[1] * (0.135 * dims.h) + 0.066 * dims.h,
        kneeW[2] - thighDir[2] * (0.135 * dims.h),
      ];

      // Smooth reach weight: engage smoothly on sit-down, stay planted on thighs while seated & pushing up!
      const rawWrKneeDist = Math.hypot(f[wrIdx][0] - f[knIdx][0], f[wrIdx][1] - f[knIdx][1], f[wrIdx][2] - f[knIdx][2]);
      const rawWrKnee2D = Math.hypot(f[wrIdx][1] - f[knIdx][1], f[wrIdx][2] - f[knIdx][2]);
      const nearKnee = smoothstep(0.46, 0.24, Math.min(rawWrKnee2D, rawWrKneeDist));
      const seatedReach = smoothstep(0.65, 0.90, drop);
      const reachW = Math.max(nearKnee * smoothstep(0.18, 0.58, drop), seatedReach * smoothstep(0.50, 0.30, rawWrKnee2D));

      // Blend target smoothly onto top of thigh/knee; slightly forward/down when leaning during transition.
      const gx = freeGoal[0] + (kneeRest[0] - freeGoal[0]) * reachW;
      const gy = freeGoal[1] + (kneeRest[1] - freeGoal[1]) * reachW;
      const gz = freeGoal[2] + (kneeRest[2] - freeGoal[2]) * reachW;

      // Also guard against free wrist accidentally passing inside the thigh volume.
      const minThighClearY = hipW[1] + (kneeW[1] - hipW[1]) * 0.5 + 0.055 * dims.h;
      const clampedY = reachW > 0.35 ? Math.max(gy, minThighClearY) : gy;

      // Elbow pole: outward and slightly backward.
      tmpPole[0] = s * Math.max(0.45, Math.abs(rawElRel[0]) * 2 + 0.4);
      tmpPole[1] = -0.35 - 0.15 * reachW;
      tmpPole[2] = Math.min(-0.35, rawElRel[2] - 0.3);

      // Hand orientation: relax down while standing, palm flat on thigh while seated.
      const restQ = tmpQ.setFromEuler(tmpEuler.set(0.08, 0, s * 0.06));
      const seatQ = seatedHandQuat(side, thighDir);
      tmpQWorld.copy(restQ).slerp(seatQ, reachW).normalize();

      tmpGoal[0] = gx;
      tmpGoal[1] = clampedY;
      tmpGoal[2] = gz;
      tmpGoal[3] = tmpQWorld.x;
      tmpGoal[4] = tmpQWorld.y;
      tmpGoal[5] = tmpQWorld.z;
      tmpGoal[6] = tmpQWorld.w;
      limb.solve(pose, model, tmpGoal, 0, tmpPole, true);

      // Also use clip's hip-knee-hand consistency check: measure final wrist distance to knee rest point when seated.
      if (drop > 0.90) {
        const handB = boneIndices[`hand${side}`] * S;
        handKneeDists.push(Math.hypot(model.at[handB] - kneeRest[0], model.at[handB + 1] - kneeRest[1], model.at[handB + 2] - kneeRest[2]) * 1000);
      }
      void hiIdx;
    }

      // Blend the first and last 0.25 s cleanly into our straight-legged rest standing pose (zero bent-knee dip).
    const edgeFrames = Math.max(2, Math.round(fps * 0.25));
    const edgeW = i < edgeFrames ? smoothstep(0, edgeFrames, i) : i >= n - edgeFrames ? smoothstep(0, edgeFrames, n - 1 - i) : 1;
    if (edgeW < 1) {
      pose[hipIndex * S + 0] = pose[hipIndex * S + 0] * edgeW;
      pose[hipIndex * S + 1] = dims.hipY + (pose[hipIndex * S + 1] - dims.hipY) * edgeW;
      pose[hipIndex * S + 2] = pose[hipIndex * S + 2] * edgeW;
      for (const b of HUMANOID_BONES) {
        if (b === 'root') continue;
        const o = boneIndices[b] * S + 3;
        tmpQLocal.set(0, 0, 0, 1);
        tmpQWorld.set(pose[o], pose[o + 1], pose[o + 2], pose[o + 3]);
        tmpQLocal.slerp(tmpQWorld, edgeW).normalize();
        pose[o] = tmpQLocal.x; pose[o + 1] = tmpQLocal.y; pose[o + 2] = tmpQLocal.z; pose[o + 3] = tmpQLocal.w;
      }
    }
    model.update(pose);
    hipsPos.push(pose[hipIndex * S], pose[hipIndex * S + 1], pose[hipIndex * S + 2]);
    const snap = {} as Record<HumanoidBone, Vec3>;
    for (const b of HUMANOID_BONES) {
      const bi = boneIndices[b];
      const o = bi * S;
      snap[b] = [model.at[o], model.at[o + 1], model.at[o + 2]];
      const tr = tracksByBone.get(b)!;
      // Enforce hemisphere continuity for smooth slerp!
      let qx = pose[o + 3], qy = pose[o + 4], qz = pose[o + 5], qw = pose[o + 6];
      if (tr.length >= 4) {
        const dot = tr[tr.length - 4] * qx + tr[tr.length - 3] * qy + tr[tr.length - 2] * qz + tr[tr.length - 1] * qw;
        if (dot < 0) { qx = -qx; qy = -qy; qz = -qz; qw = -qw; }
      }
      tr.push(qx, qy, qz, qw);
      const pi = skeleton.parents[bi];
      if (pi >= 0 && b !== 'hips' && b !== 'root') {
        const expected = dims.offsets[b].length();
        const actual = vdist(snap[b], [model.at[pi * S], model.at[pi * S + 1], model.at[pi * S + 2]]);
        maxBoneErrMm = Math.max(maxBoneErrMm, Math.abs(actual - expected) * 1000);
      }
    }
    solvedBones.push(snap);
    farFootBelowFloorMm = Math.max(farFootBelowFloorMm, Math.max(0, dims.ankle - snap.footL[1]) * 1000, Math.max(0, dims.ankle - snap.footR[1]) * 1000);
    if (drop < 0.08) { standFootZL.push(snap.footL[2]); standFootZR.push(snap.footR[2]); }
    if (drop > 0.90) { sitFootZL.push(snap.footL[2]); sitFootZR.push(snap.footR[2]); }
  }

  // Build jitter-after metric from solved bones (mapped to comparable shoulder/wrist/knee positions).
  const solvedAsPts: Vec3[][] = solvedBones.map((s) => {
    const a: Vec3[] = Array.from({ length: 33 }, () => [0, 0, 0] as Vec3);
    a[MP.L_SH] = s.upperArmL; a[MP.R_SH] = s.upperArmR;
    a[MP.L_WR] = s.handL; a[MP.R_WR] = s.handR;
    a[MP.L_KN] = s.shinL; a[MP.R_KN] = s.shinR;
    return a;
  });
  const jAfter = {
    shoulders: jitterMm(solvedAsPts, [MP.L_SH, MP.R_SH]),
    wrists: jitterMm(solvedAsPts, [MP.L_WR, MP.R_WR]),
    knees: jitterMm(solvedAsPts, [MP.L_KN, MP.R_KN]),
  };

  // Build reusable slice helper for `fresnel-motion-v1` `AnimationClip`s.
  const makeClip = (name: string, i0: number, i1: number): THREE.AnimationClip => {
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
  };

  const fullClip = makeClip('Sit down & up (video)', 0, n - 1);
  const sitClip = makeClip('Sit down (video)', sitStart, Math.min(n - 1, sitEnd + 2));
  const seatedClip = makeClip('Seated (video)', Math.min(n - 1, sitEnd), Math.max(sitEnd + 1, riseStart));
  const standClip = makeClip('Stand up (video)', Math.max(0, riseStart - 2), riseEnd);

  const compact = (clipObj: THREE.AnimationClip) => {
    const json = THREE.AnimationClip.toJSON(clipObj);
    json.duration = Math.round(json.duration * 1e4) / 1e4;
    for (const t of json.tracks) {
      t.times = Array.from(t.times, (v) => Math.round(v * 1e4) / 1e4);
      t.values = Array.from(t.values, (v) => Math.round(v * 1e4) / 1e4);
    }
    return json;
  };
  const motion: MotionFile = {
    format: 'fresnel-motion-v1',
    params: { seated: false },
    layers: [
      {
        name: 'Body',
        start: 'Lower',
        states: {
          Lower: { motion: 'Sit down (video)' },
          Rest: { motion: 'Seated (video)' },
          Rise: { motion: 'Stand up (video)' },
        },
        transitions: [
          { from: 'Rest', to: 'Rise', when: { seated: false }, fade: 0.12 },
          { from: 'Lower', to: 'Rest', when: { seated: true }, fade: 0.12 },
        ],
      },
    ],
    clips: [compact(sitClip), compact(seatedClip), compact(standClip)],
  };
  void fullClip;

  const span = (xs: readonly number[]) => (xs.length ? (Math.max(...xs) - Math.min(...xs)) * 100 : 0);
  const standingHipYs = solvedBones.filter((_, i) => dropCurve[i] < 0.08).map((s) => s.hips[1]);
  const seatedHipYs = solvedBones.filter((_, i) => dropCurve[i] > 0.90).map((s) => s.hips[1]);
  const round2 = (v: number) => Math.round(v * 100) / 100;
  void tmpP;

  return {
    motion,
    metrics: {
      frames: n,
      fps,
      seatHeight,
      deLeanDeg: round2((leanRad * 180) / Math.PI),
      jitterMmBefore: {
        shoulders: round2(jBefore.shoulders),
        wrists: round2(jBefore.wrists),
        knees: round2(jBefore.knees),
      },
      jitterMmAfter: {
        shoulders: round2(jAfter.shoulders),
        wrists: round2(jAfter.wrists),
        knees: round2(jAfter.knees),
      },
      standingHipCm: round2(median(standingHipYs) * 100),
      seatedHipCm: round2(median(seatedHipYs) * 100),
      farFootBelowFloorMm: round2(farFootBelowFloorMm),
      maxFootSlideStandingCm: round2(Math.max(span(standFootZL), span(standFootZR))),
      maxFootSlideSeatedCm: round2(Math.max(span(sitFootZL), span(sitFootZR))),
      maxHandToKneeMmSeated: round2(handKneeDists.length ? Math.max(...handKneeDists) : 0),
      boneLengthErrorMm: round2(maxBoneErrMm),
      sitFrames: [sitStart, sitEnd],
      standFrames: [riseStart, riseEnd],
    },
    cleanedLandmarks,
    rawLandmarks,
    solvedBones,
  };
}
