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
import { fxOf } from './shaderfx';
import { STABLE, stabilizeInstances } from './stableShaders';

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
interface RenderObject { object: THREE.InstancedMesh; material: THREE.Material; getCacheKey(): number }
interface Nodes {
  get(o: object): { nodeBuilderState?: BuiltState };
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

/** What in `state` belongs to the mesh it was built for (what is read, where); null where that is more than can be put in for another. */
function partsOf(state: BuiltState, mesh: THREE.InstancedMesh): { bindings: Map<Binding, 'now' | 'last'>; attributes: Set<NodeAttribute> } | null {
  const matrices = matricesOf(mesh);
  const last = lastMatrices.get(matrices);
  const bindings = new Map<Binding, 'now' | 'last'>();
  const attributes = new Set<NodeAttribute>();
  const columns = { now: 0, last: 0 };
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
    const attribute = a.node?.attribute;
    if (!attribute) continue;
    if (viewOf(attribute, mesh)) {
      attributes.add(a);
      if (attribute.array === matrices.array) columns.now++;
      else if (attribute.array === last?.array) columns.last++;
    } else if (attribute.isInstancedBufferAttribute) return null;
  }
  const { events, own: [three] } = afterDraw(state);
  if (three ? events.length > 1 || !last : events.length > 0 || columns.last > 0) return null;
  const colours = attributes.size - [...attributes].filter((a) => a.node!.attribute!.isInterleavedBufferAttribute).length;
  return columns.now === 4 && (columns.last === 4 || columns.last === 0) && colours <= 1 ? { bindings, attributes } : null;
}

/** Per-material slot declarations for custom node materials that share one shader shape across instances. */
export interface TwinSlots {
  nodes?: readonly object[];
  textures?: readonly THREE.Texture[];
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

/** Everything in a material that can alter the compiled shader for plain materials or declared `twinShape`s. */
const CUSTOM_NODE_SLOTS = [
  'positionNode', 'colorNode', 'emissiveNode', 'roughnessNode', 'metalnessNode', 'normalNode', 'opacityNode',
  'aoNode', 'alphaTestNode', 'maskNode', 'maskShadowNode', 'castShadowNode', 'castShadowPositionNode',
  'depthNode', 'envNode', 'backdropNode', 'transmissionNode', 'clearcoatNode', 'clearcoatRoughnessNode',
  'clearcoatNormalNode', 'sheenColorNode', 'sheenRoughnessNode', 'iridescenceNode', 'iridescenceThicknessNode',
  'outputNode', 'vertexNode', 'fragmentNode',
] as const;

const TEXTURE_SLOTS = [
  'map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'bumpMap', 'alphaMap',
  'envMap', 'lightMap', 'specularColorMap', 'displacementMap', 'transmissionMap', 'thicknessMap',
  'clearcoatMap', 'clearcoatRoughnessMap', 'clearcoatNormalMap', 'sheenColorMap', 'sheenRoughnessMap',
  'iridescenceMap', 'iridescenceThicknessMap', 'gradientMap', 'matcap',
] as const;

function texSig(t: THREE.Texture | null | undefined): string {
  if (!t || !t.isTexture) return '-';
  const tx = t as THREE.Texture & { isDataTexture?: boolean; wrapR?: number };
  return `${tx.isDataTexture ? 1 : 0}${t.type},${t.format},${t.colorSpace},${t.mapping},${t.magFilter},${t.minFilter},${t.wrapS},${t.wrapT},${tx.wrapR ?? 0},${t.channel},${t.flipY ? 1 : 0},${t.generateMipmaps ? 1 : 0},${t.anisotropy > 1 ? 1 : 0}`;
}

function twinSlotsOf(m: THREE.Material): TwinSlots | undefined {
  return m.userData?.twinSlots as TwinSlots | undefined;
}

/**
 * Returns a shader-shape key allowing two distinct `material.uuid`s to share one `BuiltState`, or `null` when
 * the material must stay keyed strictly by its own `uuid` and `version`.
 */
function materialShapeKey(material: THREE.Material): string | null {
  const m = material as unknown as Record<string, unknown>;
  const ud = material.userData ?? {};
  const declared = typeof ud.twinShape === 'string' && ud.twinShape.length > 0 ? ud.twinShape : '';
  const features = fxOf(material)?.ids() ?? [];
  // Only allow sharing when features are empty or drawn solely from shared-uniform engine features (`world-light`, `car-coat`).
  if (!features.every((id) => id === 'world-light' || id === 'car-coat')) return null;
  if (features.includes('world-light') && !ud.worldLightKey) return null;
  if (features.includes('car-coat') && !declared) return null;
  // ShadowMaterial overrides are managed per-light by three; keep them safe unless explicitly declared.
  if (m.isShadowPassMaterial === true) return null;
  // Custom `setupFog` overrides (e.g. island-ground's sea horizon) change generated WGSL.
  if (Object.hasOwn(material, 'setupFog')) return null;
  // Dynamic node `userData.reflectivity` alters the pre-pass shader (`ssrProgramCacheKey`).
  const refl = ud.reflectivity as { isNode?: boolean } | undefined;
  if (refl?.isNode === true) return null;
  // Plain node-less materials (no custom nodes except `emissiveNode` injected by `world-light`) share safely because
  // three binds standard properties via `materialReference(prop, type, null)` reading `frame.material` dynamically.
  if (!declared) {
    for (const slot of CUSTOM_NODE_SLOTS) {
      if (slot === 'emissiveNode' && features.length === 1 && features[0] === 'world-light') continue;
      if (m[slot] != null) return null;
    }
    // Reject any unexpected `userData` shader hook keys on undeclared materials.
    for (const k of Object.keys(ud)) {
      if (k !== 'worldLight' && k !== 'worldLightKey' && k !== 'twinShape' && k !== 'twinSlots' &&
          k !== 'onGround' && k !== 'unlifted' && k !== 'portMasonry' && k !== 'quaySurface' &&
          k !== 'prePassSkipColor' && k !== 'noPrewarm') {
        return null;
      }
    }
  } else if (declared === 'fe-distant-lambert' || declared === 'fe-distant-std') {
    for (const slot of CUSTOM_NODE_SLOTS) {
      if (slot === 'emissiveNode' && features.length === 1 && features[0] === 'world-light') continue;
      if (m[slot] != null) return null;
    }
  }
  const slots = twinSlotsOf(material);
  const slotSig = slots
    ? `${(slots.nodes ?? []).map((n) => {
        const nn = n as { type?: string; isTextureNode?: boolean; value?: unknown };
        return nn.isTextureNode ? `T(${texSig(nn.value as THREE.Texture | null)})` : (nn.type ?? 'N');
      }).join(',')}|${(slots.textures ?? []).map((t) => texSig(t)).join(',')}`
    : '-';
  const texes = TEXTURE_SLOTS.map((k) => texSig(m[k] as THREE.Texture | null)).join(';');
  const p = material as THREE.MeshStandardMaterial;
  const flags = [
    declared || 'plain',
    material.constructor?.name ?? '',
    material.type,
    features.join(','),
    ud.worldLightKey ?? '-',
    ud.carCoat ? 1 : 0,
    (material as { roundness?: number }).roundness ?? 0,
    ud.onGround ? 1 : 0,
    ud.unlifted ? 1 : 0,
    ud.portMasonry ? 1 : 0,
    ud.quaySurface ? 1 : 0,
    ud.prePassSkipColor ? 1 : 0,
    declared && declared !== 'fe-distant-lambert' && declared !== 'fe-distant-std' ? declared : material.customProgramCacheKey(),
    material.side,
    material.shadowSide ?? -1,
    material.transparent ? 1 : 0,
    material.alphaTest > 0 ? 1 : 0,
    material.alphaHash ? 1 : 0,
    material.depthWrite ? 1 : 0,
    material.depthTest ? 1 : 0,
    material.depthFunc,
    material.colorWrite ? 1 : 0,
    material.blending,
    material.blendEquation,
    material.blendSrc,
    material.blendDst,
    material.premultipliedAlpha ? 1 : 0,
    material.vertexColors ? 1 : 0,
    p.flatShading ? 1 : 0,
    p.fog ? 1 : 0,
    material.toneMapped ? 1 : 0,
    p.wireframe ? 1 : 0,
    material.dithering ? 1 : 0,
    material.polygonOffset ? 1 : 0,
    (p.envMapIntensity ?? 0) > 0 ? 1 : 0,
    (p.roughness ?? 0) > 0 ? 1 : 0,
    (p.metalness ?? 0) > 0 ? 1 : 0,
    (p.emissiveIntensity ?? 0) > 0 ? 1 : 0,
    slotSig,
    texes,
  ].join('|');
  return flags;
}

/** `state`, built for `from`, for `to`; null where it can't be. */
export function twinState(state: BuiltState, from: THREE.InstancedMesh, to: THREE.InstancedMesh, fromMat?: THREE.Material, toMat?: THREE.Material): BuiltState | null {
  const parts = partsOf(state, from);
  if (!parts || (from.instanceColor && !to.instanceColor)) return null;
  const fm = fromMat ?? (Array.isArray(from.material) ? undefined : from.material);
  const tm = toMat ?? (Array.isArray(to.material) ? undefined : to.material);
  const diffMat = fm !== undefined && tm !== undefined && fm !== tm;
  const nodeSwap = new Map<object, object>();
  const texSwap = new Map<object, object>();
  if (diffMat) {
    const fs = twinSlotsOf(fm);
    const ts = twinSlotsOf(tm);
    const fn = fs?.nodes ?? [];
    const tn = ts?.nodes ?? [];
    const ft = fs?.textures ?? [];
    const tt = ts?.textures ?? [];
    if (fn.length !== tn.length || ft.length !== tt.length) return null;
    for (let i = 0; i < fn.length; i++) {
      if (fn[i] === tn[i]) continue;
      nodeSwap.set(fn[i], tn[i]);
      const a = fn[i] as { isTextureNode?: boolean; _matrixUniform?: object; _flipYUniform?: object };
      const b = tn[i] as { isTextureNode?: boolean; _matrixUniform?: object; _flipYUniform?: object };
      if (a.isTextureNode && b.isTextureNode) {
        if (a._matrixUniform && b._matrixUniform && a._matrixUniform !== b._matrixUniform) nodeSwap.set(a._matrixUniform, b._matrixUniform);
        if (a._flipYUniform && b._flipYUniform && a._flipYUniform !== b._flipYUniform) nodeSwap.set(a._flipYUniform, b._flipYUniform);
      }
    }
    for (let i = 0; i < ft.length; i++) if (ft[i] !== tt[i]) texSwap.set(ft[i], tt[i]);
    // Refuse if any update node pins directly to `from.material` (dynamic `MaterialReferenceNode` has `material === null`).
    for (const u of [...state.updateNodes, ...state.updateBeforeNodes]) {
      const ref = u as { isReferenceNode?: boolean; material?: unknown; object?: unknown };
      if (ref.isReferenceNode && (ref.material === fm || ref.object === fm)) return null;
    }
  }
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
    swapList(state.updateBeforeNodes), keepingLast(state, now), state.observer, state.hardwareClipping, state.transforms);
  twin.updateBeforeNodes = [...keepUpEvents(twin, to), ...swapList(state.updateBeforeNodes)];
  return twin;
}

/** Everything three goes by, but for which mesh it is; and what that covered for: the parts a mesh may lack. */
function twinKey(r: RenderObject, isWebGPU: boolean): string {
  const { object, material } = r;
  const { uuid, instanceColor: c, instanceMatrix: m } = object;
  const shape = !Array.isArray(material) ? materialShapeKey(material) : null;
  const declared = !Array.isArray(material) && typeof material.userData?.twinShape === 'string' && material.userData.twinShape.length > 0
    && material.userData.twinShape !== 'fe-distant-lambert' && material.userData.twinShape !== 'fe-distant-std';
  let key: number;
  object.uuid = '';
  const hasOwnKey = declared && Object.hasOwn(material, 'customProgramCacheKey');
  const prevKey = declared ? material.customProgramCacheKey : null;
  if (declared) (material as { customProgramCacheKey(): string }).customProgramCacheKey = () => String(material.userData.twinShape);
  try { key = r.getCacheKey(); } finally {
    object.uuid = uuid;
    if (declared) {
      if (hasOwnKey) (material as { customProgramCacheKey(): string }).customProgramCacheKey = prevKey!;
      else delete (material as Partial<THREE.Material>).customProgramCacheKey;
    }
  }
  const matKey = shape !== null ? `shape:${shape}` : `${material.uuid}|${material.version}`;
  // Buffer usage (Static vs Dynamic) does not change WGSL storage-buffer bindings on WebGPU.
  const bufKey = isWebGPU ? (c ? `-,${c.itemSize}` : '-') : `${m.usage}|${c ? `${c.usage},${c.itemSize}` : '-'}`;
  return `${key}|${matKey}|${object.type}|${bufKey}`;
}

const eligible = ({ object: o }: RenderObject) =>
  o.isInstancedMesh === true && o.instanceMatrix.count > 0 && !o.morphTexture && !(o as { skeleton?: unknown }).skeleton &&
  (o.instanceColor as { isStorageInstancedBufferAttribute?: boolean } | null)?.isStorageInstancedBufferAttribute !== true;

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

/** Optional control seam for callers that stage-slice node builds outside `nodes.getForRender`. */
export interface TwinCacheHook {
  hasTwin(r: RenderObject): boolean;
  keyOf(r: RenderObject): string | null;
  withLending<T>(r: RenderObject, fn: () => T): T;
  remember(r: RenderObject, state: BuiltState, key?: string | null): void;
}
const twinHooks = new WeakMap<object, TwinCacheHook>();
export function twinCacheFor(renderer: THREE.WebGPURenderer): TwinCacheHook | undefined {
  return twinHooks.get(renderer);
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
  const first = new Map<string, { state: WeakRef<BuiltState>; mesh: WeakRef<THREE.InstancedMesh>; mat: WeakRef<THREE.Material> }>();
  /** Shaders with no vertex inputs to spare for the matrices. */
  const full = new Set<string>();
  const original = nodes.getForRender;

  /** three's own build for a mesh, as it can be shared. */
  const buildFor = (r: RenderObject, key: string, useAsync?: boolean): BuiltState | Promise<BuiltState> => {
    const mesh = r.object;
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
    if (this.get(r).nodeBuilderState !== undefined || !eligible(r) || (useAsync && !isWebGPUBackend)) return original.call(this, r, useAsync);
    freeWithMesh?.(r.object);
    const cacheKey = this.getForRenderCacheKey(r);
    if (this.nodeBuilderCache.has(cacheKey)) return original.call(this, r, useAsync);
    if (isWebGPUBackend) stabilizeInstances(r.object);
    const key = twinKey(r, !!isWebGPUBackend);
    const known = first.get(key);
    const state = known?.state.deref();
    const mesh = known?.mesh.deref();
    const mat = known?.mat.deref();
    let twin: BuiltState | null = null;
    // (One no mesh uses any more: three has let go of what it holds.)
    if (state && mesh && mat && state.usedTimes > 0) {
      twin = twinState(state, mesh, r.object, mat, r.material);
      if (twin) {
        saved++;
        if (!check) {
          this.nodeBuilderCache.set(cacheKey, twin);
          return original.call(this, r, useAsync);
        }
      }
    }
    const remember = (s: BuiltState) => {
      if (twin) check!(twin, s, r.object);
      else first.set(key, { state: new WeakRef(s), mesh: new WeakRef(r.object), mat: new WeakRef(r.material) });
      return s;
    };
    const built = buildFor(r, key, useAsync);
    return built instanceof Promise ? built.then(remember) : remember(built);
  };
  twinHooks.set(renderer, {
    hasTwin(r) {
      if (!isWebGPUBackend || !eligible(r)) return false;
      stabilizeInstances(r.object);
      const known = first.get(twinKey(r, true));
      const state = known?.state.deref();
      const mesh = known?.mesh.deref();
      const mat = known?.mat.deref();
      return Boolean(state && mesh && mat && state.usedTimes > 0);
    },
    keyOf(r) {
      if (!isWebGPUBackend || !eligible(r)) return null;
      stabilizeInstances(r.object);
      return twinKey(r, true);
    },
    withLending(r, fn) {
      if (!isWebGPUBackend || !eligible(r)) return fn();
      stabilizeInstances(r.object);
      return lending(r.object, false, fn);
    },
    remember(r, s, preKey) {
      if (!isWebGPUBackend || !eligible(r)) return;
      stabilizeInstances(r.object);
      const key = preKey ?? twinKey(r, true);
      if (!first.has(key)) {
        useViews(s, r.object);
        first.set(key, { state: new WeakRef(s), mesh: new WeakRef(r.object), mat: new WeakRef(r.material) });
      }
    },
  });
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
    same(`attribute ${a.name} data`, a.node?.attribute?.array, b?.node?.attribute?.array);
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
  same('after nodes', kinds(ours.updateAfterNodes), kinds(built.updateAfterNodes));
  return out;
}
