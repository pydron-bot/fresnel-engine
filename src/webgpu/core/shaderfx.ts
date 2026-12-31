/**
 * The shader feature layer: one way to add shader code to three's node materials.
 *
 * Each material gets an ordered list of features. A feature fills node-material slots (`positionNode`, `colorNode`,
 * `roughnessNode`, `normalNode`, `aoNode`, `outputNode`, …) with TSL, and each slot is a chain: a feature receives
 * the slot's node so far (three's default, or the previous feature's result) and returns the new one, so features
 * stack instead of replacing each other. Features are added and removed by id, and every change rebuilds the slots
 * from the material's own nodes, so removing a feature leaves no trace.
 *
 * v0.5.0 did this with GLSL injected through one `onBeforeCompile` per material, at named anchors whose names already
 * followed these slots (Frostbite's Serac: Taylor, SIGGRAPH 2024, docs/papers/frostbite-serac-shader-authoring-taylor.md).
 * Node materials made the anchors unnecessary: a slot always exists, and a typo is a TypeScript error rather than a
 * missing anchor. Shared code (noise) is TSL functions here, emitted once per shader; the world position after every
 * vertex displacement is TSL's `positionWorld`.
 */
import * as THREE from 'three/webgpu';
import {
  bool, dot, float, floor, Fn, fract, materialAO, materialClearcoat, materialClearcoatNormal, materialClearcoatRoughness,
  materialColor, materialEmissive, materialMetalness, materialNormal, materialRoughness, mix, output, positionLocal,
  sin, vec2,
} from 'three/tsl';
import { IS_DEV } from './appInfo';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type N = THREE.Node<any>;
type V2 = THREE.Node<'vec2'>;

/** The slots a feature can fill, with the material property each sets. */
export const SLOTS = {
  /** Object-space position, after skinning and instancing (so in the instanced mesh's space). */
  position: 'positionNode',
  /** Base colour (rgba) before vertex and instance colours: three's default includes `map`. */
  color: 'colorNode',
  /** Keep a shadow fragment. Starts from the existing shadow mask or, like three, the visible mask. */
  shadowMask: 'maskShadowNode',
  roughness: 'roughnessNode',
  metalness: 'metalnessNode',
  /** View-space normal: three's default includes `normalMap`. */
  normal: 'normalNode',
  /** Multiplies the indirect (sky and probe) light, diffuse and specular. */
  ao: 'aoNode',
  emissive: 'emissiveNode',
  /** Physical top-layer clearcoat / water film (MeshPhysicalNodeMaterial). */
  clearcoat: 'clearcoatNode',
  clearcoatRoughness: 'clearcoatRoughnessNode',
  clearcoatNormal: 'clearcoatNormalNode',
  /** The final colour after lighting (debug views). */
  output: 'outputNode',
} as const;
export type Slot = keyof typeof SLOTS;
/** Each slot's node type. */
export interface SlotTypes {
  position: 'vec3'; color: 'vec4'; shadowMask: 'bool'; roughness: 'float'; metalness: 'float'; normal: 'vec3'; ao: 'float';
  emissive: 'vec3'; clearcoat: 'float'; clearcoatRoughness: 'float'; clearcoatNormal: 'vec3'; output: 'vec4';
}

export interface Feature {
  /** Unique per material. */
  id: string;
  /** For each slot: the slot's node so far in, the new node out. A feature may ignore what it is given. */
  slots: { [K in Slot]?: (prev: THREE.Node<SlotTypes[K]>) => THREE.Node<SlotTypes[K]> };
  /**
   * Whatever makes this feature's code differ between two materials that have it, as text: without the same text one's
   * shader is never given to the other. As a function where that changes ({@link FeatureSet.refresh}); null: not to be
   * shared, as without it. The text alone isn't enough: three also tells materials apart by the nodes in them, so in a
   * game's own materials the slots must return the very same node objects. One material for all is the simpler way.
   */
  shape?: string | (() => string | null);
}

/** Shared TSL. Value noise: `fxHash(vec2)` in [0,1) and smooth `fxNoise(vec2)`, as v0.5.0's GLSL. */
export const fxHash = Fn(([p]: [V2]) => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453)))
  .setLayout({ name: 'fxHash', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] });
export const fxNoise = Fn(([p]: [V2]) => {
  const i = floor(p).toVar(), f = fract(p).toVar();
  const u = f.mul(f).mul(float(3).sub(f.mul(2)));
  return mix(
    mix(fxHash(i), fxHash(i.add(vec2(1, 0))), u.x),
    mix(fxHash(i.add(vec2(0, 1))), fxHash(i.add(vec2(1, 1))), u.x),
    u.y,
  );
}).setLayout({ name: 'fxNoise', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] });

/** Problems found so far (also shown by Show → shader features). */
export const problems: string[] = [];

export function label(m: THREE.Material): string {
  return m.name ? `${m.name} (${m.type})` : `${m.type} ${m.uuid.slice(0, 4)}`;
}

/** Thrown in development, logged in a build. */
function fail(material: THREE.Material, msg: string): void {
  const full = `[shaderfx] ${label(material)}: ${msg}`;
  problems.push(full);
  if (IS_DEV) throw new Error(full);
  console.error(full);
}

/** What a slot starts from when the material has no node of its own there: three's own default. */
function fallback(material: THREE.NodeMaterial, slot: Slot): N {
  switch (slot) {
    case 'position': return positionLocal;
    case 'color': return materialColor;
    case 'shadowMask': return material.maskNode ?? bool(true);
    case 'roughness': return materialRoughness;
    case 'metalness': return materialMetalness;
    case 'normal': return materialNormal;
    case 'ao': return (material as THREE.NodeMaterial & { aoMap?: THREE.Texture | null }).aoMap ? materialAO : float(1);
    case 'emissive': return materialEmissive;
    case 'clearcoat': return materialClearcoat;
    case 'clearcoatRoughness': return materialClearcoatRoughness;
    case 'clearcoatNormal': return materialClearcoatNormal;
    case 'output': return output;
  }
}

export interface FeatureSet {
  readonly material: THREE.NodeMaterial;
  add(feature: Feature): void;
  remove(id: string): void;
  has(id: string): boolean;
  /** Build the slots again from the same features: one of them now writes other code. */
  refresh(): void;
  ids(): string[];
  /** Which slots each feature fills, in order: `[['grass-wind', ['position']], …]`. */
  slots(): [string, Slot[]][];
  /** The features, in order (the same objects that were added). */
  features(): readonly Feature[];
  /** The material's own node for a slot (what the chain starts from; `null` = three's default). */
  own(slot: Slot): N | null;
}

type Slotted = Record<string, N | null>;

const sets = new WeakMap<THREE.Material, FeatureSet>();
/** Every material with features ever made, weakly (a material that's gone is left out; see {@link registry}). */
const registered = new Set<WeakRef<THREE.Material>>();
let pruneAt = 256;
function prune(): void {
  for (const r of registered) if (!r.deref()) registered.delete(r);
  pruneAt = Math.max(256, registered.size * 2);
}
/**
 * Every live material with features, for the debug view. Weak: it used to be a Set of them, which kept every feature
 * material ever made (and its textures) for good, a whole world's worth after an in-page map switch.
 */
export const registry: Iterable<FeatureSet> = {
  *[Symbol.iterator]() {
    prune();
    for (const r of registered) {
      const set = sets.get(r.deref() as THREE.Material);
      if (set) yield set;
    }
  },
};

/** The feature set of a node material, created on first use. */
export function fx(material: THREE.NodeMaterial): FeatureSet {
  let set = sets.get(material);
  if (set) return set;
  if (!(material as THREE.Material & { isNodeMaterial?: boolean }).isNodeMaterial) fail(material, 'is not a node material');
  const list: Feature[] = [];
  const m = material as unknown as Slotted;
  // The material's own nodes, kept so the chains can be rebuilt from them (and restored when a feature goes).
  const own = Object.fromEntries((Object.keys(SLOTS) as Slot[]).map((s) => [s, m[SLOTS[s]] ?? null])) as Record<Slot, N | null>;

  function rebuild(): void {
    for (const slot of Object.keys(SLOTS) as Slot[]) {
      const steps = list.flatMap((f) => (f.slots[slot] ? [f.slots[slot] as unknown as (prev: N) => N] : []));
      let node = own[slot];
      if (steps.length) {
        node ??= fallback(material, slot);
        for (const step of steps) node = step(node);
      }
      m[SLOTS[slot]] = node;
    }
    material.needsUpdate = true;
  }

  set = {
    material,
    add(f) {
      if (list.some((x) => x.id === f.id)) { fail(material, `feature "${f.id}" added twice`); return; }
      list.push(f);
      rebuild();
    },
    remove(id) {
      const i = list.findIndex((x) => x.id === id);
      if (i >= 0) { list.splice(i, 1); rebuild(); }
    },
    has: (id) => list.some((x) => x.id === id),
    refresh: rebuild,
    ids: () => list.map((x) => x.id),
    slots: () => list.map((f) => [f.id, Object.keys(f.slots) as Slot[]]),
    features: () => list.slice(),
    own: (slot) => own[slot],
  };
  sets.set(material, set);
  registered.add(new WeakRef(material));
  if (registered.size > pruneAt) prune();
  return set;
}

/** The feature set of a material if it has one (never creates one, accepts any material). */
export function fxOf(material: THREE.Material): FeatureSet | undefined {
  return sets.get(material);
}

/**
 * Give `dst` (typically `src.clone()`) the same features as `src`. `Material.clone()` copies the composed slot nodes
 * but not the feature list, so the clone would render the features yet "forget" them (removing one would be
 * impossible and adding one again would apply it twice). This resets `dst`'s slots to `src`'s own nodes and
 * re-adds every feature in order. No-op when `src` has no features or `dst` already has a feature set.
 */
export function cloneFeatures(src: THREE.Material, dst: THREE.Material): void {
  const from = sets.get(src);
  if (!from || sets.has(dst) || !(dst as THREE.Material & { isNodeMaterial?: boolean }).isNodeMaterial) return;
  const d = dst as unknown as Slotted;
  for (const slot of Object.keys(SLOTS) as Slot[]) d[SLOTS[slot]] = from.own(slot);
  const to = fx(dst as THREE.NodeMaterial);
  for (const f of from.features()) to.add(f);
}
