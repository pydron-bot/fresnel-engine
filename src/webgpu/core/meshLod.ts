/**
 * Screen-size LOD beyond trees (Item 5 of docs/archive/engine/OPTIMIZATION_BACKLOG.md):
 *  - Automatic geometry simplification ({@link simplifyGeometry}) via deterministic vertex clustering,
 *    preserving normals, UVs and vertex colours so simplified meshes share the source material with zero
 *    extra shader compiles.
 *  - Oriented bounding-box proxy ({@link buildBoxProxyGeometry}): 12-triangle far silhouette matching
 *    the source bounds and average vertex colour.
 *  - Projected screen-size metric ({@link projectedScreenDiameter}, {@link cameraFocalY}, {@link selectLodIndex})
 *    with hysteresis to prevent popping at LOD boundaries.
 *  - Cardinal horizontal impostor atlas baker & instanced renderer ({@link bakeBlockImpostor},
 *    {@link BlockImpostorBatch}) for distant city blocks / architectural clusters.
 */
import * as THREE from 'three/webgpu';
import {
  attribute, cameraPosition, float, floor, Fn, max, min, normalize, positionGeometry,
  texture, uniform, uv, varyingProperty, vec2, vec3, vec4,
} from 'three/tsl';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface SimplifyOptions {
  /** Minimum triangles to retain (default 12). */
  minTriangles?: number;
  /** Maximum refinement steps to approach `targetRatio` (default 3). */
  iterations?: number;
}

/** One explicit or auto-generated LOD level for {@link InstanceLodConfig}. */
export interface InstanceLodLevel {
  /** Switch to this level when projected pixel diameter is <= `maxPx`. */
  maxPx: number;
  /** Geometry for this LOD level. */
  geometry: THREE.BufferGeometry;
  /** Optional cheaper material for this LOD level (falls back to the original mesh's material). */
  material?: THREE.Material | THREE.Material[];
}

export interface AutoLodLevelSpec {
  /** Switch to this level when projected pixel diameter is <= `maxPx`. */
  maxPx: number;
  /** Target triangle ratio in (0, 1) for {@link simplifyGeometry} (ignored when `proxy` is true). */
  ratio?: number;
  /** Use a 12-triangle bounding-box proxy instead of vertex clustering. */
  proxy?: boolean;
  /** Optional cheaper material for this LOD level. */
  material?: THREE.Material | THREE.Material[];
  /** Auto-build a cheap Lambert distant material from the source mesh's material (Item 8). */
  distantMaterial?: boolean;
}

export interface InstanceLodConfig {
  /** Explicit LOD levels ordered from finest (largest `maxPx`) to coarsest (smallest `maxPx`). */
  levels?: InstanceLodLevel[];
  /** Auto-generated LOD levels from the source mesh's geometry (used when `levels` is omitted). */
  autoLevels?: AutoLodLevelSpec[];
  /** Cull instances whose projected pixel diameter is strictly below `cullPx` (default 0 = no screen-size cull). */
  cullPx?: number;
  /** Hysteresis multiplier >= 1 preventing flicker when an instance straddles a threshold (default 1.12). */
  hysteresis?: number;
  /**
   * A coarser level is a draw of its own: below this many triangles saved by it in the frame, its instances are drawn
   * with the next finer level instead (default 0 = always its own draw).
   */
  minSavedTriangles?: number;
}

/** Count triangles in a BufferGeometry (respecting drawRange). */
export function geometryTriangleCount(g: THREE.BufferGeometry): number {
  const pos = g.getAttribute('position');
  if (!pos) return 0;
  const elems = g.index ? g.index.count : pos.count;
  const start = Math.max(0, g.drawRange.start);
  return Math.floor(Math.max(0, Math.min(elems - start, g.drawRange.count)) / 3);
}

/**
 * Vertical focal length in pixels for a camera: `viewportHeightPx / (2 * tan(fov / 2))`.
 * Uses `projectionMatrix.elements[5]` so zoom and custom projections are respected automatically.
 */
export function cameraFocalY(camera: THREE.Camera, viewportHeightPx: number): number {
  const p5 = Math.abs(camera.projectionMatrix.elements[5]);
  if (p5 > 1e-5) return p5 * 0.5 * Math.max(1, viewportHeightPx);
  return Math.max(1, viewportHeightPx);
}

/**
 * Projected screen-space diameter in pixels of a bounding sphere of world `radius` at camera distance `dist`.
 */
export function projectedScreenDiameter(radius: number, dist: number, focalY: number): number {
  if (radius <= 0) return 0;
  if (dist <= radius * 0.5) return 1e6;
  return (2 * radius * focalY) / dist;
}

/**
 * Choose a LOD level index from projected pixel diameter `px`, ordered descending thresholds `maxPxThresholds`
 * (e.g. `[36, 14]`), previous level `prevLevel` (-1 = culled, 0 = LOD0, 1..N = coarser levels), and hysteresis.
 * Returns `-1` when culled (`px < cullPx`), `0` for full detail, or `1..maxPxThresholds.length`.
 */
export function selectLodIndex(
  px: number,
  maxPxThresholds: readonly number[],
  cullPx = 0,
  prevLevel = 0,
  hysteresis = 1.12,
): number {
  const h = Math.max(1, hysteresis);
  if (cullPx > 0) {
    const cullThresh = prevLevel < 0 ? cullPx * h : cullPx;
    if (px < cullThresh) return -1;
  }
  const n = maxPxThresholds.length;
  if (n === 0) return 0;
  // Walk from coarsest (index n) up to finest (index 0).
  for (let l = n; l >= 1; l--) {
    const base = maxPxThresholds[l - 1];
    // If already at level >= l, require px > base * h to upgrade back to a finer level.
    const thresh = prevLevel >= l ? base * h : base;
    if (px <= thresh) return l;
  }
  return 0;
}

/**
 * Keep authored channels together. Averaging an integer part ID or mixing two wheel pivots can
 * animate the wrong part. Pick the source vertex closest to each centroid, once for all channels.
 * A box proxy has just eight unique corners and no clusters, so it samples the full source.
 */
function transferVertexData(source: THREE.BufferGeometry, out: THREE.BufferGeometry, clusters?: Int32Array) {
  const pos = source.getAttribute('position');
  if (!pos?.count) return;
  const extras = Object.entries(source.attributes).filter(([name, a]) =>
    !out.hasAttribute(name) && a.count === pos.count &&
    !(a instanceof THREE.InstancedBufferAttribute) &&
    !(a instanceof THREE.InterleavedBufferAttribute && a.data instanceof THREE.InstancedInterleavedBuffer),
  );
  if (!extras.length) return;
  const dst = out.getAttribute('position');
  const sample = new Uint32Array(dst.count);
  const distance = new Float64Array(dst.count).fill(Infinity);
  const consider = (i: number, j: number) => {
    const x = pos.getX(i) - dst.getX(j), y = pos.getY(i) - dst.getY(j), z = pos.getZ(i) - dst.getZ(j);
    const d = x * x + y * y + z * z;
    if (d < distance[j]) {
      sample[j] = i;
      distance[j] = d;
    }
  };
  if (clusters) {
    for (let i = 0; i < pos.count; i++) consider(i, clusters[i]);
  } else {
    const corners = new Map<string, number>();
    for (let j = 0; j < dst.count; j++) {
      const key = [dst.getX(j), dst.getY(j), dst.getZ(j)].join('/');
      const previous = corners.get(key);
      if (previous !== undefined) sample[j] = sample[previous];
      else {
        for (let i = 0; i < pos.count; i++) consider(i, j);
        corners.set(key, j);
      }
    }
  }
  // Copy raw storage, including normalized integers and half-floats. Preserve shared streams
  // so the smaller mesh never needs four separate vertex buffers for a car's part tags.
  const remap = (array: THREE.TypedArray, stride: number) => {
    const ArrayType = array.constructor as THREE.TypedArrayConstructor;
    const data = new ArrayType(dst.count * stride);
    for (let j = 0; j < dst.count; j++) {
      const start = sample[j] * stride;
      for (let k = 0; k < stride; k++) data[j * stride + k] = array[start + k];
    }
    return data;
  };
  const streams = new Map<THREE.InterleavedBuffer, THREE.InterleavedBuffer>();
  for (const [name, attr] of extras) {
    if (attr instanceof THREE.InterleavedBufferAttribute) {
      let stream = streams.get(attr.data);
      if (!stream) {
        const stride = attr.data.stride;
        stream = new THREE.InterleavedBuffer(remap(attr.array, stride), stride);
        streams.set(attr.data, stream);
      }
      out.setAttribute(name, new THREE.InterleavedBufferAttribute(stream, attr.itemSize, attr.offset, attr.normalized));
      continue;
    }
    const data = remap(attr.array, attr.itemSize);
    const copy = attr instanceof THREE.Float16BufferAttribute
      ? new THREE.Float16BufferAttribute(data, attr.itemSize, attr.normalized)
      : new THREE.BufferAttribute(data, attr.itemSize, attr.normalized);
    if ('gpuType' in attr) copy.gpuType = attr.gpuType;
    out.setAttribute(name, copy);
  }
}

/** The first `size` components of every vertex, as `getX`…`getW` give them. */
function values(attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, size: number): Float64Array {
  const out = new Float64Array(attr.count * size);
  for (let i = 0; i < attr.count; i++) {
    const o = i * size;
    out[o] = attr.getX(i);
    if (size >= 2) out[o + 1] = attr.getY(i);
    if (size >= 3) out[o + 2] = attr.getZ(i);
    if (size >= 4) out[o + 3] = attr.getW(i);
  }
  return out;
}

/**
 * Fast deterministic vertex-clustering mesh simplifier.
 * Quantizes vertex positions onto a uniform 3D grid inside the geometry's bounding box, averages position,
 * normal, UV and vertex colour per occupied cell, and drops degenerate triangles whose vertices collapsed
 * to the same cell. Preserves the attribute layout (`position`, `normal`, `uv`, `color`) so the simplified
 * geometry renders with the exact same material (0 extra shader pipelines).
 */
export function simplifyGeometry(
  source: THREE.BufferGeometry,
  targetRatio = 0.35,
  opts: SimplifyOptions = {},
): THREE.BufferGeometry {
  const posAttr = source.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!posAttr || posAttr.count < 3) return source.clone();

  const srcTris = geometryTriangleCount(source);
  const minTris = Math.max(4, opts.minTriangles ?? 12);
  const clampedRatio = Math.max(0.05, Math.min(0.95, targetRatio));
  const targetTris = Math.max(minTris, Math.round(srcTris * clampedRatio));
  if (srcTris <= minTris || targetTris >= srcTris) return source.clone();

  if (!source.boundingBox) source.computeBoundingBox();
  const bb = source.boundingBox!;
  const sizeX = Math.max(1e-4, bb.max.x - bb.min.x);
  const sizeY = Math.max(1e-4, bb.max.y - bb.min.y);
  const sizeZ = Math.max(1e-4, bb.max.z - bb.min.z);
  const maxSpan = Math.max(sizeX, sizeY, sizeZ);

  const nrmAttr = source.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const uvAttr = source.getAttribute('uv') as THREE.BufferAttribute | undefined;
  const colAttr = source.getAttribute('color') as THREE.BufferAttribute | undefined;
  const idx = source.index;
  const startElem = Math.max(0, source.drawRange.start);
  const triCount = srcTris;

  // Read once for all the grids tried below: normalized and interleaved values come out of their attribute slowly.
  const count = posAttr.count;
  const pos = values(posAttr, 3), nrm = nrmAttr ? values(nrmAttr, 3) : null, uv = uvAttr ? values(uvAttr, 2) : null;
  const colour = colAttr ? values(colAttr, colAttr.itemSize) : null;
  const corner = new Uint32Array(triCount * 3);
  for (let i = 0; i < corner.length; i++) corner[i] = idx ? idx.getX(startElem + i) : startElem + i;

  const clusterAt = (cellsPerAxis: number): { tris: number[]; verts: Float32Array; norms: Float32Array | null; uvs: Float32Array | null; cols: Float32Array | null; colSize: number; vertCell: Int32Array } => {
    const invCell = cellsPerAxis / maxSpan;
    const ox = bb.min.x, oy = bb.min.y, oz = bb.min.z;
    const cellMap = new Map<number, number>();
    const sumPos: number[] = [];
    const sumNrm: number[] | null = nrmAttr ? [] : null;
    const sumUv: number[] | null = uvAttr ? [] : null;
    const colSize = colAttr ? colAttr.itemSize : 0;
    const sumCol: number[] | null = colAttr ? [] : null;
    const counts: number[] = [];
    const vertCell = new Int32Array(count);
    const strideY = cellsPerAxis + 2;
    const strideZ = strideY * strideY;

    for (let i = 0; i < count; i++) {
      const px = pos[i * 3], py = pos[i * 3 + 1], pz = pos[i * 3 + 2];
      const gx = Math.min(cellsPerAxis, Math.max(0, Math.floor((px - ox) * invCell)));
      const gy = Math.min(cellsPerAxis, Math.max(0, Math.floor((py - oy) * invCell)));
      const gz = Math.min(cellsPerAxis, Math.max(0, Math.floor((pz - oz) * invCell)));
      const key = gx + gy * strideY + gz * strideZ;
      let cid = cellMap.get(key);
      if (cid === undefined) {
        cid = counts.length;
        cellMap.set(key, cid);
        counts.push(0);
        sumPos.push(0, 0, 0);
        if (sumNrm) sumNrm.push(0, 0, 0);
        if (sumUv) sumUv.push(0, 0);
        if (sumCol) {
          for (let c = 0; c < colSize; c++) sumCol.push(0);
        }
      }
      vertCell[i] = cid;
      counts[cid]++;
      const p3 = cid * 3;
      sumPos[p3] += px;
      sumPos[p3 + 1] += py;
      sumPos[p3 + 2] += pz;
      if (sumNrm && nrm) {
        sumNrm[p3] += nrm[i * 3];
        sumNrm[p3 + 1] += nrm[i * 3 + 1];
        sumNrm[p3 + 2] += nrm[i * 3 + 2];
      }
      if (sumUv && uv) {
        const p2 = cid * 2;
        sumUv[p2] += uv[i * 2];
        sumUv[p2 + 1] += uv[i * 2 + 1];
      }
      if (sumCol && colour) {
        const pc = cid * colSize;
        for (let c = 0; c < colSize; c++) sumCol[pc + c] += colour[i * colSize + c];
      }
    }

    const tris: number[] = [];
    const seenTris = new Set<number | string>();
    const cellCount = counts.length;
    for (let t = 0; t < triCount; t++) {
      const c0 = vertCell[corner[t * 3]], c1 = vertCell[corner[t * 3 + 1]], c2 = vertCell[corner[t * 3 + 2]];
      if (c0 === c1 || c1 === c2 || c2 === c0) continue;
      // Deduplicate identical collapsed triangles (canonical cyclic min).
      let a = c0, b = c1, c = c2;
      if (b < a && b < c) { a = c1; b = c2; c = c0; }
      else if (c < a && c < b) { a = c2; b = c0; c = c1; }
      // (Three cell numbers in one, as long as a double holds them.)
      const tKey = cellCount < 200_000 ? (a * cellCount + b) * cellCount + c : `${a},${b},${c}`;
      if (seenTris.has(tKey)) continue;
      seenTris.add(tKey);
      tris.push(c0, c1, c2);
    }

    const nCells = counts.length;
    const verts = new Float32Array(nCells * 3);
    const norms = sumNrm ? new Float32Array(nCells * 3) : null;
    const uvs = sumUv ? new Float32Array(nCells * 2) : null;
    const cols = sumCol ? new Float32Array(nCells * colSize) : null;
    for (let cid = 0; cid < nCells; cid++) {
      const inv = 1 / counts[cid];
      const p3 = cid * 3;
      verts[p3] = sumPos[p3] * inv;
      verts[p3 + 1] = sumPos[p3 + 1] * inv;
      verts[p3 + 2] = sumPos[p3 + 2] * inv;
      if (norms && sumNrm) {
        const nx = sumNrm[p3], ny = sumNrm[p3 + 1], nz = sumNrm[p3 + 2];
        const nl = Math.hypot(nx, ny, nz);
        if (nl > 1e-5) { norms[p3] = nx / nl; norms[p3 + 1] = ny / nl; norms[p3 + 2] = nz / nl; }
        else { norms[p3] = 0; norms[p3 + 1] = 1; norms[p3 + 2] = 0; }
      }
      if (uvs && sumUv) {
        const p2 = cid * 2;
        uvs[p2] = sumUv[p2] * inv;
        uvs[p2 + 1] = sumUv[p2 + 1] * inv;
      }
      if (cols && sumCol) {
        const pc = cid * colSize;
        for (let c = 0; c < colSize; c++) cols[pc + c] = sumCol[pc + c] * inv;
      }
    }
    return { tris, verts, norms, uvs, cols, colSize, vertCell };
  };

  // Binary search / refinement on grid resolution to hit close to targetTris.
  let lo = 2;
  let hi = Math.max(4, Math.min(64, Math.ceil(Math.sqrt(srcTris) * 1.4)));
  let best = clusterAt(Math.max(2, Math.round(Math.sqrt(targetTris) * 1.15)));
  const maxIter = Math.max(1, opts.iterations ?? 3);
  for (let it = 0; it < maxIter; it++) {
    const curTris = best.tris.length / 3;
    if (curTris >= targetTris * 0.72 && curTris <= targetTris * 1.28) break;
    const mid = curTris > targetTris
      ? Math.max(lo, Math.floor((lo + Math.min(hi, Math.round(Math.sqrt(curTris) * 1.2))) * 0.5))
      : Math.min(hi, Math.ceil((Math.max(lo, Math.round(Math.sqrt(Math.max(4, curTris)))) + hi) * 0.5));
    if (curTris > targetTris) hi = Math.max(lo + 1, mid);
    else lo = Math.min(hi - 1, mid);
    const cand = clusterAt(Math.max(2, mid));
    const candTris = cand.tris.length / 3;
    if (candTris >= minTris && Math.abs(candTris - targetTris) < Math.abs(curTris - targetTris)) {
      best = cand;
    }
  }

  if (best.tris.length / 3 < 4 || best.tris.length / 3 >= srcTris) {
    return buildBoxProxyGeometry(source);
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(best.verts, 3));
  if (best.norms) out.setAttribute('normal', new THREE.Float32BufferAttribute(best.norms, 3));
  if (best.uvs) out.setAttribute('uv', new THREE.Float32BufferAttribute(best.uvs, 2));
  if (best.cols) out.setAttribute('color', new THREE.Float32BufferAttribute(best.cols, best.colSize));
  transferVertexData(source, out, best.vertCell);
  out.setIndex(best.tris);
  if (!best.norms) out.computeVertexNormals();
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}

/**
 * Build a 12-triangle oriented bounding-box proxy matching `source`'s bounding box and attribute set
 * (`position`, `normal`, `uv`, `color` averaged from `source`). Always shares the source material cleanly.
 */
export function buildBoxProxyGeometry(source: THREE.BufferGeometry): THREE.BufferGeometry {
  if (!source.boundingBox) source.computeBoundingBox();
  const bb = source.boundingBox!;
  const sx = Math.max(0.05, bb.max.x - bb.min.x);
  const sy = Math.max(0.05, bb.max.y - bb.min.y);
  const sz = Math.max(0.05, bb.max.z - bb.min.z);
  const cx = (bb.min.x + bb.max.x) * 0.5;
  const cy = (bb.min.y + bb.max.y) * 0.5;
  const cz = (bb.min.z + bb.max.z) * 0.5;

  const box = new THREE.BoxGeometry(sx, sy, sz);
  box.translate(cx, cy, cz);

  const colAttr = source.getAttribute('color') as THREE.BufferAttribute | undefined;
  if (colAttr && colAttr.count > 0) {
    const cs = colAttr.itemSize;
    let r = 0, g = 0, b = 0, a = 0;
    const step = Math.max(1, Math.floor(colAttr.count / 128));
    let n = 0;
    for (let i = 0; i < colAttr.count; i += step) {
      r += colAttr.getX(i);
      g += cs >= 2 ? colAttr.getY(i) : 0;
      b += cs >= 3 ? colAttr.getZ(i) : 0;
      a += cs >= 4 ? colAttr.getW(i) : 1;
      n++;
    }
    r /= n; g /= n; b /= n; a /= n;
    const vc = box.getAttribute('position').count;
    const arr = new Float32Array(vc * cs);
    for (let i = 0; i < vc; i++) {
      const o = i * cs;
      arr[o] = r;
      if (cs >= 2) arr[o + 1] = g;
      if (cs >= 3) arr[o + 2] = b;
      if (cs >= 4) arr[o + 3] = a;
    }
    box.setAttribute('color', new THREE.Float32BufferAttribute(arr, cs));
  }
  if (!source.getAttribute('uv')) box.deleteAttribute('uv');
  transferVertexData(source, box);
  box.computeBoundingBox();
  box.computeBoundingSphere();
  return box;
}

// ============================================================================
// Far City-Block / Architectural Cluster Cardinal Impostors
// ============================================================================

/**
 * Encode horizontal view direction `(dx, dz)` (from block to camera) into one of `angles` azimuth cells
 * (`0 .. angles - 1`, default 8 = 45° steps). Pure CPU helper shared by runtime and unit tests.
 */
export function encodeAzimuthCell(dx: number, dz: number, angles = 8): number {
  const n = Math.max(1, Math.round(angles));
  const ang = Math.atan2(dx, dz); // [-pi, pi], 0 along +Z
  const norm = ((ang / (Math.PI * 2)) % 1 + 1) % 1; // [0, 1)
  return Math.floor(norm * n + 0.5) % n;
}

/**
 * Map local quad UV `(u, v)` in `[0, 1]²` into the horizontal strip atlas UV for azimuth `cell` of `angles`.
 */
export function blockImpostorUv(cell: number, angles: number, u: number, v: number): [number, number] {
  const n = Math.max(1, Math.round(angles));
  const c = ((cell % n) + n) % n;
  return [(c + Math.max(0, Math.min(1, u))) / n, Math.max(0, Math.min(1, v))];
}

export interface BlockImpostorBakeOptions {
  /** Number of azimuth viewpoints around the Y axis (default 8 = 45° steps). */
  angles?: number;
  /** Resolution of each view cell in pixels (default 128). */
  cellSize?: number;
  /** Elevation angle in radians for the orthographic capture camera (default 0.14 rad ≈ 8°). */
  elevationRad?: number;
}

export interface BlockImpostorAtlas {
  texture: THREE.Texture;
  angles: number;
  width: number;
  height: number;
  halfExtent: number;
  centerY: number;
  dispose(): void;
}

/**
 * Bake a horizontal-strip cardinal impostor atlas for any architectural object or city block using
 * `renderer` (WebGPU or WebGL 2). Captures `angles` evenly spaced azimuth views into a single
 * `(angles * cellSize) × cellSize` render target.
 */
export function bakeBlockImpostor(
  renderer: THREE.WebGPURenderer,
  source: THREE.Object3D,
  opts: BlockImpostorBakeOptions = {},
): BlockImpostorAtlas {
  const angles = Math.max(4, Math.round(opts.angles ?? 8));
  const cell = Math.max(32, Math.round(opts.cellSize ?? 128));
  const elev = opts.elevationRad ?? 0.14;

  const box = new THREE.Box3().setFromObject(source);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);
  const halfExtent = Math.max(0.5, Math.hypot(size.x, size.y, size.z) * 0.52);

  const rt = new THREE.RenderTarget(angles * cell, cell, {
    type: THREE.UnsignedByteType,
    depthBuffer: true,
  });
  rt.texture.minFilter = THREE.LinearMipmapLinearFilter;
  rt.texture.magFilter = THREE.LinearFilter;
  rt.texture.generateMipmaps = true;
  rt.texture.name = 'fresnel-block-impostor-atlas';

  const bakeScene = new THREE.Scene();
  const clone = source.clone(true);
  clone.position.sub(center);
  bakeScene.add(clone);
  const hemi = new THREE.HemisphereLight(0xdbeafe, 0x334155, 1.3);
  const sun = new THREE.DirectionalLight(0xfff7ed, 1.4);
  sun.position.set(1, 1.6, 0.8);
  bakeScene.add(hemi, sun);

  const cam = new THREE.OrthographicCamera(-halfExtent, halfExtent, halfExtent, -halfExtent, 0.1, halfExtent * 6);
  const prevTarget = renderer.getRenderTarget();
  const prevClearAlpha = renderer.getClearAlpha();
  const prevClearColor = new THREE.Color();
  renderer.getClearColor(prevClearColor);
  const prevAutoClear = renderer.autoClear;
  const prevScissorTest = renderer.getScissorTest();

  renderer.setRenderTarget(rt);
  renderer.autoClear = false;
  renderer.setScissorTest(true);
  renderer.setClearColor(0x000000, 0);
  renderer.clear(true, true, false);

  const dist = halfExtent * 2.5;
  const cosE = Math.cos(elev), sinE = Math.sin(elev);
  for (let i = 0; i < angles; i++) {
    const phi = (i / angles) * Math.PI * 2;
    cam.position.set(Math.sin(phi) * cosE * dist, sinE * dist, Math.cos(phi) * cosE * dist);
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld();
    renderer.setViewport(i * cell, 0, cell, cell);
    renderer.setScissor(i * cell, 0, cell, cell);
    renderer.clear(true, true, false);
    renderer.render(bakeScene, cam);
  }

  renderer.setScissorTest(prevScissorTest);
  renderer.setClearColor(prevClearColor, prevClearAlpha);
  renderer.autoClear = prevAutoClear;
  renderer.setRenderTarget(prevTarget);

  return {
    texture: rt.texture,
    angles,
    width: angles * cell,
    height: cell,
    halfExtent,
    centerY: center.y,
    dispose: () => rt.dispose(),
  };
}

export interface BlockImpostorInstance {
  x: number;
  y: number;
  z: number;
  scale?: number;
  yaw?: number;
}

/**
 * Instanced cardinal-billboard renderer for distant city blocks / architectural clusters.
 * Draws each distant block as a single 2-triangle vertical billboard quad oriented toward the camera,
 * selecting the matching azimuth cell from a {@link BlockImpostorAtlas} in the fragment shader.
 */
export class BlockImpostorBatch {
  readonly mesh: THREE.Mesh;
  readonly geometry: THREE.InstancedBufferGeometry;
  readonly material: THREE.MeshBasicNodeMaterial;
  private readonly poseAttr: THREE.InstancedBufferAttribute;
  private readonly cap: number;

  constructor(private readonly atlas: BlockImpostorAtlas, maxInstances: number) {
    this.cap = Math.max(1, maxInstances);
    const quad = new THREE.PlaneGeometry(atlas.halfExtent * 2, atlas.halfExtent * 2);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = quad.index;
    geo.setAttribute('position', quad.getAttribute('position'));
    geo.setAttribute('uv', quad.getAttribute('uv'));
    // aPose: (x, y, z, scale)
    this.poseAttr = new THREE.InstancedBufferAttribute(new Float32Array(this.cap * 4), 4);
    this.poseAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aPose', this.poseAttr);
    geo.instanceCount = 0;
    this.geometry = geo;

    const uAngles = uniform(float(atlas.angles));
    const vCell = varyingProperty('float', 'vImpostorCell');

    const mat = new THREE.MeshBasicNodeMaterial({ transparent: false, alphaTest: 0.35, side: THREE.DoubleSide });
    mat.name = 'fresnel-block-impostor';
    mat.positionNode = Fn(() => {
      const pose: N = attribute('aPose', 'vec4');
      const center = pose.xyz;
      const sc = pose.w;
      const toCam = vec3(cameraPosition.x.sub(center.x), float(0), cameraPosition.z.sub(center.z));
      const fwd = normalize(toCam.add(vec3(0, 0, 1e-5)));
      const right = vec3(fwd.z, float(0), fwd.x.negate());
      // Azimuth angle in [0, 1) -> discrete cell
      const ang = fwd.x.atan(fwd.z).div(float(Math.PI * 2)).add(1.0);
      const norm = ang.sub(floor(ang));
      vCell.assign(floor(norm.mul(uAngles).add(0.5)).mod(uAngles));
      const lp: N = positionGeometry;
      return center.add(right.mul(lp.x.mul(sc))).add(vec3(0, lp.y.mul(sc), 0));
    })();
    mat.colorNode = Fn(() => {
      const cell = vCell;
      const u = uv().x.add(cell).div(uAngles);
      const v = uv().y;
      return texture(atlas.texture, vec2(u, v)).rgb;
    })();
    mat.opacityNode = Fn(() => {
      const cell = vCell;
      const u = uv().x.add(cell).div(uAngles);
      const v = uv().y;
      return texture(atlas.texture, vec2(u, v)).a;
    })();
    this.material = mat;

    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'fresnel-block-impostors';
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    this.mesh = mesh;
  }

  /** Upload the active distant block instances for this frame. */
  setInstances(instances: readonly BlockImpostorInstance[]): number {
    const n = Math.min(instances.length, this.cap);
    const arr = this.poseAttr.array as Float32Array;
    for (let i = 0; i < n; i++) {
      const it = instances[i];
      const o = i * 4;
      arr[o] = it.x;
      arr[o + 1] = it.y + this.atlas.centerY * (it.scale ?? 1);
      arr[o + 2] = it.z;
      arr[o + 3] = it.scale ?? 1;
    }
    this.poseAttr.clearUpdateRanges();
    this.poseAttr.addUpdateRange(0, Math.max(1, n) * 4);
    this.poseAttr.needsUpdate = true;
    this.geometry.instanceCount = n;
    this.mesh.visible = n > 0;
    return n;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
