/**
 * Shader code that comes out the same for the same material, whatever the map, the session or the order things were
 * built in: so a map switch in the same page (`holdShaderCaches`), and the browser's own on-disk shader cache across
 * page loads, find the pipelines already compiled instead of compiling them again.
 *
 * three r186's WGSL builder makes the same material into different code for reasons that have nothing to do with the
 * material (measured on Curbside: Low Key, then City, then Low Key again took up 82 of 348 programs; with the three
 * fixes below, the same comparison of the dumped code matches 177 of 179):
 *  1. **Buffer names.** A uniform / storage buffer is declared as `NodeBuffer_<id>`, its id from a counter over every
 *     node uniform the page ever made. Here: `NodeBuffer_<n>`, numbered within the shader.
 *  2. **Uniform order.** A shared uniform group (`render`: the camera's matrices and every material uniform) lists
 *     its members in the order the build first reached them, which differs from build to build. Here each group's
 *     members are sorted by name before the code is written. The group's byte layout is computed from the same
 *     list (`UniformsGroup.byteLength`), so the struct and the buffer stay in step.
 *  3. **Instance counts.** An instanced mesh's matrices are a uniform array of exactly `count` matrices
 *     (`array<mat4x4<f32>, count>`): every instance count is its own shader. Here they are a read-only storage
 *     buffer (runtime-sized: no count in the code), as three does already for a `StorageInstancedBufferAttribute`.
 *     The motion vectors' copy of the matrices (`instanceMatrix.clone()`) is made a storage buffer too.
 *  4. **Who came first.** A light's colour times its shadow is made once, by the first shader that needs it, and TSL
 *     writes down whatever is made during a build as a statement of that shader. So that one shader keeps the product
 *     in a variable, and every one after it writes it out where it is used. Here the first one does as the others.
 *  5. **Where its shadow was first drawn.** three has an instanced mesh keep last frame's matrices in every shader built
 *     for it once its shadow is drawn from a pass with motion vectors: also in the shadow map's own, which has no use
 *     for them, and which then replaces them just before that pass reads them (nothing seems to move). Here only a
 *     pass that writes motion vectors has them.
 *  6. **Helper functions.** They are written out in the order the build first met them, and what a shader shares with
 *     another is met where that one left it. WGSL doesn't care for the order; here they are sorted by their text.
 *
 * 1 to 3 and 6 are for WebGPU (the WGSL builder): the WebGL 2 fallback has no storage buffers in vertex shaders, and
 * `instanceTwins.ts` keeps the counts out of its code. Reaches into three r186's internals; what it doesn't find, it
 * leaves alone. Install once, before the first build ({@link GamePipeline.create} does).
 */
import * as THREE from 'three/webgpu';

interface NodeUniformLike {
  name: string;
  id: number;
}
interface UniformLike {
  name: string;
  nodeUniform?: { node?: { id?: number } };
}
interface UniformsGroupLike {
  isNodeUniformsGroup?: boolean;
  uniforms: UniformLike[];
}
interface BindGroupLike {
  bindings?: UniformsGroupLike[];
  constructor: new (name: string, bindings: unknown[]) => BindGroupLike;
}
interface BindingLike {
  isNodeUniformsGroup?: boolean;
  uniforms?: UniformLike[];
  groupNode?: { shared?: boolean };
  nodeUniform?: { id?: number };
}
interface BindingsOwnerLike {
  getSharedBindGroup?(bindGroup: BindGroupLike, renderContext?: object | null): BindGroupLike;
  backend?: { renderer?: object };
}
interface BuilderLike {
  object: THREE.Object3D | null;
  renderer?: { _currentRenderContext?: object; _bindings?: BindingsOwnerLike };
  uniformGroups: Record<string, UniformsGroupLike | undefined>;
  codes?: Record<string, { code: string }[] | undefined>;
  /** Our per-shader buffer numbering. */
  __stableBuffers?: Map<NodeUniformLike, string>;
}
type BuilderProto = {
  getUniformFromNode(this: BuilderLike, node: unknown, type: string, stage?: string, name?: string | null): NodeUniformLike;
  _getBindGroup?(this: BuilderLike, groupName: string, bindings: BindingLike[]): BindGroupLike;
  buildCode(this: BuilderLike): void;
  getCodes?(this: BuilderLike, shaderStage: string): string;
  build(this: BuilderLike, ...args: unknown[]): unknown;
  buildAsync?(this: BuilderLike, ...args: unknown[]): unknown;
};

/**
 * Deterministic uniform order for WGSL structs and shared bind groups: named engine uniforms (such as
 * `cameraWorldMatrix`) first in alphabetical order, then `nodeUniform*` by name. Independent of `UniformNode.id`
 * creation order across maps and sessions.
 */
function compareUniforms(a: UniformLike, b: UniformLike): number {
  const an = a.name.startsWith('nodeUniform') ? 1 : 0;
  const bn = b.name.startsWith('nodeUniform') ? 1 : 0;
  if (an !== bn) return an - bn;
  return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
}

function sortUniformGroup(g: UniformsGroupLike | undefined): void {
  if (g && Array.isArray(g.uniforms) && g.uniforms.length > 1) g.uniforms.sort(compareUniforms);
}

let installed = false;

const BUFFER_TYPES = new Set(['buffer', 'storageBuffer', 'indirectStorageBuffer']);
/** Marks the attributes made storage here (and their clones: the motion vectors' copy). */
export const STABLE = '__stableStorage';

/** Read an instanced mesh's matrices from a storage buffer (3. above). Before its first build. */
export function stabilizeInstances(o: THREE.Object3D | null): void {
  const mesh = o as THREE.InstancedMesh | null;
  const m = mesh?.isInstancedMesh ? (mesh.instanceMatrix as THREE.InstancedBufferAttribute & Record<string, unknown>) : null;
  if (m && m.isInstancedBufferAttribute && m.isStorageInstancedBufferAttribute !== true) {
    makeStorage(m);
    // The instance culler keeps last frame's matrices itself, and hands them to three where it asks for a copy.
    if (Object.hasOwn(m, 'clone')) makeStorage(m.clone() as unknown as Record<string, unknown>);
  }
}

/** What the patched `build()` does first, for a build that is done in pieces (`buildPieces.ts`). */
export function stabilizeForBuild(builder: object): void {
  const Builder = (THREE as unknown as { WGSLNodeBuilder?: new () => object }).WGSLNodeBuilder;
  if (installed && Builder && builder instanceof Builder) stabilizeInstances((builder as { object: THREE.Object3D | null }).object);
}

function makeStorage(matrices: Record<string, unknown>): void {
  matrices.isStorageInstancedBufferAttribute = true;
  matrices[STABLE] = true;
}

interface PreviousData {
  object: { isInstancedMesh?: boolean; isSkinnedMesh?: boolean } | null;
  renderer: { getMRT(): { has(name: string): boolean } | null };
  needsPreviousData(this: PreviousData): boolean;
}
/** 5. above. A skinned mesh's bones are kept once a frame, by whichever pass is first, so those stay as they are. */
function lastFrameOnlyForMotionVectors(): void {
  const proto = (THREE as unknown as { NodeBuilder?: { prototype: PreviousData } }).NodeBuilder?.prototype;
  if (typeof proto?.needsPreviousData !== 'function') return;
  const needsPreviousData = proto.needsPreviousData;
  proto.needsPreviousData = function () {
    if (this.object?.isInstancedMesh && !this.object.isSkinnedMesh && !this.renderer.getMRT()?.has('velocity')) return false;
    return needsPreviousData.call(this);
  };
}

interface LightNodeLike {
  shadowColorNode: unknown;
  setupShadow(this: LightNodeLike, builder: { addStack(): unknown; removeStack(): unknown }): void;
}
/** 4. above: what a light makes for its shadow goes into a list of statements of its own, which nothing reads. */
function shadowsOutsideTheFirstShader(): void {
  const proto = (THREE as unknown as { AnalyticLightNode?: { prototype: LightNodeLike } }).AnalyticLightNode?.prototype;
  if (typeof proto?.setupShadow !== 'function') return;
  const setupShadow = proto.setupShadow;
  proto.setupShadow = function (builder) {
    if (this.shadowColorNode === null) {
      const { colorNode } = this as unknown as { colorNode: unknown };
      builder.addStack();
      setupShadow.call(this, builder);
      builder.removeStack();
      (this as unknown as { colorNode: unknown }).colorNode = colorNode;
    }
    setupShadow.call(this, builder);
  };
}

/** Install the patches (idempotent). Returns false where three's internals weren't found (nothing patched). */
export function installStableShaderCode(): boolean {
  if (installed) return true;
  const Builder = (THREE as unknown as { WGSLNodeBuilder?: { prototype: BuilderProto } }).WGSLNodeBuilder;
  const proto = Builder?.prototype;
  if (!proto || typeof proto.getUniformFromNode !== 'function' || typeof proto.buildCode !== 'function' || typeof proto.build !== 'function') {
    console.warn('[stableShaders] three internals not found: shader code left as three makes it');
    return false;
  }
  installed = true;

  // 1. Buffer names, numbered within the shader.
  const getUniformFromNode = proto.getUniformFromNode;
  proto.getUniformFromNode = function (node, type, stage, name = null) {
    const u = getUniformFromNode.call(this, node, type, stage, name);
    if (BUFFER_TYPES.has(type) && u && u.name === `NodeBuffer_${u.id}`) {
      const names = (this.__stableBuffers ??= new Map());
      let n = names.get(u);
      if (n === undefined) names.set(u, (n = `NodeBuffer_${names.size}`));
      u.name = n;
    }
    return u;
  };

  // r188+: `NodeBuilderState.createBindings()` also calls `renderer._bindings.getSharedBindGroup()`, which re-sorts
  // shared uniform groups by `node.id` and breaks alignment with our name-sorted WGSL structs. Patch that prototype
  // once per backend so WebGPU renderers keep `compareUniforms` order everywhere.
  const webgpuRenderers = new WeakSet<object>();
  const wrappedBindingsProtos = new WeakSet<object>();
  const installBindingsPatch = (renderer: BuilderLike['renderer']): void => {
    if (!renderer) return;
    webgpuRenderers.add(renderer);
    const bindings = renderer._bindings;
    if (!bindings || typeof bindings.getSharedBindGroup !== 'function') return;
    const bProto = Object.getPrototypeOf(bindings) as BindingsOwnerLike;
    if (wrappedBindingsProtos.has(bProto)) return;
    const origShared = bProto.getSharedBindGroup;
    if (typeof origShared !== 'function') return;
    wrappedBindingsProtos.add(bProto);
    bProto.getSharedBindGroup = function (bindGroup, renderContext = null) {
      const owner = this.backend?.renderer;
      if (!owner || !webgpuRenderers.has(owner)) return origShared.call(this, bindGroup, renderContext);
      const savedSorts: [UniformLike[], UniformLike[]['sort']][] = [];
      for (const b of bindGroup.bindings ?? []) {
        if (b.isNodeUniformsGroup && Array.isArray(b.uniforms)) {
          sortUniformGroup(b as UniformsGroupLike);
          const arr = b.uniforms;
          savedSorts.push([arr, arr.sort]);
          arr.sort = () => arr;
        }
      }
      try {
        return origShared.call(this, bindGroup, renderContext);
      } finally {
        for (const [arr, sort] of savedSorts) arr.sort = sort;
      }
    };
  };

  // 2. Each uniform group's members in deterministic name order (named uniforms first), before the code AND layout
  //    are made from them. three r186's `NodeBuilder._getBindGroup` re-sorts shared groups (`render`, `frame`) by
  //    `node.id` (global creation order) right inside `buildCode` -> `sortBindingGroups`, which undoes a sort done
  //    only in `buildCode` and lets e.g. `cameraWorldMatrix` move between maps. Sort them in `_getBindGroup` too, and
  //    cache shared bind groups by the exact `name:node.id` order so layout and WGSL struct always match.
  const sharedGroupsByContext = new WeakMap<object, Map<string, BindGroupLike>>();
  const origGetBindGroup = proto._getBindGroup;
  if (typeof origGetBindGroup === 'function') {
    proto._getBindGroup = function (groupName, bindings) {
      installBindingsPatch(this.renderer);
      const groupNode = bindings[0]?.groupNode;
      let shared = groupNode?.shared === true;
      if (shared) {
        for (let i = 1; i < bindings.length; i++) {
          if (groupNode !== bindings[i].groupNode) { shared = false; break; }
        }
      }
      if (!shared) return origGetBindGroup.call(this, groupName, bindings);
      const savedSorts: [UniformLike[], UniformLike[]['sort']][] = [];
      let exactKey = `${groupName}|`;
      for (const b of bindings) {
        if (b.isNodeUniformsGroup && Array.isArray(b.uniforms)) {
          sortUniformGroup(b as UniformsGroupLike);
          exactKey += b.uniforms.map((u) => `${u.name}:${u.nodeUniform?.node?.id ?? ''}`).join(',');
          const arr = b.uniforms;
          savedSorts.push([arr, arr.sort]);
          arr.sort = () => arr;
        } else {
          exactKey += String(b.nodeUniform?.id ?? '');
        }
        exactKey += ';';
      }
      const ctx = this.renderer?._currentRenderContext || this.renderer || this;
      let cache = sharedGroupsByContext.get(ctx);
      if (!cache) sharedGroupsByContext.set(ctx, (cache = new Map()));
      const hit = cache.get(exactKey);
      if (hit) {
        for (const [arr, sort] of savedSorts) arr.sort = sort;
        return hit;
      }
      let bg: BindGroupLike;
      try {
        bg = origGetBindGroup.call(this, groupName, bindings);
      } finally {
        for (const [arr, sort] of savedSorts) arr.sort = sort;
      }
      // If three's internal id-only cache returned a group laid out differently, wrap a fresh BindGroup with our order.
      if (bg.bindings) {
        let bgKey = `${groupName}|`;
        for (const b of bg.bindings) {
          if (b.isNodeUniformsGroup && Array.isArray(b.uniforms)) {
            bgKey += b.uniforms.map((u) => `${u.name}:${u.nodeUniform?.node?.id ?? ''}`).join(',');
          } else {
            bgKey += String((b as BindingLike).nodeUniform?.id ?? '');
          }
          bgKey += ';';
        }
        if (bgKey !== exactKey) bg = new bg.constructor(groupName, bindings);
      }
      cache.set(exactKey, bg);
      return bg;
    };
  }
  const buildCode = proto.buildCode;
  proto.buildCode = function () {
    installBindingsPatch(this.renderer);
    for (const key in this.uniformGroups) sortUniformGroup(this.uniformGroups[key]);
    return buildCode.call(this);
  };

  // 6. Helper functions in the order of their text (on the WGSL builder only: GLSL wants them before their use).
  const getCodes = proto.getCodes;
  if (typeof getCodes === 'function') {
    proto.getCodes = function (shaderStage) {
      const codes = this.codes?.[shaderStage];
      if (!Array.isArray(codes)) return getCodes.call(this, shaderStage);
      return codes.map((c) => `${c.code}\n`).sort().join('');
    };
  }

  // 3. An instanced mesh's matrices as a storage buffer (no count in the code), set before its first build.
  const storageMatrices = (b: BuilderLike): void => stabilizeInstances(b.object);
  const build = proto.build;
  proto.build = function (...args) {
    installBindingsPatch(this.renderer);
    storageMatrices(this);
    return build.apply(this, args);
  };
  const buildAsync = proto.buildAsync;
  if (typeof buildAsync === 'function') {
    proto.buildAsync = function (...args) {
      installBindingsPatch(this.renderer);
      storageMatrices(this);
      return buildAsync.apply(this, args);
    };
  }
  // ...and a copy of one (three's motion vectors keep `instanceMatrix.clone()` as the previous frame's).
  const attrProto = THREE.InstancedBufferAttribute.prototype as unknown as { copy(this: Record<string, unknown>, src: Record<string, unknown>): unknown };
  const copy = attrProto.copy;
  attrProto.copy = function (src) {
    const r = copy.call(this, src);
    if (src && src[STABLE] === true) makeStorage(this);
    return r;
  };
  shadowsOutsideTheFirstShader();
  lastFrameOnlyForMotionVectors();
  return true;
}
