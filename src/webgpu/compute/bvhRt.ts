/**
 * v1.6.0: Binned-SAH Stackless Preorder Triangle BVH for WebGPU Compute Ray Tracing.
 *
 * Extracts real triangle geometry from the hero plaza structures (colonnade, travertine pedestals, benches,
 * stone pavilion, hero red torus knot, neon ring) and builds a Surface Area Heuristic (SAH) binary BVH laid out
 * in **strict preorder DFS order** so the GPU compute shader traverses the tree with **zero per-thread stack**:
 *  - Internal node `i`: hit → `i + 1` (left child), miss → `nodeMax[i].w` (subtree exit index)
 *  - Leaf node `i`: `nodeMin[i].w = triStart >= 0`, `nodeMax[i].w = triCount`, next → `i + 1`
 */
import * as THREE from 'three/webgpu';
import { type WorldQuery } from '../core/world';

export interface SceneBvhData {
  readonly nodeCount: number;
  readonly triCount: number;
  /** `nodeCount × 4`: `(minX, minY, minZ, leafTriStartOrNeg1)`. */
  readonly nodeMin: Float32Array;
  /** `nodeCount × 4`: `(maxX, maxY, maxZ, leafCountOrMissIdx)`. */
  readonly nodeMax: Float32Array;
  /** `triCount × 4`: `(v0.x, v0.y, v0.z, roughness)`. */
  readonly triV0: Float32Array;
  /** `triCount × 4`: `(e1.x, e1.y, e1.z, metalness)`. */
  readonly triE1: Float32Array;
  /** `triCount × 4`: `(e2.x, e2.y, e2.z, emissiveBoost)`. */
  readonly triE2: Float32Array;
  /** `triCount × 4`: `(albedoR, albedoG, albedoB, 0)`. */
  readonly triCol: Float32Array;
  readonly buildMs: number;
}

/** One triangle staged for the BVH builder (see {@link addBvhGeometry}). */
export interface RawTri {
  v0x: number; v0y: number; v0z: number;
  e1x: number; e1y: number; e1z: number;
  e2x: number; e2y: number; e2z: number;
  minX: number; minY: number; minZ: number;
  maxX: number; maxY: number; maxZ: number;
  cx: number; cy: number; cz: number;
  r: number; g: number; b: number;
  rough: number; metal: number; emissive: number;
}

/** Append every non-degenerate triangle of `geo` (transformed by `matrix`) with a flat material to `out`. */
export function addBvhGeometry(
  out: RawTri[],
  geo: THREE.BufferGeometry,
  matrix: THREE.Matrix4,
  col: [number, number, number],
  rough: number,
  metal: number,
  emissive = 0,
): void {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const idx = geo.index;
  const count = idx ? idx.count : pos.count;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();

  for (let i = 0; i < count; i += 3) {
    const i0 = idx ? idx.getX(i) : i;
    const i1 = idx ? idx.getX(i + 1) : i + 1;
    const i2 = idx ? idx.getX(i + 2) : i + 2;
    a.fromBufferAttribute(pos, i0).applyMatrix4(matrix);
    b.fromBufferAttribute(pos, i1).applyMatrix4(matrix);
    c.fromBufferAttribute(pos, i2).applyMatrix4(matrix);

    const e1x = b.x - a.x, e1y = b.y - a.y, e1z = b.z - a.z;
    const e2x = c.x - a.x, e2y = c.y - a.y, e2z = c.z - a.z;
    // Skip degenerate zero-area triangles
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    if (nx * nx + ny * ny + nz * nz < 1e-10) continue;

    out.push({
      v0x: a.x, v0y: a.y, v0z: a.z,
      e1x, e1y, e1z,
      e2x, e2y, e2z,
      minX: Math.min(a.x, b.x, c.x), minY: Math.min(a.y, b.y, c.y), minZ: Math.min(a.z, b.z, c.z),
      maxX: Math.max(a.x, b.x, c.x), maxY: Math.max(a.y, b.y, c.y), maxZ: Math.max(a.z, b.z, c.z),
      cx: (a.x + b.x + c.x) / 3, cy: (a.y + b.y + c.y) / 3, cz: (a.z + b.z + c.z) / 3,
      r: col[0], g: col[1], b: col[2],
      rough, metal, emissive,
    });
  }
}

/**
 * Extract hero plaza triangles (colonnade, benches, pedestals, stone pavilion, hero torus knot, neon ring)
 * and construct a binned-SAH preorder stackless BVH (~2,600 triangles, built in < 6 ms).
 */
export function buildPlazaTriangleBvh(world: WorldQuery): SceneBvhData {
  const t0 = performance.now();
  const tris: RawTri[] = [];
  const m = new THREE.Matrix4();
  const stoneCol: [number, number, number] = [0.76, 0.70, 0.59];

  const addBox = (w: number, h: number, d: number, x: number, y: number, z: number, col = stoneCol, rough = 0.68, metal = 0.0) => {
    const g = new THREE.BoxGeometry(w, h, d);
    m.makeTranslation(x, y, z);
    addBvhGeometry(tris, g, m, col, rough, metal);
    g.dispose();
  };

  // 1. Colonnade (8 pillars + bases + capitals + architrave beam)
  const pilGeo = new THREE.CylinderGeometry(0.32, 0.38, 4.2, 10, 1);
  for (let i = 0; i < 8; i++) {
    const x = -10.5 + i * 3;
    addBox(0.95, 0.35, 0.95, x, world.plaza.top + 0.175, 10.5);
    m.makeTranslation(x, world.plaza.top + 2.45, 10.5);
    addBvhGeometry(tris, pilGeo, m, stoneCol, 0.66, 0.0);
    addBox(0.95, 0.35, 0.95, x, world.plaza.top + 4.725, 10.5);
  }
  pilGeo.dispose();
  addBox(22.2, 0.7, 1.2, 0, world.plaza.top + 5.08, 10.5);

  // 2. Benches & Showcase Pedestals
  for (const [x, z] of [[-6, -6], [6, -6], [-6, 5.5], [6, 5.5]]) {
    addBox(2.2, 0.12, 0.6, x, world.plaza.top + 0.48, z);
    addBox(0.3, 0.42, 0.5, x - 0.85, world.plaza.top + 0.21, z);
    addBox(0.3, 0.42, 0.5, x + 0.85, world.plaza.top + 0.21, z);
  }
  addBox(5.4, 0.5, 1.8, -7, world.plaza.top + 0.25, -1); // PBR chart plinth
  addBox(1.5, 0.75, 1.5, 0, world.plaza.top + 0.375, 2); // Hero knot plinth
  addBox(3.4, 0.65, 1.5, 2.2, world.plaza.top + 0.325, -4.6); // Fur & Layer plinth
  addBox(2.6, 0.65, 1.5, -3.5, world.plaza.top + 0.325, -6.2); // Character Corner plinth

  // 3. Lakeside Stone Pavilion (D8)
  const px = world.plaza.half + 2.25;
  const pz = 3.6;
  addBox(4.5, 3.6, 4.4, px, world.plaza.top + 1.8, pz, [0.72, 0.66, 0.56], 0.72, 0.0);
  addBox(4.9, 0.45, 4.8, px, world.plaza.top + 3.82, pz, [0.68, 0.62, 0.52], 0.74, 0.0);
  addBox(3.8, 0.42, 3.8, px, world.plaza.top + 4.25, pz, [0.64, 0.58, 0.49], 0.74, 0.0);

  // 4. Hero Red Clearcoat Torus Knot (real triangulated torus knot!)
  const knotGeo = new THREE.TorusKnotGeometry(0.68, 0.22, 48, 10);
  m.makeTranslation(0, world.plaza.top + 1.85, 2);
  addBvhGeometry(tris, knotGeo, m, [0.76, 0.07, 0.08], 0.16, 0.45);
  knotGeo.dispose();

  // 5. Glowing Neon Ring (real triangulated emissive torus!)
  const neonGeo = new THREE.TorusGeometry(1.1, 0.055, 8, 28);
  m.makeTranslation(0, world.plaza.top + 2.35, 2.2);
  addBvhGeometry(tris, neonGeo, m, [1.0, 0.32, 0.68], 0.15, 0.0, 6.5);
  neonGeo.dispose();

  // 6. Plaza Ceremonial Banner Proxies (indigo, crimson, gold)
  addBox(1.38, 3.0, 0.04, -6.0, world.plaza.top + 3.15, 10.42, [0.16, 0.24, 0.52], 0.72, 0.02);
  addBox(1.38, 3.0, 0.04, 0.0,  world.plaza.top + 3.15, 10.42, [0.62, 0.11, 0.13], 0.72, 0.02);
  addBox(1.38, 3.0, 0.04, 6.0,  world.plaza.top + 3.15, 10.42, [0.68, 0.48, 0.16], 0.72, 0.02);

  // ---- Binned SAH Recursive BVH Construction (8 bins per axis, leaf size <= 4)
  return buildTriangleBvh(tris, t0);
}

/**
 * Build a binned 8-bin SAH BVH over `tris` in strict preorder DFS layout (≤ 4 triangles per leaf). Generic: feed it
 * any triangles gathered with {@link addBvhGeometry}. `t0` (a `performance.now()` stamp) lets callers include their
 * own triangle extraction in `buildMs`.
 */
export function buildTriangleBvh(tris: RawTri[], t0 = performance.now()): SceneBvhData {
  const N = tris.length;
  const order = new Int32Array(N);
  for (let i = 0; i < N; i++) order[i] = i;

  interface TempNode {
    minX: number; minY: number; minZ: number;
    maxX: number; maxY: number; maxZ: number;
    triStart: number; // >= 0 for leaf, -1 for internal
    triCount: number;
    missIdx: number;
  }
  const nodes: TempNode[] = [];
  const BINS = 8;
  const binCount = new Int32Array(BINS);
  const binMinX = new Float32Array(BINS), binMinY = new Float32Array(BINS), binMinZ = new Float32Array(BINS);
  const binMaxX = new Float32Array(BINS), binMaxY = new Float32Array(BINS), binMaxZ = new Float32Array(BINS);

  const area = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => {
    const dx = Math.max(0, x1 - x0), dy = Math.max(0, y1 - y0), dz = Math.max(0, z1 - z0);
    return dx * dy + dy * dz + dz * dx;
  };

  function buildNode(start: number, count: number): number {
    const nodeIdx = nodes.length;
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    let cMinX = Infinity, cMinY = Infinity, cMinZ = Infinity;
    let cMaxX = -Infinity, cMaxY = -Infinity, cMaxZ = -Infinity;

    for (let i = start; i < start + count; i++) {
      const t = tris[order[i]];
      if (t.minX < minX) minX = t.minX; if (t.minY < minY) minY = t.minY; if (t.minZ < minZ) minZ = t.minZ;
      if (t.maxX > maxX) maxX = t.maxX; if (t.maxY > maxY) maxY = t.maxY; if (t.maxZ > maxZ) maxZ = t.maxZ;
      if (t.cx < cMinX) cMinX = t.cx; if (t.cy < cMinY) cMinY = t.cy; if (t.cz < cMinZ) cMinZ = t.cz;
      if (t.cx > cMaxX) cMaxX = t.cx; if (t.cy > cMaxY) cMaxY = t.cy; if (t.cz > cMaxZ) cMaxZ = t.cz;
    }

    const node: TempNode = {
      minX: minX - 1e-4, minY: minY - 1e-4, minZ: minZ - 1e-4,
      maxX: maxX + 1e-4, maxY: maxY + 1e-4, maxZ: maxZ + 1e-4,
      triStart: -1, triCount: 0, missIdx: 0,
    };
    nodes.push(node);

    if (count <= 4) {
      node.triStart = start;
      node.triCount = count;
      node.missIdx = nodes.length;
      return nodeIdx;
    }

    // Evaluate binned SAH splits across all 3 axes
    let bestCost = count * area(minX, minY, minZ, maxX, maxY, maxZ);
    let bestAxis = -1;
    let bestSplit = 0;

    for (let axis = 0; axis < 3; axis++) {
      const lo = axis === 0 ? cMinX : axis === 1 ? cMinY : cMinZ;
      const hi = axis === 0 ? cMaxX : axis === 1 ? cMaxY : cMaxZ;
      const ext = hi - lo;
      if (ext < 1e-5) continue;

      binCount.fill(0);
      binMinX.fill(Infinity); binMinY.fill(Infinity); binMinZ.fill(Infinity);
      binMaxX.fill(-Infinity); binMaxY.fill(-Infinity); binMaxZ.fill(-Infinity);
      const scale = BINS / ext;

      for (let i = start; i < start + count; i++) {
        const t = tris[order[i]];
        const c = axis === 0 ? t.cx : axis === 1 ? t.cy : t.cz;
        const b = Math.min(BINS - 1, Math.max(0, ((c - lo) * scale) | 0));
        binCount[b]++;
        if (t.minX < binMinX[b]) binMinX[b] = t.minX;
        if (t.minY < binMinY[b]) binMinY[b] = t.minY;
        if (t.minZ < binMinZ[b]) binMinZ[b] = t.minZ;
        if (t.maxX > binMaxX[b]) binMaxX[b] = t.maxX;
        if (t.maxY > binMaxY[b]) binMaxY[b] = t.maxY;
        if (t.maxZ > binMaxZ[b]) binMaxZ[b] = t.maxZ;
      }

      for (let s = 1; s < BINS; s++) {
        let lCnt = 0, rCnt = 0;
        let lx0 = Infinity, ly0 = Infinity, lz0 = Infinity, lx1 = -Infinity, ly1 = -Infinity, lz1 = -Infinity;
        let rx0 = Infinity, ry0 = Infinity, rz0 = Infinity, rx1 = -Infinity, ry1 = -Infinity, rz1 = -Infinity;
        for (let b = 0; b < s; b++) {
          if (!binCount[b]) continue;
          lCnt += binCount[b];
          if (binMinX[b] < lx0) lx0 = binMinX[b]; if (binMinY[b] < ly0) ly0 = binMinY[b]; if (binMinZ[b] < lz0) lz0 = binMinZ[b];
          if (binMaxX[b] > lx1) lx1 = binMaxX[b]; if (binMaxY[b] > ly1) ly1 = binMaxY[b]; if (binMaxZ[b] > lz1) lz1 = binMaxZ[b];
        }
        for (let b = s; b < BINS; b++) {
          if (!binCount[b]) continue;
          rCnt += binCount[b];
          if (binMinX[b] < rx0) rx0 = binMinX[b]; if (binMinY[b] < ry0) ry0 = binMinY[b]; if (binMinZ[b] < rz0) rz0 = binMinZ[b];
          if (binMaxX[b] > rx1) rx1 = binMaxX[b]; if (binMaxY[b] > ry1) ry1 = binMaxY[b]; if (binMaxZ[b] > rz1) rz1 = binMaxZ[b];
        }
        if (lCnt === 0 || rCnt === 0) continue;
        const cost = lCnt * area(lx0, ly0, lz0, lx1, ly1, lz1) + rCnt * area(rx0, ry0, rz0, rx1, ry1, rz1);
        if (cost < bestCost) {
          bestCost = cost;
          bestAxis = axis;
          bestSplit = lo + (s / BINS) * ext;
        }
      }
    }

    if (bestAxis < 0) {
      node.triStart = start;
      node.triCount = count;
      node.missIdx = nodes.length;
      return nodeIdx;
    }

    // Partition `order[start .. start+count-1]` in-place around `bestSplit`
    let i = start;
    let j = start + count - 1;
    while (i <= j) {
      const t = tris[order[i]];
      const c = bestAxis === 0 ? t.cx : bestAxis === 1 ? t.cy : t.cz;
      if (c < bestSplit) i++;
      else {
        const tmp = order[i]; order[i] = order[j]; order[j] = tmp;
        j--;
      }
    }
    const leftCount = i - start;
    if (leftCount === 0 || leftCount === count) {
      node.triStart = start;
      node.triCount = count;
      node.missIdx = nodes.length;
      return nodeIdx;
    }

    // Preorder DFS: left child immediately at `nodeIdx + 1`, right child after left subtree
    buildNode(start, leftCount);
    buildNode(start + leftCount, count - leftCount);
    node.missIdx = nodes.length;
    return nodeIdx;
  }

  buildNode(0, N);

  const nodeCount = nodes.length;
  const nodeMin = new Float32Array(nodeCount * 4);
  const nodeMax = new Float32Array(nodeCount * 4);
  for (let i = 0; i < nodeCount; i++) {
    const n = nodes[i];
    const o = i * 4;
    nodeMin[o] = n.minX; nodeMin[o + 1] = n.minY; nodeMin[o + 2] = n.minZ; nodeMin[o + 3] = n.triStart;
    nodeMax[o] = n.maxX; nodeMax[o + 1] = n.maxY; nodeMax[o + 2] = n.maxZ;
    nodeMax[o + 3] = n.triStart >= 0 ? n.triCount : n.missIdx;
  }

  const triV0 = new Float32Array(N * 4);
  const triE1 = new Float32Array(N * 4);
  const triE2 = new Float32Array(N * 4);
  const triCol = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) {
    const t = tris[order[i]];
    const o = i * 4;
    triV0[o] = t.v0x; triV0[o + 1] = t.v0y; triV0[o + 2] = t.v0z; triV0[o + 3] = t.rough;
    triE1[o] = t.e1x; triE1[o + 1] = t.e1y; triE1[o + 2] = t.e1z; triE1[o + 3] = t.metal;
    triE2[o] = t.e2x; triE2[o + 1] = t.e2y; triE2[o + 2] = t.e2z; triE2[o + 3] = t.emissive;
    triCol[o] = t.r;  triCol[o + 1] = t.g;  triCol[o + 2] = t.b;  triCol[o + 3] = 0;
  }

  return {
    nodeCount,
    triCount: N,
    nodeMin,
    nodeMax,
    triV0,
    triE1,
    triE2,
    triCol,
    buildMs: performance.now() - t0,
  };
}

/** Result of {@link traceBvhCpu}: nearest hit distance (Infinity on a miss), triangle index and node visits. */
export interface BvhHit { t: number; tri: number; steps: number }

/**
 * CPU reference traversal of a {@link SceneBvhData}, mirroring the GPU kernel exactly (stackless preorder: AABB hit →
 * `i + 1`, miss → `missIdx`; leaves run Möller-Trumbore then continue at `i + 1`). Used by tests and for picking.
 */
export function traceBvhCpu(bvh: SceneBvhData, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, tMax = Infinity): BvhHit {
  const ix = 1 / (Math.abs(dx) > 1e-12 ? dx : 1e-12), iy = 1 / (Math.abs(dy) > 1e-12 ? dy : 1e-12), iz = 1 / (Math.abs(dz) > 1e-12 ? dz : 1e-12);
  let best = tMax, bestTri = -1, steps = 0, i = 0;
  const { nodeMin, nodeMax, triV0, triE1, triE2 } = bvh;
  while (i < bvh.nodeCount) {
    steps++;
    const o = i * 4;
    const t1x = (nodeMin[o] - ox) * ix, t2x = (nodeMax[o] - ox) * ix;
    const t1y = (nodeMin[o + 1] - oy) * iy, t2y = (nodeMax[o + 1] - oy) * iy;
    const t1z = (nodeMin[o + 2] - oz) * iz, t2z = (nodeMax[o + 2] - oz) * iz;
    const tn = Math.max(Math.min(t1x, t2x), Math.min(t1y, t2y), Math.min(t1z, t2z));
    const tf = Math.min(Math.max(t1x, t2x), Math.max(t1y, t2y), Math.max(t1z, t2z));
    const hit = tf >= Math.max(tn, 0) && tn < best;
    const start = nodeMin[o + 3];
    if (!hit) { i = start >= 0 ? i + 1 : nodeMax[o + 3]; continue; }
    if (start >= 0) {
      const cnt = nodeMax[o + 3];
      for (let k = start; k < start + cnt; k++) {
        const q = k * 4;
        const e1x = triE1[q], e1y = triE1[q + 1], e1z = triE1[q + 2];
        const e2x = triE2[q], e2y = triE2[q + 1], e2z = triE2[q + 2];
        const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
        const det = e1x * px + e1y * py + e1z * pz;
        if (Math.abs(det) < 1e-9) continue;
        const inv = 1 / det;
        const sx = ox - triV0[q], sy = oy - triV0[q + 1], sz = oz - triV0[q + 2];
        const u = (sx * px + sy * py + sz * pz) * inv;
        if (u < 0 || u > 1) continue;
        const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
        const v = (dx * qx + dy * qy + dz * qz) * inv;
        if (v < 0 || u + v > 1) continue;
        const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
        if (t > 1e-5 && t < best) { best = t; bestTri = k; }
      }
    }
    i++;
  }
  return { t: bestTri >= 0 ? best : Infinity, tri: bestTri, steps };
}
