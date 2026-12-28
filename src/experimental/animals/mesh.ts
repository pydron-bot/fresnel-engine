/**
 * Closed skinned quadruped mesh & skeleton builder (`src/experimental/animals/mesh.ts`).
 * Pure TypeScript (zero Three.js / DOM imports) — builds vertices, normals, indices, bone hierarchy,
 * rest bone positions, `skinIndex` (4 joints), and `skinWeight` (4 weights summing strictly to 1.0).
 *
 * Bone indices (28 bones):
 *   0  pelvis (root)
 *   1  spine1 (lumbar / waist)
 *   2  spine2 (thorax / chest)
 *   3  neck1
 *   4  neck2
 *   5  head
 *   6  tail1
 *   7  tail2
 *   8  tail3
 *   9..12  front-left  (FL): 9 shoulder/upper, 10 elbow/lower, 11 wrist/pastern, 12 foot
 *   13..16 front-right (FR): 13 upper, 14 lower, 15 pastern, 16 foot
 *   17..20 hind-left   (RL): 17 hip/thigh, 18 stifle/shin, 19 hock/cannon, 20 foot
 *   21..24 hind-right  (RR): 21 thigh, 22 shin, 23 cannon, 24 foot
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
  /** Standing body center height above ground (y = 0). */
  readonly pelvisY: number;
  readonly shoulderY: number;
  readonly frontSocketZ: number;
  readonly hindSocketZ: number;
  /** Exact rest segment lengths per leg (for analytical IK!). */
  readonly frontLen1: number;
  readonly frontLen2: number;
  readonly frontLen3: number;
  readonly hindLen1: number;
  readonly hindLen2: number;
  readonly hindLen3: number;
}

export interface AnimalSkinMesh {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint16Array;
  readonly skinIndices: Uint8Array;
  readonly skinWeights: Float32Array;
  readonly skeleton: AnimalRestSkeleton;
  readonly vertexCount: number;
  readonly triangleCount: number;
}

const v3 = (x: number, y: number, z: number): V3 => ({ x, y, z });
const add3 = (a: V3, b: V3): V3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const sub3 = (a: V3, b: V3): V3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const scale3 = (a: V3, s: number): V3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
const len3 = (a: V3): number => Math.hypot(a.x, a.y, a.z) || 1e-6;
const norm3 = (a: V3): V3 => scale3(a, 1 / len3(a));
const cross3 = (a: V3, b: V3): V3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Compute the exact anatomical rest skeleton positions (`+Z` forward, ground `y = 0`). */
export function buildAnimalRestSkeleton(p: AnimalParams): AnimalRestSkeleton {
  const zHalf = p.trunkLength * 0.5;
  const frontSocketZ = zHalf * 0.86;
  const hindSocketZ = -zHalf * 0.90;
  const shoulderY = p.shoulderHeight - p.chestDepth * 0.24;
  const pelvisY = shoulderY + p.rumpLift * 0.5;
  const chestTopY = p.shoulderHeight + p.withersLift * 0.5 - p.chestDepth * 0.42;

  const neckBase = v3(0, chestTopY + p.chestDepth * 0.24, frontSocketZ + p.chestDepth * 0.16);
  const nd = v3(0, Math.sin(p.neckPitchRad), Math.cos(p.neckPitchRad));
  const neckMid = add3(neckBase, scale3(nd, p.neckLength * 0.52));
  const headBase = add3(neckBase, scale3(nd, p.neckLength));

  const tailBase = v3(0, pelvisY + p.rumpDepth * 0.18, hindSocketZ - p.rumpDepth * 0.34);
  const td = (s: number): V3 => {
    const pitch = p.tailPitchRad + p.tailCurve * s;
    return v3(0, Math.sin(pitch), -Math.cos(pitch));
  };
  const tailMid = add3(tailBase, scale3(td(0.35), p.tailLength * 0.42));
  const tailTip = add3(tailMid, scale3(td(0.85), p.tailLength * 0.48));

  // Front limb rest lengths (sum slightly > shoulderY so elbows flex naturally at rest!).
  const fL1 = p.shoulderHeight * p.frontUpperFrac;
  const fL2 = p.shoulderHeight * p.frontLowerFrac;
  const fL3 = p.shoulderHeight * p.frontPasternFrac;
  const hL1 = p.shoulderHeight * p.hindUpperFrac;
  const hL2 = p.shoulderHeight * p.hindLowerFrac;
  const hL3 = p.shoulderHeight * p.hindCannonFrac;

  const restPos: V3[] = new Array(ANIMAL_BONE.COUNT);
  restPos[ANIMAL_BONE.PELVIS] = v3(0, pelvisY, hindSocketZ * 0.72);
  restPos[ANIMAL_BONE.SPINE1] = v3(0, lerp(pelvisY, shoulderY, 0.52) + p.bellyTuck * 0.18, 0);
  restPos[ANIMAL_BONE.SPINE2] = v3(0, shoulderY + p.withersLift * 0.15, frontSocketZ * 0.65);
  restPos[ANIMAL_BONE.NECK1] = neckBase;
  restPos[ANIMAL_BONE.NECK2] = neckMid;
  restPos[ANIMAL_BONE.HEAD] = headBase;
  restPos[ANIMAL_BONE.TAIL1] = tailBase;
  restPos[ANIMAL_BONE.TAIL2] = tailMid;
  restPos[ANIMAL_BONE.TAIL3] = tailTip;

  const placeLegs = (side: 1 | -1, fBase: number, hBase: number): void => {
    const fx = side * p.frontHalfSpan;
    const hx = side * p.hindHalfSpan;
    restPos[fBase] = v3(fx, shoulderY, frontSocketZ);
    restPos[fBase + 1] = v3(fx, shoulderY - fL1 * 0.88, frontSocketZ - p.elbowBackOffset);
    restPos[fBase + 2] = v3(fx, fL3 * 0.92, frontSocketZ + 0.015);
    restPos[fBase + 3] = v3(fx, 0.0, frontSocketZ + 0.032);

    restPos[hBase] = v3(hx, pelvisY, hindSocketZ);
    restPos[hBase + 1] = v3(hx, pelvisY - hL1 * 0.82, hindSocketZ + p.hockBackOffset * 0.58);
    restPos[hBase + 2] = v3(hx, hL3 * 0.96, hindSocketZ - p.hockBackOffset);
    restPos[hBase + 3] = v3(hx, 0.0, hindSocketZ - 0.025);
  };
  placeLegs(1, ANIMAL_BONE.FL_UPPER, ANIMAL_BONE.RL_UPPER);
  placeLegs(-1, ANIMAL_BONE.FR_UPPER, ANIMAL_BONE.RR_UPPER);

  return {
    restPos,
    pelvisY,
    shoulderY,
    frontSocketZ,
    hindSocketZ,
    frontLen1: fL1,
    frontLen2: fL2,
    frontLen3: fL3,
    hindLen1: hL1,
    hindLen2: hL2,
    hindLen3: hL3,
  };
}

interface MeshBuf {
  pos: number[];
  idx: number[];
  bi: number[];
  bw: number[];
}

function pushVert(m: MeshBuf, p: V3, b0: number, w0: number, b1 = 0, w1 = 0, b2 = 0, w2 = 0): number {
  const id = m.pos.length / 3;
  m.pos.push(p.x, p.y, p.z);
  const sum = w0 + w1 + w2 || 1;
  m.bi.push(b0, b1, b2, 0);
  m.bw.push(w0 / sum, w1 / sum, w2 / sum, 0);
  return id;
}

interface RingDef {
  center: V3;
  rx: number;
  ryTop: number;
  ryBot: number;
  tangent: V3;
  b0: number;
  w0: number;
  b1: number;
  w1: number;
  /** Optional subtle squareness for muzzle/hoof silhouette (`0` = ellipse, `0.35` = boxy dog snout). */
  square?: number;
}

/** Loft a closed smooth tube with rounded start/end pole caps. */
function loftClosedTube(m: MeshBuf, rings: readonly RingDef[], sides = 16, closeStart = true, closeEnd = true): void {
  const ringStarts: number[] = [];
  for (let r = 0; r < rings.length; r++) {
    const rd = rings[r];
    const t = norm3(rd.tangent);
    const upRef = Math.abs(t.y) > 0.92 ? v3(0, 0, -1) : v3(0, 1, 0);
    const right = norm3(cross3(upRef, t));
    const up = norm3(cross3(t, right));
    const sq = rd.square ?? 0;
    ringStarts.push(m.pos.length / 3);
    for (let s = 0; s < sides; s++) {
      const ang = (s / sides) * Math.PI * 2;
      let cx = Math.cos(ang);
      let cy = Math.sin(ang);
      if (sq > 0) {
        const sSignX = Math.sign(cx), sSignY = Math.sign(cy);
        cx = sSignX * Math.pow(Math.abs(cx), 1 - sq * 0.55);
        cy = sSignY * Math.pow(Math.abs(cy), 1 - sq * 0.55);
      }
      const ry = cy >= 0 ? rd.ryTop : rd.ryBot;
      const p = add3(rd.center, add3(scale3(right, cx * rd.rx), scale3(up, cy * ry)));
      pushVert(m, p, rd.b0, rd.w0, rd.b1, rd.w1);
    }
  }
  for (let r = 0; r + 1 < rings.length; r++) {
    const a = ringStarts[r], b = ringStarts[r + 1];
    for (let s = 0; s < sides; s++) {
      const s1 = (s + 1) % sides;
      m.idx.push(a + s, b + s, a + s1, a + s1, b + s, b + s1);
    }
  }
  if (closeStart) {
    const first = rings[0];
    const capP = add3(first.center, scale3(norm3(first.tangent), -Math.min(first.rx, first.ryBot) * 0.35));
    const cId = pushVert(m, capP, first.b0, first.w0, first.b1, first.w1);
    const a = ringStarts[0];
    for (let s = 0; s < sides; s++) m.idx.push(cId, a + s, a + ((s + 1) % sides));
  }
  if (closeEnd) {
    const last = rings[rings.length - 1];
    const capP = add3(last.center, scale3(norm3(last.tangent), Math.min(last.rx, last.ryBot) * 0.35));
    const cId = pushVert(m, capP, last.b0, last.w0, last.b1, last.w1);
    const a = ringStarts[rings.length - 1];
    for (let s = 0; s < sides; s++) m.idx.push(cId, a + ((s + 1) % sides), a + s);
  }
}

/** Build one seamless closed, organically sculpted quadruped skin (`deer`, `dog`, or any blend). */
export function buildAnimalMesh(p: AnimalParams, detail: 'full' | 'low' = 'full'): AnimalSkinMesh {
  const sk = buildAnimalRestSkeleton(p);
  const rp = sk.restPos;
  const m: MeshBuf = { pos: [], idx: [], bi: [], bw: [] };
  const bodySides = detail === 'low' ? 12 : 16;
  const legSides = detail === 'low' ? 8 : 10;

  // ---- 1. Continuous rump → waist → ribcage → neck → cranium → muzzle closed loft ----
  const spineRings: RingDef[] = [];
  const zBack = sk.hindSocketZ - p.rumpDepth * 0.56;
  const zFront = sk.frontSocketZ + p.chestDepth * 0.44;
  const trunkSteps = detail === 'low' ? 11 : 16;

  for (let i = 0; i <= trunkSteps; i++) {
    const u = i / trunkSteps; // 0 = rear rump, 1 = front chest sternum
    const z = lerp(zBack, zFront, u);
    const rumpEnv = Math.exp(-(((u - 0.14) / 0.22) ** 2));
    const waistEnv = Math.exp(-(((u - 0.46) / 0.22) ** 2));
    const chestEnv = Math.exp(-(((u - 0.80) / 0.24) ** 2));
    const endCap = Math.pow(Math.max(0.14, Math.sin(u * Math.PI)), 0.34);

    const wSum = rumpEnv + waistEnv + chestEnv + 1e-4;
    const width = ((p.rumpWidth * rumpEnv + p.waistWidth * waistEnv + p.chestWidth * chestEnv) / wSum) * endCap;
    const depth = ((p.rumpDepth * rumpEnv + p.waistDepth * waistEnv + p.chestDepth * chestEnv) / wSum) * endCap;

    // Dorsal line rises gently at withers & rump; ventral line tucks up smoothly in waist.
    const topY = lerp(sk.pelvisY, sk.shoulderY, u) + depth * 0.48 + p.withersLift * chestEnv + p.rumpLift * rumpEnv;
    const botY = topY - depth - (1 - waistEnv) * p.bellyTuck * 0.10 + waistEnv * p.bellyTuck * 0.65;
    const midY = (topY + botY) * 0.5;
    const halfD = Math.max(0.025, (topY - botY) * 0.5);

    const b0 = u < 0.36 ? ANIMAL_BONE.PELVIS : u < 0.68 ? ANIMAL_BONE.SPINE1 : ANIMAL_BONE.SPINE2;
    const b1 = u < 0.36 ? ANIMAL_BONE.SPINE1 : u < 0.68 ? ANIMAL_BONE.SPINE2 : ANIMAL_BONE.NECK1;
    const w1 = u < 0.36 ? smooth(0.18, 0.48, u) : u < 0.68 ? smooth(0.45, 0.75, u) : smooth(0.75, 1.0, u) * 0.28;
    spineRings.push({
      center: v3(0, midY, z),
      rx: Math.max(0.02, width),
      ryTop: halfD * 0.96,
      ryBot: halfD * 1.04,
      tangent: v3(0, 0.04 * (chestEnv - rumpEnv), 1),
      b0,
      w0: 1 - w1,
      b1,
      w1,
    });
  }
  loftClosedTube(m, spineRings, bodySides, true, true);

  // ---- 2. Seamless neck → head → distinct forehead stop → snout loft ----
  const nhRings: RingDef[] = [];
  const nb = rp[ANIMAL_BONE.NECK1];
  const nm = rp[ANIMAL_BONE.NECK2];
  const hb = rp[ANIMAL_BONE.HEAD];
  // Start deeply seated inside front ribcage so chest blends organically up into neck!
  const neckStart = v3(0, nb.y - p.neckBaseR * 0.90, nb.z - p.neckBaseR * 0.85);
  const nd = norm3(sub3(hb, nb));
  const neckSteps = detail === 'low' ? 6 : 9;
  for (let i = 0; i <= neckSteps; i++) {
    const t = i / neckSteps;
    const cp = v3(
      0,
      (1 - t) * (1 - t) * neckStart.y + 2 * (1 - t) * t * (nm.y + p.neckBaseR * 0.28) + t * t * (hb.y + p.headHeight * 0.08),
      (1 - t) * (1 - t) * neckStart.z + 2 * (1 - t) * t * (nm.z + p.neckBaseR * 0.16) + t * t * (hb.z - p.headLength * 0.02),
    );
    const r = lerp(p.neckBaseR * 1.38, p.neckTipR * 1.08, t ** 0.72);
    const b0 = t < 0.45 ? ANIMAL_BONE.NECK1 : ANIMAL_BONE.NECK2;
    const b1 = t < 0.45 ? ANIMAL_BONE.NECK2 : ANIMAL_BONE.HEAD;
    const w1 = t < 0.45 ? smooth(0.15, 0.55, t) : smooth(0.55, 1.0, t) * 0.45;
    nhRings.push({
      center: cp,
      rx: r * 0.86,
      ryTop: r * 1.12,
      ryBot: r * 1.18,
      tangent: nd,
      b0,
      w0: 1 - w1,
      b1,
      w1,
    });
  }
  loftClosedTube(m, nhRings, bodySides, true, true);

  // Cranium + forehead stop + muzzle (blends smoothly from upper neck crest!)
  const headPitch = -0.16;
  const hf = v3(0, Math.sin(headPitch), Math.cos(headPitch));
  const headStart = add3(hb, v3(0, p.headHeight * 0.06, -p.headLength * 0.36));
  const headRings: RingDef[] = [
    { center: headStart, rx: p.headWidth * 0.80, ryTop: p.headHeight * 0.72, ryBot: p.headHeight * 0.68, tangent: hf, b0: ANIMAL_BONE.HEAD, w0: 0.82, b1: ANIMAL_BONE.NECK2, w1: 0.18 },
    { center: add3(hb, v3(0, p.headHeight * 0.12, 0.0)), rx: p.headWidth, ryTop: p.headHeight * 0.88, ryBot: p.headHeight * 0.82, tangent: hf, b0: ANIMAL_BONE.HEAD, w0: 1, b1: ANIMAL_BONE.NECK2, w1: 0 },
    { center: add3(hb, add3(scale3(hf, p.headLength * 0.34), v3(0, p.headHeight * 0.08 - p.foreheadStop * 0.32, 0))), rx: p.headWidth * 0.90, ryTop: p.headHeight * (0.76 - p.foreheadStop * 4.5), ryBot: p.headHeight * 0.74, tangent: hf, b0: ANIMAL_BONE.HEAD, w0: 1, b1: ANIMAL_BONE.NECK2, w1: 0, square: p.foreheadStop * 4.0 },
    { center: add3(hb, add3(scale3(hf, p.headLength * 0.42 + p.snoutLength * 0.48), v3(0, -p.foreheadStop * 0.65, 0))), rx: p.headWidth * lerp(0.48, 0.68, p.snoutTaper), ryTop: p.headHeight * 0.44, ryBot: p.headHeight * 0.48, tangent: hf, b0: ANIMAL_BONE.HEAD, w0: 1, b1: ANIMAL_BONE.NECK2, w1: 0, square: p.foreheadStop * 6.5 },
    { center: add3(hb, add3(scale3(hf, p.headLength * 0.42 + p.snoutLength), v3(0, -p.foreheadStop * 0.70, 0))), rx: p.headWidth * lerp(0.32, 0.56, p.snoutTaper), ryTop: p.headHeight * 0.32, ryBot: p.headHeight * 0.34, tangent: hf, b0: ANIMAL_BONE.HEAD, w0: 1, b1: ANIMAL_BONE.NECK2, w1: 0, square: p.foreheadStop * 8.0 },
  ];
  loftClosedTube(m, headRings, detail === 'low' ? 10 : 12, true, true);

  // ---- 3. Sculpted alert ears (rooted cleanly at top-rear sides of skull!) ----
  for (const side of [1, -1] as const) {
    const eBase = add3(hb, v3(side * p.headWidth * 0.68, p.headHeight * 0.62, -p.headLength * 0.08));
    const eDir = norm3(v3(side * Math.sin(p.earSplayRad), Math.cos(p.earPitchRad), -Math.sin(p.earPitchRad) * 0.25));
    const eRings: RingDef[] = [];
    for (let i = 0; i <= 5; i++) {
      const t = i / 5;
      const drop = p.earDroop * t * t * p.earLength * 0.58;
      const c = add3(eBase, add3(scale3(eDir, p.earLength * t), v3(side * drop * 0.4, -drop, drop * 0.65)));
      const wEnv = Math.sin(t * Math.PI * 0.92 + 0.14) * (1 - 0.55 * t * t);
      eRings.push({
        center: c,
        rx: Math.max(0.006, p.earWidth * wEnv),
        ryTop: Math.max(0.005, p.earWidth * 0.24 * wEnv),
        ryBot: Math.max(0.005, p.earWidth * 0.26 * wEnv),
        tangent: eDir,
        b0: ANIMAL_BONE.HEAD,
        w0: 1,
        b1: ANIMAL_BONE.HEAD,
        w1: 0,
      });
    }
    loftClosedTube(m, eRings, 8, true, true);
  }

  // ---- 4. Branched stag antlers (instantaneous deer silhouette!) ----
  if (p.antlerScale > 0.05) {
    const sc = p.antlerScale;
    const beamSides = detail === 'low' ? 6 : 8;
    const addTine = (pts: V3[], r0: number, r1: number): void => {
      const rings: RingDef[] = pts.map((pt, i) => {
        const t = i / (pts.length - 1);
        const tan = i === 0 ? sub3(pts[1], pts[0]) : sub3(pt, pts[i - 1]);
        const r = lerp(r0, r1, t);
        return { center: pt, rx: r, ryTop: r, ryBot: r, tangent: tan, b0: ANIMAL_BONE.HEAD, w0: 1, b1: ANIMAL_BONE.HEAD, w1: 0 };
      });
      loftClosedTube(m, rings, beamSides, true, true);
    };

    for (const side of [1, -1] as const) {
      const root = add3(hb, v3(side * p.headWidth * 0.52, p.headHeight * 0.68, 0.01));
      const mainBeam: V3[] = [
        root,
        add3(root, v3(side * 0.08 * sc, 0.14 * sc, -0.05 * sc)),
        add3(root, v3(side * p.antlerSpread * 0.68 * sc, 0.28 * sc, -0.08 * sc)),
        add3(root, v3(side * p.antlerSpread * 0.88 * sc, 0.36 * sc, 0.04 * sc)),
        add3(root, v3(side * p.antlerSpread * 0.66 * sc, 0.42 * sc, 0.15 * sc)),
      ];
      addTine(mainBeam, 0.018 * sc, 0.006 * sc);
      // Brow tine curving forward-up
      addTine([mainBeam[1], add3(mainBeam[1], v3(side * 0.01 * sc, 0.08 * sc, 0.09 * sc)), add3(mainBeam[1], v3(side * 0.005 * sc, 0.15 * sc, 0.11 * sc))], 0.011 * sc, 0.004 * sc);
      // G2 & G3 upright sweeping points!
      addTine([mainBeam[2], add3(mainBeam[2], v3(side * 0.02 * sc, 0.13 * sc, 0.01 * sc)), add3(mainBeam[2], v3(side * 0.01 * sc, 0.24 * sc, 0.05 * sc))], 0.013 * sc, 0.004 * sc);
      addTine([mainBeam[3], add3(mainBeam[3], v3(side * 0.01 * sc, 0.12 * sc, 0.02 * sc)), add3(mainBeam[3], v3(0, 0.22 * sc, 0.05 * sc))], 0.011 * sc, 0.004 * sc);
    }
  }

  // ---- 5. Seamless tapering tail (3 bones!) ----
  const tailRings: RingDef[] = [];
  const t0 = rp[ANIMAL_BONE.TAIL1];
  const t1 = rp[ANIMAL_BONE.TAIL2];
  const t2 = rp[ANIMAL_BONE.TAIL3];
  const tailSteps = 8;
  for (let i = 0; i <= tailSteps; i++) {
    const u = i / tailSteps;
    const omt = 1 - u;
    const cp = v3(0, omt * omt * t0.y + 2 * omt * u * t1.y + u * u * t2.y, omt * omt * t0.z + 2 * omt * u * t1.z + u * u * t2.z);
    const fluff = 1 + p.tailFluff * Math.sin(u * Math.PI) * 0.55;
    const r = p.tailWidth * lerp(1.0, 0.22, u ** 1.2) * fluff;
    const b0 = u < 0.35 ? ANIMAL_BONE.TAIL1 : u < 0.72 ? ANIMAL_BONE.TAIL2 : ANIMAL_BONE.TAIL3;
    const b1 = u < 0.35 ? ANIMAL_BONE.PELVIS : u < 0.72 ? ANIMAL_BONE.TAIL1 : ANIMAL_BONE.TAIL2;
    const w1 = u < 0.20 ? 0.35 : 0.22;
    tailRings.push({
      center: cp,
      rx: Math.max(0.008, r * 0.86),
      ryTop: Math.max(0.008, r),
      ryBot: Math.max(0.008, r * (1 + p.tailFluff * 0.25)),
      tangent: norm3(sub3(t2, t0)),
      b0,
      w0: 1 - w1,
      b1,
      w1,
    });
  }
  loftClosedTube(m, tailRings, detail === 'low' ? 8 : 10, true, true);

  // ---- 6. Four continuous muscular limbs flowing seamlessly into hoof / paw (ZERO floating feet!) ----
  const addLimb = (bUpper: number, bParent: number, isHind: boolean): void => {
    const j0 = rp[bUpper];
    const j1 = rp[bUpper + 1];
    const j2 = rp[bUpper + 2];
    const j3 = rp[bUpper + 3];
    const topR = p.limbRadius * (isHind ? 3.2 : 2.55);
    const midR = p.limbRadius * (isHind ? 1.85 : 1.48);
    const botR = p.limbRadius * lerp(0.92, 1.12, p.footBlend);
    const fw = p.footWidth * 0.56;
    const fl = p.footLength;
    const fh = lerp(0.056, 0.040, p.footBlend);

    // One SINGLE continuous closed loft from recessed shoulder blade / haunch straight into the toe!
    const rings: RingDef[] = [
      // Recessed deep inside chest/pelvis (smooth scapula / hamstring silhouette blend!).
      { center: add3(j0, v3(0, topR * 0.85, isHind ? -topR * 0.25 : topR * 0.15)), rx: topR * 0.58, ryTop: topR * 0.92, ryBot: topR * 0.98, tangent: v3(0, -1, 0), b0: bParent, w0: 0.90, b1: bUpper, w1: 0.10 },
      { center: add3(j0, v3(0, topR * 0.18, isHind ? -topR * 0.12 : 0)), rx: topR * 0.72, ryTop: topR * 1.12, ryBot: topR * 1.18, tangent: sub3(j1, j0), b0: bUpper, w0: 0.65, b1: bParent, w1: 0.35 },
      { center: add3(j0, scale3(sub3(j1, j0), 0.55)), rx: midR * 0.96, ryTop: midR * 1.24, ryBot: midR * 1.18, tangent: sub3(j1, j0), b0: bUpper, w0: 0.94, b1: bUpper + 1, w1: 0.06 },
      { center: j1, rx: midR * 0.82, ryTop: midR * 0.95, ryBot: midR * 0.95, tangent: sub3(j2, j0), b0: bUpper, w0: 0.52, b1: bUpper + 1, w1: 0.48 },
      { center: add3(j1, scale3(sub3(j2, j1), 0.50)), rx: p.limbRadius * 1.05, ryTop: p.limbRadius * 1.12, ryBot: p.limbRadius * 1.12, tangent: sub3(j2, j1), b0: bUpper + 1, w0: 0.92, b1: bUpper + 2, w1: 0.08 },
      { center: j2, rx: p.limbRadius * 1.08, ryTop: p.limbRadius * 1.15, ryBot: p.limbRadius * 1.16, tangent: sub3(j3, j1), b0: bUpper + 1, w0: 0.50, b1: bUpper + 2, w1: 0.50 },
      { center: add3(j2, scale3(sub3(j3, j2), 0.62)), rx: botR, ryTop: botR * 1.08, ryBot: botR * 1.08, tangent: sub3(j3, j2), b0: bUpper + 2, w0: 0.94, b1: bUpper + 3, w1: 0.06 },
      // Ankle/pastern curves seamlessly into hoof/paw pad (same bone `bUpper + 2` -> `bUpper + 3`!)
      { center: add3(j3, v3(0, fh * 0.72, 0.0)), rx: botR * 1.06, ryTop: botR * 1.10, ryBot: botR * 1.12, tangent: v3(0, -0.82, 0.55), b0: bUpper + 2, w0: 0.45, b1: bUpper + 3, w1: 0.55 },
      { center: add3(j3, v3(0, fh * 0.34, fl * 0.30)), rx: fw * lerp(0.92, 1.08, p.footBlend), ryTop: fh * 0.46, ryBot: fh * 0.42, tangent: v3(0, -0.18, 0.98), b0: bUpper + 3, w0: 0.85, b1: bUpper + 2, w1: 0.15, square: lerp(0.45, 0.15, p.footBlend) },
      { center: add3(j3, v3(0, fh * 0.22, fl * 0.68)), rx: fw * lerp(0.72, 0.86, p.footBlend), ryTop: fh * 0.30, ryBot: fh * 0.28, tangent: v3(0, 0, 1), b0: bUpper + 3, w0: 1.0, b1: bUpper + 2, w1: 0.0, square: lerp(0.35, 0.10, p.footBlend) },
    ];
    loftClosedTube(m, rings, legSides, true, true);
  };

  addLimb(ANIMAL_BONE.FL_UPPER, ANIMAL_BONE.SPINE2, false);
  addLimb(ANIMAL_BONE.FR_UPPER, ANIMAL_BONE.SPINE2, false);
  addLimb(ANIMAL_BONE.RL_UPPER, ANIMAL_BONE.PELVIS, true);
  addLimb(ANIMAL_BONE.RR_UPPER, ANIMAL_BONE.PELVIS, true);

  // Smooth vertex normals computed directly over closed triangles.
  const posArr = Float32Array.from(m.pos);
  const idxArr = Uint16Array.from(m.idx);
  const nrmArr = new Float32Array(posArr.length);
  for (let i = 0; i < idxArr.length; i += 3) {
    const a = idxArr[i] * 3, b = idxArr[i + 1] * 3, c = idxArr[i + 2] * 3;
    const e1x = posArr[b] - posArr[a], e1y = posArr[b + 1] - posArr[a + 1], e1z = posArr[b + 2] - posArr[a + 2];
    const e2x = posArr[c] - posArr[a], e2y = posArr[c + 1] - posArr[a + 1], e2z = posArr[c + 2] - posArr[a + 2];
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    for (const o of [a, b, c]) { nrmArr[o] += nx; nrmArr[o + 1] += ny; nrmArr[o + 2] += nz; }
  }
  for (let i = 0; i < nrmArr.length; i += 3) {
    const l = Math.hypot(nrmArr[i], nrmArr[i + 1], nrmArr[i + 2]) || 1;
    nrmArr[i] /= l; nrmArr[i + 1] /= l; nrmArr[i + 2] /= l;
  }

  return {
    positions: posArr,
    normals: nrmArr,
    indices: idxArr,
    skinIndices: Uint8Array.from(m.bi),
    skinWeights: Float32Array.from(m.bw),
    skeleton: sk,
    vertexCount: posArr.length / 3,
    triangleCount: idxArr.length / 3,
  };
}
