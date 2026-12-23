/**
 * Hyper-realistic botanical tree & foliage engine with 4-tier LOD, 12×12 hemi-octahedral impostors,
 * procedural multi-order spline branching, arched 3D sprig cards, backlit SSS translucency,
 * 4-tier hierarchical wind, seasonal leaf drop, snow dusting, rain wetness, and understory ferns.
 *
 * All 4 LOD tiers (LOD0 Hero → LOD1 Mid → LOD2 Far Mesh → LOD3 12×12 Hemi-Octahedral Impostor)
 * share the same botanical skeleton so silhouettes match across complementary Bayer 4×4 cross-fades.
 */
import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, cameraViewMatrix, clamp, cos, cross, Discard, dot, float, Fn,
  length, log2, max, mix, normalLocal, normalWorldGeometry, normalize, positionGeometry, positionWorld,
  pow, screenCoordinate, select, sin, smoothstep, texture, uniform, uv, varyingProperty, vec2, vec3, vec4,
} from 'three/tsl';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { NO_DEPTH } from '../core/world';
import { hash2 } from '../core/tex';
import { fx } from '../core/shaderfx';
import { bayer4, hemiOctDecode } from './impostor';
import type { WindField } from './wind';
import type { Season } from './trees';
import type { HyperSpecies, HyperTextureLibrary } from './hyperTextures';

/** TSL node graphs mix many node types; typed loosely, checked by compiling on both backends. */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export const HYPER_SPECIES: readonly HyperSpecies[] = ['oak', 'birch', 'spruce', 'maple'] as const;

export type HyperDebugMode = 'off' | 'lod' | 'normals' | 'ao';

export interface HyperTreeLodWeights {
  /** Active tier weights (signed: positive = fading in / full, negative = fading out; paired Bayer complement). */
  w0: number;
  w1: number;
  w2: number;
  w3: number;
  /** Primary discrete tier (0..3). */
  tier: 0 | 1 | 2 | 3;
}

export interface HyperLodThresholds {
  t01: number;
  t12: number;
  t23: number;
}

/**
 * Pure CPU projected-area LOD selector with hysteresis & complementary Bayer cross-fade bands.
 * Returns signed weights for tiers 0..3: `w > 0` keeps `bayer < |w|`, `w < 0` keeps `bayer >= |w|`.
 */
export function selectTreeLod(
  proj: number,
  thresholds: HyperLodThresholds,
  lastTier: number,
  opts: { forceLod?: number; smoothBand?: number; impostors?: boolean } = {},
): HyperTreeLodWeights {
  const force = opts.forceLod ?? -1;
  if (force >= 0 && force <= 3) {
    return {
      w0: force === 0 ? 1 : 0,
      w1: force === 1 ? 1 : 0,
      w2: force === 2 ? 1 : 0,
      w3: force === 3 ? 1 : 0,
      tier: force as 0 | 1 | 2 | 3,
    };
  }

  const imp = opts.impostors ?? true;
  const band = Math.max(0, Math.min(0.35, opts.smoothBand ?? 0));
  const { t01, t12, t23 } = thresholds;

  if (band > 0) {
    const hi01 = t01 * (1 + band), lo01 = t01 * (1 - band);
    const hi12 = t12 * (1 + band), lo12 = t12 * (1 - band);
    const hi23 = t23 * (1 + band), lo23 = t23 * (1 - band);

    if (proj >= hi01) return { w0: 1, w1: 0, w2: 0, w3: 0, tier: 0 };
    if (proj > lo01) {
      const f = (proj - lo01) / Math.max(1e-7, hi01 - lo01);
      return { w0: f, w1: -f, w2: 0, w3: 0, tier: f >= 0.5 ? 0 : 1 };
    }
    if (proj >= hi12) return { w0: 0, w1: 1, w2: 0, w3: 0, tier: 1 };
    if (proj > lo12) {
      const f = (proj - lo12) / Math.max(1e-7, hi12 - lo12);
      return { w0: 0, w1: f, w2: -f, w3: 0, tier: f >= 0.5 ? 1 : 2 };
    }
    if (!imp || proj >= hi23) return { w0: 0, w1: 0, w2: 1, w3: 0, tier: 2 };
    if (proj > lo23) {
      const f = (proj - lo23) / Math.max(1e-7, hi23 - lo23);
      return { w0: 0, w1: 0, w2: f, w3: -f, tier: f >= 0.5 ? 2 : 3 };
    }
    return { w0: 0, w1: 0, w2: 0, w3: 1, tier: 3 };
  }

  // Discrete hysteresis selection when smooth dither cross-fade is disabled
  const h01 = lastTier === 0 ? t01 * 0.90 : t01 * 1.10;
  const h12 = lastTier <= 1 ? t12 * 0.90 : t12 * 1.10;
  const h23 = lastTier <= 2 ? t23 * 0.90 : t23 * 1.10;
  if (proj >= h01) return { w0: 1, w1: 0, w2: 0, w3: 0, tier: 0 };
  if (proj >= h12) return { w0: 0, w1: 1, w2: 0, w3: 0, tier: 1 };
  if (!imp || proj >= h23) return { w0: 0, w1: 0, w2: 1, w3: 0, tier: 2 };
  return { w0: 0, w1: 0, w2: 0, w3: 1, tier: 3 };
}

/** Deterministic PRNG for repeatable tree skeletons. */
function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Build a tapered organic curved branch tube along a sequence of 3D points with optional root buttress flare. */
function buildBranchTube(
  points: THREE.Vector3[],
  radii: number[],
  radialSegs: number,
  options: { buttress?: number; barkTwist?: number; vTile?: number; uTile?: number; capTip?: boolean } = {},
): THREE.BufferGeometry {
  const nPts = points.length;
  const buttress = options.buttress ?? 0;
  const twist = options.barkTwist ?? 0;
  const vTile = options.vTile ?? 1.0;
  const uTile = options.uTile ?? 1.0;

  const pos: number[] = [];
  const nrm: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];

  const tangent = new THREE.Vector3();
  const normal = new THREE.Vector3(1, 0, 0);
  const binormal = new THREE.Vector3();
  const prevTan = new THREE.Vector3(0, 1, 0);
  const tmp = new THREE.Vector3();
  const q = new THREE.Quaternion();

  // Compute cumulative arc length for distortion-free bark V coordinates
  const arcLen = new Float32Array(nPts);
  for (let i = 1; i < nPts; i++) arcLen[i] = arcLen[i - 1] + points[i].distanceTo(points[i - 1]);

  for (let i = 0; i < nPts; i++) {
    const p = points[i];
    if (i === 0) tangent.subVectors(points[1], points[0]);
    else if (i === nPts - 1) tangent.subVectors(points[nPts - 1], points[nPts - 2]);
    else tangent.subVectors(points[i + 1], points[i - 1]);
    if (tangent.lengthSq() < 1e-8) tangent.set(0, 1, 0);
    tangent.normalize();

    if (i === 0) {
      const ref = Math.abs(tangent.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
      normal.crossVectors(tangent, ref).normalize();
    } else {
      q.setFromUnitVectors(prevTan, tangent);
      normal.applyQuaternion(q).normalize();
    }
    prevTan.copy(tangent);
    binormal.crossVectors(tangent, normal).normalize();

    const t = i / Math.max(1, nPts - 1);
    const flareEnv = buttress > 0 ? Math.pow(Math.max(0, 1 - t / 0.24), 2.2) : 0;
    const baseR = radii[i];
    const vCoord = arcLen[i] * 0.45 * vTile;

    for (let s = 0; s <= radialSegs; s++) {
      const u = s / radialSegs;
      const ang = u * Math.PI * 2 + t * twist;
      // Organic 5-flute root buttress lobes gripping the ground
      const lobe = flareEnv > 0
        ? 1 + buttress * flareEnv * (0.42 + 0.58 * Math.pow(Math.max(0, Math.cos(ang * 5 + 0.4)), 2))
        : 1;
      const bump = 1 + Math.sin(ang * 3 + arcLen[i] * 1.4) * 0.04;
      const r = baseR * lobe * bump;
      const ca = Math.cos(ang), sa = Math.sin(ang);
      tmp.copy(normal).multiplyScalar(ca).addScaledVector(binormal, sa);
      pos.push(p.x + tmp.x * r, p.y + tmp.y * r, p.z + tmp.z * r);
      nrm.push(tmp.x, tmp.y, tmp.z);
      uvs.push(u * uTile, vCoord);
    }
  }

  const ring = radialSegs + 1;
  for (let i = 0; i < nPts - 1; i++) {
    for (let s = 0; s < radialSegs; s++) {
      const a = i * ring + s;
      const b = a + 1;
      const c = (i + 1) * ring + s;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }

  if (options.capTip && radii[nPts - 1] > 0.01) {
    const centerIdx = pos.length / 3;
    const tip = points[nPts - 1];
    pos.push(tip.x, tip.y, tip.z);
    nrm.push(prevTan.x, prevTan.y, prevTan.z);
    uvs.push(0.5, arcLen[nPts - 1] * 0.45 * vTile);
    const base = (nPts - 1) * ring;
    for (let s = 0; s < radialSegs; s++) idx.push(base + s, centerIdx, base + s + 1);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  return geo;
}

/**
 * Build an arched, V-creased 3D sprig card (origin at stem base, extending along +Z).
 * `detail`: 0 = curved 3×3 hero card (12 tris), 1 = V-folded 2×2 mid card (4 tris), 2 = minimal bent quad (4 tris).
 */
function buildArchedSprigCard(
  width: number,
  length: number,
  arch: number,
  vFold: number,
  detail: 0 | 1 | 2,
): THREE.BufferGeometry {
  const segW = 2;
  const segL = detail === 0 ? 3 : detail === 1 ? 2 : 1;
  const pos: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];

  for (let iz = 0; iz <= segL; iz++) {
    const v = iz / segL;
    const z = v * length;
    const droop = -arch * v * v + arch * 0.25 * v;
    for (let ix = 0; ix <= segW; ix++) {
      const u = ix / segW;
      const x = (u - 0.5) * width;
      // Subtle upward V-crease along midrib catches crisp sunlight from grazing angles
      const wing = Math.abs(u - 0.5) * 2;
      const y = droop + wing * vFold * (0.35 + 0.65 * Math.sin(v * Math.PI));
      pos.push(x, y, z);
      uvs.push(u, v);
    }
  }
  const stride = segW + 1;
  for (let iz = 0; iz < segL; iz++) {
    for (let ix = 0; ix < segW; ix++) {
      const a = iz * stride + ix;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Paint vertex color & aFoliage(leafMask, trunkBend, branchBend, crownAO) + crown-bent normals. */
function tagBotanicalPart(
  raw: THREE.BufferGeometry,
  leafMask: number,
  maxH: number,
  crownCenterY: number,
  crownRad: number,
  tint: THREE.Color,
  vary: number,
  branchOrder: number, // 0 = trunk, 1 = primary, 2 = secondary, 3 = twig/leaf
  seedOffset: number,
): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  const pos = g.attributes.position as THREE.BufferAttribute;
  const nrm = g.attributes.normal as THREE.BufferAttribute;
  const n = pos.count;
  const cols = new Float32Array(n * 3);
  const fol = new Float32Array(n * 4);

  for (let i = 0; i < n; i++) {
    const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
    const k = 1 + (hash2(i + seedOffset, Math.round(py * 9 + px * 5 + pz * 7)) - 0.5) * vary;
    cols[i * 3] = Math.min(1, tint.r * k);
    cols[i * 3 + 1] = Math.min(1, tint.g * k);
    cols[i * 3 + 2] = Math.min(1, tint.b * k);

    const hFrac = Math.max(0, Math.min(1, py / Math.max(1, maxH)));
    const rHoriz = Math.hypot(px, pz);
    // Multi-frequency crown-depth AO: darkens inner canopy pockets & grounds root base
    const dCenter = Math.hypot(px, (py - crownCenterY) * 0.92, pz);
    const rootAo = 0.42 + 0.58 * Math.min(1, Math.max(0, py / 1.35));
    const crownAo = leafMask > 0.5
      ? Math.max(0.22, Math.min(1.0, 0.16 + (dCenter / Math.max(0.5, crownRad)) * 0.84 + hFrac * 0.12))
      : Math.max(0.32, Math.min(1.0, rootAo * (0.52 + 0.48 * Math.min(1, dCenter / Math.max(0.5, crownRad)))));

    // Blend foliage normals softly outward from crown center for volumetric canopy shading while retaining crease relief
    if (leafMask > 0.5) {
      const bx = px;
      const by = (py - crownCenterY) * 0.72 + crownRad * 0.55;
      const bz = pz;
      const bl = Math.max(1e-4, Math.hypot(bx, by, bz));
      const mixAmt = 0.62;
      const nx = nrm.getX(i) * (1 - mixAmt) + (bx / bl) * mixAmt;
      const ny = nrm.getY(i) * (1 - mixAmt) + (by / bl) * mixAmt;
      const nz = nrm.getZ(i) * (1 - mixAmt) + (bz / bl) * mixAmt;
      const nl = Math.max(1e-4, Math.hypot(nx, ny, nz));
      nrm.setXYZ(i, nx / nl, ny / nl, nz / nl);
    }

    fol[i * 4] = leafMask;
    fol[i * 4 + 1] = hFrac;
    fol[i * 4 + 2] = Math.min(1, (rHoriz / Math.max(0.5, crownRad)) * 0.7 + branchOrder * 0.2) * Math.min(1, hFrac * 1.4);
    fol[i * 4 + 3] = crownAo;
  }

  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  g.setAttribute('aFoliage', new THREE.Float32BufferAttribute(fol, 4));
  return g;
}

/** Generate a single species' matched 3-tier mesh LOD geometries (LOD0, LOD1, LOD2) + bounding metrics. */
export interface HyperSpeciesGeometry {
  species: HyperSpecies;
  lod: [THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry];
  tris: [number, number, number];
  radius: number;
  height: number;
  centerY: number;
  deciduous: boolean;
  bleedColor: number;
}

function buildCurveBranch(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  len: number,
  droop: number,
  curlUp: number,
  bendSide: number,
  steps: number,
  rng: () => number,
): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [];
  const side = new THREE.Vector3(-dir.z, 0, dir.x);
  if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
  side.normalize();
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const p = origin.clone().addScaledVector(dir, len * t);
    p.y += -droop * Math.sin(t * Math.PI * 0.85) * t + curlUp * t * t * t;
    p.addScaledVector(side, Math.sin(t * Math.PI) * bendSide + (rng() - 0.5) * len * 0.04 * t);
    pts.push(p);
  }
  return pts;
}

/** Build a crossed pair or rosette of 3D arched sprig cards at `pos`, aimed along `dir`. */
function placeSprigCluster(
  out: THREE.BufferGeometry[],
  pos: THREE.Vector3,
  dir: THREE.Vector3,
  width: number,
  length: number,
  arch: number,
  vFold: number,
  count: number,
  detail: 0 | 1 | 2,
  maxH: number,
  crownCenterY: number,
  crownRad: number,
  rng: () => number,
  seed: number,
): void {
  const baseQ = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.clone().normalize());
  const rollQ = new THREE.Quaternion();
  const pitchQ = new THREE.Quaternion();
  const yawQ = new THREE.Quaternion();
  const col = new THREE.Color(1, 1, 1);

  for (let c = 0; c < count; c++) {
    const g = buildArchedSprigCard(
      width * (0.86 + rng() * 0.30),
      length * (0.86 + rng() * 0.28),
      arch * (0.8 + rng() * 0.4),
      vFold,
      detail,
    );
    const roll = (c / count) * Math.PI * 2 + (rng() - 0.5) * 0.65;
    const pitch = (rng() - 0.35) * 0.62;
    const yaw = (rng() - 0.5) * 0.72;
    rollQ.setFromAxisAngle(new THREE.Vector3(0, 0, 1), roll);
    pitchQ.setFromAxisAngle(new THREE.Vector3(1, 0, 0), pitch);
    yawQ.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    const q = baseQ.clone().multiply(yawQ).multiply(pitchQ).multiply(rollQ);
    g.applyQuaternion(q);
    g.translate(
      pos.x + (rng() - 0.5) * 0.22,
      pos.y + (rng() - 0.5) * 0.16,
      pos.z + (rng() - 0.5) * 0.22,
    );
    out.push(tagBotanicalPart(g, 1, maxH, crownCenterY, crownRad, col, 0.22, 3, seed + c * 97));
    g.dispose();
  }
}

export function buildHyperSpeciesGeometry(species: HyperSpecies): HyperSpeciesGeometry {
  const rngSeed = species === 'oak' ? 104729 : species === 'birch' ? 210481 : species === 'spruce' ? 319993 : 428621;

  const buildLod = (lodIdx: 0 | 1 | 2): THREE.BufferGeometry => {
    const rng = makeRng(rngSeed);
    const parts: THREE.BufferGeometry[] = [];
    const woodTint = new THREE.Color(1, 1, 1);
    const trunkSegs = lodIdx === 0 ? 11 : lodIdx === 1 ? 7 : 5;
    const boughSegs = lodIdx === 0 ? 7 : lodIdx === 1 ? 5 : 4;
    const twigSegs = lodIdx === 0 ? 4 : 3;

    if (species === 'oak') {
      const H = 11.4, crownCenterY = 7.4, crownRad = 5.9;
      // Gnarled curved root-buttressed trunk
      const trunkPts = [
        new THREE.Vector3(0, -0.35, 0),
        new THREE.Vector3(0.08, 1.0, -0.05),
        new THREE.Vector3(-0.14, 2.35, 0.12),
        new THREE.Vector3(0.06, 3.65, -0.04),
        new THREE.Vector3(-0.12, 4.95, 0.18),
        new THREE.Vector3(0.08, 6.2, -0.08),
      ];
      const trunkRad = [0.76, 0.58, 0.49, 0.44, 0.36, 0.25];
      const tGeo = buildBranchTube(trunkPts, trunkRad, trunkSegs, { buttress: 0.65, barkTwist: 0.7, uTile: 2.0, vTile: 1.0 });
      parts.push(tagBotanicalPart(tGeo, 0, H, crownCenterY, crownRad, woodTint, 0.12, 0, 11));
      tGeo.dispose();

      // Thick visible surface roots gripping the ground (LOD0 & LOD1)
      if (lodIdx < 2) {
        const rootCount = lodIdx === 0 ? 6 : 4;
        for (let r = 0; r < rootCount; r++) {
          const ang = (r / rootCount) * Math.PI * 2 + rng() * 0.4;
          const rDir = new THREE.Vector3(Math.cos(ang), -0.45, Math.sin(ang)).normalize();
          const rPts = [
            new THREE.Vector3(Math.cos(ang) * 0.35, 0.65, Math.sin(ang) * 0.35),
            new THREE.Vector3(Math.cos(ang) * 1.05, 0.22, Math.sin(ang) * 1.05),
            new THREE.Vector3(Math.cos(ang) * 1.85, -0.28, Math.sin(ang) * 1.85),
          ];
          const rGeo = buildBranchTube(rPts, [0.24, 0.15, 0.05], lodIdx === 0 ? 5 : 4, { uTile: 1, vTile: 1.2 });
          parts.push(tagBotanicalPart(rGeo, 0, H, crownCenterY, crownRad, woodTint, 0.14, 0, 200 + r * 31));
          rGeo.dispose();
          void rDir;
        }
      }

      // 7 gnarled wide-spreading primary boughs
      const primaryN = lodIdx === 2 ? 5 : 7;
      for (let i = 0; i < primaryN; i++) {
        const frac = i / primaryN;
        const origin = trunkPts[2].clone().lerp(trunkPts[5], frac * 0.85 + 0.12);
        const yaw = i * 2.39996 + (rng() - 0.5) * 0.38;
        const elev = 0.28 + frac * 0.52 + (rng() - 0.5) * 0.14;
        const dir = new THREE.Vector3(Math.cos(yaw) * Math.cos(elev), Math.sin(elev), Math.sin(yaw) * Math.cos(elev));
        const len = 3.9 + (1 - Math.abs(frac - 0.45)) * 1.9 + rng() * 0.7;
        const bPts = buildCurveBranch(origin, dir, len, 0.45, 0.75, (rng() - 0.5) * 0.75, lodIdx === 0 ? 5 : 3, rng);
        const r0 = 0.24 - frac * 0.08;
        const bRad = bPts.map((_, idx) => r0 * (1 - (idx / (bPts.length - 1)) * 0.76));
        const bGeo = buildBranchTube(bPts, bRad, boughSegs, { barkTwist: 0.4, uTile: 1, vTile: 1.1 });
        parts.push(tagBotanicalPart(bGeo, 0, H, crownCenterY, crownRad, woodTint, 0.14, 1, 500 + i * 43));
        bGeo.dispose();

        // Secondary limbs + tertiary twigs + dense arched multi-leaf sprig pads
        const secN = lodIdx === 0 ? 4 : lodIdx === 1 ? 3 : 2;
        for (let s = 0; s < secN; s++) {
          const st = 0.35 + (s / Math.max(1, secN - 1)) * 0.62;
          const pIdx = Math.min(bPts.length - 1, Math.round(st * (bPts.length - 1)));
          const sOrg = bPts[pIdx];
          const sYaw = yaw + (s % 2 === 0 ? 1 : -1) * (0.48 + rng() * 0.45);
          const sElev = 0.18 + rng() * 0.55;
          const sDir = new THREE.Vector3(Math.cos(sYaw) * Math.cos(sElev), Math.sin(sElev), Math.sin(sYaw) * Math.cos(sElev));
          const sLen = len * (0.42 + rng() * 0.22);
          const sPts = buildCurveBranch(sOrg, sDir, sLen, 0.18, 0.42, (rng() - 0.5) * 0.35, lodIdx === 0 ? 3 : 2, rng);
          if (lodIdx < 2) {
            const sr0 = bRad[pIdx] * 0.72;
            const sRad = sPts.map((_, idx) => sr0 * (1 - (idx / (sPts.length - 1)) * 0.72));
            const sGeo = buildBranchTube(sPts, sRad, twigSegs);
            parts.push(tagBotanicalPart(sGeo, 0, H, crownCenterY, crownRad, woodTint, 0.14, 2, 1000 + i * 100 + s * 19));
            sGeo.dispose();
          }

          // Place arched 3D sprig rosettes at limb mid + tip for lush overlapping canopy volume
          const cardCount = lodIdx === 0 ? 5 : lodIdx === 1 ? 4 : 2;
          const cardW = lodIdx === 0 ? 2.55 : lodIdx === 1 ? 3.05 : 3.9;
          const cardL = lodIdx === 0 ? 2.75 : lodIdx === 1 ? 3.25 : 4.1;
          const tip = sPts[sPts.length - 1];
          placeSprigCluster(parts, tip, sDir, cardW, cardL, 0.42, 0.28, cardCount, lodIdx, H, crownCenterY, crownRad, rng, 2000 + i * 130 + s * 29);
          if (lodIdx === 0) {
            const mid = sPts[Math.floor(sPts.length * 0.45)];
            placeSprigCluster(parts, mid, sDir.clone().add(new THREE.Vector3(0, 0.35, 0)), cardW * 0.92, cardL * 0.92, 0.36, 0.26, 3, lodIdx, H, crownCenterY, crownRad, rng, 4000 + i * 130 + s * 29);
          }
        }
        // Crown cap cluster at primary bough tip
        const pTip = bPts[bPts.length - 1];
        placeSprigCluster(
          parts, pTip, dir.clone().add(new THREE.Vector3(0, 0.22, 0)),
          lodIdx === 0 ? 2.75 : lodIdx === 1 ? 3.25 : 4.2,
          lodIdx === 0 ? 2.95 : lodIdx === 1 ? 3.45 : 4.3,
          0.45, 0.30, lodIdx === 0 ? 5 : lodIdx === 1 ? 4 : 2, lodIdx, H, crownCenterY, crownRad, rng, 6000 + i * 51,
        );
      }
      // Upper crown dome
      const apex = new THREE.Vector3(0, 9.2, 0);
      placeSprigCluster(parts, apex, new THREE.Vector3(0, 1, 0), lodIdx === 0 ? 2.9 : 3.6, lodIdx === 0 ? 3.1 : 3.8, 0.45, 0.3, lodIdx === 0 ? 5 : 3, lodIdx, H, crownCenterY, crownRad, rng, 7777);
      const merged = mergeGeometries(parts, false)!;
      parts.forEach((p) => p.dispose());
      merged.computeBoundingSphere();
      return merged;
    }

    if (species === 'birch') {
      const H = 12.2, crownCenterY = 8.0, crownRad = 3.6;
      const stems = lodIdx === 2 ? 1 : 2;
      for (let st = 0; st < stems; st++) {
        const leanX = st === 0 ? 0.38 : -0.68;
        const leanZ = st === 0 ? 0.14 : -0.26;
        const sH = st === 0 ? H : H * 0.84;
        const trunkPts: THREE.Vector3[] = [];
        const trunkRad: number[] = [];
        const segs = lodIdx === 0 ? 9 : 6;
        for (let i = 0; i <= segs; i++) {
          const t = i / segs;
          trunkPts.push(new THREE.Vector3(
            (st === 0 ? -0.14 : 0.18) + leanX * Math.pow(t, 1.35) + Math.sin(t * 4.5 + st * 2) * 0.14,
            -0.25 + t * (sH * 0.88),
            (st === 0 ? 0.08 : -0.12) + leanZ * Math.pow(t, 1.4),
          ));
          trunkRad.push((st === 0 ? 0.27 : 0.19) * Math.pow(1 - t * 0.86, 0.9) + (t < 0.15 ? (0.15 - t) * 0.7 : 0));
        }
        const tGeo = buildBranchTube(trunkPts, trunkRad, lodIdx === 0 ? 9 : lodIdx === 1 ? 6 : 4, { buttress: 0.25, uTile: 1.5, vTile: 0.8 });
        parts.push(tagBotanicalPart(tGeo, 0, H, crownCenterY, crownRad, woodTint, 0.08, 0, 100 + st * 70));
        tGeo.dispose();

        const bCount = lodIdx === 0 ? 11 : lodIdx === 1 ? 7 : 5;
        for (let b = 0; b < bCount; b++) {
          const frac = 0.34 + (b / (bCount - 1)) * 0.62;
          const idxF = Math.min(trunkPts.length - 1, Math.round(frac * (trunkPts.length - 1)));
          const org = trunkPts[idxF];
          const yaw = b * 2.39996 + st * 1.9 + rng() * 0.4;
          const elev = 0.42 + (1 - frac) * 0.12 + rng() * 0.22;
          const dir = new THREE.Vector3(Math.cos(yaw) * Math.cos(elev), Math.sin(elev), Math.sin(yaw) * Math.cos(elev));
          const len = (2.7 - frac * 1.45) * (st === 0 ? 1.0 : 0.82) + rng() * 0.4;
          // Graceful ascending then softly weeping birch outer tips
          const bPts = buildCurveBranch(org, dir, len, 0.65, -0.32, (rng() - 0.5) * 0.28, lodIdx === 0 ? 4 : 2, rng);
          if (lodIdx < 2) {
            const bRad = bPts.map((_, k) => (0.068 - frac * 0.025) * (1 - (k / (bPts.length - 1)) * 0.78));
            const bGeo = buildBranchTube(bPts, bRad, twigSegs);
            parts.push(tagBotanicalPart(bGeo, 0, H, crownCenterY, crownRad, woodTint, 0.1, 1, 900 + st * 300 + b * 23));
            bGeo.dispose();
          }
          const tip = bPts[bPts.length - 1];
          const wDir = dir.clone().setY(dir.y - 0.45).normalize();
          placeSprigCluster(
            parts, tip, wDir,
            lodIdx === 0 ? 1.55 : lodIdx === 1 ? 1.95 : 2.55,
            lodIdx === 0 ? 2.15 : lodIdx === 1 ? 2.55 : 3.1,
            0.62, 0.22, lodIdx === 0 ? 3 : 2, lodIdx, H, crownCenterY, crownRad, rng, 3000 + st * 500 + b * 41,
          );
          if (lodIdx === 0 && bPts.length > 2) {
            placeSprigCluster(parts, bPts[Math.floor(bPts.length * 0.55)], dir, 1.3, 1.75, 0.42, 0.20, 2, lodIdx, H, crownCenterY, crownRad, rng, 5000 + st * 500 + b * 41);
          }
        }
        // Airy apex spire
        placeSprigCluster(parts, trunkPts[trunkPts.length - 1], new THREE.Vector3(0, 1, 0), lodIdx === 0 ? 1.7 : 2.3, lodIdx === 0 ? 2.2 : 2.8, 0.35, 0.2, lodIdx === 0 ? 3 : 2, lodIdx, H, crownCenterY, crownRad, rng, 8100 + st * 99);
      }
      const merged = mergeGeometries(parts, false)!;
      parts.forEach((p) => p.dispose());
      merged.computeBoundingSphere();
      return merged;
    }

    if (species === 'spruce') {
      const H = 14.5, crownCenterY = 7.4, crownRad = 4.4;
      const trunkPts: THREE.Vector3[] = [];
      const trunkRad: number[] = [];
      const segs = lodIdx === 0 ? 10 : 6;
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        trunkPts.push(new THREE.Vector3(Math.sin(t * 2.2) * 0.09, -0.35 + t * (H * 0.98), Math.cos(t * 1.8) * 0.06));
        trunkRad.push(0.42 * Math.pow(1 - t * 0.93, 0.85));
      }
      const tGeo = buildBranchTube(trunkPts, trunkRad, lodIdx === 0 ? 9 : lodIdx === 1 ? 6 : 5, { buttress: 0.45, uTile: 1.8, vTile: 1.0 });
      parts.push(tagBotanicalPart(tGeo, 0, H, crownCenterY, crownRad, woodTint, 0.14, 0, 17));
      tGeo.dispose();

      // Natural dead stub twigs below the live canopy (LOD0 & LOD1)
      if (lodIdx < 2) {
        for (let d = 0; d < (lodIdx === 0 ? 7 : 4); d++) {
          const y = 1.0 + d * 0.26;
          const yaw = d * 2.4 + rng() * 0.5;
          const len = 0.65 + rng() * 0.65;
          const dPts = [
            new THREE.Vector3(0, y, 0),
            new THREE.Vector3(Math.cos(yaw) * len, y - 0.28, Math.sin(yaw) * len),
          ];
          const dGeo = buildBranchTube(dPts, [0.055, 0.015], 3);
          parts.push(tagBotanicalPart(dGeo, 0, H, crownCenterY, crownRad, woodTint, 0.2, 1, 300 + d * 17));
          dGeo.dispose();
        }
      }

      // 14 dense conical whorls of drooping arched boughs with upturned tips
      const whorls = lodIdx === 0 ? 14 : lodIdx === 1 ? 9 : 6;
      for (let w = 0; w < whorls; w++) {
        const frac = w / (whorls - 1);
        const y = 2.2 + frac * (H - 2.9);
        const maxR = Math.pow(1 - frac, 0.72) * 3.95 + 0.85;
        const perWhorl = lodIdx === 0
          ? Math.max(5, Math.round(8 - frac * 3.2))
          : lodIdx === 1
            ? Math.max(4, Math.round(6 - frac * 2.0))
            : Math.max(3, Math.round(4 - frac * 1.2));
        const baseYaw = w * 1.37;
        for (let k = 0; k < perWhorl; k++) {
          const yaw = baseYaw + (k / perWhorl) * Math.PI * 2 + (rng() - 0.5) * 0.28;
          const len = maxR * (0.85 + rng() * 0.30);
          const elev = -0.14 + frac * 0.38;
          const dir = new THREE.Vector3(Math.cos(yaw) * Math.cos(elev), Math.sin(elev), Math.sin(yaw) * Math.cos(elev));
          const org = new THREE.Vector3(0, y, 0);
          const droop = (0.75 - frac * 0.48) * (0.8 + rng() * 0.3);
          const curlUp = 0.42 - frac * 0.18;
          // Woody interior branch skeleton on LOD0
          if (lodIdx === 0 && frac < 0.75) {
            const bPts = buildCurveBranch(org, dir, len * 0.76, droop * 0.75, curlUp * 0.6, 0, 3, rng);
            const bGeo = buildBranchTube(bPts, [0.095 * (1 - frac * 0.55), 0.06, 0.035, 0.018], 4);
            parts.push(tagBotanicalPart(bGeo, 0, H, crownCenterY, crownRad, woodTint, 0.16, 1, 700 + w * 40 + k * 7));
            bGeo.dispose();
          }
          // Arched needle spray card + tilted secondary skirt card for lush volumetric depth
          const g = buildArchedSprigCard(len * (lodIdx === 2 ? 0.96 : 0.78), len * 1.08, droop, -0.22, lodIdx);
          const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
          g.applyQuaternion(q);
          g.translate(org.x, org.y + 0.08, org.z);
          parts.push(tagBotanicalPart(g, 1, H, crownCenterY, crownRad, new THREE.Color(1, 1, 1), 0.20, 2, 2200 + w * 50 + k * 11));
          g.dispose();

          if (lodIdx === 0) {
            const gCross = buildArchedSprigCard(len * 0.54, len * 0.92, droop * 0.6, 0.18, 1);
            const rq = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (rng() < 0.5 ? 1 : -1) * 0.72);
            gCross.applyQuaternion(q.clone().multiply(rq));
            gCross.translate(org.x, org.y + 0.04, org.z);
            parts.push(tagBotanicalPart(gCross, 1, H, crownCenterY, crownRad, new THREE.Color(1, 1, 1), 0.22, 3, 4400 + w * 50 + k * 11));
            gCross.dispose();
          }
        }
      }
      // Pointed leader spire tip
      placeSprigCluster(parts, new THREE.Vector3(0, H - 0.85, 0), new THREE.Vector3(0, 1, 0), 1.05, 1.85, 0.12, 0.16, lodIdx === 0 ? 3 : 2, lodIdx, H, crownCenterY, crownRad, rng, 9999);
      const merged = mergeGeometries(parts, false)!;
      parts.forEach((p) => p.dispose());
      merged.computeBoundingSphere();
      return merged;
    }

    // ---- Maple: sculptural low-forking vase canopy with wide horizontal tiered pads ----
    {
      const H = 9.8, crownCenterY = 6.2, crownRad = 5.4;
      const basePts = [
        new THREE.Vector3(0, -0.3, 0),
        new THREE.Vector3(0.06, 0.9, -0.04),
        new THREE.Vector3(-0.08, 2.05, 0.08),
      ];
      const baseGeo = buildBranchTube(basePts, [0.54, 0.39, 0.34], trunkSegs, { buttress: 0.48, uTile: 1.6, vTile: 1.0 });
      parts.push(tagBotanicalPart(baseGeo, 0, H, crownCenterY, crownRad, woodTint, 0.12, 0, 29));
      baseGeo.dispose();

      // 4 sculptural low-forking main trunks fanning outward gracefully
      const forks = lodIdx === 2 ? 3 : 4;
      for (let f = 0; f < forks; f++) {
        const yaw = (f / forks) * Math.PI * 2 + 0.35 + (rng() - 0.5) * 0.32;
        const elev = 0.58 + rng() * 0.22;
        const dir = new THREE.Vector3(Math.cos(yaw) * Math.cos(elev), Math.sin(elev), Math.sin(yaw) * Math.cos(elev));
        const len = 3.8 + rng() * 1.1;
        const fPts = buildCurveBranch(basePts[2], dir, len, -0.15, 0.35, (rng() - 0.5) * 0.65, lodIdx === 0 ? 5 : 3, rng);
        const fRad = fPts.map((_, idx) => 0.21 * (1 - (idx / (fPts.length - 1)) * 0.72));
        const fGeo = buildBranchTube(fPts, fRad, boughSegs, { barkTwist: 0.5 });
        parts.push(tagBotanicalPart(fGeo, 0, H, crownCenterY, crownRad, woodTint, 0.13, 1, 600 + f * 71));
        fGeo.dispose();

        // Horizontal tiered leaf pads off each main fork
        const subN = lodIdx === 0 ? 4 : lodIdx === 1 ? 3 : 2;
        for (let s = 0; s < subN; s++) {
          const st = 0.38 + (s / Math.max(1, subN - 1)) * 0.62;
          const pIdx = Math.min(fPts.length - 1, Math.round(st * (fPts.length - 1)));
          const sOrg = fPts[pIdx];
          const sYaw = yaw + (s % 2 === 0 ? 0.58 : -0.58) + (rng() - 0.5) * 0.35;
          const sElev = 0.08 + rng() * 0.24; // wide flat sculptural Japanese maple layers!
          const sDir = new THREE.Vector3(Math.cos(sYaw) * Math.cos(sElev), Math.sin(sElev), Math.sin(sYaw) * Math.cos(sElev));
          const sLen = 2.4 + rng() * 0.9;
          const sPts = buildCurveBranch(sOrg, sDir, sLen, 0.14, 0.22, (rng() - 0.5) * 0.3, lodIdx === 0 ? 3 : 2, rng);
          if (lodIdx < 2) {
            const sRad = sPts.map((_, idx) => fRad[pIdx] * 0.68 * (1 - (idx / (sPts.length - 1)) * 0.75));
            const sGeo = buildBranchTube(sPts, sRad, twigSegs);
            parts.push(tagBotanicalPart(sGeo, 0, H, crownCenterY, crownRad, woodTint, 0.12, 2, 1200 + f * 90 + s * 17));
            sGeo.dispose();
          }
          const tip = sPts[sPts.length - 1];
          placeSprigCluster(
            parts, tip, sDir.clone().setY(0.18).normalize(),
            lodIdx === 0 ? 2.65 : lodIdx === 1 ? 3.2 : 4.0,
            lodIdx === 0 ? 2.8 : lodIdx === 1 ? 3.35 : 4.2,
            0.36, 0.26, lodIdx === 0 ? 5 : lodIdx === 1 ? 3 : 2, lodIdx, H, crownCenterY, crownRad, rng, 2500 + f * 140 + s * 31,
          );
          if (lodIdx === 0 && sPts.length > 2) {
            placeSprigCluster(parts, sPts[Math.floor(sPts.length * 0.45)], sDir.clone().setY(0.28).normalize(), 2.25, 2.4, 0.34, 0.24, 3, lodIdx, H, crownCenterY, crownRad, rng, 4600 + f * 140 + s * 31);
          }
        }
        placeSprigCluster(parts, fPts[fPts.length - 1], dir.clone().setY(0.28).normalize(), lodIdx === 0 ? 2.85 : 3.5, lodIdx === 0 ? 2.95 : 3.6, 0.4, 0.28, lodIdx === 0 ? 5 : 3, lodIdx, H, crownCenterY, crownRad, rng, 5800 + f * 67);
      }
      const merged = mergeGeometries(parts, false)!;
      parts.forEach((p) => p.dispose());
      merged.computeBoundingSphere();
      return merged;
    }
  };

  const lod0 = buildLod(0);
  const lod1 = buildLod(1);
  const lod2 = buildLod(2);
  const triCount = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.attributes.position.count) / 3;
  const spec = {
    oak: { radius: 6.4, height: 11.4, centerY: 5.9, deciduous: true, bleedColor: 0x3b6624 },
    birch: { radius: 6.3, height: 12.2, centerY: 6.4, deciduous: true, bleedColor: 0x4f782b },
    spruce: { radius: 7.5, height: 14.5, centerY: 7.3, deciduous: false, bleedColor: 0x244626 },
    maple: { radius: 5.6, height: 9.8, centerY: 5.2, deciduous: true, bleedColor: 0x4a7026 },
  }[species];

  return {
    species,
    lod: [lod0, lod1, lod2],
    tris: [triCount(lod0), triCount(lod1), triCount(lod2)],
    ...spec,
  };
}

/** Build an upgraded 12×12 hemi-octahedral impostor with 3 atlases (albedo, object-normal, leaf/AO/thickness data). */
interface HyperImpostor {
  mesh: THREE.Mesh;
  geometry: THREE.InstancedBufferGeometry;
  poseAttr: THREE.InstancedBufferAttribute;
  metaAttr: THREE.InstancedBufferAttribute;
  material: THREE.MeshStandardNodeMaterial;
  bake(renderer: THREE.WebGPURenderer): void;
  dispose(): void;
}

const IMP_GRID = 12; // 144 angles! Noticeably smoother orbiting than 8×8
const IMP_CELL = 128;
const IMP_ATLAS = IMP_GRID * IMP_CELL; // 1536×1536

function buildHyperImpostor(
  spec: HyperSpeciesGeometry,
  texLib: HyperTextureLibrary,
  wind: WindField,
  maxInstances: number,
  shared: {
    uSunDir: N;
    uSunCol: N;
    uSssStrength: N;
    uWindOn: N;
    uSnow: N;
    uSeasonTint: N;
    uAutumn: N;
    uLeafPresence: N;
    uDebugMode: N;
  },
): HyperImpostor {
  const mkRt = (name: string, srgb = false) => {
    const rt = new THREE.RenderTarget(IMP_ATLAS, IMP_ATLAS, { type: THREE.UnsignedByteType, depthBuffer: true });
    rt.texture.minFilter = THREE.LinearFilter;
    rt.texture.magFilter = THREE.LinearFilter;
    rt.texture.generateMipmaps = false;
    rt.texture.colorSpace = srgb ? THREE.NoColorSpace : THREE.NoColorSpace;
    rt.texture.name = name;
    return rt;
  };
  const albedoRT = mkRt(`hyper-imp-albedo:${spec.species}`, true);
  const normalRT = mkRt(`hyper-imp-normal:${spec.species}`);
  const dataRT = mkRt(`hyper-imp-data:${spec.species}`);

  const leafTex = texLib.foliage[spec.species].albedo;
  const leafDataTex = texLib.foliage[spec.species].data;
  const barkTex = texLib.bark[spec.species].albedo;

  const aFol = attribute<'vec4'>('aFoliage', 'vec4');
  const vCol = attribute<'vec3'>('color', 'vec3');

  const mkBakeMat = (mode: 'albedo' | 'normal' | 'data') => {
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    m.lights = false;
    m.colorNode = Fn(() => {
      const isLeaf = aFol.x.greaterThan(0.5);
      const u0 = uv();
      const lSmp = texture(leafTex, u0).level(float(0));
      const bSmp = texture(barkTex, u0).level(float(0));
      const dSmp = texture(leafDataTex, u0).level(float(0));
      Discard(isLeaf.and(lSmp.a.lessThan(0.42)));
      if (mode === 'albedo') {
        const raw = select(isLeaf, lSmp.rgb, bSmp.rgb);
        const crownAo = mix(float(0.52), float(1.0), aFol.w);
        const lin = clamp(vCol.mul(raw).mul(crownAo).mul(1.08), 0.0, 1.0);
        return vec4(lin, 1);
      }
      if (mode === 'normal') {
        return vec4(normalize(normalLocal).mul(0.5).add(0.5), 1);
      }
      // Data atlas: R = leafMask, G = crownAO, B = SSS thickness
      return vec4(aFol.x, aFol.w, select(isLeaf, dSmp.r, float(0)), 1);
    })();
    return m;
  };

  const bMatA = mkBakeMat('albedo');
  const bMatN = mkBakeMat('normal');
  const bMatD = mkBakeMat('data');
  const scA = new THREE.Scene(); scA.add(new THREE.Mesh(spec.lod[0], bMatA));
  const scN = new THREE.Scene(); scN.add(new THREE.Mesh(spec.lod[0], bMatN));
  const scD = new THREE.Scene(); scD.add(new THREE.Mesh(spec.lod[0], bMatD));

  const cam = new THREE.OrthographicCamera(-spec.radius, spec.radius, spec.radius, -spec.radius, 0.1, spec.radius * 6);
  const dir = new THREE.Vector3();
  const prevClear = new THREE.Color();
  let baked = false;

  const bake = (renderer: THREE.WebGPURenderer) => {
    if (baked) return;
    baked = true;
    const prevTarget = renderer.getRenderTarget();
    const prevAuto = renderer.autoClear;
    const prevAlpha = renderer.getClearAlpha();
    const prevScissor = renderer.getScissorTest();
    renderer.getClearColor(prevClear);

    const run = (rt: THREE.RenderTarget, sc: THREE.Scene, clearHex: number) => {
      rt.viewport.set(0, 0, IMP_ATLAS, IMP_ATLAS);
      rt.scissor.set(0, 0, IMP_ATLAS, IMP_ATLAS);
      rt.scissorTest = false;
      renderer.setRenderTarget(rt);
      renderer.setScissorTest(false);
      renderer.setClearColor(clearHex, 0);
      renderer.clear(true, true, false);
      renderer.autoClear = false;
      rt.scissorTest = true;
      renderer.setScissorTest(true);
      for (let iy = 0; iy < IMP_GRID; iy++) {
        const v = iy / (IMP_GRID - 1);
        const vpY = iy * IMP_CELL;
        for (let ix = 0; ix < IMP_GRID; ix++) {
          const u = ix / (IMP_GRID - 1);
          hemiOctDecode(u, v, dir);
          cam.position.set(dir.x * spec.radius * 3, spec.centerY + dir.y * spec.radius * 3, dir.z * spec.radius * 3);
          cam.up.set(0, 1, 0);
          if (dir.y > 0.995) cam.up.set(0, 0, -1);
          cam.lookAt(0, spec.centerY, 0);
          cam.updateMatrixWorld();
          rt.viewport.set(ix * IMP_CELL, vpY, IMP_CELL, IMP_CELL);
          rt.scissor.set(ix * IMP_CELL, vpY, IMP_CELL, IMP_CELL);
          renderer.render(sc, cam);
        }
      }
      rt.scissorTest = false;
      rt.viewport.set(0, 0, IMP_ATLAS, IMP_ATLAS);
      rt.scissor.set(0, 0, IMP_ATLAS, IMP_ATLAS);
    };

    try {
      run(albedoRT, scA, spec.bleedColor);
      run(normalRT, scN, 0x80ff80);
      run(dataRT, scD, 0x008000);
    } finally {
      renderer.setRenderTarget(prevTarget);
      renderer.setScissorTest(prevScissor);
      renderer.setClearColor(prevClear, prevAlpha);
      renderer.autoClear = prevAuto;
    }
  };

  // Runtime billboard geometry
  const baseQuad = new THREE.PlaneGeometry(spec.radius * 2, spec.radius * 2);
  const quad = new THREE.InstancedBufferGeometry();
  quad.index = baseQuad.index;
  quad.attributes.position = baseQuad.attributes.position;
  quad.attributes.normal = baseQuad.attributes.normal;
  quad.attributes.uv = baseQuad.attributes.uv;
  quad.instanceCount = 0;

  const cap = Math.max(1, maxInstances);
  const poseArr = new Float32Array(cap * 4);
  const metaArr = new Float32Array(cap * 4);
  const poseAttr = new THREE.InstancedBufferAttribute(poseArr, 4);
  const metaAttr = new THREE.InstancedBufferAttribute(metaArr, 4);
  poseAttr.setUsage(THREE.DynamicDrawUsage);
  metaAttr.setUsage(THREE.DynamicDrawUsage);
  quad.setAttribute('aImpPose', poseAttr);
  quad.setAttribute('aImpMeta', metaAttr);

  const aPose = attribute<'vec4'>('aImpPose', 'vec4');
  const aMeta = attribute<'vec4'>('aImpMeta', 'vec4');
  const albNode = texture(albedoRT.texture);
  const nrmNode = texture(normalRT.texture);
  const datNode = texture(dataRT.texture);

  const vC0 = varyingProperty('vec2', 'vHImpC0');
  const vC1 = varyingProperty('vec2', 'vHImpC1');
  const vC2 = varyingProperty('vec2', 'vHImpC2');
  const vW = varyingProperty('vec3', 'vHImpW');
  const vQUv = varyingProperty('vec2', 'vHImpUv');
  const vRotY = varyingProperty('float', 'vHImpRot');
  const vFade = varyingProperty('float', 'vHImpFade');
  const vSeed = varyingProperty('float', 'vHImpSeed');

  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
  mat.name = `hyper-impostor:${spec.species}`;

  mat.positionNode = Fn(() => {
    const center = vec3(aPose.x, aPose.y.add(float(spec.centerY).mul(aMeta.w)), aPose.z).toVar();
    const toCam = cameraPosition.sub(center).toVar();
    const dist = max(length(toCam), 0.001);
    const fwd = toCam.div(dist).toVar();
    const right = normalize(select(abs(fwd.y).greaterThan(0.98), vec3(1, 0, 0), vec3(fwd.z, float(0), fwd.x.negate()))).toVar();
    const up = normalize(cross(fwd, right)).toVar();

    const cR = cos(aMeta.x), sR = sin(aMeta.x);
    const locFwd = vec3(fwd.x.mul(cR).sub(fwd.z.mul(sR)), max(fwd.y, 0.0), fwd.x.mul(sR).add(fwd.z.mul(cR))).toVar();
    const l1 = max(abs(locFwd.x).add(locFwd.y).add(abs(locFwd.z)), 1e-4);
    const px = locFwd.x.div(l1), pz = locFwd.z.div(l1);
    const octUv = clamp(vec2(px.add(pz).mul(0.5).add(0.5), px.sub(pz).mul(0.5).add(0.5)), 0.001, 0.999).toVar();

    const gPos = octUv.mul(IMP_GRID - 1).toVar();
    const gBase = gPos.floor().toVar();
    const f = gPos.fract().toVar();
    const upper = f.x.greaterThan(f.y);
    vC0.assign(gBase);
    vC1.assign(gBase.add(select(upper, vec2(1, 0), vec2(0, 1))));
    vC2.assign(gBase.add(vec2(1, 1)));
    vW.assign(vec3(
      float(1).sub(select(upper, f.x, f.y)),
      select(upper, f.x.sub(f.y), f.y.sub(f.x)),
      select(upper, f.y, f.x),
    ));
    vQUv.assign(vec2(uv().x, float(1).sub(uv().y)));
    vRotY.assign(aMeta.x);
    vFade.assign(aMeta.y);
    vSeed.assign(aMeta.z);

    const wv = wind.windAt(vec2(aPose.x, aPose.z));
    const topMask = smoothstep(0.0, 1.0, uv().y);
    const sway = vec3(wv.x, float(0), wv.y).mul(topMask.mul(topMask)).mul(0.32).mul(aPose.w).mul(shared.uWindOn);
    const vis = select(abs(aMeta.y).greaterThan(1e-4), float(1), float(0));
    return center.add(right.mul(positionGeometry.x.mul(aPose.w).mul(vis))).add(up.mul(positionGeometry.y.mul(aMeta.w).mul(vis))).add(sway.mul(vis));
  })();

  const cellUv = (cell: N, q: N) => cell.add(clamp(q, 0.015, 0.985)).div(IMP_GRID);
  const sampleTri = (node: N, q: N) => node.sample(cellUv(vC0, q)).level(float(0)).mul(vW.x)
    .add(node.sample(cellUv(vC1, q)).level(float(0)).mul(vW.y))
    .add(node.sample(cellUv(vC2, q)).level(float(0)).mul(vW.z));

  mat.colorNode = Fn(() => {
    const col = sampleTri(albNode, vQUv).toVar();
    const dat = sampleTri(datNode, vQUv).toVar();
    const thr = bayer4(screenCoordinate.xy);
    const fadeAbs = abs(vFade);
    const dropLod = select(vFade.greaterThanEqual(0), fadeAbs.lessThanEqual(thr), fadeAbs.greaterThan(thr));
    const isLeaf = dat.r.greaterThan(0.45);
    const cutoff = spec.deciduous ? select(isLeaf, mix(float(0.95), float(0.42), shared.uLeafPresence), float(0.42)) : float(0.42);
    Discard(col.a.lessThan(cutoff).or(dropLod));

    // Reconstruct world-space normal for snow dusting & debug modes
    const nRaw: N = sampleTri(nrmNode, vQUv).xyz.mul(2).sub(1);
    const locN: N = normalize(nRaw).toVar();
    const cR = cos(vRotY), sR = sin(vRotY);
    const wN = normalize(vec3(locN.x.mul(cR).add(locN.z.mul(sR)), locN.y, locN.z.mul(cR).sub(locN.x.mul(sR))));

    // Seasonal palette applied ONLY to leaf pixels (bark stays authentic!).
    // Remap green chlorophyll luminance into rich autumn hues (fiery crimson maple, gold birch, copper oak).
    const luma = clamp(dot(col.rgb, vec3(0.30, 0.59, 0.11)).mul(2.15), 0.12, 1.35);
    const autCol = spec.species === 'maple'
      ? mix(vec3(0.88, 0.11, 0.04), vec3(1.18, 0.42, 0.06), vSeed)
      : spec.species === 'birch'
        ? mix(vec3(1.05, 0.72, 0.08), vec3(1.22, 0.90, 0.14), vSeed)
        : spec.species === 'oak'
          ? mix(vec3(0.68, 0.28, 0.07), vec3(0.96, 0.48, 0.10), vSeed)
          : vec3(0.92, 1.0, 0.94);
    const summerCol = col.rgb.mul(shared.uSeasonTint.rgb);
    const autumnLeaf = autCol.mul(luma);
    const leafRgb = mix(summerCol, autumnLeaf, spec.deciduous ? shared.uAutumn : float(0));
    const rgb: N = select(isLeaf, leafRgb, col.rgb.mul(1.38)).toVar();
    // Snow cap on upward surfaces
    const snowMask = smoothstep(0.32, 0.72, wN.y).mul(shared.uSnow).mul(select(isLeaf, float(0.85), float(0.55)));
    rgb.assign(mix(rgb, vec3(0.88, 0.92, 0.98), snowMask));

    // Debug views: 1 = LOD (crimson impostor / cyan band), 2 = Normals, 3 = AO
    const inBlend = fadeAbs.lessThan(0.99);
    const lodCol = select(inBlend, vec3(0.12, 0.95, 1.0), vec3(0.95, 0.22, 0.28));
    const isLod = shared.uDebugMode.greaterThan(0.5).and(shared.uDebugMode.lessThan(1.5));
    const isNrm = shared.uDebugMode.greaterThan(1.5).and(shared.uDebugMode.lessThan(2.5));
    const isAo = shared.uDebugMode.greaterThan(2.5);
    rgb.assign(select(isLod, lodCol, select(isNrm, wN.mul(0.5).add(0.5), select(isAo, vec3(dat.g), rgb))));
    return vec4(rgb, 1);
  })();

  mat.normalNode = Fn(() => {
    const nRaw: N = sampleTri(nrmNode, vQUv).xyz.mul(2).sub(1);
    const locN: N = normalize(nRaw).toVar();
    const cR = cos(vRotY), sR = sin(vRotY);
    const wN = normalize(vec3(locN.x.mul(cR).add(locN.z.mul(sR)), locN.y, locN.z.mul(cR).sub(locN.x.mul(sR))));
    return normalize(cameraViewMatrix.mul(vec4(wN, 0)).xyz);
  })();

  // Real-time backlit SSS even on distant 12×12 impostors!
  mat.emissiveNode = Fn(() => {
    const dat = sampleTri(datNode, vQUv);
    const sunUp = smoothstep(-0.02, 0.22, shared.uSunDir.y);
    const V = normalize(cameraPosition.sub(positionWorld));
    const fwdScatter = pow(max(dot(V, shared.uSunDir.negate()), 0.0), 3.0);
    const glowTint = spec.species === 'maple'
      ? mix(vec3(0.32, 0.56, 0.12), vec3(0.88, 0.24, 0.06), shared.uAutumn)
      : spec.species === 'birch'
        ? mix(vec3(0.38, 0.62, 0.16), vec3(0.95, 0.72, 0.14), shared.uAutumn)
        : spec.species === 'oak'
          ? mix(vec3(0.28, 0.52, 0.10), vec3(0.72, 0.36, 0.10), shared.uAutumn)
          : vec3(0.16, 0.36, 0.10);
    return glowTint.mul(shared.uSunCol).mul(fwdScatter).mul(dat.b).mul(dat.g.mul(0.6).add(0.4)).mul(sunUp).mul(shared.uSssStrength).mul(0.85);
  })();

  const mesh = new THREE.Mesh(quad, mat);
  mesh.layers.set(NO_DEPTH);
  mesh.frustumCulled = false;
  mesh.name = `hyper-impostor:${spec.species}`;

  return {
    mesh,
    geometry: quad,
    poseAttr,
    metaAttr,
    material: mat,
    bake,
    dispose() {
      baseQuad.dispose();
      quad.dispose();
      mat.dispose();
      albedoRT.dispose();
      normalRT.dispose();
      dataRT.dispose();
      bMatA.dispose();
      bMatN.dispose();
      bMatD.dispose();
    },
  };
}

export interface HyperTreeSpot {
  x: number;
  y: number;
  z: number;
  rotY: number;
  scaleXZ: number;
  scaleY: number;
  species: HyperSpecies;
  seed: number;
}

export interface HyperForestOptions {
  season: Season;
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  windAnim: boolean;
  lodBias: number;
  forceLod: number; // -1 = auto, 0..3 = force
  smoothLod: boolean;
  impostors: boolean;
  culling: boolean;
  debugMode: HyperDebugMode;
  snow: number;
  wetness: number;
  sssStrength: number;
}

export interface HyperForestStats {
  lod0: number;
  lod1: number;
  lod2: number;
  impostors: number;
  culled: number;
  total: number;
  ferns: number;
  speciesTris: Record<HyperSpecies, [number, number, number]>;
}

export interface HyperForest {
  group: THREE.Group;
  stats(): HyperForestStats;
  update(camera: THREE.Camera, opts: HyperForestOptions): void;
  dispose(): void;
}

interface InternalSpot extends HyperTreeSpot {
  spIdx: number;
  radius: number;
  height: number;
  matrix: THREE.Matrix4;
  lastTier: number;
}

const SEASON_CFG: Record<Season, { tint: number; autumn: number; leafPresence: number; snowBoost: number }> = {
  Spring: { tint: 0xbef288, autumn: 0.0, leafPresence: 0.94, snowBoost: 0.0 },
  Summer: { tint: 0xffffff, autumn: 0.0, leafPresence: 1.0, snowBoost: 0.0 },
  Autumn: { tint: 0xffe4b8, autumn: 1.0, leafPresence: 0.88, snowBoost: 0.0 },
  Winter: { tint: 0xb8cdd8, autumn: 0.0, leafPresence: 0.0, snowBoost: 0.55 },
};

const DEBUG_CODE: Record<HyperDebugMode, number> = { off: 0, lod: 1, normals: 2, ao: 3 };
const LOD_COLORS = [0x22ee66, 0xffd426, 0xff7b1f, 0xee2244] as const;

/** Build an arched 3D fern frond clump (6 arched radiating fronds, V-creased). */
function buildFernClumpGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const fronds = 7;
  for (let i = 0; i < fronds; i++) {
    const yaw = (i / fronds) * Math.PI * 2 + hash2(i, 7) * 0.35;
    const len = 0.78 + hash2(i, 13) * 0.42;
    const g = buildArchedSprigCard(len * 0.44, len, 0.36 + hash2(i, 19) * 0.14, -0.06, 0);
    g.rotateX(-0.55 - hash2(i, 23) * 0.25);
    g.rotateY(yaw);
    parts.push(tagBotanicalPart(g, 1, 1.0, 0.45, 0.85, new THREE.Color(1, 1, 1), 0.18, 2, i * 31));
    g.dispose();
  }
  const merged = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  return merged;
}

export function buildHyperForest(
  spots: HyperTreeSpot[],
  fernSpots: { x: number; y: number; z: number; scale: number; rotY: number }[],
  renderer: THREE.WebGPURenderer,
  wind: WindField,
  texLib: HyperTextureLibrary,
): HyperForest {
  const speciesGeos = HYPER_SPECIES.map((sp) => buildHyperSpeciesGeometry(sp));
  const speciesTris: Record<HyperSpecies, [number, number, number]> = {
    oak: speciesGeos[0].tris,
    birch: speciesGeos[1].tris,
    spruce: speciesGeos[2].tris,
    maple: speciesGeos[3].tris,
  };

  // Shared live uniforms
  const uSunDir = uniform(new THREE.Vector3(0.4, 0.4, 0.6).normalize());
  const uSunCol = uniform(new THREE.Color(1, 0.9, 0.75));
  const uWindOn = uniform(1);
  const uSeasonTint = uniform(new THREE.Color(1, 1, 1));
  const uAutumn = uniform(0);
  const uLeafPresence = uniform(1);
  const uDebugMode = uniform(0);
  const uSnow = uniform(0);
  const uWetness = uniform(0);
  const uSssStrength = uniform(1.0);

  const shared = { uSunDir, uSunCol, uSssStrength, uWindOn, uSnow, uSeasonTint, uAutumn, uLeafPresence, uDebugMode };

  const internalSpots: InternalSpot[] = spots.map((s) => {
    const spIdx = HYPER_SPECIES.indexOf(s.species);
    const sg = speciesGeos[spIdx >= 0 ? spIdx : 0];
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(s.x, s.y - 0.08, s.z),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.rotY),
      new THREE.Vector3(s.scaleXZ, s.scaleY, s.scaleXZ),
    );
    return {
      ...s,
      spIdx: spIdx >= 0 ? spIdx : 0,
      radius: sg.radius * Math.max(s.scaleXZ, s.scaleY),
      height: sg.height * s.scaleY,
      matrix: m,
      lastTier: 2,
    };
  });

  const maxPerSp = [0, 0, 0, 0];
  for (const s of internalSpots) maxPerSp[s.spIdx]++;

  const group = new THREE.Group();
  group.name = 'hyper-forest';

  // Material factory shared by LOD0/1/2 of each species
  const makeSpeciesLodMat = (sg: HyperSpeciesGeometry, lodIdx: 0 | 1 | 2) => {
    const bark = texLib.bark[sg.species];
    const fol = texLib.foliage[sg.species];
    const barkAlb = texture(bark.albedo);
    const barkNrm = texture(bark.normal);
    const barkRgh = texture(bark.roughness);
    const leafAlb = texture(fol.albedo);
    const leafNrm = texture(fol.normal);
    const leafDat = texture(fol.data);

    const aFol = attribute<'vec4'>('aFoliage', 'vec4'); // (leafMask, hFrac, branchBend, crownAO)
    const aMeta = attribute<'vec4'>('aTreeMeta', 'vec4'); // (lodFade, rootX, rootZ, seed)
    const lodCol = new THREE.Color(LOD_COLORS[lodIdx]);

    const mat = new THREE.MeshStandardNodeMaterial({
      vertexColors: true,
      roughness: 0.72,
      metalness: 0,
      side: THREE.DoubleSide,
    });
    mat.name = `hyper:${sg.species}:LOD${lodIdx}`;

    // 4-tier hierarchical botanical wind: trunk sway -> bough bob -> twig whip -> leaf flutter
    fx(mat).add({
      id: 'hyper-tree-wind',
      slots: {
        position: (p) => Fn(() => {
          const wv = wind.windAt(vec2(aMeta.y, aMeta.z)).toVar();
          const t = wind.uTime;
          const trunk = aFol.y.mul(aFol.y).mul(0.46);
          const bough = aFol.z.mul(sin(t.mul(1.85).add(aMeta.w.mul(17.0)).add(p.y.mul(0.65))).mul(0.5).add(0.5)).mul(0.18);
          const twig = aFol.z.mul(aFol.z).mul(sin(t.mul(3.9).add(p.x.mul(1.7)).add(p.z.mul(1.5)).add(aMeta.w.mul(29.0)))).mul(0.065);
          const flutter = aFol.x.mul(sin(t.mul(7.2).add(p.x.mul(3.6)).add(p.z.mul(3.1)).add(aMeta.w.mul(41.0)))).mul(0.048);
          const gustAmp = float(1.0).add(wv.z.mul(0.65));
          const amp = trunk.add(bough).add(twig).mul(gustAmp);
          const sway = vec3(
            wv.x.mul(amp).add(flutter.mul(gustAmp)),
            flutter.mul(0.32).add(bough.mul(0.16)),
            wv.y.mul(amp).add(flutter.mul(0.75).mul(gustAmp)),
          ).mul(uWindOn);
          return p.add(sway);
        })(),
      },
    });

    fx(mat).add({
      id: 'hyper-tree-shading',
      slots: {
        color: (prev) => Fn(() => {
          const isLeaf = aFol.x.greaterThan(0.5);
          const camDist = length(cameraPosition.sub(positionWorld));
          const mip = clamp(log2(max(camDist.mul(0.04), 1.0)), 0.0, 2.5);
          const u = uv();
          const bRgb = barkAlb.sample(u).level(mip).rgb;
          const lSmp = leafAlb.sample(u).level(mip);

          // Complementary Bayer 4×4 cross-fade dither
          const thr = bayer4(screenCoordinate.xy);
          const fade = aMeta.x;
          const fadeAbs = abs(fade);
          const dropLod = select(fade.greaterThanEqual(0), fadeAbs.lessThanEqual(thr), fadeAbs.greaterThan(thr));

          // Alpha cutout + winter deciduous leaf drop (bark stays!)
          const leafCut = sg.deciduous
            ? isLeaf.and(uLeafPresence.lessThan(0.05).or(lSmp.a.lessThan(mix(float(0.95), float(0.40), uLeafPresence))))
            : isLeaf.and(lSmp.a.lessThan(0.38));
          Discard(dropLod.or(leafCut));

          // Species-authentic seasonal palettes (luminance remapped so crimson/copper/gold stay deep & saturated!)
          const luma = clamp(dot(lSmp.rgb, vec3(0.30, 0.59, 0.11)).mul(2.15), 0.12, 1.35);
          const autCol = sg.species === 'maple'
            ? mix(vec3(0.88, 0.11, 0.04), vec3(1.18, 0.42, 0.06), aMeta.w)
            : sg.species === 'birch'
              ? mix(vec3(1.05, 0.72, 0.08), vec3(1.22, 0.90, 0.14), aMeta.w)
              : sg.species === 'oak'
                ? mix(vec3(0.68, 0.28, 0.07), vec3(0.96, 0.48, 0.10), aMeta.w)
                : vec3(0.92, 1.0, 0.94);
          const summerCol = prev.rgb.mul(lSmp.rgb).mul(shared.uSeasonTint.rgb).mul(0.84);
          const autumnLeaf = prev.rgb.mul(autCol).mul(luma).mul(0.96);
          const leafCol = mix(summerCol, autumnLeaf, sg.deciduous ? uAutumn : float(0));
          // Rain wetness darkens porous bark slightly for crisp wet contrast
          const barkDark = mix(float(1.0), float(0.68), uWetness);
          const woodCol = prev.rgb.mul(bRgb).mul(barkDark).mul(1.48);
          let rgb = select(isLeaf, leafCol, woodCol).toVar();

          // Snow dusting on upward-facing boughs, trunks & evergreen needles
          const snowUp = smoothstep(0.28, 0.72, normalWorldGeometry.y);
          const snowAmt = snowUp.mul(uSnow).mul(select(isLeaf, sg.deciduous ? float(0.65) : float(0.92), float(0.62)));
          rgb.assign(mix(rgb, vec3(0.90, 0.94, 0.99), snowAmt));

          // Debug visualization
          const inBlend = fadeAbs.lessThan(0.99);
          const dbgLod = select(inBlend, vec3(0.12, 0.95, 1.0), vec3(lodCol.r, lodCol.g, lodCol.b));
          const isLod = uDebugMode.greaterThan(0.5).and(uDebugMode.lessThan(1.5));
          const isNrm = uDebugMode.greaterThan(1.5).and(uDebugMode.lessThan(2.5));
          const isAo = uDebugMode.greaterThan(2.5);
          rgb.assign(select(isLod, dbgLod, select(isNrm, normalWorldGeometry.mul(0.5).add(0.5), select(isAo, vec3(aFol.w), rgb))));
          return vec4(rgb, 1);
        })(),
        normal: () => Fn(() => {
          const isLeaf = aFol.x.greaterThan(0.5);
          const camDist = length(cameraPosition.sub(positionWorld));
          const nFade = float(1.0).sub(smoothstep(18.0, 56.0, camDist));
          const mip = clamp(log2(max(camDist.mul(0.04), 1.0)), 0.0, 2.2);
          const u = uv();
          const bN = barkNrm.sample(u).level(mip).xy.mul(2.0).sub(1.0);
          const lN = leafNrm.sample(u).level(mip).xy.mul(2.0).sub(1.0);
          const nXY = select(isLeaf, lN.mul(0.58), bN.mul(0.92)).mul(nFade);
          const Nw = normalWorldGeometry;
          const upRef = select(abs(Nw.y).greaterThan(0.92), vec3(1, 0, 0), vec3(0, 1, 0));
          const T = normalize(cross(upRef, Nw));
          const B = cross(Nw, T);
          const pertW = normalize(Nw.add(T.mul(nXY.x)).add(B.mul(nXY.y)));
          return normalize(cameraViewMatrix.mul(vec4(pertW, 0)).xyz);
        })(),
        roughness: () => Fn(() => {
          const isLeaf = aFol.x.greaterThan(0.5);
          const camDist = length(cameraPosition.sub(positionWorld));
          const mip = clamp(log2(max(camDist.mul(0.04), 1.0)), 0.0, 2.0);
          const u = uv();
          const bR = barkRgh.sample(u).level(mip).g;
          const lR = leafDat.sample(u).level(mip).g;
          const base = select(isLeaf, lR, bR);
          return clamp(mix(base, float(0.16), uWetness.mul(select(isLeaf, float(0.75), float(0.52)))), 0.12, 0.96);
        })(),
        ao: (prev) => prev.mul(aFol.w),
        // Backlit chlorophyll subsurface scattering modulated by per-texel leaf thickness map & crown AO
        emissive: (prev) => Fn(() => {
          const u = uv();
          const thick = leafDat.sample(u).level(float(1.0)).r;
          const sunUp = smoothstep(-0.02, 0.20, uSunDir.y);
          const V = normalize(cameraPosition.sub(positionWorld));
          const fwdScatter = pow(max(dot(V, uSunDir.negate()), 0.0), 3.6);
          const wrap = max(dot(normalWorldGeometry.negate(), uSunDir), 0.0).mul(0.32);
          const sss = fwdScatter.add(wrap.mul(0.28));
          const mask = aFol.x.mul(thick).mul(aFol.w.mul(0.65).add(0.35));
          const glowTint = sg.species === 'maple'
            ? mix(vec3(0.32, 0.56, 0.12), vec3(0.85, 0.16, 0.03), uAutumn)
            : sg.species === 'birch'
              ? mix(vec3(0.38, 0.64, 0.16), vec3(0.92, 0.68, 0.10), uAutumn)
              : sg.species === 'oak'
                ? mix(vec3(0.28, 0.52, 0.10), vec3(0.68, 0.28, 0.05), uAutumn)
                : vec3(0.16, 0.38, 0.10);
          return prev.add(glowTint.mul(uSunCol).mul(sss).mul(mask).mul(sunUp).mul(uSssStrength).mul(0.72));
        })(),
      },
    });
    return mat;
  };

  // Build InstancedMeshes for LOD0, LOD1, LOD2 per species + 12×12 impostors
  const buckets = speciesGeos.map((sg, spIdx) => {
    const cap = Math.max(1, maxPerSp[spIdx]);
    const tiers = ([0, 1, 2] as const).map((lodIdx) => {
      const geo = sg.lod[lodIdx].clone();
      const metaArr = new Float32Array(cap * 4);
      const metaAttr = new THREE.InstancedBufferAttribute(metaArr, 4);
      metaAttr.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('aTreeMeta', metaAttr);
      const mat = makeSpeciesLodMat(sg, lodIdx);
      const mesh = new THREE.InstancedMesh(geo, mat, cap);
      mesh.castShadow = lodIdx <= 1; // Hero & mid trees cast crisp dappled shadows
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.name = `hyper:${sg.species}:LOD${lodIdx}`;
      group.add(mesh);
      return { mesh, geo, mat, metaAttr, metaArr };
    });
    const imp = buildHyperImpostor(sg, texLib, wind, cap, shared);
    group.add(imp.mesh);
    return { sg, tiers, imp };
  });

  // Understory 3D ferns (single instanced draw sharing wind + backlit SSS!)
  const fernGeo = buildFernClumpGeo();
  const fernMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.56, metalness: 0, side: THREE.DoubleSide });
  const fernAlb = texture(texLib.fern.albedo);
  const fernNrm = texture(texLib.fern.normal);
  const fernDat = texture(texLib.fern.data);
  const aFernFol = attribute<'vec4'>('aFoliage', 'vec4');
  fx(fernMat).add({
    id: 'hyper-fern-wind',
    slots: {
      position: (p) => Fn(() => {
        const wv = wind.windAt(positionWorld.xz).toVar();
        const bend = aFernFol.y.mul(aFernFol.y).mul(0.14);
        return p.add(vec3(wv.x.mul(bend), float(0), wv.y.mul(bend)).mul(uWindOn));
      })(),
    },
  });
  fx(fernMat).add({
    id: 'hyper-fern-shade',
    slots: {
      color: (prev) => Fn(() => {
        const u = uv();
        const s = fernAlb.sample(u).level(float(0));
        Discard(s.a.lessThan(0.36));
        const tint = mix(uSeasonTint.rgb, vec3(0.82, 0.72, 0.34), uAutumn.mul(0.65));
        let rgb = prev.rgb.mul(s.rgb).mul(tint).mul(1.14).toVar();
        const snowAmt = smoothstep(0.35, 0.78, normalWorldGeometry.y).mul(uSnow).mul(0.75);
        rgb.assign(mix(rgb, vec3(0.88, 0.92, 0.98), snowAmt));
        return vec4(rgb, 1);
      })(),
      normal: () => Fn(() => {
        const lN = fernNrm.sample(uv()).level(float(0)).xy.mul(2).sub(1).mul(0.5);
        const Nw = normalWorldGeometry;
        const T = normalize(cross(select(abs(Nw.y).greaterThan(0.92), vec3(1, 0, 0), vec3(0, 1, 0)), Nw));
        const B = cross(Nw, T);
        return normalize(cameraViewMatrix.mul(vec4(normalize(Nw.add(T.mul(lN.x)).add(B.mul(lN.y))), 0)).xyz);
      })(),
      emissive: (prev) => Fn(() => {
        const thick = fernDat.sample(uv()).level(float(0)).r;
        const V = normalize(cameraPosition.sub(positionWorld));
        const fwd = pow(max(dot(V, uSunDir.negate()), 0.0), 2.5);
        const sunUp = smoothstep(-0.02, 0.2, uSunDir.y);
        return prev.add(vec3(0.32, 0.62, 0.14).mul(uSunCol).mul(fwd).mul(thick).mul(sunUp).mul(uSssStrength).mul(0.75));
      })(),
    },
  });
  const fernMesh = new THREE.InstancedMesh(fernGeo, fernMat, Math.max(1, fernSpots.length));
  fernMesh.castShadow = true;
  fernMesh.receiveShadow = true;
  fernMesh.count = fernSpots.length;
  fernMesh.name = 'hyper:ferns';
  {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const sc = new THREE.Vector3();
    const pos = new THREE.Vector3();
    for (let i = 0; i < fernSpots.length; i++) {
      const f = fernSpots[i];
      pos.set(f.x, f.y - 0.04, f.z);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), f.rotY);
      sc.setScalar(f.scale);
      m.compose(pos, q, sc);
      fernMesh.setMatrixAt(i, m);
    }
    fernMesh.instanceMatrix.needsUpdate = true;
  }
  if (fernSpots.length > 0) group.add(fernMesh);

  const frustum = new THREE.Frustum();
  const projScreen = new THREE.Matrix4();
  const sphere = new THREE.Sphere();
  let baked = false;
  let lastStats: HyperForestStats = {
    lod0: 0, lod1: 0, lod2: 0, impostors: 0, culled: 0, total: internalSpots.length, ferns: fernSpots.length, speciesTris,
  };

  return {
    group,
    stats: () => ({ ...lastStats, speciesTris }),
    update(camera, opts) {
      if (!baked) {
        baked = true;
        for (const b of buckets) b.imp.bake(renderer);
      }

      uSunDir.value.copy(opts.sunDir);
      uSunCol.value.copy(opts.sunColor);
      uWindOn.value = opts.windAnim ? 1 : 0;
      const sc = SEASON_CFG[opts.season] ?? SEASON_CFG.Summer;
      uSeasonTint.value.setHex(sc.tint);
      uAutumn.value = sc.autumn;
      uLeafPresence.value = sc.leafPresence;
      uDebugMode.value = DEBUG_CODE[opts.debugMode] ?? 0;
      uSnow.value = Math.max(0, Math.min(1, opts.snow + sc.snowBoost));
      uWetness.value = Math.max(0, Math.min(1, opts.wetness));
      uSssStrength.value = Math.max(0, opts.sssStrength);

      projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(projScreen);
      const cp = camera.position;
      const persp = camera as THREE.PerspectiveCamera;
      const fovScale = 1 / Math.tan(THREE.MathUtils.degToRad((persp.fov || 52) * 0.5));
      const bias = Math.max(0.25, opts.lodBias);
      const thresholds: HyperLodThresholds = {
        t01: 0.045 / bias,  // ~35–45 m for a 6 m tree at bias 1
        t12: 0.011 / bias,  // ~75–85 m
        t23: 0.0038 / bias, // ~125–145 m
      };
      const smoothBand = opts.smoothLod ? 0.14 : 0;

      const cTier = [
        [0, 0, 0, 0],
        [0, 0, 0, 0],
        [0, 0, 0, 0],
        [0, 0, 0, 0],
      ];
      let culled = 0;
      let tLod0 = 0, tLod1 = 0, tLod2 = 0, tImp = 0;

      const pushMesh = (spIdx: number, tier: 0 | 1 | 2, s: InternalSpot, fade: number) => {
        const idx = cTier[spIdx][tier]++;
        const b = buckets[spIdx].tiers[tier];
        b.mesh.setMatrixAt(idx, s.matrix);
        const o = idx * 4;
        b.metaArr[o] = fade;
        b.metaArr[o + 1] = s.x;
        b.metaArr[o + 2] = s.z;
        b.metaArr[o + 3] = s.seed;
      };
      const pushImp = (spIdx: number, s: InternalSpot, fade: number) => {
        const idx = cTier[spIdx][3]++;
        const imp = buckets[spIdx].imp;
        const pArr = imp.poseAttr.array as Float32Array;
        const mArr = imp.metaAttr.array as Float32Array;
        const o = idx * 4;
        pArr[o] = s.x; pArr[o + 1] = s.y - 0.08; pArr[o + 2] = s.z; pArr[o + 3] = s.scaleXZ;
        mArr[o] = s.rotY; mArr[o + 1] = fade; mArr[o + 2] = s.seed; mArr[o + 3] = s.scaleY;
      };

      for (let i = 0; i < internalSpots.length; i++) {
        const s = internalSpots[i];
        if (opts.culling) {
          sphere.center.set(s.x, s.y + s.height * 0.5, s.z);
          sphere.radius = s.radius + 1.4;
          if (!frustum.intersectsSphere(sphere)) {
            culled++;
            continue;
          }
        }
        const dx = s.x - cp.x, dy = s.y + s.height * 0.45 - cp.y, dz = s.z - cp.z;
        const dist2 = Math.max(4, dx * dx + dy * dy + dz * dz);
        const proj = ((s.radius * s.radius) / dist2) * fovScale;
        const w = selectTreeLod(proj, thresholds, s.lastTier, {
          forceLod: opts.forceLod,
          smoothBand,
          impostors: opts.impostors,
        });
        s.lastTier = w.tier;

        if (w.w0 !== 0) pushMesh(s.spIdx, 0, s, w.w0);
        if (w.w1 !== 0) pushMesh(s.spIdx, 1, s, w.w1);
        if (w.w2 !== 0) pushMesh(s.spIdx, 2, s, w.w2);
        if (w.w3 !== 0) pushImp(s.spIdx, s, w.w3);

        if (w.tier === 0) tLod0++;
        else if (w.tier === 1) tLod1++;
        else if (w.tier === 2) tLod2++;
        else tImp++;
      }

      for (let sp = 0; sp < buckets.length; sp++) {
        for (let t = 0; t < 3; t++) {
          const b = buckets[sp].tiers[t];
          b.mesh.count = cTier[sp][t];
          b.mesh.visible = cTier[sp][t] > 0;
          b.mesh.instanceMatrix.needsUpdate = true;
          b.metaAttr.needsUpdate = true;
        }
        const imp = buckets[sp].imp;
        imp.geometry.instanceCount = cTier[sp][3];
        imp.mesh.visible = cTier[sp][3] > 0;
        imp.poseAttr.needsUpdate = true;
        imp.metaAttr.needsUpdate = true;
      }

      lastStats = { lod0: tLod0, lod1: tLod1, lod2: tLod2, impostors: tImp, culled, total: internalSpots.length, ferns: fernSpots.length, speciesTris };
    },
    dispose() {
      for (const sg of speciesGeos) sg.lod.forEach((g) => g.dispose());
      for (const b of buckets) {
        for (const t of b.tiers) { t.geo.dispose(); t.mat.dispose(); }
        b.imp.dispose();
      }
      fernGeo.dispose();
      fernMat.dispose();
    },
  };
}
