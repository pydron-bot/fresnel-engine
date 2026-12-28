/**
 * Single seamless closed quadruped skin builder (`src/experimental/animals/mesh.ts`).
 * Pure TypeScript (zero Three.js / DOM imports).
 *
 * Trunk, withers, brisket, dewlap, neck, arched mane crest, cranium, brow/orbits, stop,
 * cheeks, muzzle, jaw, tail, muscular shoulder blades, haunches/thighs, all 4 legs, and
 * hooves/paws are sculpted as ONE smooth-unioned signed-distance field (`smin`) extracted
 * via bilaterally symmetric Dual Surface Nets with Newton isosurface projection and analytic
 * SDF-gradient normals — ZERO seams at legs, shoulders, hips, neck, or tail!
 *
 * Thin cupped triangular/drop/lateral ears, eyeballs, wet nose pad, antlers/horns, hoof
 * keratin tips, and flowing mane/tail ribbons are attached cleanly on exact head/tail/foot
 * bones with matching vertex layout.
 */
import type { AnimalParams } from './params';

export const ANIMAL_BONE = {
  PELVIS: 0,
  SPINE1: 1,
  SPINE2: 2,
  NECK1: 3,
  NECK2: 4,
  HEAD: 5,
  TAIL1: 6,
  TAIL2: 7,
  TAIL3: 8,
  FL_UPPER: 9,
  FL_LOWER: 10,
  FL_PASTERN: 11,
  FL_FOOT: 12,
  FR_UPPER: 13,
  FR_LOWER: 14,
  FR_PASTERN: 15,
  FR_FOOT: 16,
  RL_UPPER: 17,
  RL_LOWER: 18,
  RL_CANNON: 19,
  RL_FOOT: 20,
  RR_UPPER: 21,
  RR_LOWER: 22,
  RR_CANNON: 23,
  RR_FOOT: 24,
  COUNT: 25,
} as const;

export const ANIMAL_BONE_PARENTS: readonly number[] = [
  -1, 0, 1, 2, 3, 4, 0, 6, 7,
  2, 9, 10, 11,
  2, 13, 14, 15,
  0, 17, 18, 19,
  0, 21, 22, 23,
];

export interface V3 { x: number; y: number; z: number }

export interface AnimalRestSkeleton {
  readonly restPos: readonly V3[];
  readonly pelvisY: number;
  readonly shoulderY: number;
  readonly withersY: number;
  readonly croupY: number;
  readonly chestBottomY: number;
  readonly frontSocketZ: number;
  readonly hindSocketZ: number;
  readonly headForward: V3;
  readonly frontLen1: number;
  readonly frontLen2: number;
  readonly frontLen3: number;
  readonly hindLen1: number;
  readonly hindLen2: number;
  readonly hindLen3: number;
  readonly eyeLeft: V3;
  readonly eyeRight: V3;
  readonly eyeRadius: number;
  readonly noseTip: V3;
}

export interface AnimalFeatureMesh {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint16Array;
  readonly skinIndices: Uint8Array;
  readonly skinWeights: Float32Array;
}

export interface AnimalSkinMesh {
  /** Single seamless SDF body + cupped ears (with skin weights summing strictly to 1.0). */
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint16Array;
  readonly skinIndices: Uint8Array;
  readonly skinWeights: Float32Array;
  readonly skeleton: AnimalRestSkeleton;
  readonly vertexCount: number;
  readonly triangleCount: number;
  /** Optional non-furred anatomical attachments bound to the exact same skeleton. */
  readonly eyes: AnimalFeatureMesh;
  readonly nose: AnimalFeatureMesh;
  readonly hardParts: AnimalFeatureMesh | null;
  readonly hairCurtain: AnimalFeatureMesh | null;
}

const v3 = (x: number, y: number, z: number): V3 => ({ x, y, z });
const add3 = (a: V3, b: V3): V3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const sub3 = (a: V3, b: V3): V3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const scale3 = (a: V3, s: number): V3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
const len3 = (a: V3): number => Math.hypot(a.x, a.y, a.z) || 1e-6;
const norm3 = (a: V3): V3 => scale3(a, 1 / len3(a));
const cross3 = (a: V3, b: V3): V3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

const HEAD_PITCH_RAD = -0.18;

/** Compute exact anatomical rest skeleton positions directly anchored to `shoulderHeight` (no hip hump!). */
export function buildAnimalRestSkeleton(p: AnimalParams): AnimalRestSkeleton {
  const zHalf = p.trunkLength * 0.5;
  const frontSocketZ = zHalf * 0.86;
  const hindSocketZ = -zHalf * 0.88;

  // Ground all vertical landmarks strictly from `p.shoulderHeight` (withers = true standing height!).
  const withersY = p.shoulderHeight;
  const chestBottomY = Math.max(0.05, withersY - p.chestDepth);
  const croupY = withersY + p.rumpLift - p.withersLift * 0.25;
  const shoulderY = chestBottomY + p.chestDepth * 0.42;
  const pelvisY = croupY - p.rumpDepth * 0.44;

  const neckBase = v3(0, lerp(shoulderY, withersY, 0.52), frontSocketZ + p.chestDepth * 0.14);
  const nd = v3(0, Math.sin(p.neckPitchRad), Math.cos(p.neckPitchRad));
  const neckMid = add3(neckBase, scale3(nd, p.neckLength * 0.50));
  const neckArchOffset = v3(0, p.neckArch * p.neckBaseR * 0.48, -p.neckArch * p.neckBaseR * 0.18);
  const headBase = add3(neckBase, scale3(nd, p.neckLength));

  const headForward = v3(0, Math.sin(HEAD_PITCH_RAD), Math.cos(HEAD_PITCH_RAD));
  const tailBase = v3(0, croupY - p.rumpDepth * 0.22, hindSocketZ - p.rumpDepth * 0.30);
  const tailDir = (s: number): V3 => {
    const pitch = p.tailPitchRad + p.tailCurve * s;
    return v3(0, Math.sin(pitch), -Math.cos(pitch));
  };
  const tailMid = add3(tailBase, scale3(tailDir(0.28), p.tailLength * 0.45));
  const tailTip = add3(tailMid, scale3(tailDir(0.82), p.tailLength * 0.55));

  const fL3 = p.shoulderHeight * p.frontPasternFrac;
  const hL3 = p.shoulderHeight * p.hindCannonFrac;

  const restPos: V3[] = new Array(ANIMAL_BONE.COUNT);
  restPos[ANIMAL_BONE.PELVIS] = v3(0, pelvisY, hindSocketZ * 0.72);
  restPos[ANIMAL_BONE.SPINE1] = v3(0, lerp(pelvisY, shoulderY, 0.52), 0);
  restPos[ANIMAL_BONE.SPINE2] = v3(0, lerp(shoulderY, withersY, 0.25), frontSocketZ * 0.62);
  restPos[ANIMAL_BONE.NECK1] = neckBase;
  restPos[ANIMAL_BONE.NECK2] = add3(neckMid, scale3(neckArchOffset, 0.45));
  restPos[ANIMAL_BONE.HEAD] = headBase;
  restPos[ANIMAL_BONE.TAIL1] = tailBase;
  restPos[ANIMAL_BONE.TAIL2] = tailMid;
  restPos[ANIMAL_BONE.TAIL3] = tailTip;

  const placeLegs = (side: 1 | -1, fBase: number, hBase: number): void => {
    const fx = side * p.frontHalfSpan;
    const hx = side * p.hindHalfSpan;
    // Front leg: shoulder socket -> elbow tucked cleanly under brisket -> straight plumb forearm -> hoof/paw
    restPos[fBase] = v3(fx, shoulderY, frontSocketZ);
    restPos[fBase + 1] = v3(fx, Math.max(fL3 * 1.6, chestBottomY + p.chestDepth * 0.06), frontSocketZ - p.elbowBackOffset * 0.32);
    restPos[fBase + 2] = v3(fx, fL3 * 0.90, frontSocketZ + p.footLength * 0.04);
    restPos[fBase + 3] = v3(fx, 0.0, frontSocketZ + p.footLength * 0.28);

    // Hind leg: hip socket -> stifle forward at flank -> hock angled cleanly behind -> vertical cannon to hoof/paw
    restPos[hBase] = v3(hx, pelvisY, hindSocketZ);
    restPos[hBase + 1] = v3(hx, Math.max(hL3 * 1.7, chestBottomY + p.chestDepth * 0.14), hindSocketZ + p.hockBackOffset * 0.48);
    restPos[hBase + 2] = v3(hx, hL3 * 0.96, hindSocketZ - p.hockBackOffset * 0.72);
    restPos[hBase + 3] = v3(hx, 0.0, hindSocketZ - p.footLength * 0.10);
  };
  placeLegs(1, ANIMAL_BONE.FL_UPPER, ANIMAL_BONE.RL_UPPER);
  placeLegs(-1, ANIMAL_BONE.FR_UPPER, ANIMAL_BONE.RR_UPPER);

  // Exact rest segment lengths so `solveTwoBone` preserves proud straight anatomy at stand (zero mantis crouch!).
  const fL1 = len3(sub3(restPos[ANIMAL_BONE.FL_LOWER], restPos[ANIMAL_BONE.FL_UPPER]));
  const fL2 = len3(sub3(restPos[ANIMAL_BONE.FL_PASTERN], restPos[ANIMAL_BONE.FL_LOWER]));
  const hL1 = len3(sub3(restPos[ANIMAL_BONE.RL_LOWER], restPos[ANIMAL_BONE.RL_UPPER]));
  const hL2 = len3(sub3(restPos[ANIMAL_BONE.RL_CANNON], restPos[ANIMAL_BONE.RL_LOWER]));

  const isDeer = p.coat === 'deer';
  const eyeRadius = Math.max(isDeer ? 0.016 : 0.0055, p.headHeight * (isDeer ? 0.145 : 0.115));
  const eyeZ = p.headLength * (isDeer ? 0.22 : 0.24);
  const eyeY = p.headHeight * (isDeer ? 0.16 : 0.18);
  const eyeX = p.headWidth * (isDeer ? 0.90 : 0.72);
  const eyeLeft = add3(headBase, add3(scale3(headForward, eyeZ), v3(eyeX, eyeY, 0)));
  const eyeRight = add3(headBase, add3(scale3(headForward, eyeZ), v3(-eyeX, eyeY, 0)));
  const noseTip = add3(
    headBase,
    add3(
      scale3(headForward, p.headLength * (isDeer ? 0.42 : 0.44) + p.snoutLength * (isDeer ? 0.98 : 0.98)),
      v3(0, -p.foreheadStop * 0.80 - p.headHeight * (isDeer ? 0.08 : 0.04), 0),
    ),
  );

  return {
    restPos,
    pelvisY,
    shoulderY,
    withersY,
    croupY,
    chestBottomY,
    frontSocketZ,
    hindSocketZ,
    headForward,
    frontLen1: fL1,
    frontLen2: fL2,
    frontLen3: fL3,
    hindLen1: hL1,
    hindLen2: hL2,
    hindLen3: hL3,
    eyeLeft,
    eyeRight,
    eyeRadius,
    noseTip,
  };
}

// ============================================================================
// Pure analytic SDF primitives (polynomial smooth-union / smooth-subtract!)
// ============================================================================

function smin(a: number, b: number, k: number): number {
  if (k <= 1e-6) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

function smax(a: number, b: number, k: number): number {
  if (k <= 1e-6) return Math.max(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + h * h * k * 0.25;
}

interface CapSeg {
  ax: number; ay: number; az: number;
  bx: number; by: number; bz: number;
  r0: number; r1: number;
  abx: number; aby: number; abz: number;
  invLen2: number;
  k: number;
  /** Optional lateral X compression (`1` = round, `< 1` = flattened muscular blade/thigh). */
  sx: number;
}

interface Ellip {
  cx: number; cy: number; cz: number;
  invRx: number; invRy: number; invRz: number;
  minR: number;
  k: number;
  /** `true` = subtract smoothly (eye sockets / jaw hollow). */
  sub?: boolean;
  /** Optional Z-slope pitch (radians around X). */
  cp: number; sp: number;
}

function makeCap(a: V3, b: V3, r0: number, r1: number, k: number, sx = 1): CapSeg {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const l2 = abx * abx + aby * aby + abz * abz || 1e-8;
  return { ax: a.x, ay: a.y, az: a.z, bx: b.x, by: b.y, bz: b.z, r0, r1, abx, aby, abz, invLen2: 1 / l2, k, sx };
}

function evalCap(c: CapSeg, px: number, py: number, pz: number): number {
  const apx = px - c.ax, apy = py - c.ay, apz = pz - c.az;
  const dot = (apx * c.abx + apy * c.aby + apz * c.abz) * c.invLen2;
  const t = dot < 0 ? 0 : dot > 1 ? 1 : dot;
  const dx = (apx - c.abx * t) / c.sx;
  const dy = apy - c.aby * t;
  const dz = apz - c.abz * t;
  const r = c.r0 + (c.r1 - c.r0) * t;
  return (Math.sqrt(dx * dx + dy * dy + dz * dz) - r) * (c.sx < 1 ? c.sx : 1);
}

function makeEllip(center: V3, rx: number, ry: number, rz: number, k: number, pitchRad = 0, sub = false): Ellip {
  return {
    cx: center.x, cy: center.y, cz: center.z,
    invRx: 1 / Math.max(1e-4, rx),
    invRy: 1 / Math.max(1e-4, ry),
    invRz: 1 / Math.max(1e-4, rz),
    minR: Math.min(rx, ry, rz),
    k,
    sub,
    cp: Math.cos(pitchRad),
    sp: Math.sin(pitchRad),
  };
}

function evalEllip(e: Ellip, px: number, py: number, pz: number): number {
  const dx = px - e.cx;
  const dy0 = py - e.cy;
  const dz0 = pz - e.cz;
  const dy = dy0 * e.cp - dz0 * e.sp;
  const dz = dy0 * e.sp + dz0 * e.cp;
  const qx = dx * e.invRx, qy = dy * e.invRy, qz = dz * e.invRz;
  const k0 = Math.sqrt(qx * qx + qy * qy + qz * qz);
  if (k0 < 1e-6) return -e.minR;
  const gx = qx * e.invRx, gy = qy * e.invRy, gz = qz * e.invRz;
  const k1 = Math.sqrt(gx * gx + gy * gy + gz * gz);
  return (k0 * (k0 - 1)) / (k1 > 1e-6 ? k1 : 1e-6);
}

interface AnimalSdf {
  eval(px: number, py: number, pz: number): number;
  boundsMin: V3;
  boundsMax: V3;
}

/** Build the bilateral symmetric (`x >= 0`) continuous anatomical SDF for `p`. */
function buildAnimalSdf(p: AnimalParams, sk: AnimalRestSkeleton, minRadFloor: number): AnimalSdf {
  const rp = sk.restPos;
  const sc = p.shoulderHeight;
  const caps: CapSeg[] = [];
  const ellips: Ellip[] = [];
  const mr = (r: number): number => Math.max(minRadFloor, r);

  // ---- 1. Continuous trunk (ribcage + brisket + abdomen/loin + pelvis/croup — NO hip hump!) ----
  const chestZ = sk.frontSocketZ * 0.62;
  const chestCY = sk.withersY - p.chestDepth * 0.50;
  ellips.push(makeEllip(v3(0, chestCY, chestZ), p.chestWidth * 1.02, p.chestDepth * 0.50, p.trunkLength * 0.34, 0, -0.05));

  // Brisket / front sternum keel (rounded chest sticking slightly ahead of front legs!)
  ellips.push(makeEllip(
    v3(0, sk.chestBottomY + p.chestDepth * 0.34, sk.frontSocketZ + p.chestDepth * 0.14),
    p.chestWidth * 0.78,
    p.chestDepth * 0.33,
    p.chestDepth * 0.36,
    sc * 0.085,
  ));

  // Withers dorsal ridge flowing cleanly into upper neck base (no sharp lump!)
  ellips.push(makeEllip(
    v3(0, sk.withersY - p.chestDepth * 0.18 + p.withersLift * 0.16, sk.frontSocketZ * 0.80),
    p.chestWidth * 0.62,
    p.chestDepth * 0.22 + p.withersLift * 0.30,
    p.trunkLength * 0.23,
    sc * 0.095,
    0.16,
  ));

  // Waist / loin ellipsoid (controls canine waist tuck vs deep sagging cow barrel!).
  const waistTop = lerp(sk.croupY, sk.withersY, 0.48) - sc * 0.008;
  const waistBot = sk.chestBottomY + p.bellyTuck;
  const waistRY = Math.max(sc * 0.08, (waistTop - waistBot) * 0.5);
  const waistCY = (waistTop + waistBot) * 0.5;
  ellips.push(makeEllip(
    v3(0, waistCY, -p.trunkLength * 0.05),
    p.waistWidth * 1.00,
    waistRY,
    p.trunkLength * 0.32,
    sc * 0.115,
    Math.atan2(sk.withersY - sk.croupY, p.trunkLength) * 0.55,
  ));

  // Pelvis / croup (smooth rounded muscular rump, strictly anchored to `sk.croupY` — ZERO hump!).
  const rumpCY = sk.croupY - p.rumpDepth * 0.50;
  ellips.push(makeEllip(
    v3(0, rumpCY, sk.hindSocketZ * 0.96),
    p.rumpWidth * 1.04,
    p.rumpDepth * 0.50,
    p.trunkLength * 0.27,
    sc * 0.125,
    p.rumpLift < -0.02 ? 0.22 : 0.08,
  ));

  // ---- 2. Seamless neck + crest arch + optional dewlap ----
  const isDeerHead = p.coat === 'deer';
  const nb = rp[ANIMAL_BONE.NECK1];
  const nm = rp[ANIMAL_BONE.NECK2];
  const hb = rp[ANIMAL_BONE.HEAD];
  const neckStart = v3(0, nb.y - p.neckBaseR * 0.48, nb.z - p.neckBaseR * 0.72);
  caps.push(makeCap(neckStart, nm, p.neckBaseR * 1.04, lerp(p.neckBaseR, p.neckTipR, 0.52), sc * 0.125, 0.84));
  // Keep deer upper-neck -> skull junction sleek & sculpted so smin never bloats cheeks over the eyes!
  caps.push(makeCap(nm, hb, lerp(p.neckBaseR, p.neckTipR, 0.52), p.neckTipR * (isDeerHead ? 0.82 : 1.02), sc * (isDeerHead ? 0.042 : 0.095), isDeerHead ? 0.78 : 0.84));

  // Dorsal neck arch crest (prominent on horse & stag deer)
  if (p.neckArch > 0.05) {
    const c0 = add3(neckStart, v3(0, p.neckBaseR * 0.52, -p.neckBaseR * 0.18));
    const c1 = add3(nm, v3(0, p.neckBaseR * (0.28 + p.neckArch * 0.34), -p.neckBaseR * 0.20));
    const c2 = add3(hb, v3(0, p.neckTipR * (isDeerHead ? 0.36 : 0.58), -p.neckTipR * (isDeerHead ? 0.65 : 0.52)));
    caps.push(makeCap(c0, c1, p.neckBaseR * 0.54, p.neckTipR * 0.62, sc * 0.085, 0.62));
    caps.push(makeCap(c1, c2, p.neckTipR * 0.62, p.neckTipR * (isDeerHead ? 0.34 : 0.44), sc * (isDeerHead ? 0.036 : 0.068), 0.58));
  }

  // Ventral throat/brisket dewlap fold (cattle!)
  if (p.dewlapScale > 0.05) {
    const d0 = v3(0, sk.chestBottomY + p.chestDepth * 0.12, sk.frontSocketZ + p.chestDepth * 0.22);
    const d1 = add3(nm, v3(0, -p.neckBaseR * 0.88, p.neckBaseR * 0.35));
    const d2 = add3(hb, v3(0, -p.neckTipR * 0.92, p.neckTipR * 0.25));
    caps.push(makeCap(d0, d1, p.neckBaseR * 0.42 * p.dewlapScale, p.neckTipR * 0.44 * p.dewlapScale, sc * 0.065, 0.36));
    caps.push(makeCap(d1, d2, p.neckTipR * 0.44 * p.dewlapScale, p.neckTipR * 0.24 * p.dewlapScale, sc * 0.055, 0.36));
  }

  // ---- 3. Cranium, cheekbones/jowls, stop, muzzle & lower jaw ----
  const hf = sk.headForward;
  const hR = p.headWidth;
  // Cranium dome (sleeker & smaller smin on deer so cheeks, brows & eyes sculpt crisply!)
  ellips.push(makeEllip(
    add3(hb, v3(0, p.headHeight * (isDeerHead ? 0.14 : 0.12), -p.headLength * (isDeerHead ? 0.06 : 0.04))),
    hR * (isDeerHead ? 0.82 : 0.94),
    p.headHeight * (isDeerHead ? 0.52 : 0.62),
    p.headLength * (isDeerHead ? 0.48 : 0.56),
    sc * (isDeerHead ? 0.032 : 0.072),
    HEAD_PITCH_RAD,
  ));
  // Occipital blend into upper neck
  ellips.push(makeEllip(
    add3(hb, v3(0, -p.headHeight * 0.08, -p.headLength * (isDeerHead ? 0.28 : 0.24))),
    hR * (isDeerHead ? 0.64 : 0.78),
    p.headHeight * (isDeerHead ? 0.44 : 0.52),
    p.headLength * 0.34,
    sc * (isDeerHead ? 0.034 : 0.068),
  ));
  // Cheekbone / masseter jowl pads (horse, dog, cat!)
  if (p.cheekJowl > 0.05) {
    ellips.push(makeEllip(
      add3(hb, add3(scale3(hf, p.headLength * 0.06), v3(hR * 0.46, -p.headHeight * 0.18, 0))),
      hR * (0.46 + 0.14 * p.cheekJowl),
      p.headHeight * (0.36 + 0.10 * p.cheekJowl),
      p.headLength * 0.34,
      sc * 0.042,
    ));
  }
  // Upper nasal bridge & muzzle: graceful continuous tapering wedge on deer (never a skinny pipe or fat dog nose!)
  const isDeer = p.coat === 'deer';
  const mStart = add3(hb, add3(scale3(hf, p.headLength * (isDeer ? 0.18 : 0.30)), v3(0, p.headHeight * (isDeer ? 0.12 : 0.02) - p.foreheadStop * 0.72, 0)));
  const mEnd = add3(hb, add3(scale3(hf, p.headLength * (isDeer ? 0.42 : 0.42) + p.snoutLength * (isDeer ? 0.94 : 0.92)), v3(0, -p.foreheadStop * 0.85 - p.headHeight * (isDeer ? 0.08 : 0.04), 0)));
  const mR0 = isDeer ? hR * 0.66 : lerp(hR * 0.54, hR * 0.74, p.muzzleBoxy);
  const mR1 = isDeer ? Math.max(minRadFloor * 0.78, hR * 0.30) : lerp(hR * 0.34, hR * 0.62, p.snoutTaper * 0.7 + p.muzzleBoxy * 0.3);
  caps.push(makeCap(mStart, mEnd, isDeer ? Math.max(minRadFloor * 0.88, mR0) : mr(mR0), isDeer ? mR1 : mr(mR1), sc * (isDeer ? 0.024 : 0.028), isDeer ? 0.78 : lerp(0.92, 1.15, p.muzzleBoxy)));

  // Lower jaw (mandible) tapering smoothly from throat under the wedge muzzle!
  const jStart = add3(hb, add3(scale3(hf, p.headLength * 0.06), v3(0, -p.headHeight * (isDeer ? 0.28 : 0.34), 0)));
  const jEnd = add3(mEnd, v3(0, -mR1 * (isDeer ? 0.55 : 0.42), -p.snoutLength * (isDeer ? 0.10 : 0.08)));
  caps.push(makeCap(jStart, jEnd, isDeer ? Math.max(minRadFloor * 0.78, mR0 * 0.80) : mr(mR0 * 0.76), isDeer ? Math.max(minRadFloor * 0.68, mR1 * 0.72) : mr(mR1 * 0.72), sc * 0.024, isDeer ? 0.80 : 0.96));

  // Subtle supraorbital brow ridge & eye socket orbital hollows so glossy eyeballs read inside real sculpted lids!
  if (isDeer) {
    ellips.push(makeEllip(
      add3(sk.eyeLeft, v3(-sk.eyeRadius * 0.12, sk.eyeRadius * 0.92, -sk.eyeRadius * 0.10)),
      sk.eyeRadius * 0.78,
      sk.eyeRadius * 0.36,
      sk.eyeRadius * 1.12,
      sc * 0.014,
    ));
  }
  ellips.push(makeEllip(
    add3(sk.eyeLeft, scale3(hf, sk.eyeRadius * (isDeer ? 0.28 : 0.2))),
    sk.eyeRadius * (isDeer ? 0.90 : 1.15),
    sk.eyeRadius * (isDeer ? 0.80 : 0.92),
    sk.eyeRadius * (isDeer ? 0.92 : 1.05),
    sc * 0.010,
    0,
    true,
  ));

  // ---- 4. Continuous tail dock / full tail (blends seamlessly from croup!) ----
  const t0 = rp[ANIMAL_BONE.TAIL1];
  const t1 = rp[ANIMAL_BONE.TAIL2];
  const t2 = rp[ANIMAL_BONE.TAIL3];
  const tR0 = mr(p.tailWidth * 0.95);
  const tR1 = mr(p.tailWidth * (0.72 + p.tailFluff * 0.32));
  const tR2 = mr(p.tailWidth * lerp(0.32, 0.58, p.tailFluff * 0.65));
  caps.push(makeCap(add3(t0, v3(0, 0.01 * sc, p.rumpDepth * 0.12)), t1, tR0, tR1, sc * 0.055, 0.90));
  caps.push(makeCap(t1, t2, tR1, tR2, sc * 0.032, 0.90));

  // ---- 5. Right-side (`x >= 0`) shoulder blade, haunch thigh & 2 legs (mirrored automatically!) ----
  const mf = p.muscleFullness;
  const fUpper = rp[ANIMAL_BONE.FL_UPPER];
  const fElbow = rp[ANIMAL_BONE.FL_LOWER];
  const fWrist = rp[ANIMAL_BONE.FL_PASTERN];
  const fFoot = rp[ANIMAL_BONE.FL_FOOT];

  // Scapula / shoulder blade pad melting diagonally across ribcage!
  ellips.push(makeEllip(
    v3(p.frontHalfSpan * 0.86, lerp(fUpper.y, sk.withersY, 0.44), sk.frontSocketZ * 0.86),
    p.chestWidth * 0.36 * mf,
    p.chestDepth * 0.36,
    p.chestDepth * 0.25 * mf,
    sc * 0.075,
    0.35,
  ));
  // Upper arm (humerus / triceps) melting cleanly into chest + scapula!
  caps.push(makeCap(fUpper, fElbow, mr(p.limbRadius * 2.25 * mf), mr(p.limbRadius * 1.48 * mf), sc * 0.068, 0.82));
  // Forearm (radius) — crisp elbow contour!
  caps.push(makeCap(fElbow, fWrist, mr(p.limbRadius * 1.42 * mf), mr(p.limbRadius * 1.00), sc * 0.026, 0.94));
  // Cannon / pastern straight down into ankle!
  caps.push(makeCap(fWrist, v3(fFoot.x, mr(p.footLength * 0.32), fFoot.z - p.footLength * 0.12), mr(p.limbRadius * 1.02), mr(p.limbRadius * lerp(0.95, 1.08, p.footBlend)), sc * 0.020, 0.98));
  // Front hoof / cushioned paw (flattened cleanly at y = 0 below!)
  ellips.push(makeEllip(
    v3(fFoot.x, lerp(p.footLength * 0.28, p.footLength * 0.22, p.footBlend), fFoot.z + p.footLength * 0.10),
    mr(p.footWidth * 0.54),
    mr(p.footLength * lerp(0.42, 0.32, p.footBlend)),
    mr(p.footLength * 0.58),
    sc * 0.022,
  ));

  // Hind leg: haunch/thigh -> gaskin/shin -> hock/cannon -> hoof/paw!
  const hHip = rp[ANIMAL_BONE.RL_UPPER];
  const hStifle = rp[ANIMAL_BONE.RL_LOWER];
  const hHock = rp[ANIMAL_BONE.RL_CANNON];
  const hFoot = rp[ANIMAL_BONE.RL_FOOT];

  // Muscular teardrop glute + thigh seamlessly melting into pelvis & flank (ZERO tube seam!).
  ellips.push(makeEllip(
    v3(p.hindHalfSpan * 0.86, lerp(hHip.y, hStifle.y, 0.38), lerp(hHip.z, hStifle.z, 0.32) - p.rumpDepth * 0.04),
    p.rumpWidth * 0.44 * mf,
    p.rumpDepth * 0.48 * mf,
    p.rumpDepth * 0.36 * mf,
    sc * 0.088,
    -0.28,
  ));
  caps.push(makeCap(hHip, hStifle, mr(p.limbRadius * 2.95 * mf), mr(p.limbRadius * 1.80 * mf), sc * 0.072, 0.78));
  // Gaskin / lower thigh — crisp Achilles/hock contour!
  caps.push(makeCap(hStifle, hHock, mr(p.limbRadius * 1.72 * mf), mr(p.limbRadius * 1.06), sc * 0.026, 0.86));
  // Hind cannon straight down into foot!
  caps.push(makeCap(hHock, v3(hFoot.x, mr(p.footLength * 0.32), hFoot.z - p.footLength * 0.12), mr(p.limbRadius * 1.06), mr(p.limbRadius * lerp(0.95, 1.08, p.footBlend)), sc * 0.020, 0.98));
  // Hind hoof / paw
  ellips.push(makeEllip(
    v3(hFoot.x, lerp(p.footLength * 0.28, p.footLength * 0.22, p.footBlend), hFoot.z + p.footLength * 0.10),
    mr(p.footWidth * 0.54),
    mr(p.footLength * lerp(0.42, 0.32, p.footBlend)),
    mr(p.footLength * 0.58),
    sc * 0.022,
  ));

  // Tight bounds (+padding for Surface Nets margin)
  const pad = Math.max(0.045, sc * 0.11);
  const maxX = Math.max(p.chestWidth, p.rumpWidth, p.waistWidth, p.hindHalfSpan + p.footWidth) + pad;
  const maxY = Math.max(hb.y + p.headHeight * 0.95, sk.withersY + p.withersLift * 0.5, sk.croupY) + pad;
  const minZ = Math.min(t0.z, t1.z, t2.z, hHock.z) - p.tailWidth - pad;
  const maxZ = Math.max(mEnd.z, jEnd.z, fFoot.z + p.footLength) + pad;

  const evalSdf = (rawX: number, py: number, pz: number): number => {
    const px = Math.abs(rawX); // Exact left/right bilateral symmetry!
    let d = 1e6;
    for (let i = 0; i < ellips.length; i++) {
      const e = ellips[i];
      const ed = evalEllip(e, px, py, pz);
      if (e.sub) d = smax(d, -ed, e.k);
      else d = i === 0 ? ed : smin(d, ed, e.k);
    }
    for (let i = 0; i < caps.length; i++) {
      const c = caps[i];
      d = smin(d, evalCap(c, px, py, pz), c.k);
    }
    // Flat clean hoof/paw ground contact at `y = 0`!
    d = smax(d, -py, sc * 0.008);
    return d;
  };

  return {
    eval: evalSdf,
    boundsMin: v3(-maxX, -pad * 0.55, minZ),
    boundsMax: v3(maxX, maxY, maxZ),
  };
}

// Analytic central-difference SDF gradient (`∇f`), zero heap allocations.
let _gx = 0, _gy = 1, _gz = 0;
function gradSdf(sdf: AnimalSdf, x: number, y: number, z: number, eps: number): void {
  const gx = sdf.eval(x + eps, y, z) - sdf.eval(x - eps, y, z);
  const gy = sdf.eval(x, y + eps, z) - sdf.eval(x, y - eps, z);
  const gz = sdf.eval(x, y, z + eps) - sdf.eval(x, y, z - eps);
  const l = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1;
  _gx = gx / l; _gy = gy / l; _gz = gz / l;
}

// ============================================================================
// Dual Surface Nets extraction + Newton isosurface projection
// ============================================================================

const CUBE_CORNERS = [
  [0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0],
  [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1],
] as const;

const CUBE_EDGES: readonly [number, number][] = [
  [0, 1], [2, 3], [4, 5], [6, 7],
  [0, 2], [1, 3], [4, 6], [5, 7],
  [0, 4], [1, 5], [2, 6], [3, 7],
];

function extractSurfaceNets(sdf: AnimalSdf, cellSize: number): { pos: number[]; nrm: number[]; idx: number[] } {
  const maxHalfX = Math.max(Math.abs(sdf.boundsMin.x), Math.abs(sdf.boundsMax.x));
  const halfNx = Math.max(6, Math.ceil(maxHalfX / cellSize));
  const nx = halfNx * 2;
  const sy = sdf.boundsMax.y - sdf.boundsMin.y;
  const sz = sdf.boundsMax.z - sdf.boundsMin.z;
  const ny = Math.max(8, Math.ceil(sy / cellSize));
  const nz = Math.max(8, Math.ceil(sz / cellSize));
  // Guarantee an exact grid plane at `x = 0` so mirroring produces zero pinholes or seam drift!
  const ox = -halfNx * cellSize;
  const oy = sdf.boundsMin.y;
  const oz = sdf.boundsMin.z;
  const gx = nx + 1, gy = ny + 1, gz = nz + 1;

  // Evaluate half-grid (`x >= halfNx`, i.e., `px >= 0`) then mirror exactly across `halfNx`.
  const field = new Float32Array(gx * gy * gz);
  const strideY = gx, strideZ = gx * gy;
  for (let z = 0; z <= nz; z++) {
    const pz = oz + z * cellSize;
    for (let y = 0; y <= ny; y++) {
      const py = oy + y * cellSize;
      const row = z * strideZ + y * strideY;
      for (let x = halfNx; x <= nx; x++) {
        const px = ox + x * cellSize;
        const val = sdf.eval(px, py, pz);
        field[row + x] = val;
        if (x > halfNx) field[row + (nx - x)] = val;
      }
    }
  }

  const cellVert = new Int32Array(nx * ny * nz).fill(-1);
  const cStrideZ = nx * ny;
  const pos: number[] = [];
  const nrm: number[] = [];
  const idx: number[] = [];
  const cv = new Float32Array(8);
  const gradEps = cellSize * 0.35;

  for (let z = 0; z < nz; z++) {
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        let mask = 0;
        for (let c = 0; c < 8; c++) {
          const [cx, cy, cz] = CUBE_CORNERS[c];
          const val = field[(z + cz) * strideZ + (y + cy) * strideY + (x + cx)];
          cv[c] = val;
          if (val < 0) mask |= 1 << c;
        }
        if (mask === 0 || mask === 255) continue;

        let ax = 0, ay = 0, az = 0, count = 0;
        for (const [e0, e1] of CUBE_EDGES) {
          const v0 = cv[e0], v1 = cv[e1];
          if ((v0 < 0) === (v1 < 0)) continue;
          const t = v0 / (v0 - v1);
          const c0 = CUBE_CORNERS[e0], c1 = CUBE_CORNERS[e1];
          ax += c0[0] + (c1[0] - c0[0]) * t;
          ay += c0[1] + (c1[1] - c0[1]) * t;
          az += c0[2] + (c1[2] - c0[2]) * t;
          count++;
        }
        if (count === 0) continue;
        let vx = ox + (x + ax / count) * cellSize;
        let vy = oy + (y + ay / count) * cellSize;
        let vz = oz + (z + az / count) * cellSize;

        // 3 damped Newton projection steps onto exact `f(p) = 0` isosurface (tight clamp prevents crossovers!)
        for (let it = 0; it < 3; it++) {
          const f = sdf.eval(vx, vy, vz);
          gradSdf(sdf, vx, vy, vz, gradEps);
          const step = Math.max(-cellSize * 0.34, Math.min(cellSize * 0.34, f));
          vx -= _gx * step;
          vy -= _gy * step;
          vz -= _gz * step;
        }
        gradSdf(sdf, vx, vy, vz, gradEps);
        const id = pos.length / 3;
        pos.push(vx, vy, vz);
        nrm.push(_gx, _gy, _gz);
        cellVert[z * cStrideZ + y * nx + x] = id;
      }
    }
  }

  // Emit outward-wound quads for each sign-changing interior grid edge.
  const emitQuad = (a: number, b: number, c: number, d: number, refNx: number, refNy: number, refNz: number): void => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    const e1x = pos[b * 3] - pos[a * 3], e1y = pos[b * 3 + 1] - pos[a * 3 + 1], e1z = pos[b * 3 + 2] - pos[a * 3 + 2];
    const e2x = pos[c * 3] - pos[a * 3], e2y = pos[c * 3 + 1] - pos[a * 3 + 1], e2z = pos[c * 3 + 2] - pos[a * 3 + 2];
    const fnx = e1y * e2z - e1z * e2y;
    const fny = e1z * e2x - e1x * e2z;
    const fnz = e1x * e2y - e1y * e2x;
    if (fnx * refNx + fny * refNy + fnz * refNz >= 0) {
      idx.push(a, b, c, a, c, d);
    } else {
      idx.push(a, c, b, a, d, c);
    }
  };

  for (let z = 1; z < nz; z++) {
    for (let y = 1; y < ny; y++) {
      for (let x = 1; x < nx; x++) {
        const s0 = field[z * strideZ + y * strideY + x] < 0;
        // X-edge
        if (s0 !== (field[z * strideZ + y * strideY + (x - 1)] < 0)) {
          const outX = s0 ? -1 : 1;
          emitQuad(
            cellVert[(z - 1) * cStrideZ + (y - 1) * nx + (x - 1)],
            cellVert[(z - 1) * cStrideZ + y * nx + (x - 1)],
            cellVert[z * cStrideZ + y * nx + (x - 1)],
            cellVert[z * cStrideZ + (y - 1) * nx + (x - 1)],
            outX, 0, 0,
          );
        }
        // Y-edge
        if (s0 !== (field[z * strideZ + (y - 1) * strideY + x] < 0)) {
          const outY = s0 ? -1 : 1;
          emitQuad(
            cellVert[(z - 1) * cStrideZ + (y - 1) * nx + (x - 1)],
            cellVert[z * cStrideZ + (y - 1) * nx + (x - 1)],
            cellVert[z * cStrideZ + (y - 1) * nx + x],
            cellVert[(z - 1) * cStrideZ + (y - 1) * nx + x],
            0, outY, 0,
          );
        }
        // Z-edge
        if (s0 !== (field[(z - 1) * strideZ + y * strideY + x] < 0)) {
          const outZ = s0 ? -1 : 1;
          emitQuad(
            cellVert[(z - 1) * cStrideZ + (y - 1) * nx + (x - 1)],
            cellVert[(z - 1) * cStrideZ + (y - 1) * nx + x],
            cellVert[(z - 1) * cStrideZ + y * nx + x],
            cellVert[(z - 1) * cStrideZ + y * nx + (x - 1)],
            0, 0, outZ,
          );
        }
      }
    }
  }

  return { pos, nrm, idx };
}

// ============================================================================
// Distance-weighted skin assignment (strictly normalized to 1.0, side-gated!)
// ============================================================================

interface BoneSeg {
  bone: number;
  a: V3;
  b: V3;
  side: -1 | 0 | 1;
  weightBoost: number;
}

function distToSeg(px: number, py: number, pz: number, a: V3, b: V3): number {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const l2 = abx * abx + aby * aby + abz * abz;
  const t = l2 < 1e-8 ? 0 : Math.max(0, Math.min(1, ((px - a.x) * abx + (py - a.y) * aby + (pz - a.z) * abz) / l2));
  return Math.hypot(px - (a.x + abx * t), py - (a.y + aby * t), pz - (a.z + abz * t));
}

function buildBoneSegments(p: AnimalParams, sk: AnimalRestSkeleton): BoneSeg[] {
  const rp = sk.restPos;
  const snoutTip = sk.noseTip;
  const tEnd = add3(rp[ANIMAL_BONE.TAIL3], scale3(norm3(sub3(rp[ANIMAL_BONE.TAIL3], rp[ANIMAL_BONE.TAIL2])), p.tailLength * 0.25));
  const segs: BoneSeg[] = [
    { bone: ANIMAL_BONE.PELVIS, a: add3(rp[ANIMAL_BONE.PELVIS], v3(0, 0, -p.rumpDepth * 0.35)), b: rp[ANIMAL_BONE.SPINE1], side: 0, weightBoost: 0.92 },
    { bone: ANIMAL_BONE.SPINE1, a: rp[ANIMAL_BONE.SPINE1], b: rp[ANIMAL_BONE.SPINE2], side: 0, weightBoost: 0.95 },
    { bone: ANIMAL_BONE.SPINE2, a: rp[ANIMAL_BONE.SPINE2], b: rp[ANIMAL_BONE.NECK1], side: 0, weightBoost: 0.95 },
    { bone: ANIMAL_BONE.NECK1, a: rp[ANIMAL_BONE.NECK1], b: rp[ANIMAL_BONE.NECK2], side: 0, weightBoost: 1.0 },
    { bone: ANIMAL_BONE.NECK2, a: rp[ANIMAL_BONE.NECK2], b: rp[ANIMAL_BONE.HEAD], side: 0, weightBoost: 1.0 },
    { bone: ANIMAL_BONE.HEAD, a: add3(rp[ANIMAL_BONE.HEAD], v3(0, 0, -p.headLength * 0.10)), b: snoutTip, side: 0, weightBoost: 1.15 },
    { bone: ANIMAL_BONE.TAIL1, a: rp[ANIMAL_BONE.TAIL1], b: rp[ANIMAL_BONE.TAIL2], side: 0, weightBoost: 1.2 },
    { bone: ANIMAL_BONE.TAIL2, a: rp[ANIMAL_BONE.TAIL2], b: rp[ANIMAL_BONE.TAIL3], side: 0, weightBoost: 1.2 },
    { bone: ANIMAL_BONE.TAIL3, a: rp[ANIMAL_BONE.TAIL3], b: tEnd, side: 0, weightBoost: 1.2 },
  ];
  const pushLeg = (b: number, side: 1 | -1): void => {
    segs.push(
      { bone: b, a: rp[b], b: rp[b + 1], side, weightBoost: 1.0 },
      { bone: b + 1, a: rp[b + 1], b: rp[b + 2], side, weightBoost: 1.0 },
      { bone: b + 2, a: rp[b + 2], b: rp[b + 3], side, weightBoost: 1.05 },
      { bone: b + 3, a: rp[b + 3], b: add3(rp[b + 3], v3(0, 0, p.footLength * 0.55)), side, weightBoost: 1.15 },
    );
  };
  pushLeg(ANIMAL_BONE.FL_UPPER, 1);
  pushLeg(ANIMAL_BONE.FR_UPPER, -1);
  pushLeg(ANIMAL_BONE.RL_UPPER, 1);
  pushLeg(ANIMAL_BONE.RR_UPPER, -1);
  return segs;
}

function assignVertexSkin(
  px: number, py: number, pz: number,
  segs: readonly BoneSeg[],
  eps: number,
  outBi: number[],
  outBw: number[],
): void {
  const bestB = [0, 0, 0, 0];
  const bestW = [0, 0, 0, 0];
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    // Prevent left leg leaking onto right leg across narrow midline!
    if (s.side !== 0 && px * s.side < -eps * 0.4) continue;
    const d = distToSeg(px, py, pz, s.a, s.b);
    const inv = s.weightBoost / (d + eps);
    const w = inv * inv * inv * inv; // crisp 4th-power anatomical falloff
    if (w > bestW[3]) {
      bestW[3] = w; bestB[3] = s.bone;
      for (let k = 2; k >= 0; k--) {
        if (bestW[k + 1] > bestW[k]) {
          const tw = bestW[k]; bestW[k] = bestW[k + 1]; bestW[k + 1] = tw;
          const tb = bestB[k]; bestB[k] = bestB[k + 1]; bestB[k + 1] = tb;
        }
      }
    }
  }
  const sum = bestW[0] + bestW[1] + bestW[2] + bestW[3] || 1;
  outBi.push(bestB[0], bestB[1], bestB[2], bestB[3]);
  outBw.push(bestW[0] / sum, bestW[1] / sum, bestW[2] / sum, bestW[3] / sum);
}

// ============================================================================
// Sculpted cupped ears (upright pinna / lateral cow leaf / folded drop flap!)
// ============================================================================

interface AuxBuf {
  pos: number[];
  nrm: number[];
  idx: number[];
  bi: number[];
  bw: number[];
}

function addCuppedEar(buf: AuxBuf, p: AnimalParams, sk: AnimalRestSkeleton, side: 1 | -1): void {
  const hb = sk.restPos[ANIMAL_BONE.HEAD];
  const hf = sk.headForward;
  const rows = 8;
  const cols = 10; // wraps completely around front concave hollow + thick outer back rim!

  // Root ears on the OUTER corners of skull temples (NEVER midline horn spikes!)
  const droop = clamp01(p.earDroop);
  const uprightAmt = Math.max(0, 1 - droop * 2); // 1 upright (deer/shepherd/cat/horse), 0 lateral/drop
  const dropAmt = Math.max(0, droop * 2 - 1);    // 1 floppy drop (retriever/small dog)
  const lateralAmt = 1 - uprightAmt - dropAmt;   // 1 horizontal lateral (cow)

  const baseX = side * p.headWidth * (0.64 * uprightAmt + 0.80 * lateralAmt + 0.78 * dropAmt);
  const baseY = p.headHeight * (0.50 * uprightAmt + 0.28 * lateralAmt + 0.34 * dropAmt);
  const baseZ = -p.headLength * (0.10 * uprightAmt + 0.14 * lateralAmt + 0.06 * dropAmt);
  const root = add3(hb, v3(baseX, baseY, baseZ));

  // Primary ear axis from base to tip
  const upDir = norm3(v3(side * Math.sin(p.earSplayRad * 0.72), Math.cos(p.earPitchRad), Math.sin(p.earPitchRad) * 0.30 + 0.12));
  const latDir = norm3(v3(side * 0.96, 0.05, -0.22));
  const dropBaseDir = norm3(v3(side * 0.65, 0.18, 0.12));
  const axisStart = norm3(v3(
    upDir.x * uprightAmt + latDir.x * lateralAmt + dropBaseDir.x * dropAmt,
    upDir.y * uprightAmt + latDir.y * lateralAmt + dropBaseDir.y * dropAmt,
    upDir.z * uprightAmt + latDir.z * lateralAmt + dropBaseDir.z * dropAmt,
  ));

  const rowStarts: number[] = [];
  for (let r = 0; r <= rows; r++) {
    const u = r / rows; // 0 buried inside skull temple -> 1 rounded soft ear tip!
    // Drop ears fold crisply over at u ≈ 0.18 and drape straight down beside cheek!
    const fold = dropAmt * clamp01((u - 0.10) / 0.38);
    const localCenter = dropAmt > 0.01
      ? add3(
        root,
        v3(
          side * (axisStart.x * side * p.earLength * Math.min(u, 0.22) + fold * p.earWidth * 0.22 - fold * fold * p.earWidth * 0.18),
          axisStart.y * p.earLength * Math.min(u, 0.20) - (Math.max(0, u - 0.16) ** 1.12) * p.earLength * 1.05 * dropAmt + (u * p.earLength * (1 - dropAmt) * axisStart.y),
          axisStart.z * p.earLength * u * (1 - 0.65 * fold) + fold * p.earLength * 0.14,
        ),
      )
      : add3(root, scale3(axisStart, (u - 0.12) * p.earLength));

    const tan = dropAmt > 0.01 && u > 0.20
      ? norm3(v3(side * (0.12 - 0.22 * u), -1.0, 0.16))
      : axisStart;
    // Open cup faces forward-outward for upright ears, slightly downward-forward for lateral/drop!
    const faceHint = uprightAmt > 0.2
      ? norm3(v3(side * 0.42 + hf.x * 0.2, 0.12, 0.90))
      : lateralAmt > 0.2
        ? norm3(v3(0.0, -0.25, 0.96))
        : norm3(v3(side * 0.95, 0.05, 0.22));
    const widthDir = norm3(cross3(tan, faceHint));
    const thickDir = norm3(cross3(widthDir, tan));

    // Broad triangular canine/feline pinna, rounded teardrop deer/cow/retriever lobe!
    const baseBroad = lerp(0.95, 1.0, dropAmt);
    const wEnv = (1 - u * u * 0.88) * lerp(baseBroad, Math.sin(u * Math.PI * 0.86 + 0.22), 0.35 + 0.45 * dropAmt);
    const halfW = Math.max(0.0025, p.earWidth * 0.56 * wEnv);
    const thickness = Math.max(0.0022, p.earWidth * lerp(0.11, 0.16, 1 - u) * (1 - 0.45 * u));
    const cupDepth = halfW * lerp(0.46, 0.14, dropAmt) * (1 - u * 0.72);

    rowStarts.push(buf.pos.length / 3);
    for (let c = 0; c < cols; c++) {
      const ang = (c / cols) * Math.PI * 2;
      const sx = Math.cos(ang);
      const sy = Math.sin(ang); // +sy front/inner hollow, -sy rounded outer back
      // Scoop the inner surface concave so light catches the real ear rim!
      const cupShift = sy > 0 ? -cupDepth * (1 - sx * sx) * 0.65 : -cupDepth * (1 - sx * sx) * 0.25;
      const offW = sx * halfW;
      const offT = sy * thickness + cupShift;
      const wp = add3(localCenter, add3(scale3(widthDir, offW), scale3(thickDir, offT)));
      const nOut = norm3(add3(scale3(widthDir, sx * 0.45), scale3(thickDir, sy)));
      buf.pos.push(wp.x, wp.y, wp.z);
      buf.nrm.push(nOut.x, nOut.y, nOut.z);
      buf.bi.push(ANIMAL_BONE.HEAD, 0, 0, 0);
      buf.bw.push(1, 0, 0, 0);
    }
  }
  for (let r = 0; r < rows; r++) {
    const a = rowStarts[r], b = rowStarts[r + 1];
    for (let c = 0; c < cols; c++) {
      const c1 = (c + 1) % cols;
      // Ensure outward winding via dot with normal
      const i0 = a + c, i1 = b + c, i2 = a + c1, i3 = b + c1;
      const e1x = buf.pos[i1 * 3] - buf.pos[i0 * 3], e1y = buf.pos[i1 * 3 + 1] - buf.pos[i0 * 3 + 1], e1z = buf.pos[i1 * 3 + 2] - buf.pos[i0 * 3 + 2];
      const e2x = buf.pos[i2 * 3] - buf.pos[i0 * 3], e2y = buf.pos[i2 * 3 + 1] - buf.pos[i0 * 3 + 1], e2z = buf.pos[i2 * 3 + 2] - buf.pos[i0 * 3 + 2];
      const fnx = e1y * e2z - e1z * e2y, fny = e1z * e2x - e1x * e2z, fnz = e1x * e2y - e1y * e2x;
      if (fnx * buf.nrm[i0 * 3] + fny * buf.nrm[i0 * 3 + 1] + fnz * buf.nrm[i0 * 3 + 2] >= 0) {
        buf.idx.push(i0, i1, i2, i2, i1, i3);
      } else {
        buf.idx.push(i0, i2, i1, i2, i3, i1);
      }
    }
  }
  // Close ear tip
  const lastRow = rowStarts[rows];
  const tipCx = (buf.pos[lastRow * 3] + buf.pos[(lastRow + Math.floor(cols / 2)) * 3]) * 0.5;
  const tipCy = (buf.pos[lastRow * 3 + 1] + buf.pos[(lastRow + Math.floor(cols / 2)) * 3 + 1]) * 0.5;
  const tipCz = (buf.pos[lastRow * 3 + 2] + buf.pos[(lastRow + Math.floor(cols / 2)) * 3 + 2]) * 0.5;
  const tipId = buf.pos.length / 3;
  buf.pos.push(tipCx, tipCy, tipCz);
  buf.nrm.push(axisStart.x, axisStart.y, axisStart.z);
  buf.bi.push(ANIMAL_BONE.HEAD, 0, 0, 0);
  buf.bw.push(1, 0, 0, 0);
  for (let c = 0; c < cols; c++) {
    const i1 = lastRow + c, i2 = lastRow + ((c + 1) % cols);
    buf.idx.push(tipId, i1, i2);
  }
}

// ============================================================================
// Helper geometric primitives for eyes, nose, antlers/horns, hooves & mane/tail
// ============================================================================

function addSphere(buf: AuxBuf, center: V3, rx: number, ry: number, rz: number, bone: number, lat = 8, lon = 12): void {
  const start = buf.pos.length / 3;
  for (let y = 0; y <= lat; y++) {
    const v = y / lat;
    const phi = v * Math.PI;
    const sp = Math.sin(phi), cp = Math.cos(phi);
    for (let x = 0; x <= lon; x++) {
      const th = (x / lon) * Math.PI * 2;
      const nx = Math.cos(th) * sp, ny = cp, nz = Math.sin(th) * sp;
      buf.pos.push(center.x + nx * rx, center.y + ny * ry, center.z + nz * rz);
      const n = norm3(v3(nx / rx, ny / ry, nz / rz));
      buf.nrm.push(n.x, n.y, n.z);
      buf.bi.push(bone, 0, 0, 0);
      buf.bw.push(1, 0, 0, 0);
    }
  }
  const stride = lon + 1;
  for (let y = 0; y < lat; y++) {
    for (let x = 0; x < lon; x++) {
      const a = start + y * stride + x;
      const b = a + stride;
      buf.idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
}

function addTube(buf: AuxBuf, pts: readonly V3[], r0: number, r1: number, bone: number, sides = 8, b1?: number, w1End = 0): void {
  const starts: number[] = [];
  for (let i = 0; i < pts.length; i++) {
    const t = i / (pts.length - 1);
    const tan = i === 0 ? norm3(sub3(pts[1], pts[0])) : i === pts.length - 1 ? norm3(sub3(pts[i], pts[i - 1])) : norm3(sub3(pts[i + 1], pts[i - 1]));
    const ref = Math.abs(tan.y) > 0.9 ? v3(0, 0, -1) : v3(0, 1, 0);
    const right = norm3(cross3(ref, tan));
    const up = norm3(cross3(tan, right));
    const r = lerp(r0, r1, t);
    starts.push(buf.pos.length / 3);
    for (let s = 0; s < sides; s++) {
      const ang = (s / sides) * Math.PI * 2;
      const dir = add3(scale3(right, Math.cos(ang)), scale3(up, Math.sin(ang)));
      const wp = add3(pts[i], scale3(dir, r));
      buf.pos.push(wp.x, wp.y, wp.z);
      buf.nrm.push(dir.x, dir.y, dir.z);
      if (b1 !== undefined) {
        const w1 = t * w1End;
        buf.bi.push(bone, b1, 0, 0);
        buf.bw.push(1 - w1, w1, 0, 0);
      } else {
        buf.bi.push(bone, 0, 0, 0);
        buf.bw.push(1, 0, 0, 0);
      }
    }
  }
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = starts[i], b = starts[i + 1];
    for (let s = 0; s < sides; s++) {
      const s1 = (s + 1) % sides;
      buf.idx.push(a + s, a + s1, b + s, a + s1, b + s1, b + s);
    }
  }
  // Tip cap
  const last = pts[pts.length - 1];
  const tipId = buf.pos.length / 3;
  const tan = norm3(sub3(last, pts[pts.length - 2]));
  buf.pos.push(last.x, last.y, last.z);
  buf.nrm.push(tan.x, tan.y, tan.z);
  buf.bi.push(b1 !== undefined && w1End > 0.5 ? b1 : bone, 0, 0, 0);
  buf.bw.push(1, 0, 0, 0);
  const lr = starts[pts.length - 1];
  for (let s = 0; s < sides; s++) buf.idx.push(tipId, lr + ((s + 1) % sides), lr + s);
}

function finalizeAux(buf: AuxBuf): AnimalFeatureMesh {
  return {
    positions: Float32Array.from(buf.pos),
    normals: Float32Array.from(buf.nrm),
    indices: Uint16Array.from(buf.idx),
    skinIndices: Uint8Array.from(buf.bi),
    skinWeights: Float32Array.from(buf.bw),
  };
}

/** Build one seamless closed, organically sculpted quadruped skin (`deer`, `shepherd`, `retriever`, `small_dog`, `horse`, `cow`, `cat`, or any blend!). */
export function buildAnimalMesh(p: AnimalParams, detail: 'full' | 'low' = 'full'): AnimalSkinMesh {
  const sk = buildAnimalRestSkeleton(p);
  const maxSpan = Math.max(p.trunkLength * 1.6 + p.neckLength, p.shoulderHeight * 1.4);
  const targetCells = detail === 'low' ? 44 : 76;
  const cellSize = maxSpan / targetCells;
  const minRadFloor = cellSize * 0.88; // guarantees zero topological breaks on cat/dog thin limbs & tails!

  const sdf = buildAnimalSdf(p, sk, minRadFloor);
  const sn = extractSurfaceNets(sdf, cellSize);

  const skinIndices: number[] = [];
  const skinWeights: number[] = [];
  const segs = buildBoneSegments(p, sk);
  const skinEps = Math.max(0.014, p.shoulderHeight * 0.036);

  for (let i = 0; i < sn.pos.length; i += 3) {
    assignVertexSkin(sn.pos[i], sn.pos[i + 1], sn.pos[i + 2], segs, skinEps, skinIndices, skinWeights);
  }

  // Merge sculpted cupped ears into the main skin mesh (seamless temple anchor, HEAD = 1.0!).
  const ears: AuxBuf = { pos: [], nrm: [], idx: [], bi: [], bw: [] };
  addCuppedEar(ears, p, sk, 1);
  addCuppedEar(ears, p, sk, -1);
  const baseVertCount = sn.pos.length / 3;
  for (let i = 0; i < ears.pos.length; i++) sn.pos.push(ears.pos[i]);
  for (let i = 0; i < ears.nrm.length; i++) sn.nrm.push(ears.nrm[i]);
  for (let i = 0; i < ears.idx.length; i++) sn.idx.push(ears.idx[i] + baseVertCount);
  for (let i = 0; i < ears.bi.length; i++) skinIndices.push(ears.bi[i]);
  for (let i = 0; i < ears.bw.length; i++) skinWeights.push(ears.bw[i]);

  // ---- Eyes & wet nose pad ----
  const eyes: AuxBuf = { pos: [], nrm: [], idx: [], bi: [], bw: [] };
  if (p.coat === 'deer') {
    // Ray-project along outer lateral-forward gaze so deer eyeballs sit snugly inside the orbital rim (`full` & `low`)!
    const hbEye = sk.restPos[ANIMAL_BONE.HEAD];
    const rayY = hbEye.y + p.headHeight * 0.14;
    const rayZ = hbEye.z + p.headLength * 0.24;
    const rayDir = norm3(v3(0.86, 0.04, 0.50));
    let surfDist = p.headWidth * 0.90;
    for (let d = p.headWidth * 0.40; d < p.headWidth * 1.95; d += 0.002) {
      if (sdf.eval(rayDir.x * d, rayY + rayDir.y * d, rayZ + rayDir.z * d) >= 0) {
        surfDist = d;
        break;
      }
    }
    const embed = surfDist - sk.eyeRadius * 0.54;
    const placeEye = (side: 1 | -1): V3 => v3(
      side * rayDir.x * embed,
      rayY + rayDir.y * embed,
      rayZ + rayDir.z * embed,
    );
    const eL = placeEye(1);
    const eR = placeEye(-1);
    // Update exposed skeleton eye coords so `coats.ts` fur clearance & dark lid ring align identically!
    (sk as { eyeLeft: V3; eyeRight: V3 }).eyeLeft = eL;
    (sk as { eyeRight: V3 }).eyeRight = eR;
    addSphere(eyes, eL, sk.eyeRadius * 0.96, sk.eyeRadius * 0.92, sk.eyeRadius * 1.06, ANIMAL_BONE.HEAD, 8, 12);
    addSphere(eyes, eR, sk.eyeRadius * 0.96, sk.eyeRadius * 0.92, sk.eyeRadius * 1.06, ANIMAL_BONE.HEAD, 8, 12);
  } else {
    addSphere(eyes, sk.eyeLeft, sk.eyeRadius, sk.eyeRadius, sk.eyeRadius, ANIMAL_BONE.HEAD, 8, 10);
    addSphere(eyes, sk.eyeRight, sk.eyeRadius, sk.eyeRadius, sk.eyeRadius, ANIMAL_BONE.HEAD, 8, 10);
  }

  const nose: AuxBuf = { pos: [], nrm: [], idx: [], bi: [], bw: [] };
  if (p.coat === 'deer') {
    // Ray-project along muzzle axis so the smooth glossy dark nose wraps cleanly over BOTH `full` AND `low` tips (zero clipping/burial!).
    const hfN = sk.headForward;
    const rayStart = add3(sk.restPos[ANIMAL_BONE.HEAD], scale3(hfN, p.headLength * 0.42 + p.snoutLength * 0.45));
    const nRayY = rayStart.y - p.foreheadStop * 0.80 - p.headHeight * 0.08;
    let nDist = p.snoutLength * 0.55;
    for (let d = 0.0; d < p.snoutLength * 1.05; d += 0.002) {
      if (sdf.eval(0, nRayY + hfN.y * d, rayStart.z + hfN.z * d) >= 0) {
        nDist = d;
        break;
      }
    }
    const nR = Math.max(0.013, p.headWidth * 0.28);
    const nEmbed = nDist - nR * 0.34;
    const nAnchor = v3(0, nRayY + hfN.y * nEmbed, rayStart.z + hfN.z * nEmbed);
    // Clean dark slightly wide deer rhinarium (single sculpted smooth leather pad, zero tan wedge splits!).
    addSphere(nose, nAnchor, nR * 1.24, nR * 0.90, nR * 0.98, ANIMAL_BONE.HEAD, 8, 12);
    (sk as { noseTip: V3 }).noseTip = nAnchor;
  } else {
    const nR = Math.max(0.008, p.headWidth * lerp(0.18, 0.42, p.muzzleBoxy * 0.7 + p.snoutTaper * 0.3));
    addSphere(nose, sk.noseTip, nR * 1.12, nR * 0.78, nR * 0.68, ANIMAL_BONE.HEAD, 7, 10);
  }

  // ---- Hard keratin parts: stag antlers, cow horns, ungulate hoof caps ----
  const hard: AuxBuf = { pos: [], nrm: [], idx: [], bi: [], bw: [] };
  const hb = sk.restPos[ANIMAL_BONE.HEAD];
  if (p.antlerScale > 0.05) {
    const sc = p.antlerScale;
    const sides = detail === 'low' ? 6 : 8;
    for (const side of [1, -1] as const) {
      const root = add3(hb, v3(side * p.headWidth * 0.48, p.headHeight * 0.56, 0.0));
      const mainBeam: V3[] = [
        root,
        add3(root, v3(side * 0.08 * sc, 0.14 * sc, -0.05 * sc)),
        add3(root, v3(side * p.antlerSpread * 0.68 * sc, 0.28 * sc, -0.08 * sc)),
        add3(root, v3(side * p.antlerSpread * 0.88 * sc, 0.36 * sc, 0.04 * sc)),
        add3(root, v3(side * p.antlerSpread * 0.66 * sc, 0.42 * sc, 0.15 * sc)),
      ];
      addTube(hard, mainBeam, 0.017 * sc, 0.005 * sc, ANIMAL_BONE.HEAD, sides);
      addTube(hard, [mainBeam[1], add3(mainBeam[1], v3(side * 0.01 * sc, 0.08 * sc, 0.09 * sc)), add3(mainBeam[1], v3(side * 0.005 * sc, 0.15 * sc, 0.11 * sc))], 0.011 * sc, 0.003 * sc, ANIMAL_BONE.HEAD, sides);
      addTube(hard, [mainBeam[2], add3(mainBeam[2], v3(side * 0.02 * sc, 0.13 * sc, 0.01 * sc)), add3(mainBeam[2], v3(side * 0.01 * sc, 0.24 * sc, 0.05 * sc))], 0.012 * sc, 0.003 * sc, ANIMAL_BONE.HEAD, sides);
      addTube(hard, [mainBeam[3], add3(mainBeam[3], v3(side * 0.01 * sc, 0.12 * sc, 0.02 * sc)), add3(mainBeam[3], v3(0, 0.22 * sc, 0.05 * sc))], 0.010 * sc, 0.003 * sc, ANIMAL_BONE.HEAD, sides);
    }
  }
  if (p.hornScale > 0.05) {
    const hs = p.hornScale;
    for (const side of [1, -1] as const) {
      const root = add3(hb, v3(side * p.headWidth * 0.72, p.headHeight * 0.56, -p.headLength * 0.06));
      addTube(
        hard,
        [
          root,
          add3(root, v3(side * 0.11 * hs, 0.05 * hs, 0.01 * hs)),
          add3(root, v3(side * 0.18 * hs, 0.14 * hs, 0.06 * hs)),
          add3(root, v3(side * 0.16 * hs, 0.24 * hs, 0.11 * hs)),
        ],
        0.028 * hs, 0.006 * hs, ANIMAL_BONE.HEAD, 8,
      );
    }
  }
  // Ungulate hoof keratin shoes (`deer`, `horse`, `cow`).
  if (p.footBlend < 0.35) {
    const rp = sk.restPos;
    const hRad = p.footWidth * 0.52;
    const hH = p.footLength * 0.42;
    for (const fb of [ANIMAL_BONE.FL_FOOT, ANIMAL_BONE.FR_FOOT, ANIMAL_BONE.RL_FOOT, ANIMAL_BONE.RR_FOOT]) {
      const fp = rp[fb];
      addSphere(hard, v3(fp.x, hH * 0.46, fp.z + p.footLength * 0.10), hRad, hH * 0.54, p.footLength * 0.56, fb, 6, 10);
    }
  }

  // ---- Flowing mane crest & curtain tail (`horse` mane + tail, `cow` tail tassel!) ----
  const curtain: AuxBuf = { pos: [], nrm: [], idx: [], bi: [], bw: [] };
  if (p.maneScale > 0.08) {
    const nb = sk.restPos[ANIMAL_BONE.NECK1];
    const nm = sk.restPos[ANIMAL_BONE.NECK2];
    const topPts = 10;
    for (let i = 0; i < topPts; i++) {
      const u = i / (topPts - 1);
      const omt = 1 - u;
      const root = v3(
        0,
        omt * omt * (nb.y + p.neckBaseR * 0.92) + 2 * omt * u * (nm.y + p.neckBaseR * (0.76 + p.neckArch * 0.24)) + u * u * (hb.y + p.headHeight * 0.62),
        omt * omt * (nb.z - p.neckBaseR * 0.38) + 2 * omt * u * (nm.z - p.neckBaseR * 0.54) + u * u * (hb.z - p.headLength * 0.10),
      );
      const drop = p.neckBaseR * (0.95 + 0.35 * Math.sin(u * Math.PI)) * p.maneScale;
      const side = (i % 2 === 0 ? 1 : 0.72); // sweeps naturally to left side of horse neck
      const bone = u < 0.4 ? ANIMAL_BONE.NECK1 : u < 0.8 ? ANIMAL_BONE.NECK2 : ANIMAL_BONE.HEAD;
      addTube(curtain, [root, add3(root, v3(p.neckTipR * 0.68 * side, -drop * 0.48, -0.05)), add3(root, v3(p.neckTipR * 0.88 * side, -drop, -0.10))], p.neckTipR * 0.34, 0.008, bone, 6);
    }
  }
  if (p.tailFlow > 0.08) {
    const t1 = sk.restPos[ANIMAL_BONE.TAIL1];
    const t2 = sk.restPos[ANIMAL_BONE.TAIL2];
    const t3 = sk.restPos[ANIMAL_BONE.TAIL3];
    const isHorse = p.tailFlow > 0.75;
    if (!isHorse) {
      // Continuous slender cow whip tail shaft anchored deeply inside the rump down to the tassel!
      const tRoot = add3(t1, v3(0, 0.02, 0.14));
      addTube(curtain, [tRoot, t1, lerpV3(t1, t2, 0.5), t2, lerpV3(t2, t3, 0.55), t3], p.tailWidth * 0.78, p.tailWidth * 0.36, ANIMAL_BONE.TAIL1, 8, ANIMAL_BONE.TAIL3, 0.90);
    }
    const len = isHorse ? p.shoulderHeight * 0.62 : p.shoulderHeight * 0.18;
    const strands = isHorse ? 9 : 6;
    const rootPt = isHorse ? lerpV3(t2, t3, 0.3) : lerpV3(t2, t3, 0.85);
    for (let s = 0; s < strands; s++) {
      const a = (s / strands) * Math.PI * 2;
      const sp = (isHorse ? 0.075 : 0.036) * p.tailFlow;
      const dx = Math.cos(a) * sp;
      const dz = Math.sin(a) * sp - (isHorse ? 0.08 : 0.01);
      addTube(
        curtain,
        [
          rootPt,
          add3(rootPt, v3(dx * 0.65, -len * 0.38, dz * 0.65 - (isHorse ? 0.06 : 0))),
          add3(rootPt, v3(dx * 1.15, -len * 0.82, dz * 1.05 - (isHorse ? 0.10 : 0))),
          add3(rootPt, v3(dx * 0.90, -len, dz * 0.95 - (isHorse ? 0.12 : 0))),
        ],
        isHorse ? 0.042 : 0.028,
        0.009,
        ANIMAL_BONE.TAIL2,
        6,
        ANIMAL_BONE.TAIL3,
        0.85,
      );
    }
  }

  const posArr = Float32Array.from(sn.pos);
  const nrmArr = Float32Array.from(sn.nrm);
  const idxArr = Uint16Array.from(sn.idx);

  return {
    positions: posArr,
    normals: nrmArr,
    indices: idxArr,
    skinIndices: Uint8Array.from(skinIndices),
    skinWeights: Float32Array.from(skinWeights),
    skeleton: sk,
    vertexCount: posArr.length / 3,
    triangleCount: idxArr.length / 3,
    eyes: finalizeAux(eyes),
    nose: finalizeAux(nose),
    hardParts: hard.pos.length > 0 ? finalizeAux(hard) : null,
    hairCurtain: curtain.pos.length > 0 ? finalizeAux(curtain) : null,
  };
}

const lerpV3 = (a: V3, b: V3, t: number): V3 => v3(lerp(a.x, b.x, t), lerp(a.y, b.y, t), lerp(a.z, b.z, t));
