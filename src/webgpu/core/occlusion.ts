/**
 * GPU occlusion culling for instanced batches (two-phase Hi-Z, WebGPU only). 6.16.0.
 *
 *   const occlusion = new OcclusionCuller(renderer);
 *   occlusion.register(treesLod0, { pad: 1.2 });          // any THREE.InstancedMesh the game keeps writing as usual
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
 * Each registered batch gets a twin (a child InstancedMesh: same material, geometry attributes shared, per-instance
 * data GPU-compacted, indirect draw) that only the culled camera draws. Every other render keeps drawing the original,
 * whole batch: shadow maps (the twin casts none), reflections, probes, mirrors, top-down views, other cameras. That
 * split is a render-object function on the renderer (`setRenderObjectFunction`).
 *
 * WebGL 2: off (`supported` false, `register` does nothing). three's WebGL 2 backend has no compute shaders, storage
 * buffers or indirect draws; a CPU path would need a depth read-back (a GPU stall) or hand-placed occluder boxes per
 * game, and the measured win where scenes are light (docs/OCCLUSION_STUDY.md) doesn't pay for either.
 */
import * as THREE from 'three/webgpu';
import {
  Fn, If, atomicAdd, ceil, clamp, float, floor, instanceIndex, int, ivec2, log2, mat4, max, min,
  perspectiveDepthToViewZ, select, storage, texture, textureLoad, textureStore, uint, uniform, uvec2, vec3, vec4,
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
  /** Metres added round each instance's box (vertex wind sway, skinning). Default 0.05, +0.5 when the material moves vertices. */
  pad?: number;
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
}

interface ExtraAttr { name: string; src: THREE.BufferAttribute; gpuSrc: THREE.StorageBufferAttribute; out: THREE.StorageInstancedBufferAttribute; size: number; version: number }

class Batch {
  readonly twin: THREE.InstancedMesh;
  readonly ghost: THREE.InstancedMesh;
  readonly cap: number;
  readonly srcArray: ArrayLike<number>;
  readonly trianglesPer: number;
  /** Step 1's kernels: reset, frustum ∩ last frame's visible set, gathers. */
  readonly preNodes: N[];
  private readonly mainTail: N[];
  private readonly ghostGather: N;
  private main: N = null;
  private mainGen = -1;
  private readonly makeMain: () => N;
  /** The args-and-counters buffer (read back for the live counters: [10] off-screen, [11] hidden, [12] drawn). */
  readonly stats: THREE.IndirectStorageBufferAttribute;
  ok = true;
  private readonly gpuMat: THREE.StorageBufferAttribute;
  private readonly prevSrc: THREE.StorageBufferAttribute;
  private readonly extras: ExtraAttr[] = [];
  private readonly color: { src: THREE.InstancedBufferAttribute; gpuSrc: THREE.StorageBufferAttribute; version: number } | null = null;
  private matVersion = -1;
  readonly uVPW = uniform(new THREE.Matrix4());
  readonly uCount = uniform(0, 'uint');
  readonly uBoxMin = uniform(new THREE.Vector3());
  readonly uBoxMax = uniform(new THREE.Vector3());
  private readonly box = new THREE.Box3();
  private readonly attrNames: string;

  /** A plain mesh is a batch of one instance with an identity matrix (its own transform is the twin's parent's). */
  private readonly instanced: boolean;
  private readonly im: THREE.InstancedBufferAttribute;

  constructor(readonly mesh: THREE.Mesh, readonly pad: number, pyramid: MaxDepthPyramid, debug: N, ghostMat: THREE.Material) {
    const g = mesh.geometry;
    this.instanced = (mesh as THREE.InstancedMesh).isInstancedMesh === true;
    const im = this.instanced ? (mesh as THREE.InstancedMesh).instanceMatrix : new THREE.InstancedBufferAttribute(new Float32Array(new THREE.Matrix4().elements), 16);
    this.im = im;
    this.cap = im.count;
    this.srcArray = im.array;
    this.attrNames = Object.keys(g.attributes).join(',');
    const cap = this.cap;
    const idx = g.index;
    const range = g.drawRange;
    const elems = idx ? idx.count : g.attributes.position.count;
    const first = Math.max(0, range.start);
    const n = Math.max(0, Math.min(elems - first, range.count));
    this.trianglesPer = n / 3;
    if (!g.boundingBox) g.computeBoundingBox();
    this.box.copy(g.boundingBox!).expandByScalar(pad);

    // GPU copies of the source data (share the game's arrays: uploaded when their version changes).
    this.gpuMat = new THREE.StorageBufferAttribute(im.array as Float32Array, 4);
    this.prevSrc = new THREE.StorageBufferAttribute(new Float32Array(im.array as Float32Array), 4);
    const outMat = new THREE.StorageInstancedBufferAttribute(new Float32Array(cap * 16), 16);
    const outPrev = new THREE.StorageInstancedBufferAttribute(new Float32Array(cap * 16), 16);
    const ghostMatAttr = new THREE.StorageInstancedBufferAttribute(new Float32Array(cap * 16), 16);
    // three's motion vectors read an instanced mesh's previous matrices from `instanceMatrix.clone()` (made once) and
    // copy the CPU array into it each frame; the twin's arrays never change on the CPU (version stays put, so that copy
    // is never uploaded) and the cull writes the right previous matrices into the clone.
    (outMat as unknown as { clone(): unknown }).clone = () => outPrev;
    (ghostMatAttr as unknown as { clone(): unknown }).clone = () => ghostMatAttr;

    const twinGeo = new THREE.BufferGeometry();
    const ghostGeo = new THREE.BufferGeometry();
    if (idx) { twinGeo.setIndex(idx); ghostGeo.setIndex(idx); }
    for (const [name, a] of Object.entries(g.attributes)) {
      const attr = a as THREE.BufferAttribute;
      if ((attr as THREE.InstancedBufferAttribute).isInstancedBufferAttribute) {
        if (!(attr.array instanceof Float32Array) || (attr as unknown as { isInterleavedBufferAttribute?: boolean }).isInterleavedBufferAttribute) { this.ok = false; continue; }
        const size = attr.itemSize;
        const out = new THREE.StorageInstancedBufferAttribute(new Float32Array(cap * size), size);
        twinGeo.setAttribute(name, out);
        this.extras.push({ name, src: attr, gpuSrc: new THREE.StorageBufferAttribute(attr.array, 1), out, size, version: -1 });
      } else {
        twinGeo.setAttribute(name, attr);
        if (name === 'position') ghostGeo.setAttribute(name, attr);
      }
    }
    for (const gr of g.groups) twinGeo.addGroup(gr.start, gr.count, gr.materialIndex);
    twinGeo.boundingBox = g.boundingBox;
    twinGeo.boundingSphere = g.boundingSphere;
    // One small buffer: the twin's indirect args [0..4], the debug ghost's [5..9] (indexed: count, instances, first
    // index, base vertex, first instance; non-indexed: count, instances, first vertex, first instance), then the
    // counters [10] outside the view, [11] hidden, [12] drawn. (Few buffers per kernel: WebGPU guarantees 8.)
    const argsArr = new Uint32Array(16);
    argsArr.set([n, 0, first, 0, 0], 0);
    argsArr.set([n, 0, first, 0, 0], 5);
    const args = new THREE.IndirectStorageBufferAttribute(argsArr, 1);
    twinGeo.setIndirect(args, 0);
    ghostGeo.setIndirect(args, 5 * 4);
    this.stats = args;

    let outColor: THREE.StorageInstancedBufferAttribute | null = null;
    const instColor = this.instanced ? (mesh as THREE.InstancedMesh).instanceColor : null;
    if (instColor) {
      const c = instColor;
      if (!(c.array instanceof Float32Array)) this.ok = false;
      else {
        // three reads storage instance colours as array<vec3<f32>> (16-byte stride): 4 floats an instance.
        outColor = new THREE.StorageInstancedBufferAttribute(new Float32Array(cap * 4), 4);
        this.color = { src: c, gpuSrc: new THREE.StorageBufferAttribute(c.array, 1), version: -1 };
      }
    }

    const twin = new THREE.InstancedMesh(twinGeo, mesh.material, cap);
    twin.instanceMatrix = outMat;
    if (outColor) twin.instanceColor = outColor as unknown as THREE.InstancedBufferAttribute;
    twin.name = `${mesh.name || 'batch'} (occlusion culled)`;
    twin.count = Math.max(1, this.instanced ? (mesh as THREE.InstancedMesh).count : 1);
    const ghost = new THREE.InstancedMesh(ghostGeo, ghostMat, cap);
    ghost.instanceMatrix = ghostMatAttr;
    ghost.name = `${mesh.name || 'batch'} (occluded, debug)`;
    ghost.renderOrder = 1e6;
    for (const o of [twin, ghost]) {
      o.frustumCulled = false;
      o.castShadow = false;
      o.matrixAutoUpdate = false;
      o.raycast = () => {}; // its CPU instance data is empty: never pick it
    }
    this.twin = twin;
    this.ghost = ghost;
    roles.set(mesh, 'orig');
    roles.set(twin, 'twin');
    roles.set(ghost, 'ghost');
    mesh.add(twin, ghost);

    // ---- kernels ------------------------------------------------------------------------------------------------
    // Each kernel binds at most 8 storage buffers (WebGPU's guaranteed minimum): visibility is decided into an index
    // list, then gather kernels copy the per-instance data of the listed instances, three attributes at a time.
    const srcM = storage(this.gpuMat, 'vec4', cap * 4).toReadOnly();
    const prevM = storage(this.prevSrc, 'vec4', cap * 4);
    const lastVisAttr = new THREE.StorageBufferAttribute(new Uint32Array(cap).fill(1), 1);
    const lastVis = storage(lastVisAttr, 'uint', cap);
    const argsA = storage(args, 'uint', 16).toAtomic();
    const argsR = storage(args, 'uint', 16).toReadOnly();
    const visIdxAttr = new THREE.StorageBufferAttribute(new Uint32Array(cap), 1);
    const ghostIdxAttr = new THREE.StorageBufferAttribute(new Uint32Array(cap), 1);
    const visIdx = storage(visIdxAttr, 'uint', cap);
    const ghostIdx = storage(ghostIdxAttr, 'uint', cap);

    /** Copy jobs: (source, output, floats per instance, source floats per instance). */
    type Job = { src: N; out: N; size: number; vec4: boolean; color?: boolean };
    const jobs: Job[] = [
      { src: srcM, out: storage(outMat, 'vec4', cap * 4), size: 4, vec4: true },
      { src: storage(this.prevSrc, 'vec4', cap * 4).toReadOnly(), out: storage(outPrev, 'vec4', cap * 4), size: 4, vec4: true },
      ...this.extras.map((e) => ({ src: storage(e.gpuSrc, 'float', cap * e.size).toReadOnly(), out: storage(e.out, 'float', cap * e.size), size: e.size, vec4: false })),
    ];
    if (this.color && outColor) jobs.push({ src: storage(this.color.gpuSrc, 'float', cap * 3).toReadOnly(), out: storage(outColor, 'vec4', cap), size: 3, vec4: false, color: true });
    const copy = (job: Job, i: N, j: N) => {
      if (job.color) {
        job.out.element(j).assign(vec4(job.src.element(i.mul(3)), job.src.element(i.mul(3).add(1)), job.src.element(i.mul(3).add(2)), 0));
      } else {
        for (let c = 0; c < job.size; c++) job.out.element(j.mul(job.size).add(c)).assign(job.src.element(i.mul(job.size).add(c)));
      }
    };
    const gathers: N[] = [];
    for (let g0 = 0; g0 < jobs.length; g0 += 3) {
      const part = jobs.slice(g0, g0 + 3);
      gathers.push(Fn(() => {
        const j = instanceIndex;
        If(j.lessThan(argsR.element(1)), () => {
          const i = visIdx.element(j).toVar();
          for (const job of part) copy(job, i, j);
        });
      })().compute(cap));
    }
    const outG = storage(ghostMatAttr, 'vec4', cap * 4);
    const ghostGather = Fn(() => {
      const j = instanceIndex;
      If(j.lessThan(argsR.element(6)), () => {
        const i = ghostIdx.element(j).toVar();
        for (let k = 0; k < 4; k++) outG.element(j.mul(4).add(k)).assign(srcM.element(i.mul(4).add(k)));
      });
    })().compute(cap);
    // Keep this frame's matrices for next frame's motion vectors (after the gathers read last frame's).
    const keepPrev = Fn(() => {
      const i = instanceIndex;
      If(i.lessThan(this.uCount), () => {
        for (let k = 0; k < 4; k++) prevM.element(i.mul(4).add(k)).assign(srcM.element(i.mul(4).add(k)));
      });
    })().compute(cap);

    /** The 8 box corners through VP·World·instance: frustum counts, near crossing, screen rectangle, nearest depth. */
    const project = (i: N) => {
      const M = mat4(srcM.element(i.mul(4)), srcM.element(i.mul(4).add(1)), srcM.element(i.mul(4).add(2)), srcM.element(i.mul(4).add(3)));
      const PM = this.uVPW.mul(M).toVar();
      const outs = [0, 0, 0, 0, 0].map(() => float(0).toVar()); // left, right, bottom, top, far
      const cross = float(0).toVar();
      const minX = float(1e9).toVar(), maxX = float(-1e9).toVar(), minY = float(1e9).toVar(), maxY = float(-1e9).toVar();
      const zNear = float(1e30).toVar();
      const lo = this.uBoxMin, hi = this.uBoxMax;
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

    // Step 1 (before the depth pre-pass): last frame's visible set, frustum-checked now. (The counters are reset by
    // uploading the CPU copy of the args buffer, whose counters stay 0: no reset dispatch.)
    const decidePre = Fn(() => {
      const i = instanceIndex;
      If(i.lessThan(this.uCount), () => {
        const pr = project(i);
        If(pr.inFrustum.and(lastVis.element(i).equal(uint(1))), () => {
          visIdx.element(atomicAdd(argsA.element(1), uint(1))).assign(i);
        });
      });
    })().compute(cap);
    this.preNodes = [decidePre, ...gathers];
    this.ghostGather = ghostGather;

    // Step 2 (after the pre-pass and the pyramid): every instance in the frustum against the pyramid.
    this.mainTail = [...gathers, keepPrev];
    this.makeMain = () => Fn(() => {
      const i = instanceIndex;
      If(i.lessThan(this.uCount), () => {
        const pr = project(i);
        If(pr.inFrustum.not(), () => {
          lastVis.element(i).assign(uint(0));
          atomicAdd(argsA.element(10), uint(1));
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
            lastVis.element(i).assign(uint(0));
            atomicAdd(argsA.element(11), uint(1));
            If(debug.greaterThan(0.5), () => {
              ghostIdx.element(atomicAdd(argsA.element(6), uint(1))).assign(i);
            });
          }).Else(() => {
            lastVis.element(i).assign(uint(1));
            atomicAdd(argsA.element(12), uint(1));
            visIdx.element(atomicAdd(argsA.element(1), uint(1))).assign(i);
          });
        });
      });
    })().compute(cap);
  }

  /** Step 2's kernels (the decision kernel is built against the pyramid's current levels). */
  mainNodes(pyramid: MaxDepthPyramid, debug: boolean): N[] {
    if (this.mainGen !== pyramid.generation) { this.main = this.makeMain(); this.mainGen = pyramid.generation; }
    this.resetCounters();
    return debug ? [this.main, this.ghostGather, ...this.mainTail] : [this.main, ...this.mainTail];
  }

  /** Zero the instance counts and counters: re-upload the args buffer (its CPU copy keeps them at 0). */
  resetCounters(): void {
    this.stats.needsUpdate = true;
  }

  /** The game replaced the batch's arrays or attributes: the batch must be rebuilt. */
  get stale(): boolean {
    const g = this.mesh.geometry;
    const im = this.instanced ? (this.mesh as THREE.InstancedMesh) : null;
    return (im ? im.instanceMatrix.array !== this.srcArray : false) || Object.keys(g.attributes).join(',') !== this.attrNames
      || this.extras.some((e) => g.attributes[e.name] !== e.src) || (im?.instanceColor ?? null) !== (this.color?.src ?? null);
  }

  /** Before step 1: uploads, uniforms, twin state. */
  sync(viewProj: THREE.Matrix4): void {
    const m = this.mesh;
    const im = this.im;
    if (im.version !== this.matVersion) { this.matVersion = im.version; this.gpuMat.needsUpdate = true; }
    for (const e of this.extras) if (e.src.version !== e.version) { e.version = e.src.version; e.gpuSrc.needsUpdate = true; }
    if (this.color && this.color.src.version !== this.color.version) { this.color.version = this.color.src.version; this.color.gpuSrc.needsUpdate = true; }
    this.uCount.value = this.instanced ? Math.min((m as THREE.InstancedMesh).count, this.cap) : 1;
    m.updateWorldMatrix(true, false);
    this.uVPW.value.multiplyMatrices(viewProj, m.matrixWorld);
    this.uBoxMin.value.copy(this.box.min);
    this.uBoxMax.value.copy(this.box.max);
    const t = this.twin;
    t.material = m.material;
    t.layers.mask = m.layers.mask;
    t.receiveShadow = m.receiveShadow;
    t.castShadow = false;
    t.renderOrder = m.renderOrder;
    this.ghost.layers.mask = m.layers.mask;
    this.ghost.castShadow = false;
  }

  dispose(): void {
    this.mesh.remove(this.twin, this.ghost);
    this.twin.geometry.dispose();
    this.ghost.geometry.dispose();
    roles.delete(this.twin);
    roles.delete(this.ghost);
  }
}

export class OcclusionCuller {
  /** WebGPU only (see the file comment). */
  readonly supported: boolean;
  /** Set by the post chain: culling runs this frame (setting on, a depth pre-pass, a perspective camera). */
  active = false;
  /** Show the occluded instances (translucent, through walls). */
  debug = false;
  readonly stats: OcclusionStats = { batches: 0, instances: 0, frustumCulled: 0, occlusionCulled: 0, drawn: 0, drawsFrustumCulled: 0, drawsOcclusionCulled: 0, trianglesDrawn: 0, trianglesOccluded: 0 };
  private readonly batches = new Map<THREE.Mesh, { batch: Batch | null; opts: OcclusionBatchOptions }>();
  private readonly pyramid = new MaxDepthPyramid();
  private readonly uDebug = uniform(0);
  private readonly ghostMat: THREE.MeshBasicNodeMaterial;
  private camera: THREE.Camera | null = null;
  /** The culled camera's step 1 ran this frame (its main pass may draw the twins). */
  private viewReady = false;
  private inDepthPass = false;
  private frame = 0;
  private reading = false;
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
   * Cull an instanced batch (or a plain mesh, as a batch of one) for the culled camera. Its CPU data stays the game's:
   * write `instanceMatrix` / `count` as usual. Its geometry's bounding box (padded) must hold every vertex: leave out
   * meshes whose vertices a shader moves far (terrain displacement, GPU-placed particles), skinned and morphing meshes.
   * Each batch costs ~10 tiny compute dispatches a frame: register instanced batches and heavy meshes, not every prop.
   */
  register(mesh: THREE.Mesh, opts: OcclusionBatchOptions = {}): void {
    if (!this.supported || this.batches.has(mesh)) return;
    if (Array.isArray(mesh.material) || (mesh as unknown as { isSkinnedMesh?: boolean }).isSkinnedMesh) return;
    if (Object.keys(mesh.geometry.morphAttributes ?? {}).length || (mesh as unknown as { isBatchedMesh?: boolean }).isBatchedMesh) return;
    this.batches.set(mesh, { batch: null, opts });
  }

  unregister(mesh: THREE.Mesh): void {
    const e = this.batches.get(mesh);
    if (!e) return;
    e.batch?.dispose();
    roles.delete(mesh);
    this.batches.delete(mesh);
  }

  private build(mesh: THREE.Mesh, opts: OcclusionBatchOptions): Batch | null {
    const mat = mesh.material as THREE.Material & { positionNode?: unknown };
    const pad = opts.pad ?? (0.05 + (mat.positionNode ? 0.5 : 0));
    const b = new Batch(mesh, pad, this.pyramid, this.uDebug, this.ghostMat);
    if (!b.ok) { b.dispose(); roles.delete(mesh); return null; }
    return b;
  }

  /** Step 1: call just before the culled camera's depth pre-pass. */
  beginDepthPass(camera: THREE.Camera): void {
    this.viewReady = false;
    if (!this.supported || !this.active || !(camera as THREE.PerspectiveCamera).isPerspectiveCamera) return;
    this.camera = camera;
    this.uDebug.value = this.debug ? 1 : 0;
    camera.updateMatrixWorld();
    this.vp.copy(camera.matrixWorld).invert().premultiply(camera.projectionMatrix);
    const nodes: N[] = [];
    for (const [mesh, e] of this.batches) {
      if (e.batch?.stale) { e.batch.dispose(); e.batch = null; }
      if (!e.batch) e.batch = this.build(mesh, e.opts);
      if (!e.batch) continue;
      e.batch.sync(this.vp);
      e.batch.resetCounters();
      nodes.push(...e.batch.preNodes);
    }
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
    for (const e of this.batches.values()) if (e.batch) nodes.push(...e.batch.mainNodes(this.pyramid, this.debug));
    this.renderer.compute(nodes);
    if (++this.frame % 30 === 0) void this.readStats();
  }

  private async readStats(): Promise<void> {
    if (this.reading) return;
    this.reading = true;
    try {
      const s: OcclusionStats = { batches: 0, instances: 0, frustumCulled: 0, occlusionCulled: 0, drawn: 0, drawsFrustumCulled: 0, drawsOcclusionCulled: 0, trianglesDrawn: 0, trianglesOccluded: 0 };
      for (const e of this.batches.values()) {
        const b = e.batch;
        if (!b) continue;
        const buf = new Uint32Array(await this.renderer.getArrayBufferAsync(b.stats));
        const fr = buf[10], oc = buf[11], dr = buf[12];
        s.batches++;
        s.instances += fr + oc + dr;
        s.frustumCulled += fr;
        s.occlusionCulled += oc;
        s.drawn += dr;
        s.trianglesDrawn += dr * b.trianglesPer;
        s.trianglesOccluded += oc * b.trianglesPer;
        // three counts an indirect draw's triangles from the object's CPU `count` (its capacity here): keep it at the
        // last read-back figure so the draw stats stay honest (≥ 1: three skips objects with count 0).
        b.twin.count = Math.max(1, dr);
        b.ghost.count = Math.max(1, oc);
        if (dr === 0 && oc > 0) s.drawsOcclusionCulled++;
        else if (dr === 0 && fr > 0) s.drawsFrustumCulled++;
      }
      Object.assign(this.stats, s);
    } catch { /* device lost / disposed: keep the last figures */ } finally {
      this.reading = false;
    }
  }

  dispose(): void {
    for (const mesh of [...this.batches.keys()]) this.unregister(mesh);
    this.pyramid.dispose();
    this.ghostMat.dispose();
    this.active = false;
  }
}
