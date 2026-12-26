/**
 * Per-instance frustum culling for instanced batches, on the CPU (WebGPU and WebGL 2). 6.17.0.
 *
 *   const culler = pipeline.instanceCuller;      // GamePipeline makes one and runs it every frame
 *   culler.register(trafficBatch);               // any THREE.InstancedMesh the game keeps writing as usual
 *
 * A batch spread over the whole map (street-light orbs, roofs, traffic) is drawn whole by three wherever the camera
 * points: three culls objects, not instances. Each frame, just before the frame renders, {@link InstanceCuller.begin}
 * tests every instance's bounding sphere against the camera's frustum and copies the ones inside into a twin batch
 * (a child InstancedMesh with the same material and geometry, its per-instance data compacted), which the camera
 * draws instead. Every other render keeps drawing the original, whole batch: shadow maps (an instance outside the
 * view still casts a shadow into it), reflections, probes, top-down views, other cameras. That split is a
 * render-object function on the renderer, as 6.16's `OcclusionCuller` does it.
 *
 * Why the CPU and not the GPU culler's kernels: the measured win (docs/OCCLUSION_STUDY.md, 0.2–0.47 ms in Curbside's
 * overhead views) is the size of ~5 tiny compute dispatches a batch, the GPU path doesn't exist on WebGL 2, and the
 * phone tier has no depth pre-pass to hang it on. Here a frame costs one sphere test per instance and, only when the
 * visible set or the game's data changed, a copy of the visible instances and an upload of that range.
 *
 * - Supports every per-instance attribute three draws: `instanceMatrix`, `instanceColor`, `InstancedBufferAttribute`s
 *   and interleaved per-instance buffers (`InstancedInterleavedBuffer`).
 * - Motion vectors: the twin's previous matrices are each instance's own (compaction moves instances between slots;
 *   three's previous-matrix copy would hand an instance its neighbour's).
 * - Shadow maps skip the twin (`castShadow` false), except three's VSM type, which also draws shadow receivers: there
 *   the visible instances are drawn twice into the map (same depth, a cost only).
 * - Not for: skinned or morphing batches, batches whose vertices a shader moves beyond `pad` metres, and batches
 *   registered with the `OcclusionCuller` (one twin per batch).
 * - The game keeps owning the original: write `instanceMatrix` / `count` / attributes and flag `needsUpdate` as usual.
 *   Replacing an attribute or array rebuilds the twin on the next frame.
 */
import * as THREE from 'three/webgpu';
import type { Steps } from '../../core/steps';
import { cullOn, liftOf, type WorldLift } from '../../world/worldLift';
import { occlusionRole } from './occlusion';
import {
  buildBoxProxyGeometry,
  cameraFocalY,
  geometryTriangleCount,
  projectedScreenDiameter,
  selectLodIndex,
  simplifyGeometry,
  type InstanceLodConfig,
} from './meshLod';
import { createDistantMaterial } from './distantShading';

/** TypedArray constructors three's attributes use. */
type Arr = Float32Array | Uint32Array | Int32Array | Uint16Array | Int16Array | Uint8Array | Int8Array;
type ArrCtor = { new (n: number): Arr };

export interface InstanceCullOptions {
  /**
   * Metres added to each instance's bounding sphere (vertex animation, a wheel's steer). Default 0.25. A batch whose
   * shader moves vertices far (wind on tall trees) needs more.
   */
  pad?: number;
  /**
   * Optional screen-size LOD configuration (6.19+, Item 5): route distant instances to simplified/proxy
   * geometry twins based on projected pixel diameter, and cull sub-pixel instances below `cullPx`.
   */
  lod?: InstanceLodConfig;
}

/** Last frame's counters (cheap: kept every frame). */
export interface InstanceCullStats {
  batches: number;
  /** Instances the game submitted (sum of the batches' `count`). */
  instances: number;
  drawn: number;
  culled: number;
  /** Triangles the camera pass no longer draws (frustum culled + LOD simplified). */
  trianglesCulled: number;
  /** Instances drawn at a coarser LOD level (>= 1) this frame. */
  lodSwapped: number;
  /** Triangles saved specifically by screen-size LOD swapping & sub-pixel culling. */
  lodTrianglesSaved: number;
  /** Batches whose visible set or data changed (a copy and an upload). */
  uploads: number;
  /** CPU ms of {@link InstanceCuller.begin}. */
  cpuMs: number;
}

/** Something else that draws only what the camera sees ({@link InstanceCuller.follow}), e.g. an `IndexBatch`. */
export interface ViewFollower {
  /** The frame's view, world space (one shared instance), or null when culling is off: draw everything. */
  view(frustum: THREE.Frustum | null, eye: THREE.Vector3): void;
}

type Role = 'orig' | 'twin';

/** One per-instance stream to compact: source array, twin array, values per instance, what to flag for upload. */
interface Stream {
  src: Arr;
  dst: Arr;
  stride: number;
  /** The game's object whose `version` says the source changed. */
  srcOwner: { version: number };
  /** The twin's object to flag (`needsUpdate`, update range). */
  dstOwner: THREE.BufferAttribute | THREE.InterleavedBuffer;
  seen: number;
}

const _frustum = new THREE.Frustum();
const _vp = new THREE.Matrix4();
/** The frustum as a scene on hills needs it: over heights above the sea, not above the focus. */
const _overLand = new THREE.Frustum();
const _camPos = new THREE.Vector3();
const _drawSize = new THREE.Vector2();

/** One compacted output twin (LOD0 or a coarser LOD level). */
interface TwinSlot {
  twin: THREE.InstancedMesh;
  streams: Stream[];
  twinMat: THREE.InstancedBufferAttribute;
  prevMat: THREE.InstancedBufferAttribute;
  idx: Uint32Array;
  lastIdx: Uint32Array;
  n: number;
  lastN: number;
  settle: boolean;
  trianglesPer: number;
  customMaterial?: THREE.Material | THREE.Material[];
}

function buildTwinSlot(
  mesh: THREE.InstancedMesh,
  srcGeo: THREE.BufferGeometry,
  cap: number,
  matSrc: THREE.InstancedBufferAttribute,
  colorSrc: THREE.InstancedBufferAttribute | null,
  label: string,
  customMaterial?: THREE.Material | THREE.Material[],
): { slot: TwinSlot; ok: boolean } {
  let ok = true;
  const streams: Stream[] = [];
  const origGeo = mesh.geometry;
  const twinGeo = new THREE.BufferGeometry();
  const idx = srcGeo.index;
  if (idx) twinGeo.setIndex(idx);

  // Copy non-instanced vertex attributes from srcGeo (LOD geometry), and clone instanced attributes from origGeo.
  for (const [name, a] of Object.entries(srcGeo.attributes)) {
    const ia = a as THREE.InterleavedBufferAttribute;
    const attr = a as THREE.InstancedBufferAttribute;
    if (ia.isInterleavedBufferAttribute) {
      const data = ia.data as THREE.InstancedInterleavedBuffer & { isInstancedInterleavedBuffer?: boolean };
      if (!data.isInstancedInterleavedBuffer) twinGeo.setAttribute(name, ia);
    } else if (!attr.isInstancedBufferAttribute) {
      twinGeo.setAttribute(name, a as THREE.BufferAttribute);
    }
  }
  const interleaved = new Map<THREE.InterleavedBuffer, THREE.InstancedInterleavedBuffer>();
  for (const [name, a] of Object.entries(origGeo.attributes)) {
    const ia = a as THREE.InterleavedBufferAttribute;
    if (ia.isInterleavedBufferAttribute) {
      const data = ia.data as THREE.InstancedInterleavedBuffer & { isInstancedInterleavedBuffer?: boolean };
      if (!data.isInstancedInterleavedBuffer) continue;
      if (data.meshPerAttribute !== 1 || data.count < cap) { ok = false; continue; }
      let out = interleaved.get(data);
      if (!out) {
        out = new THREE.InstancedInterleavedBuffer(new (data.array.constructor as ArrCtor)(cap * data.stride) as Float32Array, data.stride, 1);
        out.setUsage(THREE.DynamicDrawUsage);
        interleaved.set(data, out);
        streams.push({ src: data.array as Arr, dst: out.array as Arr, stride: data.stride, srcOwner: data, dstOwner: out, seen: -1 });
      }
      twinGeo.setAttribute(name, new THREE.InterleavedBufferAttribute(out, ia.itemSize, ia.offset, ia.normalized));
      continue;
    }
    const attr = a as THREE.InstancedBufferAttribute;
    if (attr.isInstancedBufferAttribute) {
      if (attr.meshPerAttribute !== 1 || attr.count < cap) { ok = false; continue; }
      const out = new THREE.InstancedBufferAttribute(new (attr.array.constructor as ArrCtor)(cap * attr.itemSize), attr.itemSize, attr.normalized);
      out.setUsage(THREE.DynamicDrawUsage);
      twinGeo.setAttribute(name, out);
      streams.push({ src: attr.array as Arr, dst: out.array as Arr, stride: attr.itemSize, srcOwner: attr, dstOwner: out, seen: -1 });
    }
  }
  for (const gr of srcGeo.groups) twinGeo.addGroup(gr.start, gr.count, gr.materialIndex);
  twinGeo.setDrawRange(srcGeo.drawRange.start, srcGeo.drawRange.count);
  twinGeo.boundingBox = srcGeo.boundingBox;
  twinGeo.boundingSphere = srcGeo.boundingSphere;

  const twin = new THREE.InstancedMesh(twinGeo, customMaterial ?? mesh.material, cap);
  const twinMat = new THREE.InstancedBufferAttribute(new Float32Array(cap * 16), 16);
  twinMat.setUsage(THREE.DynamicDrawUsage);
  twin.instanceMatrix = twinMat;
  streams.push({ src: matSrc.array as Arr, dst: twinMat.array as Arr, stride: 16, srcOwner: matSrc, dstOwner: twinMat, seen: -1 });
  if (colorSrc) {
    const out = new THREE.InstancedBufferAttribute(new (colorSrc.array.constructor as ArrCtor)(cap * colorSrc.itemSize), colorSrc.itemSize);
    out.setUsage(THREE.DynamicDrawUsage);
    twin.instanceColor = out;
    streams.push({ src: colorSrc.array as Arr, dst: out.array as Arr, stride: colorSrc.itemSize, srcOwner: colorSrc, dstOwner: out, seen: -1 });
  }
  const prevMat = new THREE.InstancedBufferAttribute(new Float32Array(cap * 16), 16);
  prevMat.setUsage(THREE.DynamicDrawUsage);
  (twinMat as unknown as { clone(): unknown }).clone = () => prevMat;

  twin.name = `${mesh.name || 'batch'} (${label})`;
  twin.frustumCulled = false;
  twin.castShadow = false;
  twin.matrixAutoUpdate = false;
  twin.raycast = () => {};
  twin.count = 1;
  twin.onBeforeRender = (...a) => mesh.onBeforeRender(...a);
  twin.onAfterRender = (...a) => mesh.onAfterRender(...a);
  mesh.add(twin);

  return {
    ok,
    slot: {
      twin,
      streams,
      twinMat,
      prevMat,
      idx: new Uint32Array(cap),
      lastIdx: new Uint32Array(cap),
      n: 0,
      lastN: -1,
      settle: true,
      trianglesPer: geometryTriangleCount(srcGeo),
      customMaterial,
    },
  };
}

/** The one stretch of `o` to send next. (three empties the list after sending, and an emptied list makes room for 17 again.) */
function sendOnly(o: { updateRanges: { start: number; count: number }[] }, start: number, count: number): void {
  if (o.updateRanges.length !== 1) {
    o.updateRanges = [{ start, count }];
    return;
  }
  o.updateRanges[0].start = start;
  o.updateRanges[0].count = count;
}

class CullBatch {
  readonly twin: THREE.InstancedMesh;
  readonly slots: TwinSlot[] = [];
  readonly cap: number;
  readonly trianglesPer: number;
  ok = true;
  /** Total visible instances across all LOD slots this frame. */
  n = 0;
  /** Instances placed into LOD >= 1 this frame. */
  lodSwapped = 0;
  /** Triangles saved by LOD simplification and sub-pixel culling this frame. */
  lodTrianglesSaved = 0;
  /** World bounding spheres (x, y, z, r) of the first `sphCount` instances, valid for `sphKey`. */
  private readonly sph: Float32Array;
  private sphCount = -1;
  private sphVersion = -1;
  private sphLift: WorldLift | null = null;
  private readonly sphWorld = new THREE.Matrix4().set(NaN, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
  private readonly local = new THREE.Sphere();
  private readonly matSrc: THREE.InstancedBufferAttribute;
  /** The source matrices as last frame drew them (each instance's own previous matrix). */
  private readonly lastSrc: Float32Array;
  private lastSrcVersion = -1;
  /** The geometry's attributes the twin was built from. */
  private readonly attrs = new Map<string, unknown>();
  private readonly colorSrc: THREE.InstancedBufferAttribute | null;
  /** LOD configuration (when `opts.lod` is supplied). */
  private readonly hasLod: boolean;
  private readonly lodThresholds: number[] = [];
  private readonly cullPx: number;
  private readonly hysteresis: number;
  private readonly minSaved: number;
  private readonly prevLod: Int8Array | null;
  private readonly ownedGeos: THREE.BufferGeometry[] = [];
  private readonly ownedMats: THREE.Material[] = [];
  /** Whether the twin's data matches this frame (drawn instead of the original only then). */
  ready = false;

  constructor(readonly mesh: THREE.InstancedMesh, readonly pad: number, lod?: InstanceLodConfig) {
    const g = mesh.geometry;
    const im = mesh.instanceMatrix;
    this.matSrc = im;
    this.cap = im.count;
    const cap = this.cap;
    for (const [k, a] of Object.entries(g.attributes)) this.attrs.set(k, a);
    this.colorSrc = mesh.instanceColor;
    this.trianglesPer = geometryTriangleCount(g);
    if (!g.boundingSphere) g.computeBoundingSphere();
    this.local.copy(g.boundingSphere!);
    this.local.radius += pad;
    this.sph = new Float32Array(cap * 4);
    this.lastSrc = new Float32Array(cap * 16);

    const lod0 = buildTwinSlot(mesh, g, cap, im, this.colorSrc, 'view culled');
    this.ok = lod0.ok;
    this.slots.push(lod0.slot);
    this.twin = lod0.slot.twin;

    this.cullPx = Math.max(0, lod?.cullPx ?? 0);
    this.hysteresis = Math.max(1, lod?.hysteresis ?? 1.12);
    this.minSaved = Math.max(0, lod?.minSavedTriangles ?? 0);

    if (lod && this.ok) {
      if (lod.levels && lod.levels.length > 0) {
        const sorted = [...lod.levels].sort((a, b) => b.maxPx - a.maxPx);
        for (let l = 0; l < sorted.length; l++) {
          const lv = sorted[l];
          const built = buildTwinSlot(mesh, lv.geometry, cap, im, this.colorSrc, `view culled LOD${l + 1}`, lv.material);
          if (!built.ok) { this.ok = false; break; }
          this.slots.push(built.slot);
          this.lodThresholds.push(lv.maxPx);
        }
      } else if (lod.autoLevels && lod.autoLevels.length > 0) {
        const sorted = [...lod.autoLevels].sort((a, b) => b.maxPx - a.maxPx);
        for (let l = 0; l < sorted.length; l++) {
          const spec = sorted[l];
          const autoGeo = spec.proxy
            ? buildBoxProxyGeometry(g)
            : simplifyGeometry(g, spec.ratio ?? 0.35);
          this.ownedGeos.push(autoGeo);
          let lodMat = spec.material;
          if (!lodMat && spec.distantMaterial) {
            lodMat = createDistantMaterial(mesh.material);
            if (Array.isArray(lodMat)) this.ownedMats.push(...lodMat);
            else this.ownedMats.push(lodMat);
          }
          const built = buildTwinSlot(mesh, autoGeo, cap, im, this.colorSrc, `view culled LOD${l + 1}`, lodMat);
          if (!built.ok) { this.ok = false; break; }
          this.slots.push(built.slot);
          this.lodThresholds.push(spec.maxPx);
        }
      }
    }

    this.hasLod = this.lodThresholds.length > 0 || this.cullPx > 0;
    this.prevLod = this.hasLod ? new Int8Array(cap) : null;
  }

  /** All twin InstancedMeshes owned by this batch (LOD0 + coarser LOD twins). */
  get allTwins(): THREE.InstancedMesh[] {
    return this.slots.map((s) => s.twin);
  }

  /** The game replaced an attribute, an array or the instance colours: the twin must be rebuilt. */
  get stale(): boolean {
    const m = this.mesh;
    if (m.instanceMatrix !== this.matSrc || m.instanceColor !== this.colorSrc) return true;
    const attrs = m.geometry.attributes;
    const names = this.attrs;
    let count = 0;
    for (const k in attrs) { count++; if (attrs[k] !== names.get(k)) return true; }
    if (count !== names.size) return true;
    for (const st of this.slots[0].streams) if ((st.srcOwner as unknown as { array: Arr }).array !== st.src) return true;
    return false;
  }

  /** Compact one slot's visible indices into its twin's GPU buffers. Returns true if uploaded. */
  private commitSlot(slot: TwinSlot, prewarming: boolean): boolean {
    const k = slot.n;
    const idx = slot.idx;
    let changed = k !== slot.lastN;
    for (const st of slot.streams) if (st.srcOwner.version !== st.seen) changed = true;
    if (!changed) {
      const last = slot.lastIdx;
      for (let j = 0; j < k; j++) if (idx[j] !== last[j]) { changed = true; break; }
    }
    const t = slot.twin;
    if (!changed && !slot.settle) {
      t.visible = k > 0 || prewarming;
      return false;
    }
    slot.settle = changed;
    for (const st of slot.streams) {
      st.seen = st.srcOwner.version;
      const { src, dst, stride } = st;
      // Only from the first to the last instance that is not what stood there before goes to the GPU.
      let first = Infinity;
      let last = -1;
      for (let j = 0; j < k; j++) {
        const a = idx[j] * stride, b = j * stride;
        let same = true;
        for (let c = 0; c < stride; c++) {
          const v = src[a + c];
          if (dst[b + c] !== v) same = false;
          dst[b + c] = v;
        }
        if (same) continue;
        if (last < 0) first = j;
        last = j;
      }
      const o = st.dstOwner;
      // (The matrices always say so, with one instance at least: last frame's go with them, `prevMat` below.)
      if (last < 0 && o !== slot.twinMat) continue;
      let from = last < 0 ? 0 : first * stride;
      let to = last < 0 ? stride : (last + 1) * stride;
      // (What an earlier frame changed may not have gone yet: the twin wasn't drawn since.)
      for (const r of o.updateRanges) {
        from = Math.min(from, r.start);
        to = Math.max(to, r.start + r.count);
      }
      sendOnly(o, from, to - from);
      o.needsUpdate = true;
    }
    const prev = slot.prevMat.array as Float32Array;
    const last = this.lastSrc;
    for (let j = 0; j < k; j++) {
      const a = idx[j] * 16, b = j * 16;
      for (let c = 0; c < 16; c++) prev[b + c] = last[a + c];
    }
    sendOnly(slot.prevMat, 0, Math.max(1, k) * 16);
    slot.prevMat.version = slot.twinMat.version;
    const tmp = slot.lastIdx;
    slot.lastIdx = slot.idx;
    slot.idx = tmp;
    slot.lastN = k;
    t.count = Math.max(1, k);
    t.visible = k > 0 || prewarming;
    return true;
  }

  /** The frame's test and, when something changed, the copy. Returns whether it uploaded. */
  update(frustum: THREE.Frustum, prewarming: boolean, camX: number, camY: number, camZ: number, focalY: number, lodEnabled: boolean, lift: WorldLift | null = null): boolean {
    const m = this.mesh;
    const n = Math.min(m.count, this.cap);
    m.updateWorldMatrix(false, false);
    const mw = m.matrixWorld;
    // Spheres: only when the instances or the batch moved.
    const mv = this.matSrc.version;
    if (mv !== this.sphVersion || n !== this.sphCount || lift !== this.sphLift || !mw.equals(this.sphWorld)) {
      this.sphLift = lift;
      this.sphVersion = mv;
      this.sphCount = n;
      this.sphWorld.copy(mw);
      const e = this.matSrc.array as Float32Array;
      const w = mw.elements;
      const ws = mw.getMaxScaleOnAxis();
      const lc = this.local.center, lr = this.local.radius;
      const s = this.sph;
      for (let i = 0; i < n; i++) {
        const o = i * 16;
        const ix = e[o] * lc.x + e[o + 4] * lc.y + e[o + 8] * lc.z + e[o + 12];
        const iy = e[o + 1] * lc.x + e[o + 5] * lc.y + e[o + 9] * lc.z + e[o + 13];
        const iz = e[o + 2] * lc.x + e[o + 6] * lc.y + e[o + 10] * lc.z + e[o + 14];
        const sx = e[o] * e[o] + e[o + 1] * e[o + 1] + e[o + 2] * e[o + 2];
        const sy = e[o + 4] * e[o + 4] + e[o + 5] * e[o + 5] + e[o + 6] * e[o + 6];
        const sz = e[o + 8] * e[o + 8] + e[o + 9] * e[o + 9] + e[o + 10] * e[o + 10];
        const q = i * 4;
        s[q] = w[0] * ix + w[4] * iy + w[8] * iz + w[12];
        s[q + 1] = w[1] * ix + w[5] * iy + w[9] * iz + w[13];
        s[q + 2] = w[2] * ix + w[6] * iy + w[10] * iz + w[14];
        s[q + 3] = lr * Math.sqrt(Math.max(sx, sy, sz)) * ws;
        // On hills each stands on the land under it. Kept above the sea, not above the focus: the focus moves.
        if (lift) s[q + 1] += lift.height(s[q], s[q + 2]);
      }
    }
    if (lift) {
      _overLand.copy(frustum);
      for (const p of _overLand.planes) p.constant -= p.normal.y * lift.base;
      frustum = _overLand;
      camY += lift.base;
    }
    const pl = frustum.planes;
    const p0 = pl[0], p1 = pl[1], p2 = pl[2], p3 = pl[3], p4 = pl[4], p5 = pl[5];
    const s = this.sph;
    const useLod = this.hasLod && lodEnabled;
    for (const slot of this.slots) slot.n = 0;
    this.lodSwapped = 0;
    this.lodTrianglesSaved = 0;

    if (!useLod) {
      const idx = this.slots[0].idx;
      let k = 0;
      for (let i = 0; i < n; i++) {
        const q = i * 4;
        const x = s[q], y = s[q + 1], z = s[q + 2], r = -s[q + 3];
        if (p0.normal.x * x + p0.normal.y * y + p0.normal.z * z + p0.constant < r) continue;
        if (p1.normal.x * x + p1.normal.y * y + p1.normal.z * z + p1.constant < r) continue;
        if (p2.normal.x * x + p2.normal.y * y + p2.normal.z * z + p2.constant < r) continue;
        if (p3.normal.x * x + p3.normal.y * y + p3.normal.z * z + p3.constant < r) continue;
        if (p4.normal.x * x + p4.normal.y * y + p4.normal.z * z + p4.constant < r) continue;
        if (p5.normal.x * x + p5.normal.y * y + p5.normal.z * z + p5.constant < r) continue;
        idx[k++] = i;
      }
      this.slots[0].n = k;
      this.n = k;
    } else {
      const prevLod = this.prevLod!;
      const thresholds = this.lodThresholds;
      const cullPx = this.cullPx;
      const hyst = this.hysteresis;
      let totalDrawn = 0;
      let swapped = 0;
      let savedTris = 0;
      const origTris = this.trianglesPer;
      for (let i = 0; i < n; i++) {
        const q = i * 4;
        const x = s[q], y = s[q + 1], z = s[q + 2], rad = s[q + 3], r = -rad;
        if (p0.normal.x * x + p0.normal.y * y + p0.normal.z * z + p0.constant < r) continue;
        if (p1.normal.x * x + p1.normal.y * y + p1.normal.z * z + p1.constant < r) continue;
        if (p2.normal.x * x + p2.normal.y * y + p2.normal.z * z + p2.constant < r) continue;
        if (p3.normal.x * x + p3.normal.y * y + p3.normal.z * z + p3.constant < r) continue;
        if (p4.normal.x * x + p4.normal.y * y + p4.normal.z * z + p4.constant < r) continue;
        if (p5.normal.x * x + p5.normal.y * y + p5.normal.z * z + p5.constant < r) continue;
        const dx = x - camX, dy = y - camY, dz = z - camZ;
        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
        const px = projectedScreenDiameter(rad, dist, focalY);
        const lvl = selectLodIndex(px, thresholds, cullPx, prevLod[i], hyst);
        prevLod[i] = lvl;
        if (lvl < 0) {
          savedTris += origTris;
          continue;
        }
        const slot = this.slots[lvl];
        slot.idx[slot.n++] = i;
        totalDrawn++;
        if (lvl > 0) {
          swapped++;
          savedTris += Math.max(0, origTris - slot.trianglesPer);
        }
      }
      // A level that saves too little for its draw goes with the finer one.
      if (this.minSaved > 0) {
        for (let l = this.slots.length - 1; l > 0; l--) {
          const from = this.slots[l], to = this.slots[l - 1];
          if (from.n === 0) continue;
          const saved = from.n * (to.trianglesPer - from.trianglesPer);
          if (saved >= this.minSaved) continue;
          for (let j = 0; j < from.n; j++) to.idx[to.n++] = from.idx[j];
          from.n = 0;
          savedTris -= Math.max(0, saved);
          if (l === 1) swapped = this.slots.reduce((sum, slot, k) => (k > 0 ? sum + slot.n : sum), 0);
        }
      }
      this.n = totalDrawn;
      this.lodSwapped = swapped;
      this.lodTrianglesSaved = savedTris;
    }

    this.sync();
    this.ready = true;
    let uploaded = false;
    for (let l = 0; l < this.slots.length; l++) {
      if (this.commitSlot(this.slots[l], prewarming)) uploaded = true;
    }
    if (uploaded && mv !== this.lastSrcVersion) {
      this.lastSrcVersion = mv;
      this.lastSrc.set((this.matSrc.array as Float32Array).subarray(0, n * 16));
    }
    return uploaded;
  }

  /** All twins follow the original's draw state. */
  sync(): void {
    const m = this.mesh;
    for (const slot of this.slots) {
      const t = slot.twin;
      t.material = slot.customMaterial ?? m.material;
      t.layers.mask = m.layers.mask;
      t.receiveShadow = m.receiveShadow;
      t.castShadow = false;
      t.renderOrder = m.renderOrder;
    }
  }

  /** For the prewarm: every twin drawable (≥ 1 instance), whatever this frame culled. */
  forceDrawable(): () => void {
    const saved = this.slots.map((slot) => {
      const t = slot.twin;
      const v = t.visible, c = t.count;
      t.visible = true;
      t.count = Math.max(1, c);
      return () => { t.visible = v; t.count = c; };
    });
    return () => { for (const u of saved) u(); };
  }

  dispose(): void {
    for (const slot of this.slots) {
      this.mesh.remove(slot.twin);
      slot.twin.geometry.dispose();
    }
    for (const g of this.ownedGeos) g.dispose();
    this.ownedGeos.length = 0;
    for (const mat of this.ownedMats) mat.dispose();
    this.ownedMats.length = 0;
  }
}

/** The cullers of each renderer ({@link InstanceCuller}'s one hook asks them all). */
const cullers = new WeakMap<object, Set<InstanceCuller>>();

export class InstanceCuller {
  /** Off: every batch is drawn whole (an A/B switch; the twins stay built). */
  enabled = true;
  /** Off: screen-size LOD & sub-pixel culling disabled (frustum culling still runs; A/B switch). */
  lodEnabled = true;
  /** Multiplier >= 1 applied to screen-size LOD thresholds (driven by GpuBudgetGovernor; >1 swaps sooner). */
  lodBias = 1;
  readonly stats: InstanceCullStats = {
    batches: 0, instances: 0, drawn: 0, culled: 0, trianglesCulled: 0,
    lodSwapped: 0, lodTrianglesSaved: 0, uploads: 0, cpuMs: 0,
  };
  private readonly batches = new Map<THREE.InstancedMesh, { mesh: THREE.InstancedMesh; batch: CullBatch | null; opts: InstanceCullOptions; failed: boolean; watch: Watch | null }>();
  private readonly watches: Watch[] = [];
  private readonly followers = new Set<ViewFollower>();
  private frames = 0;
  private readonly roles = new WeakMap<THREE.Object3D, { role: Role; batch: () => CullBatch | null }>();
  private camera: THREE.Camera | null = null;
  /** Inside a frame `begin` culled for `camera`. */
  private active = false;
  /** A prewarm is recording: draw the twins too (their pipelines compile then, not mid-game). */
  private prewarming = false;

  constructor(private readonly renderer: THREE.WebGPURenderer) {
    // One hook a renderer, asked for every culler on it: several worlds may share one renderer (`GamePipeline.fork`),
    // and a hook of each one's own would leave a chain of them behind, one longer with every world.
    const known = cullers.get(renderer);
    if (known) {
      known.add(this);
      return;
    }
    const all = new Set<InstanceCuller>([this]);
    cullers.set(renderer, all);
    type F = (...a: unknown[]) => void;
    const prev = renderer.getRenderObjectFunction() as F | null;
    renderer.setRenderObjectFunction(((object: THREE.Object3D, scene: unknown, camera: THREE.Camera, ...rest: unknown[]) => {
      for (const c of all) if (c.skips(object, camera)) return;
      if (prev) prev(object, scene, camera, ...rest);
      else (renderer.renderObject as unknown as F)(object, scene, camera, ...rest);
    }) as never);
  }

  /** Is `object`, drawn by `camera`, the half of a batch this render leaves out? */
  private skips(object: THREE.Object3D, camera: THREE.Camera): boolean {
    const r = this.roles.get(object);
    if (!r || this.prewarming) return false;
    const b = r.batch();
    const culled = this.active && camera === this.camera && !!b?.ready;
    return r.role === 'orig' ? culled : !culled;
  }

  /**
   * Can a pass over what moves do without `object`? A batch whose culled copies are drawn in its place, or its copy of
   * the third level and further: a few pixels each.
   */
  spare(object: THREE.Object3D): boolean {
    const r = this.roles.get(object), b = r?.batch();
    if (!b || !this.enabled) return false;
    return r!.role === 'orig' || b.allTwins.indexOf(object as THREE.InstancedMesh) >= 2;
  }

  /** {@link dispose}, and never asked again: its world is gone. */
  detach(): void {
    this.dispose();
    cullers.get(this.renderer)?.delete(this);
  }

  /**
   * Cull a batch's instances to the camera's view. Plain meshes are left to three's own frustum culling (give them a
   * bounding sphere that fits). Returns false when the batch can't be culled here (skinned, morphing, registered with
   * the occlusion culler, a per-instance attribute three's instancing can't compact).
   */
  register(mesh: THREE.InstancedMesh, opts: InstanceCullOptions = {}): boolean {
    if (!mesh.isInstancedMesh || this.batches.has(mesh)) return this.batches.has(mesh);
    if ((mesh as unknown as { isSkinnedMesh?: boolean }).isSkinnedMesh || Object.keys(mesh.geometry.morphAttributes ?? {}).length) return false;
    if (occlusionRole(mesh)) return false;
    const entry = { mesh, batch: null as CullBatch | null, opts, failed: false, watch: null as Watch | null };
    this.batches.set(mesh, entry);
    this.roles.set(mesh, { role: 'orig', batch: () => entry.batch });
    return true;
  }

  unregister(mesh: THREE.InstancedMesh): void {
    const e = this.batches.get(mesh);
    if (!e) return;
    if (e.batch) {
      for (const tw of e.batch.allTwins) this.roles.delete(tw);
      e.batch.dispose();
    }
    this.roles.delete(mesh);
    this.batches.delete(mesh);
  }

  /**
   * Register the instanced batches under `root` as they come and go: scanned now and every `every` frames (default
   * 30); a batch `filter` accepts (true, or its options) is registered, one no longer under `root` is dropped.
   * `depth` limits the scan (1: `root`'s children only). Twins and batches already registered are skipped.
   */
  watch(root: THREE.Object3D, filter: (m: THREE.InstancedMesh) => boolean | InstanceCullOptions = () => true, opts: { depth?: number; every?: number } = {}): () => void {
    const w: Watch = { root, filter, depth: opts.depth ?? Infinity, every: Math.max(1, opts.every ?? 30) };
    this.watches.push(w);
    this.scan(w);
    return () => {
      const i = this.watches.indexOf(w);
      if (i >= 0) this.watches.splice(i, 1);
      for (const [mesh, e] of [...this.batches]) if (e.watch === w) this.unregister(mesh);
    };
  }

  private scan(w: Watch): void {
    const seen = new Set<THREE.InstancedMesh>();
    const visit = (o: THREE.Object3D, d: number) => {
      const m = o as THREE.InstancedMesh;
      if (m.isInstancedMesh) {
        const r = this.roles.get(m);
        if (r?.role === 'twin') return;
        seen.add(m);
        if (!r && !occlusionRole(m)) {
          const f = w.filter(m);
          if (f && this.register(m, f === true ? {} : f)) this.batches.get(m)!.watch = w;
        }
      }
      if (d >= w.depth) return;
      for (const c of o.children) visit(c, d + 1);
    };
    for (const c of w.root.children) visit(c, 1);
    for (const [mesh, e] of [...this.batches]) if (e.watch === w && !seen.has(mesh)) this.unregister(mesh);
  }

  /** Tell `follower` what the camera sees each frame, right before it is drawn. Returns how to stop. */
  follow(follower: ViewFollower): () => void {
    this.followers.add(follower);
    return () => { this.followers.delete(follower); };
  }

  /** Registered batches (for tools and tests). */
  get registered(): THREE.InstancedMesh[] {
    return [...this.batches.keys()];
  }

  /** The batch's twin(s), (re)built when missing or stale; null when it can't be culled. */
  private batchOf(mesh: THREE.InstancedMesh, e: { batch: CullBatch | null; opts: InstanceCullOptions; failed: boolean }): CullBatch | null {
    if (e.batch?.stale) {
      for (const tw of e.batch.allTwins) this.roles.delete(tw);
      e.batch.dispose();
      e.batch = null;
      e.failed = false;
    }
    if (e.batch || e.failed) return e.batch;
    const b = new CullBatch(mesh, e.opts.pad ?? 0.25, e.opts.lod);
    if (!b.ok) { b.dispose(); e.failed = true; return null; }
    for (const tw of b.allTwins) this.roles.set(tw, { role: 'twin', batch: () => b });
    e.batch = b;
    return b;
  }

  /** The hills the watched things stand on, if their scene has any (`worldLift.ts`). */
  private sceneLift(): WorldLift | null {
    let o: THREE.Object3D | null = null;
    for (const w of this.watches) { o = w.root; break; }
    if (!o) for (const mesh of this.batches.keys()) { o = mesh; break; }
    while (o?.parent) o = o.parent;
    return liftOf(o);
  }

  /**
   * Cull for `camera`: call once a frame after the game has written its batches and placed the camera, right before
   * the frame renders (`GamePipeline` does). Until {@link end}, that camera draws the twins.
   */
  begin(camera: THREE.Camera): void {
    this.active = false;
    if (this.prewarming) return;
    if (!this.enabled) {
      if (this.followers.size > 0) _camPos.setFromMatrixPosition(camera.matrixWorld);
      for (const f of this.followers) f.view(null, _camPos);
      return;
    }
    const t0 = performance.now();
    this.frames++;
    for (const w of this.watches) if (this.frames % w.every === 0) this.scan(w);
    if (this.batches.size === 0 && this.followers.size === 0) return;
    camera.updateMatrixWorld();
    _vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const cam = camera as unknown as { coordinateSystem?: number; reversedDepth?: boolean };
    (_frustum.setFromProjectionMatrix as (m: THREE.Matrix4, cs?: number, rev?: boolean) => THREE.Frustum)(_vp, cam.coordinateSystem ?? THREE.WebGLCoordinateSystem, !!cam.reversedDepth);
    _camPos.setFromMatrixPosition(camera.matrixWorld);
    const lift = this.sceneLift();
    const stop = cullOn(lift);
    for (const f of this.followers) f.view(_frustum, _camPos);
    stop();
    let vpH = 720;
    if (typeof this.renderer.getDrawingBufferSize === 'function') {
      this.renderer.getDrawingBufferSize(_drawSize);
      if (_drawSize.y > 0) vpH = _drawSize.y;
    }
    const focalY = cameraFocalY(camera, vpH) / Math.max(0.5, this.lodBias);
    const s = this.stats;
    s.batches = s.instances = s.drawn = s.culled = s.trianglesCulled = s.lodSwapped = s.lodTrianglesSaved = s.uploads = 0;
    for (const e of this.batches.values()) {
      const { mesh } = e, b = this.batchOf(mesh, e);
      if (!b) continue;
      b.ready = false;
      if (!visibleInScene(mesh)) continue;
      if (b.update(_frustum, false, _camPos.x, _camPos.y, _camPos.z, focalY, this.lodEnabled, lift)) s.uploads++;
      const n = Math.min(mesh.count, b.cap);
      s.batches++;
      s.instances += n;
      s.drawn += b.n;
      s.culled += n - b.n;
      s.lodSwapped += b.lodSwapped;
      s.lodTrianglesSaved += b.lodTrianglesSaved;
      s.trianglesCulled += (n - b.n) * b.trianglesPer + b.lodTrianglesSaved;
    }
    this.camera = camera;
    this.active = true;
    s.cpuMs = performance.now() - t0;
  }

  /** The frame is drawn: from here every camera draws the originals again. */
  end(): void {
    this.active = false;
  }

  /** Make the twins {@link prewarm} needs, one batch a step: each simplifies its mesh for the distance. */
  *twinSteps(): Steps<void> {
    for (const w of this.watches) this.scan(w);
    for (const [mesh, e] of [...this.batches]) {
      if (e.batch || e.failed || !this.batches.has(mesh)) continue;
      this.batchOf(mesh, e);
      yield `instances for the distance: ${mesh.name || 'unnamed'}`;
    }
  }

  /** Prewarm hook: twins drawable and drawn alongside the originals until the returned undo runs. */
  prewarm(): () => void {
    const undo: (() => void)[] = [];
    for (const w of this.watches) this.scan(w);
    for (const [mesh, e] of this.batches) {
      const b = this.batchOf(mesh, e);
      if (b) { b.sync(); undo.push(b.forceDrawable()); }
    }
    this.prewarming = true;
    this.active = false;
    return () => {
      this.prewarming = false;
      for (const u of undo) u();
    };
  }

  dispose(): void {
    this.watches.length = 0;
    this.followers.clear();
    for (const mesh of [...this.batches.keys()]) this.unregister(mesh);
    this.active = false;
  }
}

interface Watch {
  root: THREE.Object3D;
  filter: (m: THREE.InstancedMesh) => boolean | InstanceCullOptions;
  depth: number;
  every: number;
}

/** The mesh and all its parents visible (a hidden batch costs no test). */
function visibleInScene(o: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}

