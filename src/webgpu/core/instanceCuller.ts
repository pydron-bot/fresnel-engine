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
import { occlusionRole } from './occlusion';

/** TypedArray constructors three's attributes use. */
type Arr = Float32Array | Uint32Array | Int32Array | Uint16Array | Int16Array | Uint8Array | Int8Array;
type ArrCtor = { new (n: number): Arr };

export interface InstanceCullOptions {
  /**
   * Metres added to each instance's bounding sphere (vertex animation, a wheel's steer). Default 0.25. A batch whose
   * shader moves vertices far (wind on tall trees) needs more.
   */
  pad?: number;
}

/** Last frame's counters (cheap: kept every frame). */
export interface InstanceCullStats {
  batches: number;
  /** Instances the game submitted (sum of the batches' `count`). */
  instances: number;
  drawn: number;
  culled: number;
  /** Triangles the camera pass no longer draws. */
  trianglesCulled: number;
  /** Batches whose visible set or data changed (a copy and an upload). */
  uploads: number;
  /** CPU ms of {@link InstanceCuller.begin}. */
  cpuMs: number;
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

class CullBatch {
  readonly twin: THREE.InstancedMesh;
  readonly cap: number;
  readonly trianglesPer: number;
  ok = true;
  /** Visible instance indices this frame (`n` of them), and last frame's. */
  private idx: Uint32Array;
  private lastIdx: Uint32Array;
  n = 0;
  private lastN = -1;
  /** World bounding spheres (x, y, z, r) of the first `sphCount` instances, valid for `sphKey`. */
  private readonly sph: Float32Array;
  private sphCount = -1;
  private sphVersion = -1;
  private readonly sphWorld = new THREE.Matrix4().set(NaN, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
  private readonly local = new THREE.Sphere();
  private readonly streams: Stream[] = [];
  private readonly matSrc: THREE.InstancedBufferAttribute;
  private readonly twinMat: THREE.InstancedBufferAttribute;
  private readonly prevMat: THREE.InstancedBufferAttribute;
  /** The source matrices as last frame drew them (each instance's own previous matrix). */
  private readonly lastSrc: Float32Array;
  private lastSrcVersion = -1;
  /** A change last frame: refresh once more so the previous matrices settle (see `update`). */
  private settle = true;
  /** The geometry's attributes the twin was built from. */
  private readonly attrs = new Map<string, unknown>();
  private readonly colorSrc: THREE.InstancedBufferAttribute | null;
  /** Whether the twin's data matches this frame (drawn instead of the original only then). */
  ready = false;

  constructor(readonly mesh: THREE.InstancedMesh, readonly pad: number) {
    const g = mesh.geometry;
    const im = mesh.instanceMatrix;
    this.matSrc = im;
    this.cap = im.count;
    const cap = this.cap;
    for (const [k, a] of Object.entries(g.attributes)) this.attrs.set(k, a);
    this.colorSrc = mesh.instanceColor;
    const idx = g.index;
    const elems = idx ? idx.count : g.attributes.position.count;
    const first = Math.max(0, g.drawRange.start);
    this.trianglesPer = Math.max(0, Math.min(elems - first, g.drawRange.count)) / 3;
    if (!g.boundingSphere) g.computeBoundingSphere();
    this.local.copy(g.boundingSphere!);
    this.local.radius += pad;
    this.sph = new Float32Array(cap * 4);
    this.idx = new Uint32Array(cap);
    this.lastIdx = new Uint32Array(cap);
    this.lastSrc = new Float32Array(cap * 16);

    const twinGeo = new THREE.BufferGeometry();
    if (idx) twinGeo.setIndex(idx);
    const interleaved = new Map<THREE.InterleavedBuffer, THREE.InstancedInterleavedBuffer>();
    for (const [name, a] of Object.entries(g.attributes)) {
      const ia = a as THREE.InterleavedBufferAttribute;
      if (ia.isInterleavedBufferAttribute) {
        const data = ia.data as THREE.InstancedInterleavedBuffer & { isInstancedInterleavedBuffer?: boolean };
        if (!data.isInstancedInterleavedBuffer) { twinGeo.setAttribute(name, ia); continue; }
        if (data.meshPerAttribute !== 1 || data.count < cap) { this.ok = false; continue; }
        let out = interleaved.get(data);
        if (!out) {
          out = new THREE.InstancedInterleavedBuffer(new (data.array.constructor as ArrCtor)(cap * data.stride) as Float32Array, data.stride, 1);
          out.setUsage(THREE.DynamicDrawUsage);
          interleaved.set(data, out);
          this.streams.push({ src: data.array as Arr, dst: out.array as Arr, stride: data.stride, srcOwner: data, dstOwner: out, seen: -1 });
        }
        twinGeo.setAttribute(name, new THREE.InterleavedBufferAttribute(out, ia.itemSize, ia.offset, ia.normalized));
        continue;
      }
      const attr = a as THREE.InstancedBufferAttribute;
      if (attr.isInstancedBufferAttribute) {
        if (attr.meshPerAttribute !== 1 || attr.count < cap) { this.ok = false; continue; }
        const out = new THREE.InstancedBufferAttribute(new (attr.array.constructor as ArrCtor)(cap * attr.itemSize), attr.itemSize, attr.normalized);
        out.setUsage(THREE.DynamicDrawUsage);
        twinGeo.setAttribute(name, out);
        this.streams.push({ src: attr.array as Arr, dst: out.array as Arr, stride: attr.itemSize, srcOwner: attr, dstOwner: out, seen: -1 });
      } else {
        twinGeo.setAttribute(name, a as THREE.BufferAttribute);
      }
    }
    for (const gr of g.groups) twinGeo.addGroup(gr.start, gr.count, gr.materialIndex);
    twinGeo.setDrawRange(g.drawRange.start, g.drawRange.count);
    twinGeo.boundingBox = g.boundingBox;
    twinGeo.boundingSphere = g.boundingSphere;

    const twin = new THREE.InstancedMesh(twinGeo, mesh.material, cap);
    this.twinMat = new THREE.InstancedBufferAttribute(new Float32Array(cap * 16), 16);
    this.twinMat.setUsage(THREE.DynamicDrawUsage);
    twin.instanceMatrix = this.twinMat;
    this.streams.push({ src: im.array as Arr, dst: this.twinMat.array as Arr, stride: 16, srcOwner: im, dstOwner: this.twinMat, seen: -1 });
    if (this.colorSrc) {
      const c = this.colorSrc;
      const out = new THREE.InstancedBufferAttribute(new (c.array.constructor as ArrCtor)(cap * c.itemSize), c.itemSize);
      out.setUsage(THREE.DynamicDrawUsage);
      twin.instanceColor = out;
      this.streams.push({ src: c.array as Arr, dst: out.array as Arr, stride: c.itemSize, srcOwner: c, dstOwner: out, seen: -1 });
    }
    // three's motion vectors read an instanced mesh's previous matrices from `instanceMatrix.clone()` (made once,
    // then overwritten with the drawn matrices after each draw): hand it this buffer, which `update` fills with each
    // visible instance's own previous matrix before the frame draws.
    this.prevMat = new THREE.InstancedBufferAttribute(new Float32Array(cap * 16), 16);
    this.prevMat.setUsage(THREE.DynamicDrawUsage);
    (this.twinMat as unknown as { clone(): unknown }).clone = () => this.prevMat;

    twin.name = `${mesh.name || 'batch'} (view culled)`;
    twin.frustumCulled = false;
    twin.castShadow = false;
    twin.matrixAutoUpdate = false;
    twin.raycast = () => {}; // the twin's data is a per-frame copy: pick the original
    twin.count = 1; // drawn by the prewarm until the first culled frame (three skips count 0)
    twin.onBeforeRender = (...a) => mesh.onBeforeRender(...a);
    twin.onAfterRender = (...a) => mesh.onAfterRender(...a);
    this.twin = twin;
    mesh.add(twin);
  }

  /** The game replaced an attribute, an array or the instance colours: the twin must be rebuilt. */
  get stale(): boolean {
    const m = this.mesh;
    if (m.instanceMatrix !== this.matSrc || m.instanceColor !== this.colorSrc) return true;
    const attrs = m.geometry.attributes;
    const names = this.attrs;
    let count = 0;
    for (const k in attrs) { count++; if (attrs[k] !== names.get(k)) return true; }
    return count !== names.size || this.streams.some((st) => (st.srcOwner as unknown as { array: Arr }).array !== st.src);
  }

  /** The frame's test and, when something changed, the copy. Returns whether it uploaded. */
  update(frustum: THREE.Frustum, prewarming: boolean): boolean {
    const m = this.mesh;
    const n = Math.min(m.count, this.cap);
    // Its own transform now, its parents' as the last frame left them (walking every batch's parents was 40% of the
    // cost); batches are rarely moved, their instances are.
    m.updateWorldMatrix(false, false);
    const mw = m.matrixWorld;
    // Spheres: only when the instances or the batch moved.
    const mv = this.matSrc.version;
    if (mv !== this.sphVersion || n !== this.sphCount || !mw.equals(this.sphWorld)) {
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
        // Local centre through the instance, then the batch.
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
      }
    }
    // The test (planes inlined: Frustum.intersectsSphere per instance allocates nothing but costs a call each).
    const pl = frustum.planes;
    const p0 = pl[0], p1 = pl[1], p2 = pl[2], p3 = pl[3], p4 = pl[4], p5 = pl[5];
    const s = this.sph;
    const idx = this.idx;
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
    this.n = k;
    // Copy only when the visible set or the game's data changed, or changed last frame (the previous matrices then
    // still differ from the current ones and must be written once more).
    let changed = k !== this.lastN;
    for (const st of this.streams) if (st.srcOwner.version !== st.seen) changed = true;
    if (!changed) {
      const last = this.lastIdx;
      for (let j = 0; j < k; j++) if (idx[j] !== last[j]) { changed = true; break; }
    }
    const t = this.twin;
    this.sync();
    this.ready = true;
    if (!changed && !this.settle) {
      t.visible = k > 0 || prewarming;
      return false;
    }
    this.settle = changed;
    for (const st of this.streams) {
      st.seen = st.srcOwner.version;
      const { src, dst, stride } = st;
      if (stride === 16) {
        for (let j = 0; j < k; j++) {
          const a = idx[j] * 16, b = j * 16;
          for (let c = 0; c < 16; c++) dst[b + c] = src[a + c];
        }
      } else {
        for (let j = 0; j < k; j++) {
          const a = idx[j] * stride, b = j * stride;
          for (let c = 0; c < stride; c++) dst[b + c] = src[a + c];
        }
      }
      const o = st.dstOwner;
      o.clearUpdateRanges();
      o.addUpdateRange(0, Math.max(1, k) * stride);
      o.needsUpdate = true;
    }
    // Each visible instance's previous matrix: last frame's source matrix of the same instance.
    const prev = this.prevMat.array as Float32Array;
    const last = this.lastSrc;
    for (let j = 0; j < k; j++) {
      const a = idx[j] * 16, b = j * 16;
      for (let c = 0; c < 16; c++) prev[b + c] = last[a + c];
    }
    if (mv !== this.lastSrcVersion) {
      this.lastSrcVersion = mv;
      last.set((this.matSrc.array as Float32Array).subarray(0, n * 16));
    }
    // three's after-draw copy sets the previous buffer's version to the matrices' version: keep them in step, so
    // whichever path three draws it through (uniform buffer, interleaved attribute) uploads this frame's values.
    this.prevMat.clearUpdateRanges();
    this.prevMat.addUpdateRange(0, Math.max(1, k) * 16);
    this.prevMat.version = this.twinMat.version;
    // Swap the index lists (last frame's becomes this frame's scratch).
    const tmp = this.lastIdx;
    this.lastIdx = this.idx;
    this.idx = tmp;
    this.lastN = k;
    t.count = Math.max(1, k);
    t.visible = k > 0 || prewarming;
    return true;
  }

  /** The twin follows the original's draw state. */
  sync(): void {
    const m = this.mesh, t = this.twin;
    t.material = m.material;
    t.layers.mask = m.layers.mask;
    t.receiveShadow = m.receiveShadow;
    t.castShadow = false;
    t.renderOrder = m.renderOrder;
  }

  /** For the prewarm: the twin drawable (≥ 1 instance), whatever this frame culled. */
  forceDrawable(): () => void {
    const t = this.twin;
    const v = t.visible, c = t.count;
    t.visible = true;
    t.count = Math.max(1, c);
    return () => { t.visible = v; t.count = c; };
  }

  dispose(): void {
    this.mesh.remove(this.twin);
    this.twin.geometry.dispose();
  }
}

export class InstanceCuller {
  /** Off: every batch is drawn whole (an A/B switch; the twins stay built). */
  enabled = true;
  readonly stats: InstanceCullStats = { batches: 0, instances: 0, drawn: 0, culled: 0, trianglesCulled: 0, uploads: 0, cpuMs: 0 };
  private readonly batches = new Map<THREE.InstancedMesh, { batch: CullBatch | null; opts: InstanceCullOptions; failed: boolean; watch: Watch | null }>();
  private readonly watches: Watch[] = [];
  private frames = 0;
  private readonly roles = new WeakMap<THREE.Object3D, { role: Role; batch: () => CullBatch | null }>();
  private camera: THREE.Camera | null = null;
  /** Inside a frame `begin` culled for `camera`. */
  private active = false;
  /** A prewarm is recording: draw the twins too (their pipelines compile then, not mid-game). */
  private prewarming = false;

  constructor(private readonly renderer: THREE.WebGPURenderer) {
    type F = (...a: unknown[]) => void;
    const prev = renderer.getRenderObjectFunction() as F | null;
    renderer.setRenderObjectFunction(((object: THREE.Object3D, scene: unknown, camera: THREE.Camera, ...rest: unknown[]) => {
      const r = this.roles.get(object);
      if (r && !this.prewarming) {
        const b = r.batch();
        const culled = this.active && camera === this.camera && !!b?.ready;
        if (r.role === 'orig' ? culled : !culled) return;
      }
      if (prev) prev(object, scene, camera, ...rest);
      else (renderer.renderObject as unknown as F)(object, scene, camera, ...rest);
    }) as never);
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
    const entry = { batch: null as CullBatch | null, opts, failed: false, watch: null as Watch | null };
    this.batches.set(mesh, entry);
    this.roles.set(mesh, { role: 'orig', batch: () => entry.batch });
    return true;
  }

  unregister(mesh: THREE.InstancedMesh): void {
    const e = this.batches.get(mesh);
    if (!e) return;
    if (e.batch) { this.roles.delete(e.batch.twin); e.batch.dispose(); }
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

  /** Registered batches (for tools and tests). */
  get registered(): THREE.InstancedMesh[] {
    return [...this.batches.keys()];
  }

  /** The batch's twin, (re)built when missing or stale; null when it can't be culled. */
  private batchOf(mesh: THREE.InstancedMesh, e: { batch: CullBatch | null; opts: InstanceCullOptions; failed: boolean }): CullBatch | null {
    if (e.batch?.stale) { this.roles.delete(e.batch.twin); e.batch.dispose(); e.batch = null; e.failed = false; }
    if (e.batch || e.failed) return e.batch;
    const b = new CullBatch(mesh, e.opts.pad ?? 0.25);
    if (!b.ok) { b.dispose(); e.failed = true; return null; }
    this.roles.set(b.twin, { role: 'twin', batch: () => b });
    e.batch = b;
    return b;
  }

  /**
   * Cull for `camera`: call once a frame after the game has written its batches and placed the camera, right before
   * the frame renders (`GamePipeline` does). Until {@link end}, that camera draws the twins.
   */
  begin(camera: THREE.Camera): void {
    this.active = false;
    if (!this.enabled || this.prewarming) return;
    const t0 = performance.now();
    this.frames++;
    for (const w of this.watches) if (this.frames % w.every === 0) this.scan(w);
    if (this.batches.size === 0) return;
    camera.updateMatrixWorld();
    _vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const cam = camera as unknown as { coordinateSystem?: number; reversedDepth?: boolean };
    (_frustum.setFromProjectionMatrix as (m: THREE.Matrix4, cs?: number, rev?: boolean) => THREE.Frustum)(_vp, cam.coordinateSystem ?? THREE.WebGLCoordinateSystem, !!cam.reversedDepth);
    const s = this.stats;
    s.batches = s.instances = s.drawn = s.culled = s.trianglesCulled = s.uploads = 0;
    for (const [mesh, e] of this.batches) {
      const b = this.batchOf(mesh, e);
      if (!b) continue;
      b.ready = false;
      if (!visibleInScene(mesh)) continue;
      if (b.update(_frustum, false)) s.uploads++;
      const n = Math.min(mesh.count, b.cap);
      s.batches++;
      s.instances += n;
      s.drawn += b.n;
      s.culled += n - b.n;
      s.trianglesCulled += (n - b.n) * b.trianglesPer;
    }
    this.camera = camera;
    this.active = true;
    s.cpuMs = performance.now() - t0;
  }

  /** The frame is drawn: from here every camera draws the originals again. */
  end(): void {
    this.active = false;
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

