/**
 * Memory leaks in three r188's node renderer, patched here.
 *
 *  - CSMShadowNode.setup() still makes a new cascade uniform buffer every time a material is built, named after the
 *    buffer node's id. Here its graph is made once per CSM and shared.
 *  - `NodeBuilder.getSharedContext()` still passes `setupNormal` / `setupClearcoatNormal` / `setupPositionView` /
 *    `setupModelViewProjection` closures to RTT quads, keeping old builders alive.
 *  - `Info.resources` notes for every GPU resource the calls it was made in, with their scenes.
 *    What two worlds share outlives the one that drew it first, and kept that whole scene in memory.
 *
 * Fixed upstream in r188 and removed here:
 *  - `PointShadowNode`'s `pointShadowFilter` builder closure leak (now uses `reference('near' | 'far' | 'bias', ...)`).
 *  - `ViewportTextureNode`'s per-reference framebuffer texture dispose leak (now attaches `_onReferenceDispose`).
 *
 * Engine note: the patches are applied by {@link installGpuLeakWorkarounds} (idempotent; `createGpuRenderer` calls it
 * unless told not to) instead of on import, so importing the engine has no side effects on three's prototypes.
 */
import * as THREE from 'three/webgpu';
import { CSMShadowNode } from 'three/examples/jsm/csm/CSMShadowNode.js';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

type CsmProto = { setup(builder: unknown): N; _init(builder: unknown): void; _setupFade(): N; _setupStandard(): N;
  camera: unknown; fade: boolean; __rlNode?: N; __rlFade?: boolean; __rlPatched?: boolean };
function patchCsm(): void {
  const cproto = CSMShadowNode.prototype as unknown as CsmProto;
  if (!cproto.__rlPatched) {
    cproto.__rlPatched = true;
    cproto.setup = function (this: CsmProto, builder: unknown) {
      if (this.camera === null) this._init(builder);
      if (!this.__rlNode || this.__rlFade !== this.fade) {
        this.__rlFade = this.fade;
        this.__rlNode = this.fade === true ? this._setupFade() : this._setupStandard();
      }
      return this.__rlNode;
    };
  }
}

/**
 * `NodeBuilder.getSharedContext()` passes a material's context on to the quads its nodes draw with (three's RTTNode
 * and VSM shadows, our bloom and volumetric), including the builder's setup closures. Those kept the whole builder
 * alive for as long as the quad lived (a few per rebuild of the post chain), and would run the old material's setup
 * in the new one. They are left out here.
 */
type BuilderProto = { getSharedContext(): Record<string, unknown>; __rlPatched?: boolean };
function patchSharedContext(): void {
  const bproto = THREE.NodeBuilder.prototype as unknown as BuilderProto;
  if (!bproto.__rlPatched) {
    bproto.__rlPatched = true;
    const orig = bproto.getSharedContext;
    bproto.getSharedContext = function (this: unknown) {
      const c = orig.call(this);
      for (const k of ['setupNormal', 'setupClearcoatNormal', 'setupPositionView', 'setupModelViewProjection']) delete c[k];
      return c;
    };
  }
}

type InfoLike = { _createResource?(resource: object, type: string, size: number): void; memoryMap: WeakMap<object, { creator?: unknown }>; __rlPatched?: boolean };
/** Only three's Inspector reads who made a resource: count it, and leave the scene out. */
function forgetCreators(info: InfoLike): void {
  const make = info._createResource;
  if (!make || info.__rlPatched) return;
  info.__rlPatched = true;
  info._createResource = function (resource, type, size) {
    make.call(this, resource, type, size);
    const noted = this.memoryMap.get(resource);
    if (noted) noted.creator = null;
  };
}

let installed = false;
/**
 * Apply the remaining r188 leak workarounds (ViewportTextureNode copies, CSMShadowNode per-material UBOs,
 * `getSharedContext` closures) and, on the `renderer` given, keep its statistics from holding every scene that made a
 * GPU resource. `PointShadowNode` was fixed upstream in r188. Idempotent; call once before building materials.
 */
export function installGpuLeakWorkarounds(renderer?: { info: object }): void {
  if (renderer) forgetCreators(renderer.info as InfoLike);
  if (installed) return;
  installed = true;
  patchCsm();
  patchSharedContext();
}
