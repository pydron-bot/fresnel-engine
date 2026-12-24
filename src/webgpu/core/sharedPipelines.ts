import type * as THREE from 'three/webgpu';

/** The parts of WebGPU used here (the engine compiles without its type package). */
interface Descriptor {
  label?: string;
  layout: object;
  vertex: { module: object; [k: string]: unknown };
  fragment?: { module: object; [k: string]: unknown };
  [k: string]: unknown;
}
interface Device {
  createPipelineLayout(d: { bindGroupLayouts: Iterable<object> }): object;
  createRenderPipeline(d: Descriptor): object;
  createRenderPipelineAsync(d: Descriptor): Promise<object>;
}

/**
 * Compile a pipeline once however often it is asked for. three r186 keys its pipelines by every material setting,
 * also those that change nothing (blend factors on an opaque material, a polygon offset that is off), so materials
 * with the same shaders and state were each compiled: 19 of the 146 Curbside loads with on a phone.
 *
 * Same shader modules, same bind group layouts, same state: the same `GPURenderPipeline`. (WebGL 2's have no such
 * state in them: there three makes one program for the same code.) Returns the number shared so far.
 */
export function sharePipelines(renderer: THREE.WebGPURenderer): () => number {
  const device = (renderer.backend as unknown as { device?: Device }).device;
  if (!device?.createRenderPipelineAsync) return () => 0;
  const ids = new WeakMap<object, number>();
  let next = 0;
  let shared = 0;
  const id = (o: object): number => ids.get(o) ?? (ids.set(o, ++next), next);
  const layouts = new WeakMap<object, string>();
  /** Weak: a pipeline three has let go of (a map left behind) can be collected. */
  const made = new Map<string, WeakRef<object>>();
  const pending = new Map<string, Promise<object>>();
  const { createPipelineLayout, createRenderPipeline, createRenderPipelineAsync } = device;

  const key = (d: Descriptor): string | null => {
    const layout = layouts.get(d.layout);
    if (layout === undefined) return null;
    const { label: _, layout: __, vertex, fragment, ...state } = d;
    return JSON.stringify([layout, id(vertex.module), { ...vertex, module: 0 }, fragment && id(fragment.module), fragment && { ...fragment, module: 0 }, state]);
  };
  const keep = (k: string | null, pipeline: object): object => {
    if (k !== null) made.set(k, new WeakRef(pipeline));
    return pipeline;
  };

  device.createPipelineLayout = function (d) {
    const groups = [...d.bindGroupLayouts];
    const layout = createPipelineLayout.call(device, d);
    layouts.set(layout, groups.map(id).join());
    return layout;
  };
  device.createRenderPipeline = function (d) {
    const k = key(d);
    const had = k === null ? undefined : made.get(k)?.deref();
    if (had) {
      shared++;
      return had;
    }
    return keep(k, createRenderPipeline.call(device, d));
  };
  device.createRenderPipelineAsync = function (d) {
    const k = key(d);
    const had = k === null ? undefined : (pending.get(k) ?? made.get(k)?.deref());
    if (had) {
      shared++;
      return Promise.resolve(had);
    }
    // (Awaited, not `then`ed: whoever asked may be given up meanwhile, with its own `then`; others wait for this too.)
    const p = (async () => keep(k, await createRenderPipelineAsync.call(device, d)))();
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
  return () => shared;
}
