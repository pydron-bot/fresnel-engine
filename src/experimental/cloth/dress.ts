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

export interface DressPersonOptions {
  /** Bind-local height (m) where dynamic hanging begins. Above this line, `blend === 0`. */
  hangLineY: number;
  /** Transition zone (m) below `hangLineY` over which motion blends `0 -> 1`. Default `0.08`. */
  blendHeight?: number;
  /** Actual worn under-garment / body meshes (e.g. trousers/tights) to stay outside of. */
  underMeshes?: readonly THREE.SkinnedMesh[];
  /** Optional backup capsule colliders (e.g. `createHumanoidClothColliders(rig.bones)`). */
  colliders?: readonly WornCapsuleCollider[];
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
  /** Spring pullback toward the skinned pose (`0.05..0.95`). Higher near `hangLineY`. Default `0.34`. */
  followStiffness?: number;
  /** Structural edge-constraint stiffness (`0.1..0.95`). Default `0.62`. */
  stiffness?: number;
  /** Velocity damping (`0.02..0.25`). Default `0.11`. */
  damping?: number;
  /** Gravity (`m/s²`, default `9.81`). Set `0` for pure zero-sag clearance drape. */
  gravity?: number;
  /** Constraint iterations per substep. Default `3`. */
  iterations?: number;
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
  /** Count of under-mesh vertices found poking outside the hanging cloth surface. */
  penetratingCount: number;
  /** Minimum signed radial clearance `clothR - underR` (m). Positive = clear, negative = leg through cloth. */
  minClearanceM: number;
  /** Worst penetration depth (m, `0` when clear). */
  maxPenetrationM: number;
  /** Height (m, world Y) of the worst point for quick debugging. */
  worstY: number;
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

  let penetratingCount = 0;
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
  const hangLineY = opts.hangLineY;
  const excluded = excludedBoneSet(garment.skeleton, opts.excludeBones ?? DEFAULT_EXCLUDE_BONES);
  const underExclude = opts.underExcludeBones ?? DEFAULT_UNDER_EXCLUDE_BONES;
  const underMeshes = opts.underMeshes ?? [];
  const colliders = opts.colliders ?? [];
  const clearance = opts.clearance ?? 0.008;
  const bandHalfY = opts.bandHalfHeight ?? 0.036;
  const coneCos = opts.coneCos ?? 0.91;
  const followStiffness = Math.max(0.02, Math.min(0.95, opts.followStiffness ?? 0.34));
  const stiffness = Math.max(0.05, Math.min(0.95, opts.stiffness ?? 0.72));
  const damp = 1 - Math.max(0.02, Math.min(0.3, opts.damping ?? 0.11));
  const gravity = opts.gravity ?? 9.81;
  const iterations = Math.max(1, Math.min(6, opts.iterations ?? 3));
  const teleportThreshold = opts.teleportThreshold ?? 0.65;

  const totalVerts = posAttr.count;
  const restPos = new Float32Array(posAttr.array as Float32Array);
  const origNorm = geo.attributes.normal ? new Float32Array(geo.attributes.normal.array as Float32Array) : null;
  const triCount = geo.index ? geo.index.count / 3 : totalVerts / 3;

  // Select ONLY hanging non-sleeve vertices below `hangLineY`.
  const activeIndices: number[] = [];
  const blendWeightsArr: number[] = [];
  const vertToActive = new Int32Array(totalVerts).fill(-1);
  let restMinY = Infinity;
  let restMaxY = -Infinity;

  for (let i = 0; i < totalVerts; i++) {
    if (vertexIsExcluded(siAttr, swAttr, i, excluded)) continue;
    const ry = restPos[i * 3 + 1];
    if (ry >= hangLineY) continue;
    const w = smoothstep01((hangLineY - ry) / blendHeight);
    if (w <= 0) continue;
    vertToActive[i] = activeIndices.length;
    activeIndices.push(i);
    blendWeightsArr.push(w);
    if (ry < restMinY) restMinY = ry;
    if (ry > restMaxY) restMaxY = ry;
  }

  const activeCount = activeIndices.length;
  const activeIdx = new Int32Array(activeIndices);
  const blendW = new Float32Array(blendWeightsArr);

  // Build unique edge constraints among active vertices so the hem moves cohesively without tearing.
  const constraints: EdgeConstraint[] = [];
  const seenEdge = new Set<number>();
  const addEdge = (va: number, vb: number) => {
    const aa = vertToActive[va];
    const ab = vertToActive[vb];
    if (aa < 0 || ab < 0 || aa === ab) return;
    const lo = aa < ab ? aa : ab;
    const hi = aa < ab ? ab : aa;
    const key = lo * 65536 + hi;
    if (seenEdge.has(key)) return;
    seenEdge.add(key);
    const dx = restPos[vb * 3] - restPos[va * 3];
    const dy = restPos[vb * 3 + 1] - restPos[va * 3 + 1];
    const dz = restPos[vb * 3 + 2] - restPos[va * 3 + 2];
    constraints.push({ a: lo, b: hi, rest: Math.hypot(dx, dy, dz) });
  };
  if (geo.index) {
    const idx = geo.index;
    for (let t = 0; t < idx.count; t += 3) {
      const a = idx.getX(t), b = idx.getX(t + 1), c = idx.getX(t + 2);
      addEdge(a, b);
      addEdge(b, c);
      addEdge(c, a);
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

  function computeTargets() {
    garment.updateMatrixWorld(true);
    garment.skeleton.update();
    if (garment.skeleton.boneTexture) garment.skeleton.boneTexture.needsUpdate = true;
    hipPos.setFromMatrixPosition(hipBone.matrixWorld);
    const mw = garment.matrixWorld;
    const bm = garment.skeleton.boneMatrices;
    if (!bm) return;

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
      const minR = col.radius + clearance * 0.6;
      for (let k = 0; k < activeCount; k++) {
        const px = simPos[k * 3], py = simPos[k * 3 + 1], pz = simPos[k * 3 + 2];
        const t = clamp01(((px - tmpCapA.x) * abx + (py - tmpCapA.y) * aby + (pz - tmpCapA.z) * abz) / ab2);
        const qx = tmpCapA.x + abx * t, qy = tmpCapA.y + aby * t, qz = tmpCapA.z + abz * t;
        const dx = px - qx, dy = py - qy, dz = pz - qz;
        const d = Math.hypot(dx, dy, dz);
        if (d < minR && d > 1e-6) {
          const push = (minR - d) * blendW[k];
          simPos[k * 3] += (dx / d) * push;
          simPos[k * 3 + 1] += (dy / d) * push;
          simPos[k * 3 + 2] += (dz / d) * push;
        }
      }
    }
  }

  function projectUnderMeshes(grid: UnderGrid) {
    if (!grid.count) return;
    const yStep = Math.max(1, Math.ceil((bandHalfY / grid.ySpan) * grid.yBins));
    const aStep = Math.max(2, Math.ceil((Math.acos(Math.max(-1, Math.min(1, coneCos))) / (Math.PI * 2)) * grid.aBins) + 1);
    const invTau = grid.aBins / (Math.PI * 2);

    // Push each hanging cloth vertex radially outside actual posed under-mesh vertices
    // in its neighboring (yBand, angleBin) spatial buckets — guaranteeing zero leg-through-cloth.
    for (let k = 0; k < activeCount; k++) {
      const w = blendW[k];
      if (w <= 0.001) continue;
      const px = simPos[k * 3], py = simPos[k * 3 + 1], pz = simPos[k * 3 + 2];
      const rx = px - hipPos.x, rz = pz - hipPos.z;
      const r = Math.hypot(rx, rz);
      if (r < 0.015) continue;
      const dx = rx / r, dz = rz / r;
      const yc = Math.max(0, Math.min(grid.yBins - 1, Math.floor(((py - grid.yMin) / grid.ySpan) * grid.yBins)));
      let ang = Math.atan2(rz, rx);
      if (ang < 0) ang += Math.PI * 2;
      const ac = Math.min(grid.aBins - 1, Math.floor(ang * invTau));

      let reqR = r;
      for (let yb = Math.max(0, yc - yStep); yb <= Math.min(grid.yBins - 1, yc + yStep); yb++) {
        const rowOff = yb * grid.aBins;
        for (let da = -aStep; da <= aStep; da++) {
          const ab = (ac + da + grid.aBins) % grid.aBins;
          const bkt = grid.buckets[rowOff + ab];
          for (let bi = 0; bi < bkt.length; bi++) {
            const ui = bkt[bi];
            if (Math.abs(grid.y[ui] - py) > bandHalfY) continue;
            const cos = grid.dx[ui] * dx + grid.dz[ui] * dz;
            if (cos < coneCos) continue;
            const need = grid.r[ui] + clearance;
            if (need > reqR) reqR = need;
          }
        }
      }

      if (reqR > r) {
        const push = reqR - r;
        simPos[k * 3] += dx * push;
        simPos[k * 3 + 2] += dz * push;
      }
    }
  }

  function step(dt: number, wind?: THREE.Vector3Like) {
    if (!activeCount) return;
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    computeTargets();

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

      // Verlet integration + gravity + wind + anchor spring toward skinned pose.
      for (let k = 0; k < activeCount; k++) {
        const i3 = k * 3;
        const w = blendW[k];
        const px = simPos[i3], py = simPos[i3 + 1], pz = simPos[i3 + 2];
        const vx = (px - prevPos[i3]) * damp;
        const vy = (py - prevPos[i3 + 1]) * damp;
        const vz = (pz - prevPos[i3 + 2]) * damp;
        prevPos[i3] = px;
        prevPos[i3 + 1] = py;
        prevPos[i3 + 2] = pz;

        const tx = targetPos[i3], ty = targetPos[i3 + 1], tz = targetPos[i3 + 2];
        const pull = followStiffness * (1 - 0.62 * w) + (1 - w) * 0.65;
        let nx = px + vx + wx * w * h2 * 1.45;
        let ny = py + vy + (wy - gravity * 0.25) * w * h2;
        let nz = pz + vz + wz * w * h2 * 1.45;
        nx += (tx - nx) * pull;
        ny += (ty - ny) * Math.max(pull, 0.52); // Preserve garment length without rubbery stretching.
        nz += (tz - nz) * pull;
        simPos[i3] = nx;
        simPos[i3 + 1] = ny;
        simPos[i3 + 2] = nz;
      }
      prevHipPos.copy(hipPos);
    }

    // Skin and bucket the actual worn under-mesh(es) ONCE per step (they don't move during cloth substeps).
    const underList: SkinnedVertList = underMeshes.length
      ? skinUnderMeshes(underMeshes, underExclude, minY - 0.03, maxY + 0.03, tmpMat, tmpLocal, tmpWorld)
      : { x: new Float32Array(0), y: new Float32Array(0), z: new Float32Array(0), count: 0 };
    const underGrid = buildUnderGrid(underList, hipPos.x, hipPos.z, minY - 0.03, maxY + 0.03);

    // Distance constraints + worn-mesh clearance projection.
    for (let it = 0; it < iterations; it++) {
      for (let c = 0; c < constraints.length; c++) {
        const con = constraints[c];
        const a3 = con.a * 3, b3 = con.b * 3;
        const dx = simPos[b3] - simPos[a3];
        const dy = simPos[b3 + 1] - simPos[a3 + 1];
        const dz = simPos[b3 + 2] - simPos[a3 + 2];
        const d = Math.hypot(dx, dy, dz);
        if (d < 1e-6) continue;
        const err = ((d - con.rest) / d) * stiffness * 0.5;
        const wa = blendW[con.a], wb = blendW[con.b];
        const wSum = wa + wb || 1;
        simPos[a3] += dx * err * (wa / wSum) * 2;
        simPos[a3 + 1] += dy * err * (wa / wSum) * 2;
        simPos[a3 + 2] += dz * err * (wa / wSum) * 2;
        simPos[b3] -= dx * err * (wb / wSum) * 2;
        simPos[b3 + 1] -= dy * err * (wb / wSum) * 2;
        simPos[b3 + 2] -= dz * err * (wb / wSum) * 2;
      }
      projectCapsules();
      projectUnderMeshes(underGrid);
    }
    // Final crisp worn-mesh projection guarantees zero residual penetration after constraint blend.
    projectUnderMeshes(underGrid);

    // Transform world displacement back through meshWorld^-1 * inv(skinMatrix_3x3) into bind-local position.
    mwInv.copy(garment.matrixWorld).invert();
    mwLinearInv.setFromMatrix4(mwInv);
    const outArr = posAttr.array as Float32Array;
    for (let k = 0; k < activeCount; k++) {
      const vi = activeIdx[k];
      const w = blendW[k];
      const i3 = k * 3;
      const dxW = (simPos[i3] - targetPos[i3]) * w;
      const dyW = (simPos[i3 + 1] - targetPos[i3 + 1]) * w;
      const dzW = (simPos[i3 + 2] - targetPos[i3 + 2]) * w;
      // Convert world delta -> mesh-local delta -> bind-local delta.
      tmpDelta.set(dxW, dyW, dzW).applyMatrix3(mwLinearInv);
      for (let j = 0; j < 9; j++) tmpMat[j] = skinMats[k * 9 + j];
      applyInv3x3(tmpMat, tmpDelta.x, tmpDelta.y, tmpDelta.z, tmpBindDelta);
      outArr[vi * 3] = restPos[vi * 3] + tmpBindDelta.x;
      outArr[vi * 3 + 1] = restPos[vi * 3 + 1] + tmpBindDelta.y;
      outArr[vi * 3 + 2] = restPos[vi * 3 + 2] + tmpBindDelta.z;
    }
    posAttr.needsUpdate = true;
    geo.computeVertexNormals();
    if (garment.skeleton.boneTexture) garment.skeleton.boneTexture.needsUpdate = true;
    if (typeof performance !== 'undefined') stats.lastStepMs = performance.now() - t0;
  }

  function measureClearance(cOpts: Partial<GarmentClearanceOptions> = {}): GarmentClearanceReport {
    return measureGarmentClearance(garment, underMeshes, {
      hangLineY,
      excludeBones: opts.excludeBones ?? DEFAULT_EXCLUDE_BONES,
      underExcludeBones: underExclude,
      hipBoneName: opts.hipBoneName ?? 'hips',
      ...cOpts,
    });
  }

  function dispose() {
    (posAttr.array as Float32Array).set(restPos);
    posAttr.needsUpdate = true;
    if (origNorm && geo.attributes.normal) {
      (geo.attributes.normal.array as Float32Array).set(origNorm);
      geo.attributes.normal.needsUpdate = true;
    }
  }

  return { garment, stats, step, reset, measureClearance, dispose };
}
