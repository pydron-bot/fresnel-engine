import type * as THREE from 'three/webgpu';
import { Fn, vec4 } from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
interface ShadowNodes { version: number; colorNode: N; depthNode: N; positionNode: N }

const cuts = new WeakMap<THREE.Material, () => void>();

/** The cut of an opaque material whose colour discards nothing ({@link setShadowCut}). */
export const NO_CUT = (): void => {};
/** Casts a shadow wherever it is: one node, so that all such materials have the same shadow shader. */
let whole: N;
/** Whether `colorNode` is the shared constant `NO_CUT` shadow node (reads no vertex attributes or textures). */
export const isWholeShadowColor = (node: unknown): boolean => whole !== undefined && node === whole;

/**
 * Say all that `material`'s colour does to its shadow: `cut` discards what casts none. three's shadow pass otherwise
 * runs the whole colour for its alpha, which an opaque material doesn't use: a facade's windows, rooms and grime
 * (38 KB of shader) worked out per shadow texel. Only while the material is opaque and has no alpha test. {@link NO_CUT}
 * where it discards nothing.
 */
export function setShadowCut(material: THREE.Material, cut: () => void): void {
  cuts.set(material, cut);
}

/** Make `renderer`'s shadow passes use {@link setShadowCut}. */
const patchedProtos = new WeakSet<object>();

interface ShadowRO {
  material?: { isShadowPassMaterial?: boolean; depthNode?: unknown };
  context?: { buildKey?: string };
  renderer?: { logarithmicDepthBuffer?: boolean };
  initialCacheKey?: number;
  getCacheKey(): number;
}

/**
 * r188 appends `-orthographic` or `-perspective` to `RenderContext.buildKey`. Shadow depth passes share the same
 * shader across directional (orthographic) and spot (perspective) shadow cameras when no custom `depthNode` or
 * logarithmic depth is used, so normalize the camera suffix so spot-light shadows reuse sun-warmed builds.
 */
function shareShadowCameraKey(renderer: THREE.WebGPURenderer): void {
  const objects = (renderer as unknown as { _objects?: { createRenderObject?: (...a: unknown[]) => ShadowRO } })._objects;
  if (!objects || typeof objects.createRenderObject !== 'function') return;
  const origCreate = objects.createRenderObject;
  objects.createRenderObject = function (this: unknown, ...args: unknown[]) {
    const ro = origCreate.apply(this, args);
    const proto = ro && Object.getPrototypeOf(ro) as ShadowRO | null;
    if (proto && typeof proto.getCacheKey === 'function' && !patchedProtos.has(proto)) {
      patchedProtos.add(proto);
      const origKey = proto.getCacheKey;
      proto.getCacheKey = function (this: ShadowRO) {
        const ctx = this.context;
        const m = this.material;
        const bk = ctx?.buildKey;
        if (m?.isShadowPassMaterial === true && !m.depthNode && !this.renderer?.logarithmicDepthBuffer
          && typeof bk === 'string' && (bk.endsWith('-orthographic') || bk.endsWith('-perspective'))) {
          ctx!.buildKey = bk.replace(/-(orthographic|perspective)$/, '-shadow');
          try { return origKey.call(this); } finally { ctx!.buildKey = bk; }
        }
        return origKey.call(this);
      };
    }
    objects.createRenderObject = origCreate;
    if (ro?.material?.isShadowPassMaterial === true && typeof ro.getCacheKey === 'function') {
      ro.initialCacheKey = ro.getCacheKey();
    }
    return ro;
  };
}

export function installShadowCuts(renderer: THREE.WebGPURenderer): void {
  shareShadowCameraKey(renderer);
  const r = renderer as unknown as { _getShadowNodes?: (m: THREE.Material) => ShadowNodes };
  const original = r._getShadowNodes;
  if (typeof original !== 'function') return;
  const slim = new WeakMap<ShadowNodes, ShadowNodes>();
  const cutColors = new WeakMap<() => void, N>();
  const maskColors = new WeakMap<object, N>();
  r._getShadowNodes = function (material) {
    // three keeps one per material version, so ours is as stable as that.
    const nodes = original.call(this, material);
    const mat = material as THREE.NodeMaterial & { alphaMap?: unknown; opacityNode?: unknown; displacementMap?: unknown; colorNode?: unknown; fragmentNode?: unknown; isNodeMaterial?: boolean; isMeshStandardNodeMaterial?: boolean };
    if (!nodes.colorNode) return nodes;
    const autoWhole = !cuts.has(material) && castsWhole(mat) && !mat.alphaMap && !mat.opacityNode && !mat.displacementMap
      && (!mat.isNodeMaterial || (Boolean(mat.isMeshStandardNodeMaterial) && !mat.colorNode && !mat.fragmentNode));
    const cut = cuts.get(material) ?? (autoWhole ? NO_CUT : undefined);
    if (cut && castsWhole(mat)) {
      let ours = slim.get(nodes);
      if (!ours) {
        let colorNode = cut === NO_CUT ? (whole ??= vec4(0, 0, 0, 1)) : cutColors.get(cut);
        if (!colorNode) {
          colorNode = Fn(() => { cut(); return vec4(0, 0, 0, 1); })();
          cutColors.set(cut, colorNode);
        }
        ours = { ...nodes, colorNode };
        slim.set(nodes, ours);
      }
      return ours;
    }
    // Share the wrapped shadow discard node across opaque materials that reuse the same `maskShadowNode` (e.g. seeThrough).
    if (!cuts.has(material) && castsMaskOnly(mat)) {
      const maskNode = mat.maskShadowNode || mat.maskNode;
      if (maskNode && typeof maskNode === 'object') {
        let ours = slim.get(nodes);
        if (!ours) {
          let colorNode = maskColors.get(maskNode);
          if (!colorNode) {
            colorNode = Fn(() => { (maskNode as N).not().discard(); return vec4(0, 0, 0, 1); })();
            maskColors.set(maskNode, colorNode);
          }
          ours = { ...nodes, colorNode };
          slim.set(nodes, ours);
        }
        return ours;
      }
    }
    return nodes;
  };
}

function castsWhole(m: THREE.NodeMaterial): boolean {
  return !m.transparent && !(m.alphaTest > 0) && !m.alphaHash && !m.alphaTestNode && !m.maskNode && !m.maskShadowNode && !m.castShadowNode;
}

function castsMaskOnly(m: THREE.NodeMaterial & { alphaMap?: unknown; opacityNode?: unknown }): boolean {
  return !m.transparent && !(m.alphaTest > 0) && !m.alphaHash && !m.alphaTestNode && !m.castShadowNode
    && !m.alphaMap && !m.opacityNode && Boolean(m.maskShadowNode || m.maskNode);
}
