/**
 * Wrap any finished `THREE.SkinnedMesh` garment (with its own sleeves, front, collar,
 * UVs, and bound `Skeleton`) so ONLY what hangs below `hangLineY` moves dynamically,
 * smoothly blended into the skinned mesh over `blendHeight` (default `0.08 m`).
 *
 * - Never tailors, cuts, or creates new garment geometry (`+0` triangles, `+0` draw calls).
 * - Excludes sleeves, cuffs, hands, neck, and head via bone weights.
 * - Projects hanging cloth out against the ACTUAL posed under-garment/body `SkinnedMesh`
 *   vertices (e.g. trousers/jeans/tights), not capsules alone — plus optional backup capsules.
 * - Works identically on WebGPU & WebGL 2 by transforming world displacement back through
 *   each vertex's inverse 3×3 blended skin matrix into bind-local `attributes.position`.
 */
import * as THREE from 'three';
import type { WornCapsuleCollider } from './worn';

const DEFAULT_EXCLUDE_BONES = [
  'upperArmL', 'upperArmR', 'lowerArmL', 'lowerArmR', 'handL', 'handR',
  'neck', 'head',
] as const;

const DEFAULT_UNDER_EXCLUDE_BONES = [
  'upperArmL', 'upperArmR', 'lowerArmL', 'lowerArmR', 'handL', 'handR',
  'neck', 'head', 'footL', 'footR',
] as const;

export interface HangSpec {
  /** Zero-based row ring pinned strictly to its skinned positions. Free motion starts at `pin + 1`. */
  pin: number;
  /** Exclusive row count (hem is row `rows - 1`). */
  rows: number;
  /** Vertices per row (`index = row * stride + column`). */
  stride: number;
  /** True on closed tubes (skirts); false on open fronts (coats — edges never cross). */
  closed: boolean;
  /** Offset added to shell vertex index for paired inner lining vertex (`0` on single-layer skirts). */
  lining: number;
}

export interface SeatCollider {
  /** World-space top surface height of the seat plane (m). */
  y: number;
  /** Lateral half-range in hip-aligned space (m, e.g. `-0.24 .. 0.24`). */
  minX: number;
  maxX: number;
  /** Forward range in hip-aligned space relative to seated hip center (m, e.g. `-0.21 .. 0.25`). */
  minZ: number;
  maxZ: number;
  /** Vertical clearance above the seat top surface (m). Default `0.008`. */
  thickness?: number;
}

export interface DressPersonOptions {
  /** Bind-local height (m) where dynamic hanging begins (ignored when `hang` is set). */
  hangLineY: number;
  /** Transition zone (m) below `hangLineY` over which motion blends `0 -> 1`. Default `0.08`. */
  blendHeight?: number;
  /** Optional structured garment record; falls back to `garment.geometry.userData.hang`. */
  hang?: HangSpec;
  /** Minimum open-front gap half-width (m) on open coats (`closed === false`). Default `0.032`. */
  minFrontHalfGap?: number;
  /** Actual worn under-garment / body meshes (e.g. trousers/tights) to stay outside of. */
  underMeshes?: readonly THREE.SkinnedMesh[];
  /** Inner backup capsule colliders (legs/pelvis — cloth stays OUTSIDE). */
  colliders?: readonly WornCapsuleCollider[];
  /** Outer arm/hand capsules (cloth is deflected gently INWARD so hands never pass through cloth). */
  outerColliders?: readonly WornCapsuleCollider[];
  /** Optional horizontal seat plane collider (resting skirt/coat back panel cleanly on a chair/bench). */
  seat?: SeatCollider;
  /** Garment bones excluded from hanging simulation (sleeves, cuffs, collar). */
  excludeBones?: readonly string[];
  /** Under-mesh bones ignored when extracting legs/pelvis/torso shell. */
  underExcludeBones?: readonly string[];
  /** Center bone used as the actor-local radial reference frame. Default `'hips'`. */
  hipBoneName?: string;
  /** Minimum clearance (m) outside actual posed under-mesh surface. Default `0.008`. */
  clearance?: number;
  /** Radial band height (m) around each hanging vertex when checking under-mesh bulge. Default `0.045`. */
  bandHalfHeight?: number;
  /** Angular cone cosine for matching under-mesh vertices directly behind a cloth patch. Default `0.90`. */
  coneCos?: number;
  /** Spring pullback toward the skinned pose (`0.02..0.95`). Higher near `hangLineY`. Default `0.34` (`0.08` with `hang`). */
  followStiffness?: number;
  /** Structural stretch/shear edge-constraint stiffness (`0.1..0.95`). Default `0.85`. */
  stiffness?: number;
  /** Skip-2 bending constraint stiffness (`0.01..0.95`). Lower = softer wool drape (default `0.07` with `hang`). */
  bendStiffness?: number;
  /** Velocity damping (`0.02..0.25`). Default `0.12`. */
  damping?: number;
  /** Gravity (`m/s²`, default `9.81`). Set `0` for pure zero-sag clearance drape. */
  gravity?: number;
  /** Fraction of gravity applied to cloth (`0..2`). Default `1.0` with `hang` (full wool weight), `0.25` legacy. */
  gravityScale?: number;
  /** Constraint iterations per substep. Default `3`. */
  iterations?: number;
  /**
   * Look for legs as far down as the cloth hangs now, not only as far as its skinned pose reaches: keeps a
   * long, sagging hem off a heel that kicks up behind a runner. Default `false`.
   */
  legsToHem?: boolean;
  /** Max actor-root translation per step (m) treated as continuous motion before snapping. Default `0.65`. */
  teleportThreshold?: number;
}

export interface GarmentClearanceOptions {
  /** Bind-local height (m) matching `dressPerson({ hangLineY })`. */
  hangLineY: number;
  /** Optional blend band (m); vertices with `restY < hangLineY - blendSkip` are tested. Default `0.01`. */
  blendSkip?: number;
  /** Tolerance (m) below which minor graze is ignored. Default `0.001`. */
  epsilon?: number;
  /** Garment bones excluded (sleeves/arms/head). */
  excludeBones?: readonly string[];
  /** Under-mesh bones ignored (arms/hands/head/feet). */
  underExcludeBones?: readonly string[];
  /** Center bone name for radial shell orientation. Default `'hips'`. */
  hipBoneName?: string;
}

export interface GarmentClearanceReport {
  /** Number of hanging garment vertices tested. */
  testedGarmentVertices: number;
  /** Number of posed under-mesh leg/pelvis vertices inside the hanging band. */
  testedUnderVertices: number;
  /** Count of under-mesh vertices found poking outside the hanging cloth surface (excludes open coat front wedge). */
  penetratingCount: number;
  /** Unfiltered radial penetration count including under-mesh legs inside an open coat front gap. */
  unfilteredPenetratingCount?: number;
  /** Minimum signed radial clearance `clothR - underR` (m). Positive = clear, negative = leg through cloth. */
  minClearanceM: number;
  /** Worst penetration depth (m, `0` when clear). */
  maxPenetrationM: number;
  /** Height (m, world Y) of the worst point for quick debugging. */
  worstY: number;
  /** Minimum signed front-edge opening width (m) on open coats (`null` for closed garments). */
  minFrontGapM?: number | null;
  /** True if any outer hand/forearm capsule overlaps the hanging cloth shell. */
  handHits?: number;
}

export interface DressedGarmentStats {
  readonly hangLineY: number;
  readonly blendHeight: number;
  readonly activeVertices: number;
  readonly totalVertices: number;
  readonly triangleCount: number;
  readonly addedTriangles: 0;
  lastStepMs: number;
}

export interface DressedGarmentHandle {
  readonly garment: THREE.SkinnedMesh;
  readonly stats: DressedGarmentStats;
  /** Advance cloth dynamics + worn-mesh clearance projection and write inverse-skinned offsets. */
  step(dt: number, wind?: THREE.Vector3Like): void;
  /** Snap simulation cleanly back to the current skinned pose (no inertia). */
  reset(): void;
  /** Measure actual clearance between the posed hanging garment and posed under-mesh(es). */
  measureClearance(opts?: Partial<GarmentClearanceOptions>): GarmentClearanceReport;
  /** Restore original bind-local positions and normals. */
  dispose(): void;
}

interface EdgeConstraint {
  a: number; // index into active list
  b: number; // index into active list
  rest: number;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const smoothstep01 = (t: number): number => {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
};

function excludedBoneSet(skeleton: THREE.Skeleton, names: readonly string[]): Uint8Array {
  const flags = new Uint8Array(skeleton.bones.length);
  const set = new Set(names);
  for (let i = 0; i < skeleton.bones.length; i++) {
    if (set.has(skeleton.bones[i].name)) flags[i] = 1;
  }
  return flags;
}

function vertexIsExcluded(
  si: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  sw: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  vi: number,
  excluded: Uint8Array,
): boolean {
  let exW = 0;
  for (let k = 0; k < 4; k++) {
    const idx = Math.round(si.getComponent(vi, k));
    const w = sw.getComponent(vi, k);
    if (w > 0 && idx >= 0 && idx < excluded.length && excluded[idx]) exW += w;
  }
  return exW > 0.35;
}

function skinPointInto(
  boneMatrices: Float32Array,
  bindMatrix: THREE.Matrix4,
  bindMatrixInverse: THREE.Matrix4,
  si: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  sw: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  vi: number,
  px: number,
  py: number,
  pz: number,
  outMat: Float64Array,
  outPos: THREE.Vector3,
): void {
  const bm = bindMatrix.elements;
  // bx, by, bz = bindMatrix * p
  const bx = bm[0] * px + bm[4] * py + bm[8] * pz + bm[12];
  const by = bm[1] * px + bm[5] * py + bm[9] * pz + bm[13];
  const bz = bm[2] * px + bm[6] * py + bm[10] * pz + bm[14];

  let m0 = 0, m1 = 0, m2 = 0, m4 = 0, m5 = 0, m6 = 0, m8 = 0, m9 = 0, m10 = 0, m12 = 0, m13 = 0, m14 = 0;
  for (let k = 0; k < 4; k++) {
    const w = sw.getComponent(vi, k);
    if (w <= 0) continue;
    const o = Math.round(si.getComponent(vi, k)) * 16;
    m0 += boneMatrices[o] * w;
    m1 += boneMatrices[o + 1] * w;
    m2 += boneMatrices[o + 2] * w;
    m4 += boneMatrices[o + 4] * w;
    m5 += boneMatrices[o + 5] * w;
    m6 += boneMatrices[o + 6] * w;
    m8 += boneMatrices[o + 8] * w;
    m9 += boneMatrices[o + 9] * w;
    m10 += boneMatrices[o + 10] * w;
    m12 += boneMatrices[o + 12] * w;
    m13 += boneMatrices[o + 13] * w;
    m14 += boneMatrices[o + 14] * w;
  }

  const sx = m0 * bx + m4 * by + m8 * bz + m12;
  const sy = m1 * bx + m5 * by + m9 * bz + m13;
  const sz = m2 * bx + m6 * by + m10 * bz + m14;

  const bi = bindMatrixInverse.elements;
  outPos.set(
    bi[0] * sx + bi[4] * sy + bi[8] * sz + bi[12],
    bi[1] * sx + bi[5] * sy + bi[9] * sz + bi[13],
    bi[2] * sx + bi[6] * sy + bi[10] * sz + bi[14],
  );

  // Store 3x3 linear skin matrix `bindMatrixInverse * M_bone * bindMatrix` so inverse maps mesh-local delta to bind-local.
  const c00 = m0 * bm[0] + m4 * bm[1] + m8 * bm[2];
  const c10 = m1 * bm[0] + m5 * bm[1] + m9 * bm[2];
  const c20 = m2 * bm[0] + m6 * bm[1] + m10 * bm[2];
  const c01 = m0 * bm[4] + m4 * bm[5] + m8 * bm[6];
  const c11 = m1 * bm[4] + m5 * bm[5] + m9 * bm[6];
  const c21 = m2 * bm[4] + m6 * bm[5] + m10 * bm[6];
  const c02 = m0 * bm[8] + m4 * bm[9] + m8 * bm[10];
  const c12 = m1 * bm[8] + m5 * bm[9] + m9 * bm[10];
  const c22 = m2 * bm[8] + m6 * bm[9] + m10 * bm[10];
  outMat[0] = bi[0] * c00 + bi[4] * c10 + bi[8] * c20;
  outMat[1] = bi[1] * c00 + bi[5] * c10 + bi[9] * c20;
  outMat[2] = bi[2] * c00 + bi[6] * c10 + bi[10] * c20;
  outMat[3] = bi[0] * c01 + bi[4] * c11 + bi[8] * c21;
  outMat[4] = bi[1] * c01 + bi[5] * c11 + bi[9] * c21;
  outMat[5] = bi[2] * c01 + bi[6] * c11 + bi[10] * c21;
  outMat[6] = bi[0] * c02 + bi[4] * c12 + bi[8] * c22;
  outMat[7] = bi[1] * c02 + bi[5] * c12 + bi[9] * c22;
  outMat[8] = bi[2] * c02 + bi[6] * c12 + bi[10] * c22;
}

/** Invert column-major 3×3 matrix `m` and multiply by vector `(dx, dy, dz)` into `out`. */
function applyInv3x3(m: Float64Array, dx: number, dy: number, dz: number, out: THREE.Vector3): boolean {
  const a00 = m[0], a10 = m[1], a20 = m[2];
  const a01 = m[3], a11 = m[4], a21 = m[5];
  const a02 = m[6], a12 = m[7], a22 = m[8];

  const c00 = a11 * a22 - a12 * a21;
  const c01 = -(a10 * a22 - a12 * a20);
  const c02 = a10 * a21 - a11 * a20;
  const det = a00 * c00 + a01 * c01 + a02 * c02;
  if (Math.abs(det) < 1e-10) {
    out.set(dx, dy, dz);
    return false;
  }
  const inv = 1 / det;
  const c10 = -(a01 * a22 - a02 * a21);
  const c11 = a00 * a22 - a02 * a20;
  const c12 = -(a00 * a21 - a01 * a20);
  const c20 = a01 * a12 - a02 * a11;
  const c21 = -(a00 * a12 - a02 * a10);
  const c22 = a00 * a11 - a01 * a10;

  out.set(
    (c00 * dx + c10 * dy + c20 * dz) * inv,
    (c01 * dx + c11 * dy + c21 * dz) * inv,
    (c02 * dx + c12 * dy + c22 * dz) * inv,
  );
  return true;
}

/**
 * Reads an attribute as a plain `size`-per-vertex array. A tightly packed float or integer attribute
 * is its own array; an interleaved, normalized or half-float one is unpacked, again whenever it changes.
 */
function plainValues(mesh: THREE.Mesh, name: string, size: number): () => ArrayLike<number> {
  let from: unknown = null, version = -1;
  let copy = new Float32Array(0);
  return () => {
    const at = mesh.geometry.attributes[name] as THREE.BufferAttribute & { isFloat16BufferAttribute?: boolean; data?: THREE.InterleavedBuffer };
    if (!at.data && !at.normalized && !at.isFloat16BufferAttribute && at.itemSize === size) return at.array;
    const v = at.data ? at.data.version : at.version;
    if (from === at && version === v) return copy;
    from = at;
    version = v;
    if (copy.length !== at.count * size) copy = new Float32Array(at.count * size);
    const own = Math.min(size, at.itemSize);
    for (let i = 0; i < at.count; i++) for (let k = 0; k < own; k++) copy[i * size + k] = at.getComponent(i, k);
    return copy;
  };
}

interface SkinnedVertList {
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  count: number;
}

interface UnderGrid {
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  r: Float32Array;
  dx: Float32Array;
  dz: Float32Array;
  count: number;
  yMin: number;
  ySpan: number;
  yBins: number;
  aBins: number;
  buckets: number[][];
}

function buildUnderGrid(
  list: SkinnedVertList,
  hipX: number,
  hipZ: number,
  yMin: number,
  yMax: number,
): UnderGrid {
  const yBins = 12;
  const aBins = 32;
  const ySpan = Math.max(0.05, yMax - yMin);
  const buckets: number[][] = Array.from({ length: yBins * aBins }, () => []);
  const rArr = new Float32Array(list.count);
  const dxArr = new Float32Array(list.count);
  const dzArr = new Float32Array(list.count);
  const invTau = aBins / (Math.PI * 2);

  for (let i = 0; i < list.count; i++) {
    const rx = list.x[i] - hipX;
    const rz = list.z[i] - hipZ;
    const r = Math.hypot(rx, rz);
    rArr[i] = r;
    if (r < 0.015) continue;
    dxArr[i] = rx / r;
    dzArr[i] = rz / r;
    const yb = Math.max(0, Math.min(yBins - 1, Math.floor(((list.y[i] - yMin) / ySpan) * yBins)));
    let ang = Math.atan2(rz, rx);
    if (ang < 0) ang += Math.PI * 2;
    const ab = Math.min(aBins - 1, Math.floor(ang * invTau));
    buckets[yb * aBins + ab].push(i);
  }
  return { x: list.x, y: list.y, z: list.z, r: rArr, dx: dxArr, dz: dzArr, count: list.count, yMin, ySpan, yBins, aBins, buckets };
}

function skinUnderMeshes(
  meshes: readonly THREE.SkinnedMesh[],
  underExcludeBones: readonly string[],
  yMin: number,
  yMax: number,
  tmpMat: Float64Array,
  tmpLocal: THREE.Vector3,
  tmpWorld: THREE.Vector3,
): SkinnedVertList {
  const xs: number[] = [];
  const ys: number[] = [];
  const zs: number[] = [];

  for (const mesh of meshes) {
    mesh.skeleton.update();
    if (mesh.skeleton.boneTexture) mesh.skeleton.boneTexture.needsUpdate = true;
    const pos = mesh.geometry.attributes.position;
    const si = mesh.geometry.attributes.skinIndex;
    const sw = mesh.geometry.attributes.skinWeight;
    if (!pos || !si || !sw) continue;
    const bm = mesh.skeleton.boneMatrices;
    if (!bm) continue;
    const excluded = excludedBoneSet(mesh.skeleton, underExcludeBones);
    const mw = mesh.matrixWorld;
    for (let i = 0; i < pos.count; i++) {
      if (vertexIsExcluded(si, sw, i, excluded)) continue;
      skinPointInto(
        bm,
        mesh.bindMatrix,
        mesh.bindMatrixInverse,
        si,
        sw,
        i,
        pos.getX(i),
        pos.getY(i),
        pos.getZ(i),
        tmpMat,
        tmpLocal,
      );
      tmpWorld.copy(tmpLocal).applyMatrix4(mw);
      if (tmpWorld.y >= yMin && tmpWorld.y <= yMax) {
        xs.push(tmpWorld.x);
        ys.push(tmpWorld.y);
        zs.push(tmpWorld.z);
      }
    }
    // Also sample triangle centroids so sparse phone trouser triangles never slip between vertices.
    const idx = mesh.geometry.index;
    if (idx) {
      for (let t = 0; t < idx.count; t += 3) {
        const a = idx.getX(t), b = idx.getX(t + 1), c = idx.getX(t + 2);
        if (vertexIsExcluded(si, sw, a, excluded) || vertexIsExcluded(si, sw, b, excluded) || vertexIsExcluded(si, sw, c, excluded)) continue;
        let cx = 0, cy = 0, cz = 0;
        for (const vi of [a, b, c]) {
          skinPointInto(bm, mesh.bindMatrix, mesh.bindMatrixInverse, si, sw, vi, pos.getX(vi), pos.getY(vi), pos.getZ(vi), tmpMat, tmpLocal);
          tmpWorld.copy(tmpLocal).applyMatrix4(mw);
          cx += tmpWorld.x; cy += tmpWorld.y; cz += tmpWorld.z;
        }
        cx /= 3; cy /= 3; cz /= 3;
        if (cy >= yMin && cy <= yMax) {
          xs.push(cx);
          ys.push(cy);
          zs.push(cz);
        }
      }
    }
  }
  return { x: new Float32Array(xs), y: new Float32Array(ys), z: new Float32Array(zs), count: xs.length };
}

/**
 * Measure exact world-space radial clearance between the posed hanging garment
 * and the actual posed under-mesh(es) (e.g. jeans, slacks, tights).
 */
export function measureGarmentClearance(
  garment: THREE.SkinnedMesh,
  underMeshes: readonly THREE.SkinnedMesh[],
  opts: GarmentClearanceOptions,
): GarmentClearanceReport {
  const pos = garment.geometry.attributes.position;
  const si = garment.geometry.attributes.skinIndex;
  const sw = garment.geometry.attributes.skinWeight;
  const idx = garment.geometry.index;
  if (!pos || !si || !sw) {
    return { testedGarmentVertices: 0, testedUnderVertices: 0, penetratingCount: 0, minClearanceM: 0, maxPenetrationM: 0, worstY: 0 };
  }

  garment.updateMatrixWorld(true);
  garment.skeleton.update();
  if (garment.skeleton.boneTexture) garment.skeleton.boneTexture.needsUpdate = true;

  const excluded = excludedBoneSet(garment.skeleton, opts.excludeBones ?? DEFAULT_EXCLUDE_BONES);
  const hipBone = garment.skeleton.bones.find((b) => b.name === (opts.hipBoneName ?? 'hips')) ?? garment.skeleton.bones[0];
  const hipPos = new THREE.Vector3().setFromMatrixPosition(hipBone.matrixWorld);
  const tmpMat = new Float64Array(9);
  const tmpLocal = new THREE.Vector3();
  const tmpWorld = new THREE.Vector3();
  const mw = garment.matrixWorld;
  const bm = garment.skeleton.boneMatrices;
  if (!bm) {
    return { testedGarmentVertices: 0, testedUnderVertices: 0, penetratingCount: 0, minClearanceM: 0, maxPenetrationM: 0, worstY: 0 };
  }
  const blendSkip = opts.blendSkip ?? 0.01;
  const eps = opts.epsilon ?? 0.001;
  const gPts: { x: number; y: number; z: number; rx: number; rz: number; r: number }[] = [];
  let minY = Infinity, maxY = -Infinity;

  // Skin current garment vertices (already containing any dressPerson bind-local offset!)
  const allG = new Float32Array(pos.count * 3);
  const isHanging = new Uint8Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    skinPointInto(bm, garment.bindMatrix, garment.bindMatrixInverse, si, sw, i, pos.getX(i), pos.getY(i), pos.getZ(i), tmpMat, tmpLocal);
    tmpWorld.copy(tmpLocal).applyMatrix4(mw);
    allG[i * 3] = tmpWorld.x;
    allG[i * 3 + 1] = tmpWorld.y;
    allG[i * 3 + 2] = tmpWorld.z;
    if (!vertexIsExcluded(si, sw, i, excluded) && pos.getY(i) < opts.hangLineY - blendSkip) {
      isHanging[i] = 1;
      const rx = tmpWorld.x - hipPos.x;
      const rz = tmpWorld.z - hipPos.z;
      gPts.push({ x: tmpWorld.x, y: tmpWorld.y, z: tmpWorld.z, rx, rz, r: Math.hypot(rx, rz) });
      if (tmpWorld.y < minY) minY = tmpWorld.y;
      if (tmpWorld.y > maxY) maxY = tmpWorld.y;
    }
  }

  // Also include edge midpoints of hanging triangles so sparse phone quads are faithfully represented.
  if (idx) {
    for (let t = 0; t < idx.count; t += 3) {
      const a = idx.getX(t), b = idx.getX(t + 1), c = idx.getX(t + 2);
      if (!isHanging[a] && !isHanging[b] && !isHanging[c]) continue;
      for (const [p, q] of [[a, b], [b, c], [c, a]] as const) {
        const mx = (allG[p * 3] + allG[q * 3]) * 0.5;
        const my = (allG[p * 3 + 1] + allG[q * 3 + 1]) * 0.5;
        const mz = (allG[p * 3 + 2] + allG[q * 3 + 2]) * 0.5;
        const rx = mx - hipPos.x, rz = mz - hipPos.z;
        gPts.push({ x: mx, y: my, z: mz, rx, rz, r: Math.hypot(rx, rz) });
      }
    }
  }

  if (!gPts.length || !underMeshes.length) {
    return { testedGarmentVertices: gPts.length, testedUnderVertices: 0, penetratingCount: 0, minClearanceM: 0, maxPenetrationM: 0, worstY: 0 };
  }

  const yMinU = minY + 0.008;
  const yMaxU = maxY - 0.008;
  const underList = skinUnderMeshes(
    underMeshes,
    opts.underExcludeBones ?? DEFAULT_UNDER_EXCLUDE_BONES,
    yMinU,
    yMaxU,
    tmpMat,
    tmpLocal,
    tmpWorld,
  );
  const gGrid = buildUnderGrid({
    x: Float32Array.from(gPts, (p) => p.x),
    y: Float32Array.from(gPts, (p) => p.y),
    z: Float32Array.from(gPts, (p) => p.z),
    count: gPts.length,
  }, hipPos.x, hipPos.z, minY, maxY);
  const yStep = Math.max(1, Math.ceil((0.055 / gGrid.ySpan) * gGrid.yBins));
  const invTau = gGrid.aBins / (Math.PI * 2);

  // For open coats (`hang.closed === false`), track each height slice's live left (`c = 0`) and
  // right (`c = stride - 1`) open front edge angles in hip space so legs protruding through the
  // intentionally open front gap aren't miscounted as poking through the parted side panels.
  const hangMeta = garment.geometry.userData?.hang as HangSpec | undefined;
  const openCoat = Boolean(hangMeta && !hangMeta.closed && hangMeta.rows > hangMeta.pin + 1 && hangMeta.stride > 2);
  const hipM = hipBone.matrixWorld.elements;
  const hrx = hipM[0], hrz = hipM[2], hrl = Math.sqrt(hrx * hrx + hrz * hrz) || 1;
  const hfx = hipM[8], hfz = hipM[10], hfl = Math.sqrt(hfx * hfx + hfz * hfz) || 1;
  const rightX = hrx / hrl, rightZ = hrz / hrl;
  const fwdX = hfx / hfl, fwdZ = hfz / hfl;
  const wedgeSlices: { y: number; leftAng: number; rightAng: number }[] = [];
  if (openCoat && hangMeta) {
    const stride = hangMeta.stride;
    for (let r = hangMeta.pin + 1; r < hangMeta.rows; r++) {
      const lVi = r * stride;
      const rVi = r * stride + stride - 1;
      if (rVi >= pos.count) continue;
      const lx = allG[lVi * 3] - hipPos.x, lz = allG[lVi * 3 + 2] - hipPos.z;
      const rx = allG[rVi * 3] - hipPos.x, rz = allG[rVi * 3 + 2] - hipPos.z;
      wedgeSlices.push({
        y: (allG[lVi * 3 + 1] + allG[rVi * 3 + 1]) * 0.5,
        leftAng: Math.atan2(lx * rightX + lz * rightZ, lx * fwdX + lz * fwdZ),
        rightAng: Math.atan2(rx * rightX + rz * rightZ, rx * fwdX + rz * fwdZ),
      });
    }
  }
  const inOpenWedge = (ux: number, uy: number, uz: number): boolean => {
    if (!wedgeSlices.length) return false;
    const dx = ux - hipPos.x, dz = uz - hipPos.z;
    const fwd = dx * fwdX + dz * fwdZ;
    if (fwd <= 0.01) return false;
    const lat = dx * rightX + dz * rightZ;
    const ang = Math.atan2(lat, fwd);
    // Use the angular opening between the live left (`c = 0`, positive angle) and right (`c = stride - 1`, negative angle)
    // coat front edges at the matching height slice. Everything strictly inside that opening faces empty air.
    let best = wedgeSlices[0], bestDy = Math.abs(wedgeSlices[0].y - uy);
    for (let i = 1; i < wedgeSlices.length; i++) {
      const dy = Math.abs(wedgeSlices[i].y - uy);
      if (dy < bestDy) { bestDy = dy; best = wedgeSlices[i]; }
    }
    const lo = Math.min(best.rightAng, best.leftAng) - 0.08;
    const hi = Math.max(best.rightAng, best.leftAng) + 0.08;
    return ang >= lo && ang <= hi;
  };

  let penetratingCount = 0;
  let unfilteredPenetratingCount = 0;
  let minClearanceM = Infinity;
  let maxPenetrationM = 0;
  let worstY = 0;

  for (let ui = 0; ui < underList.count; ui++) {
    const uy = underList.y[ui];
    const urx = underList.x[ui] - hipPos.x, urz = underList.z[ui] - hipPos.z;
    const ur = Math.hypot(urx, urz);
    if (ur < 0.015) continue;
    const udx = urx / ur, udz = urz / ur;
    const yc = Math.max(0, Math.min(gGrid.yBins - 1, Math.floor(((uy - gGrid.yMin) / gGrid.ySpan) * gGrid.yBins)));
    let ang = Math.atan2(urz, urx);
    if (ang < 0) ang += Math.PI * 2;
    const ac = Math.min(gGrid.aBins - 1, Math.floor(ang * invTau));

    let bestScore = Infinity;
    let bestClothR = -1;
    for (let yb = Math.max(0, yc - yStep); yb <= Math.min(gGrid.yBins - 1, yc + yStep); yb++) {
      for (let da = -3; da <= 3; da++) {
        const ab = (ac + da + gGrid.aBins) % gGrid.aBins;
        const bkt = gGrid.buckets[yb * gGrid.aBins + ab];
        for (let bi = 0; bi < bkt.length; bi++) {
          const gi = bkt[bi];
          const dy = Math.abs(gGrid.y[gi] - uy);
          if (dy > 0.055) continue;
          const cos = gGrid.dx[gi] * udx + gGrid.dz[gi] * udz;
          if (cos < 0.88) continue;
          const score = dy * 2.0 + (1 - cos);
          if (score < bestScore) {
            bestScore = score;
            bestClothR = gGrid.r[gi];
          }
        }
      }
    }
    if (bestClothR < 0) continue;
    const clr = bestClothR - ur;
    if (clr < -eps) unfilteredPenetratingCount++;
    if (openCoat && inOpenWedge(underList.x[ui], uy, underList.z[ui])) continue;
    if (clr < minClearanceM) {
      minClearanceM = clr;
      worstY = uy;
    }
    if (clr < -eps) {
      penetratingCount++;
      if (-clr > maxPenetrationM) maxPenetrationM = -clr;
    }
  }

  return {
    testedGarmentVertices: gPts.length,
    testedUnderVertices: underList.count,
    penetratingCount,
    unfilteredPenetratingCount,
    minClearanceM: Number.isFinite(minClearanceM) ? minClearanceM : 0,
    maxPenetrationM,
    worstY,
  };
}

/**
 * Wrap any finished `THREE.SkinnedMesh` garment so ONLY vertices below `hangLineY`
 * simulate and drape, smoothly blended into the upper skinned mesh over `blendHeight` (`~8 cm`).
 */
export function dressPerson(garment: THREE.SkinnedMesh, opts: DressPersonOptions): DressedGarmentHandle {
  const geo = garment.geometry;
  const posAttr = geo.attributes.position;
  const siAttr = geo.attributes.skinIndex;
  const swAttr = geo.attributes.skinWeight;
  if (!posAttr || !siAttr || !swAttr) {
    throw new Error(`dressPerson requires a SkinnedMesh with position, skinIndex, and skinWeight (${garment.name})`);
  }

  const blendHeight = Math.max(0.01, opts.blendHeight ?? 0.08);
  const hang = opts.hang ?? (geo.userData?.hang as HangSpec | undefined);
  const hasHang = Boolean(hang && hang.rows > hang.pin + 1 && hang.stride > 2);
  const hangLineY = opts.hangLineY;
  const minFrontHalfGap = opts.minFrontHalfGap ?? 0.032;
  const excluded = excludedBoneSet(garment.skeleton, opts.excludeBones ?? DEFAULT_EXCLUDE_BONES);
  const underExclude = opts.underExcludeBones ?? DEFAULT_UNDER_EXCLUDE_BONES;
  const underMeshes = opts.underMeshes ?? [];
  const colliders = opts.colliders ?? [];
  const outerColliders = opts.outerColliders ?? [];
  const seatCollider = opts.seat ?? null;
  const clearance = opts.clearance ?? 0.008;
  const bandHalfY = opts.bandHalfHeight ?? 0.036;
  const coneCos = opts.coneCos ?? 0.91;
  const followStiffness = Math.max(0.02, Math.min(0.95, opts.followStiffness ?? (hasHang ? 0.09 : 0.34)));
  const stiffness = Math.max(0.05, Math.min(0.95, opts.stiffness ?? (hasHang ? 0.86 : 0.72)));
  const bendStiffness = Math.max(0.01, Math.min(0.95, opts.bendStiffness ?? (hasHang ? 0.07 : 0.55)));
  const damp = 1 - Math.max(0.02, Math.min(0.3, opts.damping ?? 0.12));
  const gravity = opts.gravity ?? 9.81;
  const gravityScale = opts.gravityScale ?? (hasHang ? 1.0 : 0.25);
  const iterations = Math.max(1, Math.min(8, opts.iterations ?? 3));
  const legsToHem = opts.legsToHem ?? false;
  const teleportThreshold = opts.teleportThreshold ?? 0.65;

  const totalVerts = posAttr.count;
  const restPos = new Float32Array(posAttr.array as Float32Array);
  const origNorm = geo.attributes.normal ? new Float32Array(geo.attributes.normal.array as Float32Array) : null;
  const triCount = geo.index ? geo.index.count / 3 : totalVerts / 3;

  // Select hanging vertices (structured `hang` shell rows `pin+1..rows-1`, OR unstructured `< hangLineY`).
  const activeIndices: number[] = [];
  const blendWeightsArr: number[] = [];
  const liningIndices: number[] = [];
  const activeRowArr: number[] = [];
  const activeColArr: number[] = [];
  const vertToActive = new Int32Array(totalVerts).fill(-1);
  let restMinY = Infinity;
  let restMaxY = -Infinity;
  let effectiveHangLineY = hangLineY;

  if (hasHang && hang) {
    effectiveHangLineY = restPos[hang.pin * hang.stride * 3 + 1];
    const freeSpan = Math.max(1, hang.rows - 1 - hang.pin);
    for (let r = hang.pin + 1; r < hang.rows; r++) {
      const frac = (r - hang.pin) / freeSpan;
      // Smooth ramp off pinned ring (`r === pin+1` soft enough to move freely yet never tear seam!).
      const w = r === hang.pin + 1 ? 0.55 : Math.min(1, 0.55 + frac * 0.9);
      for (let c = 0; c < hang.stride; c++) {
        const vi = r * hang.stride + c;
        if (vi >= totalVerts) continue;
        vertToActive[vi] = activeIndices.length;
        activeIndices.push(vi);
        blendWeightsArr.push(w);
        liningIndices.push(hang.lining > 0 && vi + hang.lining < totalVerts ? vi + hang.lining : -1);
        activeRowArr.push(r);
        activeColArr.push(c);
        const ry = restPos[vi * 3 + 1];
        if (ry < restMinY) restMinY = ry;
        if (ry > restMaxY) restMaxY = ry;
      }
    }
  } else {
    for (let i = 0; i < totalVerts; i++) {
      if (vertexIsExcluded(siAttr, swAttr, i, excluded)) continue;
      const ry = restPos[i * 3 + 1];
      if (ry >= hangLineY) continue;
      const w = smoothstep01((hangLineY - ry) / blendHeight);
      if (w <= 0) continue;
      vertToActive[i] = activeIndices.length;
      activeIndices.push(i);
      blendWeightsArr.push(w);
      liningIndices.push(-1);
      activeRowArr.push(-1);
      activeColArr.push(-1);
      if (ry < restMinY) restMinY = ry;
      if (ry > restMaxY) restMaxY = ry;
    }
  }

  const activeCount = activeIndices.length;
  const activeIdx = new Int32Array(activeIndices);
  const liningIdx = new Int32Array(liningIndices);
  const blendW = new Float32Array(blendWeightsArr);
  const activeRow = new Int32Array(activeRowArr);
  const activeCol = new Int32Array(activeColArr);

  // Build structural stretch/shear constraints AND soft skip-2 bending constraints separately
  // so wool pleats bend and drape under gravity instead of holding a stiff tray shape.
  // For open coats (`hang.closed === false`), NEVER link column `stride - 1` back to column `0`!
  const constraints: EdgeConstraint[] = [];
  const bendConstraints: EdgeConstraint[] = [];
  const seenEdge = new Set<number>();
  const addEdge = (va: number, vb: number, isBend = false) => {
    const aa = vertToActive[va];
    const ab = vertToActive[vb];
    if (aa < 0 || ab < 0 || aa === ab) return;
    const lo = aa < ab ? aa : ab;
    const hi = aa < ab ? ab : aa;
    const key = (isBend ? 1 : 0) * 100000000 + lo * 65536 + hi;
    if (seenEdge.has(key)) return;
    seenEdge.add(key);
    const dx = restPos[vb * 3] - restPos[va * 3];
    const dy = restPos[vb * 3 + 1] - restPos[va * 3 + 1];
    const dz = restPos[vb * 3 + 2] - restPos[va * 3 + 2];
    (isBend ? bendConstraints : constraints).push({ a: lo, b: hi, rest: Math.sqrt(dx * dx + dy * dy + dz * dz) });
  };
  if (hasHang && hang) {
    const { pin, rows, stride, closed } = hang;
    for (let r = pin + 1; r < rows; r++) {
      for (let c = 0; c < stride; c++) {
        const vi = r * stride + c;
        // Horizontal weft (respect open front!)
        if (c + 1 < stride) addEdge(vi, vi + 1, false);
        else if (closed) addEdge(vi, r * stride, false);
        // Horizontal bend skip-2 (softened separately so pleated skirts drape instead of flaring!)
        if (c + 2 < stride) addEdge(vi, vi + 2, true);
        else if (closed) addEdge(vi, r * stride + ((c + 2) % stride), true);
        // Vertical warp + diagonal shear
        if (r + 1 < rows) {
          const down = (r + 1) * stride;
          addEdge(vi, down + c, false);
          if (c + 1 < stride) {
            addEdge(vi, down + c + 1, false);
            addEdge(vi + 1, down + c, false);
          } else if (closed) {
            addEdge(vi, down, false);
            addEdge(r * stride, down + c, false);
          }
        }
        // Vertical bend skip-2 (soft wool drape!)
        if (r + 2 < rows) addEdge(vi, (r + 2) * stride + c, true);
      }
    }
  } else if (geo.index) {
    const idx = geo.index;
    for (let t = 0; t < idx.count; t += 3) {
      const a = idx.getX(t), b = idx.getX(t + 1), c = idx.getX(t + 2);
      addEdge(a, b, false);
      addEdge(b, c, false);
      addEdge(c, a, false);
    }
  }

  // Simulation buffers (world space).
  const targetPos = new Float64Array(activeCount * 3);
  const simPos = new Float64Array(activeCount * 3);
  const prevPos = new Float64Array(activeCount * 3);
  const skinMats = new Float64Array(activeCount * 9);
  const tmpMat = new Float64Array(9);
  const tmpLocal = new THREE.Vector3();
  const tmpWorld = new THREE.Vector3();
  const tmpDelta = new THREE.Vector3();
  const tmpBindDelta = new THREE.Vector3();
  const tmpCapA = new THREE.Vector3();
  const tmpCapB = new THREE.Vector3();
  const hipPos = new THREE.Vector3();
  const prevHipPos = new THREE.Vector3();
  const mwInv = new THREE.Matrix4();
  const mwLinearInv = new THREE.Matrix3();
  const hipBone = garment.skeleton.bones.find((b) => b.name === (opts.hipBoneName ?? 'hips')) ?? garment.skeleton.bones[0];

  let initialized = false;
  const stats: DressedGarmentStats = {
    hangLineY,
    blendHeight,
    activeVertices: activeCount,
    totalVertices: totalVerts,
    triangleCount: triCount,
    addedTriangles: 0,
    lastStepMs: 0,
  };

  const nCon = constraints.length;
  const conA = new Int32Array(nCon);
  const conB = new Int32Array(nCon);
  const conR = new Float32Array(nCon);
  for (let i = 0; i < nCon; i++) {
    conA[i] = constraints[i].a;
    conB[i] = constraints[i].b;
    conR[i] = constraints[i].rest;
  }
  const nBend = bendConstraints.length;
  const bConA = new Int32Array(nBend);
  const bConB = new Int32Array(nBend);
  const bConR = new Float32Array(nBend);
  for (let i = 0; i < nBend; i++) {
    bConA[i] = bendConstraints[i].a;
    bConB[i] = bendConstraints[i].b;
    bConR[i] = bendConstraints[i].rest;
  }

  // Normals: only triangles with a moving corner (shell or lining) change. What the still triangles
  // add to their shared corners is summed once, after a reset.
  const moves = new Uint8Array(totalVerts);
  for (let k = 0; k < activeCount; k++) {
    moves[activeIdx[k]] = 1;
    if (liningIdx[k] >= 0) moves[liningIdx[k]] = 1;
  }
  const movingTriList: number[] = [];
  const stillTriList: number[] = [];
  const normVertList: number[] = [];
  const normSlot = new Int32Array(totalVerts).fill(-1);
  if (geo.index) {
    const idx = geo.index;
    for (let t = 0; t + 2 < idx.count; t += 3) {
      const a = idx.getX(t), b = idx.getX(t + 1), c = idx.getX(t + 2);
      if (!moves[a] && !moves[b] && !moves[c]) continue;
      for (const v of [a, b, c]) {
        if (normSlot[v] < 0) normSlot[v] = normVertList.push(v) - 1;
        movingTriList.push(normSlot[v]);
      }
    }
    for (let t = 0; t + 2 < idx.count; t += 3) {
      const a = idx.getX(t), b = idx.getX(t + 1), c = idx.getX(t + 2);
      if (moves[a] || moves[b] || moves[c]) continue;
      if (normSlot[a] >= 0 || normSlot[b] >= 0 || normSlot[c] >= 0) stillTriList.push(a, b, c);
    }
  }
  const normVerts = new Int32Array(normVertList);
  const movingTris = new Int32Array(movingTriList); // slots into normVerts
  const normPos = new Float64Array(normVerts.length * 3);
  const normSum = new Float64Array(normVerts.length * 3);
  const stillSum = new Float64Array(normVerts.length * 3);
  let normalsFresh = false;

  function sumStillNormals() {
    stillSum.fill(0);
    const p = posAttr.array;
    for (let t = 0; t < stillTriList.length; t += 3) {
      const a = stillTriList[t] * 3, b = stillTriList[t + 1] * 3, c = stillTriList[t + 2] * 3;
      const e1x = p[b] - p[a], e1y = p[b + 1] - p[a + 1], e1z = p[b + 2] - p[a + 2];
      const e2x = p[c] - p[a], e2y = p[c + 1] - p[a + 1], e2z = p[c + 2] - p[a + 2];
      for (let k = 0; k < 3; k++) {
        const o = normSlot[stillTriList[t + k]] * 3;
        if (o < 0) continue;
        stillSum[o] += e1y * e2z - e1z * e2y;
        stillSum[o + 1] += e1z * e2x - e1x * e2z;
        stillSum[o + 2] += e1x * e2y - e1y * e2x;
      }
    }
  }

  /** Same result as `computeVertexNormals`, without walking the sleeves, chest and collar every step. */
  function updateNormals() {
    const at = geo.attributes.normal as THREE.BufferAttribute | undefined;
    const plain = at && at.array instanceof Float32Array && at.itemSize === 3 && !('data' in at);
    if (!plain || !normalsFresh || !movingTris.length) {
      geo.computeVertexNormals();
      sumStillNormals();
      normalsFresh = true;
      return;
    }
    const p = posAttr.array, n = at.array;
    for (let i = 0, o = 0; i < normVerts.length; i++, o += 3) {
      const v = normVerts[i] * 3;
      normPos[o] = p[v]; normPos[o + 1] = p[v + 1]; normPos[o + 2] = p[v + 2];
    }
    normSum.set(stillSum);
    for (let t = 0; t < movingTris.length; t += 3) {
      const a = movingTris[t] * 3, b = movingTris[t + 1] * 3, c = movingTris[t + 2] * 3;
      const ax = normPos[a], ay = normPos[a + 1], az = normPos[a + 2];
      const e1x = normPos[b] - ax, e1y = normPos[b + 1] - ay, e1z = normPos[b + 2] - az;
      const e2x = normPos[c] - ax, e2y = normPos[c + 1] - ay, e2z = normPos[c + 2] - az;
      const nx = e1y * e2z - e1z * e2y;
      const ny = e1z * e2x - e1x * e2z;
      const nz = e1x * e2y - e1y * e2x;
      normSum[a] += nx; normSum[a + 1] += ny; normSum[a + 2] += nz;
      normSum[b] += nx; normSum[b + 1] += ny; normSum[b + 2] += nz;
      normSum[c] += nx; normSum[c + 1] += ny; normSum[c + 2] += nz;
    }
    for (let i = 0, o = 0; i < normVerts.length; i++, o += 3) {
      const v = normVerts[i] * 3;
      const x = normSum[o], y = normSum[o + 1], z = normSum[o + 2];
      const inv = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
      n[v] = x * inv; n[v + 1] = y * inv; n[v + 2] = z * inv;
    }
    at.needsUpdate = true;
  }

  let pinWorldY = 0;

  // Precompute static under-mesh indices and reuse typed buffers + 384 bucket arrays across every step.
  interface CachedUnderMesh {
    mesh: THREE.SkinnedMesh;
    vertIds: Int32Array;
    triIds: Int32Array;
    vertWorld: Float32Array;
    position: () => ArrayLike<number>;
    skinIndex: () => ArrayLike<number>;
    skinWeight: () => ArrayLike<number>;
  }
  const underCaches: CachedUnderMesh[] = [];
  let underMaxVerts = 0;
  for (const mesh of underMeshes) {
    const pos = mesh.geometry.attributes.position;
    const si = mesh.geometry.attributes.skinIndex;
    const sw = mesh.geometry.attributes.skinWeight;
    if (!pos || !si || !sw) continue;
    const ex = excludedBoneSet(mesh.skeleton, underExclude);
    const vKeep = new Uint8Array(pos.count);
    const vList: number[] = [];
    for (let i = 0; i < pos.count; i++) {
      if (!vertexIsExcluded(si, sw, i, ex)) {
        vKeep[i] = 1;
        vList.push(i);
      }
    }
    const idx = mesh.geometry.index;
    const tList: number[] = [];
    if (idx) {
      for (let t = 0; t < idx.count; t += 3) {
        const a = idx.getX(t), b = idx.getX(t + 1), c = idx.getX(t + 2);
        if (vKeep[a] && vKeep[b] && vKeep[c]) tList.push(a, b, c);
      }
    }
    underCaches.push({
      mesh,
      vertIds: new Int32Array(vList),
      triIds: new Int32Array(tList),
      vertWorld: new Float32Array(pos.count * 3),
      position: plainValues(mesh, 'position', 3),
      skinIndex: plainValues(mesh, 'skinIndex', 4),
      skinWeight: plainValues(mesh, 'skinWeight', 4),
    });
    underMaxVerts += vList.length + tList.length / 3;
  }
  const underCap = Math.max(1, underMaxVerts);
  const underX = new Float32Array(underCap);
  const underY = new Float32Array(underCap);
  const underZ = new Float32Array(underCap);
  const underR = new Float32Array(underCap);
  const underDx = new Float32Array(underCap);
  const underDz = new Float32Array(underCap);
  const gridYBins = 12;
  const gridABins = 32;
  const gridBuckets: number[][] = Array.from({ length: gridYBins * gridABins }, () => []);
  const pooledGrid: UnderGrid = {
    x: underX, y: underY, z: underZ, r: underR, dx: underDx, dz: underDz,
    count: 0, yMin: 0, ySpan: 1, yBins: gridYBins, aBins: gridABins, buckets: gridBuckets,
  };

  function fillUnderGrid(hipX: number, hipZ: number, yMin: number, yMax: number): UnderGrid {
    let count = 0;
    for (let u = 0; u < underCaches.length; u++) {
      const uc = underCaches[u];
      const mesh = uc.mesh;
      mesh.skeleton.update();
      if (mesh.skeleton.boneTexture) mesh.skeleton.boneTexture.needsUpdate = true;
      const bm = mesh.skeleton.boneMatrices;
      if (!bm) continue;
      const pArr = uc.position();
      const siArr = uc.skinIndex();
      const swArr = uc.skinWeight();
      const bindM = mesh.bindMatrix.elements;
      const bindI = mesh.bindMatrixInverse.elements;
      const mwe = mesh.matrixWorld.elements;
      const vw = uc.vertWorld;
      const vIds = uc.vertIds;
      for (let i = 0; i < vIds.length; i++) {
        const vi = vIds[i];
        const i3 = vi * 3;
        const i4 = vi * 4;
        const px = pArr[i3], py = pArr[i3 + 1], pz = pArr[i3 + 2];
        const bx = bindM[0] * px + bindM[4] * py + bindM[8] * pz + bindM[12];
        const by = bindM[1] * px + bindM[5] * py + bindM[9] * pz + bindM[13];
        const bz = bindM[2] * px + bindM[6] * py + bindM[10] * pz + bindM[14];
        let sx = 0, sy = 0, sz = 0;
        for (let k = 0; k < 4; k++) {
          const w = swArr[i4 + k];
          if (w === 0) continue;
          const o = siArr[i4 + k] * 16;
          sx += (bm[o] * bx + bm[o + 4] * by + bm[o + 8] * bz + bm[o + 12]) * w;
          sy += (bm[o + 1] * bx + bm[o + 5] * by + bm[o + 9] * bz + bm[o + 13]) * w;
          sz += (bm[o + 2] * bx + bm[o + 6] * by + bm[o + 10] * bz + bm[o + 14]) * w;
        }
        const lx = bindI[0] * sx + bindI[4] * sy + bindI[8] * sz + bindI[12];
        const ly = bindI[1] * sx + bindI[5] * sy + bindI[9] * sz + bindI[13];
        const lz = bindI[2] * sx + bindI[6] * sy + bindI[10] * sz + bindI[14];
        const wx = mwe[0] * lx + mwe[4] * ly + mwe[8] * lz + mwe[12];
        const wy = mwe[1] * lx + mwe[5] * ly + mwe[9] * lz + mwe[13];
        const wz = mwe[2] * lx + mwe[6] * ly + mwe[10] * lz + mwe[14];
        vw[i3] = wx;
        vw[i3 + 1] = wy;
        vw[i3 + 2] = wz;
        if (wy >= yMin && wy <= yMax) {
          underX[count] = wx;
          underY[count] = wy;
          underZ[count] = wz;
          count++;
        }
      }
      const ti = uc.triIds;
      for (let t = 0; t < ti.length; t += 3) {
        const a3 = ti[t] * 3, b3 = ti[t + 1] * 3, c3 = ti[t + 2] * 3;
        const cy = (vw[a3 + 1] + vw[b3 + 1] + vw[c3 + 1]) / 3;
        if (cy >= yMin && cy <= yMax) {
          underX[count] = (vw[a3] + vw[b3] + vw[c3]) / 3;
          underY[count] = cy;
          underZ[count] = (vw[a3 + 2] + vw[b3 + 2] + vw[c3 + 2]) / 3;
          count++;
        }
      }
    }
    const ySpan = Math.max(0.05, yMax - yMin);
    for (let i = 0; i < gridBuckets.length; i++) gridBuckets[i].length = 0;
    const invTau = gridABins / (Math.PI * 2);
    for (let i = 0; i < count; i++) {
      const rx = underX[i] - hipX;
      const rz = underZ[i] - hipZ;
      const r = Math.hypot(rx, rz);
      underR[i] = r;
      if (r < 0.015) continue;
      underDx[i] = rx / r;
      underDz[i] = rz / r;
      const yb = Math.max(0, Math.min(gridYBins - 1, Math.floor(((underY[i] - yMin) / ySpan) * gridYBins)));
      let ang = Math.atan2(rz, rx);
      if (ang < 0) ang += Math.PI * 2;
      const ab = Math.min(gridABins - 1, Math.floor(ang * invTau));
      gridBuckets[yb * gridABins + ab].push(i);
    }
    pooledGrid.count = count;
    pooledGrid.yMin = yMin;
    pooledGrid.ySpan = ySpan;
    return pooledGrid;
  }

  function computeTargets() {
    garment.updateMatrixWorld(true);
    garment.skeleton.update();
    if (garment.skeleton.boneTexture) garment.skeleton.boneTexture.needsUpdate = true;
    hipPos.setFromMatrixPosition(hipBone.matrixWorld);
    const mw = garment.matrixWorld;
    const bm = garment.skeleton.boneMatrices;
    if (!bm) return;

    if (hasHang && hang) {
      let pinSumY = 0;
      let pinCount = 0;
      const pinBase = hang.pin * hang.stride;
      for (let c = 0; c < hang.stride; c++) {
        const vi = pinBase + c;
        if (vi >= totalVerts) break;
        skinPointInto(
          bm,
          garment.bindMatrix,
          garment.bindMatrixInverse,
          siAttr,
          swAttr,
          vi,
          restPos[vi * 3],
          restPos[vi * 3 + 1],
          restPos[vi * 3 + 2],
          tmpMat,
          tmpLocal,
        );
        tmpWorld.copy(tmpLocal).applyMatrix4(mw);
        pinSumY += tmpWorld.y;
        pinCount++;
      }
      pinWorldY = pinCount > 0 ? pinSumY / pinCount : hipPos.y + (effectiveHangLineY - 0.90);
    } else {
      pinWorldY = hipPos.y + (effectiveHangLineY - 0.90);
    }

    for (let k = 0; k < activeCount; k++) {
      const vi = activeIdx[k];
      skinPointInto(
        bm,
        garment.bindMatrix,
        garment.bindMatrixInverse,
        siAttr,
        swAttr,
        vi,
        restPos[vi * 3],
        restPos[vi * 3 + 1],
        restPos[vi * 3 + 2],
        tmpMat,
        tmpLocal,
      );
      for (let j = 0; j < 9; j++) skinMats[k * 9 + j] = tmpMat[j];
      tmpWorld.copy(tmpLocal).applyMatrix4(mw);
      targetPos[k * 3] = tmpWorld.x;
      targetPos[k * 3 + 1] = tmpWorld.y;
      targetPos[k * 3 + 2] = tmpWorld.z;
    }
  }

  function reset() {
    // Restore original bind pose first so computeTargets measures the un-displaced garment.
    normalsFresh = false;
    (posAttr.array as Float32Array).set(restPos);
    posAttr.needsUpdate = true;
    if (origNorm && geo.attributes.normal) {
      (geo.attributes.normal.array as Float32Array).set(origNorm);
      geo.attributes.normal.needsUpdate = true;
    }
    if (!activeCount) return;
    computeTargets();
    simPos.set(targetPos);
    prevPos.set(targetPos);
    prevHipPos.copy(hipPos);
    initialized = true;
  }

  function projectCapsules() {
    if (!colliders.length) return;
    for (const col of colliders) {
      tmpCapA.set(col.a[0], col.a[1], col.a[2]).applyMatrix4(col.bone.matrixWorld);
      tmpCapB.set(col.b[0], col.b[1], col.b[2]).applyMatrix4(col.bone.matrixWorld);
      const abx = tmpCapB.x - tmpCapA.x, aby = tmpCapB.y - tmpCapA.y, abz = tmpCapB.z - tmpCapA.z;
      const ab2 = abx * abx + aby * aby + abz * abz || 1e-9;
      const minR = col.radius + clearance * 0.65;
      const minR2 = minR * minR;
      for (let k = 0; k < activeCount; k++) {
        const px = simPos[k * 3], py = simPos[k * 3 + 1], pz = simPos[k * 3 + 2];
        const t = clamp01(((px - tmpCapA.x) * abx + (py - tmpCapA.y) * aby + (pz - tmpCapA.z) * abz) / ab2);
        const qx = tmpCapA.x + abx * t, qy = tmpCapA.y + aby * t, qz = tmpCapA.z + abz * t;
        const dx = px - qx, dy = py - qy, dz = pz - qz;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < minR2 && d2 > 1e-12) {
          const d = Math.sqrt(d2);
          const push = (minR - d) * (hasHang ? 1.0 : blendW[k]);
          simPos[k * 3] += (dx / d) * push;
          simPos[k * 3 + 1] += (dy / d) * push;
          simPos[k * 3 + 2] += (dz / d) * push;
        }
      }
    }
  }

  /** Push cloth gently INWARD away from hands/forearms so hands never pass inside the coat or skirt. */
  function projectOuterHands(guardLegs = false) {
    if (!outerColliders.length) return;
    for (const col of outerColliders) {
      tmpCapA.set(col.a[0], col.a[1], col.a[2]).applyMatrix4(col.bone.matrixWorld);
      tmpCapB.set(col.b[0], col.b[1], col.b[2]).applyMatrix4(col.bone.matrixWorld);
      const abx = tmpCapB.x - tmpCapA.x, aby = tmpCapB.y - tmpCapA.y, abz = tmpCapB.z - tmpCapA.z;
      const ab2 = abx * abx + aby * aby + abz * abz || 1e-9;
      const minR = col.radius + 0.010;
      const minR2 = minR * minR;
      for (let k = 0; k < activeCount; k++) {
        const px = simPos[k * 3], py = simPos[k * 3 + 1], pz = simPos[k * 3 + 2];
        const t = clamp01(((px - tmpCapA.x) * abx + (py - tmpCapA.y) * aby + (pz - tmpCapA.z) * abz) / ab2);
        const qx = tmpCapA.x + abx * t, qy = tmpCapA.y + aby * t, qz = tmpCapA.z + abz * t;
        const dx = px - qx, dy = py - qy, dz = pz - qz;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < minR2 && d2 > 1e-12) {
          const d = Math.sqrt(d2);
          // Tuck cloth inward toward the hip centerline instead of pulling it out around the hand.
          const toHipX = hipPos.x - qx, toHipZ = hipPos.z - qz;
          const th = Math.sqrt(toHipX * toHipX + toHipZ * toHipZ) || 1e-6;
          const push = (minR - d) * (guardLegs ? 1.0 : 0.85);
          const nx = px + (toHipX / th) * push;
          const nz = pz + (toHipZ / th) * push;
          if (guardLegs) {
            let blocked = false;
            for (const lc of colliders) {
              tmpThighP.set(lc.a[0], lc.a[1], lc.a[2]).applyMatrix4(lc.bone.matrixWorld);
              tmpKnee.set(lc.b[0], lc.b[1], lc.b[2]).applyMatrix4(lc.bone.matrixWorld);
              const lbx = tmpKnee.x - tmpThighP.x, lby = tmpKnee.y - tmpThighP.y, lbz = tmpKnee.z - tmpThighP.z;
              const lb2 = lbx * lbx + lby * lby + lbz * lbz || 1e-9;
              const lt = clamp01(((nx - tmpThighP.x) * lbx + (py - tmpThighP.y) * lby + (nz - tmpThighP.z) * lbz) / lb2);
              const lqx = tmpThighP.x + lbx * lt, lqy = tmpThighP.y + lby * lt, lqz = tmpThighP.z + lbz * lt;
              const safeR = lc.radius + 0.010;
              const ld2 = (nx - lqx) ** 2 + (py - lqy) ** 2 + (nz - lqz) ** 2;
              if (ld2 < safeR * safeR) {
                blocked = true;
                break;
              }
            }
            if (blocked) continue;
          }
          simPos[k * 3] = nx;
          simPos[k * 3 + 2] = nz;
        }
      }
    }
  }

  /** Keep open-coat left (`c = 0..2`, `+X`) and right (`c = stride-3..stride-1`, `-X`) edges apart in hip space. */
  const tmpHipRight = new THREE.Vector3();
  const tmpHipFwd = new THREE.Vector3();
  function enforceOpenFront() {
    if (!hasHang || !hang || hang.closed) return;
    const m = hipBone.matrixWorld.elements;
    tmpHipRight.set(m[0], 0, m[2]).normalize();
    tmpHipFwd.set(m[8], 0, m[10]).normalize();
    const stride = hang.stride;
    for (let k = 0; k < activeCount; k++) {
      const c = activeCol[k];
      const isLeftEdge = c <= 2;
      const isRightEdge = c >= stride - 3;
      if (!isLeftEdge && !isRightEdge) continue;
      const i3 = k * 3;
      const rx = simPos[i3] - hipPos.x;
      const rz = simPos[i3 + 2] - hipPos.z;
      const fwdDot = rx * tmpHipFwd.x + rz * tmpHipFwd.z;
      if (fwdDot < 0.02) continue;
      const lat = rx * tmpHipRight.x + rz * tmpHipRight.z;
      const edgePad = minFrontHalfGap + (isLeftEdge ? c : stride - 1 - c) * 0.012;
      if (isLeftEdge && lat < edgePad) {
        const push = edgePad - lat;
        simPos[i3] += tmpHipRight.x * push;
        simPos[i3 + 2] += tmpHipRight.z * push;
      } else if (isRightEdge && lat > -edgePad) {
        const push = lat + edgePad;
        simPos[i3] -= tmpHipRight.x * push;
        simPos[i3 + 2] -= tmpHipRight.z * push;
      }
    }
    void activeRow;
  }

  function projectUnderMeshes(grid: UnderGrid) {
    if (!grid.count) return;
    // Feather the push smoothly across a narrow band outside `coneCos` so adjacent columns
    // straddling the cone edge wrap around a kicking leg instead of forming a radial cliff
    // whose triangle midpoint cuts back inside the leg.
    const outerCos = Math.max(-1, coneCos - 0.12);
    const cosSpan = Math.max(1e-4, coneCos - outerCos);
    const yBins = grid.yBins, aBins = grid.aBins;
    const yMin = grid.yMin, ySpan = grid.ySpan;
    const gY = grid.y, gR = grid.r, gDx = grid.dx, gDz = grid.dz, gBuckets = grid.buckets;
    const yStep = Math.max(1, Math.floor((bandHalfY / ySpan) * yBins) + 1);
    const aStep = Math.max(2, Math.floor((Math.acos(outerCos) / (Math.PI * 2)) * aBins) + 1);
    const invTau = aBins / (Math.PI * 2);

    // Push each hanging cloth vertex radially outside actual posed under-mesh vertices
    // in its neighboring (yBand, angleBin) spatial buckets — guaranteeing zero leg-through-cloth.
    for (let k = 0; k < activeCount; k++) {
      const w = blendW[k];
      if (w <= 0.001) continue;
      const i3 = k * 3;
      const px = simPos[i3], py = simPos[i3 + 1], pz = simPos[i3 + 2];
      const rx = px - hipPos.x, rz = pz - hipPos.z;
      const r = Math.sqrt(rx * rx + rz * rz);
      if (r < 0.015) continue;
      const dx = rx / r, dz = rz / r;
      const yc = Math.max(0, Math.min(yBins - 1, Math.floor(((py - yMin) / ySpan) * yBins)));
      let ang = Math.atan2(rz, rx);
      if (ang < 0) ang += Math.PI * 2;
      const ac = Math.min(aBins - 1, Math.floor(ang * invTau));
      const ybLo = Math.max(0, yc - yStep), ybHi = Math.min(yBins - 1, yc + yStep);

      let reqR = r;
      let minNeedR = r - clearance;
      for (let yb = ybLo; yb <= ybHi; yb++) {
        const rowOff = yb * aBins;
        for (let da = -aStep; da <= aStep; da++) {
          const ab = (ac + da + aBins) % aBins;
          const bkt = gBuckets[rowOff + ab];
          for (let bi = 0; bi < bkt.length; bi++) {
            const ui = bkt[bi];
            const ur = gR[ui];
            if (ur <= minNeedR) continue;
            const dy = gY[ui] - py;
            if (dy > bandHalfY || dy < -bandHalfY) continue;
            const cos = gDx[ui] * dx + gDz[ui] * dz;
            if (cos < outerCos) continue;
            const rawNeed = ur + clearance;
            let need = rawNeed;
            if (cos < coneCos) {
              const t = (cos - outerCos) / cosSpan;
              need = r + (rawNeed - r) * (t * t * (3 - 2 * t));
              if (need <= reqR) continue;
            }
            reqR = need;
            minNeedR = need - clearance;
          }
        }
      }

      if (reqR > r) {
        const push = reqR - r;
        simPos[i3] += dx * push;
        simPos[i3 + 2] += dz * push;
      }
    }
  }

  const thighBones = [
    garment.skeleton.bones.find((b) => b.name === 'thighL'),
    garment.skeleton.bones.find((b) => b.name === 'thighR'),
  ].filter(Boolean) as THREE.Object3D[];
  const shinBones = [
    garment.skeleton.bones.find((b) => b.name === 'shinL'),
    garment.skeleton.bones.find((b) => b.name === 'shinR'),
  ];
  const tmpKnee = new THREE.Vector3();
  const tmpThighP = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const tmpFwdV = new THREE.Vector3();

  function seatedAmount(): number {
    if (!thighBones.length) return 0;
    const m = hipBone.matrixWorld.elements;
    const hfx = m[8], hfz = m[10];
    const hfl = Math.sqrt(hfx * hfx + hfz * hfz) || 1;
    const fx = hfx / hfl, fz = hfz / hfl;
    // Require both thighs pitched forward together against the horizontal hip axis
    // so a striding or leaning runner never triggers the seated thigh drape or seat plane.
    let pair = Infinity;
    for (const tb of thighBones) {
      tb.getWorldQuaternion(tmpQuat);
      tmpFwdV.set(0, -1, 0).applyQuaternion(tmpQuat);
      const fDot = tmpFwdV.x * fx + tmpFwdV.z * fz;
      if (fDot < pair) pair = fDot;
    }
    return clamp01((pair - 0.40) / 0.45);
  }

  /** Horizontal seat plane collider: resting rear skirt/coat panels flat on top of the seat and spilling off its edges. */
  function projectSeatPlane(seatAmt: number) {
    if (!seatCollider || seatAmt <= 0.15) return;
    const m = hipBone.matrixWorld.elements;
    const hfx = m[8], hfz = m[10], hfl = Math.sqrt(hfx * hfx + hfz * hfz) || 1;
    const fx = hfx / hfl, fz = hfz / hfl;
    const hrx = m[0], hrz = m[2], hrl = Math.sqrt(hrx * hrx + hrz * hrz) || 1;
    const rxB = hrx / hrl, rzB = hrz / hrl;
    const topY = seatCollider.y + (seatCollider.thickness ?? 0.008);
    const { minX, maxX, minZ, maxZ } = seatCollider;
    for (let k = 0; k < activeCount; k++) {
      const i3 = k * 3;
      const py = simPos[i3 + 1];
      if (py >= topY) continue;
      const relX = simPos[i3] - hipPos.x;
      const relZ = simPos[i3 + 2] - hipPos.z;
      const lat = relX * rxB + relZ * rzB;
      const fwd = relX * fx + relZ * fz;
      if (lat >= minX && lat <= maxX && fwd >= minZ && fwd <= maxZ) {
        // Gentle friction when resting on the seat prevents jitter or sliding off under small motions.
        simPos[i3 + 1] = topY;
        prevPos[i3 + 1] = Math.min(prevPos[i3 + 1], topY);
        prevPos[i3] = simPos[i3] - (simPos[i3] - prevPos[i3]) * 0.6;
        prevPos[i3 + 2] = simPos[i3 + 2] - (simPos[i3 + 2] - prevPos[i3 + 2]) * 0.6;
      }
    }
  }

  /**
   * Seat-aware drape:
   * - Closed wool skirt (`pleats`): lies along the tops of the thighs, drops smoothly over the
   *   knees and down past the shins under gravity (no stiff horizontal tray!), while the back rests
   *   on the seat plane and sides drape off the outer thighs/bench.
   * - Open wool coat (`overcoat`): back panel rests cleanly on top of the seat (or cascades behind
   *   its rear edge), while both front panels follow beside the outer thighs and drop smoothly beside
   *   the knees without crossing or stretching the lining across the shins.
   */
  function drapeOverSeatedThighs(seat: number, pinWorldY: number) {
    if (seat <= 0.10 || !hasHang || !hang) return;
    const m = hipBone.matrixWorld.elements;
    const hfx = m[8], hfz = m[10], hfl = Math.sqrt(hfx * hfx + hfz * hfz) || 1;
    const fx = hfx / hfl, fz = hfz / hfl;
    const hrx = m[0], hrz = m[2], hrl = Math.sqrt(hrx * hrx + hrz * hrz) || 1;
    const rxB = hrx / hrl, rzB = hrz / hrl;
    const waistMaxY = pinWorldY + 0.005;

    if (!hang.closed) {
      const stride = hang.stride;
      const seatHalfW = seatCollider ? Math.max(Math.abs(seatCollider.minX), Math.abs(seatCollider.maxX)) : 0.19;
      const seatBackZ = seatCollider ? seatCollider.minZ : -0.16;
      for (let k = 0; k < activeCount; k++) {
        const vi = activeIdx[k];
        const c = activeCol[k];
        const i3 = k * 3;
        const rvx = restPos[vi * 3];
        const rvz = restPos[vi * 3 + 2];
        const relX = simPos[i3] - hipPos.x, relZ = simPos[i3 + 2] - hipPos.z;
        const restDrop = Math.max(0, effectiveHangLineY - restPos[vi * 3 + 1]);
        if (rvz < -0.02) {
          // Back panel: upper portion rests flat on the seat top; lower excess smoothly clears
          // past the rear edge `seatBackZ` so it cascades straight down behind the stool instead of pancaking!
          const fwd = relX * fx + relZ * fz;
          const wantBack = seatBackZ - Math.max(0, restDrop - 0.18) * 0.25 * seat;
          const targetBack = lerpBack(Math.min(-0.08, -0.06 - restDrop * 0.35), wantBack, seat);
          if (fwd > targetBack) {
            const back = (fwd - targetBack) * seat * 0.85;
            simPos[i3] -= fx * back;
            simPos[i3 + 2] -= fz * back;
          }
          continue;
        }
        // Front/side panels hang cleanly BESIDE the thighs & OUTSIDE the stool side edges so they
        // drape vertically instead of folding flat on top of `seatTopY` like flippers.
        const sideSign = c < stride / 2 ? 1 : -1;
        const clearLat = Math.max(Math.abs(rvx) + 0.012, seatCollider ? seatHalfW + 0.018 : 0.185);
        const lat = relX * rxB + relZ * rzB;
        if ((sideSign > 0 && lat < clearLat) || (sideSign < 0 && lat > -clearLat)) {
          const targetLat = sideSign * clearLat;
          const push = (targetLat - lat) * seat * 0.90;
          simPos[i3] += rxB * push;
          simPos[i3 + 2] += rzB * push;
        }
        // Guide open front edges gently forward alongside the seated thighs (not tucked behind calves!).
        const wantFwd = (0.04 + Math.min(0.18, restDrop * 0.34)) * seat;
        const fwdNow = (simPos[i3] - hipPos.x) * fx + (simPos[i3 + 2] - hipPos.z) * fz;
        if (fwdNow < wantFwd && rvz > 0.02) {
          const adv = (wantFwd - fwdNow) * 0.65 * seat;
          simPos[i3] += fx * adv;
          simPos[i3 + 2] += fz * adv;
        }
        if (simPos[i3 + 1] > waistMaxY) simPos[i3 + 1] = waistMaxY;
      }
      return;
    }

    // Closed pleated skirt: single back/side pass + thigh lap pass so nothing double-accumulates!
    const seatHalfW = seatCollider ? Math.max(Math.abs(seatCollider.minX), Math.abs(seatCollider.maxX)) : 0.19;
    let lowestKneeY = Infinity;
    for (let ti = 0; ti < thighBones.length; ti++) {
      const tb = thighBones[ti];
      if (shinBones[ti]) shinBones[ti]!.getWorldPosition(tmpKnee);
      else tmpKnee.set(0, -0.38, 0.01).applyMatrix4(tb.matrixWorld);
      if (tmpKnee.y < lowestKneeY) lowestKneeY = tmpKnee.y;
    }
    // Single pass: back anchors behind pelvis onto seat, sides tuck gently beside outer thighs (no jagged spikes!).
    for (let k = 0; k < activeCount; k++) {
      const vi = activeIdx[k];
      const rvz = restPos[vi * 3 + 2];
      const i3 = k * 3;
      const restDrop = Math.max(0, effectiveHangLineY - restPos[vi * 3 + 1]);
      const relX = simPos[i3] - hipPos.x, relZ = simPos[i3 + 2] - hipPos.z;
      const lat = relX * rxB + relZ * rzB;
      const fwd = relX * fx + relZ * fz;
      if (rvz < 0.0) {
        if (fwd > -0.06) {
          const backPush = (fwd + 0.06) * seat * 0.65;
          simPos[i3] -= fx * backPush;
          simPos[i3 + 2] -= fz * backPush;
        }
        const maxBackLat = seatHalfW + 0.020;
        if (Math.abs(lat) > maxBackLat) {
          const pull = (Math.abs(lat) - maxBackLat) * seat * 0.45 * Math.sign(lat);
          simPos[i3] -= rxB * pull;
          simPos[i3 + 2] -= rzB * pull;
        }
      } else {
        const maxSide = 0.185 + Math.min(0.025, restDrop * 0.045);
        if (Math.abs(lat) > maxSide) {
          const pullIn = (Math.abs(lat) - maxSide) * seat * 0.42 * Math.sign(lat);
          simPos[i3] -= rxB * pullIn;
          simPos[i3 + 2] -= rzB * pullIn;
        }
      }
      // Prevent any hanging corner from stretching abnormally past mid-shin.
      const hemFloor = lowestKneeY - 0.175;
      if (simPos[i3 + 1] < hemFloor) {
        simPos[i3 + 1] += (hemFloor - simPos[i3 + 1]) * seat * 0.65;
      }
      if (simPos[i3 + 1] > waistMaxY) simPos[i3 + 1] = waistMaxY;
    }

    // Thigh lap pass: smooth drape along thighs, cascading vertically right over the kneecap!
    for (let ti = 0; ti < thighBones.length; ti++) {
      const tb = thighBones[ti];
      tb.getWorldPosition(tmpThighP);
      if (shinBones[ti]) shinBones[ti]!.getWorldPosition(tmpKnee);
      else tmpKnee.set(0, -0.38, 0.01).applyMatrix4(tb.matrixWorld);
      const abx = tmpKnee.x - tmpThighP.x, aby = tmpKnee.y - tmpThighP.y, abz = tmpKnee.z - tmpThighP.z;
      const abHoriz2 = Math.max(1e-6, abx * abx + abz * abz);
      const thighRad = 0.080 + Math.min(clearance, 0.012);
      const kneeFwd = (tmpKnee.x - hipPos.x) * fx + (tmpKnee.z - hipPos.z) * fz;
      const tLat = (tmpThighP.x - hipPos.x) * rxB + (tmpThighP.z - hipPos.z) * rzB;
      for (let k = 0; k < activeCount; k++) {
        const vi = activeIdx[k];
        const rvz = restPos[vi * 3 + 2];
        if (rvz < 0.035) continue;
        const i3 = k * 3;
        const px = simPos[i3], py = simPos[i3 + 1], pz = simPos[i3 + 2];
        const relX = px - hipPos.x, relZ = pz - hipPos.z;
        const lat = relX * rxB + relZ * rzB;
        if (Math.abs(lat - tLat) > 0.14) continue;
        const fwd = relX * fx + relZ * fz;
        const restDrop = Math.max(0, effectiveHangLineY - restPos[vi * 3 + 1]);
        const t = clamp01(((px - tmpThighP.x) * abx + (pz - tmpThighP.z) * abz) / abHoriz2);
        const qx = tmpThighP.x + abx * t, qy = tmpThighP.y + aby * t, qz = tmpThighP.z + abz * t;
        const lapTopY = Math.min(waistMaxY, qy + thighRad);
        const distHoriz = Math.sqrt((px - qx) ** 2 + (pz - qz) ** 2);
        if (restDrop < 0.34) {
          if (py < lapTopY && distHoriz < 0.145) {
            simPos[i3 + 1] += (lapTopY - py) * seat * 0.85;
          }
          const targetFwd = Math.min(kneeFwd, 0.08 + restDrop * 0.85) * seat;
          if (fwd < targetFwd) {
            const pF = (targetFwd - fwd) * 0.24 * seat;
            simPos[i3] += fx * pF;
            simPos[i3 + 2] += fz * pF;
          }
        } else {
          const overKneeFwd = kneeFwd + 0.030 + Math.min(0.018, (restDrop - 0.34) * 0.04);
          if (fwd < overKneeFwd && py > tmpKnee.y - 0.26) {
            const pF = (overKneeFwd - fwd) * seat * 0.72;
            simPos[i3] += fx * pF;
            simPos[i3 + 2] += fz * pF;
          }
          if (py > tmpKnee.y + thighRad * 0.90 && distHoriz < 0.13) {
            simPos[i3 + 1] = tmpKnee.y + thighRad * 0.90;
          }
        }
        if (simPos[i3 + 1] > waistMaxY) simPos[i3 + 1] = waistMaxY;
      }
    }
  }

  const lerpBack = (a: number, b: number, t: number): number => a + (b - a) * t;
  function step(dt: number, wind?: THREE.Vector3Like) {
    if (!activeCount) return;
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    computeTargets();
    const seat = seatedAmount();

    let minY = Infinity, maxY = -Infinity;
    for (let k = 0; k < activeCount; k++) {
      const ty = targetPos[k * 3 + 1];
      if (ty < minY) minY = ty;
      if (ty > maxY) maxY = ty;
    }

    const jumped = !initialized || prevHipPos.distanceTo(hipPos) > teleportThreshold;
    if (jumped) {
      simPos.set(targetPos);
      prevPos.set(targetPos);
      prevHipPos.copy(hipPos);
      initialized = true;
    } else if (dt > 0) {
      const h = Math.min(0.05, dt);
      const h2 = h * h;
      const wx = wind?.x ?? 0;
      const wy = wind?.y ?? 0;
      const wz = wind?.z ?? 0;

      // Verlet integration + speed clamp (prevents upward impulse flips without starving fast strides).
      const maxStep = 0.075;
      for (let k = 0; k < activeCount; k++) {
        const i3 = k * 3;
        const w = blendW[k];
        const px = simPos[i3], py = simPos[i3 + 1], pz = simPos[i3 + 2];
        const rvx = (px - prevPos[i3]) * damp;
        const rvy = (py - prevPos[i3 + 1]) * damp;
        const rvz = (pz - prevPos[i3 + 2]) * damp;
        const rvLen = Math.sqrt(rvx * rvx + rvy * rvy + rvz * rvz);
        const rvS = rvLen > maxStep ? maxStep / rvLen : 1;
        const vx = rvx * rvS, vy = rvy * rvS, vz = rvz * rvS;
        prevPos[i3] = px;
        prevPos[i3 + 1] = py;
        prevPos[i3 + 2] = pz;

        const tx = targetPos[i3], ty = targetPos[i3 + 1], tz = targetPos[i3 + 2];
        const pull = followStiffness * (1 - 0.72 * w) + (1 - w) * 0.58;
        const pullY = hasHang ? followStiffness * (1 - 0.90 * w) + (1 - w) * (seat > 0.2 ? 0.14 : 0.30) : Math.max(pull, 0.52);
        let nx = px + vx + wx * w * h2 * 1.45;
        let ny = py + vy + (wy - gravity * gravityScale) * w * h2;
        let nz = pz + vz + wz * w * h2 * 1.45;
        nx += (tx - nx) * (seat > 0.2 ? pull * 0.35 : pull);
        ny += (ty - ny) * (seat > 0.2 ? pullY * 0.18 : pullY);
        nz += (tz - nz) * (seat > 0.2 ? pull * 0.35 : pull);
        if (hasHang && ny > pinWorldY + 0.01) ny = pinWorldY + 0.01;
        simPos[i3] = nx;
        simPos[i3 + 1] = ny;
        simPos[i3 + 2] = nz;
      }
      prevHipPos.copy(hipPos);
    }

    // Distance constraints over flat typed arrays (zero JS object indirection).
    for (let it = 0; it < iterations; it++) {
      for (let c = 0; c < nCon; c++) {
        const a = conA[c], b = conB[c];
        const a3 = a * 3, b3 = b * 3;
        const dx = simPos[b3] - simPos[a3];
        const dy = simPos[b3 + 1] - simPos[a3 + 1];
        const dz = simPos[b3 + 2] - simPos[a3 + 2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d < 1e-6) continue;
        const err = ((d - conR[c]) / d) * stiffness;
        const wa = blendW[a], wb = blendW[b];
        const wSum = wa + wb || 1;
        const fa = err * (wa / wSum), fb = err * (wb / wSum);
        simPos[a3] += dx * fa;
        simPos[a3 + 1] += dy * fa;
        simPos[a3 + 2] += dz * fa;
        simPos[b3] -= dx * fb;
        simPos[b3 + 1] -= dy * fb;
        simPos[b3 + 2] -= dz * fb;
      }
      for (let c = 0; c < nBend; c++) {
        const a = bConA[c], b = bConB[c];
        const a3 = a * 3, b3 = b * 3;
        const dx = simPos[b3] - simPos[a3];
        const dy = simPos[b3 + 1] - simPos[a3 + 1];
        const dz = simPos[b3 + 2] - simPos[a3 + 2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d < 1e-6) continue;
        const err = ((d - bConR[c]) / d) * bendStiffness;
        const wa = blendW[a], wb = blendW[b];
        const wSum = wa + wb || 1;
        const fa = err * (wa / wSum), fb = err * (wb / wSum);
        simPos[a3] += dx * fa;
        simPos[a3 + 1] += dy * fa;
        simPos[a3 + 2] += dz * fa;
        simPos[b3] -= dx * fb;
        simPos[b3 + 1] -= dy * fb;
        simPos[b3 + 2] -= dz * fb;
      }
      enforceOpenFront();
    }
    // Single crisp worn-mesh, capsule, seat plane & open-front projection pass after constraints.
    projectCapsules();
    drapeOverSeatedThighs(seat, pinWorldY);
    projectSeatPlane(seat);
    enforceOpenFront();
    if (!(seat > 0.25 && hasHang && hang && !hang.closed) && underCaches.length) {
      let low = minY - 0.03, high = maxY + 0.03;
      if (legsToHem) {
        for (let k = 0; k < activeCount; k++) {
          const y = simPos[k * 3 + 1];
          if (y - bandHalfY < low) low = y - bandHalfY;
          if (y + bandHalfY > high) high = y + bandHalfY;
        }
      }
      const underGrid = fillUnderGrid(hipPos.x, hipPos.z, low, high);
      projectUnderMeshes(underGrid);
      enforceOpenFront();
    }
    projectSeatPlane(seat);
    projectOuterHands(true);

    // Transform world displacement back through meshWorld^-1 * inv(skinMatrix_3x3) into bind-local position.
    // For double-layered garments (`hang.lining > 0`), apply the exact paired shell delta to its lining vertex!
    mwInv.copy(garment.matrixWorld).invert();
    mwLinearInv.setFromMatrix4(mwInv);
    const outArr = posAttr.array as Float32Array;
    for (let k = 0; k < activeCount; k++) {
      const vi = activeIdx[k];
      const w = blendW[k];
      const i3 = k * 3;
      const dxW = (simPos[i3] - targetPos[i3]) * w;
      let dyW = (simPos[i3 + 1] - targetPos[i3 + 1]) * w;
      const dzW = (simPos[i3 + 2] - targetPos[i3 + 2]) * w;
      if (seatCollider && seat > 0.15) {
        const m = hipBone.matrixWorld.elements;
        const hfx = m[8], hfz = m[10], hfl = Math.sqrt(hfx * hfx + hfz * hfz) || 1;
        const hrx = m[0], hrz = m[2], hrl = Math.sqrt(hrx * hrx + hrz * hrz) || 1;
        const rx = targetPos[i3] + dxW - hipPos.x;
        const rz = targetPos[i3 + 2] + dzW - hipPos.z;
        const lat = (rx * hrx + rz * hrz) / hrl;
        const fwd = (rx * hfx + rz * hfz) / hfl;
        const topY = seatCollider.y + (seatCollider.thickness ?? 0.008);
        if (lat >= seatCollider.minX && lat <= seatCollider.maxX && fwd >= seatCollider.minZ && fwd <= seatCollider.maxZ && targetPos[i3 + 1] + dyW < topY) {
          dyW = topY - targetPos[i3 + 1];
        }
      }
      // Convert world delta -> mesh-local delta -> bind-local delta.
      tmpDelta.set(dxW, dyW, dzW).applyMatrix3(mwLinearInv);
      for (let j = 0; j < 9; j++) tmpMat[j] = skinMats[k * 9 + j];
      applyInv3x3(tmpMat, tmpDelta.x, tmpDelta.y, tmpDelta.z, tmpBindDelta);
      outArr[vi * 3] = restPos[vi * 3] + tmpBindDelta.x;
      outArr[vi * 3 + 1] = restPos[vi * 3 + 1] + tmpBindDelta.y;
      outArr[vi * 3 + 2] = restPos[vi * 3 + 2] + tmpBindDelta.z;
      const li = liningIdx[k];
      if (li >= 0) {
        outArr[li * 3] = restPos[li * 3] + tmpBindDelta.x;
        outArr[li * 3 + 1] = restPos[li * 3 + 1] + tmpBindDelta.y;
        outArr[li * 3 + 2] = restPos[li * 3 + 2] + tmpBindDelta.z;
      }
    }
    posAttr.needsUpdate = true;
    updateNormals();
    if (garment.skeleton.boneTexture) garment.skeleton.boneTexture.needsUpdate = true;
    if (typeof performance !== 'undefined') stats.lastStepMs = performance.now() - t0;
  }

  function measureClearance(cOpts: Partial<GarmentClearanceOptions> = {}): GarmentClearanceReport {
    const rep = measureGarmentClearance(garment, underMeshes, {
      hangLineY: effectiveHangLineY,
      excludeBones: opts.excludeBones ?? DEFAULT_EXCLUDE_BONES,
      underExcludeBones: underExclude,
      hipBoneName: opts.hipBoneName ?? 'hips',
      ...cOpts,
    });
    // Measure open-front gap & outer-hand intersections on current posed cloth.
    let minFrontGapM: number | null = null;
    if (hasHang && hang && !hang.closed) {
      const m = hipBone.matrixWorld.elements;
      tmpHipRight.set(m[0], 0, m[2]).normalize();
      minFrontGapM = Infinity;
      const stride = hang.stride;
      for (let r = hang.pin + 1; r < hang.rows; r++) {
        const lk = (r - hang.pin - 1) * stride;
        const rk = lk + stride - 1;
        if (rk >= activeCount) continue;
        const lLat = (simPos[lk * 3] - hipPos.x) * tmpHipRight.x + (simPos[lk * 3 + 2] - hipPos.z) * tmpHipRight.z;
        const rLat = (simPos[rk * 3] - hipPos.x) * tmpHipRight.x + (simPos[rk * 3 + 2] - hipPos.z) * tmpHipRight.z;
        minFrontGapM = Math.min(minFrontGapM, lLat - rLat);
      }
      if (!Number.isFinite(minFrontGapM)) minFrontGapM = 0;
    }
    let handHits = 0;
    if (outerColliders.length && activeCount) {
      for (const col of outerColliders) {
        tmpCapA.set(col.a[0], col.a[1], col.a[2]).applyMatrix4(col.bone.matrixWorld);
        tmpCapB.set(col.b[0], col.b[1], col.b[2]).applyMatrix4(col.bone.matrixWorld);
        const abx = tmpCapB.x - tmpCapA.x, aby = tmpCapB.y - tmpCapA.y, abz = tmpCapB.z - tmpCapA.z;
        const ab2 = abx * abx + aby * aby + abz * abz || 1e-9;
        const hr2 = (col.radius - 0.004) ** 2;
        for (let k = 0; k < activeCount; k++) {
          const px = simPos[k * 3], py = simPos[k * 3 + 1], pz = simPos[k * 3 + 2];
          const t = clamp01(((px - tmpCapA.x) * abx + (py - tmpCapA.y) * aby + (pz - tmpCapA.z) * abz) / ab2);
          const qx = tmpCapA.x + abx * t, qy = tmpCapA.y + aby * t, qz = tmpCapA.z + abz * t;
          const d2 = (px - qx) ** 2 + (py - qy) ** 2 + (pz - qz) ** 2;
          if (d2 < hr2) handHits++;
        }
      }
    }
    return { ...rep, minFrontGapM, handHits };
  }

  function dispose() {
    normalsFresh = false;
    (posAttr.array as Float32Array).set(restPos);
    posAttr.needsUpdate = true;
    if (origNorm && geo.attributes.normal) {
      (geo.attributes.normal.array as Float32Array).set(origNorm);
      geo.attributes.normal.needsUpdate = true;
    }
  }

  return { garment, stats, step, reset, measureClearance, dispose };
}
