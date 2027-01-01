/**
 * What three r188 still makes anew for every object it draws, and throws away in the same frame: a phone's browser
 * stops the page to collect it.
 *  1. The key of the lights (`LightsNode.getCacheKey(true)`), once for every pass: the whole tree below the node is
 *     listed again, though only the lights themselves can have changed. Here the tree is listed again when they have.
 *  2. A uniform buffer's list of what changed (`UniformsGroup.addUniformUpdateRange`): a set (`_addedIndices`) beside
 *     the list, emptied and filled each time. Here the ranges know themselves whether they are in the list.
 *  3. The key that says whether an object's shader still fits (`RenderObject.getDynamicCacheKey`), hashed from a list
 *     made for it, for every object in every pass. Here it is hashed again when something in the list has changed.
 *
 * Fixed upstream in r188 and removed here:
 *  - `Bindings._update` cache-key string allocation (r188 reuses `_cacheKeyIds` and only calls `.join(',')` inside
 *    `if (needsBindingsUpdate === true)`, while also adding storage-buffer generation and `bindGroupData.textures` tracking).
 *  - `UniformsGroup._getBufferForType` typed-array view allocations (r188 caches `_int32View` and `_uint32View`).
 *
 * What is sent and drawn stays the same. Reaches into three r188's internals; what it doesn't find, it leaves alone.
 * Install once per renderer, after `init` (`createGpuRenderer` does).
 */
import * as THREE from 'three/webgpu';

interface BindGroup { bindings: unknown[] }
interface Bindings {
  _update(group: BindGroup, all: BindGroup[]): void;
  updateForRender(o: RenderObject): void;
}

/** Live switch (A/B measurements): false does as three does. */
export const quietFrames = { enabled: true };

interface LightsNode {
  version: number;
  customCacheKey(): number;
  getCacheKey(force?: boolean, ignores?: Set<unknown> | null): number;
}

/** Keep each lights node's key until one of its lights changes. */
function keepLightKeys(proto: LightsNode): void {
  const { getCacheKey } = proto;
  const kept = new WeakMap<LightsNode, { lights: number; version: number; key: number }>();
  proto.getCacheKey = function (force = false, ignores = null) {
    if (!quietFrames.enabled || !force) return getCacheKey.call(this, force, ignores);
    const lights = this.customCacheKey(), was = kept.get(this);
    // (Whoever asks for a whole tree's key wants this node in the list of those already seen.)
    if (was && was.lights === lights && was.version === this.version && !ignores) return was.key;
    const key = getCacheKey.call(this, force, ignores);
    if (!ignores) kept.set(this, { lights, version: this.version, key });
    return key;
  };
}

interface Range { start: number; count: number; listed?: number }
/**
 * `turn`: how often the list was emptied; a range is on it when `listed` says the same. It belongs to the list: three
 * copies a group for each object with the same shader, and the copies share one list and one cache of ranges.
 */
type RangeList = Range[] & { turn?: number };
interface UniformsGroup {
  _updateRangeCache: Map<number, Range>;
  updateRanges: RangeList;
  addUniformUpdateRange(u: { index: number; offset: number; itemSize: number }): void;
  clearUpdateRanges(): void;
}

const quietGroups = new WeakSet<object>();

/** The uniform buffers' part, on the class of `group` that has the lists. */
function quietRanges(group: object): void {
  let proto = Object.getPrototypeOf(group) as UniformsGroup | null;
  while (proto && !Object.hasOwn(proto, 'addUniformUpdateRange')) proto = Object.getPrototypeOf(proto) as UniformsGroup | null;
  if (!proto || quietGroups.has(proto)) return;
  quietGroups.add(proto);
  proto.addUniformUpdateRange = function ({ index, offset, itemSize }) {
    const list = this.updateRanges, turn = list.turn ?? 0;
    let range = this._updateRangeCache.get(index);
    if (!range) this._updateRangeCache.set(index, (range = { start: 0, count: 0, listed: -1 }));
    if (range.listed === turn) return;
    range.start = offset;
    range.count = itemSize;
    range.listed = turn;
    list.push(range);
  };
  proto.clearUpdateRanges = function () {
    const list = this.updateRanges;
    list.turn = (list.turn ?? 0) + 1;
    list.length = 0;
  };
}

interface RenderObject {
  material: { isShadowPassMaterial?: boolean };
  camera: { isArrayCamera?: boolean; cameras?: unknown[] };
  object: { receiveShadow: boolean };
  scene: object;
  lightsNode: object;
  renderer: { contextNode: { id: number; version: number } };
  _nodes: { getCacheKey(scene: object, lights: object): number };
  /** What {@link keepObjectKeys} last hashed, and what came out. */
  keyOf?: { nodes: number; cameras: number; shadow: boolean; context: number; version: number; key: number };
  getDynamicCacheKey(): number;
}

function keepObjectKeys(proto: RenderObject): void {
  const { getDynamicCacheKey } = proto;
  proto.getDynamicCacheKey = function () {
    const { contextNode } = this.renderer, was = this.keyOf;
    const nodes = this.material.isShadowPassMaterial === true ? 0 : this._nodes.getCacheKey(this.scene, this.lightsNode);
    const cameras = this.camera.isArrayCamera ? this.camera.cameras!.length : -1, shadow = !!this.object.receiveShadow;
    if (quietFrames.enabled && was && was.nodes === nodes && was.cameras === cameras && was.shadow === shadow && was.context === contextNode.id && was.version === contextNode.version) return was.key;
    const key = getDynamicCacheKey.call(this);
    this.keyOf = { nodes, cameras, shadow, context: contextNode.id, version: contextNode.version, key };
    return key;
  };
}

const installed = new WeakSet<object>();

/** Install all of them on `renderer`; again on the same one does nothing. */
export function installQuietFrames(renderer: THREE.WebGPURenderer): void {
  const bindings = (renderer as unknown as { _bindings?: Bindings })._bindings;
  if (!bindings || typeof bindings._update !== 'function' || installed.has(bindings)) return;
  installed.add(bindings);
  const theirs = bindings._update;
  let ranges = false;
  bindings._update = function (group, all) {
    if (quietFrames.enabled && !ranges) {
      const g = group.bindings.find((b) => !!b && typeof b === 'object' && 'addUniformUpdateRange' in b);
      if (g) {
        ranges = true;
        quietRanges(g);
        // Once UniformsGroup is patched, stop wrapping `_update` so r188 runs directly.
        bindings._update = theirs;
      }
    }
    return theirs.call(this, group, all);
  };
  const { updateForRender } = bindings;
  if (typeof updateForRender === 'function') {
    bindings.updateForRender = function (o) {
      // (The class isn't exported: it is found on the first object drawn.)
      const proto = Object.getPrototypeOf(o) as RenderObject;
      if (Object.hasOwn(proto, 'getDynamicCacheKey') && !installed.has(proto)) {
        installed.add(proto);
        keepObjectKeys(proto);
      }
      bindings.updateForRender = updateForRender;
      updateForRender.call(this, o);
    };
  }
  const lights = (THREE as unknown as { LightsNode?: { prototype: LightsNode } }).LightsNode?.prototype;
  if (lights && !installed.has(lights)) {
    installed.add(lights);
    keepLightKeys(lights);
  }
}
