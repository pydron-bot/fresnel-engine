/**
 * One shader build for all the instanced meshes that draw one material alike.
 *
 * three r186 builds a mesh's shader (on the main thread, tens of ms on a phone) and keeps the result for the meshes
 * after it, except instanced ones: each is given a build of its own, because the result holds that mesh's matrices
 * and colours. The code is the same: Curbside built 397 shaders while loading to get 123.
 *
 * Here the second mesh gets the first one's result with its own matrices and colours put in. Only where that is all
 * there is to it: the same material and everything else three goes by, matrices in a storage buffer
 * (`stableShaders.ts`, so WebGPU), and nothing else of the first mesh's in the result (motion vectors keep the last
 * frame's matrices, `range()` makes values per copy). Anything else is built as three does.
 */
import * as THREE from 'three/webgpu';
import { STABLE, stabilizeInstances } from './stableShaders';

interface Attribute { array: ArrayLike<number>; version: number; usage: number; updateRanges: { start: number; count: number }[]; clearUpdateRanges(): void; isInstancedBufferAttribute?: boolean }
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

/** The colours as three's `instance()` reads them: an attribute of its own over the same numbers, kept in step. */
const colourViews = new WeakMap<object, Attribute>();
function colourView(colours: Attribute): Attribute {
  let view = colourViews.get(colours);
  if (!view) colourViews.set(colours, (view = new THREE.InstancedBufferAttribute(colours.array as Float32Array, 3) as unknown as Attribute));
  return view;
}

const own = (group: Group) => group.bindings[0]?.groupNode?.shared !== true;
const valueOf = (b: Binding) => b.nodeUniform?.value as (Attribute & Record<string, unknown>) | undefined;

/** What in `state` belongs to the mesh it was built for; null where that is more than its matrices and colours. */
function partsOf(state: BuiltState, mesh: THREE.InstancedMesh): { matrices: Binding[]; colours: NodeAttribute[] } | null {
  // three's `instance()` keeps last frame's matrices after each draw of the mesh it built for. It does so whether or not
  // the code reads them (a material with a velocity of its own doesn't): on another mesh it finds none, and throws.
  const { AFTER_OBJECT } = (THREE as unknown as { EventNode: { AFTER_OBJECT: string } }).EventNode;
  if (state.updateAfterNodes.some((n) => (n as { eventType?: string }).eventType === AFTER_OBJECT)) return null;
  const matrices: Binding[] = [];
  for (const group of state.bindings) {
    if (!own(group)) continue;
    for (const b of group.bindings) {
      const value = valueOf(b);
      if (value === (mesh.instanceMatrix as unknown)) matrices.push(b);
      // Last frame's matrices, or numbers made for this mesh (a `uniformArray` is the material's, or the lights').
      else if (value?.[STABLE] === true || (b.isNodeUniformBuffer && b.nodeUniform?.isArrayBufferNode !== true)) return null;
    }
  }
  const colours: NodeAttribute[] = [];
  for (const a of state.nodeAttributes) {
    const attribute = a.node?.attribute;
    if (!attribute) continue;
    if (mesh.instanceColor && attribute.array === mesh.instanceColor.array) colours.push(a);
    else if (attribute.isInstancedBufferAttribute) return null;
  }
  return matrices.length === 1 && colours.length <= 1 ? { matrices, colours } : null;
}

/** `state`, built for `from`, for `to`; null where it can't be. */
export function twinState(state: BuiltState, from: THREE.InstancedMesh, to: THREE.InstancedMesh): BuiltState | null {
  const parts = partsOf(state, from);
  if (!parts || (parts.colours.length > 0 && !to.instanceColor)) return null;
  const bindings = state.bindings.map((group) => {
    if (!own(group)) return group;
    const copy = Object.assign(Object.create(Object.getPrototypeOf(group)), group) as Group;
    copy.bindings = group.bindings.map((b) => {
      if (!parts.matrices.includes(b)) return b;
      return Object.assign(b.clone(), {
        nodeUniform: Object.create(b.nodeUniform!, { value: { value: to.instanceMatrix, writable: true, enumerable: true } }),
        _attribute: to.instanceMatrix,
        _buffer: to.instanceMatrix.array,
      });
    });
    return copy;
  });
  let { nodeAttributes, updateBeforeNodes } = state;
  if (parts.colours.length) {
    const colours = to.instanceColor as unknown as Attribute;
    const view = colourView(colours);
    nodeAttributes = nodeAttributes.map((a) => (parts.colours.includes(a)
      ? Object.assign(Object.create(Object.getPrototypeOf(a)), a, { node: Object.create(a.node!, { attribute: { value: view, writable: true, enumerable: true } }) })
      : a));
    // As three's `instance()` does for the mesh it built for (whose own stays in the list: it does no harm).
    const Event = (THREE as unknown as { EventNode: { new (type: string, f: () => void): object; BEFORE_FRAME: string } }).EventNode;
    updateBeforeNodes = [...updateBeforeNodes, new Event(Event.BEFORE_FRAME, () => {
      if (view.version === colours.version) return;
      view.clearUpdateRanges();
      view.updateRanges.push(...colours.updateRanges);
      colours.clearUpdateRanges();
      view.version = colours.version;
    })];
  }
  const State = state.constructor as new (...a: unknown[]) => BuiltState;
  return new State(state.vertexShader, state.fragmentShader, state.computeShader, nodeAttributes, bindings, state.updateNodes,
    updateBeforeNodes, state.updateAfterNodes, state.observer, state.hardwareClipping, state.transforms);
}

/** Everything three goes by, but for which mesh it is; and what that covered for: the parts a mesh may lack. */
function twinKey(r: RenderObject): string {
  const { object, material } = r;
  const { uuid, instanceColor: c, instanceMatrix: m } = object;
  let key: number;
  object.uuid = '';
  try { key = r.getCacheKey(); } finally { object.uuid = uuid; }
  return `${key}|${material.uuid}|${material.version}|${object.type}|${m.usage}|${c ? `${c.usage},${c.itemSize}` : '-'}`;
}

const eligible = ({ object: o }: RenderObject) =>
  o.isInstancedMesh === true && !o.morphTexture && !(o as { skeleton?: unknown }).skeleton &&
  (o.instanceColor as { isStorageInstancedBufferAttribute?: boolean } | null)?.isStorageInstancedBufferAttribute !== true;

/**
 * Reuse builds between instanced meshes on `renderer`. Returns how many builds that saved so far. `check` is given
 * each reused state with the one three builds for the same mesh (which then costs what it saves: for tests).
 */
export function shareInstanceBuilds(renderer: THREE.WebGPURenderer, check?: (ours: BuiltState, built: BuiltState, mesh: THREE.InstancedMesh) => void): () => number {
  const nodes = (renderer as unknown as { _nodes?: Nodes })._nodes;
  const backend = renderer.backend as unknown as { isWebGPUBackend?: boolean };
  let saved = 0;
  if (!backend.isWebGPUBackend || !nodes?.nodeBuilderCache || typeof nodes.getForRender !== 'function') return () => 0;
  // Weakly: a build lasts as long as three keeps it, and the mesh it was made for.
  const first = new Map<string, { state: WeakRef<BuiltState>; mesh: WeakRef<THREE.InstancedMesh> }>();
  const original = nodes.getForRender;
  nodes.getForRender = function (r, useAsync) {
    if (this.get(r).nodeBuilderState !== undefined || !eligible(r)) return original.call(this, r, useAsync);
    const cacheKey = this.getForRenderCacheKey(r);
    if (this.nodeBuilderCache.has(cacheKey)) return original.call(this, r, useAsync);
    const key = twinKey(r);
    const known = first.get(key);
    const state = known?.state.deref();
    const mesh = known?.mesh.deref();
    if (state && mesh) {
      stabilizeInstances(r.object);
      const twin = twinState(state, mesh, r.object);
      if (twin) {
        saved++;
        if (check) {
          const built = original.call(this, r, false) as BuiltState;
          check(twin, built, r.object);
          return built;
        }
        this.nodeBuilderCache.set(cacheKey, twin);
      }
      return original.call(this, r, useAsync);
    }
    const remember = (s: BuiltState) => {
      first.set(key, { state: new WeakRef(s), mesh: new WeakRef(r.object) });
      return s;
    };
    const built = original.call(this, r, useAsync);
    return built instanceof Promise ? built.then(remember) : remember(built);
  };
  return () => saved;
}

/** A state's code with its uniforms numbered by first use, their declarations left out; and each one's type and value. */
function plain(state: BuiltState): { lines: string[]; uniforms: string } {
  const code = `${state.vertexShader}\n${state.fragmentShader}`;
  const declared = new Map([...code.matchAll(/^\t(nodeUniform\d+) : (.+?),?$/gm)].map((m) => [m[1], m[2]]));
  const names = new Map<string, string>();
  const lines = code.replace(/^\tnodeUniform\d+ : .+\n/gm, '').replace(/nodeUniform\d+/g, (n) => {
    if (!names.has(n)) names.set(n, `u${names.size}`);
    return names.get(n)!;
  }).split('\n');
  const values = new Map<string, unknown>();
  for (const group of state.bindings) {
    for (const b of group.bindings as (Binding & { uniforms?: { name: string; nodeUniform?: { node?: ValueNode } }[] })[]) {
      for (const u of b.uniforms ?? []) values.set(u.name, u.nodeUniform?.node?.value);
    }
  }
  const text = (v: unknown) => String((v as { toArray?(): number[] } | null)?.toArray?.() ?? v);
  return { lines, uniforms: [...names].map(([name, u]) => `${u} ${declared.get(name)} ${text(values.get(name))}`).join('\n') };
}

/** How a reused state differs from three's own for the same mesh, in anything the renderer reads; [] where it doesn't. */
export function twinDifferences(ours: BuiltState, built: BuiltState): string[] {
  const out: string[] = [];
  const same = (what: string, a: unknown, b: unknown) => { if (a !== b) out.push(what); };
  // Two builds may number the same uniforms in another order: number them as the code first uses them.
  const [mine, theirs] = [ours, built].map(plain);
  mine.lines.forEach((line, i) => { if (line !== theirs.lines[i] && out.length < 3) out.push(`code line ${i + 1}: ${line.trim()} / ${theirs.lines[i]?.trim()}`); });
  same('code length', mine.lines.length, theirs.lines.length);
  same('uniforms', mine.uniforms, theirs.uniforms);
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

// ---------------------------------------------------------------- measurement only (never landed): the load trace
/* eslint-disable */
const LT = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
export const ltHas = (k: string): boolean => (LT.get('lt') ?? '').split(',').includes(k);
const T3: any = THREE;
const nw = () => performance.now();
export function installLoadTrace(renderer: any, pipeline: any): void {
  const g: any = globalThis;
  if (g.__loadTrace) return;
  const b: Record<string, { n: number; self: number; incl: number; depth: number }> = {};
  const stack: { c: number }[] = [];
  const timed = (label: string | ((a: any[]) => string), o: any) => function (this: any, ...a: any[]) {
    const l = typeof label === 'string' ? label : label(a);
    const e = (b[l] ??= { n: 0, self: 0, incl: 0, depth: 0 });
    const f = { c: 0 };
    stack.push(f); e.depth++;
    const t = nw();
    try { return o.apply(this, a); } finally {
      const d = nw() - t;
      stack.pop(); e.depth--;
      if (stack.length) stack[stack.length - 1].c += d;
      e.n++; e.self += d - f.c; if (!e.depth) e.incl += d;
    }
  };
  const wrap = (o: any, name: string, label: string | ((a: any[]) => string)) => { if (o && typeof o[name] === 'function') o[name] = timed(label, o[name]); };
  const seen: Record<string, WeakSet<object>> = {};
  const per = (label: string) => (a: any[]) => {
    const s = (seen[label] ??= new WeakSet());
    if (s.has(a[0])) return `${label} [again]`;
    s.add(a[0]);
    return `${label} [first]`;
  };
  const builds: any[] = [];
  const frames: any[] = [];
  const ids = new WeakMap<object, number>(); let nid = 0;
  const id = (o: any): number => (o ? ids.get(o) ?? (ids.set(o, ++nid), nid) : 0);
  const nodes = renderer._nodes, backend = renderer.backend;
  // One node build: its stages, the nodes it made and used.
  const nextId = () => new T3.Node().id;
  const propsKey = (m: any): string => Object.keys(m).filter((p) => !/^(is[A-Z]|_)|^(visible|version|uuid|name|opacity|userData)$/.test(p)).map((p) => {
    const v = m[p];
    return `${p}=${v === null ? 'null' : typeof v === 'number' ? (p === 'side' ? v : v !== 0 ? 1 : 0) : typeof v === 'object' ? (v.isTexture ? `tex${v.mapping},${v.magFilter},${v.minFilter},${v.wrapS},${v.wrapT}` : '{}') : typeof v === 'function' ? 'fn' : v}`;
  }).join('|');
  const create = backend.createNodeBuilder;
  let current: any = null;
  backend.createNodeBuilder = function (object: any, r: any) {
    const nb = create.call(this, object, r);
    const own = nb.build;
    nb.build = function (this: any) {
      const rec: any = { ro: current, st: {} };
      const id0 = nextId();
      const pre = this.prebuild, code = this.buildCode, set = this.setBuildStage;
      let t = nw(), stage = 'prebuild', depth = 0;
      const mark = (next: string) => { const n = nw(); rec.st[stage] = (rec.st[stage] ?? 0) + n - t; t = n; stage = next; };
      this.prebuild = function () { depth++; pre.call(this); depth--; };
      this.setBuildStage = function (s: any) { mark(s ?? 'code'); return set.call(this, s); };
      this.buildCode = function () { mark('code'); return code.call(this); };
      const t0 = nw();
      const out = own.call(this);
      mark('');
      rec.ms = nw() - t0;
      rec.made = nextId() - id0 - 1;
      rec.used = this.nodes.size;
      rec.vs = this.vertexShader ?? ''; rec.fs = this.fragmentShader ?? ''; rec.cs = this.computeShader ?? '';
      const ro = current, m = this.material;
      rec.compute = !m;
      if (m) {
        const o = this.object, ctx = ro?.context, rt = renderer.getRenderTarget();
        const src = renderer._currentSourceMaterial;
        rec.mat = id(m); rec.mname = m.name || m.type; rec.mtype = m.type; rec.src = src && src !== m ? id(src) : 0; rec.sname = src && src !== m ? src.name || src.type : '';
        rec.obj = id(o); rec.oname = o.name || o.parent?.name || o.type; rec.otype = o.isInstancedMesh ? 'InstancedMesh' : o.isBatchedMesh ? 'BatchedMesh' : o.isSkinnedMesh ? 'SkinnedMesh' : o.type; rec.count = o.count ?? 0; rec.colour = !!o.instanceColor;
        rec.ctx = ctx?.id; rec.pass = rt ? `${rt.textures.length}x${rt.texture.format}/${rt.texture.type} s${rt.samples} d${rt.depthBuffer} "${rt.texture.name}"` : 'canvas'; rec.mrt = renderer.getMRT() ? Object.keys(renderer.getMRT().outputNodes).join('+') : '';
        rec.shadow = !!m.isShadowPassMaterial; rec.lights = id(this.lightsNode); rec.cam = this.camera?.type;
        rec.recv = !!o.receiveShadow; rec.geo = ro?.getGeometryCacheKey() ?? ''; rec.prog = m.customProgramCacheKey(); rec.props = propsKey(m); rec.clip = ro?.clippingContextCacheKey; rec.dyn = ro?.getDynamicCacheKey();
      }
      builds.push(rec);
      return out;
    };
    return nb;
  };
  const render = nodes.getForRender;
  nodes.getForRender = function (ro: any, a: any) { const p = current; current = ro; try { return render.call(this, ro, a); } finally { current = p; } };
  wrap(nodes, 'getForRender', 'nodes.getForRender (build)');
  wrap(nodes, 'getForCompute', 'nodes.getForCompute');
  for (const m of ['updateBefore', 'updateForRender', 'updateAfter']) wrap(nodes, m, per(`nodes.${m}`));
  wrap(renderer._geometries, 'updateForRender', per('geometries.updateForRender'));
  wrap(renderer._bindings, 'updateForRender', per('bindings.updateForRender'));
  wrap(renderer._pipelines, 'getForRender', per('pipelines.getForRender'));
  const get = renderer._objects.get;
  let patched = false;
  renderer._objects.createRenderObject = timed('objects.create (keys)', renderer._objects.createRenderObject);
  renderer._objects.get = timed('objects.get', function (this: any, ...a: any[]) {
    const ro = get.apply(this, a);
    if (!patched) {
      patched = true;
      const p = Object.getPrototypeOf(ro);
      for (const k of ['getMaterialCacheKey', 'getDynamicCacheKey']) wrap(p, k, `ro.${k}`);
    }
    return ro;
  });
  for (const m of ['createRenderPipeline', 'createProgram', 'createBindings', 'createUniformBuffer', 'updateBinding', 'createTexture', 'updateTexture', 'generateMipmaps', 'createAttribute', 'createIndexAttribute', 'createStorageAttribute', 'updateAttribute', 'beginRender', 'finishRender', 'compute', 'createComputePipeline', '_completeCompile', 'createSampler', 'updateSampler']) wrap(backend, m, `backend.${m}`);
  wrap(renderer, '_projectObject', 'renderer._projectObject');
  wrap(renderer, '_renderScene', 'renderer._renderScene (rest)');
  const rf = pipeline.recordFrame;
  pipeline.recordFrame = timed('recordFrame (rest)', function (this: any, ...a: any[]) {
    const n = builds.length, t = nw(), again: any = {};
    const sum = () => Object.entries(b).filter(([k]) => k.includes('[again]')).reduce((s, [, v]) => s + v.self, 0);
    const s0 = sum(), bt = b['nodes.getForRender (build)']?.self ?? 0;
    const r = rf.apply(this, a);
    frames.push({ ms: +(nw() - t).toFixed(1), builds: builds.length - n, buildMs: +((b['nodes.getForRender (build)']?.self ?? 0) - bt).toFixed(1), againMs: +(sum() - s0).toFixed(1), done: r });
    return r;
  });
  wrap(pipeline, 'forcePrewarmState', 'forcePrewarmState');
  // Which TSL functions run, how often, in how many builds, and what they make (their own run includes this: ask for it).
  const fns = new Map<string, any>();
  if (ltHas('fns')) {
    const sn = T3.TSL.Fn(() => T3.TSL.float(1)).shaderNode;
    const proto = Object.getPrototypeOf(sn.call([]));
    const names = new WeakMap<object, string>();
    const callOf = proto.call;
    const live: any[] = [];
    proto.call = function (builder: any) {
      const f = this.shaderNode.jsFunc;
      let k = names.get(f);
      if (!k) names.set(f, (k = f.toString().replace(/\s+/g, ' ').slice(0, 220)));
      let e = fns.get(k!);
      if (!e) fns.set(k!, (e = { k, calls: 0, builds: new Set(), fs: new Set(), made: 0, ms: 0, selfMade: 0, layout: !!this.shaderNode.layout, depth: 0 }));
      e.calls++; e.builds.add(builder); e.fs.add(f); e.depth++;
      const me = { made: 0 }; live.push(me);
      const i0 = nextId(), t0 = nw();
      try { return callOf.call(this, builder); } finally {
        const made = nextId() - i0 - 1;
        live.pop(); if (live.length) live[live.length - 1].made += made + 2;
        e.depth--; e.selfMade += made - me.made; if (!e.depth) { e.made += made; e.ms += nw() - t0; }
      }
    };
  }
  const NAME = /\b(nodeUniform|nodeVarying|nodeVar|nodeConst|nodeAttribute|NodeBuffer_|StructType|nodeCode|fn)(\d+)\b/g;
  const norm = (code: string): string => {
    const types: Record<string, string> = {};
    const body = code.replace(/\[ ?\d+ ?\]/g, '[N]').replace(/, ?\d+ ?>/g, ', N>').split('\n').filter((l) => {
      const w = /^\s*(?:@[^)]*\)\s*)*(?:@interpolate\([^)]*\)\s*)?(?:var(?:<[^>]*>)?\s+)?((?:nodeUniform|nodeVarying|nodeVar|nodeAttribute|NodeBuffer_)\d+(?:_sampler)?)\s*:\s*([^=;]+?)[,;]?\s*$/.exec(l) ?? null;
      if (w) { types[w[1]] = w[2]; return false; }
      const x = /^\s*((?:(?:uniform|in|out|flat|highp|mediump|lowp|centroid|smooth|layout\([^)]*\))\s+)*\w+)\s+((?:nodeUniform|nodeVarying|nodeVar|nodeAttribute)\d+)(\[N\])?;\s*$/.exec(l);
      if (x) { types[x[2]] = x[1]; return false; }
      return true;
    }).join('\n');
    const names = new Map<string, string>(); const order: string[] = [];
    const out = body.replace(NAME, (all, kind) => { let n = names.get(all); if (!n) { names.set(all, (n = `${kind}#${names.size}`)); order.push(types[all] ?? '?'); } return n; });
    return out + '\n' + order.join();
  };
  g.__loadTrace = {
    b, frames, builds, fns, backend,
    report(): any {
      const uniq = new Map<string, number>();
      const key = (s: string) => uniq.get(s) ?? (uniq.set(s, uniq.size), uniq.size - 1);
      const cache = new Map<string, number>();
      const nk = (s: string) => { let v = cache.get(s); if (v === undefined) cache.set(s, (v = key(norm(s)))); return v; };
      return {
        parallel: !!backend.parallel, isolated: g.crossOriginIsolated,
        buckets: Object.fromEntries(Object.entries(b).map(([k, v]) => [k, { n: v.n, self: +v.self.toFixed(1), incl: +v.incl.toFixed(1) }])),
        frames,
        builds: builds.map(({ ro, vs, fs, cs, geo, prog, props, ...r }) => ({ ...r, st: Object.fromEntries(Object.entries(r.st).map(([k, v]: any) => [k, +v.toFixed(2)])), ms: +r.ms.toFixed(2), rv: key(vs), rf: key(fs), rc: key(cs), nv: nk(vs), nf: nk(fs), lv: vs.length, lf: fs.length, geo: key(geo ?? ''), geoS: geo, prog: key(String(prog)), props: key(props ?? ''), propsS: undefined })),
        fns: [...fns.values()].map((e) => ({ k: e.k, calls: e.calls, builds: e.builds.size, fs: e.fs.size, made: e.made, ms: +e.ms.toFixed(1), selfMade: e.selfMade, layout: e.layout })),
      };
    },
  };
}
