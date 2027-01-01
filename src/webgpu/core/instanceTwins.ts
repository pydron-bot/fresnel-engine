/**
 * One shader build for all the instanced meshes that draw one material alike.
 *
 * three r186 builds a mesh's shader (on the main thread, tens of ms on a phone) and keeps the result for the meshes
 * after it, except instanced ones: each is given a build of its own, because the result holds that mesh's matrices
 * and colours. The code is the same: Curbside built 397 shaders while loading to get 123.
 *
 * Here the second mesh gets the first one's result with its own matrices and colours put in, and its own copy of last
 * frame's matrices where there are motion vectors. Only where that is all there is to it: the same material and
 * everything else three goes by, and nothing else of the first mesh's in the result (`range()` makes values per copy).
 * Anything else is built as three does.
 *
 * WebGPU reads the matrices from a storage buffer (`stableShaders.ts`). WebGL 2 has none, and three writes the number
 * of copies into the code: here it reads the matrices as instanced vertex attributes, as three does for a mesh with
 * more copies than fit a uniform buffer. That takes 4 attributes (8 with motion vectors) of the 16 many devices have,
 * so a shader that would need more than there are is built three's own way.
 */
import * as THREE from 'three/webgpu';
import { textureMatrix, uniform } from 'three/tsl';
import { STABLE, stabilizeInstances } from './stableShaders';
import { hasTwinShape, idOf, materialShape, twinSlotsOf, UNIFORM_ONLY_NUMBERS } from './twinShape';
import { fxOf } from './shaderfx';

interface Range { start: number; count: number }
interface Attribute {
  array: Float32Array; version: number; usage: number; count: number; updateRanges: Range[];
  clearUpdateRanges(): void; clone(): Attribute;
  isInstancedBufferAttribute?: boolean; isInterleavedBufferAttribute?: boolean; offset?: number;
}
interface ValueNode { value?: unknown; isArrayBufferNode?: boolean }
/** A buffer's `nodeUniform` is the node itself (a plain uniform's is a wrapper round it). */
interface Binding { isStorageBuffer?: boolean; isNodeUniformBuffer?: boolean; nodeUniform?: ValueNode; clone(): Binding }
interface Group { name: string; bindings: (Binding & { groupNode?: { shared?: boolean } })[] }
interface NodeAttribute { name: string; type: string; node?: { attribute?: Attribute } | null }
export interface BuiltState {
  vertexShader: string; fragmentShader: string; computeShader: string;
  nodeAttributes: NodeAttribute[]; bindings: Group[];
  updateNodes: object[]; updateBeforeNodes: object[]; updateAfterNodes: object[];
  observer: unknown; hardwareClipping: boolean; transforms: unknown[]; usedTimes: number;
}
interface RenderObject { object: THREE.Mesh; material: THREE.Material; geometry?: THREE.BufferGeometry; scene?: THREE.Scene; getCacheKey(): number }
interface Nodes {
  get(o: object): { nodeBuilderState?: BuiltState; cacheKeyVersion?: number; cacheKey?: string };
  nodeBuilderCache: Map<unknown, BuiltState>;
  getForRenderCacheKey(r: RenderObject): unknown;
  getForRender(r: RenderObject, useAsync?: boolean): BuiltState | Promise<BuiltState>;
}
interface Builder { needsPreviousData(): boolean; updateAfterNodes: object[] }
interface EventNodes { new (type: string, f: () => void): object; BEFORE_FRAME: string; BEFORE_OBJECT: string; AFTER_OBJECT: string }
const Events = (): EventNodes => (THREE as unknown as { EventNode: EventNodes }).EventNode;

const matricesOf = (mesh: THREE.InstancedMesh) => mesh.instanceMatrix as unknown as Attribute;
const coloursOf = (mesh: THREE.InstancedMesh) => mesh.instanceColor as unknown as Attribute | null;

/** Last frame's matrices of a mesh, by its matrices: one copy for all its shaders, whoever builds them. */
const lastMatrices = new WeakMap<Attribute, Attribute>();
function lastOf(matrices: Attribute, clone = matrices.clone): Attribute {
  let last = lastMatrices.get(matrices);
  if (!last) {
    last = clone.call(matrices);
    last.count = last.array.length / 16;
    lastMatrices.set(matrices, last);
  }
  return last;
}

/**
 * What a vertex shader reads as attributes is another view of the mesh's own numbers: the colours, and on WebGL 2 the
 * matrices, a column to an attribute. One view for all the shaders of a mesh, so it is uploaded once.
 */
const colourViews = new WeakMap<Attribute, Attribute>();
/** The numbers each of these attributes is a view of. */
const sources = new WeakMap<object, Attribute>();
function colourView(colours: Attribute): Attribute {
  let view = colourViews.get(colours);
  if (!view) {
    view = new THREE.InstancedBufferAttribute(colours.array, 3).setUsage(colours.usage as THREE.Usage) as unknown as Attribute;
    view.version = colours.version;
    colourViews.set(colours, view);
    sources.set(view, colours);
  }
  return view;
}
const columnViews = new WeakMap<Attribute, { buffer: Attribute; columns: Attribute[] }>();
function columnView(matrices: Attribute): { buffer: Attribute; columns: Attribute[] } {
  let view = columnViews.get(matrices);
  if (!view) {
    const buffer = new THREE.InstancedInterleavedBuffer(matrices.array, 16, 1).setUsage(matrices.usage as THREE.Usage);
    buffer.version = matrices.version;
    const columns = [0, 4, 8, 12].map((offset) => Object.assign(new THREE.InterleavedBufferAttribute(buffer, 4, offset), { isInstancedBufferAttribute: true }));
    view = { buffer: buffer as unknown as Attribute, columns: columns as unknown as Attribute[] };
    columnViews.set(matrices, view);
    for (const column of columns) sources.set(column, matrices);
  }
  return view;
}

/** So many separate changes wait for the next upload at most; past that, everything is sent. */
const RANGES = 16;
/** A changed mesh's numbers are due for upload through its view. What it was due before that and is not drawn yet, too. */
function keepUp(source: Attribute, view: Attribute): void {
  if (view.version === source.version) return;
  const all = { start: 0, count: source.array.length };
  view.updateRanges.push(...(source.updateRanges.length ? source.updateRanges : [all]));
  if (view.updateRanges.length > RANGES) view.updateRanges.splice(0, Infinity, all);
  source.clearUpdateRanges();
  view.version = source.version;
}
/**
 * {@link keepUp} for all of a mesh's views a shader reads: before each draw of the mesh, as it may be moved between two
 * renders of one frame; last frame's matrices before its first in a frame, as they are this frame's from then on.
 */
function keepUpEvents(state: BuiltState, mesh: THREE.InstancedMesh): object[] {
  const matrices = matricesOf(mesh);
  const colours = coloursOf(mesh);
  const last = lastMatrices.get(matrices);
  const reads = (view?: Attribute) => state.nodeAttributes.some((a) => view !== undefined && a.node?.attribute === view);
  const events: object[] = [];
  const keep = (when: string, source: Attribute, view: Attribute) => events.push(new (Events())(when, () => keepUp(source, view)));
  if (colours && reads(colourViews.get(colours))) keep(Events().BEFORE_OBJECT, colours, colourViews.get(colours)!);
  for (const m of last ? [matrices, last] : [matrices]) {
    const view = columnViews.get(m);
    if (reads(view?.columns[0])) keep(m === last ? Events().BEFORE_FRAME : Events().BEFORE_OBJECT, m, view!.buffer);
  }
  return events;
}

/** Which of a mesh's views `attribute` is, whoever made it. */
function viewOf(attribute: Attribute, mesh: THREE.InstancedMesh): Attribute | null {
  const matrices = matricesOf(mesh);
  const colours = coloursOf(mesh);
  if (colours && attribute.array === colours.array) return colourView(colours);
  if (!attribute.isInterleavedBufferAttribute) return null;
  for (const m of [matrices, lastMatrices.get(matrices)]) if (m && attribute.array === m.array) return columnView(m).columns[attribute.offset! / 4];
  return null;
}

/** Give a build three made for `mesh` the views all its other shaders read. */
function useViews(state: BuiltState, mesh: THREE.InstancedMesh): BuiltState {
  for (const { node } of state.nodeAttributes) {
    // r188 binds ReferenceBufferAttributeNodes per object dynamically; never overwrite them with one mesh's view.
    if ((node as { isReferenceBufferAttributeNode?: boolean } | null | undefined)?.isReferenceBufferAttributeNode) continue;
    const view = node?.attribute && viewOf(node.attribute, mesh);
    if (view) node.attribute = view;
  }
  // Before three's own event, which would clear what is due when it finds the mesh changed.
  state.updateBeforeNodes.unshift(...keepUpEvents(state, mesh));
  return state;
}

/**
 * three's `instance()` keeps last frame's matrices after each draw of the mesh it built for: on another mesh it finds
 * none, and throws. Its event is the node made right after it asked whether last frame is needed. (Noted by a build's
 * list of after-draw nodes: TSL hands out the builder behind a proxy, a new one each time.)
 */
const askedAt = new WeakMap<object, Set<number>>();
let watching = false;
function watchLastFrames(): void {
  const proto = (THREE as unknown as { NodeBuilder?: { prototype: Builder } }).NodeBuilder?.prototype;
  if (watching || typeof proto?.needsPreviousData !== 'function') return;
  watching = true;
  const needsPreviousData = proto.needsPreviousData;
  proto.needsPreviousData = function (this: Builder) {
    const needed = needsPreviousData.call(this);
    if (needed) {
      if (!askedAt.has(this.updateAfterNodes)) askedAt.set(this.updateAfterNodes, new Set());
      askedAt.get(this.updateAfterNodes)!.add(new THREE.Node().id);
    }
    return needed;
  };
}
/** What a build does after each draw of its mesh, and which of it is {@link watchLastFrames three's own}. */
function afterDraw(state: BuiltState): { events: object[]; own: object[] } {
  const events = state.updateAfterNodes.filter((n) => (n as { eventType?: string }).eventType === Events().AFTER_OBJECT);
  const asked = askedAt.get(state.updateAfterNodes);
  return { events, own: events.filter((n) => asked?.has((n as { id: number }).id - 1)) };
}
/** What `state` does after each draw, with three's own part of it done for the mesh with these matrices. */
function keepingLast(state: BuiltState, matrices: Attribute): object[] {
  const { own } = afterDraw(state);
  return state.updateAfterNodes.map((n) => (!own.includes(n) ? n : new (Events())(Events().AFTER_OBJECT, () => {
    const last = lastOf(matrices);
    last.array.set(matrices.array);
    last.version = matrices.version;
  })));
}

const own = (group: Group) => group.bindings[0]?.groupNode?.shared !== true;
const valueOf = (b: Binding) => b.nodeUniform?.value as (Attribute & Record<string, unknown>) | undefined;

interface Parts { bindings: Map<Binding, 'now' | 'last'>; attributes: Set<NodeAttribute>; refPrev: boolean }
/**
 * {@link partsOf} a build, from when it was made. r188 points a build's storage buffers at whichever mesh is drawn with
 * it, so from the first draw of another mesh on they no longer tell whose they were.
 */
const builtParts = new WeakMap<BuiltState, Parts | null>();

/** What in `state` belongs to the mesh it was built for (what is read, where); null where that is more than can be put in for another. */
function partsOf(state: BuiltState, mesh: THREE.InstancedMesh): Parts | null {
  const matrices = matricesOf(mesh);
  const last = lastMatrices.get(matrices);
  const bindings = new Map<Binding, 'now' | 'last'>();
  const attributes = new Set<NodeAttribute>();
  const columns = { now: 0, last: 0 };
  let refPrev = false;
  for (const group of state.bindings) {
    if (!own(group)) continue;
    for (const b of group.bindings) {
      const value = valueOf(b);
      const which = value && (value === matrices ? 'now' : value === last ? 'last' : null);
      if (which) {
        bindings.set(b, which);
        columns[which] += 4;
      // Another mesh's matrices, or numbers made for this one (a `uniformArray` is the material's, or the lights').
      } else if (value?.[STABLE] === true || (b.isNodeUniformBuffer && b.nodeUniform?.isArrayBufferNode !== true)) return null;
    }
  }
  for (const a of state.nodeAttributes) {
    const node = a.node as { attribute?: Attribute; isReferenceBufferAttributeNode?: boolean; referenceNode?: { property?: string } } | null | undefined;
    if (node?.isReferenceBufferAttributeNode) {
      const prop = node.referenceNode?.property;
      if (prop === 'instanceMatrix') columns.now++;
      else if (prop === 'previousInstanceMatrix') { columns.last++; refPrev = true; }
      // `instanceColor` (and any other ReferenceBufferAttributeNode) is bound dynamically per object by r188's RenderObject.
      continue;
    }
    const attribute = node?.attribute;
    if (!attribute) continue;
    if (viewOf(attribute, mesh)) {
      attributes.add(a);
      if (attribute.array === matrices.array) columns.now++;
      else if (attribute.array === last?.array) columns.last++;
    } else if (attribute.isInstancedBufferAttribute) return null;
  }
  const { events, own: [three] } = afterDraw(state);
  if (three ? events.length > 1 || (!last && !refPrev) : events.length > 0 || columns.last > 0) return null;
  const colours = attributes.size - [...attributes].filter((a) => a.node!.attribute!.isInterleavedBufferAttribute).length;
  return columns.now === 4 && (columns.last === 4 || columns.last === 0) && colours <= 1 ? { bindings, attributes, refPrev } : null;
}

interface UniformEntry {
  name?: string;
  nodeUniform?: ValueNode & { node?: object };
}
interface GroupBinding extends Binding {
  isNodeUniformsGroup?: boolean;
  uniforms?: UniformEntry[];
  textureNode?: { value?: unknown };
  isNodeSampler?: boolean;
}

interface TextureNode {
  isTextureNode?: boolean; value: THREE.Texture; referenceNode: TextureNode | null; updateType: string;
  _matrixUniform: object | null; _flipYUniform: object | null;
}
/**
 * A node that reads a picture sets two uniforms of its own before each draw: how the picture lies on the surface, and
 * which way up it is. three makes them while it builds, so a material that is given a build has none yet. Here the other
 * picture gets its own, or it would lie as the first one does.
 */
function exchangePicture(node: TextureNode, nodeSwap: Map<object, object>, texSwap: Map<object, object>): void {
  let other = nodeSwap.get(node) as TextureNode | undefined;
  if (!other) {
    // Read through a copy of the slot's node (`texture(t).sample(uv)`), or by a node that isn't at hand.
    const reference = node.referenceNode && nodeSwap.get(node.referenceNode);
    const picture = texSwap.get(node.value);
    if (!reference && !picture) return;
    const own = { referenceNode: reference ?? null, _value: picture ?? null, _matrixUniform: null, _flipYUniform: null };
    other = Object.assign(Object.create(node) as TextureNode, own);
    nodeSwap.set(node, other);
  }
  // (Never built itself, it isn't due for updates either.)
  other.updateType = node.updateType;
  if (node._matrixUniform) nodeSwap.set(node._matrixUniform, other._matrixUniform ??= uniform(other.value.matrix));
  if (node._flipYUniform) {
    nodeSwap.set(node._flipYUniform, other._flipYUniform ??= uniform(false, 'bool').onObjectUpdate(() => {
      const tx = other!.value as THREE.Texture & { isRenderTargetTexture?: boolean; isFramebufferTexture?: boolean; isDepthTexture?: boolean };
      return (typeof ImageBitmap !== 'undefined' && tx.image instanceof ImageBitmap && tx.flipY === true)
        || tx.isRenderTargetTexture === true || tx.isFramebufferTexture === true || tx.isDepthTexture === true;
    }));
  }
  // r188 keys `_uvMatrices` by the base TextureNode or raw Texture via `textureMatrix()`.
  const tMat = textureMatrix as (v: unknown) => object;
  nodeSwap.set(tMat(node), tMat(other));
  if (node.value) {
    const swappedTex = texSwap.get(node.value);
    if (swappedTex) nodeSwap.set(tMat(node.value), tMat(swappedTex));
  }
}

/** What a reference node (`reference()`, `materialReference()`) reads from, where that is always the same object. */
function refersTo(node: object): object | null {
  return 'reference' in node ? (node as { object?: object | null }).object ?? null : null;
}

/** Shared material-binding swap used by both instanced and static mesh build reuse. */
function buildMaterialSwap(state: BuiltState, fm: THREE.Material | undefined, tm: THREE.Material | undefined): { nodeSwap: Map<object, object>; texSwap: Map<object, object> } | null {
  const nodeSwap = new Map<object, object>();
  const texSwap = new Map<object, object>();
  if (fm === undefined || tm === undefined || fm === tm) return { nodeSwap, texSwap };
  const { nodes: fn, textures: ft } = twinSlotsOf(fm);
  const { nodes: tn, textures: tt } = twinSlotsOf(tm);
  if (fn.length !== tn.length || ft.length !== tt.length) return null;
  for (let i = 0; i < fn.length; i++) {
    if (fn[i] === tn[i]) continue;
    nodeSwap.set(fn[i], tn[i]);
  }
  for (let i = 0; i < ft.length; i++) if (ft[i] !== tt[i]) texSwap.set(ft[i], tt[i]);
  for (const node of state.updateNodes as TextureNode[]) if (node.isTextureNode) exchangePicture(node, nodeSwap, texSwap);
  // r188 no longer lists TextureNode directly in `updateNodes`; discover textures from `state.bindings` too!
  for (const group of state.bindings) {
    for (const b of group.bindings as GroupBinding[]) {
      const tn = b.textureNode as TextureNode | undefined;
      if (tn?.isTextureNode) exchangePicture(tn, nodeSwap, texSwap);
    }
  }
  // r188 stores texture UV matrices in standalone `UniformNode`s keyed via `textureMatrix(base)`.
  const texMatrixNodes = state.updateNodes.filter((n) => (n as { value?: { isMatrix3?: boolean } }).value?.isMatrix3 === true);
  if (texMatrixNodes.length > 0) {
    const tMat = textureMatrix as (v: unknown) => object;
    const extraPairs: Array<[object, object]> = [];
    for (const [oldTex, newTex] of texSwap) {
      if ((oldTex as { isTexture?: boolean }).isTexture && (newTex as { isTexture?: boolean }).isTexture) {
        const um = tMat(oldTex);
        if (texMatrixNodes.includes(um)) extraPairs.push([um, tMat(newTex)]);
      }
    }
    for (const [oldNode, newNode] of nodeSwap) {
      const base = (oldNode as { isTextureNode?: boolean; getBase?(): unknown });
      const newBase = (newNode as { isTextureNode?: boolean; getBase?(): unknown });
      if (base.isTextureNode && newBase.isTextureNode && typeof base.getBase === 'function' && typeof newBase.getBase === 'function') {
        const um = tMat(base.getBase());
        if (texMatrixNodes.includes(um)) extraPairs.push([um, tMat(newBase.getBase())]);
      }
    }
    for (const [oldUm, newUm] of extraPairs) nodeSwap.set(oldUm, newUm);
  }
  // A group all shaders have in common (`uniform.setGroup(renderGroup)`) stays as it is: nothing in it can be exchanged.
  for (const group of state.bindings) {
    if (own(group)) continue;
    for (const b of group.bindings as GroupBinding[]) {
      if (b.uniforms?.some((u) => u.nodeUniform?.node && nodeSwap.has(u.nodeUniform.node))) return null;
      const tex = b.textureNode as { value?: object; referenceNode?: object } | undefined;
      if (tex && (nodeSwap.has(tex) || (tex.referenceNode && nodeSwap.has(tex.referenceNode)) || (tex.value && texSwap.has(tex.value)))) return null;
    }
  }
  // A reference to the first material itself (three's own look up the material being drawn).
  if ([...state.updateNodes, ...state.updateBeforeNodes].some((n) => refersTo(n) === fm)) return null;
  return { nodeSwap, texSwap };
}

function swapGroupBinding(b: Binding, nodeSwap: Map<object, object>, texSwap: Map<object, object>): Binding {
  const gb = b as GroupBinding;
  if (gb.isNodeUniformsGroup && Array.isArray(gb.uniforms)) {
    let changed = false;
    const uniforms = gb.uniforms.map((u) => {
      const origNode = u.nodeUniform?.node;
      const nextNode = origNode ? nodeSwap.get(origNode) : undefined;
      if (!nextNode) return u;
      changed = true;
      const target = nextNode as ValueNode;
      return Object.assign(Object.create(Object.getPrototypeOf(u)), u, {
        nodeUniform: Object.create(u.nodeUniform!, {
          node: { value: target, writable: true, enumerable: true },
          value: { get: () => target.value, set: (v: unknown) => { target.value = v; }, enumerable: true },
        }),
      });
    });
    if (!changed) return b;
    return Object.assign(Object.create(Object.getPrototypeOf(gb)), gb, { uniforms });
  }
  if (gb.textureNode) {
    const tnObj = gb.textureNode as { value?: unknown; referenceNode?: object };
    let nextNode = nodeSwap.get(gb.textureNode) as { value?: unknown } | undefined;
    if (!nextNode && tnObj.referenceNode) {
      const nextRef = nodeSwap.get(tnObj.referenceNode) as { value?: unknown } | undefined;
      if (nextRef) {
        nextNode = Object.create(gb.textureNode, {
          referenceNode: { value: nextRef, writable: true, enumerable: true },
          value: { get: () => nextRef.value, set: (v: unknown) => { nextRef.value = v; }, enumerable: true },
        });
      }
    }
    if (nextNode) return Object.assign(gb.clone(), { textureNode: nextNode, _texture: nextNode.value });
    const curTex = tnObj.value as object | undefined;
    const nextTex = curTex ? texSwap.get(curTex) : undefined;
    if (nextTex) {
      const tn = Object.create(gb.textureNode, { value: { value: nextTex, writable: true, enumerable: true }, _value: { value: nextTex, writable: true, enumerable: true } });
      return Object.assign(gb.clone(), { textureNode: tn, _texture: nextTex });
    }
  }
  return b;
}

/** Reuse a non-instanced mesh's shader build for another non-instanced mesh sharing the same shape and layout. */
export function staticTwinState(state: BuiltState, from: THREE.Mesh, to: THREE.Mesh, fromMat?: THREE.Material, toMat?: THREE.Material): BuiltState | null {
  for (const group of state.bindings) {
    if (!own(group)) continue;
    for (const b of group.bindings) {
      const value = valueOf(b);
      if (b.isStorageBuffer || value?.[STABLE] === true || (b.isNodeUniformBuffer && b.nodeUniform?.isArrayBufferNode !== true)) return null;
    }
  }
  for (const a of state.nodeAttributes) {
    if (a.node?.attribute?.isInstancedBufferAttribute) return null;
  }
  if (afterDraw(state).events.length > 0) return null;
  if ([...state.updateNodes, ...state.updateBeforeNodes].some((n) => refersTo(n) === from)) return null;
  const fm = fromMat ?? (Array.isArray(from.material) ? undefined : from.material);
  const tm = toMat ?? (Array.isArray(to.material) ? undefined : to.material);
  const diffMat = fm !== undefined && tm !== undefined && fm !== tm;
  const swap = buildMaterialSwap(state, fm, tm);
  if (!swap) return null;
  const { nodeSwap, texSwap } = swap;
  if (!diffMat || (!nodeSwap.size && !texSwap.size)) {
    // Nothing of the first mesh or material is baked into bindings or attributes; safe to share directly.
    const State = state.constructor as new (...a: unknown[]) => BuiltState;
    return new State(state.vertexShader, state.fragmentShader, state.computeShader, state.nodeAttributes, state.bindings,
      state.updateNodes, state.updateBeforeNodes, state.updateAfterNodes, state.observer, state.hardwareClipping, state.transforms);
  }
  const bindings = state.bindings.map((group) => {
    if (!own(group)) return group;
    const copy = Object.assign(Object.create(Object.getPrototypeOf(group)), group) as Group;
    copy.bindings = group.bindings.map((b) => swapGroupBinding(b, nodeSwap, texSwap));
    return copy;
  });
  const swapList = (list: object[]) => list.map((n) => nodeSwap.get(n) ?? n);
  const State = state.constructor as new (...a: unknown[]) => BuiltState;
  return new State(state.vertexShader, state.fragmentShader, state.computeShader, state.nodeAttributes, bindings,
    swapList(state.updateNodes), swapList(state.updateBeforeNodes), state.updateAfterNodes, state.observer, state.hardwareClipping, state.transforms);
}

/** `state`, built for `from`, for `to`; null where it can't be. */
export function twinState(state: BuiltState, from: THREE.InstancedMesh, to: THREE.InstancedMesh, fromMat?: THREE.Material, toMat?: THREE.Material): BuiltState | null {
  const known = builtParts.get(state);
  const parts = known !== undefined ? known : partsOf(state, from);
  if (!parts || (from.instanceColor && !to.instanceColor)) return null;
  const fm = fromMat ?? (Array.isArray(from.material) ? undefined : from.material);
  const tm = toMat ?? (Array.isArray(to.material) ? undefined : to.material);
  const diffMat = fm !== undefined && tm !== undefined && fm !== tm;
  const swap = buildMaterialSwap(state, fm, tm);
  if (!swap) return null;
  const { nodeSwap, texSwap } = swap;
  const now = matricesOf(to);
  const last = afterDraw(state).own.length ? lastOf(now) : null;
  const bindings = state.bindings.map((group) => {
    if (!own(group)) return group;
    const copy = Object.assign(Object.create(Object.getPrototypeOf(group)), group) as Group;
    copy.bindings = group.bindings.map((b) => {
      const which = parts.bindings.get(b);
      if (which) {
        const value = which === 'now' ? now : last!;
        return Object.assign(b.clone(), {
          nodeUniform: Object.create(b.nodeUniform!, { value: { value, writable: true, enumerable: true } }),
          _attribute: value,
          _buffer: value.array,
        });
      }
      if (!diffMat || (!nodeSwap.size && !texSwap.size)) return b;
      return swapGroupBinding(b, nodeSwap, texSwap);
    });
    return copy;
  });
  const colours = coloursOf(from);
  const viewFor = (a: Attribute): Attribute => {
    if (colours && a.array === colours.array) return colourView(coloursOf(to)!);
    return columnView(a.array === matricesOf(from).array ? now : last!).columns[a.offset! / 4];
  };
  const nodeAttributes = state.nodeAttributes.map((a) => (parts.attributes.has(a)
    ? Object.assign(Object.create(Object.getPrototypeOf(a)), a, { node: Object.create(a.node!, { attribute: { value: viewFor(a.node!.attribute!), writable: true, enumerable: true } }) }) as NodeAttribute
    : a));
  const swapList = (list: object[]) => (!nodeSwap.size ? list : list.map((n) => nodeSwap.get(n) ?? n));
  const State = state.constructor as new (...a: unknown[]) => BuiltState;
  const twin = new State(state.vertexShader, state.fragmentShader, state.computeShader, nodeAttributes, bindings, swapList(state.updateNodes),
    swapList(state.updateBeforeNodes), parts.refPrev ? state.updateAfterNodes : keepingLast(state, now), state.observer, state.hardwareClipping, state.transforms);
  twin.updateBeforeNodes = [...keepUpEvents(twin, to), ...swapList(state.updateBeforeNodes)];
  return twin;
}

/** Everything three goes by, but for which mesh it is; and what that covered for: the parts a mesh may lack. */
function twinKey(r: RenderObject, nodes: Nodes, isWebGPU: boolean, shape: string | null, stripUv = false, sceneEnv: THREE.Texture | null = null): string {
  const { object, material } = r;
  const inst = object as THREE.InstancedMesh;
  const { uuid } = object;
  const c = inst.isInstancedMesh ? inst.instanceColor : null;
  const m = inst.isInstancedMesh ? inst.instanceMatrix : null;
  // The nodes of a material that says its shape (via `declareTwinShape` or `shaderfx`) are left to that.
  // (three keys them by what they are, not what they write.)
  const hasFx = !Array.isArray(material) && (fxOf(material)?.features().length ?? 0) > 0;
  const isShadow = shape !== null && (shape.startsWith('shadow|') || shape.startsWith('shadow-whole|'));
  // `ShadowMaterial` is `scene.overrideMaterial`, so r188 returns a fresh `NodeMaterial<hash>` from
  // `customProgramCacheKey()`; `shape` already encodes its `(colorNode, depthNode, positionNode)` identity.
  const swapped = shape !== null && (hasTwinShape(material) || hasFx || isShadow) ? (material as { customProgramCacheKey?: () => string }) : null;
  const geom = r.geometry ?? object.geometry;
  const savedIdx = shape !== null && geom?.index ? geom.index : null;
  const attrs = geom?.attributes as Record<string, unknown> | undefined;
  const savedReceiveShadow = isShadow ? object.receiveShadow : false;
  const savedUv = stripUv && attrs && 'uv' in attrs ? attrs.uv : undefined;
  const matProps = material as unknown as Record<string, unknown>;
  const isPbr = matProps.isMeshStandardNodeMaterial === true || matProps.isMeshStandardMaterial === true
    || matProps.isMeshPhysicalNodeMaterial === true || matProps.isMeshPhysicalMaterial === true;
  const savedNums: [string, number][] = [];
  const swapEnv = shape !== null && isPbr && matProps.envMap == null && sceneEnv !== null;
  let key: number;
  (object as { uuid: string }).uuid = '';
  if (isShadow) object.receiveShadow = false;
  if (swapped) swapped.customProgramCacheKey = () => '';
  // r188 asks a material for its own key once per version and keeps the answer: that is what has to give way, or no two
  // materials with nodes of their own are ever alike.
  const kept = swapped ? nodes.get(material) : null;
  const had = kept && { cacheKeyVersion: kept.cacheKeyVersion, cacheKey: kept.cacheKey };
  if (kept) Object.assign(kept, { cacheKeyVersion: material.version, cacheKey: '' });
  if (swapEnv) matProps.envMap = sceneEnv;
  // Neither WGSL/GLSL nor pipeline descriptors depend on index buffers.
  if (savedIdx) geom!.index = null;
  if (savedUv !== undefined) delete attrs!.uv;
  if (shape !== null && isPbr) {
    for (const prop of UNIFORM_ONLY_NUMBERS) {
      if (typeof matProps[prop] === 'number' && matProps[prop] === 0) {
        savedNums.push([prop, 0]);
        matProps[prop] = 1;
      }
    }
  }
  try {
    if (shape !== null && shape.startsWith('shadow-whole|')) {
      // Whole opaque shadow passes only write depth from `position` (plus `instanceMatrix`/`skin` via `bufKey`/`object.type`).
      const savedAttrs = geom && attrs ? geom.attributes : null;
      const keep: Record<string, unknown> = {};
      if (savedAttrs) {
        for (const k of ['position', 'skinIndex', 'skinWeight']) if (k in savedAttrs) keep[k] = savedAttrs[k];
        (geom as unknown as { attributes: Record<string, unknown> }).attributes = keep;
      }
      try { key = r.getCacheKey(); } finally {
        if (savedAttrs) (geom as unknown as { attributes: Record<string, unknown> }).attributes = savedAttrs;
      }
    } else {
      key = r.getCacheKey();
    }
  } finally {
    (object as { uuid: string }).uuid = uuid;
    if (isShadow) object.receiveShadow = savedReceiveShadow;
    // (Its own would have been a reason not to share: `materialShape`.)
    if (swapped) delete swapped.customProgramCacheKey;
    if (kept) Object.assign(kept, had);
    if (swapEnv) matProps.envMap = null;
    if (savedIdx) geom!.index = savedIdx;
    if (savedUv !== undefined) attrs!.uv = savedUv;
    for (const [prop, val] of savedNums) matProps[prop] = val;
  }
  const matKey = shape !== null ? `shape:${shape}` : `${material.uuid}|${material.version}`;
  // Buffer usage (Static vs Dynamic) does not change WGSL storage-buffer bindings on WebGPU.
  const bufKey = m ? (isWebGPU ? (c ? `-,${c.itemSize}` : '-') : `${m.usage}|${c ? `${c.usage},${c.itemSize}` : '-'}`) : 'static';
  return `${key}|${matKey}|${object.type}|${bufKey}`;
}

const eligibleInstanced = ({ object: o }: RenderObject) => {
  const im = o as THREE.InstancedMesh;
  return im.isInstancedMesh === true && im.instanceMatrix.count > 0 && !(im as { morphTexture?: unknown }).morphTexture && !(im as { skeleton?: unknown }).skeleton &&
    (im.instanceColor as { isStorageInstancedBufferAttribute?: boolean } | null)?.isStorageInstancedBufferAttribute !== true;
};

const eligibleStatic = ({ object: o, material: m }: RenderObject, shape: string | null) => {
  const mo = o as unknown as Record<string, unknown>;
  return o.isMesh === true && !mo.isInstancedMesh && !mo.isSkinnedMesh && !mo.isBatchedMesh
    && !mo.morphTexture && !mo.skeleton && !(o.morphTargetInfluences?.length)
    && !Array.isArray(m) && shape !== null;
};

/** Vertex inputs a built shader takes of the device's, counting the copy's and the vertex's number, which some drivers do. */
const inputsOf = (s: BuiltState) => s.nodeAttributes.length + Number(s.vertexShader.includes('gl_InstanceID')) + Number(s.vertexShader.includes('gl_VertexID'));

/**
 * While three builds for `mesh`: it is given the one copy of last frame's matrices, and with `asAttributes` reads both
 * as if there were more copies than a uniform buffer holds.
 */
function lending<T>(mesh: THREE.InstancedMesh, asAttributes: boolean, build: () => T): T {
  const matrices = matricesOf(mesh);
  const had = Object.getOwnPropertyDescriptor(matrices, 'clone');
  const { clone } = matrices;
  const counts: [Attribute, number][] = [];
  const lend = (a: Attribute) => {
    if (asAttributes) {
      counts.push([a, a.count]);
      a.count = Infinity;
    }
    return a;
  };
  matrices.clone = () => lend(lastOf(matrices, clone));
  lend(matrices);
  const done = () => {
    if (had) Object.defineProperty(matrices, 'clone', had);
    else delete (matrices as Partial<Attribute>).clone;
    for (const [a, count] of counts) a.count = count;
  };
  let built: T;
  try { built = build(); } catch (e) { done(); throw e; }
  if (built instanceof Promise) return built.finally(done) as T;
  done();
  return built;
}

interface Freeing {
  _attributes?: { delete(a: object): unknown };
  _geometries?: { attributeCall?: WeakMap<object, number> };
}
/**
 * three frees what the shaders of a geometry read when the geometry is disposed. The mesh may go on with another one, or
 * with the same: then its views are uploaded again. (three r186 would only do the first column of the matrices, and
 * nothing for a mesh it takes for unchanged.)
 */
function comeBack(renderer: Freeing): void {
  const attributes = renderer._attributes;
  if (typeof attributes?.delete !== 'function') return;
  const remove = attributes.delete;
  attributes.delete = function (a) {
    const source = sources.get(a);
    const removed = remove.call(this, a);
    if (source && removed) {
      const calls = renderer._geometries?.attributeCall;
      calls?.delete(a);
      calls?.delete((a as { data?: object }).data ?? a);
      source.version++;
    }
    return removed;
  };
}
/** On WebGL 2: free a mesh's views with it, as three does the uniform buffers they stand in for. */
function goWith(renderer: Freeing): (mesh: THREE.InstancedMesh) => void {
  const users = new WeakMap<Attribute, Set<THREE.InstancedMesh>>();
  return (mesh) => {
    for (const source of [matricesOf(mesh), coloursOf(mesh)]) {
      if (!source) continue;
      let meshes = users.get(source);
      if (!meshes) users.set(source, meshes = new Set());
      if (meshes.has(mesh)) continue;
      meshes.add(mesh);
      const gone = () => {
        mesh.removeEventListener('dispose', gone);
        meshes.delete(mesh);
        if (meshes.size) return;
        const last = lastMatrices.get(source);
        for (const view of [colourViews.get(source), ...[source, last].flatMap((m) => (m && columnViews.get(m)?.columns) ?? [])]) if (view) renderer._attributes?.delete(view);
      };
      mesh.addEventListener('dispose', gone);
    }
  };
}

/**
 * Reuse builds between instanced meshes on `renderer`. Returns how many builds that saved so far. `check` is given
 * each reused state with the one three builds for the same mesh (which then costs what it saves: for tests).
 */
export function shareInstanceBuilds(renderer: THREE.WebGPURenderer, check?: (ours: BuiltState, built: BuiltState, mesh: THREE.InstancedMesh) => void): () => number {
  const nodes = (renderer as unknown as { _nodes?: Nodes })._nodes;
  const { isWebGPUBackend, gl } = renderer.backend as unknown as { isWebGPUBackend?: boolean; gl?: WebGL2RenderingContext };
  let saved = 0;
  if (!(isWebGPUBackend || gl) || !nodes?.nodeBuilderCache || typeof nodes.getForRender !== 'function') return () => 0;
  const inputs = isWebGPUBackend ? Infinity : (gl!.getParameter(gl!.MAX_VERTEX_ATTRIBS) as number);
  watchLastFrames();
  comeBack(renderer as unknown as Freeing);
  const freeWithMesh = isWebGPUBackend ? null : goWith(renderer as unknown as Freeing);

  // Weakly: a build lasts as long as three keeps it, and the mesh it was made for.
  const first = new Map<string, { state: WeakRef<BuiltState>; mesh: WeakRef<THREE.Mesh>; mat: WeakRef<THREE.Material> }>();
  /** Shaders with no vertex inputs to spare for the matrices. */
  const full = new Set<string>();
  const original = nodes.getForRender;

  /** three's own build for a mesh, as it can be shared. */
  const buildFor = (r: RenderObject, key: string, useAsync?: boolean): BuiltState | Promise<BuiltState> => {
    const isInst = eligibleInstanced(r);
    if (!isInst) return original.call(nodes, r, useAsync);
    const mesh = r.object as THREE.InstancedMesh;
    if (isWebGPUBackend) {
      const built = lending(mesh, false, () => original.call(nodes, r, useAsync));
      return built instanceof Promise ? built.then((s) => useViews(s, mesh)) : useViews(built, mesh);
    }
    if (!full.has(key)) {
      const built = useViews(lending(mesh, true, () => original.call(nodes, r) as BuiltState), mesh);
      if (inputsOf(built) <= inputs) return built;
      full.add(key);
      nodes.nodeBuilderCache.delete(nodes.getForRenderCacheKey(r));
      nodes.get(r).nodeBuilderState = undefined;
    }
    // On a stand-in: three remembers for a mesh how its last frame's matrices are read. (And looks for them by the mesh.)
    r.object = Object.create(mesh) as THREE.InstancedMesh;
    try {
      const built = useViews(lending(mesh, false, () => original.call(nodes, r) as BuiltState), mesh);
      built.updateAfterNodes = keepingLast(built, matricesOf(mesh));
      return built;
    } finally { r.object = mesh; }
  };

  nodes.getForRender = function (r, useAsync) {
    // (WebGL 2: how the matrices are read is lent for the length of a build, so only for one that runs in one go.)
    const isInst = eligibleInstanced(r);
    if (this.get(r).nodeBuilderState !== undefined || (useAsync && isInst && !isWebGPUBackend)) return original.call(this, r, useAsync);
    const cacheKey = this.getForRenderCacheKey(r);
    if (this.nodeBuilderCache.has(cacheKey)) return original.call(this, r, useAsync);
    const sceneEnv = r.scene?.environment ?? null;
    const shape = Array.isArray(r.material) ? null : materialShape(r.material, sceneEnv);
    if (!isInst && !eligibleStatic(r, shape)) return original.call(this, r, useAsync);
    if (isInst) freeWithMesh?.(r.object as THREE.InstancedMesh);
    if (isInst && isWebGPUBackend) {
      const m = (r.object as THREE.InstancedMesh).instanceMatrix as { isStorageInstancedBufferAttribute?: boolean };
      const wasStorage = m.isStorageInstancedBufferAttribute === true;
      stabilizeInstances(r.object as THREE.InstancedMesh);
      if (!wasStorage && m.isStorageInstancedBufferAttribute === true) {
        const ro = r as RenderObject & { initialCacheKey?: number };
        if (typeof ro.initialCacheKey === 'number') {
          ro.initialCacheKey = r.getCacheKey();
          if (this.nodeBuilderCache.has(ro.initialCacheKey)) return original.call(this, r, useAsync);
        }
      }
    }
    const key = twinKey(r, this, !!isWebGPUBackend, shape, false, sceneEnv);
    const geom = r.geometry ?? r.object.geometry;
    const hasUv = !!geom?.attributes?.uv;
    const keyNoUv = shape !== null && hasUv ? twinKey(r, this, !!isWebGPUBackend, shape, true, sceneEnv) : key;
    let known = first.get(key);
    let viaNoUv = false;
    if (!known && keyNoUv !== key) {
      known = first.get(keyNoUv);
      viaNoUv = !!known;
    }
    const state = known?.state.deref();
    const mesh = known?.mesh.deref();
    const mat = known?.mat.deref();
    let twin: BuiltState | null = null;
    // (One no mesh uses any more: three has let go of what it holds.)
    if (state && mesh && mat && state.usedTimes > 0 && (!viaNoUv || !state.nodeAttributes.some((a) => a.name === 'uv'))) {
      twin = isInst
        ? twinState(state, mesh as THREE.InstancedMesh, r.object as THREE.InstancedMesh, mat, r.material)
        : staticTwinState(state, mesh, r.object, mat, r.material);
      if (twin) {
        saved++;
        if (!check) {
          // r188 drops `object.id` from `getForRenderCacheKey` (using `builder.objectSpecific` instead). Attach the
          // per-mesh twin directly to `r` instead of poisoning `nodeBuilderCache` for other instanced meshes!
          twin.usedTimes++;
          this.get(r).nodeBuilderState = twin;
          return twin;
        }
      }
    }
    const remember = (s: BuiltState) => {
      if (twin) check!(twin, s, r.object as THREE.InstancedMesh);
      else {
        if (isInst) builtParts.set(s, partsOf(s, r.object as THREE.InstancedMesh));
        const entry = { state: new WeakRef(s), mesh: new WeakRef(r.object), mat: new WeakRef(r.material) };
        first.set(key, entry);
        // Also allow matching meshes that differ only by an unused `uv` attribute when the built shader never reads `uv`.
        if (keyNoUv !== key && !s.nodeAttributes.some((a) => a.name === 'uv')) first.set(keyNoUv, entry);
      }
      return s;
    };
    const built = buildFor(r, key, useAsync);
    return built instanceof Promise ? built.then(remember) : remember(built);
  };
  return () => saved;
}

/** A uniform's declaration, in WGSL (`nodeUniform3 : vec2<f32>,`) and in GLSL (`vec2 nodeUniform3;`). */
const DECLARED = /^[ \t]*(?:(nodeUniform\d+) : (.+?),?|(?:uniform )?((?:(?:low|medium|high)p )?\w+) (nodeUniform\d+);)$\n/gm;
/**
 * A state's code with its uniforms and buffers numbered by first use, their declarations left out (the order in which
 * they are declared differs from build to build); and each uniform's type and value (not of one that is set again
 * before each draw or frame: it still holds the last mesh's).
 */
function plain(state: BuiltState): { lines: string[]; uniforms: string[] } {
  const code = `${state.vertexShader}\n${state.fragmentShader}`;
  const declared = new Map([...code.matchAll(DECLARED)].map((m) => [m[1] ?? m[4], m[2] ?? m[3]]));
  const names = new Map<string, string>();
  const lines = code.replace(DECLARED, '').replace(/nodeUniform\d+|(?:NodeBuffer_|\bbuffer)\d+/g, (n) => {
    if (!names.has(n)) names.set(n, `${n.startsWith('nodeUniform') ? 'u' : 'b'}${names.size}`);
    return names.get(n)!;
  }).split('\n');
  const values = new Map<string, unknown>();
  // (A reference sets the uniform in it, a texture those for its own matrix and which way up it is.)
  const kept = new Set<unknown>([...state.updateNodes, ...state.updateBeforeNodes].flatMap((n) => {
    const { node, _matrixUniform, _flipYUniform } = n as Record<string, unknown>;
    return [n, node, _matrixUniform, _flipYUniform];
  }));
  for (const group of state.bindings) {
    for (const b of group.bindings as (Binding & { uniforms?: { name: string; nodeUniform?: { node?: ValueNode } }[] })[]) {
      for (const u of b.uniforms ?? []) values.set(u.name, kept.has(u.nodeUniform?.node) ? 'set again' : u.nodeUniform?.node?.value);
    }
  }
  const text = (v: unknown) => String((v as { toArray?(): number[] } | null)?.toArray?.() ?? v);
  return { lines, uniforms: [...names].filter(([, u]) => u.startsWith('u')).map(([name, u]) => `${u} ${declared.get(name)} ${text(values.get(name))}`) };
}

/** How a reused state differs from three's own for the same mesh, in anything the renderer reads; [] where it doesn't. */
export function twinDifferences(ours: BuiltState, built: BuiltState): string[] {
  const out: string[] = [];
  const same = (what: string, a: unknown, b: unknown) => { if (a !== b) out.push(what); };
  // Two builds may number the same uniforms in another order: number them as the code first uses them.
  const [mine, theirs] = [ours, built].map(plain);
  mine.lines.forEach((line, i) => { if (line !== theirs.lines[i] && out.length < 3) out.push(`code line ${i + 1}: ${line.trim()} / ${theirs.lines[i]?.trim()}`); });
  same('code length', mine.lines.length, theirs.lines.length);
  mine.uniforms.forEach((u, i) => { if (u !== theirs.uniforms[i] && out.length < 6) out.push(`uniform ${u} / ${theirs.uniforms[i]}`); });
  same('attributes', ours.nodeAttributes.length, built.nodeAttributes.length);
  ours.nodeAttributes.forEach((a, i) => {
    const b = built.nodeAttributes[i];
    same(`attribute ${a.name}`, `${a.name} ${a.type}`, `${b?.name} ${b?.type}`);
    const aRef = (a.node as { isReferenceBufferAttributeNode?: boolean; referenceNode?: { property?: string } } | null | undefined);
    const bRef = (b?.node as { isReferenceBufferAttributeNode?: boolean; referenceNode?: { property?: string } } | null | undefined);
    if (aRef?.isReferenceBufferAttributeNode || bRef?.isReferenceBufferAttributeNode) {
      same(`attribute ${a.name} ref`, aRef?.referenceNode?.property, bRef?.referenceNode?.property);
    } else {
      same(`attribute ${a.name} data`, a.node?.attribute?.array, b?.node?.attribute?.array);
    }
  });
  same('groups', ours.bindings.map((g) => `${g.name} ${g.bindings.length}`).join(), built.bindings.map((g) => `${g.name} ${g.bindings.length}`).join());
  ours.bindings.forEach((g, i) => {
    g.bindings.forEach((a, j) => {
      const b = built.bindings[i]?.bindings[j];
      same(`binding ${g.name} ${j}`, a.constructor, b?.constructor);
      if (a.isStorageBuffer) same(`buffer ${g.name} ${j}`, valueOf(a), b && valueOf(b));
      const texture = (x?: Binding) => (x as { textureNode?: { value?: unknown } } | undefined)?.textureNode?.value;
      same(`texture ${g.name} ${j}`, texture(a), texture(b));
    });
  });
  const kinds = (list: object[]) => list.map((n) => (n as { type?: string }).type).sort().join();
  same('update nodes', kinds(ours.updateNodes), kinds(built.updateNodes));
  const readFrom = (list: object[]) => list.filter(refersTo).map((n) => `${(n as { property?: string }).property} of ${idOf(refersTo(n)!)}`).sort().join();
  same('references', readFrom(ours.updateNodes), readFrom(built.updateNodes));
  same('after nodes', kinds(ours.updateAfterNodes), kinds(built.updateAfterNodes));
  return out;
}
