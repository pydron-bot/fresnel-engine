import type * as THREE from 'three/webgpu';
import type { PlainPipeline, ShaderBeside } from './shaderBeside';

/** The parts of WebGPU used here (the engine compiles without its type package). */
export interface PipelineDescriptor {
  label?: string;
  layout: object;
  vertex: { module: object; [k: string]: unknown };
  fragment?: { module: object; [k: string]: unknown };
  [k: string]: unknown;
}
export interface PipelineDevice {
  readonly features?: { has(name: string): boolean };
  readonly limits?: object;
  createShaderModule(d: { code: string; label?: string }): object;
  createBindGroupLayout(d: { entries: Iterable<object>; label?: string }): object;
  createPipelineLayout(d: { bindGroupLayouts: Iterable<object> }): object;
  createRenderPipeline(d: PipelineDescriptor): object;
  createRenderPipelineAsync(d: PipelineDescriptor): Promise<object>;
  pushErrorScope?(filter: string): void;
  popErrorScope?(): Promise<{ message: string } | null>;
}

/** What {@link sharePipelines} knows of one renderer's pipelines. */
export interface SharedPipelines {
  /** How many were asked for again and found so far. */
  readonly shared: number;
  /**
   * Compile this one now, before any material asks for it, and hold it for as long as the renderer lives: whoever
   * writes the same shader in the same state then finds it, made or in the making. False: it was there already.
   */
  ahead(d: PipelineDescriptor): Promise<object> | false;
  /** Of those made {@link ahead}, how many have been asked for since. */
  readonly taken: number;
  /** From here on every pipeline that is waited for is made in a worker first, where that helps (`shaderBeside.ts`). */
  useBeside(beside: ShaderBeside): void;
}

const known = new WeakMap<object, SharedPipelines>();

/** 53 bits of a hash, and the length: two shaders that differ have never been seen to agree in both. */
function mark(text: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${text.length}:${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}`;
}

/** Everything a pipeline is made of but its code and its layout, in one spelling. */
const spelled = (d: PipelineDescriptor): string => {
  const { label: _, layout: __, vertex, fragment, ...state } = d;
  return JSON.stringify([{ ...vertex, module: 0 }, fragment && { ...fragment, module: 0 }, state]);
};

/** The limits of `device` as plain data (they are getters of its prototype). */
function limitsOf(device: PipelineDevice): Record<string, number> {
  const out: Record<string, number> = {}, limits = (device.limits ?? {}) as Record<string, unknown>;
  for (const k in limits) if (typeof limits[k] === 'number') out[k] = limits[k];
  return out;
}

/**
 * Compile a pipeline once however often it is asked for. three r186 keys its pipelines by every material setting,
 * also those that change nothing (blend factors on an opaque material, a polygon offset that is off), so materials
 * with the same shaders and state were each compiled: 19 of the 146 Curbside loads with on a phone.
 *
 * Same shader code, same layouts, same state: the same `GPURenderPipeline`, whoever made its modules and layouts (a
 * pipeline fits every bind group whose layout has the same entries). So one can be made before there is a material for
 * it ({@link SharedPipelines.ahead}, `shaderBook.ts`). (WebGL 2's have no such state in them: there three makes one
 * program for the same code.) Returns the number shared so far.
 */
export function sharePipelines(renderer: THREE.WebGPURenderer): () => number {
  const pipelines = sharedPipelinesOf(renderer);
  return () => pipelines?.shared ?? 0;
}

/** What {@link sharePipelines} installs, once per renderer; null where there is nothing to share (WebGL 2). */
export function sharedPipelinesOf(renderer: THREE.WebGPURenderer): SharedPipelines | null {
  const device = (renderer.backend as unknown as { device?: PipelineDevice }).device;
  if (!device?.createRenderPipelineAsync) return null;
  const had = known.get(device);
  if (had) return had;
  let shared = 0;
  /** By its text; one made before this was installed, by itself. */
  const marks = new WeakMap<object, string>();
  let others = 0;
  /** What they were made of, for a worker that makes them too. */
  const codes = new WeakMap<object, string>(), entriesOf = new WeakMap<object, string>(), groupsOf = new WeakMap<object, readonly object[]>();
  let beside: ShaderBeside | null = null;
  const markOf = (o: object): string => marks.get(o) ?? (marks.set(o, `#${++others}`), marks.get(o)!);
  /** Weak: a pipeline three has let go of can be collected. */
  const made = new Map<string, WeakRef<object>>();
  const pending = new Map<string, Promise<object>>();
  /** Made ahead: held, and whether anybody has asked for it yet. */
  const held = new Map<string, { pipeline: object | null; taken: boolean }>();
  let taken = 0;
  const { createShaderModule, createBindGroupLayout, createPipelineLayout, createRenderPipeline, createRenderPipelineAsync } = device;

  const key = (d: PipelineDescriptor): string | null => {
    const layout = marks.get(d.layout);
    return layout === undefined ? null : `${layout}|${markOf(d.vertex.module)}|${d.fragment ? markOf(d.fragment.module) : ''}|${spelled(d)}`;
  };
  const keep = (k: string | null, pipeline: object): object => {
    if (k !== null) made.set(k, new WeakRef(pipeline));
    return pipeline;
  };
  /** Somebody has a use for `k`. */
  const asked = (k: string): void => {
    shared++;
    const h = held.get(k);
    if (h && !h.taken) {
      h.taken = true;
      taken++;
    }
  };
  /** As plain data; null: something in it was made before this was installed. */
  const plain = (d: PipelineDescriptor): PlainPipeline | null => {
    const vertex = codes.get(d.vertex.module), fragment = d.fragment ? codes.get(d.fragment.module) : null, groups = groupsOf.get(d.layout)?.map((g) => entriesOf.get(g));
    if (vertex === undefined || fragment === undefined || !groups || groups.includes(undefined)) return null;
    const { label: _, layout: __, ...state } = d;
    return { vertex, fragment, groups: groups.map((g) => JSON.parse(g!) as object[]), state: JSON.stringify({ ...state, vertex: { ...d.vertex, module: 0 }, ...(d.fragment ? { fragment: { ...d.fragment, module: 0 } } : {}) }) };
  };
  const copyOf = (d: PipelineDescriptor, { state }: PlainPipeline): PipelineDescriptor => {
    const own = { ...(JSON.parse(state) as PipelineDescriptor), label: d.label, layout: d.layout };
    own.vertex.module = d.vertex.module;
    if (own.fragment && d.fragment) own.fragment.module = d.fragment.module;
    return own;
  };
  const compile = (d: PipelineDescriptor, k: string | null): Promise<object> => {
    // (Awaited, not `then`ed: whoever asked may be given up meanwhile, with its own `then`; others wait for this too.)
    const data = beside && plain(d);
    // three clears and refills one descriptor for all its pipelines: what is asked for later is asked for with a copy.
    const own = data ? copyOf(d, data) : d;
    const here = (): Promise<object> => createRenderPipelineAsync.call(device, own);
    const p = (async () => keep(k, await (data ? beside!.make(data, here) : here())))();
    if (k !== null) {
      pending.set(k, p);
      void (async () => {
        try {
          await p;
        } catch {
          // Told to who asked.
        }
        pending.delete(k);
      })();
    }
    return p;
  };

  device.createShaderModule = function (d) {
    const m = createShaderModule.call(device, d);
    marks.set(m, mark(d.code));
    codes.set(m, d.code);
    return m;
  };
  device.createBindGroupLayout = function (d) {
    const entries = [...d.entries];
    const spelledOut = JSON.stringify(entries), layout = createBindGroupLayout.call(device, { ...d, entries });
    marks.set(layout, mark(spelledOut));
    entriesOf.set(layout, spelledOut);
    return layout;
  };
  device.createPipelineLayout = function (d) {
    const groups = [...d.bindGroupLayouts];
    const layout = createPipelineLayout.call(device, { ...d, bindGroupLayouts: groups });
    marks.set(layout, groups.map(markOf).join());
    groupsOf.set(layout, groups);
    return layout;
  };
  device.createRenderPipeline = function (d) {
    const k = key(d);
    const there = k === null ? undefined : made.get(k)?.deref();
    if (there) {
      asked(k!);
      return there;
    }
    return keep(k, createRenderPipeline.call(device, d));
  };
  device.createRenderPipelineAsync = function (d) {
    const k = key(d);
    const there = k === null ? undefined : (pending.get(k) ?? made.get(k)?.deref());
    if (!there) return compile(d, k);
    asked(k!);
    return Promise.resolve(there);
  };
  const it: SharedPipelines = {
    get shared() { return shared; },
    get taken() { return taken; },
    useBeside(by) {
      beside = by;
      by.begin({ features: [...((device.features ?? []) as Iterable<string>)], limits: limitsOf(device) });
    },
    ahead(d) {
      const k = key(d);
      if (k === null || pending.has(k) || made.get(k)?.deref()) return false;
      const h = { pipeline: null as object | null, taken: false };
      held.set(k, h);
      const p = compile(d, k);
      p.then((pipeline) => void (h.pipeline = pipeline), () => void held.delete(k));
      return p;
    },
  };
  known.set(device, it);
  return it;
}
