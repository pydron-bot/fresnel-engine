/**
 * What three r186 makes anew for every object it draws, and throws away in the same frame: a phone's browser stops the
 * page to collect it. Curbside on `phone`, along the seafront, about 90 objects drawn (`scripts/curbside-counts.mjs`):
 *  1. The key of an object's textures (`Bindings._update`), put together from their numbers each time it is drawn and
 *     only read when its bind group has to be made again. Here it is put together then.
 *  2. The key of the lights (`LightsNode.getCacheKey(true)`), once for every pass: the whole tree below the node is
 *     listed again, though only the lights themselves can have changed. Here the tree is listed again when they have.
 *  3. A uniform buffer's list of what changed: a set of its own beside the list, emptied and filled each time, and a
 *     new view of the buffer for every whole number. Here the ranges know themselves whether they are in the list, and
 *     a buffer keeps its two views.
 *  4. The key that says whether an object's shader still fits (`RenderObject.getDynamicCacheKey`), hashed from a list
 *     made for it, for every object in every pass. Here it is hashed again when something in the list has changed.
 *
 * What is sent and drawn stays the same. Reaches into three r186's internals; what it doesn't find, it leaves alone.
 * Install once per renderer, after `init` (`createGpuRenderer` does).
 */
import * as THREE from 'three/webgpu';

interface Texture { id: number; version: number; isStorageTexture?: boolean; mipmapsAutoUpdate?: boolean }
interface Binding {
  isStorageBuffer?: boolean;
  isUniformBuffer?: boolean;
  isSampledTexture?: boolean;
  isSampler?: boolean;
  isBuffer?: boolean;
  attribute: { id: number; isIndirectStorageBufferAttribute?: boolean };
  texture: Texture;
  generation?: number;
  samplerKey?: string;
  store?: boolean;
  updateRanges: unknown[];
  update(): boolean;
  clearUpdateRanges(): void;
}
interface BindGroup { bindings: Binding[] }
interface Backend {
  get(o: object): { attribute?: object; externalTexture?: unknown };
  updateBinding(b: Binding): void;
  updateBindings(group: BindGroup, all: BindGroup[], cacheKey: string, version: number): void;
  generateMipmaps(t: Texture): void;
}
interface Bindings {
  backend: Backend;
  nodes: { updateGroup(b: Binding): boolean };
  attributes: { update(a: object, type: number): void };
  textures: {
    get(t: Texture): { generation?: number; bindGroups: Set<BindGroup>; isDefaultTexture?: boolean };
    updateTexture(t: Texture): void;
    updateSampler(b: Binding): string;
    needsMipmaps(t: Texture): boolean;
  };
  get(t: Texture): { needsMipmap?: boolean };
  _update(group: BindGroup, all: BindGroup[]): void;
  updateForRender(o: RenderObject): void;
}

/** three's `AttributeType` (not exported). */
const STORAGE = 3, INDIRECT = 4;

/** Live switch (A/B measurements): false does as three does. */
export const quietFrames = { enabled: true };

/** The key a bind group is kept under, as three writes it: '' when one of its textures isn't there yet. */
function cacheKeyOf(b: Bindings, group: BindGroup): { key: string; version: number } {
  let key = '', version = 0, whole = true;
  for (const binding of group.bindings) {
    if (binding.isStorageBuffer) key += `${binding.attribute.id},`;
    if (binding.isUniformBuffer || !binding.isSampledTexture) continue;
    const { texture } = binding;
    if (b.backend.get(texture).externalTexture !== undefined || b.textures.get(texture).isDefaultTexture) whole = false;
    else {
      key += `${texture.id},`;
      version += texture.version;
    }
  }
  return { key: whole ? key : '', version };
}

/** three's `Bindings._update` (r186), but for the key. */
function update(this: Bindings, group: BindGroup, all: BindGroup[]): void {
  const { backend, textures } = this;
  let again = false;
  for (const binding of group.bindings) {
    if (this.nodes.updateGroup(binding) === false) continue;
    if (binding.isStorageBuffer) {
      const { attribute } = binding, data = backend.get(binding);
      this.attributes.update(attribute, attribute.isIndirectStorageBufferAttribute ? INDIRECT : STORAGE);
      if (data.attribute !== attribute) {
        data.attribute = attribute;
        again = true;
      }
    }
    if (binding.isUniformBuffer) {
      if (binding.update()) backend.updateBinding(binding);
    } else if (binding.isSampledTexture) {
      const updated = binding.update(), { texture } = binding, data = textures.get(texture);
      if (updated) {
        textures.updateTexture(texture);
        if (binding.generation !== data.generation) {
          binding.generation = data.generation;
          again = true;
        }
        data.bindGroups.add(group);
      }
      if (texture.isStorageTexture === true && texture.mipmapsAutoUpdate === true) {
        const own = this.get(texture);
        if (binding.store === true) own.needsMipmap = true;
        else if (textures.needsMipmaps(texture) && own.needsMipmap === true) {
          backend.generateMipmaps(texture);
          own.needsMipmap = false;
        }
      }
    } else if (binding.isSampler && binding.update()) {
      const key = textures.updateSampler(binding);
      if (binding.samplerKey !== key) {
        binding.samplerKey = key;
        again = true;
      }
    }
    if (binding.isBuffer && binding.updateRanges.length > 0) binding.clearUpdateRanges();
  }
  if (!again) return;
  const { key, version } = cacheKeyOf(this, group);
  backend.updateBindings(group, all, key, version);
}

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
  buffer: Float32Array;
  addUniformUpdateRange(u: { index: number; offset: number; itemSize: number }): void;
  clearUpdateRanges(): void;
  _getBufferForType(type: string): Float32Array | Int32Array | Uint32Array;
}

const quietGroups = new WeakSet<object>();

/** The uniform buffers' part, on the class of `group` that has the lists. */
function quietRanges(group: object): void {
  let proto = Object.getPrototypeOf(group) as UniformsGroup | null;
  while (proto && !Object.hasOwn(proto, 'addUniformUpdateRange')) proto = Object.getPrototypeOf(proto) as UniformsGroup | null;
  if (!proto || quietGroups.has(proto) || !Object.hasOwn(proto, '_getBufferForType')) return;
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
  const views = new WeakMap<ArrayBufferLike, { int: Int32Array; uint: Uint32Array }>();
  proto._getBufferForType = function (type) {
    const whole = type.startsWith('u') ? 'uint' : type.startsWith('i') ? 'int' : null;
    if (!whole) return this.buffer;
    const { buffer } = this.buffer;
    let v = views.get(buffer);
    if (!v) views.set(buffer, (v = { int: new Int32Array(buffer), uint: new Uint32Array(buffer) }));
    return v[whole];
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
    if (!quietFrames.enabled) return theirs.call(this, group, all);
    if (!ranges) {
      const g = group.bindings.find((b) => 'addUniformUpdateRange' in b);
      if (g) {
        ranges = true;
        quietRanges(g);
      }
    }
    update.call(this, group, all);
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
