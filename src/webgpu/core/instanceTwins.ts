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
import { installFastWalk } from './fastWalk';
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


/** Prototype: a twin that also carries last frame's matrices (motion vectors), and matrices held in vertex attributes (WebGL 2). */
const lastMatrices = new WeakMap<object, any>();
const buffers = new WeakMap<object, any>();
const interleaved = (m: any) => { let b = buffers.get(m); if (!b) buffers.set(m, (b = new (THREE as any).InstancedInterleavedBuffer(m.array, 16, 1))); return b; };
const twinWide = new Set<string>();
const glUbo = { on: false };
/** One copy of a mesh's last matrices, whoever builds for it: three keeps the one `clone` gives it. */
function withLast<T>(mesh: any, build: () => T): T {
  const m = mesh.instanceMatrix;
  if (!(ltHas('vtwins') || ltHas('gltwins')) || Object.hasOwn(m, 'clone')) return build();
  m.clone = () => { let l = lastMatrices.get(mesh); if (!l) lastMatrices.set(mesh, (l = Object.getPrototypeOf(m).clone.call(m))); return l; };
  try { return build(); } finally { delete m.clone; }
}
export const twinWhy: Record<string, number> = {};
export function twinState2(state: any, from: any, to: any): any {
  const no = (why: string) => { twinWhy[why] = (twinWhy[why] ?? 0) + 1; return null; };
  const { EventNode: Event } = THREE as any;
  const after = state.updateAfterNodes.filter((n: any) => n.eventType === Event.AFTER_OBJECT);
  if (after.length > 1 || after.some((n: any) => !/previousInstanceMatrix/.test(String(n.callback)))) return no('another after-object event');
  const swaps = new Map<any, any>();
  const lastOf = (mesh: any) => { let l = lastMatrices.get(mesh); if (!l) lastMatrices.set(mesh, (l = mesh.instanceMatrix.clone())); return l; };
  let current = 0, last = 0;
  for (const g of state.bindings) if (own(g)) for (const b of g.bindings) {
    const v: any = valueOf(b);
    if (v === from.instanceMatrix) { swaps.set(b, to.instanceMatrix); current++; }
    else if (v?.[STABLE] === true) { swaps.set(b, lastOf(to)); last++; }
    else if (b.isNodeUniformBuffer && b.nodeUniform?.isArrayBufferNode !== true) return no('a uniform buffer of its own');
  }
  const attrs = new Map<any, any>();
  const colours = to.instanceColor;
  for (const a of state.nodeAttributes) {
    const at: any = a.node?.attribute;
    if (!at) continue;
    if (from.instanceColor && (at.array ?? at.data?.array) === from.instanceColor.array) { if (!colours) return no('no colours'); attrs.set(a, colourView(colours)); }
    else if (at.isInterleavedBufferAttribute && at.data.stride === 16 && at.data.isInstancedInterleavedBuffer) {
      const cur = at.data.array === from.instanceMatrix.array;
      const buffer = interleaved(cur ? to.instanceMatrix : lastOf(to));
      buffer.setUsage(at.data.usage);
      attrs.set(a, Object.assign(new THREE.InterleavedBufferAttribute(buffer, at.itemSize, at.offset), { isInstancedBufferAttribute: at.isInstancedBufferAttribute }));
      if (cur) current++; else last++;
    } else if (at.isInstancedBufferAttribute) return no('an instanced attribute of its own');
  }
  if (!current) return no('no matrices found');
  if (last && !after.length) return no('last matrices without their event');
  const bindings = state.bindings.map((group: any) => {
    if (!own(group)) return group;
    const copy = Object.assign(Object.create(Object.getPrototypeOf(group)), group);
    copy.bindings = group.bindings.map((b: any) => { const v = swaps.get(b); return v ? Object.assign(b.clone(), { nodeUniform: Object.create(b.nodeUniform, { value: { value: v, writable: true, enumerable: true } }), _attribute: v, _buffer: v.array }) : b; });
    return copy;
  });
  const nodeAttributes = state.nodeAttributes.map((a: any) => (attrs.has(a) ? Object.assign(Object.create(Object.getPrototypeOf(a)), a, { node: Object.create(a.node, { attribute: { value: attrs.get(a), writable: true, enumerable: true } }) }) : a));
  const sync = (view: any, src: any) => { if (view.version === src.version) return; view.clearUpdateRanges(); view.updateRanges.push(...src.updateRanges); src.clearUpdateRanges(); view.version = src.version; };
  const before = [...state.updateBeforeNodes];
  const view = colours && [...attrs.values()].includes(colourViews.get(colours)) ? colourViews.get(colours) : null;
  const matrixView = buffers.get(to.instanceMatrix);
  if (view || matrixView) before.push(new Event(Event.BEFORE_FRAME, () => { if (view) sync(view, colours); if (matrixView) sync(matrixView, to.instanceMatrix); }));
  const afters = state.updateAfterNodes.filter((n: any) => !after.includes(n));
  if (after.length) afters.push(new Event(Event.AFTER_OBJECT, () => { const l = lastOf(to); l.array.set(to.instanceMatrix.array); l.version = to.instanceMatrix.version; const b = buffers.get(l); if (b) b.version = l.version; }));
  return new state.constructor(state.vertexShader, state.fragmentShader, state.computeShader, nodeAttributes, bindings, state.updateNodes, before, afters, state.observer, state.hardwareClipping, state.transforms);
}

/** Everything three goes by, but for which mesh it is; and what that covered for: the parts a mesh may lack. */
function twinKey(r: RenderObject): string {
  const { object, material } = r;
  const { uuid, instanceColor: c, instanceMatrix: m } = object;
  let key: number;
  object.uuid = '';
  try { key = r.getCacheKey(); } finally { object.uuid = uuid; }
  return `${key}|${ltHas('anymat') ? '' : `${material.uuid}|${material.version}`}|${object.type}|${m.usage}|${c ? `${c.usage},${c.itemSize}` : '-'}`;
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
  if ((!backend.isWebGPUBackend && !ltHas('gltwins')) || !nodes?.nodeBuilderCache || typeof nodes.getForRender !== 'function') return () => 0;
  // Weakly: a build lasts as long as three keeps it, and the mesh it was made for.
  const first = new Map<string, { state: WeakRef<BuiltState>; mesh: WeakRef<THREE.InstancedMesh> }>();
  const three = nodes.getForRender;
  const original: typeof three = function (this: Nodes, r, useAsync) { return r.object.isInstancedMesh ? withLast(r.object, () => three.call(this, r, useAsync)) : three.call(this, r, useAsync); };
  nodes.getForRender = function (r, useAsync) {
    if (this.get(r).nodeBuilderState !== undefined || !eligible(r)) return original.call(this, r, useAsync);
    const cacheKey = this.getForRenderCacheKey(r);
    if (this.nodeBuilderCache.has(cacheKey)) return original.call(this, r, useAsync);
    const key = twinKey(r);
    const known = first.get(key);
    const state = known?.state.deref();
    const mesh = known?.mesh.deref();
    // (`live`: not a build three has let go of, with whatever chain it was made for.)
    if (state && mesh && (!ltHas('live') || state.usedTimes > 0)) {
      if (backend.isWebGPUBackend) stabilizeInstances(r.object);
      const twin = ltHas('vtwins') || ltHas('gltwins') ? twinState2(state, mesh, r.object) : twinState(state, mesh, r.object);
      if (twin) {
        saved++;
        if (check) {
          const built = original.call(this, r, false) as BuiltState;
          check(twin, built, r.object);
          return built;
        }
        this.nodeBuilderCache.set(cacheKey, twin);
      }
      // (WebGL 2: a mesh that can't be a twin goes through the count of its attributes below.)
      if (twin || backend.isWebGPUBackend) return original.call(this, r, useAsync);
    }
    const nodes2 = this as any;
    const wide = ltHas('gltwins') && !backend.isWebGPUBackend;
    if (wide && twinWide.has(key)) { const was = glUbo.on; glUbo.on = true; try { return original.call(this, r, useAsync); } finally { glUbo.on = was; } }
    if (wide) {
      const s = original.call(this, r, false) as BuiltState;
      if (s.nodeAttributes.length <= 16) { first.set(key, { state: new WeakRef(s), mesh: new WeakRef(r.object) }); return s; }
      twinWide.add(key);
      twinWhy['more than 16 attributes'] = (twinWhy['more than 16 attributes'] ?? 0) + 1;
      this.nodeBuilderCache.delete(cacheKey);
      nodes2.get(r).nodeBuilderState = undefined;
      const was = glUbo.on; glUbo.on = true;
      try { return original.call(this, r, useAsync); } finally { glUbo.on = was; }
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

const content = (a: any, b: any): [unknown, unknown] => (a === b || (a && b && a.length === b.length && Array.prototype.every.call(a, (v: number, i: number) => Object.is(v, b[i]))) ? [0, 0] : [0, 1]);
/** Prototype: names of every kind numbered by first use, and each uniform's value with who keeps it up to date. */
function strictDifferences(ours: any, built: any): string[] {
  const read = (state: any) => {
    const code = `${state.vertexShader}\n${state.fragmentShader}`.replace(/NodeBuffer_\d+|buffer\d+/g, 'NB');
    const types = new Map<string, string>();
    const body = code.replace(/^[ \t]*(nodeUniform\d+) : (.+?),?$\n/gm, (_a, n, t) => { types.set(n, t); return ''; })
      .replace(/^[ \t]*((?:uniform |highp |mediump |lowp )*\w+) (nodeUniform\d+)(\[[^\]]*\])?;$\n/gm, (_a, t, n, c) => { types.set(n, t + (c ?? '')); return ''; });
    const names = new Map<string, string>();
    const lines = body.replace(/(nodeUniform|nodeVarying|nodeVar|nodeConst|nodeAttribute|nodeCode|StructType)\d+/g, (n, k) => { if (!names.has(n)) names.set(n, `${k}#${names.size}`); return names.get(n)!; }).split('\n');
    const vals = new Map<string, any>();
    const ups = [...state.updateNodes, ...state.updateBeforeNodes];
    const kept = (n: any) => ups.includes(n) ? 'itself' : ups.find((u: any) => u.node === n)?.constructor.type ?? null;
    for (const g of state.bindings) for (const b of g.bindings) for (const u of b.uniforms ?? []) vals.set(u.name, u.nodeUniform?.node);
    const text = (v: any) => String(v?.toArray?.() ?? v);
    return { lines, uniforms: [...names].filter(([n]) => n.startsWith('nodeUniform')).map(([n, k]) => { const v = vals.get(n); return { k, type: types.get(n), value: v ? text(v.value) : '-', node: v, kept: v ? kept(v) : '-' }; }) };
  };
  const [a, b] = [read(ours), read(built)], out: string[] = [];
  const sort = (l: string[]) => [...l].sort().join('\n');
  const bare = (l: string[]) => { const m = new Map<string, number>(); for (const x of l) { const k = x.trim().replace(/#\d+/g, '#'); m.set(k, (m.get(k) ?? 0) + 1); } return m; };
  if (a.lines.join('\n') !== b.lines.join('\n')) {
    const [p, q] = [bare(a.lines), bare(b.lines)], only: string[] = [];
    for (const [k, n] of p) if ((q.get(k) ?? 0) !== n) only.push(`ours x${n} theirs x${q.get(k) ?? 0}: ${k.slice(0, 160)}`);
    for (const [k, n] of q) if (!p.has(k)) only.push(`theirs only x${n}: ${k.slice(0, 160)}`);
    const list = (us: any[]) => us.map((u) => `${u.type}=${u.value}`).sort();
    const [ua, ub] = [list(a.uniforms), list(b.uniforms)];
    out.push(`CODE ${a.lines.length} and ${b.lines.length} lines; ${only.length ? only.length + ' lines not in both || ' + only.slice(0, 14).join(' || ') : 'THE SAME LINES IN ANOTHER ORDER'}; uniforms ${ua.join() === ub.join() ? 'the same set' : 'NOT the same set: ' + ua.filter((x) => !ub.includes(x)).slice(0, 4).join(' ') + ' / ' + ub.filter((x) => !ua.includes(x)).slice(0, 4).join(' ')}`);
    return out;
  }
  a.uniforms.forEach((u: any, i: number) => {
    const w = b.uniforms[i];
    if (!w || u.k !== w.k || u.type !== w.type) out.push(`UNIFORM ${u.k} ${u.type} / ${w?.k} ${w?.type}`);
    else if (u.value !== w.value && u.node !== w.node) out.push(`${u.kept ? 'value, kept by ' + u.kept : 'VALUE NOBODY KEEPS'} ${u.type} ${u.value} / ${w.value} (${u.node?.constructor.type} ${u.node?.name ?? ''})`);
  });
  const names = [...new Set(out.map((x) => x.replace(/#\d+/g, '#')))];
  return names.filter((x) => !x.startsWith('value, kept by'));
}

/** How a reused state differs from three's own for the same mesh, in anything the renderer reads; [] where it doesn't. */
export function twinDifferences(ours: BuiltState, built: BuiltState): string[] {
  const out: string[] = [];
  const same = (what: string, a: unknown, b: unknown) => { if (a !== b) out.push(what); };
  if (ltHas('strict')) { out.push(...strictDifferences(ours, built)); } else {
  const [mine, theirs] = [ours, built].map(plain);
  mine.lines.forEach((line, i) => { if (line !== theirs.lines[i] && out.length < 3) out.push(`code line ${i + 1}: ${line.trim()} / ${theirs.lines[i]?.trim()}`); });
  same('code length', mine.lines.length, theirs.lines.length);
  same('uniforms', mine.uniforms, theirs.uniforms);
  }
  same('attributes', ours.nodeAttributes.length, built.nodeAttributes.length);
  ours.nodeAttributes.forEach((a, i) => {
    const b = built.nodeAttributes[i];
    same(`attribute ${a.name}`, `${a.name} ${a.type}`, `${b?.name} ${b?.type}`);
    same(`attribute ${a.name} data`, ...content(a.node?.attribute?.array, b?.node?.attribute?.array));
  });
  same('groups', ours.bindings.map((g) => `${g.name} ${g.bindings.length}`).join(), built.bindings.map((g) => `${g.name} ${g.bindings.length}`).join());
  ours.bindings.forEach((g, i) => {
    g.bindings.forEach((a, j) => {
      const b = built.bindings[i]?.bindings[j];
      same(`binding ${g.name} ${j}`, a.constructor, b?.constructor);
      if (a.isStorageBuffer) same(`buffer ${g.name} ${j}`, ...content(valueOf(a)?.array, b && valueOf(b)?.array));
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
  const links = { late: 0, lateMs: 0 };
  if (ltHas('cubeuv')) installCubeUv();
  if (ltHas('fast')) installFastWalk();
  if (ltHas('gltwins') && T3.GLSLNodeBuilder) {
    const p = T3.GLSLNodeBuilder.prototype, limit = p.getUniformBufferLimit;
    p.getUniformBufferLimit = function (this: any) { return this.object?.isInstancedMesh && !glUbo.on ? 0 : limit.call(this); };
  }
  if (ltHas('nolight')) {
    const p = T3.NodeMaterial.prototype, light = p.setupLighting, out = p.setupOutput;
    const blind = (m: any, builder: any) => { const r = builder.renderer; const mr = r.getMRT(); return !!mr && !!mr.outputNodes.reflectivity && !m.mrtNode && !m.outputNode && !m.fragmentNode; };
    p.setupLighting = function (this: any, builder: any) { return blind(this, builder) ? T3.TSL.vec3(0) : light.call(this, builder); };
    p.setupOutput = function (this: any, builder: any, o: any) { return blind(this, builder) ? o : out.call(this, builder, o); };
  }
  if (ltHas('latelink') && !backend.isWebGPUBackend) {
    const gl = backend.gl, crp = backend.createRenderPipeline;
    const queue: (() => void)[] = [];
    let late: any;
    backend.createRenderPipeline = function (this: any, ro: any, promises: any) {
      if (promises === null || this.parallel) return crp.call(this, ro, promises);
      const { pipeline } = ro, { fragmentProgram, vertexProgram } = pipeline;
      const programGPU = gl.createProgram();
      const fragmentShader = this.get(fragmentProgram).shaderGPU, vertexShader = this.get(vertexProgram).shaderGPU;
      gl.attachShader(programGPU, fragmentShader); gl.attachShader(programGPU, vertexShader); gl.linkProgram(programGPU);
      this.set(pipeline, { programGPU, fragmentShader, vertexShader });
      promises.push(new Promise<void>((done) => queue.push(() => { this._completeCompile(ro, pipeline); done(); })));
      clearTimeout(late); late = setTimeout(() => void pipeline.__drainLinks(), 1500); // (a chain rebuilt in play waits for these too)
    };
    pipeline.__drainLinks = async () => { const t0 = nw(); while (queue.length) { const t = nw(); while (queue.length && nw() - t < 100) { queue.shift()!(); links.late++; } await new Promise((r) => setTimeout(r, 0)); } links.lateMs = nw() - t0; };
  }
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
      rec.compute = !m; rec.attrs = this.getAttributesArray().length;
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
  const NAME = /\b(buffer|nodeUniform|nodeVarying|nodeVar|nodeConst|nodeAttribute|NodeBuffer_|StructType|nodeCode|fn)(\d+)\b/g;
  const norm = (code: string): string => {
    const types: Record<string, string> = {};
    const body = code.replace(/\[ ?\d+ ?\]/g, '[N]').replace(/, ?\d+ ?>/g, ', N>').split('\n').filter((l) => {
      const w = /^\s*(?:@[^)]*\)\s*)*(?:@interpolate\([^)]*\)\s*)?(?:var(?:<[^>]*>)?\s+)?((?:nodeUniform|nodeVarying|nodeVar|nodeAttribute|NodeBuffer_)\d+(?:_sampler)?)\s*:\s*([^=;]+?)[,;]?\s*$/.exec(l) ?? null;
      if (w) { types[w[1]] = w[2]; return false; }
      const x = /^\s*((?:(?:uniform|in|out|flat|highp|mediump|lowp|centroid|smooth|layout\([^)]*\))\s+)*\w+)\s+((?:nodeUniform|nodeVarying|nodeVar|nodeAttribute|buffer)\d+)(\[N\])?;\s*$/.exec(l);
      if (x) { types[x[2]] = x[1]; return false; }
      return true;
    }).join('\n');
    const names = new Map<string, string>(); const order: string[] = [];
    const out = body.replace(NAME, (all, kind) => { let n = names.get(all); if (!n) { names.set(all, (n = `${kind}#${names.size}`)); order.push(types[all] ?? '?'); } return n; });
    return out + '\n' + order.join();
  };
  g.__loadTrace = {
    b, frames, builds, fns, backend, twinWhy,
    report(): any {
      const uniq = new Map<string, number>();
      const key = (s: string) => uniq.get(s) ?? (uniq.set(s, uniq.size), uniq.size - 1);
      const cache = new Map<string, number>();
      const nk = (s: string) => { let v = cache.get(s); if (v === undefined) cache.set(s, (v = key(norm(s)))); return v; };
      return {
        parallel: !!backend.parallel, exts: backend.gl?.getSupportedExtensions().filter((e: string) => /parallel|clip/i.test(e)), twinWhy, links, isolated: g.crossOriginIsolated,
        buckets: Object.fromEntries(Object.entries(b).map(([k, v]) => [k, { n: v.n, self: +v.self.toFixed(1), incl: +v.incl.toFixed(1) }])),
        frames,
        builds: builds.map(({ ro, vs, fs, cs, geo, prog, props, ...r }) => ({ ...r, st: Object.fromEntries(Object.entries(r.st).map(([k, v]: any) => [k, +v.toFixed(2)])), ms: +r.ms.toFixed(2), rv: key(vs), rf: key(fs), rc: key(cs), nv: nk(vs), nf: nk(fs), lv: vs.length, lf: fs.length, geo: key(geo ?? ''), geoS: geo, prog: key(String(prog)), props: key(props ?? ''), propsS: undefined })),
        fns: [...fns.values()].map((e) => ({ k: e.k, calls: e.calls, builds: e.builds.size, fs: e.fs.size, made: e.made, ms: +e.ms.toFixed(1), selfMade: e.selfMade, layout: e.layout })),
      };
    },
  };
}
/** Prototype: where a prefiltered sky map is read, as one shader function (three r186 writes it out in full at each of its ~10 uses in a lit shader). */
export function installCubeUv(): void {
  const { Fn, float, vec2, vec3, abs, select, exp2, max, mix, fract, floor, clamp, If, mul, log2 } = T3.TSL;
  const where = Fn(([d, mip, tw, th, maxMip]: any[]) => {
    const a = vec3(abs(d)).toVar();
    const x = a.x.greaterThan(a.z).and(a.x.greaterThan(a.y)).toVar();
    const z = a.x.lessThanEqual(a.z).and(a.z.greaterThan(a.y)).toVar();
    const pos = select(x, d.x, select(z, d.z, d.y)).greaterThan(0).toVar();
    const uv = select(x, vec2(select(pos, d.z, d.z.negate()), d.y).div(a.x), select(z, vec2(select(pos, d.x.negate(), d.x), d.y).div(a.z), vec2(d.x.negate(), select(pos, d.z.negate(), d.z)).div(a.y))).toVar();
    const small = max(float(4).sub(mip), 0).toVar();
    const size = float(exp2(max(mip, 4))).toVar();
    const at = uv.add(1).mul(0.5).mul(size.sub(2)).add(1).toVar();
    at.x.addAssign(select(x, float(0), select(z, float(2), float(1))).mul(size).add(small.mul(48)));
    at.y.addAssign(select(pos, float(0), size).add(exp2(maxMip).sub(size).mul(4)));
    return at.mul(vec2(tw, th));
  }).setLayout({ name: 'cubeUvAt', type: 'vec2', inputs: [{ name: 'd', type: 'vec3' }, { name: 'mip', type: 'float' }, { name: 'tw', type: 'float' }, { name: 'th', type: 'float' }, { name: 'maxMip', type: 'float' }] });
  const mipOf = Fn(([r]: any[]) => {
    const mip = float(0).toVar();
    If(r.greaterThanEqual(0.8), () => { mip.assign(float(1).sub(r).mul(-1 + 2).div(0.2).add(-2)); })
      .ElseIf(r.greaterThanEqual(0.4), () => { mip.assign(float(0.8).sub(r).mul(3).div(0.4).add(-1)); })
      .ElseIf(r.greaterThanEqual(0.305), () => { mip.assign(float(0.4).sub(r).mul(1).div(0.4 - 0.305).add(2)); })
      .ElseIf(r.greaterThanEqual(0.21), () => { mip.assign(float(0.305).sub(r).mul(1).div(0.305 - 0.21).add(3)); })
      .Else(() => { mip.assign(float(-2).mul(log2(mul(1.16, r)))); });
    return mip;
  }).setLayout({ name: 'cubeMipOf', type: 'float', inputs: [{ name: 'r', type: 'float' }] });
  const read = Fn(([tex, dirIn, r, tw, th, maxMip]: any[]) => {
    const dir = vec3(dirIn).toVar();
    const m = clamp(mipOf(float(r)), -2, maxMip).toVar(), m0 = floor(m).toVar();
    const at = (mip: any) => tex.sample(where(dir, mip, tw, th, maxMip)).grad(vec2(0), vec2(0)).rgb;
    const colour = vec3(at(m0)).toVar();
    If(fract(m).notEqual(0), () => { colour.assign(mix(colour, at(m0.add(1)), fract(m))); });
    return colour;
  });
  const cube = T3.TSL.pmremTexture(new THREE.Texture());
  let p = Object.getPrototypeOf(cube.isPMREMNode ? cube : cube.node ?? cube);
  while (p && p.constructor.type !== 'PMREMNode') p = Object.getPrototypeOf(p);
  const setup = p.setup;
  p.setup = function (this: any, builder: any) {
    const made = setup.call(this, builder);
    const call = made.rawInputs ? made : made.node;
    return (read as any)(...call.rawInputs);
  };
}
