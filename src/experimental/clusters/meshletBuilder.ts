/**
 * Experimental meshlet / triangle-cluster helper for three.js r186 trials (Job 263).
 *
 * Uses `meshoptimizer/clusterizer` (already a devDependency for GLB import/packing)
 * to partition indexed triangle meshes into bounded clusters with normal cones,
 * pack cluster-ordered index buffers, perform CPU frustum + backface-cone culling,
 * and emit WebGPU `drawIndexedIndirect` argument arrays (20 bytes per cluster).
 *
 * This module stays outside the published core bundle (`src/webgpu/`) and Curbside;
 * full GPU-driven cluster DAG LOD + Hi-Z occlusion waits for three.js r188's
 * `MeshletDrawingPipeline` (see `docs/roadmap/dense-geometry.md`).
 */
import { MeshoptClusterizer } from 'meshoptimizer/clusterizer';

export interface MeshletBuildOptions {
  /** Maximum unique vertices per meshlet (typical: 64). */
  maxVertices?: number;
  /** Maximum triangles per meshlet (typical: 64 or 124). */
  maxTriangles?: number;
  /** Normal-cone bias in `[0, 1]` favoring backface-cullable clusters (default: 0.25). */
  coneWeight?: number;
  /** Float stride of vertex positions array (default: 3). */
  positionStride?: number;
}

export interface MeshletDescriptor {
  readonly id: number;
  readonly firstIndex: number;
  readonly indexCount: number;
  readonly vertexCount: number;
  readonly centerX: number;
  readonly centerY: number;
  readonly centerZ: number;
  readonly radius: number;
  readonly coneApexX: number;
  readonly coneApexY: number;
  readonly coneApexZ: number;
  readonly coneAxisX: number;
  readonly coneAxisY: number;
  readonly coneAxisZ: number;
  readonly coneCutoff: number;
}

export interface BuiltMeshlets {
  /** Global triangle indices reordered contiguously by meshlet (length = total triangles * 3). */
  readonly indices: Uint32Array;
  /** Per-meshlet bounding sphere and backface normal-cone metadata. */
  readonly meshlets: MeshletDescriptor[];
  /** Number of triangles in the source mesh. */
  readonly triangleCount: number;
  /** Estimated metadata footprint in bytes (64 B packed per meshlet + descriptor overhead). */
  readonly packedMetadataBytes: number;
  /** Wall-clock build duration in milliseconds. */
  readonly buildMs: number;
}

export interface MeshletCullStats {
  readonly total: number;
  readonly visible: number;
  readonly frustumCulled: number;
  readonly coneCulled: number;
  readonly visibleTriangles: number;
  readonly totalTriangles: number;
  readonly cullMs: number;
}

/** Packed 4-component plane `[nx, ny, nz, d]` facing inward (`dot(n, p) + d >= 0` is inside). */
export type FrustumPlaneTuple = readonly [number, number, number, number];

export async function ensureClusterizerReady(): Promise<void> {
  if (!MeshoptClusterizer.supported) {
    throw new Error('MeshoptClusterizer WASM is not supported in this runtime.');
  }
  await MeshoptClusterizer.ready;
}

/**
 * Partition an indexed mesh into spatial/cone-aware meshlets and compute bounds.
 */
export function buildMeshletsFromPositions(
  positions: Float32Array,
  indices: Uint32Array,
  options: MeshletBuildOptions = {},
): BuiltMeshlets {
  const maxVertices = options.maxVertices ?? 64;
  const maxTriangles = options.maxTriangles ?? 124;
  const coneWeight = options.coneWeight ?? 0.25;
  const positionStride = options.positionStride ?? 3;

  const t0 = performance.now();
  const raw = MeshoptClusterizer.buildMeshlets(
    indices,
    positions,
    positionStride,
    maxVertices,
    maxTriangles,
    coneWeight,
  );
  const bounds = MeshoptClusterizer.computeMeshletBounds(raw, positions, positionStride);

  const flatIndices = new Uint32Array(indices.length);
  const meshlets: MeshletDescriptor[] = new Array(raw.meshletCount);
  let cursor = 0;

  for (let i = 0; i < raw.meshletCount; i++) {
    const m = MeshoptClusterizer.extractMeshlet(raw, i);
    const firstIndex = cursor;
    for (let j = 0; j < m.triangles.length; j++) {
      flatIndices[cursor++] = m.vertices[m.triangles[j]];
    }
    const b = bounds[i];
    meshlets[i] = {
      id: i,
      firstIndex,
      indexCount: m.triangles.length,
      vertexCount: m.vertices.length,
      centerX: b.centerX,
      centerY: b.centerY,
      centerZ: b.centerZ,
      radius: b.radius,
      coneApexX: b.coneApexX,
      coneApexY: b.coneApexY,
      coneApexZ: b.coneApexZ,
      coneAxisX: b.coneAxisX,
      coneAxisY: b.coneAxisY,
      coneAxisZ: b.coneAxisZ,
      coneCutoff: b.coneCutoff,
    };
  }

  const buildMs = performance.now() - t0;
  return {
    indices: cursor === flatIndices.length ? flatIndices : flatIndices.subarray(0, cursor),
    meshlets,
    triangleCount: Math.floor(cursor / 3),
    // GPU struct layout: center+radius (16 B), coneApex+cutoff (16 B), coneAxis+pad (16 B), firstIndex+count+pad (16 B)
    packedMetadataBytes: meshlets.length * 64,
    buildMs,
  };
}

/**
 * Extract 6 inward-facing normalized frustum planes from a column-major view-projection matrix
 * (WebGL / WebGPU NDC convention compatible with Three.js `Matrix4.elements`).
 */
export function extractFrustumPlanesFromViewProj(
  m: ArrayLike<number>,
  clipRange: 'webgpu' | 'webgl' = 'webgpu',
): FrustumPlaneTuple[] {
  const make = (a: number, b: number, c: number, d: number): FrustumPlaneTuple => {
    const len = Math.hypot(a, b, c) || 1;
    return [a / len, b / len, c / len, d / len];
  };
  return [
    make(m[3] + m[0], m[7] + m[4], m[11] + m[8], m[15] + m[12]), // left
    make(m[3] - m[0], m[7] - m[4], m[11] - m[8], m[15] - m[12]), // right
    make(m[3] + m[1], m[7] + m[5], m[11] + m[9], m[15] + m[13]), // bottom
    make(m[3] - m[1], m[7] - m[5], m[11] - m[9], m[15] - m[13]), // top
    clipRange === 'webgpu'
      ? make(m[2], m[6], m[10], m[14]) // near (0 <= z <= w)
      : make(m[3] + m[2], m[7] + m[6], m[11] + m[10], m[15] + m[14]), // near (-w <= z <= w)
    make(m[3] - m[2], m[7] - m[6], m[11] - m[10], m[15] - m[14]), // far
  ];
}

/** True if the meshlet's bounding sphere lies completely outside any frustum plane. */
export function isMeshletFrustumCulled(
  m: MeshletDescriptor,
  planes: readonly FrustumPlaneTuple[],
): boolean {
  for (let i = 0; i < planes.length; i++) {
    const p = planes[i];
    if (p[0] * m.centerX + p[1] * m.centerY + p[2] * m.centerZ + p[3] < -m.radius) {
      return true;
    }
  }
  return false;
}

/**
 * True if every triangle in the meshlet faces away from `cameraPos` (per `meshoptimizer` normal cone).
 * Uses `dot(apex - cam, axis) >= coneCutoff * |apex - cam|`, disabled when `coneCutoff >= 1`.
 */
export function isMeshletConeCulled(
  m: MeshletDescriptor,
  camX: number,
  camY: number,
  camZ: number,
): boolean {
  if (m.coneCutoff >= 1) return false;
  const dx = m.coneApexX - camX;
  const dy = m.coneApexY - camY;
  const dz = m.coneApexZ - camZ;
  const len = Math.hypot(dx, dy, dz);
  if (len <= 1e-6) return false;
  const dot = dx * m.coneAxisX + dy * m.coneAxisY + dz * m.coneAxisZ;
  return dot >= m.coneCutoff * len;
}

/**
 * Cull meshlets on the CPU and optionally fill `outMask` (`1` = visible, `0` = culled).
 */
export function cullMeshletsCpu(
  built: BuiltMeshlets,
  planes: readonly FrustumPlaneTuple[],
  camX: number,
  camY: number,
  camZ: number,
  outMask?: Uint8Array,
): MeshletCullStats {
  const t0 = performance.now();
  const list = built.meshlets;
  let visible = 0;
  let frustumCulled = 0;
  let coneCulled = 0;
  let visibleIndices = 0;

  for (let i = 0; i < list.length; i++) {
    const m = list[i];
    if (isMeshletFrustumCulled(m, planes)) {
      frustumCulled++;
      if (outMask) outMask[i] = 0;
      continue;
    }
    if (isMeshletConeCulled(m, camX, camY, camZ)) {
      coneCulled++;
      if (outMask) outMask[i] = 0;
      continue;
    }
    visible++;
    visibleIndices += m.indexCount;
    if (outMask) outMask[i] = 1;
  }

  return {
    total: list.length,
    visible,
    frustumCulled,
    coneCulled,
    visibleTriangles: Math.floor(visibleIndices / 3),
    totalTriangles: built.triangleCount,
    cullMs: performance.now() - t0,
  };
}

/**
 * Compact visible meshlets' indices into `outIndices` for a single indexed draw call.
 * Returns the number of indices written (`drawRange.count`).
 */
export function compactVisibleMeshletIndices(
  built: BuiltMeshlets,
  mask: Uint8Array,
  outIndices: Uint32Array,
): number {
  const src = built.indices;
  const list = built.meshlets;
  let write = 0;
  for (let i = 0; i < list.length; i++) {
    if (mask[i] === 0) continue;
    const m = list[i];
    outIndices.set(src.subarray(m.firstIndex, m.firstIndex + m.indexCount), write);
    write += m.indexCount;
  }
  return write;
}

/**
 * Fill WebGPU `drawIndexedIndirect` arguments (5 uint32s / 20 B per meshlet:
 * `[indexCount, instanceCount, firstIndex, baseVertex, firstInstance]`).
 * Culled meshlets receive `indexCount = 0` because WebGPU 1.0 lacks `drawIndexedIndirectCount`.
 */
export function writeClusterIndirectArgs(
  built: BuiltMeshlets,
  outArgs: Uint32Array,
  mask?: Uint8Array,
  instanceCount = 1,
): number[] {
  const list = built.meshlets;
  const offsets = new Array<number>(list.length);
  for (let i = 0; i < list.length; i++) {
    const m = list[i];
    const base = i * 5;
    outArgs[base] = !mask || mask[i] !== 0 ? m.indexCount : 0;
    outArgs[base + 1] = instanceCount;
    outArgs[base + 2] = m.firstIndex;
    outArgs[base + 3] = 0;
    outArgs[base + 4] = 0;
    offsets[i] = base * 4;
  }
  return offsets;
}

/**
 * Pack per-meshlet bounds into a GPU-friendly 16-float (`64 B`) stride array:
 * `[cx, cy, cz, radius, apexX, apexY, apexZ, coneCutoff, axisX, axisY, axisZ, 0, firstIndex, indexCount, 0, 0]`.
 */
export function packMeshletBoundsBuffer(built: BuiltMeshlets): Float32Array {
  const out = new Float32Array(built.meshlets.length * 16);
  const u32 = new Uint32Array(out.buffer);
  for (let i = 0; i < built.meshlets.length; i++) {
    const m = built.meshlets[i];
    const o = i * 16;
    out[o] = m.centerX;
    out[o + 1] = m.centerY;
    out[o + 2] = m.centerZ;
    out[o + 3] = m.radius;
    out[o + 4] = m.coneApexX;
    out[o + 5] = m.coneApexY;
    out[o + 6] = m.coneApexZ;
    out[o + 7] = m.coneCutoff;
    out[o + 8] = m.coneAxisX;
    out[o + 9] = m.coneAxisY;
    out[o + 10] = m.coneAxisZ;
    u32[o + 12] = m.firstIndex;
    u32[o + 13] = m.indexCount;
  }
  return out;
}
