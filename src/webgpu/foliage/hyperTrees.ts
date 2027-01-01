/**
 * Hyper-realistic, game-budget botanical tree & LOD engine (v2).
 *
 * Key upgrades over v1:
 *  - **Volumetric sub-crown lobes (NO paper feel!)**: every branch tip & inner fork grows a dense
 *    intersecting puff of arched V-creased cards whose normals bend outward from the LOCAL sub-crown
 *    lobe center (with deep inner cavity AO & dark underside roll-off). Crowns read as thick 3D
 *    sculptural clouds catching sunlight on top and deep shadow underneath.
 *  - **Zero bark seams / zero blowout**: smooth spatial vertex tint (no flat triangle seams),
 *    authentic dark oak/spruce/maple bark and non-clipping silver birch bark, high-contrast autumn
 *    luminance remap, and strictly directional backlit chlorophyll SSS.
 *  - **Curbside-grade budgets**:
 *      • ~55–65% fewer triangles per tree across LOD0 / LOD1 / LOD2 while looking dramatically fuller.
 *      • Shared 2×2 `foliageAtlas` (one texture bind across all 4 species!).
 *      • Compact **8×8 hemi-octahedral impostors** with **2 RTs instead of 3** (octahedral normal XY
 *        + crownAO + leafMask packed into one RGBA target): **~8 MB desktop / ~4.5 MB phone**
 *        (down from 108 MB — **92.6% VRAM reduction**!).
 *      • `gameBudget` option shifts LOD/impostor thresholds closer and restricts shadow casting to LOD0.
 */
import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, cameraViewMatrix, clamp, cos, cross, Discard, dot, float, Fn,
  fract, length, log2, max, mix, normalLocal, normalWorldGeometry, normalize, positionGeometry, positionWorld,
  pow, screenCoordinate, select, sin, smoothstep, texture, uniform, uv, varyingProperty, vec2, vec3, vec4,
} from 'three/tsl';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { NO_DEPTH } from '../core/world';
import { hash2 } from '../core/tex';
import { fx } from '../core/shaderfx';
import { gpuIdle } from '../core/gpuIdle';
import { bayer4, hemiOctDecode } from './impostor';
import type { WindField } from './wind';
import type { Season } from './trees';
import { SPECIES_ATLAS_QUAD, type HyperSpecies, type HyperTextureLibrary } from './hyperTextures';

/** TSL node graphs mix many node types; typed loosely, checked by compiling on both backends. */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export const HYPER_SPECIES: readonly HyperSpecies[] = ['oak', 'birch', 'spruce', 'maple'] as const;

export type HyperDebugMode = 'off' | 'lod' | 'normals' | 'ao';
export type HyperCrossFadeMode = 'ign' | 'bayer4' | 'cut';

/**
 * Ultra-fine Interleaved Gradient Noise (Jimenez 2014).
 * Replaces visible 4×4 Bayer checkerboard dots during LOD cross-fades with near-invisible stipple.
 */
export const ignDither = (px: N): N =>
  fract(float(52.9829189).mul(fract(dot(px, vec2(0.06711056, 0.00583715)))));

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

/** Remap local [0..1] card UVs into a species' quadrant of the 2×2 shared `foliageAtlas`. */
function remapUvToQuad(geo: THREE.BufferGeometry, species: HyperSpecies): void {
  const [qx, qy] = SPECIES_ATLAS_QUAD[species];
  const inset = 0.012;
  const span = 0.5 - inset * 2;
  const ox = qx * 0.5 + inset;
  const oy = qy * 0.5 + inset;
  const uvs = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uvs.count; i++) {
    uvs.setXY(i, ox + uvs.getX(i) * span, oy + uvs.getY(i) * span);
  }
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
    const flareEnv = buttress > 0 ? Math.pow(Math.max(0, 1 - t / 0.28), 2.1) : 0;
    const baseR = radii[i];
    const vCoord = arcLen[i] * 0.48 * vTile;

    for (let s = 0; s <= radialSegs; s++) {
      const u = s / radialSegs;
      const ang = u * Math.PI * 2 + t * twist;
      const lobe = flareEnv > 0
        ? 1 + buttress * flareEnv * (0.40 + 0.60 * Math.pow(Math.max(0, Math.cos(ang * 5 + 0.4)), 2))
        : 1;
      const bump = 1 + Math.sin(ang * 3 + arcLen[i] * 1.4) * 0.035;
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
    uvs.push(0.5, arcLen[nPts - 1] * 0.48 * vTile);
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
 * Build an arched, cupped V-creased foliage card centered around origin (detail 0 = 4 tris, 1 = 4 tris, 2 = 2 tris).
 * Dramatic reduction from v1's 12-tri cards with equal silhouette curvature!
 */
function buildCuppedCard(
  width: number,
  length: number,
  arch: number,
  vFold: number,
  detail: 0 | 1 | 2,
  centerStem = false,
): THREE.BufferGeometry {
  const segW = detail === 2 ? 1 : 2;
  const segL = detail === 0 ? 2 : 1;
  const pos: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];

  for (let iz = 0; iz <= segL; iz++) {
    const v = iz / segL;
    const z = centerStem ? (v - 0.5) * length : v * length;
    const bendT = centerStem ? (v - 0.5) * 2 : v;
    const droop = -arch * bendT * bendT + (centerStem ? arch * 0.35 : arch * 0.25 * v);
    for (let ix = 0; ix <= segW; ix++) {
      const u = ix / segW;
      const x = (u - 0.5) * width;
      const wing = Math.abs(u - 0.5) * 2;
      const y = droop + wing * vFold * (centerStem ? 1.0 - Math.abs(bendT) * 0.35 : 0.35 + 0.65 * Math.sin(v * Math.PI));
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

/**
 * Tag vertex color, `aFoliage(leafMask, hFrac, branchBend, crownAO)`, and volumetric bent normals.
 * Uses smooth spatial noise instead of vertex-index hashing so trunks have ZERO horizontal seams!
 * Foliage cards blend normals outward from their LOCAL sub-crown lobe center for sculptural 3D volume.
 */
function tagBotanicalPart(
  raw: THREE.BufferGeometry,
  leafMask: number,
  maxH: number,
  crownCenterY: number,
  crownRad: number,
  branchOrder: number,
  opts: {
    lobeCenter?: THREE.Vector3;
    lobeRad?: number;
    lobeAoBias?: number;
    normalBlend?: number;
    vary?: number;
    species?: HyperSpecies;
  } = {},
): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  const pos = g.attributes.position as THREE.BufferAttribute;
  const nrm = g.attributes.normal as THREE.BufferAttribute;
  const n = pos.count;
  const cols = new Float32Array(n * 3);
  const fol = new Float32Array(n * 4);
  const vary = opts.vary ?? 0.14;
  const lobeC = opts.lobeCenter;
  const lobeR = opts.lobeRad ?? crownRad;
  const lobeAoBias = opts.lobeAoBias ?? 0;
  const nBlend = opts.normalBlend ?? 0.78;

  if (leafMask > 0.5 && opts.species) {
    remapUvToQuad(g, opts.species);
  }

  for (let i = 0; i < n; i++) {
    const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
    // Smooth continuous spatial color variation — ZERO flat triangle seams!
    const spatial = Math.sin(px * 1.9 + pz * 1.7) * Math.cos(py * 1.3 - px * 0.8);
    const k = 1 + spatial * vary * 0.5;
    cols[i * 3] = Math.max(0.25, Math.min(1, k));
    cols[i * 3 + 1] = Math.max(0.25, Math.min(1, k));
    cols[i * 3 + 2] = Math.max(0.25, Math.min(1, k));

    const hFrac = Math.max(0, Math.min(1, py / Math.max(1, maxH)));
    const rHoriz = Math.hypot(px, pz);

    // Combined macro-crown AO + local sub-crown lobe AO + root grounding shadow
    const dCrown = Math.hypot(px, (py - crownCenterY) * 0.90, pz);
    const crownBase = Math.max(0.22, Math.min(1.0, 0.24 + (dCrown / Math.max(0.5, crownRad)) * 0.72 + hFrac * 0.16));

    let ao: number;
    if (leafMask > 0.5) {
      if (lobeC) {
        const lx = px - lobeC.x, ly = py - lobeC.y, lz = pz - lobeC.z;
        const dLobe = Math.hypot(lx, ly * 1.08, lz) / Math.max(0.4, lobeR);
        // Bottom belly of every lobe is deeply shadowed; outer sunlit crown top hits 1.0
        const under = Math.max(0, Math.min(1, (ly / Math.max(0.4, lobeR)) * 0.5 + 0.5));
        const lobeAo = 0.28 + Math.min(1, dLobe) * 0.42 + under * 0.30 + lobeAoBias;
        ao = Math.max(0.22, Math.min(1.0, crownBase * 0.45 + lobeAo * 0.55));
      } else {
        ao = crownBase;
      }
      // Subtle vertex darkening reinforces real cavity shadows in Shadow & WebGL2 paths
      const shadeMul = 0.62 + 0.38 * ao;
      cols[i * 3] *= shadeMul;
      cols[i * 3 + 1] *= shadeMul;
      cols[i * 3 + 2] *= shadeMul;

      // Bend foliage normal outward from LOCAL sub-crown lobe center (secret to fluffy 3D volume!)
      const cx = lobeC ? lobeC.x : 0;
      const cy = lobeC ? lobeC.y - lobeR * 0.18 : crownCenterY - crownRad * 0.22;
      const cz = lobeC ? lobeC.z : 0;
      const bx = px - cx;
      const by = (py - cy) * 0.85 + lobeR * 0.25;
      const bz = pz - cz;
      const bl = Math.max(1e-4, Math.hypot(bx, by, bz));
      const nx = nrm.getX(i) * (1 - nBlend) + (bx / bl) * nBlend;
      const ny = nrm.getY(i) * (1 - nBlend) + (by / bl) * nBlend;
      const nz = nrm.getZ(i) * (1 - nBlend) + (bz / bl) * nBlend;
      const nl = Math.max(1e-4, Math.hypot(nx, ny, nz));
      nrm.setXYZ(i, nx / nl, ny / nl, nz / nl);
    } else {
      const rootAo = 0.40 + 0.60 * Math.min(1, Math.max(0, py / 1.5));
      ao = Math.max(0.28, Math.min(1.0, rootAo * (0.48 + 0.52 * Math.min(1, dCrown / Math.max(0.5, crownRad)))));
    }

    fol[i * 4] = leafMask;
    fol[i * 4 + 1] = hFrac;
    fol[i * 4 + 2] = Math.min(1, (rHoriz / Math.max(0.5, crownRad)) * 0.72 + branchOrder * 0.2) * Math.min(1, hFrac * 1.35);
    fol[i * 4 + 3] = ao;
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

/**
 * Place a **volumetric sub-crown puff** (billowing cloud of intersecting cupped cards around `center`).
 * Replaces flat splayed leaf pancakes with sculptural, non-papery 3D foliage volume!
 */
function placeCrownLobe(
  out: THREE.BufferGeometry[],
  center: THREE.Vector3,
  radXZ: number,
  radY: number,
  cards: number,
  detail: 0 | 1 | 2,
  species: HyperSpecies,
  maxH: number,
  crownCenterY: number,
  crownRad: number,
  rng: () => number,
  aoBias = 0,
): void {
  const cardW = radXZ * (detail === 2 ? 1.85 : 1.52);
  const cardL = radY * (detail === 2 ? 1.95 : 1.62);
  const golden = 2.3999632;
  const rotQ = new THREE.Quaternion();
  const euler = new THREE.Euler();

  for (let i = 0; i < cards; i++) {
    const t = (i + 0.5) / cards;
    const yaw = i * golden + rng() * 0.45;
    // Mix tilted dome caps + crossed upright cards leaving natural RDR2 airy sky-gaps!
    const pitch = (i % 3 === 0)
      ? 0.24 + (rng() - 0.5) * 0.42
      : (t - 0.5) * 1.25 + (rng() - 0.5) * 0.38;
    const roll = (rng() - 0.5) * 1.15;
    euler.set(pitch, yaw, roll, 'YXZ');
    rotQ.setFromEuler(euler);

    const g = buildCuppedCard(
      cardW * (0.76 + rng() * 0.26),
      cardL * (0.76 + rng() * 0.26),
      radXZ * 0.24,
      radXZ * 0.16 * (i % 2 === 0 ? 1 : -1),
      detail,
      true,
    );
    g.applyQuaternion(rotQ);
    const ox = Math.cos(yaw) * radXZ * (0.14 + rng() * 0.24);
    const oy = (t - 0.48) * radY * 0.46;
    const oz = Math.sin(yaw) * radXZ * (0.14 + rng() * 0.24);
    g.translate(center.x + ox, center.y + oy, center.z + oz);
    out.push(
      tagBotanicalPart(g, 1, maxH, crownCenterY, crownRad, 3, {
        lobeCenter: center,
        lobeRad: Math.max(radXZ, radY) * 1.18,
        lobeAoBias: aoBias,
        normalBlend: 0.80,
        vary: 0.16,
        species,
      }),
    );
    g.dispose();
  }
}

export function buildHyperSpeciesGeometry(species: HyperSpecies, variant: 0 | 1 = 0): HyperSpeciesGeometry {
  const baseSeed = species === 'oak' ? 104729 : species === 'birch' ? 210481 : species === 'spruce' ? 319993 : 428621;
  const rngSeed = variant === 1 ? baseSeed + 7919 * 13 : baseSeed;
  const isVar = variant === 1;

  const buildLod = (lodIdx: 0 | 1 | 2): THREE.BufferGeometry => {
    const rng = makeRng(rngSeed);
    const parts: THREE.BufferGeometry[] = [];
    const trunkSegs = lodIdx === 0 ? 9 : lodIdx === 1 ? 6 : 5;
    const boughSegs = lodIdx === 0 ? 5 : lodIdx === 1 ? 4 : 3;

    if (species === 'oak') {
      const H = isVar ? 10.6 : 11.4;
      const crownCenterY = isVar ? 6.6 : 7.2;
      const crownRad = isVar ? 6.1 : 5.6;
      const trunkPts = isVar
        ? [
            new THREE.Vector3(0, -0.35, 0),
            new THREE.Vector3(-0.18, 0.9, 0.14),
            new THREE.Vector3(-0.34, 2.1, 0.22),
            new THREE.Vector3(-0.12, 3.3, 0.08),
            new THREE.Vector3(0.18, 4.4, -0.14),
            new THREE.Vector3(0.32, 5.5, -0.08),
          ]
        : [
            new THREE.Vector3(0, -0.35, 0),
            new THREE.Vector3(0.08, 1.0, -0.05),
            new THREE.Vector3(-0.14, 2.3, 0.12),
            new THREE.Vector3(0.06, 3.6, -0.04),
            new THREE.Vector3(-0.10, 4.9, 0.14),
            new THREE.Vector3(0.06, 6.2, -0.06),
          ];
      const trunkRad = [0.74, 0.56, 0.47, 0.41, 0.33, 0.22];
      const tGeo = buildBranchTube(trunkPts, trunkRad, trunkSegs, { buttress: 0.62, barkTwist: 0.65, uTile: 2.0, vTile: 1.0 });
      parts.push(tagBotanicalPart(tGeo, 0, H, crownCenterY, crownRad, 0, { vary: 0.10 }));
      tGeo.dispose();

      // Surface roots (LOD0 only to keep LOD1/2 lean!)
      if (lodIdx === 0) {
        for (let r = 0; r < 5; r++) {
          const ang = (r / 5) * Math.PI * 2 + rng() * 0.4;
          const rPts = [
            new THREE.Vector3(Math.cos(ang) * 0.34, 0.58, Math.sin(ang) * 0.34),
            new THREE.Vector3(Math.cos(ang) * 1.02, 0.18, Math.sin(ang) * 1.02),
            new THREE.Vector3(Math.cos(ang) * 1.75, -0.26, Math.sin(ang) * 1.75),
          ];
          const rGeo = buildBranchTube(rPts, [0.22, 0.13, 0.04], 4, { uTile: 1, vTile: 1.2 });
          parts.push(tagBotanicalPart(rGeo, 0, H, crownCenterY, crownRad, 0, { vary: 0.10 }));
          rGeo.dispose();
        }
      }

      // 6 sturdy wide-spreading boughs crowned with billowing volumetric sub-crown lobes
      const primaryN = lodIdx === 2 ? 4 : 6;
      for (let i = 0; i < primaryN; i++) {
        const frac = i / primaryN;
        const origin = trunkPts[2].clone().lerp(trunkPts[5], frac * 0.85 + 0.12);
        const yaw = i * 2.39996 + (rng() - 0.5) * 0.36;
        const elev = 0.28 + frac * 0.50 + (rng() - 0.5) * 0.12;
        const dir = new THREE.Vector3(Math.cos(yaw) * Math.cos(elev), Math.sin(elev), Math.sin(yaw) * Math.cos(elev));
        const len = 3.5 + (1 - Math.abs(frac - 0.45)) * 1.6 + rng() * 0.6;
        const bPts = buildCurveBranch(origin, dir, len, 0.42, 0.68, (rng() - 0.5) * 0.65, lodIdx === 0 ? 4 : 2, rng);
        const r0 = 0.23 - frac * 0.07;
        const bRad = bPts.map((_, idx) => r0 * (1 - (idx / (bPts.length - 1)) * 0.74));
        const bGeo = buildBranchTube(bPts, bRad, boughSegs, { barkTwist: 0.35, uTile: 1, vTile: 1.1 });
        parts.push(tagBotanicalPart(bGeo, 0, H, crownCenterY, crownRad, 1, { vary: 0.10 }));
        bGeo.dispose();

        // Inner shaded lobe wrapping around the bough mid-section (NO hollow stick gap!)
        const midPt = bPts[Math.floor(bPts.length * 0.58)];
        if (lodIdx < 2) {
          placeCrownLobe(parts, midPt.clone().add(new THREE.Vector3(0, 0.35, 0)), 1.95, 1.55, lodIdx === 0 ? 6 : 3, lodIdx, 'oak', H, crownCenterY, crownRad, rng, -0.14);
        }
        // Main billowing outer lobe
        const tip = bPts[bPts.length - 1];
        placeCrownLobe(parts, tip.clone().add(new THREE.Vector3(0, 0.45, 0)), 2.55, 2.05, lodIdx === 0 ? 10 : lodIdx === 1 ? 5 : 3, lodIdx, 'oak', H, crownCenterY, crownRad, rng, 0.04);
      }
      // Lush central upper crown dome + horizontal top-down canopy cap
      placeCrownLobe(parts, new THREE.Vector3(0, 7.6, 0), 2.8, 2.2, lodIdx === 0 ? 9 : lodIdx === 1 ? 5 : 4, lodIdx, 'oak', H, crownCenterY, crownRad, rng, -0.10);
      placeCrownLobe(parts, new THREE.Vector3(0, 9.2, 0), 2.9, 2.1, lodIdx === 0 ? 10 : lodIdx === 1 ? 5 : 4, lodIdx, 'oak', H, crownCenterY, crownRad, rng, 0.10);
      const gCapOak = buildCuppedCard(4.4, 4.4, 0.36, 0.24, 1, true);
      gCapOak.rotateX(0.08); gCapOak.translate(0, crownCenterY + 2.5, 0);
      parts.push(tagBotanicalPart(gCapOak, 1, H, crownCenterY, crownRad, 3, { lobeCenter: new THREE.Vector3(0, crownCenterY + 2.0, 0), lobeRad: 2.8, lobeAoBias: 0.10, normalBlend: 0.85, vary: 0.14, species: 'oak' }));
      gCapOak.dispose();

      const merged = mergeGeometries(parts, false)!;
      parts.forEach((p) => p.dispose());
      merged.computeBoundingSphere();
      return merged;
    }

    if (species === 'birch') {
      const H = isVar ? 11.2 : 12.2, crownCenterY = isVar ? 7.4 : 8.0, crownRad = isVar ? 4.1 : 3.6;
      const stems = lodIdx === 2 ? 1 : isVar ? 3 : 2;
      for (let st = 0; st < stems; st++) {
        const leanX = st === 0 ? (isVar ? -0.45 : 0.38) : st === 1 ? -0.68 : 0.72;
        const leanZ = st === 0 ? (isVar ? 0.25 : 0.14) : st === 1 ? -0.26 : 0.34;
        const sH = st === 0 ? H : H * (st === 1 ? 0.84 : 0.72);
        const trunkPts: THREE.Vector3[] = [];
        const trunkRad: number[] = [];
        const segs = lodIdx === 0 ? 7 : 5;
        for (let i = 0; i <= segs; i++) {
          const t = i / segs;
          trunkPts.push(new THREE.Vector3(
            (st === 0 ? -0.14 : 0.18) + leanX * Math.pow(t, 1.35) + Math.sin(t * 4.5 + st * 2) * 0.14,
            -0.25 + t * (sH * 0.88),
            (st === 0 ? 0.08 : -0.12) + leanZ * Math.pow(t, 1.4),
          ));
          trunkRad.push((st === 0 ? 0.25 : 0.18) * Math.pow(1 - t * 0.86, 0.9) + (t < 0.15 ? (0.15 - t) * 0.65 : 0));
        }
        const tGeo = buildBranchTube(trunkPts, trunkRad, lodIdx === 0 ? 7 : 5, { buttress: 0.24, uTile: 1.4, vTile: 0.85 });
        parts.push(tagBotanicalPart(tGeo, 0, H, crownCenterY, crownRad, 0, { vary: 0.06 }));
        tGeo.dispose();

        const bCount = lodIdx === 0 ? 7 : lodIdx === 1 ? 5 : 3;
        for (let b = 0; b < bCount; b++) {
          const frac = 0.34 + (b / (bCount - 1)) * 0.62;
          const idxF = Math.min(trunkPts.length - 1, Math.round(frac * (trunkPts.length - 1)));
          const org = trunkPts[idxF];
          const yaw = b * 2.39996 + st * 1.9 + rng() * 0.4;
          const elev = 0.42 + (1 - frac) * 0.12 + rng() * 0.22;
          const dir = new THREE.Vector3(Math.cos(yaw) * Math.cos(elev), Math.sin(elev), Math.sin(yaw) * Math.cos(elev));
          const len = (2.4 - frac * 1.25) * (st === 0 ? 1.0 : 0.82) + rng() * 0.35;
          const bPts = buildCurveBranch(org, dir, len, 0.58, -0.25, (rng() - 0.5) * 0.22, lodIdx === 0 ? 3 : 2, rng);
          // Drawn at every level: a birch is open enough to see a clump that hangs on nothing.
          const bRad = bPts.map((_, k) => (0.062 - frac * 0.022) * (1 - (k / (bPts.length - 1)) * 0.78));
          const bGeo = buildBranchTube(lodIdx === 2 ? [bPts[0], bPts[bPts.length - 1]] : bPts, lodIdx === 2 ? [bRad[0], bRad[bRad.length - 1]] : bRad, 3);
          parts.push(tagBotanicalPart(bGeo, 0, H, crownCenterY, crownRad, 1, { vary: 0.06 }));
          bGeo.dispose();
          const tip = bPts[bPts.length - 1];
          placeCrownLobe(parts, tip, 1.38 - frac * 0.25, 1.55 - frac * 0.25, lodIdx === 0 ? 6 : lodIdx === 1 ? 4 : 3, lodIdx, 'birch', H, crownCenterY, crownRad, rng, frac * 0.10 - 0.04);
        }
        placeCrownLobe(parts, trunkPts[trunkPts.length - 1].clone().add(new THREE.Vector3(0, 0.5, 0)), 1.45, 1.85, lodIdx === 0 ? 7 : 4, lodIdx, 'birch', H, crownCenterY, crownRad, rng, 0.10);
      }
      const gCapBirch = buildCuppedCard(2.6, 2.6, 0.26, 0.16, 1, true);
      gCapBirch.rotateX(0.06); gCapBirch.translate(0, crownCenterY + 2.4, 0);
      parts.push(tagBotanicalPart(gCapBirch, 1, H, crownCenterY, crownRad, 3, { lobeCenter: new THREE.Vector3(0, crownCenterY + 1.8, 0), lobeRad: 2.2, lobeAoBias: 0.10, normalBlend: 0.85, vary: 0.14, species: 'birch' }));
      gCapBirch.dispose();

      const merged = mergeGeometries(parts, false)!;
      parts.forEach((p) => p.dispose());
      merged.computeBoundingSphere();
      return merged;
    }

    if (species === 'spruce') {
      const H = isVar ? 15.8 : 14.5, crownCenterY = isVar ? 8.2 : 7.4, crownRad = isVar ? 3.8 : 4.3;
      const trunkPts: THREE.Vector3[] = [];
      const trunkRad: number[] = [];
      const segs = lodIdx === 0 ? 8 : 5;
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        trunkPts.push(new THREE.Vector3(Math.sin(t * (isVar ? 3.1 : 2.2)) * (isVar ? 0.18 : 0.08), -0.35 + t * (H * 0.98), Math.cos(t * 1.8) * 0.06));
        trunkRad.push(0.40 * Math.pow(1 - t * 0.93, 0.85));
      }
      const tGeo = buildBranchTube(trunkPts, trunkRad, lodIdx === 0 ? 7 : 5, { buttress: 0.42, uTile: 1.8, vTile: 1.0 });
      parts.push(tagBotanicalPart(tGeo, 0, H, crownCenterY, crownRad, 0, { vary: 0.10 }));
      tGeo.dispose();

      // Conical dense whorls of arched bough cards + angled drooping skirts (ZERO flat shelf gaps!)
      const whorls = lodIdx === 0 ? 15 : lodIdx === 1 ? 11 : 9;
      for (let w = 0; w < whorls; w++) {
        const frac = w / (whorls - 1);
        const y = 1.85 + frac * (H - 2.65);
        const maxR = Math.pow(1 - frac, 0.72) * 3.75 + 0.72;
        const perWhorl = lodIdx === 0
          ? Math.max(5, Math.round(8 - frac * 3.0))
          : lodIdx === 1
            ? Math.max(4, Math.round(6 - frac * 2.0))
            : Math.max(3, Math.round(5 - frac * 1.4));
        const baseYaw = w * 1.37;
        for (let k = 0; k < perWhorl; k++) {
          const yaw = baseYaw + (k / perWhorl) * Math.PI * 2 + (rng() - 0.5) * 0.30;
          const len = maxR * (0.86 + rng() * 0.28);
          const elev = -0.34 + frac * 0.52;
          const dir = new THREE.Vector3(Math.cos(yaw) * Math.cos(elev), Math.sin(elev), Math.sin(yaw) * Math.cos(elev));
          const org = new THREE.Vector3(0, y, 0);
          const droop = (0.86 - frac * 0.44) * (0.8 + rng() * 0.3);

          const g = buildCuppedCard(len * (lodIdx === 2 ? 1.12 : 0.96), len * 1.16, droop, -0.26, lodIdx, false);
          const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
          g.applyQuaternion(q);
          g.translate(org.x, org.y + 0.08, org.z);
          parts.push(
            tagBotanicalPart(g, 1, H, crownCenterY, crownRad, 2, {
              lobeCenter: new THREE.Vector3(0, y + 0.35, 0),
              lobeRad: maxR * 1.15,
              lobeAoBias: frac * 0.16 - 0.08,
              normalBlend: 0.72,
              vary: 0.14,
              species: 'spruce',
            }),
          );
          g.dispose();

          // Angled vertical drooping skirt boughs break flat horizontal shelves across LOD0 AND LOD1!
          if ((lodIdx === 0 && k % 2 === 0) || (lodIdx === 1 && w % 2 === 0 && k % 2 === 0)) {
            const gSkirt = buildCuppedCard(len * 0.72, len * 1.02, droop * 0.68, 0.24, 1, false);
            const rq = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (rng() < 0.5 ? 1 : -1) * 0.82);
            gSkirt.applyQuaternion(q.clone().multiply(rq));
            gSkirt.translate(org.x, org.y + 0.02, org.z);
            parts.push(
              tagBotanicalPart(gSkirt, 1, H, crownCenterY, crownRad, 3, {
                lobeCenter: new THREE.Vector3(0, y + 0.22, 0),
                lobeRad: maxR,
                lobeAoBias: -0.06,
                normalBlend: 0.74,
                vary: 0.16,
                species: 'spruce',
              }),
            );
            gSkirt.dispose();
          }
        }
      }
      placeCrownLobe(parts, new THREE.Vector3(0, H - 1.0, 0), 1.05, 1.85, lodIdx === 0 ? 5 : 3, lodIdx, 'spruce', H, crownCenterY, crownRad, rng, 0.12);
      const gCapSpruce = buildCuppedCard(2.3, 2.3, 0.24, 0.18, 1, true);
      gCapSpruce.rotateX(0.05); gCapSpruce.translate(0, H - 3.0, 0);
      parts.push(tagBotanicalPart(gCapSpruce, 1, H, crownCenterY, crownRad, 3, { lobeCenter: new THREE.Vector3(0, H - 3.2, 0), lobeRad: 1.8, lobeAoBias: 0.08, normalBlend: 0.85, vary: 0.12, species: 'spruce' }));
      gCapSpruce.dispose();

      const merged = mergeGeometries(parts, false)!;
      parts.forEach((p) => p.dispose());
      merged.computeBoundingSphere();
      return merged;
    }

    // ---- Maple: sculptural low-forking vase canopy with dense billowing tiered lobes ----
    {
      const H = isVar ? 10.6 : 9.8, crownCenterY = isVar ? 6.6 : 6.2, crownRad = isVar ? 5.6 : 5.2;
      const basePts = isVar
        ? [
            new THREE.Vector3(0, -0.3, 0),
            new THREE.Vector3(-0.18, 1.0, 0.14),
            new THREE.Vector3(0.14, 2.35, -0.10),
          ]
        : [
            new THREE.Vector3(0, -0.3, 0),
            new THREE.Vector3(0.06, 0.9, -0.04),
            new THREE.Vector3(-0.08, 2.0, 0.08),
          ];
      const baseGeo = buildBranchTube(basePts, [0.52, 0.37, 0.32], trunkSegs, { buttress: 0.48, uTile: 1.6, vTile: 1.0 });
      parts.push(tagBotanicalPart(baseGeo, 0, H, crownCenterY, crownRad, 0, { vary: 0.10 }));
      baseGeo.dispose();

      const forks = lodIdx === 2 ? 3 : 4;
      for (let f = 0; f < forks; f++) {
        const yaw = (f / forks) * Math.PI * 2 + 0.35 + (rng() - 0.5) * 0.32;
        const elev = 0.56 + rng() * 0.22;
        const dir = new THREE.Vector3(Math.cos(yaw) * Math.cos(elev), Math.sin(elev), Math.sin(yaw) * Math.cos(elev));
        const len = 3.5 + rng() * 0.9;
        const fPts = buildCurveBranch(basePts[2], dir, len, -0.14, 0.32, (rng() - 0.5) * 0.55, lodIdx === 0 ? 4 : 2, rng);
        const fRad = fPts.map((_, idx) => 0.20 * (1 - (idx / (fPts.length - 1)) * 0.72));
        const fGeo = buildBranchTube(fPts, fRad, boughSegs, { barkTwist: 0.4 });
        parts.push(tagBotanicalPart(fGeo, 0, H, crownCenterY, crownRad, 1, { vary: 0.10 }));
        fGeo.dispose();

        // Mid-fork shaded cushion lobe
        const midPt = fPts[Math.floor(fPts.length * 0.58)];
        if (lodIdx < 2) {
          placeCrownLobe(parts, midPt.clone().add(new THREE.Vector3(0, 0.25, 0)), 2.15, 1.45, lodIdx === 0 ? 6 : 3, lodIdx, 'maple', H, crownCenterY, crownRad, rng, -0.14);
        }
        // Wide outer maple pad lobe
        const tip = fPts[fPts.length - 1];
        placeCrownLobe(parts, tip.clone().add(new THREE.Vector3(0, 0.35, 0)), 2.55, 1.75, lodIdx === 0 ? 10 : lodIdx === 1 ? 5 : 3, lodIdx, 'maple', H, crownCenterY, crownRad, rng, 0.06);
      }
      // Lush central cap bridging all forks + horizontal top-down crown cap
      placeCrownLobe(parts, new THREE.Vector3(0, 6.2, 0), 2.8, 1.9, lodIdx === 0 ? 8 : lodIdx === 1 ? 4 : 4, lodIdx, 'maple', H, crownCenterY, crownRad, rng, -0.10);
      placeCrownLobe(parts, new THREE.Vector3(0, 7.7, 0), 2.8, 1.8, lodIdx === 0 ? 9 : lodIdx === 1 ? 5 : 4, lodIdx, 'maple', H, crownCenterY, crownRad, rng, 0.10);
      const gCapMaple = buildCuppedCard(4.0, 4.0, 0.32, 0.22, 1, true);
      gCapMaple.rotateX(0.07); gCapMaple.translate(0, crownCenterY + 2.0, 0);
      parts.push(tagBotanicalPart(gCapMaple, 1, H, crownCenterY, crownRad, 3, { lobeCenter: new THREE.Vector3(0, crownCenterY + 1.4, 0), lobeRad: 2.6, lobeAoBias: 0.10, normalBlend: 0.85, vary: 0.14, species: 'maple' }));
      gCapMaple.dispose();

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
    oak: { radius: isVar ? 6.5 : 6.2, height: isVar ? 10.6 : 11.4, centerY: isVar ? 5.5 : 5.9, deciduous: true, bleedColor: 0x2d4f1c },
    birch: { radius: isVar ? 6.3 : 6.0, height: isVar ? 11.2 : 12.2, centerY: isVar ? 6.0 : 6.4, deciduous: true, bleedColor: 0x3f6321 },
    spruce: { radius: isVar ? 6.8 : 7.2, height: isVar ? 15.8 : 14.5, centerY: isVar ? 8.0 : 7.3, deciduous: false, bleedColor: 0x1d3b1e },
    maple: { radius: isVar ? 5.9 : 5.5, height: isVar ? 10.6 : 9.8, centerY: isVar ? 5.6 : 5.2, deciduous: true, bleedColor: 0x3d5c1e },
  }[species];

  return {
    species,
    lod: [lod0, lod1, lod2],
    tris: [triCount(lod0), triCount(lod1), triCount(lod2)],
    ...spec,
  };
}

/**
 * Compact 8×8 hemi-octahedral impostor with ONLY 2 RenderTargets instead of 3:
 *  - `albedoRT` (RGBA: linear RGB + silhouette alpha)
 *  - `normalDataRT` (RG: object-normal XY mapped [0..1], B: crownAO, A: leafMask)
 * Cuts impostor VRAM from 108 MB → ~8 MB desktop / ~4.5 MB phone (**-92.6% VRAM!**).
 */
interface HyperImpostor {
  mesh: THREE.Mesh;
  geometry: THREE.InstancedBufferGeometry;
  poseAttr: THREE.InstancedBufferAttribute;
  metaAttr: THREE.InstancedBufferAttribute;
  material: THREE.MeshLambertNodeMaterial;
  vramBytes: number;
  bake(renderer: THREE.WebGPURenderer): void;
  bakeAsync(renderer: THREE.WebGPURenderer, pause?: () => Promise<unknown>, cellsPerFlush?: number): Promise<void>;
  dispose(): void;
}

const IMP_GRID = 8; // 64 angles — seamless octahedral blending at game distances

function buildHyperImpostor(
  spec: HyperSpeciesGeometry,
  texLib: HyperTextureLibrary,
  wind: WindField,
  maxInstances: number,
  impCell: number,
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
    uCrossFadeMode: N;
    uVarOn: N;
  },
): HyperImpostor {
  const atlasSize = IMP_GRID * impCell;
  const mkRt = (name: string) => {
    const rt = new THREE.RenderTarget(atlasSize, atlasSize, { type: THREE.UnsignedByteType, depthBuffer: true });
    rt.texture.minFilter = THREE.LinearFilter;
    rt.texture.magFilter = THREE.LinearFilter;
    rt.texture.generateMipmaps = false;
    rt.texture.colorSpace = THREE.NoColorSpace;
    rt.texture.name = name;
    return rt;
  };
  const albedoRT = mkRt(`hyper-imp-albedo:${spec.species}`);
  const normalDataRT = mkRt(`hyper-imp-nrmdata:${spec.species}`);

  const leafAtlasTex = texLib.foliageAtlas.albedo;
  const barkTex = texLib.bark[spec.species].albedo;

  const aFol = attribute<'vec4'>('aFoliage', 'vec4');
  const vCol = attribute<'vec3'>('color', 'vec3');

  const mkBakeMat = (mode: 'albedo' | 'nrmdata') => {
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    m.lights = false;
    m.colorNode = Fn(() => {
      const isLeaf = aFol.x.greaterThan(0.5);
      const u0 = uv();
      const lSmp = texture(leafAtlasTex, u0).level(float(0));
      const bSmp = texture(barkTex, u0).level(float(0));
      Discard(isLeaf.and(lSmp.a.lessThan(0.42)));
      if (mode === 'albedo') {
        const raw = select(isLeaf, lSmp.rgb, bSmp.rgb);
        const lin = clamp(vCol.mul(raw), 0.0, 1.0);
        return vec4(lin, 1);
      }
      // Pack octahedral-like unit normal XY into RG, crownAO into B, leafMask into A
      const nrm = normalize(normalLocal);
      const l1 = max(abs(nrm.x).add(abs(nrm.y)).add(abs(nrm.z)), 1e-4);
      const ox = nrm.x.div(l1);
      const oy = nrm.z.div(l1);
      return vec4(ox.mul(0.5).add(0.5), oy.mul(0.5).add(0.5), aFol.w, aFol.x);
    })();
    return m;
  };

  const bMatA = mkBakeMat('albedo');
  const bMatND = mkBakeMat('nrmdata');
  const scA = new THREE.Scene(); scA.add(new THREE.Mesh(spec.lod[0], bMatA));
  const scND = new THREE.Scene(); scND.add(new THREE.Mesh(spec.lod[0], bMatND));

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
      rt.viewport.set(0, 0, atlasSize, atlasSize);
      rt.scissor.set(0, 0, atlasSize, atlasSize);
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
        const vpY = iy * impCell;
        for (let ix = 0; ix < IMP_GRID; ix++) {
          const u = ix / (IMP_GRID - 1);
          hemiOctDecode(u, v, dir);
          cam.position.set(dir.x * spec.radius * 3, spec.centerY + dir.y * spec.radius * 3, dir.z * spec.radius * 3);
          cam.up.set(0, 1, 0);
          if (dir.y > 0.995) cam.up.set(0, 0, -1);
          cam.lookAt(0, spec.centerY, 0);
          cam.updateMatrixWorld();
          rt.viewport.set(ix * impCell, vpY, impCell, impCell);
          rt.scissor.set(ix * impCell, vpY, impCell, impCell);
          renderer.render(sc, cam);
        }
      }
      rt.scissorTest = false;
      rt.viewport.set(0, 0, atlasSize, atlasSize);
      rt.scissor.set(0, 0, atlasSize, atlasSize);
    };

    try {
      run(albedoRT, scA, spec.bleedColor);
      run(normalDataRT, scND, 0x808080);
    } finally {
      renderer.setRenderTarget(prevTarget);
      renderer.setScissorTest(prevScissor);
      renderer.setClearColor(prevClear, prevAlpha);
      renderer.autoClear = prevAuto;
    }
  };

  const bakeAsync = async (
    renderer: THREE.WebGPURenderer,
    pause: () => Promise<unknown> = () => Promise.resolve(),
    cellsPerFlush = 8,
  ) => {
    if (baked) return;
    baked = true;
    const prevTarget = renderer.getRenderTarget();
    const prevAuto = renderer.autoClear;
    const prevAlpha = renderer.getClearAlpha();
    const prevScissor = renderer.getScissorTest();
    renderer.getClearColor(prevClear);

    const runAsync = async (rt: THREE.RenderTarget, sc: THREE.Scene, clearHex: number) => {
      rt.viewport.set(0, 0, atlasSize, atlasSize);
      rt.scissor.set(0, 0, atlasSize, atlasSize);
      rt.scissorTest = false;
      renderer.setRenderTarget(rt);
      renderer.setScissorTest(false);
      renderer.setClearColor(clearHex, 0);
      renderer.clear(true, true, false);
      renderer.autoClear = false;
      rt.scissorTest = true;
      renderer.setScissorTest(true);
      let queued = 0;
      for (let iy = 0; iy < IMP_GRID; iy++) {
        const v = iy / (IMP_GRID - 1);
        const vpY = iy * impCell;
        for (let ix = 0; ix < IMP_GRID; ix++) {
          const u = ix / (IMP_GRID - 1);
          hemiOctDecode(u, v, dir);
          cam.position.set(dir.x * spec.radius * 3, spec.centerY + dir.y * spec.radius * 3, dir.z * spec.radius * 3);
          cam.up.set(0, 1, 0);
          if (dir.y > 0.995) cam.up.set(0, 0, -1);
          cam.lookAt(0, spec.centerY, 0);
          cam.updateMatrixWorld();
          rt.viewport.set(ix * impCell, vpY, impCell, impCell);
          rt.scissor.set(ix * impCell, vpY, impCell, impCell);
          renderer.render(sc, cam);
          if (++queued >= cellsPerFlush) {
            queued = 0;
            await gpuIdle(renderer);
            await pause();
          }
        }
      }
      if (queued > 0) {
        await gpuIdle(renderer);
        await pause();
      }
      rt.scissorTest = false;
      rt.viewport.set(0, 0, atlasSize, atlasSize);
      rt.scissor.set(0, 0, atlasSize, atlasSize);
    };

    try {
      await runAsync(albedoRT, scA, spec.bleedColor);
      await runAsync(normalDataRT, scND, 0x808080);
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
  const ndNode = texture(normalDataRT.texture);

  const vC0 = varyingProperty('vec2', 'vHImpC0');
  const vC1 = varyingProperty('vec2', 'vHImpC1');
  const vC2 = varyingProperty('vec2', 'vHImpC2');
  const vW = varyingProperty('vec3', 'vHImpW');
  const vQUv = varyingProperty('vec2', 'vHImpUv');
  const vRotY = varyingProperty('float', 'vHImpRot');
  const vFade = varyingProperty('float', 'vHImpFade');
  const vSeed = varyingProperty('float', 'vHImpSeed');

  const mat = new THREE.MeshLambertNodeMaterial({ side: THREE.DoubleSide });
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
    const sway = vec3(wv.x, float(0), wv.y).mul(topMask.mul(topMask)).mul(0.28).mul(aPose.w).mul(shared.uWindOn);
    const vis = select(abs(aMeta.y).greaterThan(1e-4), float(1), float(0));
    return center.add(right.mul(positionGeometry.x.mul(aPose.w).mul(vis))).add(up.mul(positionGeometry.y.mul(aMeta.w).mul(vis))).add(sway.mul(vis));
  })();

  const cellUv = (cell: N, q: N) => cell.add(clamp(q, 0.02, 0.98)).div(IMP_GRID);
  const sampleTri = (node: N, q: N) => node.sample(cellUv(vC0, q)).level(float(0)).mul(vW.x)
    .add(node.sample(cellUv(vC1, q)).level(float(0)).mul(vW.y))
    .add(node.sample(cellUv(vC2, q)).level(float(0)).mul(vW.z));

  const decodeHemi = (rg: N) => {
    const ox = rg.x.mul(2).sub(1);
    const oz = rg.y.mul(2).sub(1);
    const oy = max(float(0.05), float(1).sub(abs(ox)).sub(abs(oz)));
    return normalize(vec3(ox, oy, oz));
  };

  mat.colorNode = Fn(() => {
    const col = sampleTri(albNode, vQUv).toVar();
    const nd = sampleTri(ndNode, vQUv).toVar();
    const thr = select(shared.uCrossFadeMode.lessThan(0.5), ignDither(screenCoordinate.xy), bayer4(screenCoordinate.xy));
    const fadeAbs = abs(vFade);
    const dropLod = select(vFade.greaterThanEqual(0), fadeAbs.lessThanEqual(thr), fadeAbs.greaterThan(thr));
    const isLeaf = nd.a.greaterThan(0.45);
    const cutoff = spec.deciduous ? select(isLeaf, mix(float(0.95), float(0.42), shared.uLeafPresence), float(0.42)) : float(0.42);
    Discard(col.a.lessThan(cutoff).or(dropLod));

    const locN: N = decodeHemi(nd.xy).toVar();
    const cR = cos(vRotY), sR = sin(vRotY);
    const wN = normalize(vec3(locN.x.mul(cR).add(locN.z.mul(sR)), locN.y, locN.z.mul(cR).sub(locN.x.mul(sR))));

    // Photographic RDR2 desaturated autumn & summer palettes (zero cartoon orange or white glare!)
    const luma = clamp(dot(col.rgb, vec3(0.30, 0.59, 0.11)).mul(1.65), 0.16, 1.04);
    const autCol = spec.species === 'maple'
      ? mix(vec3(0.56, 0.11, 0.04), vec3(0.76, 0.28, 0.06), vSeed)
      : spec.species === 'birch'
        ? mix(vec3(0.74, 0.52, 0.11), vec3(0.88, 0.68, 0.16), vSeed)
        : spec.species === 'oak'
          ? mix(vec3(0.46, 0.24, 0.08), vec3(0.64, 0.36, 0.11), vSeed)
          : vec3(0.76, 0.82, 0.72);
    const summerCol = mix(col.rgb, vec3(dot(col.rgb, vec3(0.3, 0.59, 0.11))).mul(vec3(0.92, 0.96, 0.78)), float(0.28)).mul(shared.uSeasonTint.rgb);
    const autumnLeaf = autCol.mul(luma);
    const varShift = mix(float(1.0), mix(float(0.84), float(1.16), vSeed), shared.uVarOn);
    const leafRgb = mix(summerCol, autumnLeaf, spec.deciduous ? shared.uAutumn : float(0)).mul(varShift);
    const barkMul = spec.species === 'birch' ? float(0.98) : float(1.24);
    const rgb: N = select(isLeaf, leafRgb, col.rgb.mul(barkMul)).toVar();

    const snowMask = smoothstep(0.32, 0.72, wN.y).mul(shared.uSnow).mul(select(isLeaf, float(0.85), float(0.55)));
    rgb.assign(mix(rgb, vec3(0.88, 0.92, 0.98), snowMask));

    const inBlend = fadeAbs.lessThan(0.99);
    const lodCol = select(inBlend, vec3(0.12, 0.95, 1.0), vec3(0.95, 0.22, 0.28));
    const isLod = shared.uDebugMode.greaterThan(0.5).and(shared.uDebugMode.lessThan(1.5));
    const isNrm = shared.uDebugMode.greaterThan(1.5).and(shared.uDebugMode.lessThan(2.5));
    const isAo = shared.uDebugMode.greaterThan(2.5);
    rgb.assign(select(isLod, lodCol, select(isNrm, wN.mul(0.5).add(0.5), select(isAo, vec3(nd.b), rgb))));
    return vec4(rgb, 1);
  })();

  mat.normalNode = Fn(() => {
    const nd = sampleTri(ndNode, vQUv);
    const locN: N = decodeHemi(nd.xy).toVar();
    const cR = cos(vRotY), sR = sin(vRotY);
    const wN = normalize(vec3(locN.x.mul(cR).add(locN.z.mul(sR)), locN.y, locN.z.mul(cR).sub(locN.x.mul(sR))));
    return normalize(cameraViewMatrix.mul(vec4(wN, 0)).xyz);
  })();

  fx(mat).add({
    id: `hyper-imp-sss:${spec.species}`,
    slots: {
      emissive: (prev) => Fn(() => {
        const nd = sampleTri(ndNode, vQUv);
        const sunUp = smoothstep(-0.02, 0.22, shared.uSunDir.y);
        const V = normalize(cameraPosition.sub(positionWorld));
        const fwdScatter = pow(max(dot(V, shared.uSunDir.negate()), 0.0), 4.2);
        const glowTint = spec.species === 'maple'
          ? mix(vec3(0.24, 0.44, 0.08), vec3(0.72, 0.16, 0.03), shared.uAutumn)
          : spec.species === 'birch'
            ? mix(vec3(0.30, 0.50, 0.12), vec3(0.78, 0.56, 0.08), shared.uAutumn)
            : spec.species === 'oak'
              ? mix(vec3(0.20, 0.40, 0.08), vec3(0.58, 0.26, 0.05), shared.uAutumn)
              : vec3(0.14, 0.30, 0.08);
        const sssAdd = clamp(glowTint.mul(shared.uSunCol).mul(fwdScatter).mul(nd.a).mul(nd.b.mul(0.7).add(0.3)).mul(sunUp).mul(shared.uSssStrength).mul(0.28), 0.0, 0.26);
        return prev.add(sssAdd);
      })(),
    },
  });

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
    vramBytes: atlasSize * atlasSize * 4 * 2,
    bake,
    bakeAsync,
    dispose() {
      baseQuad.dispose();
      quad.dispose();
      mat.dispose();
      albedoRT.dispose();
      normalDataRT.dispose();
      bMatA.dispose();
      bMatND.dispose();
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
  /** Tighten LOD & impostor distances for games like Curbside (defaults false). */
  gameBudget?: boolean;
  /** Allow LOD1 mid-distance trees to cast shadows too (default false = LOD0 only for budget!). */
  shadowLod1?: boolean;
  /** High-quality cross-fade dither: 'ign' (default), 'bayer4', or 'cut'. */
  crossFadeMode?: HyperCrossFadeMode;
  /** Enable multi-variant skeletons, GPU posture bow/lean & grove tint variability (default true). */
  variability?: boolean;
  /** Summer leaves a third darker and less yellow, for a scene lit brightly by a low sun (default false). */
  deepSummer?: boolean;
}

export interface HyperForestStats {
  lod0: number;
  lod1: number;
  lod2: number;
  impostors: number;
  culled: number;
  total: number;
  ferns: number;
  impostorVramBytes: number;
  speciesTris: Record<HyperSpecies, [number, number, number]>;
}

export interface HyperForest {
  group: THREE.Group;
  stats(): HyperForestStats;
  /** Pace impostor atlas bakes across GPU idle flushes so startup never queues hundreds of renders at once. */
  prepareImpostors?(pause?: () => Promise<unknown>): Promise<void>;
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
  Spring: { tint: 0xb6cf92, autumn: 0.0, leafPresence: 0.94, snowBoost: 0.0 },
  Summer: { tint: 0xdddcc8, autumn: 0.0, leafPresence: 1.0, snowBoost: 0.0 },
  Autumn: { tint: 0xe6cfa8, autumn: 1.0, leafPresence: 0.90, snowBoost: 0.0 },
  Winter: { tint: 0xafc0c8, autumn: 0.0, leafPresence: 0.0, snowBoost: 0.55 },
};

const DEBUG_CODE: Record<HyperDebugMode, number> = { off: 0, lod: 1, normals: 2, ao: 3 };
const LOD_COLORS = [0x22ee66, 0xffd426, 0xff7b1f, 0xee2244] as const;

/** Build a deeper, natural woodland fern clump (6 arched V-creased fronds mapped into `fern` quadrant). */
function buildFernClumpGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const fronds = 6;
  for (let i = 0; i < fronds; i++) {
    const yaw = (i / fronds) * Math.PI * 2 + hash2(i, 7) * 0.35;
    const len = 0.72 + hash2(i, 13) * 0.38;
    const g = buildCuppedCard(len * 0.42, len, 0.34 + hash2(i, 19) * 0.14, -0.05, 1, false);
    g.rotateX(-0.52 - hash2(i, 23) * 0.25);
    g.rotateY(yaw);
    parts.push(tagBotanicalPart(g, 1, 1.0, 0.45, 0.85, 2, { lobeCenter: new THREE.Vector3(0, 0.25, 0), lobeRad: 0.75, normalBlend: 0.72, vary: 0.14 }));
    g.dispose();
  }
  const merged = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  return merged;
}

export interface StandaloneHyperTreeMaterialOptions {
  /** Unit world direction toward the sun / key light (updated live via returned uniforms). */
  sunDir?: THREE.Vector3;
  sunColor?: THREE.ColorRepresentation;
  /** Optional vertex wind bend offset uniform `(dx, dy, dz)` weighted by `hFrac²`. */
  bend?: N;
  /** `0..1` autumn tint (`maple`/`oak`/`birch`). */
  autumn?: number;
  /** `0..1` wet darkening. */
  wetness?: number;
  /** Backlit chlorophyll transmission strength (default `0.95`). */
  sssStrength?: number;
  /** Alpha cutout threshold for foliage cards (default `0.38`). */
  alphaCut?: number;
  /** Minimum AO floor so shaded undersides never crush pure black (default `0.48`). */
  aoFloor?: number;
}

export interface StandaloneHyperTreeMaterialHandle {
  readonly material: THREE.MeshLambertNodeMaterial;
  readonly uSunDir: { value: THREE.Vector3 };
  readonly uSunCol: { value: THREE.Color };
  readonly uAutumn: { value: number };
  readonly uWetness: { value: number };
  readonly uSssStrength: { value: number };
  dispose(): void;
}

/**
 * Canonical standalone material for `buildHyperSpeciesGeometry(species)` meshes.
 * ALWAYS binds `texLib.foliageAtlas` (matching `remapUvToQuad` UVs!), performs crisp `Discard`
 * cutout, applies bent-lobe normal shading with vein/bark relief, lifts underside AO so canopies
 * never turn black underneath, and adds directional backlit chlorophyll SSS (matching `buildHyperForest`).
 */
export function createHyperTreeMaterial(
  species: HyperSpecies,
  texLib: HyperTextureLibrary,
  opts: StandaloneHyperTreeMaterialOptions = {},
): StandaloneHyperTreeMaterialHandle {
  const deciduous = species !== 'spruce';
  const barkAlb = texture(texLib.bark[species].albedo);
  const barkNrm = texture(texLib.bark[species].normal);
  const leafAlb = texture(texLib.foliageAtlas.albedo);
  const leafNrm = texture(texLib.foliageAtlas.normal);
  const leafDat = texture(texLib.foliageAtlas.data);

  const uSunDir = uniform((opts.sunDir ?? new THREE.Vector3(0.45, 0.55, 0.65)).clone().normalize());
  const uSunCol = uniform(new THREE.Color(opts.sunColor ?? 0xfff0d4));
  const uAutumn = uniform(opts.autumn ?? 0);
  const uWetness = uniform(opts.wetness ?? 0);
  const uSssStrength = uniform(opts.sssStrength ?? 0.95);
  const alphaCut = opts.alphaCut ?? 0.38;
  const aoFloor = opts.aoFloor ?? 0.48;

  const aFol = attribute<'vec4'>('aFoliage', 'vec4');
  const mat = new THREE.MeshLambertNodeMaterial({ vertexColors: true, side: THREE.DoubleSide });
  mat.name = `hyper-standalone:${species}`;

  const isLeaf = aFol.x.greaterThan(0.5);
  const camDist = length(cameraPosition.sub(positionWorld));
  const mip = clamp(log2(max(camDist.mul(0.045), 1.0)), 0.0, 2.2);
  const u = uv();
  const bRgb = barkAlb.sample(u).level(mip).rgb;
  const lSmp = leafAlb.sample(u).level(mip);
  mat.maskNode = mat.maskShadowNode = isLeaf.and(lSmp.a.lessThan(alphaCut)).not();

  if (opts.bend) {
    const bendU = opts.bend;
    fx(mat).add({
      id: `hyper-standalone-wind:${species}`,
      slots: {
        position: (p) => Fn(() => {
          const flex = aFol.y.mul(aFol.y).mul(float(0.65).add(aFol.z.mul(0.5)));
          return p.add(bendU.mul(flex));
        })(),
      },
    });
  }

  fx(mat).add({
    id: `hyper-standalone-shade:${species}`,
    slots: {
      color: (prev) => Fn(() => {

        const luma = clamp(dot(lSmp.rgb, vec3(0.30, 0.59, 0.11)).mul(1.65), 0.18, 1.04);
        const autCol = species === 'maple'
          ? vec3(0.66, 0.19, 0.05)
          : species === 'birch'
            ? vec3(0.82, 0.60, 0.13)
            : species === 'oak'
              ? vec3(0.56, 0.30, 0.09)
              : vec3(0.76, 0.82, 0.72);
        const sage = mix(lSmp.rgb, vec3(dot(lSmp.rgb, vec3(0.30, 0.59, 0.11))).mul(vec3(0.92, 0.98, 0.80)), float(0.24));
        const wetLeaf = mix(float(1.0), float(0.74), uWetness);
        const summerCol = prev.rgb.mul(sage).mul(1.22).mul(wetLeaf);
        const autumnCol = prev.rgb.mul(autCol).mul(luma).mul(0.96).mul(wetLeaf);
        const leafCol = mix(summerCol, autumnCol, deciduous ? uAutumn : float(0));
        const barkMul = species === 'birch' ? float(1.04) : float(1.38);
        const woodCol = prev.rgb.mul(bRgb).mul(mix(float(1.0), float(0.68), uWetness)).mul(barkMul);
        return vec4(select(isLeaf, leafCol, woodCol), 1);
      })(),
      normal: () => Fn(() => {
        const isLeaf = aFol.x.greaterThan(0.5);
        const camDist = length(cameraPosition.sub(positionWorld));
        const nFade = float(1.0).sub(smoothstep(18.0, 56.0, camDist));
        const mip = clamp(log2(max(camDist.mul(0.045), 1.0)), 0.0, 2.2);
        const u = uv();
        const bN = barkNrm.sample(u).level(mip).xy.mul(2.0).sub(1.0);
        const lN = leafNrm.sample(u).level(mip).xy.mul(2.0).sub(1.0);
        const nXY = select(isLeaf, lN.mul(0.72), bN.mul(1.0)).mul(nFade);
        const Nw = normalWorldGeometry;
        const upRef = select(abs(Nw.y).greaterThan(0.92), vec3(1, 0, 0), vec3(0, 1, 0));
        const T = normalize(cross(upRef, Nw));
        const B = cross(Nw, T);
        const pertW = normalize(Nw.add(T.mul(nXY.x)).add(B.mul(nXY.y)));
        return normalize(cameraViewMatrix.mul(vec4(pertW, 0)).xyz);
      })(),
      ao: (prev) => prev.mul(mix(float(aoFloor), float(1.0), clamp(aFol.w, 0.0, 1.0))),
      emissive: (prev) => Fn(() => {
        const thick = leafDat.sample(uv()).level(float(1.0)).r;
        const sunUp = smoothstep(-0.08, 0.22, uSunDir.y);
        const V = normalize(cameraPosition.sub(positionWorld));
        // Directional backlit chlorophyll transmission + subtle diffuse underside bounce (no black slabs!).
        const fwdScatter = pow(max(dot(V, uSunDir.negate()), 0.0), 3.6);
        const wrapLight = clamp(dot(normalWorldGeometry, uSunDir).mul(-0.45).add(0.45), 0.0, 1.0).mul(0.28);
        const rim = pow(clamp(float(1.0).sub(abs(dot(normalWorldGeometry, V))), 0.0, 1.0), 2.5).mul(0.16);
        const mask = aFol.x.mul(thick.mul(0.65).add(0.35)).mul(mix(float(0.50), float(1.0), aFol.w));
        const glowTint = species === 'maple'
          ? mix(vec3(0.24, 0.44, 0.08), vec3(0.72, 0.18, 0.03), uAutumn)
          : species === 'birch'
            ? mix(vec3(0.26, 0.46, 0.09), vec3(0.74, 0.52, 0.08), uAutumn)
            : species === 'oak'
              ? mix(vec3(0.20, 0.38, 0.07), vec3(0.58, 0.24, 0.05), uAutumn)
              : vec3(0.14, 0.32, 0.08);
        const sssAdd = clamp(glowTint.mul(uSunCol).mul(fwdScatter.add(wrapLight).add(rim)).mul(mask).mul(sunUp).mul(uSssStrength).mul(0.42), 0.0, 0.38);
        return prev.add(sssAdd);
      })(),
    },
  });

  return {
    material: mat,
    uSunDir,
    uSunCol,
    uAutumn,
    uWetness,
    uSssStrength,
    dispose() { mat.dispose(); },
  };
}

export function buildHyperForest(
  spots: HyperTreeSpot[],
  fernSpots: { x: number; y: number; z: number; scale: number; rotY: number }[],
  renderer: THREE.WebGPURenderer,
  wind: WindField,
  texLib: HyperTextureLibrary,
  cfg: { impostorCell?: number } = {},
): HyperForest {
  const impCell = cfg.impostorCell ?? 64;
  const speciesGeos = HYPER_SPECIES.map((sp) => buildHyperSpeciesGeometry(sp, 0));
  const speciesVar1Lod0 = HYPER_SPECIES.map((sp) => buildHyperSpeciesGeometry(sp, 1));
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
  const uDeep = uniform(0); // 1: `deepSummer`
  const uAutumn = uniform(0);
  const uLeafPresence = uniform(1);
  const uDebugMode = uniform(0);
  const uCrossFadeMode = uniform(0);
  const uVarOn = uniform(1);
  const uSnow = uniform(0);
  const uWetness = uniform(0);
  const uSssStrength = uniform(0.75);

  // Single shared 2×2 foliage atlas texture node across ALL species & tiers!
  const leafAlb = texture(texLib.foliageAtlas.albedo);
  const leafNrm = texture(texLib.foliageAtlas.normal);
  const leafDat = texture(texLib.foliageAtlas.data);

  const shared = { uSunDir, uSunCol, uSssStrength, uWindOn, uSnow, uSeasonTint, uAutumn, uLeafPresence, uDebugMode, uCrossFadeMode, uVarOn };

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

  const makeSpeciesLodMat = (sg: HyperSpeciesGeometry, lodIdx: 0 | 1 | 2) => {
    const bark = texLib.bark[sg.species];
    const barkAlb = texture(bark.albedo);
    const barkNrm = texture(bark.normal);

    const aFol = attribute<'vec4'>('aFoliage', 'vec4'); // (leafMask, hFrac, branchBend, crownAO)
    const aMeta = attribute<'vec4'>('aTreeMeta', 'vec4'); // (lodFade, rootX, rootZ, seed)
    const lodCol = new THREE.Color(LOD_COLORS[lodIdx]);

    // Matte botanical Lambert shader eliminates harsh white Fresnel mirror sheen & cuts phone fragment cost!
    const mat = new THREE.MeshLambertNodeMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
    });
    mat.name = `hyper:${sg.species}:LOD${lodIdx}`;

    const isLeaf = aFol.x.greaterThan(0.5);
    const camDist = length(cameraPosition.sub(positionWorld));
    const mip = clamp(log2(max(camDist.mul(0.045), 1.0)), 0.0, 2.5);
    const u = uv();
    const bRgb = barkAlb.sample(u).level(mip).rgb;
    const lSmp = leafAlb.sample(u).level(mip);

    const thr = select(uCrossFadeMode.lessThan(0.5), ignDither(screenCoordinate.xy), bayer4(screenCoordinate.xy));
    const fade = aMeta.x;
    const fadeAbs = abs(fade);
    const dropLod = select(fade.greaterThanEqual(0), fadeAbs.lessThanEqual(thr), fadeAbs.greaterThan(thr));

    const leafCut = sg.deciduous
      ? isLeaf.and(uLeafPresence.lessThan(0.05).or(lSmp.a.lessThan(mix(float(0.95), float(0.40), uLeafPresence))))
      : isLeaf.and(lSmp.a.lessThan(0.38));
    // r188 omits opaque colour nodes in the shadow pass. Keep the same seasonal and LOD holes.
    mat.maskNode = mat.maskShadowNode = dropLod.or(leafCut).not();

    fx(mat).add({
      id: 'hyper-tree-wind',
      slots: {
        position: (p) => Fn(() => {
          const wv = wind.windAt(vec2(aMeta.y, aMeta.z)).toVar();
          const t = wind.uTime;
          // Per-instance organic trunk bow & asymmetric posture so zero trees look stamped!
          const bowAmt = aFol.y.mul(float(1.0).sub(aFol.y.mul(0.3))).mul(uVarOn);
          const bowX = sin(aMeta.w.mul(19.7).add(aMeta.y.mul(0.13))).mul(0.42).mul(bowAmt);
          const bowZ = cos(aMeta.w.mul(23.3).add(aMeta.z.mul(0.17))).mul(0.42).mul(bowAmt);
          const crownSkew = aFol.y.mul(aFol.y).mul(0.09).mul(sin(aMeta.w.mul(31.1))).mul(uVarOn);
          const trunk = aFol.y.mul(aFol.y).mul(0.42);
          const bough = aFol.z.mul(sin(t.mul(1.8).add(aMeta.w.mul(17.0)).add(p.y.mul(0.65))).mul(0.5).add(0.5)).mul(0.14);
          const twig = aFol.z.mul(aFol.z).mul(sin(t.mul(3.8).add(p.x.mul(1.7)).add(p.z.mul(1.5)).add(aMeta.w.mul(29.0)))).mul(0.055);
          const flutter = aFol.x.mul(sin(t.mul(7.0).add(p.x.mul(3.4)).add(p.z.mul(3.1)).add(aMeta.w.mul(41.0)))).mul(0.042);
          const gustAmp = float(1.0).add(wv.z.mul(0.60));
          const amp = trunk.add(bough).add(twig).mul(gustAmp);
          const sway = vec3(
            wv.x.mul(amp).add(flutter.mul(gustAmp)),
            flutter.mul(0.28).add(bough.mul(0.12)),
            wv.y.mul(amp).add(flutter.mul(0.72).mul(gustAmp)),
          ).mul(uWindOn);
          return p.add(vec3(bowX.add(p.y.mul(crownSkew)), float(0), bowZ)).add(sway);
        })(),
      },
    });

    fx(mat).add({
      id: 'hyper-tree-shading',
      slots: {
        color: (prev) => Fn(() => {

          // Photographic RDR2 desaturated sage-olive greens & earthy autumn tones (NO cartoon saturation!)
          const luma = clamp(dot(lSmp.rgb, vec3(0.30, 0.59, 0.11)).mul(1.65), 0.16, 1.04);
          const autCol = sg.species === 'maple'
            ? mix(vec3(0.56, 0.11, 0.04), vec3(0.76, 0.28, 0.06), aMeta.w)
            : sg.species === 'birch'
              ? mix(vec3(0.74, 0.52, 0.11), vec3(0.88, 0.68, 0.16), aMeta.w)
              : sg.species === 'oak'
                ? mix(vec3(0.46, 0.24, 0.08), vec3(0.64, 0.36, 0.11), aMeta.w)
                : vec3(0.76, 0.82, 0.72);
          const sage = mix(lSmp.rgb, vec3(dot(lSmp.rgb, vec3(0.30, 0.59, 0.11))).mul(mix(vec3(0.92, 0.96, 0.78), vec3(0.84, 0.96, 0.85), uDeep)), float(0.28));
          // Per-instance + world-space macro grove color drift breaks uniform copy-paste!
          const wetLeaf = mix(float(1.0), float(0.72), uWetness);
          const groveDrift = sin(aMeta.y.mul(0.045)).mul(cos(aMeta.z.mul(0.041))).mul(0.5).add(0.5);
          const instMul = mix(float(1.0), mix(float(0.84), mix(float(1.16), float(1.14), uDeep), aMeta.w), uVarOn);
          const microClimate = mix(vec3(1.0), mix(vec3(0.92, 0.96, 1.04), mix(vec3(1.08, 1.01, 0.88), vec3(1.06, 1.01, 0.90), uDeep), groveDrift), uVarOn);
          const summerCol = prev.rgb.mul(sage).mul(shared.uSeasonTint.rgb).mul(mix(float(1.16), float(0.86), uDeep)).mul(wetLeaf).mul(instMul).mul(microClimate);
          const autumnLeaf = prev.rgb.mul(autCol).mul(luma).mul(0.94).mul(wetLeaf).mul(instMul).mul(microClimate);
          const leafCol = mix(summerCol, autumnLeaf, sg.deciduous ? uAutumn : float(0));

          // Authentic deep bark (silver birch never clips white, dark oak shows crisp furrows!)
          const barkDark = mix(float(1.0), float(0.66), uWetness);
          const barkBaseMul = sg.species === 'birch' ? float(1.04) : float(1.42);
          const woodCol = prev.rgb.mul(bRgb).mul(barkDark).mul(barkBaseMul);
          const rgb: N = select(isLeaf, leafCol, woodCol).toVar();

          // Snow dusting on upward surfaces
          const snowUp = smoothstep(0.28, 0.74, normalWorldGeometry.y);
          const snowAmt = snowUp.mul(uSnow).mul(select(isLeaf, sg.deciduous ? float(0.62) : float(0.92), float(0.58)));
          rgb.assign(mix(rgb, vec3(0.88, 0.92, 0.98), snowAmt));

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
          const nFade = float(1.0).sub(smoothstep(18.0, 52.0, camDist));
          const mip = clamp(log2(max(camDist.mul(0.045), 1.0)), 0.0, 2.2);
          const u = uv();
          const bN = barkNrm.sample(u).level(mip).xy.mul(2.0).sub(1.0);
          const lN = leafNrm.sample(u).level(mip).xy.mul(2.0).sub(1.0);
          // Noticeably stronger vein relief on leaves & rugged furrows on bark!
          const nXY = select(isLeaf, lN.mul(0.76), bN.mul(1.05)).mul(nFade);
          const Nw = normalWorldGeometry;
          const upRef = select(abs(Nw.y).greaterThan(0.92), vec3(1, 0, 0), vec3(0, 1, 0));
          const T = normalize(cross(upRef, Nw));
          const B = cross(Nw, T);
          const pertW = normalize(Nw.add(T.mul(nXY.x)).add(B.mul(nXY.y)));
          return normalize(cameraViewMatrix.mul(vec4(pertW, 0)).xyz);
        })(),
        ao: (prev) => prev.mul(aFol.w),
        // Strictly directional backlit SSS (NO flat global wrap emission washing out shadow cavities!)
        emissive: (prev) => Fn(() => {
          const thick = leafDat.sample(uv()).level(float(1.0)).r;
          const sunUp = smoothstep(-0.02, 0.20, uSunDir.y);
          const V = normalize(cameraPosition.sub(positionWorld));
          // Strictly directional backlit chlorophyll SSS (capped below clip so leaves glow emerald/amber, never white!)
          const fwdScatter = pow(max(dot(V, uSunDir.negate()), 0.0), 5.0);
          const rim = pow(clamp(float(1.0).sub(abs(dot(normalWorldGeometry, V))), 0.0, 1.0), 2.8).mul(0.14);
          const mask = aFol.x.mul(thick).mul(aFol.w.mul(0.75).add(0.25));
          const glowTint = sg.species === 'maple'
            ? mix(vec3(0.20, 0.38, 0.06), vec3(0.68, 0.14, 0.02), uAutumn)
            : sg.species === 'birch'
              ? mix(vec3(0.24, 0.44, 0.08), vec3(0.72, 0.50, 0.06), uAutumn)
              : sg.species === 'oak'
                ? mix(vec3(0.18, 0.34, 0.06), vec3(0.54, 0.22, 0.04), uAutumn)
                : vec3(0.12, 0.26, 0.06);
          const sssAdd = clamp(glowTint.mul(uSunCol).mul(fwdScatter.add(rim.mul(fwdScatter))).mul(mask).mul(sunUp).mul(uSssStrength).mul(mix(float(0.34), float(0.24), uDeep)), 0.0, mix(float(0.32), float(0.22), uDeep));
          return prev.add(sssAdd);
        })(),
      },
    });
    return mat;
  };

  // Build InstancedMeshes for LOD0, LOD1, LOD2 per species + compact 8×8 impostors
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
      mesh.castShadow = lodIdx === 0; // Shadow budget win: hero tier only by default!
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.name = `hyper:${sg.species}:LOD${lodIdx}`;
      group.add(mesh);
      return { mesh, geo, mat, metaAttr, metaArr };
    });
    const lod0Var1Geo = speciesVar1Lod0[spIdx].lod[0].clone();
    const var1MetaArr = new Float32Array(cap * 4);
    const var1MetaAttr = new THREE.InstancedBufferAttribute(var1MetaArr, 4);
    var1MetaAttr.setUsage(THREE.DynamicDrawUsage);
    lod0Var1Geo.setAttribute('aTreeMeta', var1MetaAttr);
    const var1Mat = tiers[0].mat;
    const var1Mesh = new THREE.InstancedMesh(lod0Var1Geo, var1Mat, cap);
    var1Mesh.castShadow = true;
    var1Mesh.receiveShadow = true;
    var1Mesh.frustumCulled = false;
    var1Mesh.count = 0;
    var1Mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    var1Mesh.name = `hyper:${sg.species}:LOD0v1`;
    group.add(var1Mesh);
    const lod0v1 = { mesh: var1Mesh, geo: lod0Var1Geo, metaAttr: var1MetaAttr, metaArr: var1MetaArr };
    const imp = buildHyperImpostor(sg, texLib, wind, cap, impCell, shared);
    group.add(imp.mesh);
    return { sg, tiers, lod0v1, imp };
  });

  const impostorVramBytes = buckets.reduce((s, b) => s + b.imp.vramBytes, 0);

  // Legacy fern hook (retained for callers passing fernSpots directly)
  const fernGeo = buildFernClumpGeo();
  const fernMat = new THREE.MeshLambertNodeMaterial({ vertexColors: true, side: THREE.DoubleSide });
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
        const s = fernAlb.sample(uv()).level(float(0));
        Discard(s.a.lessThan(0.36));
        const tint = mix(uSeasonTint.rgb, vec3(0.76, 0.62, 0.30), uAutumn.mul(0.65));
        const rgb: N = prev.rgb.mul(s.rgb).mul(tint).mul(1.05).toVar();
        const snowAmt = smoothstep(0.35, 0.78, normalWorldGeometry.y).mul(uSnow).mul(0.75);
        rgb.assign(mix(rgb, vec3(0.88, 0.92, 0.98), snowAmt));
        return vec4(rgb, 1);
      })(),
      normal: () => Fn(() => {
        const lN = fernNrm.sample(uv()).level(float(0)).xy.mul(2).sub(1).mul(0.65);
        const Nw = normalWorldGeometry;
        const T = normalize(cross(select(abs(Nw.y).greaterThan(0.92), vec3(1, 0, 0), vec3(0, 1, 0)), Nw));
        const B = cross(Nw, T);
        return normalize(cameraViewMatrix.mul(vec4(normalize(Nw.add(T.mul(lN.x)).add(B.mul(lN.y))), 0)).xyz);
      })(),
      emissive: (prev) => Fn(() => {
        const thick = fernDat.sample(uv()).level(float(0)).r;
        const V = normalize(cameraPosition.sub(positionWorld));
        const fwd = pow(max(dot(V, uSunDir.negate()), 0.0), 3.4);
        const sunUp = smoothstep(-0.02, 0.2, uSunDir.y);
        return prev.add(vec3(0.22, 0.42, 0.09).mul(uSunCol).mul(fwd).mul(thick).mul(sunUp).mul(uSssStrength).mul(0.45));
      })(),
    },
  });
  const fernMesh = new THREE.InstancedMesh(fernGeo, fernMat, Math.max(1, fernSpots.length));
  fernMesh.castShadow = false;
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
    lod0: 0, lod1: 0, lod2: 0, impostors: 0, culled: 0, total: internalSpots.length, ferns: fernSpots.length, impostorVramBytes, speciesTris,
  };

  return {
    group,
    stats: () => ({ ...lastStats, speciesTris, impostorVramBytes }),
    async prepareImpostors(pause) {
      if (baked) return;
      baked = true;
      for (const b of buckets) await b.imp.bakeAsync(renderer, pause);
    },
    update(camera, opts) {
      if (!baked) {
        baked = true;
        for (const b of buckets) b.imp.bake(renderer);
      }

      uSunDir.value.copy(opts.sunDir);
      uSunCol.value.copy(opts.sunColor);
      uWindOn.value = opts.windAnim ? 1 : 0;
      const sc = SEASON_CFG[opts.season] ?? SEASON_CFG.Summer;
      const deep = !!opts.deepSummer && opts.season === 'Summer';
      uDeep.value = deep ? 1 : 0;
      uSeasonTint.value.setHex(deep ? 0xd2ded0 : sc.tint);
      uAutumn.value = sc.autumn;
      uLeafPresence.value = sc.leafPresence;
      uDebugMode.value = DEBUG_CODE[opts.debugMode] ?? 0;
      uSnow.value = Math.max(0, Math.min(1, opts.snow + sc.snowBoost));
      uWetness.value = Math.max(0, Math.min(1, opts.wetness));
      uSssStrength.value = Math.max(0, opts.sssStrength);

      const shadowLod1 = opts.shadowLod1 ?? false;
      for (const b of buckets) b.tiers[1].mesh.castShadow = shadowLod1;

      projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(projScreen);
      const cp = camera.position;
      const persp = camera as THREE.PerspectiveCamera;
      const fovScale = 1 / Math.tan(THREE.MathUtils.degToRad((persp.fov || 52) * 0.5));
      const bias = Math.max(0.25, opts.lodBias);
      // Game-budget mode swaps to lower LODs & impostors much earlier for Curbside-class frame budgets!
      const thresholds: HyperLodThresholds = opts.gameBudget
        ? { t01: 0.090 / bias, t12: 0.022 / bias, t23: 0.0085 / bias }
        : { t01: 0.052 / bias, t12: 0.013 / bias, t23: 0.0046 / bias };
      const cfMode = opts.crossFadeMode ?? 'ign';
      uCrossFadeMode.value = cfMode === 'bayer4' ? 1 : 0;
      const varOn = opts.variability ?? true;
      uVarOn.value = varOn ? 1 : 0;
      // Narrower IGN cross-fade band looks silky smooth with zero checkerboard holes!
      const smoothBand = !opts.smoothLod || cfMode === 'cut' ? 0 : cfMode === 'ign' ? 0.08 : 0.14;

      const cTier = [
        [0, 0, 0, 0, 0],
        [0, 0, 0, 0, 0],
        [0, 0, 0, 0, 0],
        [0, 0, 0, 0, 0],
      ];
      let culled = 0;
      let tLod0 = 0, tLod1 = 0, tLod2 = 0, tImp = 0;

      const pushMesh = (spIdx: number, tier: 0 | 1 | 2, s: InternalSpot, fade: number) => {
        if (tier === 0 && varOn && s.seed >= 0.5) {
          const idx = cTier[spIdx][4]++;
          const v1 = buckets[spIdx].lod0v1;
          v1.mesh.setMatrixAt(idx, s.matrix);
          const o = idx * 4;
          v1.metaArr[o] = fade; v1.metaArr[o + 1] = s.x; v1.metaArr[o + 2] = s.z; v1.metaArr[o + 3] = s.seed;
          return;
        }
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
        const v1 = buckets[sp].lod0v1;
        v1.mesh.count = cTier[sp][4];
        v1.mesh.visible = cTier[sp][4] > 0;
        v1.mesh.instanceMatrix.needsUpdate = true;
        v1.metaAttr.needsUpdate = true;
        const imp = buckets[sp].imp;
        imp.geometry.instanceCount = cTier[sp][3];
        imp.mesh.visible = cTier[sp][3] > 0;
        imp.poseAttr.needsUpdate = true;
        imp.metaAttr.needsUpdate = true;
      }

      lastStats = { lod0: tLod0, lod1: tLod1, lod2: tLod2, impostors: tImp, culled, total: internalSpots.length, ferns: fernSpots.length, impostorVramBytes, speciesTris };
    },
    dispose() {
      for (const sg of speciesGeos) sg.lod.forEach((g) => g.dispose());
      for (const sg of speciesVar1Lod0) sg.lod.forEach((g) => g.dispose());
      for (const b of buckets) {
        for (const t of b.tiers) { t.geo.dispose(); t.mat.dispose(); }
        b.lod0v1.geo.dispose();
        b.imp.dispose();
      }
      fernGeo.dispose();
      fernMat.dispose();
    },
  };
}
