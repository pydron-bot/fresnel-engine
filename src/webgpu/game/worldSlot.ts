/**
 * Two worlds in one renderer, neither knowing of the other: the one being played, and the next one getting ready
 * behind it (`GamePipeline.fork`).
 *
 * three r186's renderer keeps what it draws in three books: its render objects (one per object, material and pass,
 * each with its shader build and bind groups), its render contexts and its render lists. A {@link WorldSlot} is a
 * set of those books of its own. {@link WorldSlot.run} puts them in the renderer for one task: everything built or
 * uploaded in it is that world's. What costs most is shared all the same: compiled pipelines, shader programs and the
 * textures and geometries both worlds draw are the renderer's, counted by use, so the next world finds them ready.
 *
 * When a world ends, {@link WorldSlot.free} lets go of exactly what was its own: its render objects, and the
 * geometries, textures, storage buffers and render targets no other world has used.
 *
 * Reaches into three r186's internals (as `worldSwap.ts` does). {@link WorldSlot.supported} says whether it found
 * them; a renderer without them can only hold one world at a time.
 */
import { MaterialNode } from 'three/webgpu';
import type * as THREE from 'three/webgpu';
import { textureRoots, type FreedWorld } from './worldSwap';

interface RenderObjectLike { geometry?: THREE.BufferGeometry | null; material?: unknown; dispose(): void }
interface RenderObjectsLike { _renderObjects: Set<RenderObjectLike>; dispose(): void }
interface Books { objects: RenderObjectsLike; contexts: object; lists: object }
interface RendererInternals {
  _objects?: RenderObjectsLike | null;
  _renderContexts?: object | null;
  _renderLists?: object | null;
  _currentRenderContext?: unknown;
  _nodes?: object;
  _geometries?: {
    attributeCall?: WeakMap<object, number>;
    _geometryDisposeListeners?: Map<THREE.BufferGeometry, (e?: unknown) => void>;
    initGeometry?(ro: RenderObjectLike): void;
    info?: { memory: { geometries: number } };
  };
  _pipelines?: object;
  _bindings?: { has?(group: object): boolean };
  _attributes?: { update?(a: THREE.BufferAttribute, type: number): unknown; delete?(a: THREE.BufferAttribute): unknown };
  _textures?: { has?(t: THREE.Texture): boolean; get?(t: THREE.Texture): { bindGroups?: Set<object> }; updateTexture?(t: THREE.Texture, o?: unknown): unknown; updateRenderTarget?(rt: THREE.RenderTarget, l?: number): unknown };
  _frameBufferTargets?: Map<unknown, THREE.RenderTarget>;
  backend?: { isWebGPUBackend?: boolean; delete?(o: object): void };
  info?: object;
}

/** Things noted once each and held weakly: what a world drops while it plays goes as usual. */
class Noted<T extends object> {
  private seen = new WeakSet<T>();
  private refs: WeakRef<T>[] = [];

  add(x: T): void {
    if (this.seen.has(x)) return;
    this.seen.add(x);
    this.refs.push(new WeakRef(x));
  }

  all(): Set<T> {
    return new Set(this.refs.map((r) => r.deref()).filter((x): x is T => !!x));
  }

  clear(): void {
    this.seen = new WeakSet();
    this.refs = [];
  }
}

/** Render objects, geometries or textures let go between two rests ({@link WorldSlot.freeing}). */
const FREE_AT_ONCE = 48;
/** Or as many bytes: a few large pictures are as much for the GPU as thousands of small buffers. */
export const FREE_BYTES_AT_ONCE = 2 * 1024 * 1024;
/** three's `AttributeType`: from here on the kinds a shader reads or writes as storage (STORAGE, INDIRECT). */
const STORAGE = 3;

/** What a picture takes on the GPU, roughly (its mipmaps and samples left out). */
export function bytesOfPicture(t: { image?: unknown; width?: number; height?: number }): number {
  const { width = 0, height = 0, depth = 1, data } = (t.image ?? t) as { width?: number; height?: number; depth?: number; data?: ArrayBufferView | null };
  return data?.byteLength ?? width * height * depth * 4;
}

/** The slot in use on each renderer, and every slot alive on it. */
/** Every node three made to read a material's property (see `forgetMaterials`). */
const materialReads = new Set<{ reference?: unknown }>();
let readsWatched = false;
/** Note those nodes as they are asked for: three keeps them in a map of its own. */
function watchMaterialReads(): void {
  const proto = (MaterialNode as unknown as { prototype?: { getCache?(property: string, type: string): { reference?: unknown } } } | undefined)?.prototype;
  if (readsWatched || !proto?.getCache) return;
  readsWatched = true;
  const { getCache } = proto;
  proto.getCache = function (property, type) {
    const node = getCache.call(this, property, type);
    materialReads.add(node);
    return node;
  };
}
/** The world whose render object three's function that frees a geometry holds (see `handOver`), by its number: a geometry of the page's own outlives it. */
const firstDrawnIn = new WeakMap<THREE.BufferGeometry, number>();
let slots = 0;
const slotsOf = new WeakMap<object, { current: WorldSlot; all: Set<WorldSlot> }>();

function internals(renderer: THREE.WebGPURenderer): RendererInternals {
  return renderer as unknown as RendererInternals;
}

function make(proto: object | null | undefined, ...args: unknown[]): object {
  return new ((proto as { constructor: new (...a: unknown[]) => object }).constructor)(...args);
}

export class WorldSlot {
  /** @internal */
  readonly id = ++slots;
  private books: Books;
  /** What this world has uploaded or drawn into. */
  private readonly textures = new Noted<THREE.Texture>();
  private readonly targets = new Noted<THREE.RenderTarget>();
  private readonly storage = new Noted<THREE.BufferAttribute>();
  private freed = false;

  /** Can this renderer hold more than one world? */
  static supported(renderer: THREE.WebGPURenderer): boolean {
    const r = internals(renderer);
    return !!(r._objects?._renderObjects && r._renderContexts && r._renderLists && r._textures?.updateTexture && r._textures.updateRenderTarget);
  }

  /** The slot `renderer` draws in now: made of the books it already has, the first time it is asked for. */
  static current(renderer: THREE.WebGPURenderer): WorldSlot {
    const known = slotsOf.get(renderer);
    if (known) return known.current;
    const r = internals(renderer);
    const slot = new WorldSlot(renderer, { objects: r._objects!, contexts: r._renderContexts!, lists: r._renderLists! });
    slotsOf.set(renderer, { current: slot, all: new Set([slot]) });
    watchUploads(renderer);
    return slot;
  }

  /** An empty slot on `renderer`, for a world to be prepared in. */
  static open(renderer: THREE.WebGPURenderer): WorldSlot {
    WorldSlot.current(renderer);
    const r = internals(renderer);
    const slot = new WorldSlot(renderer, {
      objects: make(r._objects, renderer, r._nodes, r._geometries, r._pipelines, r._bindings, r.info) as RenderObjectsLike,
      contexts: make(r._renderContexts, renderer),
      lists: make(r._renderLists),
    });
    slotsOf.get(renderer)!.all.add(slot);
    return slot;
  }

  private constructor(private readonly renderer: THREE.WebGPURenderer, books: Books) {
    this.books = books;
  }

  /** Is this the world the renderer draws in now? */
  get active(): boolean {
    return slotsOf.get(this.renderer)?.current === this;
  }

  private install(): void {
    const r = internals(this.renderer);
    r._objects = this.books.objects;
    r._renderContexts = this.books.contexts;
    r._renderLists = this.books.lists;
    slotsOf.get(this.renderer)!.current = this;
  }

  /** The renderer draws in this world until the returned function is called, in the same task. */
  enter(): () => void {
    const before = slotsOf.get(this.renderer)!.current;
    if (before === this) return () => {};
    const r = internals(this.renderer);
    const context = r._currentRenderContext;
    this.install();
    return () => {
      // The other world may have gone meanwhile (its map left): then this one stays.
      if (before.freed) return;
      before.install();
      r._currentRenderContext = context;
    };
  }

  /** Run `fn` with the renderer drawing in this world, then put the other world back. In one task: nothing async. */
  run<T>(fn: () => T): T {
    const leave = this.enter();
    try {
      return fn();
    } finally {
      leave();
    }
  }

  /** From here on the renderer draws in this world. */
  adopt(): void {
    this.install();
    internals(this.renderer)._currentRenderContext = null;
  }

  /** Note a texture, render target or storage buffer this world uses (the renderer's own upload hooks call these). */
  noteTexture(t: THREE.Texture): void {
    this.textures.add(t);
  }
  noteTarget(rt: THREE.RenderTarget): void {
    this.targets.add(rt);
  }
  noteStorage(a: THREE.BufferAttribute): void {
    this.storage.add(a);
  }

  /** What the world holds: render objects, textures and render targets it has used. */
  get size(): { renderObjects: number; textures: number; renderTargets: number } {
    return { renderObjects: this.books.objects._renderObjects.size, textures: this.textures.all().size, renderTargets: this.targets.all().size };
  }

  private geometries(): Set<THREE.BufferGeometry> {
    const out = new Set<THREE.BufferGeometry>();
    for (const ro of this.books.objects._renderObjects) if (ro.geometry) out.add(ro.geometry);
    return out;
  }

  /**
   * The world is over: free its render objects and everything only it used. `roots` (its scene, what it registered
   * for the prewarm) are searched for textures it made but never drew. The slot can't be used after.
   */
  free(roots: readonly THREE.Object3D[] = []): FreedWorld {
    const steps = this.freeing(roots);
    for (;;) {
      const s = steps.next();
      if (s.done) return s.value;
    }
  }

  /**
   * {@link free} a few things at a time: it can rest at each `yield`, for as long as wanted, while others draw. It
   * yields how many bytes went since the last one, roughly.
   */
  *freeing(roots: readonly THREE.Object3D[] = []): Generator<number, FreedWorld> {
    const out: FreedWorld = { renderObjects: 0, geometries: 0, textures: 0, renderTargets: 0 };
    if (this.freed) return out;
    this.freed = true;
    const r = internals(this.renderer);
    const known = slotsOf.get(this.renderer)!;
    known.all.delete(this);
    // What the other worlds draw, looked at again after every rest: they go on drawing meanwhile.
    const others = (): { geometries: Set<THREE.BufferGeometry>; textures: Set<THREE.Texture>; targets: Set<THREE.RenderTarget>; storage: Set<THREE.BufferAttribute> } => {
      const e = { geometries: new Set<THREE.BufferGeometry>(), textures: new Set<THREE.Texture>(), targets: new Set<THREE.RenderTarget>(), storage: new Set<THREE.BufferAttribute>() };
      for (const s of known.all) {
        for (const g of s.geometries()) e.geometries.add(g);
        for (const t of s.textures.all()) e.textures.add(t);
        for (const t of s.targets.all()) e.targets.add(t);
        for (const a of s.storage.all()) e.storage.add(a);
      }
      return e;
    };
    // (Held from here on: noted weakly, what the collector takes during a rest would never be freed on the GPU.)
    const mine = { geometries: this.geometries(), textures: new Set([...textureRoots(roots), ...this.textures.all()]), targets: this.targets.all(), storage: this.storage.all() };
    const ros = [...this.books.objects._renderObjects];
    for (let i = 0; i < ros.length; i++) {
      ros[i].dispose();
      if (i % FREE_AT_ONCE === FREE_AT_ONCE - 1) yield 0;
    }
    out.renderObjects = ros.length;
    let elsewhere = others();
    let bytes = 0;
    /** `more` bytes went: is it time to rest? */
    const enough = (more: number): boolean => (bytes += more, ++n % FREE_AT_ONCE === 0 || bytes >= FREE_BYTES_AT_ONCE);
    const freed = (): number => {
      const b = bytes;
      bytes = 0;
      return b;
    };
    // Every geometry the renderer holds that no other world draws: this one's, and any whose last object went before.
    let n = 0;
    for (const g of new Set([...mine.geometries, ...(r._geometries?._geometryDisposeListeners?.keys() ?? [])])) {
      if (elsewhere.geometries.has(g)) continue;
      out.geometries++;
      const interleaved = [...Object.values(g.attributes), g.index].filter((a): a is THREE.InterleavedBufferAttribute => !!(a as THREE.InterleavedBufferAttribute | null)?.isInterleavedBufferAttribute);
      g.dispose();
      // three r186's WebGPU backend forgets an interleaved attribute's destroyed buffer under the attribute only, not
      // under its InterleavedBuffer (every Sprite shares one): forget it there too, so it is made again.
      for (const a of interleaved) {
        r.backend?.delete?.(a.data);
        r._geometries?.attributeCall?.delete(a);
        r._geometries?.attributeCall?.delete(a.data);
      }
      if (enough([...Object.values(g.attributes), g.index].reduce((sum, a) => sum + (a?.array?.byteLength ?? 0), 0))) {
        yield freed();
        elsewhere = others();
      }
    }
    this.handOver();
    this.forgetMaterials();
    this.forgetGroups(elsewhere.textures);
    const own = new Set(r._frameBufferTargets?.values() ?? []);
    for (const rt of mine.targets) {
      if (elsewhere.targets.has(rt) || own.has(rt) || (rt as { isCanvasTarget?: boolean }).isCanvasTarget) continue;
      rt.dispose();
      out.renderTargets++;
      // (Half floats, most of them, and a depth.)
      if (enough(bytesOfPicture(rt) * (rt.depthBuffer ? 3 : 2))) {
        yield freed();
        elsewhere = others();
      }
    }
    for (const t of mine.textures) {
      if (elsewhere.textures.has(t)) continue;
      t.dispose();
      out.textures++;
      if (enough(bytesOfPicture(t as { image?: unknown }))) {
        yield freed();
        elsewhere = others();
      }
    }
    // The buffers its shaders read by themselves (instances, bones, what the culler writes): three frees those of a
    // geometry with it, and the rest never.
    for (const a of mine.storage) {
      if (elsewhere.storage.has(a)) continue;
      r._attributes?.delete?.(a);
      if (enough(a.array?.byteLength ?? 0)) {
        yield freed();
        elsewhere = others();
      }
    }
    this.textures.clear();
    this.targets.clear();
    this.storage.clear();
    // Nothing may be drawn in it again; a renderer still pointing at it gets empty books.
    if (known.current === this) {
      this.books = { objects: this.books.objects, contexts: make(this.books.contexts, this.renderer), lists: make(this.books.lists) };
      this.install();
      r._currentRenderContext = null;
    }
    return out;
  }

  /**
   * three r186 lists under every texture the bind groups that have it, and takes a destroyed one off the list of the
   * texture it had last: put another in its place meanwhile, and the first, when the next world draws it too, keeps the
   * group, its other textures and whatever listens to those.
   */
  private forgetGroups(kept: Iterable<THREE.Texture>): void {
    const { _bindings: bindings, _textures: textures } = internals(this.renderer);
    if (!bindings?.has || !textures?.has || !textures.get) return;
    for (const t of kept) {
      if (!textures.has(t)) continue;
      const { bindGroups } = textures.get(t);
      if (bindGroups) for (const g of bindGroups) if (!bindings.has(g)) bindGroups.delete(g);
    }
  }

  /**
   * three r186 has one node for each property of a material (`envMap`, `clearcoat`...), for all worlds, and it keeps the
   * last material it was read for: of a property few have, that is one of this world's, and a material's own functions
   * may hold all of the game that made it.
   */
  private forgetMaterials(): void {
    const drawn = new Set<unknown>();
    for (const s of slotsOf.get(this.renderer)!.all) if (s !== this) for (const ro of s.books.objects._renderObjects) drawn.add(ro.material);
    for (const node of materialReads) if (node.reference && !drawn.has(node.reference)) node.reference = null;
  }

  /**
   * The geometries of this world that another one draws too stay, and with them, in three r186, the function that is to
   * free them: it holds the render object that drew them first, so its scene, so this whole world (some 70 MB of a
   * phone's memory a town). Have it made again for a render object of the world that is left.
   */
  private handOver(): void {
    const geos = internals(this.renderer)._geometries, listeners = geos?._geometryDisposeListeners;
    if (!geos?.initGeometry || !listeners) return;
    // By who drew it first, not by what this world still drew at the end: it may have dropped its own object long before.
    const left = new Set<THREE.BufferGeometry>();
    for (const g of listeners.keys()) if ((firstDrawnIn.get(g) ?? this.id) === this.id) left.add(g);
    if (!left.size) return;
    for (const s of slotsOf.get(this.renderer)!.all) {
      if (s === this) continue;
      for (const ro of s.books.objects._renderObjects) {
        const g = ro.geometry;
        if (!g || !left.delete(g)) continue;
        g.removeEventListener('dispose', listeners.get(g)! as never);
        const count = geos.info?.memory.geometries;
        geos.initGeometry(ro);
        firstDrawnIn.set(g, s.id);
        // (It counts the geometry once more.)
        if (count !== undefined) geos.info!.memory.geometries = count;
      }
    }
  }
}

/** Tell the current slot of each texture, storage buffer and instanced attribute the renderer uploads and each render target it draws into. */
function watchUploads(renderer: THREE.WebGPURenderer): void {
  watchMaterialReads();
  const geos = internals(renderer)._geometries;
  if (geos?.initGeometry) {
    const init = geos.initGeometry.bind(geos);
    geos.initGeometry = (ro) => {
      init(ro);
      if (ro.geometry) firstDrawnIn.set(ro.geometry, slotsOf.get(renderer)!.current.id);
    };
  }
  const textures = internals(renderer)._textures;
  if (!textures?.updateTexture || !textures.updateRenderTarget) return;
  const updateTexture = textures.updateTexture.bind(textures);
  const updateRenderTarget = textures.updateRenderTarget.bind(textures);
  const current = (): WorldSlot => slotsOf.get(renderer)!.current;
  textures.updateTexture = (t, o) => {
    const x = t as THREE.Texture & { isRenderTargetTexture?: boolean; isDepthTexture?: boolean; isFramebufferTexture?: boolean };
    // A render target's own textures go with it.
    if (!x.isRenderTargetTexture && !x.isDepthTexture && !x.isFramebufferTexture) current().noteTexture(t);
    return updateTexture(t, o);
  };
  textures.updateRenderTarget = (rt, l) => {
    current().noteTarget(rt);
    return updateRenderTarget(rt, l);
  };
  const attributes = internals(renderer)._attributes;
  if (!attributes?.update) return;
  const update = attributes.update.bind(attributes);
  attributes.update = (a, type) => {
    // An instanced mesh's matrices and colours are read as vertex attributes no geometry has. (three r186's WebGPU
    // backend can't free the attributes of an interleaved buffer one by one; there the matrices are in storage.)
    const x = a as THREE.BufferAttribute & { isInstancedBufferAttribute?: boolean; isInterleavedBufferAttribute?: boolean };
    const instances = x.isInstancedBufferAttribute === true && !(x.isInterleavedBufferAttribute && internals(renderer).backend?.isWebGPUBackend);
    if (type >= STORAGE || instances) current().noteStorage(a);
    return update(a, type);
  };
}
