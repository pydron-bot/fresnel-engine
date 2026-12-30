import type * as THREE from 'three/webgpu';

interface Backend {
  isWebGPUBackend?: boolean;
  /** `KHR_parallel_shader_compile`, or null. */
  parallel?: object | null;
  createRenderPipeline(renderObject: unknown, promises: Promise<unknown>[] | null): void;
  _completeCompile?(renderObject: unknown, pipeline: unknown): void;
}
export interface LateLinks {
  /** Look at the programs waiting, for `ms` at most (one at least): true once none is left. */
  check(ms: number): boolean;
}
const NONE: LateLinks = { check: () => true };

/** With nobody asking, the waiting programs are looked at this long after the last one was added. */
const UNASKED_MS = 1500;
/** Then in turns of this length, so the page can do something else in between. */
const TURN_MS = 50;

const byRenderer = new WeakMap<object, LateLinks>();

/**
 * Drain any pending WebGL 2 `linkLate` completions for `renderer` in short slices instead of sleeping
 * `UNASKED_MS` (used by standalone `compileAhead` passes that don't have a caller loop invoking `check`).
 * No-op on WebGPU, with `KHR_parallel_shader_compile`, or when nothing is waiting.
 */
export async function flushLateLinks(renderer: THREE.WebGPURenderer, sliceMs = 16): Promise<void> {
  const links = byRenderer.get(renderer);
  if (!links) return;
  while (true) {
    await new Promise<void>((r) => setTimeout(r, 0));
    if (links.check(sliceMs)) return;
  }
}

/**
 * WebGL 2 without `KHR_parallel_shader_compile`: ask for every program first, and how each one came out after.
 *
 * With the extension three r186 asks a program whether it is ready, and goes on if not. Without it three asks for the
 * result right after linking, and waits there until the driver has it: one program at a time, though many browsers
 * compile in another process and could be working on it while the page builds the next. Here, when pipelines are made
 * ahead (`promises`: a loading screen, a changed setting), the result is asked for later: when the caller has nothing
 * left to build ({@link LateLinks.check}), or by itself a moment after the last one. One needed in a frame at once is
 * finished at once, as before. A program that fails is reported as three does, and is never waited for.
 */
export function linkLate(renderer: THREE.WebGPURenderer): LateLinks {
  const backend = renderer.backend as unknown as Backend;
  if (backend.isWebGPUBackend || backend.parallel || typeof backend._completeCompile !== 'function') return NONE;
  const waiting: (() => void)[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const check = (ms: number): boolean => {
    const until = performance.now() + ms;
    do waiting.shift()?.(); while (waiting.length && performance.now() < until);
    if (waiting.length === 0 && timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    return waiting.length === 0;
  };
  const unasked = (after: number): void => {
    clearTimeout(timer);
    timer = setTimeout(() => { if (!check(TURN_MS)) unasked(0); }, after);
  };
  const { createRenderPipeline } = backend;
  backend.createRenderPipeline = function (renderObject, promises) {
    if (promises === null || !Array.isArray(promises)) return createRenderPipeline.call(this, renderObject, promises);
    const complete = this._completeCompile!;
    const had = Object.hasOwn(this, '_completeCompile');
    this._completeCompile = (...args) => {
      promises.push(new Promise<void>((resolve) => {
        waiting.push(() => {
          try { complete.apply(this, args); } catch (e) { console.error(e); } finally { resolve(); }
        });
      }));
      unasked(UNASKED_MS);
    };
    try { createRenderPipeline.call(this, renderObject, promises); } finally {
      if (had) this._completeCompile = complete;
      else delete this._completeCompile;
    }
  };
  const links: LateLinks = { check };
  byRenderer.set(renderer, links);
  return links;
}
