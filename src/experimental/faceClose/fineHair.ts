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
export type HairStyle = 'long' | 'tied' | 'short';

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
  /** Eyebrow thickness multiplier (default `0.50` = half thickness!). */
  readonly browScale?: number;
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
    // Anatomical Rule-of-Thirds forehead hairline (~32–36 mm above brows, feathered softly with baby hairs).
    if (isMale) {
      if (azDegAbs < 52) {
        const t = smooth(0, 52, azDegAbs);
        const cornerRecede = Math.exp(-(((azDegAbs - 40) / 14) ** 2)) * 0.048;
        h = lerp(0.33, 0.27, t) + cornerRecede;
      } else if (azDegAbs < 74) {
        h = lerp(0.28, 0.00, smooth(52, 74, azDegAbs));
      } else if (azDegAbs < 94) {
        // Crisp tapered male sideburns extending down just in front of the ear.
        const burnPeak = Math.sin(((azDegAbs - 74) / 20) * Math.PI);
        h = lerp(0.00, -0.18, smooth(74, 94, azDegAbs)) - burnPeak * 0.34;
      } else if (azDegAbs < 118) {
        const earArch = Math.sin(((azDegAbs - 94) / 24) * Math.PI);
        h = lerp(-0.18, -0.72, smooth(94, 118, azDegAbs)) + earArch * 0.42;
      } else {
        // Low tapered neckline feathering cleanly down to the nape (`y ≈ -60 mm`)!
        h = lerp(-0.72, -0.84, smooth(118, 180, azDegAbs));
      }
    } else {
      if (azDegAbs < 48) {
        const t = smooth(0, 48, azDegAbs);
        const peak = Math.exp(-((azDegAbs / 14) ** 2)) * 0.024;
        h = lerp(0.28, 0.16, t ** 1.12) - peak;
      } else if (azDegAbs < 88) {
        // Lower continuous curve across temples into ear (eliminates bare temple wedge on 'tied'!).
        h = lerp(0.16, -0.28, smooth(48, 86, azDegAbs));
      } else if (azDegAbs < 122) {
        const earArch = Math.sin(((azDegAbs - 88) / 34) * Math.PI);
        h = lerp(-0.28, -0.44, smooth(88, 122, azDegAbs)) + earArch * 0.14;
      } else {
        h = lerp(-0.44, -0.58, smooth(122, 180, azDegAbs));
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

  // Thin short vellus / baby hairs feathering the forehead & temple edges smoothly back off the cheeks.
  const isBaby = edgeDist < 0.72 && azAbs < 1.50 && rng() < (0.88 - edgeDist * 0.74);
  if (isBaby) {
    const len = lerp(0.010, 0.028, rng()) * lerp(0.55, 1.0, clamp01(edgeDist + 0.35));
    const sweep = style === 'tied'
      ? new THREE.Vector3(side * 0.30, 0.08, -0.95)
      : style === 'short'
        ? new THREE.Vector3(side * 0.76, -0.10, -0.18)
        : new THREE.Vector3(side * 0.80, -0.06, -0.58);
    sweep.addScaledVector(nRoot, -sweep.dot(nRoot)).normalize();
    const c1 = stepAlongScalp(head, origin, root, sweep, len * 0.35, 0.0006);
    const c2 = stepAlongScalp(head, origin, c1, sweep, len * 0.35, 0.0009);
    const c3 = stepAlongScalp(head, origin, c2, sweep, len * 0.32, 0.0010);
    return { c1, c2, c3, isBaby: true, lenScale: lerp(0.45, 0.78, rng()) };
  }

  // --- Style 2: Tied back (sleek flat swept-back ponytail + elastic ring!) ---
  if (style === 'tied') {
    const toTie = tiePos.clone().sub(root).normalize();
    const tan1 = toTie.clone().addScaledVector(nRoot, -toTie.dot(nRoot)).normalize();
    const distToTie = root.distanceTo(tiePos);
    // Sleek flat curve hugging just outside the skull envelope (zero upright spikes, zero buried scalp!).
    const lift1 = lerp(0.0034, 0.0044, smooth(0.02, 0.14, distToTie));
    const c1 = stepAlongScalp(head, origin, root, tan1, Math.min(0.032, distToTie * 0.28), lift1);
    const n1 = c1.clone().sub(origin).normalize();
    const toTie2 = tiePos.clone().sub(c1).normalize();
    const tan2 = toTie2.clone().addScaledVector(n1, -toTie2.dot(n1)).normalize();
    const c2 = stepAlongScalp(head, origin, c1, tan2, Math.min(0.044, distToTie * 0.34), 0.0048);
    const gather = tiePos.clone().add(new THREE.Vector3((rng() - 0.5) * 0.008, (rng() - 0.5) * 0.008, (rng() - 0.5) * 0.005));
    const pull = smooth(0.0, 0.085, distToTie);
    const mid = c2.lerp(gather, pull * 0.45);
    pushOutsideShoulders(mid);
    // Keep swept-back curves cleanly outside skull without lifting hair upright like crew-cut fuzz!
    const tmpP = new THREE.Vector3(), tmpD = new THREE.Vector3();
    for (const ct of [0.16, 0.30, 0.44, 0.58, 0.72]) {
      const omt = 1 - ct;
      const w0 = omt * omt * omt, w1 = 3 * omt * omt * ct, w2 = 3 * omt * ct * ct, w3 = ct * ct * ct;
      tmpP.set(
        root.x * w0 + c1.x * w1 + mid.x * w2 + gather.x * w3,
        root.y * w0 + c1.y * w1 + mid.y * w2 + gather.y * w3,
        root.z * w0 + c1.z * w1 + mid.z * w2 + gather.z * w3,
      );
      if (tmpP.y < -0.042) continue;
      tmpD.copy(tmpP).sub(origin);
      const d = tmpD.length();
      if (d < 1e-4) continue;
      tmpD.divideScalar(d);
      const minR = head.sampleRadius(tmpD) + 0.0040;
      if (d < minR) {
        const push = (minR - d) * 0.95;
        if (ct <= 0.46) c1.addScaledVector(tmpD, push * 0.80);
        if (ct >= 0.28) mid.addScaledVector(tmpD, push * 0.95);
      }
    }
    return { c1, c2: mid, c3: gather, isBaby: false, lenScale: 1.0 };
  }

  // --- Style 3: Short side-parted tapered fade with sideburns & thinning nape (zero bowl cut!) ---
  if (style === 'short') {
    const malePartX = partX === 0 ? -0.028 : partX; // crisp left side parting
    const onLongSide = root.x >= malePartX;
    const distPart = Math.abs(root.x - malePartX);
    const inCrown = smooth(0.036, 0.066, root.y);
    const isSideburn = azAbs > 1.24 && azAbs < 1.62 && root.y < 0.015;
    const isNape = root.z < -0.022 && root.y < 0.028;

    let flow: THREE.Vector3;
    if (isSideburn) {
      flow = new THREE.Vector3(side * 0.06, -0.98, 0.14);
    } else if (inCrown > 0.35) {
      // Swept side-parted crown: right side arches right-forward with subtle height, left side tucks sleekly left-back.
      const frontLift = smooth(-0.01, 0.08, root.z);
      flow = onLongSide
        ? new THREE.Vector3(0.76 + (rng() - 0.5) * 0.22, 0.12 * frontLift - 0.16 * (1 - frontLift), 0.58 + (rng() - 0.5) * 0.22)
        : new THREE.Vector3(-0.62 + (rng() - 0.5) * 0.18, -0.54, -0.42 + (rng() - 0.5) * 0.20);
    } else if (isNape) {
      flow = new THREE.Vector3((rng() - 0.5) * 0.18, -0.96, -0.22);
    } else {
      flow = new THREE.Vector3(side * 0.10, -0.96, -0.24 + (rng() - 0.5) * 0.16);
    }
    flow.addScaledVector(nRoot, -flow.dot(nRoot)).normalize();

    // Low-to-mid taper fade extending cleanly down to the nape (`y ≈ -0.068`) — zero hard rim or bowl line!
    const fadeT = smooth(-0.072, 0.036, root.y);
    const napeFade = smooth(-0.078, -0.012, root.y);
    let baseLen: number;
    if (isSideburn) {
      baseLen = lerp(0.007, 0.017, smooth(-0.036, 0.016, root.y)) * lerp(0.80, 1.22, rng());
    } else if (inCrown > 0.35) {
      baseLen = (onLongSide ? lerp(0.042, 0.072, smooth(-0.02, 0.075, root.z)) : lerp(0.026, 0.044, fadeT))
        * lerp(0.80, 1.20, rng());
      // Keep parting edge neat without bald trench.
      if (distPart < 0.008) baseLen *= 0.85;
    } else {
      baseLen = lerp(0.006, 0.030, fadeT ** 1.35) * lerp(0.68, 1.0, napeFade) * lerp(0.75, 1.22, rng());
    }
    const liftNearPart = onLongSide && inCrown > 0.35 ? Math.exp(-((distPart / 0.022) ** 2)) * 0.0028 * smooth(-0.01, 0.08, root.z) : 0;
    const exitPad = lerp(0.0014, 0.0040, fadeT) + liftNearPart;
    const c1 = stepAlongScalp(head, origin, root, flow, baseLen * 0.34, exitPad);
    const c2 = stepAlongScalp(head, origin, c1, flow, baseLen * 0.36, exitPad + lerp(0.0004, 0.0022, fadeT));
    const dropY = lerp(0.0005, 0.008, fadeT);
    const c3 = c2.clone().addScaledVector(flow, baseLen * 0.32);
    c3.y -= dropY;
    const dx = c3.x - origin.x, dy = c3.y - origin.y, dz = c3.z - origin.z;
    const dLen = Math.hypot(dx, dy, dz) || 1e-4;
    const dDir = new THREE.Vector3(dx / dLen, dy / dLen, dz / dLen);
    const minR = head.sampleRadius(dDir) + lerp(0.0014, 0.0032, fadeT);
    if (dLen < minR) c3.copy(origin).addScaledVector(dDir, minR);
    return { c1, c2, c3, isBaby: root.y < -0.026 && !inCrown, lenScale: lerp(0.60, 1.0, napeFade) };
  }

  // --- Style 1: Long & loose layered hair (flat crown, low exit angle, parting stops at crown whorl!) ---
  const inPartZone = smooth(-0.032, 0.012, root.z); // ONLY part on top/front, NEVER split the back of the head!
  const partBias = lerp(0.72, 0.34, smooth(0.0, 0.06, distFromPart)) * inPartZone;
  const tangentDir = new THREE.Vector3(
    side * partBias + (1 - inPartZone) * (rng() - 0.5) * 0.14,
    -0.22 - 0.52 * smooth(0.075, -0.025, root.y) - (1 - inPartZone) * 0.42,
    -lerp(0.54, 0.90, frontFactor) * (0.35 + 0.65 * inPartZone),
  );
  tangentDir.addScaledVector(nRoot, -tangentDir.dot(nRoot));
  if (tangentDir.lengthSq() < 1e-4) tangentDir.set(side * 0.40, -0.55, -0.72);
  tangentDir.normalize();

  // Gentle part-edge lift (~0.8 mm) so crown stays silky oval and hides bright scalp triangles!
  const nearPart = Math.exp(-((distFromPart / 0.012) ** 2)) * smooth(0.035, 0.070, root.y) * inPartZone;
  const exitLift = lerp(0.0038, 0.0052, smooth(0.01, 0.085, root.y)) + nearPart * 0.0008;

  // Step 1: low-angle scalp hug strictly outside the rendered skull envelope!
  const c1 = stepAlongScalp(head, origin, root, tangentDir, lerp(0.028, 0.040, frontFactor), exitLift);

  // Step 2: sweep smoothly around temple/ear/nape curve and fall under gravity!
  const n1 = c1.clone().sub(origin).normalize();
  const gravDir = new THREE.Vector3(
    side * lerp(0.24, 0.52, frontFactor * smooth(0.0, 0.06, distFromPart)) * inPartZone,
    -0.88,
    -lerp(0.14, 0.46, frontFactor) * (0.4 + 0.6 * inPartZone),
  ).normalize();
  gravDir.addScaledVector(n1, -gravDir.dot(n1)).normalize();
  const c2 = stepAlongScalp(head, origin, c1, gravDir, lerp(0.050, 0.068, frontFactor), 0.0072);

  // Soft organic U/V layered cut across the back (staggered lengths & smooth cascade, zero choppy comb teeth!):
  const wavePhase = rng() * Math.PI * 2;
  const backMix = smooth(0.35, 2.25, azAbs);
  const absXNorm = clamp01(Math.abs(root.x) / 0.112);
  const uCurveTipY = lerp(-0.320, -0.158, absXNorm ** 1.32);
  const layerRoll = rng();
  const layerLift = layerRoll < 0.36
    ? lerp(0.042, 0.125, rng() ** 0.85)
    : layerRoll < 0.72
      ? lerp(0.006, 0.048, rng())
      : -lerp(0.0, 0.042, rng());
  // Broad gentle organic sway (removed high-frequency periodic teeth that formed spiky shoulder points!).
  const wispClump = Math.sin(az * 3.8 + root.z * 9.0) * 0.006;
  const tipWorldY = uCurveTipY + layerLift + wispClump + (rng() - 0.5) * 0.055;
  const frontShortY = lerp(-0.142, -0.238, backMix);

  // Clear ear & cheekbone cleanly so ZERO single straight threads dangle in front of the cheeks!
  if (c2.y > -0.095 && c2.y < 0.045) {
    if (c2.z > 0.018 && Math.abs(c2.x) < 0.088) {
      c2.x = side * Math.max(Math.abs(c2.x), 0.086);
      c2.z = Math.min(c2.z, 0.022);
    } else if (c2.z > -0.028 && Math.abs(c2.x) < 0.088) {
      c2.x = side * 0.088;
    }
  }
  pushOutsideShoulders(c2);

  // Feathered S-wave layered tips tapering cleanly over shoulders & center back!
  const targetY = Math.min(root.y - 0.095, lerp(frontShortY + layerLift * 0.55, tipWorldY, backMix));
  const c3 = new THREE.Vector3(
    inPartZone > 0.3 ? c2.x * lerp(0.86, 1.04, rng()) + Math.sin(wavePhase) * 0.012 : root.x * lerp(0.82, 1.08, rng()) + Math.sin(wavePhase) * 0.016,
    targetY,
    Math.min(0.026, c2.z - lerp(0.018, 0.052, backMix)) + Math.cos(wavePhase * 1.3) * 0.014,
  );
  if (c3.y < -0.145) {
    c3.x *= 0.94;
    c3.z += Math.sin(wavePhase * 2.1) * 0.012;
  }
  pushOutsideShoulders(c3);

  // Interior clearance check guarantees zero scalp skin pokes through curves!
  const tmpP = new THREE.Vector3(), tmpD = new THREE.Vector3();
  for (const ct of [0.14, 0.26, 0.38, 0.50, 0.62]) {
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
    const minR = head.sampleRadius(tmpD) + 0.0056;
    if (d < minR) {
      const push = (minR - d) * 0.95;
      if (ct <= 0.38) c1.addScaledVector(tmpD, push);
      if (ct >= 0.22) c2.addScaledVector(tmpD, push * 0.72);
    }
  }
  return { c1, c2, c3, isBaby: false, lenScale: 1.0 };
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

  // Calibrated strand width: lush silky coverage without bright scalp speckles!
  const thickBoost = count < 28000 ? 3.25 : count < 55000 ? 2.10 : 1.48;

  let out = 0;
  let attempts = 0;
  const maxAttempts = scalpN * 5;
  while (out < scalpN && attempts < maxAttempts) {
    attempts++;
    const az = (rng() * 2 - 1) * Math.PI;
    const azDeg = Math.abs(az) * (180 / Math.PI);
    const lineJitter = Math.sin(az * 7.3) * 0.015 + Math.sin(az * 19.1 + 1.2) * 0.010 + Math.sin(az * 37.0) * 0.006;
    const minH = hairlineBaseAt(azDeg, lineJitter, mhr, isMale);
    const transBand = 0.095;
    // Uniform spherical cap coverage so crown NEVER goes thin or bald!
    const v = lerp(minH - transBand * 0.42, 1.0, rng() ** 0.90);
    if (v > 0.9999 || v < (style === 'short' ? -0.90 : -0.58)) continue;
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
      // Half the Job 175 thickness (`0.0038 -> 0.0019` women; slightly fuller for man).
      const baseHalf = isMale ? lerp(0.0028, 0.0009, smooth(0.28, 1.0, t)) : lerp(0.0019, 0.00062, smooth(0.24, 1.0, t));
      const halfH = baseHalf * (1 + 0.14 * Math.sin(t * Math.PI)) * (browScale / 0.5);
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
    // Half-height natural brow fibers sized so they read crisply at portrait distance AND close-up!
      meta[o4] = lerp(isMale ? 0.072 : 0.060, isMale ? 0.098 : 0.084, rng());
      meta[o4 + 1] = lerp(0.46, 0.78, rng()) * lerp(0.62, 1.0, smooth(0.0, 0.28, t));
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
          ? lerp(0.0042, 0.0096, smooth(0.06, 0.80, t) * (1 - 0.25 * smooth(0.88, 1.0, t))) * (0.78 + 0.42 * rng())
          : lerp(0.0015, 0.0031, smooth(0.14, 0.76, t)) * (0.72 + 0.42 * rng())) * lenMul;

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
        meta[o4] = isUpper ? lerp(0.080, 0.118, rng()) : lerp(0.040, 0.062, rng());
        meta[o4 + 1] = isUpper ? lerp(0.20, 0.34, rng()) : lerp(0.38, 0.56, rng());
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
        const minH = hairlineBaseAt(azDeg, 0, true, isMale) + shellInset;
        const v = lerp(minH, 0.996, f);
        const el = Math.asin(Math.max(-0.98, Math.min(0.996, v)));
        vDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
        const r = head.sampleRadius(vDir) + rPad;
        pt.copy(origin).addScaledVector(vDir, r);
        pos.push(pt.x, pt.y, pt.z);
        // Smooth cosine feather across the entire hairline (zero hard razor edge or periodic teeth!).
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

  const ndl = clamp(dot(normalize(positionWorld.sub(vec3(origin.x, origin.y, origin.z))), normalize(uLightDir)).mul(0.5).add(0.5), 0.22, 1.0);

  // Core solid inner cap (seals crown/parting & casts hair shadow onto face and shirt).
  const coreShell = buildShell(Math.max(0.055, inset + 0.04), 0.0005, fadeBottom ? 0.45 : 0.14);
  const coreMat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  coreMat.name = 'face-close-hair-cap';
  coreMat.colorNode = vec4(uHairColor.mul(0.46).mul(ndl), 1.0);
  const coreFade: N = varying(attribute('aCapFade', 'float'));
  coreMat.opacityNode = coreFade;
  coreMat.alphaTest = 0.5;
  const coreMesh = new THREE.Mesh(coreShell.geo, coreMat);
  coreMesh.castShadow = !fadeBottom;
  coreMesh.receiveShadow = true;

  // Feathered soft-alpha hairline root-shadow skirt (hides pale forehead/parting staircase cleanly!).
  const skirtShell = buildShell(fadeBottom ? 0.0 : 0.0, 0.0010, fadeBottom ? 0.45 : 0.12);
  const skirtMat = new THREE.MeshBasicNodeMaterial({
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
  });
  skirtMat.name = 'face-close-hair-cap-soft';
  skirtMat.colorNode = vec4(uHairColor.mul(0.42).mul(ndl), 1.0);
  const skirtFade: N = varying(attribute('aCapFade', 'float'));
  skirtMat.opacityNode = skirtFade.mul(fadeBottom ? 0.65 : 0.92);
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
export function createFineHair(head: HeadSurfaceData, opts: FineHairOptions): FineHairHandle {
  const group = new THREE.Group();
  group.name = 'face-close-hair';

  const style: HairStyle = opts.style ?? 'long';
  const isMale = Boolean(opts.isMale);
  const mhr = Boolean(opts.mhrMode);
  const origin = mhr ? MHR_SKULL_ORIGIN : SKULL_ORIGIN;
  const partX = opts.partX ?? (isMale ? -0.028 : style === 'tied' ? 0.0 : 0.010);
  const browScale = opts.browScale ?? 0.5;

  const uHairColor: N = uniform(new THREE.Color(opts.hairHex ?? 0x26160d));
  const uLightDir: N = uniform((opts.lightDir ?? new THREE.Vector3(-0.55, 0.45, 0.7)).clone().normalize());
  const uLightColor: N = uniform(new THREE.Color(opts.lightColor ?? 0xfff5e8));
  const uPixelScale: N = uniform(0.0012);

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
    const cardTex = makeHairCardTexture();
    const mat = new THREE.MeshStandardNodeMaterial();
    mat.name = 'face-close-hair-cards';
    const uvAttr: N = attribute('uv', 'vec2');
    const alpha = texture(cardTex, uvAttr).a;
    mat.colorNode = vec4(uHairColor.mul(mix(0.56, 1.15, uvAttr.y)), 1.0);
    mat.opacityNode = alpha;
    mat.alphaTest = 0.22;
    mat.roughnessNode = float(0.58);
    mat.side = THREE.DoubleSide;

    const pos: number[] = [];
    const uvs: number[] = [];
    const idx: number[] = [];
    const rng = makeRng(881);
    const tmpDir = new THREE.Vector3();
    let tris = 0;

    const cardCount = style === 'tied' ? 160 : 220;
    const segs = 6;
    for (let i = 0; i < cardCount; i++) {
      const az = ((i * 2.3999632) % (Math.PI * 2)) - Math.PI;
      const azDeg = Math.abs(az) * (180 / Math.PI);
      const minH = hairlineBaseAt(azDeg, 0.0, mhr, isMale);
      const v = lerp(minH, 0.996, (i / cardCount) ** 0.85);
      const el = Math.asin(Math.max(-0.98, Math.min(0.995, v)));
      tmpDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
      const root = head.snapToSkin(tmpDir);
      const { c1, c2, c3 } = buildStyleStrand(head, root, az, partX, style, isMale, 0.85, rng, origin, tiePos);
      const curve = new THREE.CubicBezierCurve3(root, c1, c2, c3);
      const baseV = pos.length / 3;
      for (let s = 0; s <= segs; s++) {
        const t = s / segs;
        const p = curve.getPoint(t);
        const tan = curve.getTangent(t).normalize();
        const outV = p.clone().sub(origin).normalize();
        const right = new THREE.Vector3().crossVectors(tan, outV).normalize();
        const w = lerp(0.026, 0.040, Math.sin(t * Math.PI)) * (1 - 0.30 * t);
        pos.push(p.x - right.x * w, p.y - right.y * w, p.z - right.z * w);
        pos.push(p.x + right.x * w, p.y + right.y * w, p.z + right.z * w);
        uvs.push(0, t, 1, t);
        if (s < segs) {
          const b = baseV + s * 2;
          idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
          tris += 2;
        }
      }
    }
    const mergedCardsGeo = new THREE.BufferGeometry();
    mergedCardsGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    mergedCardsGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    mergedCardsGeo.setIndex(idx);
    mergedCardsGeo.computeVertexNormals();
    const cardsMesh = new THREE.Mesh(mergedCardsGeo, mat);
    cardsMesh.castShadow = true;
    const phoneCap = buildHairShadowCap(head, origin, isMale, uHairColor, uLightDir, style === 'tied' ? 0.14 : 0.08, false);
    group.add(phoneCap.mesh, cardsMesh);
    tris += phoneCap.tris;

    const brows = buildBrowStrands(head, isMale ? 190 : 140, browScale, isMale);
    for (let i = 0; i < brows.count; i++) brows.meta[i * 4] *= 1.9;
    const lashes = buildEyelashStrands(head.leftEye, head.rightEye, 52, 24, isMale);
    const phoneFine = concatStrands([brows, lashes]);
    const fineMesh = makeStrandMesh(phoneFine, 2, uHairColor, uLightDir, uLightColor, uPixelScale, origin, {
      headPos: opts.exprBank ? (head.skinGeometry.getAttribute('position') as THREE.BufferAttribute).array as Float32Array : undefined,
      exprBank: opts.exprBank,
    });
    group.add(fineMesh.mesh);
    tris += fineMesh.tris;

    return {
      group,
      scalpCount: cardCount,
      browCount: brows.count,
      lashCount: lashes.count,
      totalTriangles: tris,
      vramBytes: cardTex.image.width * cardTex.image.height * 4 + tris * 48,
      setHairColor(hex) { uHairColor.value.set(hex); },
      setLight(dir, color) { uLightDir.value.copy(dir).normalize(); uLightColor.value.set(color); },
      setPixelScale(fovRad, vh) { uPixelScale.value = (2 * Math.tan(fovRad * 0.5)) / Math.max(1, vh); },
      dispose() {
        mergedCardsGeo.dispose(); mat.dispose(); cardTex.dispose(); fineMesh.dispose(); phoneCap.dispose();
        if (tieMesh) { tieMesh.geometry.dispose(); (tieMesh.material as THREE.Material).dispose(); }
      },
    };
  }

  // High (`14,000` × `3`–`4` segs -> strictly `<= 6 ms` on Quadro P1000!) or Ultra (`64,000` × `4`).
  const scalpTarget = opts.tier === 'ultra'
    ? Math.max(50000, Math.min(100000, Math.round(opts.ultraScalpCount ?? 64000)))
    : 14000;
  const scalp = buildScalpStrands(head, scalpTarget, style, isMale, partX, style === 'tied' ? 2029 : style === 'short' ? 3037 : 1337, mhr, tiePos);
  const brows = buildBrowStrands(head, isMale ? (opts.tier === 'ultra' ? 580 : 440) : (opts.tier === 'ultra' ? 480 : 340), browScale, isMale);
  const lashes = buildEyelashStrands(head.leftEye, head.rightEye, opts.tier === 'ultra' ? 165 : 130, opts.tier === 'ultra' ? 78 : 62, isMale);

  const merged = concatStrands([scalp, brows, lashes]);
  const built = makeStrandMesh(merged, opts.tier === 'ultra' || style === 'long' ? 4 : 3, uHairColor, uLightDir, uLightColor, uPixelScale, origin, {
    headPos: opts.exprBank ? (head.skinGeometry.getAttribute('position') as THREE.BufferAttribute).array as Float32Array : undefined,
    exprBank: opts.exprBank,
    swayTex: style === 'long' ? opts.swayTex : undefined,
    guideRoots: style === 'long' ? opts.guideRoots : undefined,
  });
  const cap = buildHairShadowCap(
    head,
    origin,
    isMale,
    uHairColor,
    uLightDir,
    style === 'tied' ? 0.022 : style === 'short' ? 0.025 : 0.045,
    style === 'short',
  );
  group.add(cap.mesh, built.mesh);

  const vramBytes = merged.p0.byteLength + merged.p1.byteLength + merged.p2.byteLength + merged.p3.byteLength + merged.meta.byteLength;

  return {
    group,
    scalpCount: scalp.count,
    browCount: brows.count,
    lashCount: lashes.count,
    totalTriangles: built.tris + cap.tris,
    vramBytes,
    setHairColor(hex) { uHairColor.value.set(hex); },
    setLight(dir, color) { uLightDir.value.copy(dir).normalize(); uLightColor.value.set(color); },
    setPixelScale(fovRad, vh) { uPixelScale.value = (2 * Math.tan(fovRad * 0.5)) / Math.max(1, vh); },
    dispose() {
      built.dispose();
      cap.dispose();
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
  const farCovFloor = mix(float(0.22), float(0.82), smoothstep(1.1, 3.6, dist));
  const coverage = clamp(physHalf.div(max(drawnHalf, float(1e-6))).mul(1.85).mul(float(1.0).sub(smoothstep(0.46, 1.0, t).mul(0.72))), farCovFloor, 1.0);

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
  const lobeR = exp(sinR.mul(sinR).div(float(0.030)).negate());
  const lobeTRT = exp(sinTRT.mul(sinTRT).div(float(0.055)).negate());
  const lobeTT = pow(max(dot(V, L.negate()), float(0.0001)), 3.5).mul(0.34);

  const isBrow = smoothstep(1.5, 1.9, vMeta.w).mul(float(1.0).sub(smoothstep(2.5, 2.9, vMeta.w)));
  const isLash = smoothstep(2.5, 2.9, vMeta.w);
  const isBaby = smoothstep(0.5, 0.9, vMeta.w).mul(float(1.0).sub(smoothstep(1.5, 1.9, vMeta.w)));
  const hueShift = mix(vec3(0.84, 0.76, 0.70), vec3(1.18, 1.04, 0.90), vMeta.z);
  const baseCol = uHairColor.mul(vMeta.y).mul(hueShift).mul(mix(float(1.0), float(0.42), isLash));

  const macroN = normalize(modelWorldMatrix.mul(vec4(vOutDir, 0.0)).xyz);
  const rawNdl = dot(macroN, L);
  // Balanced self-shadow across the shaded hemisphere so back/ponytail show rich strands & sheen!
  const macroNdl = clamp(rawNdl.mul(0.58).add(0.42), 0.18, 1.0);
  const selfShadow = mix(float(0.48), float(1.0), smoothstep(-0.42, 0.55, rawNdl)).mul(vRadialDepth.mul(0.36).add(0.64));
  const strandOcc = mix(float(0.76), float(1.0), vMeta.z);
  const ao = vRootAO.mul(selfShadow).mul(strandOcc);

  const diffuse = baseCol.mul(macroNdl.mul(0.95).add(0.22)).mul(ao);
  const specR = uLightColor.mul(vec3(0.28, 0.25, 0.22)).mul(lobeR).mul(mix(0.32, 0.06, isLash)).mul(smoothstep(-0.2, 0.55, rawNdl)).mul(ao);
  const specTRT = uLightColor.mul(baseCol.mul(1.45).add(vec3(0.055, 0.036, 0.020))).mul(lobeTRT).mul(0.52).mul(smoothstep(-0.2, 0.55, rawNdl)).mul(ao);
  const transTT = uLightColor.mul(baseCol.mul(vec3(1.4, 0.85, 0.48)).add(vec3(0.030, 0.015, 0.008))).mul(lobeTT).mul(smoothstep(0.18, 0.88, vT)).mul(selfShadow);
  const envSheen = baseCol.mul(vec3(0.46, 0.48, 0.54)).mul(float(0.26).add(max(macroN.y, float(0.0)).mul(0.28))).mul(ao);
  const strandColor = clamp(diffuse.add(specR).add(specTRT).add(transTT).add(envSheen), vec3(0.0), vec3(0.95));

  const crossProfile = float(1.0).sub(abs(vSide).mul(0.30));
  const tipFade = select(isLash.greaterThan(0.5), float(1.0).sub(smoothstep(0.80, 1.0, vT)), float(1.0).sub(smoothstep(0.44, 1.0, vT)));
  const alphaVal = vCov.mul(crossProfile).mul(tipFade).mul(mix(1.0, 0.68, isBaby));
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
