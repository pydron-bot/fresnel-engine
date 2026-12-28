/**
 * Individual fine hair strands, eyebrows, and curved eyelashes growing directly from the
 * woman's deformed skin surface (`headMesh.ts`) — NO painted hairline smudge, NO painted
 * brow strokes, NO blocky tube locks on High/Ultra.
 *
 * Adapted from EddizEge/nobody (`src/kil/kil.wgsl`) dual-lobe hair scattering concept
 * (Chiang et al. 2016 R / TT / TRT shading).
 * Copyright (c) 2026 Ediz Ege Mercan (MIT License; see LICENSE-nobody.txt).
 *
 * Tier scaling:
 *   - `phone` (or WebGL 2): 1 merged draw of alpha-tested curved hair cards + brows/lashes (~2,500 tris!)
 *   - `high`: ~24,000 individual scalp hairs + ~1,500 brow hairs + ~480 curved eyelashes (1 draw!)
 *   - `ultra`: 50,000–100,000 individual scalp hairs (default 72,000) in 1 instanced GPU draw!
 */
import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, clamp, cross, dot, exp, float, fract, max, mix,
  modelWorldMatrix, normalize, positionWorld, pow, select, sin, smoothstep, texture, uniform,
  varying, vec2, vec3, vec4,
} from 'three/tsl';
import type { EyeSocketInfo, HeadSurfaceData } from './headMesh';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export type HairTier = 'phone' | 'high' | 'ultra';

export interface FineHairOptions {
  readonly tier: HairTier;
  /** Override Ultra scalp hair count (`50000..100000`, default `72000`). */
  readonly ultraScalpCount?: number;
  readonly hairHex?: THREE.ColorRepresentation;
  readonly lightDir?: THREE.Vector3;
  readonly lightColor?: THREE.ColorRepresentation;
  /** Set `true` for the Meta MHR LOD 1 head (longer behind-shoulder style, MHR cranium center). */
  readonly mhrMode?: boolean;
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

/**
 * Natural feminine hairline height (in normalized skull height `y / 0.118`) as a function of
 * azimuth angle in degrees (`0` = center forehead, `±50` = temple dip, `±90` = ear, `180` = nape).
 */
function hairlineBaseAt(azDegAbs: number, jitter: number, mhr = false): number {
  let h = 0;
  if (mhr) {
    // Flattering natural feminine hairline (~50-56 mm above eyes, curving softly around temples & nape).
    if (azDegAbs < 52) {
      const t = smooth(0, 52, azDegAbs);
      const peak = Math.exp(-((azDegAbs / 18) ** 2)) * 0.028;
      h = lerp(0.49, 0.36, t) - peak;
    } else if (azDegAbs < 86) {
      const t = smooth(52, 86, azDegAbs);
      h = lerp(0.36, 0.04, t);
    } else if (azDegAbs < 120) {
      const t = Math.sin(((azDegAbs - 86) / 34) * Math.PI);
      h = lerp(0.04, -0.32, smooth(86, 120, azDegAbs)) + t * 0.22;
    } else {
      const t = smooth(120, 180, azDegAbs);
      h = lerp(-0.32, -0.50, t);
    }
    return h + jitter;
  }
  if (azDegAbs < 48) {
    const t = smooth(0, 48, azDegAbs);
    const peak = Math.exp(-((azDegAbs / 14) ** 2)) * 0.036;
    h = lerp(0.57, 0.455, t) - peak;
  } else if (azDegAbs < 84) {
    const t = smooth(48, 84, azDegAbs);
    h = lerp(0.455, 0.04, t);
  } else if (azDegAbs < 118) {
    const t = Math.sin(((azDegAbs - 84) / 34) * Math.PI);
    h = lerp(0.04, -0.34, smooth(84, 118, azDegAbs)) + t * 0.24;
  } else {
    const t = smooth(118, 180, azDegAbs);
    h = lerp(-0.34, -0.52, t);
  }
  return h + jitter;
}

/**
 * Geodesic scalp-hugging guide builder: walks outside the real skull surface (`head.sampleRadius`)
 * from root → crown sweep → framing cheek curve → shoulder drape, so ZERO crown strands ever
 * clip inside the skull and the natural center-off parting is drawn cleanly by real hairs!
 */
function buildGuideCurve(
  head: HeadSurfaceData,
  rootPos: THREE.Vector3,
  azRad: number,
  partX: number,
  len: number,
  wavePhase: number,
  mhr = false,
): [THREE.Vector3, THREE.Vector3, THREE.Vector3] {
  const origin = mhr ? MHR_SKULL_ORIGIN : SKULL_ORIGIN;
  const side = rootPos.x >= partX ? 1 : -1;
  const azAbs = Math.abs(azRad);
  const frontFactor = smooth(1.6, 0.3, azAbs);

  // Project a point radially OUTSIDE the exact head surface (`rSkull + pad`).
  const pushOutside = (p: THREE.Vector3, pad: number): void => {
    const dx = p.x - origin.x;
    const dy = p.y - origin.y;
    const dz = p.z - origin.z;
    const dist = Math.hypot(dx, dy, dz) || 1e-4;
    const dir = new THREE.Vector3(dx / dist, dy / dist, dz / dist);
    const rSkull = head.sampleRadius(dir);
    if (dist < rSkull + pad) {
      const k = rSkull + pad;
      p.set(origin.x + dir.x * k, origin.y + dir.y * k, origin.z + dir.z * k);
    }
  };

  if (mhr) {
    // True convex-hull-safe Bezier crown wrap: on a sphere of radius R, Bezier control points
    // sit at `r = R / cos(theta/2)` so EVERY point B(t) stays strictly OUTSIDE the skull skin
    // with silky rounded oval silhouette (ZERO scalp poke-through, ZERO flat shelf, ZERO spikes!).
    const rVec = rootPos.clone().sub(origin);
    const rLen = rVec.length() || 0.088;
    const nRoot = rVec.divideScalar(rLen);
    const distFromPart = Math.abs(rootPos.x - partX);
    const outSide = side * lerp(0.10, 0.62, smooth(0.0, 0.068, distFromPart));
    const flowDir = new THREE.Vector3(
      outSide,
      -0.20 - 0.34 * smooth(0.07, -0.02, rootPos.y),
      -lerp(0.68, 0.94, frontFactor),
    ).normalize();
    flowDir.addScaledVector(nRoot, -flowDir.dot(nRoot));
    if (flowDir.lengthSq() < 1e-4) flowDir.set(side * 0.45, -0.25, -0.86).normalize();
    flowDir.normalize();

    const maxY = origin.y + 0.094;
    const arcPt = (ang: number, pad: number): THREE.Vector3 => {
      const dir = nRoot.clone().multiplyScalar(Math.cos(ang)).addScaledVector(flowDir, Math.sin(ang)).normalize();
      const baseR = Math.min(0.104, Math.max(rLen, head.sampleRadius(dir)));
      // Smooth convex-hull lift across the cranium with zero cat-ear peak.
      const sagFix = 1.0 / Math.max(0.94, Math.cos(ang * 0.48));
      const p = origin.clone().addScaledVector(dir, baseR * sagFix + pad);
      if (p.y > maxY) p.y = maxY;
      return p;
    };

    const crownPad = lerp(0.0034, 0.0058, smooth(0.02, 0.095, rootPos.y));
    const c1 = arcPt(lerp(0.28, 0.44, frontFactor), crownPad);
    c1.y = Math.min(c1.y, rootPos.y + 0.0028, maxY);
    const q2 = arcPt(lerp(0.64, 0.88, frontFactor), 0.0078);

    const waveX = Math.sin(wavePhase) * 0.006;
    const waveZ = Math.cos(wavePhase * 0.9) * 0.006;
    const c2 = new THREE.Vector3(
      q2.x + side * lerp(0.002, 0.006, frontFactor) + waveX,
      Math.min(q2.y - 0.032, rootPos.y - len * 0.42),
      Math.min(q2.z - 0.012 * frontFactor + waveZ, azAbs < 1.55 ? 0.006 : q2.z),
    );
    // Softly clear ear without flaring wide into a triangle.
    if (c2.y > -0.10 && c2.y < 0.03 && c2.z > -0.022) {
      const minX = 0.088;
      if (Math.abs(c2.x) < minX) c2.x = side * minX;
    }

    const backCurve = smooth(0.0, 0.095, Math.abs(c2.x));
    const layerLen = len * lerp(1.00, 0.78, backCurve);
    const tipX = c2.x * lerp(0.84, 0.96, Math.sin(wavePhase * 0.7) * 0.5 + 0.5) + Math.sin(wavePhase + 1.9) * 0.008;
    const tipY = Math.max(-0.212, rootPos.y - layerLen);
    const tipZ = Math.min(c2.z - 0.022, -0.056) + Math.cos(wavePhase * 1.4) * 0.009;
    const c3 = new THREE.Vector3(tipX, tipY, tipZ);

    // Gentle clearance pass over curve interior (keeps strands off skin without spiking upward!).
    const tmpP = new THREE.Vector3();
    const tmpD = new THREE.Vector3();
    for (const ct of [0.14, 0.26, 0.38, 0.50]) {
      const omt = 1 - ct;
      const w0 = omt * omt * omt, w1 = 3 * omt * omt * ct, w2 = 3 * omt * ct * ct, w3 = ct * ct * ct;
      tmpP.set(
        rootPos.x * w0 + c1.x * w1 + c2.x * w2 + c3.x * w3,
        rootPos.y * w0 + c1.y * w1 + c2.y * w2 + c3.y * w3,
        rootPos.z * w0 + c1.z * w1 + c2.z * w2 + c3.z * w3,
      );
      if (tmpP.y < -0.06) continue;
      tmpD.copy(tmpP).sub(origin);
      const dist = tmpD.length();
      if (dist < 1e-4) continue;
      tmpD.divideScalar(dist);
      const minR = head.sampleRadius(tmpD) + 0.0028;
      if (dist < minR) {
        const push = (minR - dist) * 0.85;
        if (ct <= 0.38) c1.addScaledVector(tmpD, push);
        if (ct >= 0.22) c2.addScaledVector(tmpD, push * 0.65);
        c1.y = Math.min(c1.y, maxY);
      }
    }
    return [c1, c2, c3];
  }

  // Smooth crown sweep away from the parting line, softly rounded oval silhouette (zero boxy corners!).
  const distFromPart = Math.abs(rootPos.x - partX);
  const lateralPull = lerp(0.022, 0.010, smooth(0.0, 0.075, distFromPart)) * side;
  const backDrift = frontFactor * 0.024;

  // Control 1: gentle rounded lift hugging the natural skull curvature.
  const crownBoost = smooth(0.02, 0.115, rootPos.y);
  const c1 = new THREE.Vector3(
    rootPos.x + lateralPull,
    rootPos.y + lerp(-0.010, 0.006, crownBoost),
    rootPos.z - backDrift * 0.52,
  );
  pushOutside(c1, lerp(0.004, 0.009, crownBoost));

  // Control 2: drape gracefully down beside temples/ears (`±0.095 m`).
  const c2 = new THREE.Vector3(
    rootPos.x + side * lerp(0.015, 0.028, frontFactor * smooth(0.0, 0.06, distFromPart)) + Math.sin(wavePhase) * 0.005,
    rootPos.y - len * 0.42,
    c1.z - backDrift * 0.70 - (1 - frontFactor) * 0.010,
  );
  if (c2.z > 0.018 && c2.y < 0.072 && c2.y > -0.105 && Math.abs(c2.x) < 0.075) {
    c2.x = side * Math.max(Math.abs(c2.x), 0.080 + (0.072 - c2.y) * 0.04);
    c2.z -= 0.020;
  }
  if (c2.y > -0.095) pushOutside(c2, 0.008);
  if (Math.abs(c2.x) > 0.102) c2.x = Math.sign(c2.x) * 0.102;

  // Control 3: layered soft ends tucking gently inward toward neck/shoulders.
  const tipX = c2.x * 0.91 + Math.sin(wavePhase + 2.0) * 0.007;
  const tipY = rootPos.y - len * 0.94;
  let tipZ = c2.z + (frontFactor > 0.5 ? 0.012 : -0.014) + Math.cos(wavePhase * 1.4) * 0.006;
  const rNeck = Math.hypot(tipX, tipZ + 0.012);
  if (tipY < -0.10 && rNeck < 0.074) {
    const push = 0.076 / Math.max(rNeck, 0.001);
    tipZ = (tipZ + 0.012) * push - 0.012;
  }
  const c3 = new THREE.Vector3(tipX, tipY, tipZ);

  // Gentle exact Bezier clearance over the convex skull dome (zero popping corners!).
  const tmpP = new THREE.Vector3();
  const tmpD = new THREE.Vector3();
  const checkTs = [0.16, 0.30, 0.44, 0.58];
  for (let pass = 0; pass < 3; pass++) {
    for (const t of checkTs) {
      const omt = 1 - t;
      const w0 = omt * omt * omt, w1 = 3 * omt * omt * t, w2 = 3 * omt * t * t, w3 = t * t * t;
      tmpP.set(
        rootPos.x * w0 + c1.x * w1 + c2.x * w2 + c3.x * w3,
        rootPos.y * w0 + c1.y * w1 + c2.y * w2 + c3.y * w3,
        rootPos.z * w0 + c1.z * w1 + c2.z * w2 + c3.z * w3,
      );
      if (tmpP.y < -0.085) continue;
      tmpD.copy(tmpP).sub(SKULL_ORIGIN);
      const dist = tmpD.length();
      if (dist < 1e-4) continue;
      tmpD.divideScalar(dist);
      const minR = head.sampleRadius(tmpD) + 0.0042;
      if (dist < minR) {
        const deficit = (minR - dist) * 1.12;
        if (t <= 0.46) c1.addScaledVector(tmpD, deficit * (1.05 - t * 0.6));
        if (t >= 0.28) c2.addScaledVector(tmpD, deficit * (0.45 + t * 0.45));
      }
    }
  }
  return [c1, c2, c3];
}

interface PackedStrands {
  readonly p0: Float32Array;
  readonly p1: Float32Array;
  readonly p2: Float32Array;
  readonly p3: Float32Array;
  readonly meta: Float32Array;
  readonly count: number;
}

function buildScalpStrands(head: HeadSurfaceData, count: number, seed = 1337, mhr = false): PackedStrands {
  const origin = mhr ? MHR_SKULL_ORIGIN : SKULL_ORIGIN;
  const rng = makeRng(seed);
  const p0 = new Float32Array(count * 3);
  const p1 = new Float32Array(count * 3);
  const p2 = new Float32Array(count * 3);
  const p3 = new Float32Array(count * 3);
  const meta = new Float32Array(count * 4);
  const partX = mhr ? 0.008 : 0.010; // gentle slightly-off-center feminine parting

  // Precompute 180 guide curves packed into flat arrays for zero GC overhead at 100k hairs.
  const G = 180;
  const gRoot = new Float32Array(G * 3);
  const gC1 = new Float32Array(G * 3);
  const gC2 = new Float32Array(G * 3);
  const gC3 = new Float32Array(G * 3);
  const gSide = new Int8Array(G);
  const tmpDir = new THREE.Vector3();

  for (let i = 0; i < G; i++) {
    // Even Fibonacci spiral coverage across full scalp + crown!
    const az = ((i * 2.3999632) % (Math.PI * 2)) - Math.PI;
    const azDeg = Math.abs(az) * (180 / Math.PI);
    const minH = hairlineBaseAt(azDeg, 0.0, mhr);
    const frac = (i + 0.5) / G;
    const v = lerp(minH + 0.015, 0.996, frac ** 0.65);
    const el = Math.asin(Math.max(-0.98, Math.min(0.996, v)));
    tmpDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    const root = head.snapToSkin(tmpDir);
    const len = mhr
      ? lerp(0.28, 0.40, smooth(0.15, 1.0, v)) * (0.86 + 0.24 * rng())
      : lerp(0.18, 0.27, smooth(0.3, 1.0, v)) * (0.90 + 0.20 * rng());
    const [c1, c2, c3] = buildGuideCurve(head, root, az, partX, len, rng() * Math.PI * 2, mhr);
    gRoot[i * 3] = root.x; gRoot[i * 3 + 1] = root.y; gRoot[i * 3 + 2] = root.z;
    gC1[i * 3] = c1.x; gC1[i * 3 + 1] = c1.y; gC1[i * 3 + 2] = c1.z;
    gC2[i * 3] = c2.x; gC2[i * 3 + 1] = c2.y; gC2[i * 3 + 2] = c2.z;
    gC3[i * 3] = c3.x; gC3[i * 3 + 1] = c3.y; gC3[i * 3 + 2] = c3.z;
    gSide[i] = root.x >= partX ? 1 : -1;
  }

  let out = 0;
  let attempts = 0;
  const maxAttempts = count * 4;
  const root = new THREE.Vector3();
  const outNorm = new THREE.Vector3();
  const tangentSide = new THREE.Vector3();

  // Slightly thicker strand radius on High (`24k`) so crown has zero bald gaps, finer on Ultra (`72k..100k`).
  const thickBoost = count < 35000 ? 2.6 : count < 65000 ? 1.65 : 1.35;

  while (out < count && attempts < maxAttempts) {
    attempts++;
    const az = (rng() * 2 - 1) * Math.PI;
    const azDeg = Math.abs(az) * (180 / Math.PI);
    const lineJitter = Math.sin(az * 7.3) * 0.014 + Math.sin(az * 19.1 + 1.2) * 0.007 + Math.sin(az * 37.0) * 0.004;
    const minH = hairlineBaseAt(azDeg, lineJitter, mhr);
    const transBand = 0.090;
    // Area-uniform upper-cap sampling (prevents polar hole or sparse crown on `v -> 1`!).
    const v = mhr ? lerp(minH - transBand * 0.38, 1.0, rng() ** 0.92) : lerp(minH - transBand * 0.42, 0.999, rng() ** 0.72);
    if (v > 0.9999 || v < -0.60) continue;
    const edgeDist = (v - minH) / transBand;
    const keepProb = smooth(-0.36, 0.85, edgeDist);
    if (rng() > keepProb) continue;

    const el = Math.asin(Math.max(-0.98, Math.min(0.999, v)));
    tmpDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    head.snapToSkin(tmpDir, root);

    // Whisper-thin natural parting groove (`0.5 mm`, NOT a wide bald runway!).
    if (root.y > (mhr ? 0.056 : 0.062) && root.z > -0.04 && Math.abs(root.x - partX) < (mhr ? 0.0006 : 0.0018) && rng() < (mhr ? 0.32 : 0.62)) continue;

    outNorm.copy(root).sub(origin).normalize();
    const rx = root.x + outNorm.x * 0.0002;
    const ry = root.y + outNorm.y * 0.0002;
    const rz = root.z + outNorm.z * 0.0002;
    const side = rx >= partX ? 1 : -1;

    const isBaby = edgeDist < 0.58 && azDeg < 88 && rng() < (0.82 - edgeDist * 0.65);
    if (isBaby) {
      const len = lerp(0.015, 0.036, rng());
      tangentSide.set(side * 0.90, -0.18 + (rng() - 0.5) * 0.25, -0.38).normalize();
      tangentSide.addScaledVector(outNorm, -tangentSide.dot(outNorm)).normalize();
      const o3 = out * 3, o4 = out * 4;
      p0[o3] = rx; p0[o3 + 1] = ry; p0[o3 + 2] = rz;
      p1[o3] = rx + tangentSide.x * len * 0.34 + outNorm.x * 0.0016;
      p1[o3 + 1] = ry + tangentSide.y * len * 0.34 + outNorm.y * 0.0016;
      p1[o3 + 2] = rz + tangentSide.z * len * 0.34 + outNorm.z * 0.0016;
      p2[o3] = rx + tangentSide.x * len * 0.68 + outNorm.x * 0.0019 + side * 0.002;
      p2[o3 + 1] = ry + tangentSide.y * len * 0.68 + outNorm.y * 0.0019 - len * 0.14;
      p2[o3 + 2] = rz + tangentSide.z * len * 0.68 + outNorm.z * 0.0019 - 0.003;
      p3[o3] = rx + tangentSide.x * len + outNorm.x * 0.0018 + side * 0.003;
      p3[o3 + 1] = ry + tangentSide.y * len + outNorm.y * 0.0018 - len * 0.28;
      p3[o3 + 2] = rz + tangentSide.z * len + outNorm.z * 0.0018 - 0.004;
      meta[o4] = lerp(0.048, 0.068, rng());
      meta[o4 + 1] = lerp(0.72, 1.05, rng());
      meta[o4 + 2] = rng();
      meta[o4 + 3] = 1;
      out++;
      continue;
    }

    // Match closest guide (keep side separation narrow so zero crown bald seam ever forms!).
    let bestG = 0;
    let bestD = Infinity;
    for (let g = 0; g < G; g++) {
      if (gSide[g] !== side && Math.abs(rx - partX) < (mhr ? 0.012 : 0.045)) continue;
      const dx = gRoot[g * 3] - rx;
      const dy = gRoot[g * 3 + 1] - ry;
      const dz = gRoot[g * 3 + 2] - rz;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < bestD) { bestD = d2; bestG = g; }
    }

    const flyaway = rng() < 0.08;
    const spread = flyaway ? 0.012 : 0.0046;
    const ox = (rng() - 0.5) * 2 * spread;
    const oy = (rng() - 0.5) * spread;
    const oz = (rng() - 0.5) * 2 * spread;
    const gi = bestG * 3;
    const drx = rx - gRoot[gi], dry = ry - gRoot[gi + 1], drz = rz - gRoot[gi + 2];

    // On MHR, compute each strand's own smooth rounded control points to eliminate cross-guide kinks/fins!
    let c1x: number, c1y: number, c1z: number, c2x: number, c2y: number, c2z: number, c3x: number, c3y: number, c3z: number;
    if (mhr) {
      const lenOwn = lerp(0.24, 0.34, smooth(0.15, 0.95, v)) * (0.86 + 0.24 * rng());
      const [oc1, oc2, oc3] = buildGuideCurve(head, root, az, partX, lenOwn, rng() * Math.PI * 2, true);
      c1x = oc1.x + ox * 0.25; c1y = oc1.y + oy * 0.15; c1z = oc1.z + oz * 0.25;
      c2x = oc2.x + ox * 0.7; c2y = oc2.y + oy * 0.5; c2z = oc2.z + oz * 0.7;
      c3x = oc3.x + ox * 1.2; c3y = oc3.y + oy * 0.8 + (rng() - 0.5) * 0.06; c3z = oc3.z + oz * 1.2;
      // Clamp tips gently behind the shoulders above bust cutline!
      if (c3y < -0.215) c3y = -0.215;
    } else {
      const coh1 = flyaway ? 0.46 : 0.74;
      const coh2 = flyaway ? 0.28 : 0.56;
      const coh3 = flyaway ? 0.12 : 0.38;
      c1x = gC1[gi] + drx * coh1 + ox * 0.4;
      c1y = gC1[gi + 1] + dry * coh1 + oy * 0.4;
      c1z = gC1[gi + 2] + drz * coh1 + oz * 0.4;
      c2x = gC2[gi] + drx * coh2 + ox * 0.85;
      c2y = gC2[gi + 1] + dry * coh2 + oy * 0.8;
      c2z = gC2[gi + 2] + drz * coh2 + oz * 0.85;
      c3x = gC3[gi] + drx * coh3 + ox * 1.4;
      c3y = gC3[gi + 1] + dry * coh3 + oy * 1.2 + (rng() - 0.5) * 0.055;
      c3z = gC3[gi + 2] + drz * coh3 + oz * 1.4;
    }

    // Enforce gentle Bezier skull clearance only where strand dives beneath skin (no upward spikes!).
    for (let pass = 0; pass < (mhr ? 1 : 2); pass++) {
      for (const ct of [0.28, 0.46]) {
        const omt = 1 - ct;
        const w0 = omt * omt * omt, w1 = 3 * omt * omt * ct, w2 = 3 * omt * ct * ct, w3 = ct * ct * ct;
        const mx = rx * w0 + c1x * w1 + c2x * w2 + c3x * w3 - origin.x;
        const my = ry * w0 + c1y * w1 + c2y * w2 + c3y * w3 - origin.y;
        const mz = rz * w0 + c1z * w1 + c2z * w2 + c3z * w3 - origin.z;
        if (my < -0.095) continue;
        const dLen = Math.hypot(mx, my, mz) || 1e-4;
        tmpDir.set(mx / dLen, my / dLen, mz / dLen);
        const minR = head.sampleRadius(tmpDir) + (mhr ? 0.0028 : 0.0042);
        if (dLen < minR) {
          const def = (minR - dLen) * 0.92;
          c1x += tmpDir.x * def; c1y += tmpDir.y * def; c1z += tmpDir.z * def;
          c2x += tmpDir.x * def * 0.45; c2y += tmpDir.y * def * 0.45; c2z += tmpDir.z * def * 0.45;
        }
      }
    }

    const o3 = out * 3, o4 = out * 4;
    p0[o3] = rx; p0[o3 + 1] = ry; p0[o3 + 2] = rz;
    p1[o3] = c1x; p1[o3 + 1] = c1y; p1[o3 + 2] = c1z;
    p2[o3] = c2x; p2[o3 + 1] = c2y; p2[o3 + 2] = c2z;
    p3[o3] = c3x; p3[o3 + 1] = c3y; p3[o3 + 2] = c3z;
    meta[o4] = lerp(0.088, 0.132, rng()) * thickBoost;
    meta[o4 + 1] = lerp(0.65, 1.18, rng());
    meta[o4 + 2] = rng();
    meta[o4 + 3] = 0;
    out++;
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

/** Generate individual tapered brow hairs snapped onto the actual rendered subdivided skin mesh! */
function buildBrowStrands(head: HeadSurfaceData, perBrow: number, seed = 4099): PackedStrands {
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
      const t = rng() ** 0.86;
      const center = curve.getPoint(t);
      const tangent = curve.getTangent(t).normalize();
      if (side < 0) tangent.negate(); // inner -> outer
      const halfH = lerp(0.0038, 0.0012, smooth(0.22, 1.0, t)) * (1 + 0.16 * Math.sin(t * Math.PI));
      const vOff = rng() * 2 - 1;
      if (Math.abs(vOff) > 0.72 && rng() < 0.42) continue;

      const probeO = new THREE.Vector3(center.x, center.y + vOff * halfH, 0.16);
      const probeD = new THREE.Vector3(-side * 0.08, 0, -1).normalize();
      const surfN = new THREE.Vector3(0, 0, 1);
      const hit = rayBrow(probeO.x, probeO.y, probeO.z, probeD.x, probeD.y, probeD.z, surfN);
      const root = hit > 0 ? probeO.addScaledVector(probeD, hit) : center.clone().add(new THREE.Vector3(0, vOff * halfH, 0));
      root.addScaledVector(surfN, 0.00028);

      const upwardBias = lerp(0.45, -0.18, smooth(0.0, 0.85, t)) - vOff * 0.28;
      const flowDir = tangent.clone().add(new THREE.Vector3(0, upwardBias, 0.08)).normalize();
      const len = lerp(0.0068, 0.0038, smooth(0.35, 1.0, t)) * (0.76 + 0.44 * rng());
      const c1 = root.clone().addScaledVector(flowDir, len * 0.35).addScaledVector(surfN, 0.00065);
      const c2 = root.clone().addScaledVector(flowDir, len * 0.72).addScaledVector(surfN, 0.00085);
      const c3 = root.clone().addScaledVector(flowDir, len).addScaledVector(surfN, 0.00065);

      const o3 = out * 3, o4 = out * 4;
      p0[o3] = root.x; p0[o3 + 1] = root.y; p0[o3 + 2] = root.z;
      p1[o3] = c1.x; p1[o3 + 1] = c1.y; p1[o3 + 2] = c1.z;
      p2[o3] = c2.x; p2[o3 + 1] = c2.y; p2[o3 + 2] = c2.z;
      p3[o3] = c3.x; p3[o3 + 1] = c3.y; p3[o3 + 2] = c3.z;
      meta[o4] = lerp(0.068, 0.105, rng());
      meta[o4 + 1] = lerp(0.46, 0.80, rng()) * lerp(0.72, 1.0, smooth(0.0, 0.25, t)); // softer tapered inner brow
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
function buildEyelashStrands(leftEye: EyeSocketInfo, rightEye: EyeSocketInfo, upperPerEye = 165, lowerPerEye = 80, seed = 7907): PackedStrands {
  const rng = makeRng(seed);
  const total = (upperPerEye + lowerPerEye) * 2;
  const p0 = new Float32Array(total * 3);
  const p1 = new Float32Array(total * 3);
  const p2 = new Float32Array(total * 3);
  const p3 = new Float32Array(total * 3);
  const meta = new Float32Array(total * 4);
  let out = 0;

  for (const sock of [leftEye, rightEye]) {
    const addLid = (pts: THREE.Vector3[], count: number, isUpper: boolean): void => {
      if (pts.length < 3) return;
      const curve = new THREE.CatmullRomCurve3(pts);
      for (let i = 0; i < count; i++) {
        // Subtle natural tuft clumping so lashes aren't uniform comb teeth.
        const rawT = (i + 0.15 + rng() * 0.7) / count;
        const clump = Math.sin(rawT * 38.0) * 0.008;
        const t = clamp01(rawT + clump);
        if (t > 0.98 || t < 0.03) continue;
        const root = curve.getPoint(t);
        const splay = (t - 0.30) * sock.side * 0.50;
        const len = isUpper
          ? lerp(0.0046, 0.0102, smooth(0.06, 0.80, t) * (1 - 0.25 * smooth(0.88, 1.0, t))) * (0.78 + 0.42 * rng())
          : lerp(0.0016, 0.0033, smooth(0.14, 0.76, t)) * (0.72 + 0.42 * rng());

        const outZ = isUpper ? 0.88 : 0.72;
        const lift1 = isUpper ? -0.06 : -0.45;
        const lift2 = isUpper ? 0.44 + (rng() - 0.5) * 0.16 : -0.68;
        const lift3 = isUpper ? 0.92 + (rng() - 0.5) * 0.18 : -0.58;
        const sideX = splay + Math.sin(rawT * 38.0) * 0.06 + (rng() - 0.5) * 0.12;
        const d1 = new THREE.Vector3(sideX * 0.4, lift1, outZ).normalize();
        const d2 = new THREE.Vector3(sideX * 0.75, lift2, outZ * 0.88).normalize();
        const d3 = new THREE.Vector3(sideX, lift3, outZ * 0.42).normalize();

        root.y += isUpper ? (rng() - 0.4) * 0.0005 : -(rng() * 0.0004);
        root.z -= 0.00005;
        const c1 = root.clone().addScaledVector(d1, len * 0.36);
        const c2 = c1.clone().addScaledVector(d2, len * 0.38);
        const c3 = c2.clone().addScaledVector(d3, len * 0.34);

        const o3 = out * 3, o4 = out * 4;
        p0[o3] = root.x; p0[o3 + 1] = root.y; p0[o3 + 2] = root.z;
        p1[o3] = c1.x; p1[o3 + 1] = c1.y; p1[o3 + 2] = c1.z;
        p2[o3] = c2.x; p2[o3 + 1] = c2.y; p2[o3 + 2] = c2.z;
        p3[o3] = c3.x; p3[o3 + 1] = c3.y; p3[o3 + 2] = c3.z;
        meta[o4] = isUpper ? lerp(0.088, 0.130, rng()) : lerp(0.044, 0.068, rng());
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

  const uHairColor: N = uniform(new THREE.Color(opts.hairHex ?? 0x1a110b));
  const uLightDir: N = uniform((opts.lightDir ?? new THREE.Vector3(-0.55, 0.45, 0.7)).clone().normalize());
  const uLightColor: N = uniform(new THREE.Color(opts.lightColor ?? 0xfff5e8));
  const uPixelScale: N = uniform(0.0012);

  if (opts.tier === 'phone') {
    const mhr = Boolean(opts.mhrMode);
    const origin = mhr ? MHR_SKULL_ORIGIN : SKULL_ORIGIN;
    const cardTex = makeHairCardTexture();
    const mat = new THREE.MeshStandardNodeMaterial();
    mat.name = 'face-close-hair-cards';
    const uvAttr: N = attribute('uv', 'vec2');
    const alpha = texture(cardTex, uvAttr).a;
    mat.colorNode = vec4(uHairColor.mul(mix(0.60, 1.15, uvAttr.y)), 1.0);
    mat.opacityNode = alpha;
    mat.alphaTest = 0.20;
    mat.roughnessNode = float(0.58);
    mat.side = THREE.DoubleSide;

    // Merge all 150 curved hair cards into ONE single draw call (Phone stays << 165 draws!).
    const pos: number[] = [];
    const uvs: number[] = [];
    const idx: number[] = [];
    const rng = makeRng(881);
    const partX = mhr ? 0.008 : 0.010;
    const tmpDir = new THREE.Vector3();
    let tris = 0;

    const cardCount = 190;
    const segs = 7;
    for (let i = 0; i < cardCount; i++) {
      const az = ((i * 2.3999632) % (Math.PI * 2)) - Math.PI;
      const azDeg = Math.abs(az) * (180 / Math.PI);
      const minH = hairlineBaseAt(azDeg, 0.0, mhr);
      const v = lerp(minH, 0.998, (i / cardCount) ** 0.90);
      const el = Math.asin(Math.max(-0.98, Math.min(0.995, v)));
      tmpDir.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
      const root = head.snapToSkin(tmpDir);
      const [c1, c2, c3] = buildGuideCurve(head, root, az, partX, mhr ? lerp(0.28, 0.39, rng()) : lerp(0.18, 0.26, rng()), rng() * 6.28, mhr);
      const curve = new THREE.CubicBezierCurve3(root, c1, c2, c3);
      const baseV = pos.length / 3;
      for (let s = 0; s <= segs; s++) {
        const t = s / segs;
        const p = curve.getPoint(t);
        const tan = curve.getTangent(t).normalize();
        const out = p.clone().sub(origin).normalize();
        const right = new THREE.Vector3().crossVectors(tan, out).normalize();
        const w = lerp(0.022, 0.032, Math.sin(t * Math.PI)) * (1 - 0.36 * t);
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
    cardsMesh.name = 'hair-cards-merged';
    cardsMesh.castShadow = true;
    group.add(cardsMesh);

    const brows = buildBrowStrands(head, 200);
    for (let i = 0; i < brows.count; i++) brows.meta[i * 4] *= 2.35; // crisp brows at phone 390px resolution
    const lashes = buildEyelashStrands(head.leftEye, head.rightEye, 58, 28);
    const phoneFine = concatStrands([brows, lashes]);
    const fineMesh = makeStrandMesh(phoneFine, 2, uHairColor, uLightDir, uLightColor, uPixelScale, origin);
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
        mergedCardsGeo.dispose();
        mat.dispose();
        cardTex.dispose();
        fineMesh.dispose();
      },
    };
  }

  // High (24k) or Ultra (50k–100k, default 72k) individual strands in ONE draw!
  const scalpTarget = opts.tier === 'ultra'
    ? Math.max(50000, Math.min(100000, Math.round(opts.ultraScalpCount ?? 72000)))
    : 24000;
  const scalp = buildScalpStrands(head, scalpTarget, 1337, Boolean(opts.mhrMode));
  const brows = buildBrowStrands(head, opts.tier === 'ultra' ? 950 : 720);
  const lashes = buildEyelashStrands(head.leftEye, head.rightEye, opts.tier === 'ultra' ? 195 : 165, opts.tier === 'ultra' ? 92 : 78);

  const merged = concatStrands([scalp, brows, lashes]);
  const built = makeStrandMesh(merged, opts.tier === 'high' ? 5 : 4, uHairColor, uLightDir, uLightColor, uPixelScale, opts.mhrMode ? MHR_SKULL_ORIGIN : SKULL_ORIGIN);
  group.add(built.mesh);

  const vramBytes = merged.p0.byteLength + merged.p1.byteLength + merged.p2.byteLength + merged.p3.byteLength + merged.meta.byteLength;

  return {
    group,
    scalpCount: scalp.count,
    browCount: brows.count,
    lashCount: lashes.count,
    totalTriangles: built.tris,
    vramBytes,
    setHairColor(hex) { uHairColor.value.set(hex); },
    setLight(dir, color) { uLightDir.value.copy(dir).normalize(); uLightColor.value.set(color); },
    setPixelScale(fovRad, vh) { uPixelScale.value = (2 * Math.tan(fovRad * 0.5)) / Math.max(1, vh); },
    dispose() {
      built.dispose();
    },
  };
}

/**
 * Single instanced GPU draw evaluating cubic Bezier hair curves + camera-facing ribbon width
 * + subpixel coverage taper + calmed Chiang (2016) dual-lobe R/TT/TRT hair fiber shading!
 */
function makeStrandMesh(
  strands: PackedStrands,
  segments: number,
  uHairColor: N,
  uLightDir: N,
  uLightColor: N,
  uPixelScale: N,
  skullOrigin: THREE.Vector3,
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
  geo.instanceCount = strands.count;
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, -0.04, 0), 0.38);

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
  const centerLocal = p0.mul(w0).add(p1.mul(w1)).add(p2.mul(w2)).add(p3.mul(w3));

  const d0 = p1.sub(p0).mul(omt.mul(omt).mul(3.0));
  const d1 = p2.sub(p1).mul(omt.mul(t).mul(6.0));
  const d2 = p3.sub(p2).mul(t.mul(t).mul(3.0));
  const tanLocal = normalize(d0.add(d1).add(d2).add(vec3(0.0, -1e-4, 0.0)));

  const centerWorld = modelWorldMatrix.mul(vec4(centerLocal, 1.0)).xyz;
  const tanWorld = normalize(modelWorldMatrix.mul(vec4(tanLocal, 0.0)).xyz);
  const toCam = normalize(cameraPosition.sub(centerWorld));
  const rightWorld = normalize(cross(tanWorld, toCam).add(vec3(1e-4, 0.0, 0.0)));

  const dist = cameraPosition.sub(centerWorld).length();
  const minHalf = dist.mul(uPixelScale).mul(0.56);
  const tipTaper = float(1.0).sub(pow(t, 1.55)).mul(0.92).add(0.08);
  const physHalf = meta.x.mul(0.001).mul(tipTaper);
  const drawnHalf = max(physHalf, minHalf);
  const coverage = clamp(physHalf.div(max(drawnHalf, float(1e-6))).mul(1.75).mul(float(1.0).sub(smoothstep(0.76, 1.0, t).mul(0.45))), 0.22, 1.0);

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
  const vRootAO: N = varying(smoothstep(-0.02, 0.30, t).mul(0.45).add(0.55));
  const vOutDir: N = varying(normalize(centerLocal.sub(vec3(skullOrigin.x, skullOrigin.y, skullOrigin.z))));
  const vRadialDepth: N = varying(clamp(centerLocal.sub(vec3(skullOrigin.x, skullOrigin.y, skullOrigin.z)).length().sub(0.088).div(0.026), 0.0, 1.0));

  // Calmed Chiang (2016) dual-lobe scattering (rich silky brown-chestnut sheen, zero metallic white patch!).
  const T = normalize(vTanW);
  const V = normalize(cameraPosition.sub(positionWorld));
  const L = normalize(uLightDir);
  const H = normalize(L.add(V));
  const tdH = dot(T, H);
  const sinR = tdH.add(0.06);
  const sinTRT = tdH.sub(0.11);
  const lobeR = exp(sinR.mul(sinR).div(float(0.032)).negate());
  const lobeTRT = exp(sinTRT.mul(sinTRT).div(float(0.055)).negate());
  const lobeTT = pow(max(dot(V, L.negate()), float(0.0001)), 3.5).mul(0.38);

  const isLash = smoothstep(2.5, 2.9, vMeta.w);
  const isBaby = smoothstep(0.5, 0.9, vMeta.w).mul(float(1.0).sub(smoothstep(1.5, 1.9, vMeta.w)));
  const hueShift = mix(vec3(0.86, 0.78, 0.72), vec3(1.16, 1.02, 0.88), vMeta.z);
  const baseCol = uHairColor.mul(vMeta.y).mul(hueShift).mul(mix(float(1.0), float(0.42), isLash));

  const macroN = normalize(modelWorldMatrix.mul(vec4(vOutDir, 0.0)).xyz);
  const macroNdl = clamp(dot(macroN, L).mul(0.60).add(0.40), 0.16, 1.0);
  const depthAO = vRadialDepth.mul(0.32).add(0.68);
  const ao = vRootAO.mul(depthAO);
  const diffuse = baseCol.mul(macroNdl.mul(0.85).add(0.26)).mul(ao);
  const specR = uLightColor.mul(vec3(0.24, 0.22, 0.20)).mul(lobeR).mul(mix(0.24, 0.08, isLash)).mul(macroNdl).mul(ao);
  const specTRT = uLightColor.mul(baseCol.mul(1.25).add(vec3(0.04, 0.025, 0.015))).mul(lobeTRT).mul(0.45).mul(macroNdl).mul(ao);
  const transTT = uLightColor.mul(baseCol.mul(vec3(1.4, 0.85, 0.48)).add(vec3(0.03, 0.015, 0.008))).mul(lobeTT).mul(smoothstep(0.15, 0.85, vT)).mul(depthAO);
  const envSheen = baseCol.mul(vec3(0.34, 0.36, 0.40)).mul(float(0.22).add(max(macroN.y, float(0.0)).mul(0.24))).mul(ao);
  const strandColor = clamp(diffuse.add(specR).add(specTRT).add(transTT).add(envSheen), vec3(0.0), vec3(0.95));

  const crossProfile = float(1.0).sub(abs(vSide).mul(0.32));
  const tipFade = select(isLash.greaterThan(0.5), float(1.0).sub(smoothstep(0.82, 1.0, vT)), float(1.0).sub(smoothstep(0.68, 1.0, vT)));
  const alphaVal = vCov.mul(crossProfile).mul(tipFade).mul(mix(1.0, 0.72, isBaby));
  const ign = fract(sin(dot(positionWorld.xy.mul(912.3).add(positionWorld.z.mul(417.1)), vec2(12.9898, 78.233))).mul(43758.5453));

  const material = new THREE.MeshBasicNodeMaterial();
  material.name = 'face-close-hair-strands';
  material.positionNode = centerLocal.add(offsetLocal);
  material.colorNode = vec4(strandColor, 1.0);
  material.opacityNode = alphaVal.sub(ign.mul(0.12));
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
    dispose() {
      geo.dispose();
      material.dispose();
    },
  };
}
