/**
 * GPU occlusion culling for instanced batches (two-phase Hi-Z, WebGPU only). 6.16.0; pooled, whole-batch and
 * per-instance bounds in 7.1.0.
 *
 *   const occlusion = new OcclusionCuller(renderer);
 *   occlusion.register(treesLod0, { pad: 1.2 });                       // any THREE.InstancedMesh, written as usual
 *   occlusion.register(grassChunk, { whole: true, pad: 0.6 });          // all of it or none: one box, no per-instance work
 *   occlusion.register(terrain.mesh, { instanceBounds: terrain.occlusionBounds }); // shader-placed: the game's boxes
 *   buildPost(…, { …deps, occlusion })  /  pipeline.setDeps({ …, occlusion })   + setting `occlusion: true`
 *
 * How a frame goes (the post chain calls the two hooks around its depth pre-pass, `post.ts`):
 *  1. `beginDepthPass(camera)`: a compute pass writes, per batch, the instances that were visible last frame and are
 *     inside the frustum now into a compacted list (instance matrices and every per-instance attribute) plus the
 *     instance count of an indirect draw. The depth pre-pass draws those.
 *  2. `endDepthPass(depth)`: a max-depth pyramid (farthest linear depth per texel, `MaxDepthPyramid`) is built from
 *     that depth, then every instance inside the frustum is tested against it with its bounding box; the visible ones
 *     go into the list the main pass draws, and become next frame's step-1 set.
 * The pyramid only holds geometry that really is in the frame, at its current place, seen from the current camera,
 * so a box behind it is hidden this frame: nothing pops. A newly visible instance is drawn by the main pass in the
 * same frame; it is only missing from that frame's pre-pass depth (AO / SSR there, for one frame).
 *
 * Batches are culled in pools (7.1, backlog item 9): one set of source, visibility and indirect-argument buffers for
 * all of them, so the decision kernel, the previous-matrix copy and the counter read-back run once a frame for the
 * pool, and the gather kernels once per per-instance layout, not once per batch. Each twin draws its slice of its
 * layout's output buffers through the indirect draw's `firstInstance`, which needs `indirect-first-instance`; on a
 * device without it every batch is a pool of its own (6.16's dispatches).
 *
 * Each registered batch gets a twin (a child mesh: same material, geometry attributes shared, per-instance data
 * GPU-compacted, indirect draw) that only the culled camera draws. Every other render keeps drawing the original,
 * whole batch: shadow maps (the twin casts none), reflections, probes, mirrors, top-down views, other cameras. That
 * split is a render-object function on the renderer (`setRenderObjectFunction`). A `whole` batch's twin draws the
 * original's own instance data with an instance count of all or none.
 *
 * WebGL 2: off (`supported` false, `register` does nothing). three's WebGL 2 backend has no compute shaders, storage
 * buffers or indirect draws; a CPU path would need a depth read-back (a GPU stall) or hand-placed occluder boxes per
 * game, and the measured win where scenes are light (docs/OCCLUSION_STUDY.md) doesn't pay for either.
 */
import * as THREE from 'three/webgpu';
import {
  Fn, If, atomicAdd, ceil, clamp, float, floor, instanceIndex, int, ivec2, log2, mat4, max, min,
  perspectiveDepthToViewZ, select, storage, textureLoad, textureStore, uint, uniform, uvec2, vec3, vec4,
} from 'three/tsl';

/** TSL node graphs here mix many node types; typed loosely, checked by building them. */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any
/** min / max / clamp on int nodes (three's TSL types only declare the float forms). */
const imin = min as N, imax = max as N, iclamp = clamp as N;

type Role = 'orig' | 'twin' | 'ghost';
const roles = new WeakMap<THREE.Object3D, Role>();
/** Whether `o` is a batch the occlusion culler manages, or one of its twins (6.17: the view culler leaves those alone). */
export function occlusionRole(o: THREE.Object3D): Role | undefined {
  return roles.get(o);
}

/** Farthest-depth pyramid levels (mip 0 = half resolution). 8 levels: a box up to ~256 px across is tested. */
const MAX_LEVELS = 8;

/** Max linear view depth (metres, positive) pyramid from a depth texture, in compute: r32float storage textures. */
export class MaxDepthPyramid {
  readonly levels: THREE.StorageTexture[] = [];
  readonly sizes: [number, number][] = [];
  /** Mip-0 size in texels (half the depth texture). */
  readonly size0 = uniform(new THREE.Vector2(1, 1));
  readonly near = uniform(0.1);
  readonly far = uniform(1000);
  private kernels: N[] = [];
  private depth: THREE.Texture | null = null;
  private srcW = 0;
  private srcH = 0;
  /** Bumped whenever the levels are recreated (kernels sampling them must be rebuilt). */
  generation = 0;

  /** (Re)build the levels and kernels when the depth texture or its size changed. */
  ensure(depth: THREE.Texture, w: number, h: number): void {
    if (depth === this.depth && w === this.srcW && h === this.srcH) return;
    this.dispose();
    this.generation++;
    this.depth = depth;
    this.srcW = w;
    this.srcH = h;
    let lw = w, lh = h;
    for (let l = 0; l < MAX_LEVELS; l++) {
      lw = Math.max(1, Math.ceil(lw / 2));
      lh = Math.max(1, Math.ceil(lh / 2));
      const t = new THREE.StorageTexture(lw, lh);
      t.type = THREE.FloatType;
      t.format = THREE.RedFormat;
      t.minFilter = t.magFilter = THREE.NearestFilter;
      t.generateMipmaps = false;
      t.name = `occlusion Hi-Z ${l}`;
      this.levels.push(t);
      this.sizes.push([lw, lh]);
      if (lw === 1 && lh === 1) break;
    }
    this.size0.value.set(this.sizes[0][0], this.sizes[0][1]);
    for (let l = 0; l < this.levels.length; l++) {
      const [cw, ch] = this.sizes[l];
      const [pw, ph] = l === 0 ? [w, h] : this.sizes[l - 1];
      const src: N = l === 0 ? depth : this.levels[l - 1];
      const dst = this.levels[l];
      const first = l === 0;
      this.kernels.push(Fn(() => {
        const i = instanceIndex;
        const x = int(i.mod(uint(cw))).toVar();
        const y = int(i.div(uint(cw))).toVar();
        const m = float(0).toVar();
        for (let dy = 0; dy < 2; dy++) {
          for (let dx = 0; dx < 2; dx++) {
            const px = imin(x.mul(2).add(dx), int(pw - 1));
            const py = imin(y.mul(2).add(dy), int(ph - 1));
            const v = textureLoad(src, ivec2(px, py)).x.toVar();
            const z = first
              ? select(v.greaterThanEqual(1), this.far, perspectiveDepthToViewZ(v, this.near, this.far).negate())
              : v;
            m.assign(max(m, z));
          }
        }
        textureStore(dst, uvec2(uint(x), uint(y)), vec4(m, 0, 0, 0)).toWriteOnly();
      })().compute(cw * ch));
      void ch;
    }
  }

  get computeNodes(): N[] { return this.kernels; }

  /** TSL: farthest depth over texels [x0..x1]×[y0..y1] (≤ 2 a side) of `level`; `level` is a JS-unrolled If chain. */
  farthest(level: N, x0: N, y0: N, x1: N, y1: N): N {
    const res = float(1e30).toVar(); // too big a rectangle (past the last level): never hidden
    for (let l = 0; l < this.levels.length; l++) {
      If(level.equal(l), () => {
        const [lw, lh] = this.sizes[l];
        const ax = imin(x0.div(1 << l), int(lw - 1)).toVar(), bx = imin(x1.div(1 << l), int(lw - 1)).toVar();
        const ay = imin(y0.div(1 << l), int(lh - 1)).toVar(), by = imin(y1.div(1 << l), int(lh - 1)).toVar();
        If(bx.sub(ax).lessThanEqual(1).and(by.sub(ay).lessThanEqual(1)), () => {
          const t = this.levels[l];
          const a = textureLoad(t, ivec2(ax, ay)).x;
          const b = textureLoad(t, ivec2(bx, ay)).x;
          const c = textureLoad(t, ivec2(ax, by)).x;
          const d = textureLoad(t, ivec2(bx, by)).x;
          res.assign(max(max(a, b), max(c, d)));
        });
      });
    }
    return res;
  }

  get levelCount(): number { return this.levels.length; }

  dispose(): void {
    for (const t of this.levels) t.dispose();
    this.levels.length = 0;
    this.sizes.length = 0;
    this.kernels = [];
    this.depth = null;
  }
}

export interface OcclusionBatchOptions {
  /** Metres added round each box (vertex wind sway, skinning). Default 0.05, +0.5 when the material moves vertices. */
  pad?: number;
  /**
   * Cull the batch as one unit: all its instances are drawn, or none. Its box holds every instance (recomputed when
   * `instanceMatrix` changes). No per-instance work: for dense batches of small instances, such as a grass chunk.
   * A plain (non-instanced) mesh is always culled whole.
   */
  whole?: boolean;
  /**
   * Per-instance bounds for a batch whose vertex shader places the geometry (terrain tiles): 6 floats an instance
   * (min x, y, z, max x, y, z) in the mesh's local space, used in place of the geometry's box × the instance matrix.
   * Write it with the instances and set `needsUpdate`. At least `count` entries must be valid each frame.
   */
  instanceBounds?: THREE.BufferAttribute;
}

/** Live counters (read back from the GPU every ~half second). */
export interface OcclusionStats {
  batches: number;
  /** Instances submitted by the game (sum of the batches' `count`). */
  instances: number;
  frustumCulled: number;
  occlusionCulled: number;
  drawn: number;
  /** Batches drawing nothing because everything was outside the view / hidden. */
  drawsFrustumCulled: number;
  drawsOcclusionCulled: number;
  /** Triangles of the instances drawn by the culled camera, and those removed by occlusion. */
  trianglesDrawn: number;
  trianglesOccluded: number;
  /** 7.1: compute dispatches the culler issued last frame (pyramid levels included), and its pools. */
  dispatches: number;
  pools: number;
}

/** How a batch's slots are bounded and drawn. */
const enum Mode { Instances = 0, Whole = 1, InstanceBounds = 2 }

/** uint32s per batch in a pool's args buffer: twin args [0..4], ghost args [5..9], counters [10] off-screen, [11] hidden, [12] drawn. */
const ARGS = 16;
/** vec4s per batch in a pool's meta buffer: view-projection × world (4), box min + count, box max + mode, slot offset. */
const META = 7;
/** A slot's info word: batch index << 20 | index of the instance in its batch. */
const LOCAL_BITS = 20;
const LOCAL_MASK = (1 << LOCAL_BITS) - 1;
const MAX_BATCHES_PER_POOL = 4095;

interface Extra { name: string; size: number }

/** A registered mesh as one pool sees it. */
class Slot {
  readonly instanced: boolean;
  readonly mode: Mode;
  readonly cap: number;
  /** Slot range in the pool (Whole: one slot). */
  offset = 0;
  /** Index in the pool's per-batch buffers. */
  index = 0;
  group: Group | null = null;
  twin!: THREE.Mesh;
  ghost!: THREE.Mesh;
  readonly box = new THREE.Box3();
  /** For the stale check: the arrays and attributes the pool was built against. */
  readonly matArray: ArrayLike<number> | null;
  readonly attrNames: string;
  readonly attrRefs: THREE.BufferAttribute[];
  readonly colorRef: THREE.BufferAttribute | null;
  readonly boundsRef: THREE.BufferAttribute | null;
  readonly extras: Extra[] = [];
  readonly signature: string;
  matVersion = -1;
  boundsVersion = -1;
  readonly extraVersions: number[] = [];
  colorVersion = -1;
  private wholeBoxVersion = -1;

  constructor(readonly mesh: THREE.Mesh, readonly pad: number, opts: OcclusionBatchOptions) {
    const g = mesh.geometry;
    this.instanced = (mesh as THREE.InstancedMesh).isInstancedMesh === true;
    const im = this.instanced ? (mesh as THREE.InstancedMesh) : null;
    this.mode = !im || opts.whole ? Mode.Whole : opts.instanceBounds ? Mode.InstanceBounds : Mode.Instances;
    this.cap = this.mode === Mode.Whole ? 1 : im!.instanceMatrix.count;
    this.matArray = im ? im.instanceMatrix.array : null;
    this.attrNames = Object.keys(g.attributes).join(',');
    this.attrRefs = Object.values(g.attributes) as THREE.BufferAttribute[];
    this.colorRef = im?.instanceColor ?? null;
    this.boundsRef = this.mode === Mode.InstanceBounds ? opts.instanceBounds! : null;
    if (!g.boundingBox) g.computeBoundingBox();
    this.box.copy(g.boundingBox!).expandByScalar(pad);
    if (this.mode !== Mode.Whole) {
      for (const [name, a] of Object.entries(g.attributes)) {
        if ((a as THREE.InstancedBufferAttribute).isInstancedBufferAttribute) this.extras.push({ name, size: (a as THREE.BufferAttribute).itemSize });
      }
    }
    // Batches that can share gather kernels and output buffers: the same per-instance attributes and colours.
    this.signature = this.mode === Mode.Whole ? 'whole' : `${this.extras.map((e) => `${e.name}:${e.size}`).join(',')}|${this.colorRef ? 'c' : ''}`;
  }

  /** Whether the pool can take this batch at all (float, non-interleaved per-instance data; a slot index that fits). */
  get usable(): boolean {
    const g = this.mesh.geometry;
    if (this.cap > LOCAL_MASK + 1) return false;
    if (this.mode === Mode.Whole) return true;
    for (const e of this.extras) {
      const a = g.attributes[e.name] as THREE.BufferAttribute & { isInterleavedBufferAttribute?: boolean };
      if (!(a.array instanceof Float32Array) || a.isInterleavedBufferAttribute) return false;
    }
    if (this.colorRef && !(this.colorRef.array instanceof Float32Array)) return false;
    if (this.boundsRef && (!(this.boundsRef.array instanceof Float32Array) || this.boundsRef.itemSize !== 6 || this.boundsRef.count < this.cap)) return false;
    return true;
  }

  /** The game replaced the batch's arrays or attributes: its pool must be rebuilt. */
  get stale(): boolean {
    const g = this.mesh.geometry;
    const im = this.instanced ? (this.mesh as THREE.InstancedMesh) : null;
    if (im && im.instanceMatrix.array !== this.matArray) return true;
    if (Object.keys(g.attributes).join(',') !== this.attrNames) return true;
    const attrs = Object.values(g.attributes);
    for (let i = 0; i < attrs.length; i++) if (attrs[i] !== this.attrRefs[i]) return true;
    return (im?.instanceColor ?? null) !== this.colorRef;
  }

  /** Whole: the box round every instance (mesh-local), recomputed when the instances move. */
  updateWholeBox(): void {
    if (this.mode !== Mode.Whole || !this.instanced) return;
    const im = this.mesh as THREE.InstancedMesh;
    if (im.instanceMatrix.version === this.wholeBoxVersion) return;
    this.wholeBoxVersion = im.instanceMatrix.version;
    const g = im.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    const local = g.boundingBox!;
    const m = new THREE.Matrix4();
    const b = new THREE.Box3();
    this.box.makeEmpty();
    for (let i = 0; i < im.instanceMatrix.count; i++) {
      im.getMatrixAt(i, m);
      this.box.union(b.copy(local).applyMatrix4(m));
    }
    this.box.expandByScalar(this.pad);
  }

  /** Instances the game submits this frame. */
  get count(): number {
    return this.instanced ? Math.min((this.mesh as THREE.InstancedMesh).count, (this.mesh as THREE.InstancedMesh).instanceMatrix.count) : 1;
  }

  /**
   * Detach the twin and the ghost. Their geometries are not disposed: three's geometry dispose destroys the GPU
   * buffers of every attribute the geometry (and its render object) holds, and a twin holds the original's index,
   * positions and, when whole, its instance data, which the original keeps drawing (shadows, other cameras). The
   * pool's own buffers go with the garbage collector once nothing references them.
   */
  dispose(): void {
    this.mesh.remove(this.twin, this.ghost);
    roles.delete(this.twin);
    roles.delete(this.ghost);
  }
}

function indexCount(g: THREE.BufferGeometry): number {
  const elems = g.index ? g.index.count : g.attributes.position.count;
  const first = Math.max(0, g.drawRange.start);
  return Math.max(0, Math.min(elems - first, g.drawRange.count));
}

/** Compacted batches with the same per-instance layout: one set of output buffers and gather kernels. */
class Group {
  readonly slots: Slot[] = [];
  base = 0;
  cap = 0;
  outMat!: THREE.StorageInstancedBufferAttribute;
  outPrev!: THREE.StorageInstancedBufferAttribute;
  outColor: THREE.StorageInstancedBufferAttribute | null = null;
  readonly outExtras = new Map<string, THREE.StorageInstancedBufferAttribute>();
  readonly srcExtras = new Map<string, THREE.StorageBufferAttribute>();
  srcColor: THREE.StorageBufferAttribute | null = null;
  gathers: N[] = [];
  constructor(readonly extras: Extra[], readonly color: boolean) {}
}

/**
 * Batches culled together: shared source, visibility and argument buffers, so the decision, the previous-matrix copy
 * and the counter read-back run once for the pool, and the gathers once per per-instance layout (7.1, backlog item 9).
 * A twin draws its part of its group's output with an indirect `firstInstance` offset (`indirect-first-instance`);
 * without that feature every batch gets a pool of its own, which is 6.16's layout.
 */
class Pool {
  readonly slots: Slot[];
  readonly groups: Group[] = [];
  readonly capTotal: number;
  readonly args: THREE.IndirectStorageBufferAttribute;
  private readonly argsArr: Uint32Array;
  private readonly meta: THREE.StorageBufferAttribute;
  private readonly metaArr: Float32Array;
  private readonly srcMat: THREE.StorageBufferAttribute;
  private readonly ibox: THREE.StorageBufferAttribute | null = null;
  readonly preNodes: N[];
  private readonly mainTail: N[];
  private readonly ghostGather: N;
  private main: N = null;
  private mainGen = -1;
  private readonly makeMain: () => N;
  private readonly tmp = new THREE.Matrix4();

  constructor(slots: Slot[], pyramid: MaxDepthPyramid, debug: N, ghostMat: THREE.Material) {
    this.slots = slots;
    // Slots: each group's batches contiguous, then the whole batches (one slot each).
    const byKey = new Map<string, Group>();
    for (const s of slots) {
      if (s.mode === Mode.Whole) continue;
      let gr = byKey.get(s.signature);
      if (!gr) { gr = new Group(s.extras, !!s.colorRef); byKey.set(s.signature, gr); this.groups.push(gr); }
      gr.slots.push(s);
      s.group = gr;
    }
    let off = 0;
    for (const gr of this.groups) {
      gr.base = off;
      for (const s of gr.slots) { s.offset = off; off += s.cap; }
      gr.cap = off - gr.base;
    }
    for (const s of slots) if (s.mode === Mode.Whole) { s.offset = off; off += 1; }
    const cap = this.capTotal = Math.max(1, off);
    slots.forEach((s, i) => { s.index = i; });

    // ---- buffers --------------------------------------------------------------------------------------------------
    const srcArr = new Float32Array(cap * 16);
    for (let i = 0; i < cap; i++) srcArr.set(IDENTITY, i * 16); // Whole / plain slots: identity, never rewritten
    this.srcMat = new THREE.StorageBufferAttribute(srcArr, 4);
    const prev = new THREE.StorageBufferAttribute(new Float32Array(srcArr), 4);
    const lastVis = new THREE.StorageBufferAttribute(new Uint32Array(cap).fill(1), 1);
    // [0, cap): the compacted index lists (batch b's at its slot offset); [cap, 2 cap): each slot's info word.
    const visSlotArr = new Uint32Array(cap * 2);
    for (const s of slots) for (let l = 0; l < s.cap; l++) visSlotArr[cap + s.offset + l] = (s.index << LOCAL_BITS) | l;
    const visSlot = new THREE.StorageBufferAttribute(visSlotArr, 1);
    const ghostIdxAttr = new THREE.StorageBufferAttribute(new Uint32Array(cap), 1);
    const ghostOut = new THREE.StorageInstancedBufferAttribute(new Float32Array(cap * 16), 16);
    (ghostOut as unknown as { clone(): unknown }).clone = () => ghostOut;
    this.argsArr = new Uint32Array(slots.length * ARGS);
    this.args = new THREE.IndirectStorageBufferAttribute(this.argsArr, 1);
    this.metaArr = new Float32Array(slots.length * META * 4);
    this.meta = new THREE.StorageBufferAttribute(this.metaArr, 4);
    if (slots.some((s) => s.mode === Mode.InstanceBounds)) this.ibox = new THREE.StorageBufferAttribute(new Float32Array(cap * 8), 4);
    for (const gr of this.groups) {
      gr.outMat = new THREE.StorageInstancedBufferAttribute(new Float32Array(gr.cap * 16), 16);
      gr.outPrev = new THREE.StorageInstancedBufferAttribute(new Float32Array(gr.cap * 16), 16);
      // three's motion vectors read an instanced mesh's previous matrices from `instanceMatrix.clone()` (made once)
      // and copy the CPU array into it each frame; the outputs' CPU arrays never change (their version stays put, so
      // that copy is never uploaded) and the gathers write the right previous matrices into the clone.
      const outPrev = gr.outPrev;
      (gr.outMat as unknown as { clone(): unknown }).clone = () => outPrev;
      for (const e of gr.extras) {
        gr.outExtras.set(e.name, new THREE.StorageInstancedBufferAttribute(new Float32Array(gr.cap * e.size), e.size));
        gr.srcExtras.set(e.name, new THREE.StorageBufferAttribute(new Float32Array(gr.cap * e.size), 1));
      }
      if (gr.color) {
        // three reads storage instance colours as array<vec3<f32>> (16-byte stride): 4 floats an instance.
        gr.outColor = new THREE.StorageInstancedBufferAttribute(new Float32Array(gr.cap * 4), 4);
        gr.srcColor = new THREE.StorageBufferAttribute(new Float32Array(gr.cap * 3), 1);
      }
    }

    // ---- twins and ghosts -----------------------------------------------------------------------------------------
    for (const s of slots) this.buildTwin(s, ghostMat, ghostOut);

    // ---- kernels --------------------------------------------------------------------------------------------------
    // Each kernel binds at most 8 storage buffers (WebGPU's guaranteed minimum).
    const srcM = storage(this.srcMat, 'vec4', cap * 4).toReadOnly();
    const prevM = storage(prev, 'vec4', cap * 4);
    const lastV = storage(lastVis, 'uint', cap);
    const argsA = storage(this.args, 'uint', slots.length * ARGS).toAtomic();
    const argsR = storage(this.args, 'uint', slots.length * ARGS).toReadOnly();
    const vs = storage(visSlot, 'uint', cap * 2);
    const vsR = storage(visSlot, 'uint', cap * 2).toReadOnly();
    const ghostIdx = storage(ghostIdxAttr, 'uint', cap);
    const metaR = storage(this.meta, 'vec4', slots.length * META).toReadOnly();
    const iboxR = this.ibox ? storage(this.ibox, 'vec4', cap * 2).toReadOnly() : null;
    const CAP = uint(cap);

    /** Slot `s`'s batch, its index in it, and the batch's meta rows. */
    const slotOf = (s: N, src: N) => {
      const info = src.element(CAP.add(s)).toVar();
      const b = info.shiftRight(uint(LOCAL_BITS)).toVar();
      const local = info.bitAnd(uint(LOCAL_MASK)).toVar();
      const mb = b.mul(uint(META)).toVar();
      return { b, local, mb };
    };

    /** The 8 box corners through VP·World(·instance): frustum counts, near crossing, screen rectangle, nearest depth. */
    const project = (i: N, mb: N, mode: N, lo: N, hi: N) => {
      const VPW = mat4(metaR.element(mb), metaR.element(mb.add(1)), metaR.element(mb.add(2)), metaR.element(mb.add(3)));
      const inst = mode.equal(float(Mode.Instances));
      const col = (k: number) => select(inst, srcM.element(i.mul(4).add(k)), vec4(k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0, k === 3 ? 1 : 0));
      const PM = VPW.mul(mat4(col(0), col(1), col(2), col(3))).toVar();
      const outs = [0, 0, 0, 0, 0].map(() => float(0).toVar()); // left, right, bottom, top, far
      const cross = float(0).toVar();
      const minX = float(1e9).toVar(), maxX = float(-1e9).toVar(), minY = float(1e9).toVar(), maxY = float(-1e9).toVar();
      const zNear = float(1e30).toVar();
      for (let k = 0; k < 8; k++) {
        const p = vec3(k & 1 ? hi.x : lo.x, k & 2 ? hi.y : lo.y, k & 4 ? hi.z : lo.z);
        const c = PM.mul(vec4(p, 1)).toVar();
        outs[0].addAssign(select(c.x.lessThan(c.w.negate()), float(1), float(0)));
        outs[1].addAssign(select(c.x.greaterThan(c.w), float(1), float(0)));
        outs[2].addAssign(select(c.y.lessThan(c.w.negate()), float(1), float(0)));
        outs[3].addAssign(select(c.y.greaterThan(c.w), float(1), float(0)));
        outs[4].addAssign(select(c.z.greaterThan(c.w), float(1), float(0)));
        cross.addAssign(select(c.w.lessThan(1e-4).or(c.z.lessThan(0)), float(1), float(0)));
        const w = max(c.w, float(1e-4));
        const nx = c.x.div(w), ny = c.y.div(w);
        minX.assign(min(minX, nx)); maxX.assign(max(maxX, nx));
        minY.assign(min(minY, ny)); maxY.assign(max(maxY, ny));
        zNear.assign(min(zNear, c.w));
      }
      const inFrustum = outs[0].lessThan(8).and(outs[1].lessThan(8)).and(outs[2].lessThan(8)).and(outs[3].lessThan(8)).and(outs[4].lessThan(8));
      return { inFrustum, cross, minX, maxX, minY, maxY, zNear };
    };

    /** Per-slot decision shared by both steps: which batch, whether the slot is live, its box, its projection. */
    const decide = (body: (d: { i: N; b: N; mb: N; whole: N; count: N; offset: N; pr: ReturnType<typeof project> }) => void) => Fn(() => {
      const i = instanceIndex;
      If(i.lessThan(CAP), () => {
        const { b, local, mb } = slotOf(i, vs);
        const m4 = metaR.element(mb.add(4)).toVar();
        const m5 = metaR.element(mb.add(5)).toVar();
        const count = uint(m4.w).toVar();
        const mode = m5.w.toVar();
        const whole = mode.equal(float(Mode.Whole)).toVar();
        const live = select(whole, count.greaterThan(uint(0)), local.lessThan(count));
        If(live, () => {
          const lo = vec3(m4.xyz).toVar(), hi = vec3(m5.xyz).toVar();
          if (iboxR) {
            If(mode.equal(float(Mode.InstanceBounds)), () => {
              lo.assign(iboxR.element(i.mul(2)).xyz);
              hi.assign(iboxR.element(i.mul(2).add(1)).xyz);
            });
          }
          const offset = uint(metaR.element(mb.add(6)).x).toVar();
          body({ i, b, mb, whole, count, offset, pr: project(i, mb, mode, lo, hi) });
        });
      });
    })().compute(cap);

    // Step 1 (before the depth pre-pass): last frame's visible set, frustum-checked now. (The counters are reset by
    // uploading the CPU copy of the args buffer, whose counters stay 0: no reset dispatch.)
    const decidePre = decide(({ i, b, whole, count, offset, pr }) => {
      If(pr.inFrustum.and(lastV.element(i).equal(uint(1))), () => {
        If(whole, () => {
          atomicAdd(argsA.element(b.mul(ARGS).add(1)), count);
        }).Else(() => {
          vs.element(offset.add(atomicAdd(argsA.element(b.mul(ARGS).add(1)), uint(1)))).assign(i);
        });
      });
    });

    // Gathers: per group, copy the listed instances' data into the group's outputs (three attributes per kernel).
    type Job = { src: N; out: N; size: number; color?: boolean; local: boolean };
    for (const gr of this.groups) {
      const gc = gr.cap;
      const jobs: Job[] = [
        { src: srcM, out: storage(gr.outMat, 'vec4', gc * 4), size: 4, local: false },
        { src: storage(prev, 'vec4', cap * 4).toReadOnly(), out: storage(gr.outPrev, 'vec4', gc * 4), size: 4, local: false },
        ...gr.extras.map((e) => ({ src: storage(gr.srcExtras.get(e.name)!, 'float', gc * e.size).toReadOnly(), out: storage(gr.outExtras.get(e.name)!, 'float', gc * e.size), size: e.size, local: true })),
      ];
      if (gr.outColor && gr.srcColor) jobs.push({ src: storage(gr.srcColor, 'float', gc * 3).toReadOnly(), out: storage(gr.outColor, 'vec4', gc), size: 3, color: true, local: true });
      const base = uint(gr.base);
      for (let j0 = 0; j0 < jobs.length; j0 += 3) {
        const part = jobs.slice(j0, j0 + 3);
        gr.gathers.push(Fn(() => {
          const j = instanceIndex;
          If(j.lessThan(uint(gc)), () => {
            const s = base.add(j).toVar();
            const { b, local } = slotOf(s, vsR);
            If(local.lessThan(argsR.element(b.mul(ARGS).add(1))), () => {
              const i = vsR.element(s).toVar(); // the pool slot to copy
              const il = i.sub(base).toVar(); // its index in the group's own source arrays
              for (const job of part) {
                const k = job.local ? il : i;
                if (job.color) {
                  job.out.element(j).assign(vec4(job.src.element(k.mul(3)), job.src.element(k.mul(3).add(1)), job.src.element(k.mul(3).add(2)), 0));
                } else {
                  for (let c = 0; c < job.size; c++) job.out.element(j.mul(job.size).add(c)).assign(job.src.element(k.mul(job.size).add(c)));
                }
              }
            });
          });
        })().compute(gc));
      }
    }
    const gathers = this.groups.flatMap((gr) => gr.gathers);
    this.preNodes = [decidePre, ...gathers];

    const outG = storage(ghostOut, 'vec4', cap * 4);
    this.ghostGather = Fn(() => {
      const j = instanceIndex;
      If(j.lessThan(CAP), () => {
        const { b, local, mb } = slotOf(j, vsR);
        If(metaR.element(mb.add(5)).w.notEqual(float(Mode.Whole)).and(local.lessThan(argsR.element(b.mul(ARGS).add(6)))), () => {
          const i = ghostIdx.element(j).toVar();
          for (let k = 0; k < 4; k++) outG.element(j.mul(4).add(k)).assign(srcM.element(i.mul(4).add(k)));
        });
      });
    })().compute(cap);
    // Keep this frame's matrices for next frame's motion vectors (after the gathers read last frame's).
    const keepPrev = Fn(() => {
      const i = instanceIndex;
      If(i.lessThan(CAP), () => {
        for (let k = 0; k < 4; k++) prevM.element(i.mul(4).add(k)).assign(srcM.element(i.mul(4).add(k)));
      });
    })().compute(cap);
    // A pool of whole batches only has no gathers: nothing reads the previous matrices.
    this.mainTail = this.groups.length ? [...gathers, keepPrev] : [];

    // Step 2 (after the pre-pass and the pyramid): every live slot in the frustum against the pyramid.
    this.makeMain = () => decide(({ i, b, whole, count, offset, pr }) => {
      // A variable before the branches: an inline `select` is emitted in the first branch that uses it and read,
      // unassigned, by the others (the drawn counter stayed 0).
      const n = select(whole, count, uint(1)).toVar();
      If(pr.inFrustum.not(), () => {
        lastV.element(i).assign(uint(0));
        atomicAdd(argsA.element(b.mul(ARGS).add(10)), n);
      }).Else(() => {
        const hidden = float(0).toVar();
        If(pr.cross.equal(0), () => {
          const s0 = pyramid.size0;
          // Screen rectangle in mip-0 texels, one texel wider each side (TAA jitter, rounding).
          const u0 = clamp(pr.minX.mul(0.5).add(0.5), 0, 1), u1 = clamp(pr.maxX.mul(0.5).add(0.5), 0, 1);
          const v0 = clamp(float(0.5).sub(pr.maxY.mul(0.5)), 0, 1), v1 = clamp(float(0.5).sub(pr.minY.mul(0.5)), 0, 1);
          const x0 = imax(int(floor(u0.mul(s0.x))).sub(1), int(0)).toVar();
          const x1 = imin(int(floor(u1.mul(s0.x))).add(1), int(s0.x).sub(1)).toVar();
          const y0 = imax(int(floor(v0.mul(s0.y))).sub(1), int(0)).toVar();
          const y1 = imin(int(floor(v1.mul(s0.y))).add(1), int(s0.y).sub(1)).toVar();
          const span = imax(x1.sub(x0), y1.sub(y0)).add(1);
          const level = iclamp(int(ceil(log2(float(span)))), int(0), int(pyramid.levelCount - 1)).toVar();
          const far = pyramid.farthest(level, x0, y0, x1, y1);
          // Hidden: the box's nearest point is behind the farthest depth under it (2 cm + 0.2% margin).
          hidden.assign(select(pr.zNear.greaterThan(far.add(max(float(0.02), far.mul(0.002)))), float(1), float(0)));
        });
        If(hidden.greaterThan(0.5), () => {
          lastV.element(i).assign(uint(0));
          atomicAdd(argsA.element(b.mul(ARGS).add(11)), n);
          If(debug.greaterThan(0.5), () => {
            If(whole, () => {
              atomicAdd(argsA.element(b.mul(ARGS).add(6)), count);
            }).Else(() => {
              ghostIdx.element(offset.add(atomicAdd(argsA.element(b.mul(ARGS).add(6)), uint(1)))).assign(i);
            });
          });
        }).Else(() => {
          lastV.element(i).assign(uint(1));
          atomicAdd(argsA.element(b.mul(ARGS).add(12)), n);
          If(whole, () => {
            atomicAdd(argsA.element(b.mul(ARGS).add(1)), count);
          }).Else(() => {
            vs.element(offset.add(atomicAdd(argsA.element(b.mul(ARGS).add(1)), uint(1)))).assign(i);
          });
        });
      });
    });
  }

  /** The twin (drawn by the culled camera) and the debug ghost of one batch, reading the pool's buffers. */
  private buildTwin(s: Slot, ghostMat: THREE.Material, ghostOut: THREE.StorageInstancedBufferAttribute): void {
    const m = s.mesh;
    const g = m.geometry;
    const twinGeo = new THREE.BufferGeometry();
    const ghostGeo = new THREE.BufferGeometry();
    if (g.index) { twinGeo.setIndex(g.index); ghostGeo.setIndex(g.index); }
    const gr = s.group;
    for (const [name, a] of Object.entries(g.attributes)) {
      const attr = a as THREE.BufferAttribute;
      const out = gr?.outExtras.get(name);
      twinGeo.setAttribute(name, out ?? attr);
      if (name === 'position') ghostGeo.setAttribute(name, attr);
    }
    for (const grp of g.groups) twinGeo.addGroup(grp.start, grp.count, grp.materialIndex);
    twinGeo.boundingBox = g.boundingBox;
    twinGeo.boundingSphere = g.boundingSphere;
    twinGeo.setIndirect(this.args, s.index * ARGS * 4);
    ghostGeo.setIndirect(this.args, (s.index * ARGS + 5) * 4);
    this.writeStaticArgs(s, g);

    let twin: THREE.Mesh, ghost: THREE.Mesh;
    if (s.instanced) {
      const im = m as THREE.InstancedMesh;
      const t = new THREE.InstancedMesh(twinGeo, m.material, 1);
      const gh = new THREE.InstancedMesh(ghostGeo, ghostMat, 1);
      if (gr) {
        t.instanceMatrix = gr.outMat;
        if (gr.outColor) t.instanceColor = gr.outColor as unknown as THREE.InstancedBufferAttribute;
        gh.instanceMatrix = ghostOut;
      } else {
        // Whole: the twin draws the batch's own instance data, all of it or none.
        t.instanceMatrix = im.instanceMatrix;
        if (im.instanceColor) t.instanceColor = im.instanceColor;
        gh.instanceMatrix = im.instanceMatrix;
      }
      t.count = Math.max(1, im.count);
      gh.count = 1;
      twin = t;
      ghost = gh;
    } else {
      twin = new THREE.Mesh(twinGeo, m.material);
      ghost = new THREE.Mesh(ghostGeo, ghostMat);
    }
    twin.name = `${m.name || 'batch'} (occlusion culled)`;
    ghost.name = `${m.name || 'batch'} (occluded, debug)`;
    ghost.renderOrder = 1e6;
    for (const o of [twin, ghost]) {
      o.frustumCulled = false;
      o.castShadow = false;
      o.matrixAutoUpdate = false;
      o.raycast = () => {}; // its CPU instance data is empty: never pick it
    }
    s.twin = twin;
    s.ghost = ghost;
    roles.set(m, 'orig');
    roles.set(twin, 'twin');
    roles.set(ghost, 'ghost');
    m.add(twin, ghost);
  }

  /** Index counts and first-instance offsets of a batch's twin and ghost (the counters stay 0 in this CPU copy). */
  private writeStaticArgs(s: Slot, g: THREE.BufferGeometry): void {
    const n = indexCount(g);
    const first = Math.max(0, g.drawRange.start);
    const a = this.argsArr;
    const o = s.index * ARGS;
    // Indexed: count, instances, first index, base vertex, first instance. Non-indexed: count, instances, first
    // vertex, first instance.
    const twinFirst = s.group ? s.offset - s.group.base : 0;
    const ghostFirst = s.group ? s.offset : 0;
    a.fill(0, o, o + ARGS);
    if (g.index) {
      a.set([n, 0, first, 0, twinFirst], o);
      a.set([n, 0, first, 0, ghostFirst], o + 5);
    } else {
      a.set([n, 0, first, twinFirst], o);
      a.set([n, 0, first, ghostFirst], o + 5);
    }
  }

  get stale(): boolean {
    return this.slots.some((s) => s.stale);
  }

  /** Before step 1: uploads (only what changed), per-batch uniforms, twin state, counters reset. */
  sync(viewProj: THREE.Matrix4): void {
    const src = this.srcMat;
    const srcArr = src.array as Float32Array;
    const meta = this.metaArr;
    for (const s of this.slots) {
      const m = s.mesh;
      const g = m.geometry;
      const im = s.instanced ? (m as THREE.InstancedMesh) : null;
      // A whole batch may swap its index buffer (grass near / far blades): follow it without a rebuild.
      if (g.index !== s.twin.geometry.index) {
        if (g.index) { s.twin.geometry.setIndex(g.index); s.ghost.geometry.setIndex(g.index); }
        this.writeStaticArgs(s, g);
      }
      if (im && s.mode !== Mode.Whole && im.instanceMatrix.version !== s.matVersion) {
        s.matVersion = im.instanceMatrix.version;
        srcArr.set((im.instanceMatrix.array as Float32Array).subarray(0, s.cap * 16), s.offset * 16);
        src.addUpdateRange(s.offset * 16, s.cap * 16);
        src.needsUpdate = true;
      }
      const gr = s.group;
      if (gr) {
        s.extras.forEach((e, k) => {
          const a = g.attributes[e.name] as THREE.BufferAttribute;
          if (a.version === s.extraVersions[k]) return;
          s.extraVersions[k] = a.version;
          const dst = gr.srcExtras.get(e.name)!;
          const at = (s.offset - gr.base) * e.size;
          (dst.array as Float32Array).set((a.array as Float32Array).subarray(0, s.cap * e.size), at);
          dst.addUpdateRange(at, s.cap * e.size);
          dst.needsUpdate = true;
        });
        if (s.colorRef && gr.srcColor && s.colorRef.version !== s.colorVersion) {
          s.colorVersion = s.colorRef.version;
          const at = (s.offset - gr.base) * 3;
          (gr.srcColor.array as Float32Array).set((s.colorRef.array as Float32Array).subarray(0, s.cap * 3), at);
          gr.srcColor.addUpdateRange(at, s.cap * 3);
          gr.srcColor.needsUpdate = true;
        }
      }
      if (s.boundsRef && this.ibox && s.boundsRef.version !== s.boundsVersion) {
        s.boundsVersion = s.boundsRef.version;
        const bArr = s.boundsRef.array as Float32Array, dArr = this.ibox.array as Float32Array;
        const p = s.pad;
        for (let k = 0; k < s.cap; k++) {
          const d = (s.offset + k) * 8, b = k * 6;
          dArr[d] = bArr[b] - p; dArr[d + 1] = bArr[b + 1] - p; dArr[d + 2] = bArr[b + 2] - p;
          dArr[d + 4] = bArr[b + 3] + p; dArr[d + 5] = bArr[b + 4] + p; dArr[d + 6] = bArr[b + 5] + p;
        }
        this.ibox.addUpdateRange(s.offset * 8, s.cap * 8);
        this.ibox.needsUpdate = true;
      }
      s.updateWholeBox();
      m.updateWorldMatrix(true, false);
      const mo = s.index * META * 4;
      this.tmp.multiplyMatrices(viewProj, m.matrixWorld);
      meta.set(this.tmp.elements, mo);
      meta[mo + 16] = s.box.min.x; meta[mo + 17] = s.box.min.y; meta[mo + 18] = s.box.min.z; meta[mo + 19] = s.count;
      meta[mo + 20] = s.box.max.x; meta[mo + 21] = s.box.max.y; meta[mo + 22] = s.box.max.z; meta[mo + 23] = s.mode;
      meta[mo + 24] = s.offset;
      const t = s.twin;
      t.material = m.material;
      t.layers.mask = m.layers.mask;
      t.receiveShadow = m.receiveShadow;
      t.castShadow = false;
      t.renderOrder = m.renderOrder;
      s.ghost.layers.mask = m.layers.mask;
      s.ghost.castShadow = false;
    }
    this.meta.needsUpdate = true;
    this.resetCounters();
  }

  /** Step 2's kernels (the decision kernel is built against the pyramid's current levels). */
  mainNodes(pyramid: MaxDepthPyramid, debug: boolean): N[] {
    if (this.mainGen !== pyramid.generation) { this.main = this.makeMain(); this.mainGen = pyramid.generation; }
    this.resetCounters();
    return debug && this.groups.length ? [this.main, this.ghostGather, ...this.mainTail] : [this.main, ...this.mainTail];
  }

  /** Zero the instance counts and counters: re-upload the args buffer (its CPU copy keeps them at 0). */
  resetCounters(): void {
    this.args.needsUpdate = true;
  }

  dispose(): void {
    for (const s of this.slots) s.dispose();
  }
}

const IDENTITY = new THREE.Matrix4().elements;

export class OcclusionCuller {
  /** WebGPU only (see the file comment). */
  readonly supported: boolean;
  /** Set by the post chain: culling runs this frame (setting on, a depth pre-pass, a perspective camera). */
  active = false;
  /** Show the occluded instances (translucent, through walls). */
  debug = false;
  readonly stats: OcclusionStats = { batches: 0, instances: 0, frustumCulled: 0, occlusionCulled: 0, drawn: 0, drawsFrustumCulled: 0, drawsOcclusionCulled: 0, trianglesDrawn: 0, trianglesOccluded: 0, dispatches: 0, pools: 0 };
  private readonly batches = new Map<THREE.Mesh, OcclusionBatchOptions>();
  private pools: Pool[] = [];
  private dirty = true;
  private readonly pyramid = new MaxDepthPyramid();
  private readonly uDebug = uniform(0);
  private readonly ghostMat: THREE.MeshBasicNodeMaterial;
  private camera: THREE.Camera | null = null;
  /** The culled camera's step 1 ran this frame (its main pass may draw the twins). */
  private viewReady = false;
  private inDepthPass = false;
  private frame = 0;
  private reading = false;
  private dispatchCount = 0;
  private readonly vp = new THREE.Matrix4();

  constructor(private readonly renderer: THREE.WebGPURenderer) {
    const b = renderer.backend as unknown as { isWebGPUBackend?: boolean };
    const r = renderer as unknown as { reversedDepthBuffer?: boolean; logarithmicDepthBuffer?: boolean };
    this.supported = !!b.isWebGPUBackend && !r.reversedDepthBuffer && !r.logarithmicDepthBuffer;
    this.ghostMat = new THREE.MeshBasicNodeMaterial({ color: 0xff2d6f, transparent: true, opacity: 0.5, depthTest: false, depthWrite: false });
    this.ghostMat.name = 'occlusion debug ghost';
    if (!this.supported) return;
    const prev = renderer.getRenderObjectFunction() as N;
    renderer.setRenderObjectFunction(((object: THREE.Object3D, scene: N, camera: THREE.Camera, geometry: N, material: N, group: N, lightsNode: N, clippingContext: N, passId: N) => {
      const role = roles.get(object);
      if (role) {
        const culled = this.viewReady && this.active && camera === this.camera;
        if (role === 'orig' ? culled : !culled) return;
        if (role === 'ghost' && (!this.debug || this.inDepthPass)) return;
      }
      if (prev) prev(object, scene, camera, geometry, material, group, lightsNode, clippingContext, passId);
      else renderer.renderObject(object as N, scene, camera, geometry, material, group, lightsNode, clippingContext, passId);
    }) as N);
  }

  /**
   * Whether batches share one pool (and so one set of decision dispatches): the device draws indirect with a first
   * instance (`indirect-first-instance`, most desktop GPUs). Otherwise every batch is a pool of its own.
   */
  get merged(): boolean {
    const dev = (this.renderer.backend as unknown as { device?: { features?: { has(f: string): boolean } } }).device;
    return !!dev?.features?.has('indirect-first-instance');
  }

  /**
   * Cull an instanced batch (or a plain mesh) for the culled camera. Its CPU data stays the game's: write
   * `instanceMatrix` / `count` as usual. Its bounds must hold every vertex after the vertex shader: the geometry's
   * box padded by `pad` per instance, one box round the whole batch (`whole`), or boxes the game writes
   * (`instanceBounds`, for shader-placed geometry such as terrain tiles). Skinned and morphing meshes are skipped.
   * Registering or unregistering rebuilds the culler's kernels on the next culled frame: register at load time.
   */
  register(mesh: THREE.Mesh, opts: OcclusionBatchOptions = {}): void {
    if (!this.supported || this.batches.has(mesh)) return;
    if (Array.isArray(mesh.material) || (mesh as unknown as { isSkinnedMesh?: boolean }).isSkinnedMesh) return;
    if (Object.keys(mesh.geometry.morphAttributes ?? {}).length || (mesh as unknown as { isBatchedMesh?: boolean }).isBatchedMesh) return;
    this.batches.set(mesh, opts);
    this.dirty = true;
  }

  unregister(mesh: THREE.Mesh): void {
    if (!this.batches.has(mesh)) return;
    this.batches.delete(mesh);
    this.dirty = true;
    this.rebuild();
  }

  /** Throw the pools away and build them again from the registered batches. */
  private rebuild(): void {
    for (const p of this.pools) p.dispose();
    for (const mesh of this.batches.keys()) roles.delete(mesh);
    this.pools = [];
    this.dirty = false;
    const slots: Slot[] = [];
    for (const [mesh, opts] of this.batches) {
      const mat = mesh.material as THREE.Material & { positionNode?: unknown };
      const s = new Slot(mesh, opts.pad ?? (0.05 + (mat.positionNode ? 0.5 : 0)), opts);
      if (s.usable) slots.push(s);
    }
    if (!slots.length) return;
    const merged = this.merged;
    const sets: Slot[][] = [];
    if (merged) for (let i = 0; i < slots.length; i += MAX_BATCHES_PER_POOL) sets.push(slots.slice(i, i + MAX_BATCHES_PER_POOL));
    else for (const s of slots) sets.push([s]);
    for (const set of sets) this.pools.push(new Pool(set, this.pyramid, this.uDebug, this.ghostMat));
  }

  /** Step 1: call just before the culled camera's depth pre-pass. */
  beginDepthPass(camera: THREE.Camera): void {
    this.viewReady = false;
    if (!this.supported || !this.active || !(camera as THREE.PerspectiveCamera).isPerspectiveCamera) return;
    this.camera = camera;
    this.uDebug.value = this.debug ? 1 : 0;
    camera.updateMatrixWorld();
    this.vp.copy(camera.matrixWorld).invert().premultiply(camera.projectionMatrix);
    if (this.dirty || this.pools.some((p) => p.stale)) this.rebuild();
    const nodes: N[] = [];
    for (const p of this.pools) {
      p.sync(this.vp);
      nodes.push(...p.preNodes);
    }
    this.dispatchCount = nodes.length;
    if (nodes.length) this.renderer.compute(nodes);
    this.viewReady = true;
    this.inDepthPass = true;
  }

  /** Step 2: call right after the depth pre-pass with its depth texture. */
  endDepthPass(depth: THREE.Texture | null | undefined): void {
    this.inDepthPass = false;
    if (!this.viewReady || !depth) return;
    const img = depth.image as { width: number; height: number };
    const cam = this.camera as THREE.PerspectiveCamera;
    this.pyramid.ensure(depth, img.width, img.height);
    this.pyramid.near.value = cam.near;
    this.pyramid.far.value = cam.far;
    const nodes: N[] = [...this.pyramid.computeNodes];
    for (const p of this.pools) nodes.push(...p.mainNodes(this.pyramid, this.debug));
    this.dispatchCount += nodes.length;
    this.stats.dispatches = this.dispatchCount;
    this.stats.pools = this.pools.length;
    this.renderer.compute(nodes);
    if (++this.frame % 30 === 0) void this.readStats();
  }

  private async readStats(): Promise<void> {
    if (this.reading) return;
    this.reading = true;
    try {
      const s: OcclusionStats = { batches: 0, instances: 0, frustumCulled: 0, occlusionCulled: 0, drawn: 0, drawsFrustumCulled: 0, drawsOcclusionCulled: 0, trianglesDrawn: 0, trianglesOccluded: 0, dispatches: this.stats.dispatches, pools: this.pools.length };
      // All pools' buffers at once: one wait, not one per pool (a device without indirect-first-instance has a pool
      // per batch).
      const pools = [...this.pools];
      const bufs = await Promise.all(pools.map((p) => this.renderer.getArrayBufferAsync(p.args)));
      for (let pi = 0; pi < pools.length; pi++) {
        const p = pools[pi];
        const buf = new Uint32Array(bufs[pi]);
        for (const b of p.slots) {
          const o = b.index * ARGS;
          const fr = buf[o + 10] ?? 0, oc = buf[o + 11] ?? 0, dr = buf[o + 12] ?? 0;
          s.batches++;
          s.instances += fr + oc + dr;
          s.frustumCulled += fr;
          s.occlusionCulled += oc;
          s.drawn += dr;
          const tris = indexCount(b.twin.geometry) / 3; // follows a whole batch's index swaps
          s.trianglesDrawn += dr * tris;
          s.trianglesOccluded += oc * tris;
          // three counts an indirect draw's triangles from the object's CPU `count`: keep it at the last read-back
          // figure so the draw stats stay honest (≥ 1: three skips objects with count 0).
          if (b.instanced) {
            (b.twin as THREE.InstancedMesh).count = Math.max(1, dr);
            (b.ghost as THREE.InstancedMesh).count = Math.max(1, oc);
          }
          if (dr === 0 && oc > 0) s.drawsOcclusionCulled++;
          else if (dr === 0 && fr > 0) s.drawsFrustumCulled++;
        }
      }
      Object.assign(this.stats, s);
    } catch { /* device lost / disposed: keep the last figures */ } finally {
      this.reading = false;
    }
  }

  dispose(): void {
    for (const p of this.pools) p.dispose();
    for (const mesh of this.batches.keys()) roles.delete(mesh);
    this.pools = [];
    this.batches.clear();
    this.pyramid.dispose();
    this.ghostMat.dispose();
    this.active = false;
  }
}
