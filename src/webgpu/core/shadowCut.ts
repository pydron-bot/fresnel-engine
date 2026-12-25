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
export function installShadowCuts(renderer: THREE.WebGPURenderer): void {
  const r = renderer as unknown as { _getShadowNodes?: (m: THREE.Material) => ShadowNodes };
  const original = r._getShadowNodes;
  if (typeof original !== 'function') return;
  const slim = new WeakMap<ShadowNodes, ShadowNodes>();
  r._getShadowNodes = function (material) {
    // three keeps one per material version, so ours is as stable as that.
    const nodes = original.call(this, material);
    const cut = cuts.get(material);
    if (!cut || !nodes.colorNode || !castsWhole(material as THREE.NodeMaterial)) return nodes;
    let ours = slim.get(nodes);
    if (!ours) {
      ours = { ...nodes, colorNode: cut === NO_CUT ? (whole ??= vec4(0, 0, 0, 1)) : Fn(() => { cut(); return vec4(0, 0, 0, 1); })() };
      slim.set(nodes, ours);
    }
    return ours;
  };
}

function castsWhole(m: THREE.NodeMaterial): boolean {
  return !m.transparent && !(m.alphaTest > 0) && !m.alphaHash && !m.alphaTestNode && !m.maskNode && !m.maskShadowNode && !m.castShadowNode;
}
