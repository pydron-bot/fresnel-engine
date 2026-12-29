/**
 * Individual fine hair strands, eyebrows, and curved eyelashes growing directly from the
 * measured skin surface (`mhrHead.ts` / `headMesh.ts`) — NO painted hairline smudge, NO painted
 * brow strokes, NO blocky tube locks on High/Ultra.
 *
 * Adapted from EddizEge/nobody (`src/kil/kil.wgsl`) dual-lobe hair scattering concept
 * (Chiang et al. 2016 R / TT / TRT shading).
 * Copyright (c) 2026 Ediz Ege Mercan (MIT License; see LICENSE-nobody.txt).
 *
 * Job 178 upgrades:
 *   - Low scalp exit angle (`8°–15°`) following local tangent from crown whorl -> flat natural crown
 *   - Feathered hairline thinning & shortening smoothly into forehead vellus baby hairs
 *   - Fine wavy parting line with strands arching softly OVER the part (zero bald stripe)
 *   - Self-shadowing volume depth AO + key-light inner shadow-caster cap (shadows face & shirt!)
 *   - Varied-length soft layered ends (zero flat chop)
 *   - Three styles: `'long'` (loose layered), `'tied'` (low-mid ponytail + band), `'short'` (tapered crop)
 *   - Half-thickness eyebrows with clear glabella center gap
 */
import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, clamp, cross, dot, exp, float, fract, max, mix,
  modelWorldMatrix, normalize, positionWorld, pow, select, sin, smoothstep, texture, uniform,
  varying, vec2, vec3, vec4,
} from 'three/tsl';
import type { EyeSocketInfo, HeadSurfaceData } from './headMesh';
import type { GpuExpressionBankHandle } from './liveExpressions';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export type HairTier = 'phone' | 'high' | 'ultra';
export type HairStyle = 'long' | 'straight' | 'curls' | 'swept' | 'tied' | 'short';

export interface FineHairOptions {
  readonly tier: HairTier;
  /** Hairstyle preset: `'long'` (loose layered), `'tied'` (ponytail + band), `'short'` (tapered crop). */
  readonly style?: HairStyle;
  /** Override Ultra scalp hair count (`50000..100000`, default `64000`). */
  readonly ultraScalpCount?: number;
  readonly hairHex?: THREE.ColorRepresentation;
  readonly lightDir?: THREE.Vector3;
  readonly lightColor?: THREE.ColorRepresentation;
  /** Set `true` for the Meta MHR LOD 1 head. */
  readonly mhrMode?: boolean;
  /** Adjusts hairline shape (squared temples vs soft oval) and brow fullness slightly. */
  readonly isMale?: boolean;
  /** Parting offset in meters (`+0.012` slight left part, `0` center). */
  readonly partX?: number;
  /** Eyebrow fullness multiplier (default `1.0` — natural visible brows!). */
  readonly browScale?: number;
  /** Optional eyebrow density/darkness multiplier updated live (`0..1.5`, default `1.0`). */
  readonly brows?: number;
  /** Optional eyelash/liner prominence multiplier updated live (`0..1.5`, default `1.0`). */
  readonly lashes?: number;
  /** Optional makeup strength for subtle upper-lid liner (`0..1`, default `0.12`). */
  readonly makeup?: number;
  /** Optional GPU expression bank so brows, lashes & hair roots stay glued to moving skin (Job 188). */
  readonly exprBank?: GpuExpressionBankHandle;
  /** Optional 128×1 RGBA16F guide-strand sway delta texture (head-local tip offsets, High `long` only!). */
  readonly swayTex?: THREE.DataTexture;
  /** Optional rest root coordinates of the 128 guide strands (`length = 128 * 3`) matching `swayTex`. */
  readonly guideRoots?: Float32Array;
}

export interface FineHairHandle {
  readonly group: THREE.Group;
  readonly scalpCount: number;
  readonly browCount: number;
  readonly lashCount: number;
  readonly totalTriangles: number;
  readonly vramBytes: number;
  setHairColor(hex: THREE.ColorRepresentation): void;
  setLight(dir: THREE.Vector3, color: THREE.ColorRepresentation): void;
  setPixelScale(fovRad: number, viewportHeightPx: number): void;
  setBrows(v: number): void;
  setLashes(v: number): void;
  setMakeup(v: number): void;
  dispose(): void;
}

/** Deterministic PRNG (mulberry32). */
function makeRng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

const SKULL_ORIGIN = new THREE.Vector3(0, 0.004, -0.004);
const MHR_SKULL_ORIGIN = new THREE.Vector3(0, 0.015, 0.016);
const CROWN_WHORL = new THREE.Vector3(0.008, 0.088, -0.022);
/** Compute the ponytail tie anchor flush against THIS head's actual occiput (zero floating gap!). */
function resolvePonytailTie(head: HeadSurfaceData, mhr: boolean): THREE.Vector3 {
  if (!mhr) return new THREE.Vector3(0.0, -0.018, -0.106);
  const p = head.snapToSkin(new THREE.Vector3(0, -0.24, -1.0));
  p.x = 0.0;
  p.z -= 0.006;
  return p;
}

/**
 * Natural hairline height (normalized skull height) vs absolute azimuth angle (`0` = center forehead,
 * `±48` = temple recession, `±90` = ear, `180` = nape).
 * - Women: softer rounded oval forehead curving gracefully around temples.
 * - Men: slightly more squared temporal M-corners and fuller sideburn line.
 */
function hairlineBaseAt(azDegAbs: number, jitter: number, mhr = false, isMale = false): number {
  let h = 0;
  if (mhr) {
    // Anatomical Rule-of-Thirds forehead hairline (~28–32 mm above brows, feathered softly with baby hairs).
    if (isMale) {
      if (azDegAbs < 52) {
        const t = smooth(0, 52, azDegAbs);
        const cornerRecede = Math.exp(-(((azDegAbs - 40) / 14) ** 2)) * 0.036;
        h = lerp(0.27, 0.21, t) + cornerRecede;
      } else if (azDegAbs < 74) {
        h = lerp(0.22, -0.02, smooth(52, 74, azDegAbs));
      } else if (azDegAbs < 94) {
        const burnPeak = Math.sin(((azDegAbs - 74) / 20) * Math.PI);
        h = lerp(-0.02, -0.20, smooth(74, 94, azDegAbs)) - burnPeak * 0.34;
      } else if (azDegAbs < 118) {
        const earArch = Math.sin(((azDegAbs - 94) / 24) * Math.PI);
        h = lerp(-0.20, -0.72, smooth(94, 118, azDegAbs)) + earArch * 0.40;
      } else {
        h = lerp(-0.72, -0.84, smooth(118, 180, azDegAbs));
      }
    } else {
      // Lower, softly rounded irregular oval hairline running continuously down past temples & ears to nape!
      if (azDegAbs < 48) {
        const t = smooth(0, 48, azDegAbs);
        const peak = Math.exp(-((azDegAbs / 15) ** 2)) * 0.020;
        h = lerp(0.20, 0.05, t ** 1.05) - peak;
      } else if (azDegAbs < 82) {
        h = lerp(0.05, -0.38, smooth(48, 82, azDegAbs));
      } else if (azDegAbs < 120) {
        const earArch = Math.sin(((azDegAbs - 82) / 38) * Math.PI);
        h = lerp(-0.38, -0.62, smooth(82, 120, azDegAbs)) + earArch * 0.14;
      } else {
        h = lerp(-0.62, -0.78, smooth(120, 180, azDegAbs));
      }
    }
    return h + jitter;
  }
  if (azDegAbs < 48) {
    const t = smooth(0, 48, azDegAbs);
    const peak = Math.exp(-((azDegAbs / 14) ** 2)) * 0.036;
    h = lerp(0.57, 0.455, t) - peak;
  } else if (azDegAbs < 84) {
    h = lerp(0.455, 0.04, smooth(48, 84, azDegAbs));
  } else if (azDegAbs < 118) {
    const earArch = Math.sin(((azDegAbs - 84) / 34) * Math.PI);
    h = lerp(0.04, -0.34, smooth(84, 118, azDegAbs)) + earArch * 0.24;
  } else {
    h = lerp(-0.34, -0.52, smooth(118, 180, azDegAbs));
  }
  return h + jitter;
}

/** Smoothly step a point along the scalp surface staying within `pad` above `head.sampleRadius(dir)`. */
function stepAlongScalp(
  head: HeadSurfaceData,
  origin: THREE.Vector3,
  fromPos: THREE.Vector3,
  tangentDir: THREE.Vector3,
  stepLen: number,
  pad: number,
  out = new THREE.Vector3(),
): THREE.Vector3 {
  out.copy(fromPos).addScaledVector(tangentDir, stepLen);
  const dx = out.x - origin.x, dy = out.y - origin.y, dz = out.z - origin.z;
  const dist = Math.hypot(dx, dy, dz) || 1e-4;
  const dir = new THREE.Vector3(dx / dist, dy / dist, dz / dist);
  const targetR = head.sampleRadius(dir) + pad;
  return out.set(origin.x + dir.x * targetR, origin.y + dir.y * targetR, origin.z + dir.z * targetR);
}

/** Push a lower-neck/shoulder point outside the head/neck/shirt shell so long hair drapes ON TOP of clothing. */
function pushOutsideShoulders(p: THREE.Vector3): void {
  if (p.y > -0.095) return;
  if (p.y > -0.145) {
    // Neck cylinder around `(0, y, 0.008)`, radius `~0.068 m`
    const dx = p.x, dz = p.z - 0.008;
    const r = Math.hypot(dx, dz);
    const minR = 0.072;
    if (r < minR) {
      const s = r > 1e-4 ? minR / r : 1;
      p.x = dx * s;
      p.z = 0.008 + dz * s;
      if (r <= 1e-4) p.z = -0.068;
    }
  } else {
    // Draped shoulders sloped downward toward `±0.22 m`
    const tSh = smooth(-0.145, -0.205, p.y);
    const backEdgeZ = lerp(-0.074, -0.128, tSh);
    const frontEdgeZ = lerp(0.062, 0.088, tSh);
    const shoulderY = -0.132 - Math.abs(p.x) * 0.28;
    if (Math.abs(p.x) < 0.235) {
      if (p.z < 0.01 && p.z > backEdgeZ) p.z = backEdgeZ - 0.005;
      else if (p.z >= 0.01 && p.z < frontEdgeZ && p.y < shoulderY + 0.02) p.z = frontEdgeZ + 0.006;
    }
  }
  // Keep hair clear of the bare front neckline V-zone (zero stray dark hair specks on chest collar!).
  if (p.y < -0.140 && p.z > 0.015 && Math.abs(p.x) < 0.088) {
    p.x = (p.x >= 0 ? 1 : -1) * 0.090;
  }
}

/**
 * Compute natural low-exit-angle cubic Bezier control points for ONE strand (`long`, `tied`, or `short`).
 * Guarantee: `c1 - root` lies nearly tangent to the skull (`~8°–15°` exit angle!), flat smooth crown,
 * and zero flat guillotine edge at the ends!
 */
function buildStyleStrand(
  head: HeadSurfaceData,
  root: THREE.Vector3,
  az: number,
  partX: number,
  style: HairStyle,
  isMale: boolean,
  edgeDist: number,
  rng: () => number,
  origin: THREE.Vector3,
  tiePos: THREE.Vector3,
): { c1: THREE.Vector3; c2: THREE.Vector3; c3: THREE.Vector3; isBaby: boolean; lenScale: number } {
  const nRoot = root.clone().sub(origin).normalize();
  const azAbs = Math.abs(az);
  const frontFactor = smooth(1.65, 0.28, azAbs);

  // Micro-wavy parting line so scalp seam never reads as a straight ruler line.
  const wavyPartX = partX + Math.sin(root.z * 145.0) * 0.0012;
  const distFromPart = Math.abs(root.x - wavyPartX);
  let side = root.x >= wavyPartX ? 1 : -1;
  // Natural whisper of strands falling softly across the fine parting edge!
  const crossOver = style !== 'tied' && distFromPart < 0.0055 && root.y > 0.048 && rng() < 0.16;
  if (crossOver) side *= -1;

  // Soft irregular forehead baby hairs feathering 5–10 mm across the hairline (NEVER a sharp edge!).
  const isBaby = edgeDist < 0.85 && azAbs < 1.55 && rng() < (0.92 - edgeDist * 0.65);
  if (isBaby) {
    const len = lerp(0.008, 0.022, rng()) * lerp(0.65, 1.0, clamp01(edgeDist + 0.35));
    const sweep = style === 'tied' || style === 'swept'
      ? new THREE.Vector3(side * 0.34, -0.06, -0.94)
      : style === 'short'
        ? new THREE.Vector3(side * 0.72, -0.14, -0.22)
        : new THREE.Vector3(side * 0.66, -0.28, -0.52);
    sweep.addScaledVector(nRoot, -sweep.dot(nRoot)).normalize();
    const c1 = stepAlongScalp(head, origin, root, sweep, len * 0.36, 0.0008);
    const c2 = stepAlongScalp(head, origin, c1, sweep, len * 0.36, 0.0014);
    const c3 = stepAlongScalp(head, origin, c2, sweep, len * 0.34, 0.0016);
    return { c1, c2, c3, isBaby: true, lenScale: lerp(0.55, 0.84, rng()) };
  }

  // Subtle clump lock ID for natural crossing waves & volumetric separation!
  const clumpId = Math.floor(((az + Math.PI) / (Math.PI * 2)) * 22);
  const clumpPhase = (clumpId * 2.3999) + (rng() - 0.5) * 0.45;
  const isFlyaway = rng() < 0.095;
  const flyBoost = isFlyaway ? lerp(0.010, 0.024, rng()) : 0;

  // --- Style: Tied back (voluminous lifted crown, continuous temple + nape sweep into flush ponytail!) ---
  if (style === 'tied') {
    const isTempleWisp = azAbs > 0.62 && azAbs < 1.25 && edgeDist < 0.48 && rng() < 0.28;
    if (isTempleWisp) {
      const c1 = root.clone().add(new THREE.Vector3(side * 0.008, -0.026, 0.010));
      const c2 = c1.clone().add(new THREE.Vector3(side * 0.010 + Math.sin(clumpPhase) * 0.006, -0.044, -0.004));
      const c3 = c2.clone().add(new THREE.Vector3(side * 0.006 + Math.cos(clumpPhase) * 0.009, -0.052, -0.010));
      return { c1, c2, c3, isBaby: false, lenScale: lerp(0.75, 1.05, rng()) };
    }
    const toTie = tiePos.clone().sub(root).normalize();
    const tan1 = toTie.clone().addScaledVector(nRoot, -toTie.dot(nRoot)).normalize();
    const distToTie = root.distanceTo(tiePos);
    // Volumetric crown lift (never pulled flat like paint!) tapering neatly toward the elastic tie.
    const crownLift = smooth(0.01, 0.085, root.y) * 0.016;
    const lift1 = lerp(0.0045, 0.0085, smooth(0.02, 0.14, distToTie)) + crownLift + flyBoost * 0.45;
    const c1 = stepAlongScalp(head, origin, root, tan1, Math.min(0.036, distToTie * 0.28), lift1);
    const n1 = c1.clone().sub(origin).normalize();
    const toTie2 = tiePos.clone().sub(c1).normalize();
    const tan2 = toTie2.clone().addScaledVector(n1, -toTie2.dot(n1)).normalize();
    const c2 = stepAlongScalp(head, origin, c1, tan2, Math.min(0.048, distToTie * 0.34), 0.0075 + crownLift * 0.5 + flyBoost * 0.35);
    const gather = tiePos.clone().add(new THREE.Vector3((rng() - 0.5) * 0.012, (rng() - 0.5) * 0.012, (rng() - 0.5) * 0.006));
    const pull = smooth(0.0, 0.085, distToTie);
    const mid = c2.lerp(gather, pull * 0.42);
    pushOutsideShoulders(mid);
    const tmpP = new THREE.Vector3(), tmpD = new THREE.Vector3();
    for (const ct of [0.16, 0.30, 0.44, 0.58, 0.72]) {
      const omt = 1 - ct;
      const w0 = omt * omt * omt, w1 = 3 * omt * omt * ct, w2 = 3 * omt * ct * ct, w3 = ct * ct * ct;
      tmpP.set(
        root.x * w0 + c1.x * w1 + mid.x * w2 + gather.x * w3,
        root.y * w0 + c1.y * w1 + mid.y * w2 + gather.y * w3,
        root.z * w0 + c1.z * w1 + mid.z * w2 + gather.z * w3,
      );
      if (tmpP.y < -0.055) continue;
      tmpD.copy(tmpP).sub(origin);
      const d = tmpD.length();
      if (d < 1e-4) continue;
      tmpD.divideScalar(d);
      const minR = head.sampleRadius(tmpD) + 0.0055;
      if (d < minR) {
        const push = (minR - d) * 0.95;
        if (ct <= 0.46) c1.addScaledVector(tmpD, push * 0.80);
        if (ct >= 0.28) mid.addScaledVector(tmpD, push * 0.95);
      }
    }
    return { c1, c2: mid, c3: gather, isBaby: false, lenScale: lerp(0.82, 1.16, rng()) };
  }

  // --- Style: Swept back behind ears & open behind shoulders (smooth rounded crown, lush back flow!) ---
  if (style === 'swept') {
    const crownPad = 0.0045 + smooth(0.0, 0.085, root.y) * 0.0065;
    const sweepBack = new THREE.Vector3(
      side * lerp(0.42, 0.36, smooth(0.15, 1.3, azAbs)) + Math.sin(clumpPhase) * 0.06,
      -0.18 - 0.56 * smooth(0.075, -0.02, root.y),
      -lerp(0.76, 0.94, frontFactor),
    );
    sweepBack.addScaledVector(nRoot, -sweepBack.dot(nRoot)).normalize();
    const c1 = stepAlongScalp(head, origin, root, sweepBack, lerp(0.036, 0.052, frontFactor), crownPad + flyBoost * 0.30);
    const n1 = c1.clone().sub(origin).normalize();
    const grav = new THREE.Vector3(side * 0.18, -0.92, -0.44).normalize();
    grav.addScaledVector(n1, -grav.dot(n1)).normalize();
    const c2 = stepAlongScalp(head, origin, c1, grav, lerp(0.066, 0.082, frontFactor), crownPad + 0.005 + flyBoost * 0.45);
    if (c2.z > -0.016) c2.z = -0.016 - rng() * 0.014;
    pushOutsideShoulders(c2);
    const wave = clumpPhase + rng() * 1.4;
    const tipY = lerp(-0.30, -0.22, clamp01(Math.abs(root.x) / 0.13)) + (rng() - 0.5) * 0.06;
    const c3 = new THREE.Vector3(
      c2.x * lerp(0.96, 1.10, rng()) + Math.sin(wave) * 0.012,
      Math.min(root.y - 0.12, tipY),
      Math.min(-0.046, c2.z - lerp(0.018, 0.042, rng())) + Math.cos(wave) * 0.014,
    );
    pushOutsideShoulders(c3);
    return { c1, c2, c3, isBaby: false, lenScale: lerp(0.86, 1.14, rng()) };
  }

  // --- Style: Chin-length soft rounded curls (smooth dome, lush side volume, zero lampshade shelf!) ---
  if (style === 'curls') {
    const inPartZone = smooth(-0.028, 0.016, root.z);
    const sideBoost = smooth(0.32, 1.35, azAbs);
    const crownPad = 0.0045 + smooth(-0.02, 0.088, root.y) * 0.0065 + sideBoost * 0.007;
    const outDir = new THREE.Vector3(
      side * lerp(0.46, 0.72, smooth(0.0, 0.07, distFromPart)) * inPartZone + (1 - inPartZone) * Math.sin(az) * 0.36,
      -0.46 - 0.40 * smooth(0.075, -0.02, root.y),
      -lerp(0.34, 0.66, frontFactor) * (0.45 + 0.55 * inPartZone),
    );
    outDir.addScaledVector(nRoot, -outDir.dot(nRoot)).normalize();
    const spiralA = clumpPhase + root.y * 24.0;
    const spiralR = lerp(0.008, 0.017, rng()) + flyBoost * 0.35;
    const c1 = stepAlongScalp(head, origin, root, outDir, lerp(0.032, 0.046, frontFactor), crownPad + flyBoost * 0.25);
    const n1 = c1.clone().sub(origin).normalize();
    const grav = new THREE.Vector3(side * lerp(0.18, 0.32, sideBoost), -0.92, -0.18).normalize();
    grav.addScaledVector(n1, -grav.dot(n1)).normalize();
    const c2 = stepAlongScalp(head, origin, c1, grav, lerp(0.056, 0.072, frontFactor), crownPad + 0.009 + sideBoost * 0.012 + flyBoost * 0.35);
    c2.x += Math.cos(spiralA) * spiralR;
    c2.z += Math.sin(spiralA) * spiralR * 0.70;
    if (c2.z > 0.034 && Math.abs(c2.x) < 0.088) c2.x = side * 0.088;
    if (c1.z > 0.044 && Math.abs(c1.x) < 0.082) c1.x = side * 0.082;
    const tipY = lerp(-0.155, -0.110, frontFactor) + (rng() - 0.5) * 0.045;
    const c3 = new THREE.Vector3(
      c2.x * lerp(0.94, 1.05, rng()) + Math.cos(spiralA + 2.4) * spiralR * 0.78,
      Math.min(c2.y - 0.025, tipY),
      c2.z + Math.sin(spiralA + 2.4) * spiralR * 0.65,
    );
    if (c3.z > 0.038 && Math.abs(c3.x) < 0.090) c3.x = side * 0.090;
    pushOutsideShoulders(c2);
    pushOutsideShoulders(c3);
    return { c1, c2, c3, isBaby: false, lenScale: lerp(0.86, 1.14, rng()) };
  }

  // --- Style: Straight over shoulders, softly rounded dome & tucked smoothly near cheeks! ---
  if (style === 'straight') {
    const inPartZone = smooth(-0.028, 0.014, root.z);
    const crownPad = 0.0040 + smooth(-0.02, 0.088, root.y) * 0.0060;
    const tangentDir = new THREE.Vector3(
      side * lerp(0.56, 0.34, smooth(0.0, 0.06, distFromPart)) * inPartZone + (1 - inPartZone) * (rng() - 0.5) * 0.08,
      -0.44 - 0.44 * smooth(0.075, -0.02, root.y),
      -lerp(0.32, 0.72, frontFactor) * (0.4 + 0.6 * inPartZone),
    );
    tangentDir.addScaledVector(nRoot, -tangentDir.dot(nRoot)).normalize();
    const c1 = stepAlongScalp(head, origin, root, tangentDir, lerp(0.032, 0.044, frontFactor), crownPad + flyBoost * 0.22);
    const n1 = c1.clone().sub(origin).normalize();
    const grav = new THREE.Vector3(side * 0.12, -0.96, -lerp(0.08, 0.32, 1 - frontFactor)).normalize();
    grav.addScaledVector(n1, -grav.dot(n1)).normalize();
    const c2 = stepAlongScalp(head, origin, c1, grav, lerp(0.062, 0.078, frontFactor), crownPad + 0.006 + flyBoost * 0.28);
    const fallFront = azAbs < 1.35;
    if (c2.z > 0.024 && Math.abs(c2.x) < 0.084) c2.x = side * 0.084;
    if (c1.z > 0.036 && Math.abs(c1.x) < 0.080) c1.x = side * 0.080;
    const tipY = lerp(-0.285, -0.215, rng() ** 0.85);
    const c3 = new THREE.Vector3(
      c2.x * lerp(0.96, 1.04, rng()) + Math.sin(clumpPhase) * 0.007,
      Math.min(c2.y - 0.04, tipY),
      fallFront ? Math.max(0.048, c2.z + 0.024) : Math.min(-0.044, c2.z - 0.020),
    );
    pushOutsideShoulders(c2);
    pushOutsideShoulders(c3);
    return { c1, c2, c3, isBaby: false, lenScale: lerp(0.86, 1.14, rng()) };
  }

  // --- Style: Short sculpted men's crop (neat tapered temples & soft natural top lift!) ---
  if (style === 'short') {
    const malePartX = partX === 0 ? -0.028 : partX;
    const onLongSide = root.x >= malePartX;
    const distPart = Math.abs(root.x - malePartX);
    const inCrown = smooth(0.030, 0.064, root.y);
    const isSideburn = azAbs > 1.24 && azAbs < 1.62 && root.y < 0.015;
    const isNape = root.z < -0.022 && root.y < 0.028;

    let flow: THREE.Vector3;
    if (isSideburn) {
      flow = new THREE.Vector3(side * 0.06, -0.98, 0.14);
    } else if (inCrown > 0.35) {
      const frontLift = smooth(-0.01, 0.08, root.z);
      flow = onLongSide
        ? new THREE.Vector3(0.74 + Math.sin(clumpPhase) * 0.14, 0.18 * frontLift - 0.14 * (1 - frontLift), 0.56 + (rng() - 0.5) * 0.16)
        : new THREE.Vector3(-0.62 + (rng() - 0.5) * 0.14, -0.50, -0.38 + (rng() - 0.5) * 0.16);
    } else if (isNape) {
      flow = new THREE.Vector3((rng() - 0.5) * 0.16, -0.96, -0.22);
    } else {
      flow = new THREE.Vector3(side * 0.10, -0.96, -0.24 + (rng() - 0.5) * 0.14);
    }
    flow.addScaledVector(nRoot, -flow.dot(nRoot)).normalize();

    const fadeT = smooth(-0.072, 0.036, root.y);
    const napeFade = smooth(-0.078, -0.012, root.y);
    let baseLen: number;
    if (isSideburn) {
      baseLen = lerp(0.006, 0.014, smooth(-0.036, 0.016, root.y)) * lerp(0.82, 1.18, rng());
    } else if (inCrown > 0.35) {
      baseLen = (onLongSide ? lerp(0.044, 0.070, smooth(-0.02, 0.075, root.z)) : lerp(0.026, 0.044, fadeT))
        * lerp(0.84, 1.18, rng());
      if (distPart < 0.008) baseLen *= 0.88;
    } else {
      baseLen = lerp(0.006, 0.026, fadeT ** 1.35) * lerp(0.70, 1.0, napeFade) * lerp(0.78, 1.18, rng());
    }
    const liftCrown = inCrown > 0.35 ? lerp(0.003, 0.007, onLongSide ? 0.9 : 0.45) * smooth(-0.01, 0.08, root.z) : 0;
    const exitPad = lerp(0.0014, 0.0034, fadeT) + liftCrown;
    const c1 = stepAlongScalp(head, origin, root, flow, baseLen * 0.34, exitPad);
    const c2 = stepAlongScalp(head, origin, c1, flow, baseLen * 0.36, exitPad + lerp(0.0004, 0.0018, fadeT));
    const dropY = lerp(0.0006, 0.007, fadeT);
    const c3 = c2.clone().addScaledVector(flow, baseLen * 0.32);
    c3.y -= dropY;
    const dx = c3.x - origin.x, dy = c3.y - origin.y, dz = c3.z - origin.z;
    const dLen = Math.hypot(dx, dy, dz) || 1e-4;
    const dDir = new THREE.Vector3(dx / dLen, dy / dLen, dz / dLen);
    const minR = head.sampleRadius(dDir) + lerp(0.0014, 0.0028, fadeT);
    if (dLen < minR) c3.copy(origin).addScaledVector(dDir, minR);
    return { c1, c2, c3, isBaby: root.y < -0.026 && !inCrown, lenScale: lerp(0.72, 1.12, napeFade) };
  }

  // --- Style: Long loose waves, middle part — smooth rounded dome cascading softly over shoulders! ---
  const inPartZone = smooth(-0.028, 0.014, root.z);
  const partBias = lerp(0.60, 0.32, smooth(0.0, 0.06, distFromPart)) * inPartZone;
  const crownPad = 0.0040 + smooth(-0.02, 0.088, root.y) * 0.0065;
  const tangentDir = new THREE.Vector3(
    side * partBias + (1 - inPartZone) * Math.sin(clumpPhase) * 0.12,
    -0.46 - 0.44 * smooth(0.075, -0.025, root.y),
    -lerp(0.32, 0.72, frontFactor) * (0.40 + 0.60 * inPartZone),
  );
  tangentDir.addScaledVector(nRoot, -tangentDir.dot(nRoot));
  if (tangentDir.lengthSq() < 1e-4) tangentDir.set(side * 0.42, -0.58, -0.70);
  tangentDir.normalize();

  // Smooth rounded curve hugging skull dome before falling gently into soft staggered waves!
  const c1 = stepAlongScalp(head, origin, root, tangentDir, lerp(0.032, 0.044, frontFactor), crownPad + flyBoost * 0.25);

  const n1 = c1.clone().sub(origin).normalize();
  const gravDir = new THREE.Vector3(
    side * lerp(0.14, 0.28, frontFactor) * inPartZone,
    -0.92,
    -lerp(0.08, 0.34, 1 - frontFactor),
  ).normalize();
  gravDir.addScaledVector(n1, -gravDir.dot(n1)).normalize();
  const wavePhase = clumpPhase + (rng() - 0.5) * 0.55;
  const waveAmp = lerp(0.006, 0.014, rng()) + flyBoost * 0.30;
  const c2 = stepAlongScalp(head, origin, c1, gravDir, lerp(0.060, 0.076, frontFactor), crownPad + 0.007 + flyBoost * 0.35);
  c2.x += Math.sin(wavePhase) * waveAmp * 0.55;
  if (c2.z > 0.028 && Math.abs(c2.x) < 0.086) c2.x = side * 0.086;
  if (c1.z > 0.038 && Math.abs(c1.x) < 0.082) c1.x = side * 0.082;
  pushOutsideShoulders(c2);

  // Full silky U-layer lengths (tighter 6 cm stagger -> lush layered ends, zero spiky pixels!).
  const fallFront = azAbs < 1.50;
  const absXNorm = clamp01(Math.abs(root.x) / 0.13);
  const tipWorldY = lerp(-0.305, -0.220, absXNorm ** 1.1) + lerp(-0.025, 0.045, rng() ** 0.85);
  const c3 = new THREE.Vector3(
    c2.x * lerp(0.98, 1.08, rng()) + side * 0.008 - Math.sin(wavePhase) * waveAmp,
    Math.min(root.y - 0.12, tipWorldY),
    fallFront
      ? Math.max(0.048, c2.z + 0.024) + Math.cos(wavePhase * 1.4) * 0.012
      : Math.min(-0.046, c2.z - 0.028) + Math.cos(wavePhase * 1.2) * 0.012,
  );
  pushOutsideShoulders(c3);

  const tmpP = new THREE.Vector3(), tmpD = new THREE.Vector3();
  for (const ct of [0.14, 0.28, 0.42]) {
    const omt = 1 - ct;
    const w0 = omt * omt * omt, w1 = 3 * omt * omt * ct, w2 = 3 * omt * ct * ct, w3 = ct * ct * ct;
    tmpP.set(
      root.x * w0 + c1.x * w1 + c2.x * w2 + c3.x * w3,
      root.y * w0 + c1.y * w1 + c2.y * w2 + c3.y * w3,
      root.z * w0 + c1.z * w1 + c2.z * w2 + c3.z * w3,
    );
    if (tmpP.y < -0.075) continue;
    tmpD.copy(tmpP).sub(origin);
    const d = tmpD.length();
    if (d < 1e-4) continue;
    tmpD.divideScalar(d);
    const minR = head.sampleRadius(tmpD) + 0.0068;
    if (d < minR) {
      const push = (minR - d) * 0.95;
      if (ct <= 0.30) c1.addScaledVector(tmpD, push);
      if (ct >= 0.22) c2.addScaledVector(tmpD, push * 0.72);
    }
  }
  return { c1, c2, c3, isBaby: false, lenScale: lerp(0.84, 1.18, rng()) };
}

interface PackedStrands {
  readonly p0: Float32Array;
  readonly p1: Float32Array;
  readonly p2: Float32Array;
  readonly p3: Float32Array;
  readonly meta: Float32Array;
  readonly count: number;
}

/** Secondary lush ponytail hair cascade hanging cleanly down from `tiePos` (`style === 'tied'`). */
function buildPonytailBundle(count: number, seed: number, thickBoost: number, tiePos: THREE.Vector3): PackedStrands {
  const rng = makeRng(seed + 7717);
  const p0 = new Float32Array(count * 3);
  const p1 = new Float32Array(count * 3);
  const p2 = new Float32Array(count * 3);
  const p3 = new Float32Array(count * 3);
  const meta = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const a = rng() * Math.PI * 2;
    const rad = Math.sqrt(rng()) * 0.011;
    const rx = tiePos.x + Math.cos(a) * rad;
    const ry = tiePos.y + Math.sin(a) * rad * 0.85;
    const rz = tiePos.z;
    const spread = 0.022 + 0.032 * Math.sqrt(rng());
    const tailLen = lerp(0.14, 0.26, rng() ** 0.85);
    const wave = rng() * Math.PI * 2;
    const c1 = new THREE.Vector3(rx * 1.4, ry - 0.014 + Math.sin(a) * 0.014, rz - 0.030 - rng() * 0.010);
    const c2 = new THREE.Vector3(Math.cos(a) * spread * 0.85 + Math.sin(wave) * 0.008, ry - tailLen * 0.52, rz - 0.044);
    const c3 = new THREE.Vector3(Math.cos(a) * spread + Math.sin(wave + 1.4) * 0.014, ry - tailLen, rz - 0.032 + Math.cos(wave) * 0.014);
    pushOutsideShoulders(c2);
    pushOutsideShoulders(c3);

    const o3 = i * 3, o4 = i * 4;
    p0[o3] = rx; p0[o3 + 1] = ry; p0[o3 + 2] = rz;
    p1[o3] = c1.x; p1[o3 + 1] = c1.y; p1[o3 + 2] = c1.z;
    p2[o3] = c2.x; p2[o3 + 1] = c2.y; p2[o3 + 2] = c2.z;
    p3[o3] = c3.x; p3[o3 + 1] = c3.y; p3[o3 + 2] = c3.z;
    meta[o4] = lerp(0.085, 0.130, rng()) * thickBoost;
    meta[o4 + 1] = lerp(0.66, 1.15, rng());
    meta[o4 + 2] = rng();
    meta[o4 + 3] = 0;
  }
  return { p0, p1, p2, p3, meta, count };
}

function buildScalpStrands(
  head: HeadSurfaceData,
  count: number,
  style: HairStyle,
  isMale: boolean,
  partX: number,
  seed = 1337,
  mhr = false,
  tiePos: THREE.Vector3 = resolvePonytailTie(head, mhr),
): PackedStrands {
  const origin = mhr ? MHR_SKULL_ORIGIN : SKULL_ORIGIN;
  const rng = makeRng(seed);
  // Keep 78% of strands on the scalp for 'tied' so swept-back flow lines read clearly from forehead to tie!
  const scalpN = style === 'tied' ? Math.round(count * 0.78) : count;
  const p0 = new Float32Array(scalpN * 3);
  const p1 = new Float32Array(scalpN * 3);
  const p2 = new Float32Array(scalpN * 3);
  const p3 = new Float32Array(scalpN * 3);
  const meta = new Float32Array(scalpN * 4);
  const tmpDir = new THREE.Vector3();
  const root = new THREE.Vector3();

  // Rich silky coverage with darker roots & natural crossing highlights (zero bald gaps!).
  const thickBoost = count < 28000 ? 2.65 : count < 55000 ? 1.95 : 1.48;

  let out = 0;
  let attempts = 0;
  const maxAttempts = scalpN * 5;
  while (out < scalpN && attempts < maxAttempts) {
    attempts++;
    const az = (rng() * 2 - 1) * Math.PI;
    const azDeg = Math.abs(az) * (180 / Math.PI);
    const lineJitter = Math.sin(az * 7.3) * 0.018 + Math.sin(az * 19.1 + 1.2) * 0.012 + Math.sin(az * 37.0) * 0.008;
    const minH = hairlineBaseAt(azDeg, lineJitter, mhr, isMale);
    const transBand = 0.11;
    // Uniform spherical cap coverage down past nape (`-0.78` women, `-0.90` men)!
    const v = lerp(minH - transBand * 0.45, 1.0, rng() ** 0.90);
    if (v > 0.9999 || v < (style === 'short' ? -0.90 : -0.78)) continue;
    const edgeDist = (v - minH) / transBand;
    // Smooth nape taper on `short` male cuts: dense behind the ears, tapering smoothly to bare nape skin!
    const shortNapeThin = style === 'short' ? smooth(-0.84, -0.26, v) : 1.0;
    const keepProb = smooth(-0.40, 0.78, edgeDist) * (style === 'short' ? lerp(0.16, 1.0, shortNapeThin) : 1.0);
    if (rng() > keepProb) continue;

    const el = Math.asin(Math.max(-0.98, Math.min(0.999, v)));
    tmpDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    // Snap roots slightly outside the skin envelope so strands NEVER vanish underneath forehead triangles!
    head.snapToSkin(tmpDir, root);
    const rn = root.clone().sub(origin).normalize();
    root.addScaledVector(rn, 0.0014);

    // Zero bald runway stripe at the parting! Strands pack right up to the fine zig-zagged line.
    const { c1, c2, c3, isBaby, lenScale } = buildStyleStrand(head, root, az, partX, style, isMale, edgeDist, rng, origin, tiePos);
    const o3 = out * 3, o4 = out * 4;
    p0[o3] = root.x; p0[o3 + 1] = root.y; p0[o3 + 2] = root.z;
    p1[o3] = c1.x; p1[o3 + 1] = c1.y; p1[o3 + 2] = c1.z;
    p2[o3] = c2.x; p2[o3 + 1] = c2.y; p2[o3 + 2] = c2.z;
    p3[o3] = c3.x; p3[o3 + 1] = c3.y; p3[o3 + 2] = c3.z;
    // Hairline thinning: baby/edge hairs and low-fade nape strands are finer than interior crown strands!
    const edgeThin = lerp(0.46, 1.0, smooth(-0.25, 0.85, edgeDist)) * (style === 'short' ? lerp(0.42, 1.0, shortNapeThin) : 1.0);
    const tiedThick = style === 'tied' ? 1.06 : 1.0;
    meta[o4] = (isBaby ? lerp(0.042, 0.072, rng()) : lerp(0.074, 0.122, rng())) * thickBoost * edgeThin * tiedThick;
    // Richer tonal separation for 'tied' so individual swept-back flow lines read clearly!
    meta[o4 + 1] = (style === 'tied' ? lerp(0.62, 1.38, rng()) : lerp(0.64, 1.18, rng())) * lenScale;
    meta[o4 + 2] = rng();
    meta[o4 + 3] = isBaby ? 1 : 0;
    out++;
  }

  const scalpPacked: PackedStrands = {
    p0: p0.subarray(0, out * 3),
    p1: p1.subarray(0, out * 3),
    p2: p2.subarray(0, out * 3),
    p3: p3.subarray(0, out * 3),
    meta: meta.subarray(0, out * 4),
    count: out,
  };
  if (style === 'tied') {
    return concatStrands([scalpPacked, buildPonytailBundle(count - scalpN, seed, thickBoost, tiePos)]);
  }
  return scalpPacked;
}

/** Generate refined, half-thickness eyebrows with clear glabella center gap and natural growth direction! */
function buildBrowStrands(head: HeadSurfaceData, perBrow: number, browScale = 0.5, isMale = false, seed = 4099): PackedStrands {
  const rng = makeRng(seed);
  const total = perBrow * 2;
  const p0 = new Float32Array(total * 3);
  const p1 = new Float32Array(total * 3);
  const p2 = new Float32Array(total * 3);
  const p3 = new Float32Array(total * 3);
  const meta = new Float32Array(total * 4);
  let out = 0;

  const bt = head.browTriangles;
  const rayBrow = (ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, outN: THREE.Vector3): number => {
    let bestT = Infinity, bestO = -1;
    for (let i = 0; i < bt.length; i += 9) {
      const ax = bt[i], ay = bt[i + 1], az = bt[i + 2];
      const e1x = bt[i + 3] - ax, e1y = bt[i + 4] - ay, e1z = bt[i + 5] - az;
      const e2x = bt[i + 6] - ax, e2y = bt[i + 7] - ay, e2z = bt[i + 8] - az;
      const hx = dy * e2z - dz * e2y, hy = dz * e2x - dx * e2z, hz = dx * e2y - dy * e2x;
      const det = e1x * hx + e1y * hy + e1z * hz;
      if (Math.abs(det) < 1e-10) continue;
      const inv = 1 / det;
      const sx = ox - ax, sy = oy - ay, sz = oz - az;
      const u = (sx * hx + sy * hy + sz * hz) * inv;
      if (u < -1e-4 || u > 1 + 1e-4) continue;
      const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
      const v = (dx * qx + dy * qy + dz * qz) * inv;
      if (v < -1e-4 || u + v > 1 + 1e-4) continue;
      const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
      if (t > 1e-5 && t < bestT) { bestT = t; bestO = i; }
    }
    if (bestO < 0) return -1;
    const e1x = bt[bestO + 3] - bt[bestO], e1y = bt[bestO + 4] - bt[bestO + 1], e1z = bt[bestO + 5] - bt[bestO + 2];
    const e2x = bt[bestO + 6] - bt[bestO], e2y = bt[bestO + 7] - bt[bestO + 1], e2z = bt[bestO + 8] - bt[bestO + 2];
    outN.set(e1y * e2z - e1z * e2y, e1z * e2x - e1x * e2z, e1x * e2y - e1y * e2x).normalize();
    if (outN.z < 0) outN.negate();
    return bestT;
  };

  for (const [side, pts] of [[1, head.browCurveLeft], [-1, head.browCurveRight]] as const) {
    const curve = new THREE.CatmullRomCurve3(pts);
    for (let i = 0; i < perBrow; i++) {
      const t = rng() ** 0.88;
      const center = curve.getPoint(t);
      const tangent = curve.getTangent(t).normalize();
      if (side < 0) tangent.negate(); // inner -> outer
      // Fuller, clearly shaped brows with single curved hairs visible at portrait distance!
      const baseHalf = isMale ? lerp(0.0038, 0.0014, smooth(0.28, 1.0, t)) : lerp(0.0029, 0.0011, smooth(0.28, 1.0, t));
      const halfH = baseHalf * (1 + 0.16 * Math.sin(t * Math.PI)) * browScale;
      const vOff = rng() * 2 - 1;
      if (Math.abs(vOff) > 0.68 && rng() < 0.45) continue;

      const probeO = new THREE.Vector3(center.x, center.y + vOff * halfH, 0.16);
      const probeD = new THREE.Vector3(-side * 0.08, 0, -1).normalize();
      const surfN = new THREE.Vector3(0, 0, 1);
      const hit = rayBrow(probeO.x, probeO.y, probeO.z, probeD.x, probeD.y, probeD.z, surfN);
      const root = hit > 0 ? probeO.addScaledVector(probeD, hit) : center.clone().add(new THREE.Vector3(0, vOff * halfH, 0));
      root.addScaledVector(surfN, 0.00024);

      const upwardBias = lerp(0.28, -0.04, smooth(0.0, 0.85, t)) - vOff * 0.24;
      const flowDir = tangent.clone().add(new THREE.Vector3(0, upwardBias, 0.06)).normalize();
      const len = lerp(0.0056, 0.0032, smooth(0.32, 1.0, t)) * (0.76 + 0.42 * rng());
      const c1 = root.clone().addScaledVector(flowDir, len * 0.36).addScaledVector(surfN, 0.00045);
      const c2 = root.clone().addScaledVector(flowDir, len * 0.72).addScaledVector(surfN, 0.00058);
      const c3 = root.clone().addScaledVector(flowDir, len).addScaledVector(surfN, 0.00042);

      const o3 = out * 3, o4 = out * 4;
      p0[o3] = root.x; p0[o3 + 1] = root.y; p0[o3 + 2] = root.z;
      p1[o3] = c1.x; p1[o3 + 1] = c1.y; p1[o3 + 2] = c1.z;
      p2[o3] = c2.x; p2[o3 + 1] = c2.y; p2[o3 + 2] = c2.z;
      p3[o3] = c3.x; p3[o3 + 1] = c3.y; p3[o3 + 2] = c3.z;
    // Natural tapered brow fibers (visible, shaped, softly matched — never heavy black blocks!).
      meta[o4] = lerp(isMale ? 0.072 : 0.066, isMale ? 0.100 : 0.092, rng());
      meta[o4 + 1] = lerp(0.60, 0.84, rng()) * lerp(0.76, 1.0, smooth(0.0, 0.22, t));
      meta[o4 + 2] = rng();
      meta[o4 + 3] = 2;
      out++;
    }
  }
  return {
    p0: p0.subarray(0, out * 3),
    p1: p1.subarray(0, out * 3),
    p2: p2.subarray(0, out * 3),
    p3: p3.subarray(0, out * 3),
    meta: meta.subarray(0, out * 4),
    count: out,
  };
}

/** Generate separate curved upper and lower eyelashes with natural micro-clumping! */
function buildEyelashStrands(leftEye: EyeSocketInfo, rightEye: EyeSocketInfo, upperPerEye = 140, lowerPerEye = 65, isMale = false, seed = 7907): PackedStrands {
  const rng = makeRng(seed);
  const total = (upperPerEye + lowerPerEye) * 2;
  const p0 = new Float32Array(total * 3);
  const p1 = new Float32Array(total * 3);
  const p2 = new Float32Array(total * 3);
  const p3 = new Float32Array(total * 3);
  const meta = new Float32Array(total * 4);
  let out = 0;
  const lenMul = isMale ? 0.72 : 1.0;

  for (const sock of [leftEye, rightEye]) {
    const addLid = (pts: THREE.Vector3[], count: number, isUpper: boolean): void => {
      if (pts.length < 3) return;
      const curve = new THREE.CatmullRomCurve3(pts);
      for (let i = 0; i < count; i++) {
        const rawT = (i + 0.15 + rng() * 0.7) / count;
        const clump = Math.sin(rawT * 38.0) * 0.008;
        const t = clamp01(rawT + clump);
        if (t > 0.98 || t < 0.03) continue;
        const root = curve.getPoint(t);
        const splay = (t - 0.30) * sock.side * 0.50;
        const len = (isUpper
          ? lerp(0.0052, 0.0118, smooth(0.06, 0.88, t) * (1 - 0.10 * smooth(0.92, 1.0, t))) * (0.82 + 0.36 * rng())
          : lerp(0.0018, 0.0036, smooth(0.14, 0.78, t)) * (0.76 + 0.36 * rng())) * lenMul;

        const outZ = isUpper ? 0.88 : 0.72;
        const d1 = new THREE.Vector3(splay * 0.4 + (rng() - 0.5) * 0.10, isUpper ? -0.06 : -0.45, outZ).normalize();
        const d2 = new THREE.Vector3(splay * 0.75 + (rng() - 0.5) * 0.10, isUpper ? 0.44 + (rng() - 0.5) * 0.16 : -0.68, outZ * 0.88).normalize();
        const d3 = new THREE.Vector3(splay + (rng() - 0.5) * 0.12, isUpper ? 0.92 + (rng() - 0.5) * 0.18 : -0.58, outZ * 0.42).normalize();

        root.y += isUpper ? (rng() - 0.4) * 0.0004 : -(rng() * 0.0003);
        const c1 = root.clone().addScaledVector(d1, len * 0.36);
        const c2 = c1.clone().addScaledVector(d2, len * 0.38);
        const c3 = c2.clone().addScaledVector(d3, len * 0.34);

        const o3 = out * 3, o4 = out * 4;
        p0[o3] = root.x; p0[o3 + 1] = root.y; p0[o3 + 2] = root.z;
        p1[o3] = c1.x; p1[o3 + 1] = c1.y; p1[o3 + 2] = c1.z;
        p2[o3] = c2.x; p2[o3 + 1] = c2.y; p2[o3 + 2] = c2.z;
        p3[o3] = c3.x; p3[o3 + 1] = c3.y; p3[o3 + 2] = c3.z;
        meta[o4] = isUpper ? lerp(isMale ? 0.056 : 0.086, isMale ? 0.076 : 0.118, rng()) : lerp(0.032, 0.048, rng());
        meta[o4 + 1] = isUpper ? lerp(0.18, 0.32, rng()) : lerp(0.42, 0.62, rng());
        meta[o4 + 2] = rng();
        meta[o4 + 3] = 3;
        out++;
      }
    };
    addLid(sock.upperLid, upperPerEye, true);
    addLid(sock.lowerLid, lowerPerEye, false);
  }
  return {
    p0: p0.subarray(0, out * 3),
    p1: p1.subarray(0, out * 3),
    p2: p2.subarray(0, out * 3),
    p3: p3.subarray(0, out * 3),
    meta: meta.subarray(0, out * 4),
    count: out,
  };
}

function concatStrands(parts: readonly PackedStrands[]): PackedStrands {
  let total = 0;
  for (const p of parts) total += p.count;
  const p0 = new Float32Array(total * 3);
  const p1 = new Float32Array(total * 3);
  const p2 = new Float32Array(total * 3);
  const p3 = new Float32Array(total * 3);
  const meta = new Float32Array(total * 4);
  let off = 0;
  for (const p of parts) {
    p0.set(p.p0, off * 3);
    p1.set(p.p1, off * 3);
    p2.set(p.p2, off * 3);
    p3.set(p.p3, off * 3);
    meta.set(p.meta, off * 4);
    off += p.count;
  }
  return { p0, p1, p2, p3, meta, count: total };
}

/**
 * Recessed hair-volume scalp cap + soft feathered root-shadow skirt:
 *   - Inner solid cap (`depthWrite: true`) casts genuine directional key-light shadows & seals back/crown.
 *   - Outer soft alpha skirt (`transparent: true, depthWrite: false, alphaTest: 0`) softly shades the
 *     exact hairline edge with ZERO jagged `alphaTest` staircase or pale forehead/parting seam!
 */
function buildHairShadowCap(
  head: HeadSurfaceData,
  origin: THREE.Vector3,
  isMale: boolean,
  uHairColor: N,
  uLightDir: N,
  inset = 0.14,
  fadeBottom = false,
): { mesh: THREE.Group; tris: number; dispose(): void } {
  const grp = new THREE.Group();
  grp.name = 'hair-shadow-cap';
  const buildShell = (shellInset: number, rPad: number, fadeTop: number): { geo: THREE.BufferGeometry; tris: number } => {
    const azN = 64, elN = 24;
    const pos: number[] = [];
    const capFade: number[] = [];
    const idx: number[] = [];
    const vDir = new THREE.Vector3();
    const pt = new THREE.Vector3();
    for (let ey = 0; ey <= elN; ey++) {
      const f = ey / elN;
      for (let ax = 0; ax < azN; ax++) {
        const az = (ax / azN) * Math.PI * 2 - Math.PI;
        const azDeg = Math.abs(az) * (180 / Math.PI);
        const jitter = Math.sin(az * 7.3) * 0.016 + Math.sin(az * 19.1 + 1.2) * 0.010;
        const minH = hairlineBaseAt(azDeg, jitter, true, isMale) + shellInset;
        const v = lerp(minH, 0.996, f);
        const el = Math.asin(Math.max(-0.98, Math.min(0.996, v)));
        vDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
        const r = head.sampleRadius(vDir) + rPad;
        pt.copy(origin).addScaledVector(vDir, r);
        pos.push(pt.x, pt.y, pt.z);
        // Wide organic feathered hairline transition (5–10 mm soft gradient, zero pale line!).
        capFade.push(smooth(0.0, fadeTop, f));
      }
    }
    for (let ey = 0; ey < elN; ey++) {
      for (let ax = 0; ax < azN; ax++) {
        const a = ey * azN + ax;
        const b = ey * azN + ((ax + 1) % azN);
        const c = (ey + 1) * azN + ax;
        const d = (ey + 1) * azN + ((ax + 1) % azN);
        idx.push(a, b, c, b, d, c);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('aCapFade', new THREE.Float32BufferAttribute(capFade, 1));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return { geo, tris: Math.floor(idx.length / 3) };
  };

  const ndl = clamp(dot(normalize(positionWorld.sub(vec3(origin.x, origin.y, origin.z))), normalize(uLightDir)).mul(0.28).add(0.72), 0.58, 1.0);

  // Core solid inner cap (seals crown/parting tightly & casts natural hair shadow onto face and shirt).
  const coreShell = buildShell(Math.max(0.042, inset), 0.0008, fadeBottom ? 0.45 : 0.18);
  const coreMat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  coreMat.name = 'face-close-hair-cap';
  coreMat.colorNode = vec4(uHairColor.mul(1.16).mul(ndl), 1.0);
  const coreFade: N = varying(attribute('aCapFade', 'float'));
  coreMat.opacityNode = coreFade;
  coreMat.alphaTest = 0.46;
  const coreMesh = new THREE.Mesh(coreShell.geo, coreMat);
  coreMesh.castShadow = !fadeBottom;
  coreMesh.receiveShadow = true;

  // Feathered soft-alpha hairline root-shadow skirt (starts inside hairline — ZERO black forehead band!).
  const skirtShell = buildShell(0.014, 0.0012, fadeBottom ? 0.45 : 0.28);
  const skirtMat = new THREE.MeshBasicNodeMaterial({
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
  });
  skirtMat.name = 'face-close-hair-cap-soft';
  skirtMat.colorNode = vec4(uHairColor.mul(1.02).mul(ndl), 1.0);
  const skirtFade: N = varying(attribute('aCapFade', 'float'));
  skirtMat.opacityNode = skirtFade.mul(fadeBottom ? 0.42 : 0.56);
  const skirtMesh = new THREE.Mesh(skirtShell.geo, skirtMat);
  skirtMesh.castShadow = false;
  skirtMesh.receiveShadow = false;
  skirtMesh.renderOrder = 1;

  grp.add(coreMesh, skirtMesh);
  return {
    mesh: grp,
    tris: coreShell.tris + skirtShell.tris,
    dispose() {
      coreShell.geo.dispose(); coreMat.dispose();
      skirtShell.geo.dispose(); skirtMat.dispose();
    },
  };
}

function makeHairCardTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, c.width, c.height);
  const rng = makeRng(2026);
  for (let i = 0; i < 72; i++) {
    const x0 = 10 + rng() * 108;
    const w = 1.4 + rng() * 2.4;
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    const v = Math.round(145 + rng() * 95);
    grad.addColorStop(0.0, `rgba(${v},${v},${v},0.78)`);
    grad.addColorStop(0.14, `rgba(${v},${v},${v},0.94)`);
    grad.addColorStop(0.76, `rgba(${v},${v},${v},0.88)`);
    grad.addColorStop(1.0, `rgba(${v},${v},${v},0.0)`);
    ctx.strokeStyle = grad;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(x0, 0);
    ctx.bezierCurveTo(x0 + (rng() - 0.5) * 14, 90, x0 + (rng() - 0.5) * 18, 170, x0 + (rng() - 0.5) * 16, 256);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Build single-strand instanced hair + brows + eyelashes (`high` / `ultra`) OR
 * 1 merged draw of curved hair cards (`phone` / WebGL 2).
 */
/** Subtle thin upper-lid lashline ribbon glued to `upperLid` curves (scales cleanly with makeup!). */
function buildUpperLashLine(
  leftEye: EyeSocketInfo,
  rightEye: EyeSocketInfo,
  uMakeup: N,
  uLashScale: N,
): { group: THREE.Group; tris: number; dispose(): void } {
  const group = new THREE.Group();
  group.name = 'upper-lashline';
  const geos: THREE.BufferGeometry[] = [];
  const mat = new THREE.MeshBasicNodeMaterial({
    color: new THREE.Color(0x181310),
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  mat.opacityNode = clamp(float(0.18).add(uMakeup.mul(0.50)).mul(clamp(uLashScale, 0.2, 1.5)), 0.0, 0.76);
  let tris = 0;
  for (const sock of [leftEye, rightEye]) {
    if (sock.upperLid.length < 3) continue;
    const pts = sock.upperLid.map((p) => new THREE.Vector3(p.x, p.y + 0.00010, p.z + 0.00028));
    const curve = new THREE.CatmullRomCurve3(pts);
    const tube = new THREE.TubeGeometry(curve, 20, 0.00026, 5, false);
    geos.push(tube);
    tris += tube.index ? tube.index.count / 3 : 0;
    const m = new THREE.Mesh(tube, mat);
    m.renderOrder = 2;
    group.add(m);
  }
  return {
    group,
    tris: Math.round(tris),
    dispose() { for (const g of geos) g.dispose(); mat.dispose(); },
  };
}

/**
 * Closed, smooth, volumetric sculpted hair mesh for Phone tier — ZERO `alphaTest` holes,
 * ZERO dark overlapping card patches, ZERO ribbons hanging before the eye!
 */
function buildClosedPhoneHairMesh(
  head: HeadSurfaceData,
  origin: THREE.Vector3,
  style: HairStyle,
  isMale: boolean,
  uHairColor: N,
): { mesh: THREE.Group; tris: number; dispose(): void } {
  const grp = new THREE.Group();
  grp.name = 'phone-sculpted-hair';
  const azN = 48;
  const elN = 22;
  const pos: number[] = [];
  const tone: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];
  const vDir = new THREE.Vector3();
  const pt = new THREE.Vector3();
  const isLong = style === 'long' || style === 'straight' || style === 'curls' || style === 'swept';

  // ONE continuous seamless sculpted hair volume (zero apex notch, covers temples cleanly, matte strands!).
  for (let ey = 0; ey <= elN; ey++) {
    const f = ey / elN; // 0 = bottom edge/tips, 1 = crown apex!
    const apexFade = smooth(1.0, 0.80, f);
    for (let ax = 0; ax < azN; ax++) {
      const az = (ax / azN) * Math.PI * 2 - Math.PI;
      const azDeg = Math.abs(az) * (180 / Math.PI);
      // Soft natural center-part forehead arch instead of straight horizontal ruler bangs!
      const partArch = !isMale ? Math.exp(-Math.pow((azDeg - 34) / 22, 2)) * -0.048 + Math.exp(-Math.pow(azDeg / 16, 2)) * 0.025 : 0;
      const minH = hairlineBaseAt(azDeg, partArch + Math.sin(az * 7) * 0.008 * apexFade, true, isMale);
      const isBackOrSide = smooth(isLong ? 46 : 180, isLong ? 92 : 180, azDeg);
      const dropExtend = isLong ? (style === 'curls' ? 0.16 : 0.25) * isBackOrSide : 0;
      const v = lerp(minH, 0.9999, f);
      const el = Math.asin(Math.max(-0.98, Math.min(0.9999, v)));
      vDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
      const baseR = head.sampleRadius(vDir);
      const edgeT = smooth(0.0, 0.22, f);
      const crownLift = smooth(0.35, 1.0, f) * (style === 'curls' ? 0.011 : style === 'short' ? 0.006 : 0.010);
      const sideFull = smooth(32, 102, azDeg) * (style === 'curls' ? 0.020 : isLong ? 0.010 : 0.003) * edgeT * apexFade;
      const waveBump = (style === 'curls'
        ? Math.sin(az * 11 + f * 7) * 0.004
        : Math.sin(az * 9 + f * 3) * 0.0016) * edgeT * apexFade;
      const pad = lerp(0.0022, 0.008, edgeT) + crownLift + sideFull + waveBump;
      pt.copy(origin).addScaledVector(vDir, baseR + pad);
      if (isLong && f < 0.45 && isBackOrSide > 0.05) {
        const dt = (0.45 - f) / 0.45;
        pt.y -= dropExtend * dt * dt;
        pt.x *= 1 + (style === 'curls' ? 0.20 : 0.09) * dt * isBackOrSide;
        pt.z -= (style === 'swept' ? 0.022 : 0.010) * dt * isBackOrSide;
        pushOutsideShoulders(pt);
      }
      if (f > 0.999) {
        // Exact shared apex pole eliminates crown notch!
        pt.set(origin.x, origin.y + head.sampleRadius(new THREE.Vector3(0, 1, 0)) + 0.018, origin.z);
      }
      pos.push(pt.x, pt.y, pt.z);
      uvs.push(ax / azN, f);
      tone.push(lerp(0.80, 1.08, smooth(0.0, 0.60, f)));
    }
  }
  for (let ey = 0; ey < elN; ey++) {
    for (let ax = 0; ax < azN; ax++) {
      const a = ey * azN + ax;
      const b = ey * azN + ((ax + 1) % azN);
      const c = (ey + 1) * azN + ax;
      const d = (ey + 1) * azN + ((ax + 1) % azN);
      idx.push(a, b, c, b, d, c);
    }
  }
  if (style === 'tied') {
    const tiePos = resolvePonytailTie(head, true);
    const dRows = 10, dCols = 14, baseD = pos.length / 3;
    for (let r = 0; r <= dRows; r++) {
      const rt = r / dRows;
      const rad = lerp(0.016, 0.036, Math.sin(rt * Math.PI * 0.82)) * (1 - 0.35 * rt);
      for (let c = 0; c < dCols; c++) {
        const a = (c / dCols) * Math.PI * 2;
        pos.push(tiePos.x + Math.cos(a) * rad, tiePos.y - rt * 0.21, tiePos.z - 0.024 - rt * 0.028 + Math.sin(a) * rad * 0.85);
        uvs.push(c / dCols, rt);
        tone.push(lerp(0.76, 1.08, rt));
      }
    }
    for (let r = 0; r < dRows; r++) {
      for (let c = 0; c < dCols; c++) {
        const c2 = (c + 1) % dCols;
        const a = baseD + r * dCols + c;
        const b = baseD + r * dCols + c2;
        const d = baseD + (r + 1) * dCols + c;
        const e = baseD + (r + 1) * dCols + c2;
        idx.push(a, d, b, b, d, e);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('aTone', new THREE.Float32BufferAttribute(tone, 1));
  geo.setIndex(idx);
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide });
  mat.name = 'face-close-phone-hair';
  const vTone: N = varying(attribute('aTone', 'float'));
  const vUv: N = varying(attribute('uv', 'vec2'));
  const streaks = sin(vUv.x.mul(170.0).add(sin(vUv.y.mul(8.0)).mul(1.8))).mul(0.08)
    .add(sin(vUv.x.mul(73.0)).mul(0.06)).add(1.0);
  mat.colorNode = vec4(uHairColor.mul(vTone).mul(streaks), 1.0);
  mat.roughnessNode = float(0.80);
  mat.metalnessNode = float(0.0);

  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  grp.add(mesh);

  return {
    mesh: grp,
    tris: Math.floor(idx.length / 3),
    dispose() { geo.dispose(); mat.dispose(); },
  };
}

export function createFineHair(head: HeadSurfaceData, opts: FineHairOptions): FineHairHandle {
  const group = new THREE.Group();
  group.name = 'face-close-hair';

  const style: HairStyle = opts.style ?? 'long';
  const isMale = Boolean(opts.isMale);
  const mhr = Boolean(opts.mhrMode);
  const origin = mhr ? MHR_SKULL_ORIGIN : SKULL_ORIGIN;
  const partX = opts.partX ?? (isMale ? -0.028 : style === 'long' ? 0.0 : style === 'tied' || style === 'swept' ? 0.0 : 0.008);
  const browScale = opts.browScale ?? 1.0;

  const uHairColor: N = uniform(new THREE.Color(opts.hairHex ?? 0x26160d));
  const uLightDir: N = uniform((opts.lightDir ?? new THREE.Vector3(-0.34, 0.30, 0.90)).clone().normalize());
  const uLightColor: N = uniform(new THREE.Color(opts.lightColor ?? 0xfff7ee));
  const uPixelScale: N = uniform(0.0012);
  const uBrowScale: N = uniform(opts.brows ?? 1.0);
  const uLashScale: N = uniform(opts.lashes ?? 1.0);
  const uMakeup: N = uniform(opts.makeup ?? 0.12);

  const lashLine = isMale ? null : buildUpperLashLine(head.leftEye, head.rightEye, uMakeup, uLashScale);
  if (lashLine) group.add(lashLine.group);

  const tiePos = resolvePonytailTie(head, mhr);
  // Sleek dark matte elastic hair band for `tied` ponytail, anchored flush against the occiput!
  let tieMesh: THREE.Mesh | null = null;
  if (style === 'tied') {
    const tieGeo = new THREE.TorusGeometry(0.0135, 0.0046, 10, 24);
    const tieMat = new THREE.MeshStandardNodeMaterial({ color: 0x16171b, roughness: 0.85, metalness: 0.0 });
    tieMesh = new THREE.Mesh(tieGeo, tieMat);
    tieMesh.position.copy(tiePos).add(new THREE.Vector3(0, 0.001, -0.004));
    tieMesh.rotation.x = 0.25;
    tieMesh.castShadow = true;
    group.add(tieMesh);
  }

  if (opts.tier === 'phone') {
    const shell = buildClosedPhoneHairMesh(head, origin, style, isMale, uHairColor);
    group.add(shell.mesh);

    const brows = buildBrowStrands(head, isMale ? 260 : 220, browScale, isMale);
    for (let i = 0; i < brows.count; i++) brows.meta[i * 4] *= 1.35;
    const lashes = buildEyelashStrands(head.leftEye, head.rightEye, 70, 30, isMale);
    const phoneFine = concatStrands([brows, lashes]);
    const fineMesh = makeStrandMesh(phoneFine, 2, uHairColor, uLightDir, uLightColor, uPixelScale, origin, {
      headPos: opts.exprBank ? (head.skinGeometry.getAttribute('position') as THREE.BufferAttribute).array as Float32Array : undefined,
      exprBank: opts.exprBank,
      uBrowScale,
      uLashScale,
    });
    group.add(fineMesh.mesh);
    const tris = shell.tris + fineMesh.tris + (lashLine?.tris ?? 0);

    return {
      group,
      scalpCount: 1,
      browCount: brows.count,
      lashCount: lashes.count,
      totalTriangles: tris,
      vramBytes: tris * 48,
      setHairColor(hex) { uHairColor.value.set(hex); },
      setLight(dir, color) { uLightDir.value.copy(dir).normalize(); uLightColor.value.set(color); },
      setPixelScale(fovRad, vh) { uPixelScale.value = (2 * Math.tan(fovRad * 0.5)) / Math.max(1, vh); },
      setBrows(v) { uBrowScale.value = Math.max(0.2, Math.min(1.6, v)); },
      setLashes(v) { uLashScale.value = Math.max(0.2, Math.min(1.6, v)); },
      setMakeup(v) { uMakeup.value = Math.max(0, Math.min(1, v)); },
      dispose() {
        shell.dispose(); fineMesh.dispose(); lashLine?.dispose();
        if (tieMesh) { tieMesh.geometry.dispose(); (tieMesh.material as THREE.Material).dispose(); }
      },
    };
  }

  // High (`18,000` × `4` segs) or Ultra (`64,000` × `4`) with fuller darker visible brows + outer lashes!
  const scalpTarget = opts.tier === 'ultra'
    ? Math.max(50000, Math.min(100000, Math.round(opts.ultraScalpCount ?? 64000)))
    : 18000;
  const scalpSeed = style === 'tied' ? 2029 : style === 'short' ? 3037 : style === 'curls' ? 4093 : style === 'swept' ? 5011 : style === 'straight' ? 6007 : 1337;
  const scalp = buildScalpStrands(head, scalpTarget, style, isMale, partX, scalpSeed, mhr, tiePos);
  const brows = buildBrowStrands(head, isMale ? (opts.tier === 'ultra' ? 680 : 540) : (opts.tier === 'ultra' ? 600 : 480), browScale, isMale);
  const lashes = buildEyelashStrands(head.leftEye, head.rightEye, opts.tier === 'ultra' ? 185 : 145, opts.tier === 'ultra' ? 84 : 68, isMale);

  const merged = concatStrands([scalp, brows, lashes]);
  const built = makeStrandMesh(merged, opts.tier === 'ultra' || style === 'long' || style === 'curls' ? 4 : 3, uHairColor, uLightDir, uLightColor, uPixelScale, origin, {
    headPos: opts.exprBank ? (head.skinGeometry.getAttribute('position') as THREE.BufferAttribute).array as Float32Array : undefined,
    exprBank: opts.exprBank,
    swayTex: style === 'long' || style === 'straight' ? opts.swayTex : undefined,
    guideRoots: style === 'long' || style === 'straight' ? opts.guideRoots : undefined,
    uBrowScale,
    uLashScale,
  });
  const cap = buildHairShadowCap(
    head,
    origin,
    isMale,
    uHairColor,
    uLightDir,
    style === 'tied' ? 0.020 : style === 'short' ? 0.022 : 0.032,
    style === 'short',
  );
  group.add(cap.mesh, built.mesh);

  const vramBytes = merged.p0.byteLength + merged.p1.byteLength + merged.p2.byteLength + merged.p3.byteLength + merged.meta.byteLength;

  return {
    group,
    scalpCount: scalp.count,
    browCount: brows.count,
    lashCount: lashes.count,
    totalTriangles: built.tris + cap.tris + (lashLine?.tris ?? 0),
    vramBytes,
    setHairColor(hex) { uHairColor.value.set(hex); },
    setLight(dir, color) { uLightDir.value.copy(dir).normalize(); uLightColor.value.set(color); },
    setPixelScale(fovRad, vh) { uPixelScale.value = (2 * Math.tan(fovRad * 0.5)) / Math.max(1, vh); },
    setBrows(v) { uBrowScale.value = Math.max(0.2, Math.min(1.6, v)); },
    setLashes(v) { uLashScale.value = Math.max(0.2, Math.min(1.6, v)); },
    setMakeup(v) { uMakeup.value = Math.max(0, Math.min(1, v)); },
    dispose() {
      built.dispose();
      cap.dispose();
      lashLine?.dispose();
      if (tieMesh) { tieMesh.geometry.dispose(); (tieMesh.material as THREE.Material).dispose(); }
    },
  };
}

/** Fast nearest-point index lookup for binding strand roots to moving skin vertices (once at load). */
function bindNearestVertices(p0: Float32Array, refPos: Float32Array, count: number): Float32Array {
  const out = new Float32Array(count);
  const rv = refPos.length / 3;
  // Spatial cell size `12 mm` makes 15,000 queries run in ~4 ms!
  const invCell = 1 / 0.012;
  const cells = new Map<number, number[]>();
  const key = (cx: number, cy: number, cz: number) => ((cx + 32) & 63) | (((cy + 32) & 63) << 6) | (((cz + 32) & 63) << 12);
  for (let i = 0; i < rv; i++) {
    const cx = Math.floor(refPos[i * 3] * invCell);
    const cy = Math.floor(refPos[i * 3 + 1] * invCell);
    const cz = Math.floor(refPos[i * 3 + 2] * invCell);
    const k = key(cx, cy, cz);
    let arr = cells.get(k);
    if (!arr) { arr = []; cells.set(k, arr); }
    arr.push(i);
  }
  for (let s = 0; s < count; s++) {
    const sx = p0[s * 3], sy = p0[s * 3 + 1], sz = p0[s * 3 + 2];
    const cx = Math.floor(sx * invCell), cy = Math.floor(sy * invCell), cz = Math.floor(sz * invCell);
    let bestD = Infinity, bestI = 0;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const arr = cells.get(key(cx + dx, cy + dy, cz + dz));
          if (!arr) continue;
          for (let j = 0; j < arr.length; j++) {
            const vi = arr[j];
            const ddx = sx - refPos[vi * 3], ddy = sy - refPos[vi * 3 + 1], ddz = sz - refPos[vi * 3 + 2];
            const d2 = ddx * ddx + ddy * ddy + ddz * ddz;
            if (d2 < bestD) { bestD = d2; bestI = vi; }
          }
        }
      }
    }
    out[s] = bestI;
  }
  return out;
}

/**
 * Single instanced GPU draw evaluating cubic Bezier hair curves + camera-facing ribbon width
 * + subpixel coverage taper + calmed Chiang (2016) dual-lobe R/TT/TRT hair shading + self-shadowing!
 */
function makeStrandMesh(
  strands: PackedStrands,
  segments: number,
  uHairColor: N,
  uLightDir: N,
  uLightColor: N,
  uPixelScale: N,
  skullOrigin: THREE.Vector3,
  anim?: {
    headPos?: Float32Array;
    exprBank?: GpuExpressionBankHandle;
    swayTex?: THREE.DataTexture;
    guideRoots?: Float32Array;
    uBrowScale?: N;
    uLashScale?: N;
  },
): { mesh: THREE.Mesh; tris: number; dispose(): void } {
  const geo = new THREE.InstancedBufferGeometry();
  const basePos: number[] = [];
  const baseUv: number[] = [];
  const idx: number[] = [];
  for (let s = 0; s <= segments; s++) {
    const t = s / segments;
    basePos.push(t, -1, 0, t, 1, 0);
    baseUv.push(0, t, 1, t);
    if (s < segments) {
      const b = s * 2;
      idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(basePos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(baseUv, 2));
  geo.setIndex(idx);
  geo.setAttribute('aP0', new THREE.InstancedBufferAttribute(strands.p0, 3));
  geo.setAttribute('aP1', new THREE.InstancedBufferAttribute(strands.p1, 3));
  geo.setAttribute('aP2', new THREE.InstancedBufferAttribute(strands.p2, 3));
  geo.setAttribute('aP3', new THREE.InstancedBufferAttribute(strands.p3, 3));
  geo.setAttribute('aMeta', new THREE.InstancedBufferAttribute(strands.meta, 4));
  const useExprBind = Boolean(anim?.exprBank && anim?.headPos);
  if (useExprBind) {
    geo.setAttribute('aVertIdx', new THREE.InstancedBufferAttribute(bindNearestVertices(strands.p0, anim!.headPos!, strands.count), 1));
  }
  const useGuideSway = Boolean(anim?.swayTex && anim?.guideRoots && anim.guideRoots.length >= 3);
  if (useGuideSway) {
    const gr = anim!.guideRoots!;
    const gc = gr.length / 3;
    const gIdx = new Float32Array(strands.count);
    for (let s = 0; s < strands.count; s++) {
      const sx = strands.p0[s * 3], sy = strands.p0[s * 3 + 1], sz = strands.p0[s * 3 + 2];
      let bestD = Infinity, bestG = 0;
      for (let g = 0; g < gc; g++) {
        const dx = sx - gr[g * 3], dy = sy - gr[g * 3 + 1], dz = sz - gr[g * 3 + 2];
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < bestD) { bestD = d2; bestG = g; }
      }
      gIdx[s] = bestG;
    }
    geo.setAttribute('aGuideIdx', new THREE.InstancedBufferAttribute(gIdx, 1));
  }
  geo.instanceCount = strands.count;
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, -0.05, 0), 0.42);

  const vPos: N = attribute('position', 'vec3');
  const t = vPos.x;
  const side = vPos.y;
  const p0 = attribute('aP0', 'vec3');
  const p1 = attribute('aP1', 'vec3');
  const p2 = attribute('aP2', 'vec3');
  const p3 = attribute('aP3', 'vec3');
  const meta = attribute('aMeta', 'vec4');

  const omt = float(1.0).sub(t);
  const w0 = omt.mul(omt).mul(omt);
  const w1 = omt.mul(omt).mul(t).mul(3.0);
  const w2 = omt.mul(t).mul(t).mul(3.0);
  const w3 = t.mul(t).mul(t);
  let centerLocal: N = p0.mul(w0).add(p1.mul(w1)).add(p2.mul(w2)).add(p3.mul(w3));
  // Keep brows, eyelashes & hair roots locked to moving skin vertices on GPU (Job 188)!
  if (useExprBind) {
    const dSkin = anim!.exprBank!.sampleAtVertex(attribute('aVertIdx', 'float')).dPos;
    centerLocal = centerLocal.add(dSkin);
  }
  // Sway long hair smoothly using the 128 simulated guide strands (`0` at scalp root -> `1` at tips)!
  if (useGuideSway) {
    const isLongStrand = float(1.0).sub(smoothstep(-0.1, 0.4, meta.w));
    const guideU = attribute('aGuideIdx', 'float').add(0.5).div(float(anim!.guideRoots!.length / 3));
    const swayOffset = texture(anim!.swayTex!, vec2(guideU, float(0.5))).xyz;
    centerLocal = centerLocal.add(swayOffset.mul(t.mul(t)).mul(isLongStrand));
  }

  const d0 = p1.sub(p0).mul(omt.mul(omt).mul(3.0));
  const d1 = p2.sub(p1).mul(omt.mul(t).mul(6.0));
  const d2 = p3.sub(p2).mul(t.mul(t).mul(3.0));
  const tanLocal = normalize(d0.add(d1).add(d2).add(vec3(0.0, -1e-4, 0.0)));

  const centerWorld = modelWorldMatrix.mul(vec4(centerLocal, 1.0)).xyz;
  const tanWorld = normalize(modelWorldMatrix.mul(vec4(tanLocal, 0.0)).xyz);
  const toCam = normalize(cameraPosition.sub(centerWorld));
  const rightWorld = normalize(cross(tanWorld, toCam).add(vec3(1e-4, 0.0, 0.0)));

  const dist = cameraPosition.sub(centerWorld).length();
  const tipWidthFade = mix(float(1.0), float(0.08), smoothstep(0.54, 1.0, t));
  const minHalf = dist.mul(uPixelScale).mul(0.56).mul(tipWidthFade);
  const tipTaper = float(1.0).sub(pow(t, 1.18)).mul(0.96).add(0.04);
  const physHalf = meta.x.mul(0.001).mul(tipTaper);
  const drawnHalf = max(physHalf, minHalf);
  // Boost coverage floor smoothly with distance so strands NEVER drop below `alphaTest` (0.28) at 3–6 m!
  const farCovFloor = mix(float(0.34), float(0.86), smoothstep(1.1, 3.6, dist));
  const coverage = clamp(physHalf.div(max(drawnHalf, float(1e-6))).mul(1.95).mul(float(1.0).sub(smoothstep(0.68, 1.0, t).mul(0.55))), farCovFloor, 1.0);

  const offsetWorld = rightWorld.mul(side.mul(drawnHalf));
  const col0 = modelWorldMatrix.mul(vec4(1, 0, 0, 0)).xyz;
  const col1 = modelWorldMatrix.mul(vec4(0, 1, 0, 0)).xyz;
  const col2 = modelWorldMatrix.mul(vec4(0, 0, 1, 0)).xyz;
  const invScale2 = float(1.0).div(max(dot(col0, col0), float(1e-5)));
  const offsetLocal = vec3(dot(offsetWorld, col0), dot(offsetWorld, col1), dot(offsetWorld, col2)).mul(invScale2);

  const vTanW: N = varying(tanWorld);
  const vMeta: N = varying(meta);
  const vT: N = varying(t);
  const vSide: N = varying(side);
  const vCov: N = varying(coverage);
  const vRootAO: N = varying(smoothstep(-0.02, 0.28, t).mul(0.58).add(0.42));
  const vOutDir: N = varying(normalize(centerLocal.sub(vec3(skullOrigin.x, skullOrigin.y, skullOrigin.z))));
  const vRadialDepth: N = varying(clamp(centerLocal.sub(vec3(skullOrigin.x, skullOrigin.y, skullOrigin.z)).length().sub(0.088).div(0.022), 0.0, 1.0));

  // Calmed Chiang (2016) dual-lobe scattering + stronger hair-mass self-shadowing!
  const T = normalize(vTanW);
  const V = normalize(cameraPosition.sub(positionWorld));
  const L = normalize(uLightDir);
  const H = normalize(L.add(V));
  const tdH = dot(T, H);
  const sinR = tdH.add(0.06);
  const sinTRT = tdH.sub(0.11);
  const lobeR = exp(sinR.mul(sinR).div(float(0.055)).negate());
  const lobeTRT = exp(sinTRT.mul(sinTRT).div(float(0.075)).negate());
  const lobeTT = pow(max(dot(V, L.negate()), float(0.0001)), 3.5).mul(0.32);

  const isBrow = smoothstep(1.5, 1.9, vMeta.w).mul(float(1.0).sub(smoothstep(2.5, 2.9, vMeta.w)));
  const isLash = smoothstep(2.5, 2.9, vMeta.w);
  const isBaby = smoothstep(0.5, 0.9, vMeta.w).mul(float(1.0).sub(smoothstep(1.5, 1.9, vMeta.w)));
  // Natural slightly darker roots + gentle 2–4 tone length variation (zero black scalp patches!).
  const rootDark = mix(float(0.88), float(1.06), smoothstep(0.0, 0.36, vT));
  const lengthTone = float(0.95).add(sin(vT.mul(7.5).add(vMeta.z.mul(6.28))).mul(0.05));
  const hueShift = mix(vec3(0.92, 0.87, 0.82), vec3(1.08, 1.03, 0.96), vMeta.z);
  const browDark = anim?.uBrowScale ? mix(float(0.88), float(0.68), clamp(anim.uBrowScale, 0.2, 1.6)) : float(0.74);
  const baseCol = uHairColor.mul(vMeta.y).mul(hueShift).mul(mix(rootDark.mul(lengthTone), browDark, isBrow)).mul(mix(float(1.0), float(0.42), isLash));

  const macroN = normalize(modelWorldMatrix.mul(vec4(vOutDir, 0.0)).xyz);
  const rawNdl = dot(macroN, L);
  // Soft balanced bilateral lighting so shadow side retains rich natural hair color & tone!
  const macroNdl = clamp(rawNdl.mul(0.32).add(0.68), 0.48, 1.0);
  const selfShadow = mix(float(0.76), float(1.0), smoothstep(-0.55, 0.55, rawNdl)).mul(vRadialDepth.mul(0.24).add(0.76));
  const strandOcc = mix(float(0.82), float(1.0), vMeta.z);
  const ao = vRootAO.mul(selfShadow).mul(strandOcc);

  const diffuse = baseCol.mul(macroNdl.mul(0.84).add(0.32)).mul(ao);
  const specR = uLightColor.mul(vec3(0.24, 0.21, 0.18)).mul(lobeR).mul(mix(0.20, 0.05, isLash)).mul(smoothstep(-0.48, 0.55, rawNdl)).mul(ao);
  const specTRT = uLightColor.mul(baseCol.mul(1.35).add(vec3(0.045, 0.032, 0.020))).mul(lobeTRT).mul(0.36).mul(smoothstep(-0.45, 0.55, rawNdl)).mul(ao);
  const transTT = uLightColor.mul(baseCol.mul(vec3(1.3, 0.85, 0.48)).add(vec3(0.026, 0.015, 0.008))).mul(lobeTT).mul(smoothstep(0.18, 0.88, vT)).mul(selfShadow);
  const envSheen = baseCol.mul(vec3(0.50, 0.50, 0.54)).mul(float(0.30).add(max(macroN.y, float(0.0)).mul(0.24))).mul(ao);
  const strandColor = clamp(diffuse.add(specR).add(specTRT).add(transTT).add(envSheen), vec3(0.0), vec3(0.95));

  const crossProfile = float(1.0).sub(abs(vSide).mul(0.26));
  const tipFade = select(isLash.greaterThan(0.5), float(1.0).sub(smoothstep(0.82, 1.0, vT)), float(1.0).sub(smoothstep(0.76, 1.0, vT)));
  const browBoost = anim?.uBrowScale ? mix(float(1.0), clamp(anim.uBrowScale, 0.2, 1.6), isBrow) : float(1.0);
  const lashBoost = anim?.uLashScale ? mix(float(1.0), clamp(anim.uLashScale, 0.2, 1.6), isLash) : float(1.0);
  const alphaVal = vCov.mul(crossProfile).mul(tipFade).mul(mix(1.0, 0.72, isBaby)).mul(browBoost).mul(lashBoost);
  const ign = fract(sin(dot(positionWorld.xy.mul(912.3).add(positionWorld.z.mul(417.1)), vec2(12.9898, 78.233))).mul(43758.5453));

  const material = new THREE.MeshBasicNodeMaterial();
  material.name = 'face-close-hair-strands';
  material.positionNode = centerLocal.add(offsetLocal);
  material.colorNode = vec4(strandColor, 1.0);
  material.opacityNode = alphaVal.sub(ign.mul(mix(0.04, 0.015, isBrow)));
  material.alphaTest = 0.28;
  material.depthWrite = true;
  material.side = THREE.DoubleSide;

  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'hair-strands';
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;

  return {
    mesh,
    tris: strands.count * segments * 2,
    dispose() { geo.dispose(); material.dispose(); },
  };
}
