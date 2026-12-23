/**
 * Swapping one world for another in the same renderer (an in-page level or map switch), without losing the compiled
 * shaders.
 *
 * three r186's node renderer frees a render pipeline and a shader program as soon as nothing uses it any more (`usedTimes` reaches 0 when the last render object drawing with it is disposed). So disposing the
 * old world before building the new one would throw every compiled pipeline away, and the new world's prewarm would
 * compile them all again, though most are the same shaders (cars, people, roads, the post chain). And not disposing
 * it leaks the whole world: the renderer holds every render object it ever drew in a Set, and every geometry it drew
 * in a Map, until they are disposed.
 *
 * {@link holdShaderCaches} pins what is compiled now, {@link freeWorld} frees the old world (its render objects,
 * geometries, textures and shadow maps), and once the new world has been prewarmed (it found its pipelines already
 * compiled) the hold's `release()` lets go of the ones it didn't use.
 */
import type * as THREE from 'three/webgpu';

interface Counted {
  usedTimes: number;
}
interface PipelinesInternals {
  caches: Map<string, Counted & { cacheKey: string }>;
  programs: { vertex: Map<string, Counted>; fragment: Map<string, Counted>; compute: Map<string, Counted> };
  _releasePipeline(p: unknown): void;
  _releaseProgram(p: unknown): void;
}
interface RendererInternals {
  _pipelines?: PipelinesInternals | null;
  _objects?: { _renderObjects?: Set<{ dispose(): void }> } | null;
  _geometries?: { _geometryDisposeListeners?: Map<THREE.BufferGeometry, unknown>; attributeCall?: WeakMap<object, number> } | null;
  backend?: { delete?(o: object): void } | null;
  _renderContexts?: { dispose?(): void } | null;
  _renderLists?: { dispose?(): void } | null;
  _currentRenderContext?: unknown;
}

/** A hold on the renderer's compiled pipelines; `release()` once (later calls do nothing). */
export interface ShaderCacheHold {
  /** Pipelines and shader programs held. */
  readonly held: number;
  /** Of those, how many are in use besides the hold: after the old world is freed, what the new one took up. */
  reused(): { pipelines: number; programs: number };
  release(): void;
}

/**
 * Keep every compiled render / compute pipeline and shader program of `renderer` alive (one more use each) until
 * `release()`, which drops the extra use and frees those nothing else took up meanwhile. Reaches into three r186's
 * internals; on a renderer without them it holds nothing.
 *
 * Node builder states (`NodeManager.nodeBuilderCache`) are not held: a state keeps the bind groups its first render
 * object made, and those are destroyed with the old world's render objects (a state reused after that hands the new
 * world destroyed buffers). They are the main-thread part of a build; the GPU compile is the pipeline.
 */
export function holdShaderCaches(renderer: THREE.WebGPURenderer): ShaderCacheHold {
  const r = renderer as unknown as RendererInternals;
  const pipes = r._pipelines;
  const pipelines = pipes ? [...pipes.caches.values()] : [];
  const programs = pipes ? [...pipes.programs.vertex.values(), ...pipes.programs.fragment.values(), ...pipes.programs.compute.values()] : [];
  for (const p of pipelines) p.usedTimes++;
  for (const p of programs) p.usedTimes++;
  let done = false;
  return {
    held: pipelines.length + programs.length,
    reused() {
      // Once the old world is freed the hold is each one's only use: more is a new world's.
      const n = (list: Counted[]) => list.filter((c) => c.usedTimes > 1).length;
      return { pipelines: n(pipelines), programs: n(programs) };
    },
    release() {
      if (done) return;
      done = true;
      for (const p of pipelines) {
        p.usedTimes--;
        if (p.usedTimes <= 0 && pipes!.caches.get(p.cacheKey) === p) pipes!._releasePipeline(p);
      }
      for (const p of programs) {
        p.usedTimes--;
        if (p.usedTimes <= 0) pipes!._releaseProgram(p);
      }
    },
  };
}

/** What the renderer uploaded or drew into (see {@link logGpuUse}). */
export interface GpuUse {
  textures: THREE.Texture[];
  renderTargets: THREE.RenderTarget[];
}

/** A running record of the textures and render targets a renderer uses. */
export interface GpuUseLog {
  /** What was used since the last `take()` (or since the log began), each once; the record starts afresh. */
  take(): GpuUse;
}

/**
 * Record every texture the renderer uploads and every render target it draws into, from now on (weakly: a dropped
 * one goes as usual), so a world's GPU memory can be let go when it ends without waiting on the garbage collector
 * (which on iOS can come too late: a lost device). Wraps the renderer's own `Textures` (three r186 internals; on a
 * renderer without them it records nothing). Call once per renderer.
 */
export function logGpuUse(renderer: THREE.WebGPURenderer): GpuUseLog {
  type Tx = { updateTexture?(t: THREE.Texture, o?: unknown): unknown; updateRenderTarget?(rt: THREE.RenderTarget, l?: number): unknown };
  const textures = (renderer as unknown as { _textures?: Tx | null })._textures;
  let seen = new WeakSet<object>();
  let tex: WeakRef<THREE.Texture>[] = [];
  let rts: WeakRef<THREE.RenderTarget>[] = [];
  if (textures?.updateTexture && textures.updateRenderTarget) {
    const updateTexture = textures.updateTexture.bind(textures);
    const updateRenderTarget = textures.updateRenderTarget.bind(textures);
    textures.updateTexture = (t, o) => {
      if (!seen.has(t)) {
        seen.add(t);
        const x = t as THREE.Texture & { isRenderTargetTexture?: boolean; isDepthTexture?: boolean; isFramebufferTexture?: boolean };
        // A render target's own textures go with it (below).
        if (!x.isRenderTargetTexture && !x.isDepthTexture && !x.isFramebufferTexture) tex.push(new WeakRef(t));
      }
      return updateTexture(t, o);
    };
    textures.updateRenderTarget = (rt, l) => {
      if (!seen.has(rt)) {
        seen.add(rt);
        rts.push(new WeakRef(rt));
      }
      return updateRenderTarget(rt, l);
    };
  }
  return {
    take() {
      const out: GpuUse = {
        textures: tex.map((r) => r.deref()).filter((t): t is THREE.Texture => !!t),
        renderTargets: rts.map((r) => r.deref()).filter((t): t is THREE.RenderTarget => !!t),
      };
      seen = new WeakSet();
      tex = [];
      rts = [];
      return out;
    },
  };
}

/** What {@link freeWorld} let go. */
export interface FreedWorld {
  renderObjects: number;
  geometries: number;
  textures: number;
  renderTargets: number;
}

/**
 * The textures under `roots`: in their materials (maps, and texture nodes a few levels down), backgrounds and
 * environments. Their lights' shadow maps are let go on the way.
 */
export function textureRoots(roots: readonly THREE.Object3D[]): Set<THREE.Texture> {
  const textures = new Set<THREE.Texture>();
  const seen = new Set<object>();
  const scan = (v: unknown, depth: number): void => {
    if (!v || typeof v !== 'object' || seen.has(v)) return;
    seen.add(v);
    const o = v as { isTexture?: boolean; isNode?: boolean; isMaterial?: boolean; isRenderTarget?: boolean };
    if (o.isTexture) {
      textures.add(v as THREE.Texture);
      return;
    }
    // Materials hold textures in their maps and in their nodes (a texture node's `value`), a few levels down.
    if (depth > 6 || !(o.isMaterial || o.isNode || depth === 0 || Array.isArray(v))) return;
    for (const k of Object.keys(v)) {
      if (k === 'parent' || k === 'children' || k.startsWith('_')) continue;
      scan((v as Record<string, unknown>)[k], depth + 1);
    }
  };
  for (const root of roots) {
    root.traverse((obj) => {
      const m = (obj as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (m) for (const mat of Array.isArray(m) ? m : [m]) scan(mat, 0);
      const light = obj as THREE.Light & { shadow?: { dispose?(): void } };
      if (light.isLight) light.shadow?.dispose?.();
    });
    const scene = root as THREE.Scene;
    if (scene.isScene) {
      if ((scene.background as THREE.Texture | null)?.isTexture) textures.add(scene.background as THREE.Texture);
      if (scene.environment) textures.add(scene.environment);
    }
  }
  return textures;
}

/**
 * Free a world that is no longer drawn: every render object and geometry `renderer` holds (call it between worlds,
 * when the renderer draws nothing else: the post chain's quads come back on their next frame), the textures and
 * shadow maps of `roots` (the old scene, and anything drawn outside it, such as objects registered for a prewarm),
 * with `used` (from {@link logGpuUse}) every texture and render target the world used, wherever it kept them, and the
 * renderer's render contexts and render lists (made again on the next frame).
 * Materials are not disposed (the render objects are; a material shared with the next world stays usable), and
 * nothing is removed from `roots`: drop your references to them.
 */
export function freeWorld(renderer: THREE.WebGPURenderer, roots: readonly THREE.Object3D[], used?: GpuUse): FreedWorld {
  const r = renderer as unknown as RendererInternals;
  const out: FreedWorld = { renderObjects: 0, geometries: 0, textures: 0, renderTargets: 0 };
  const textures = textureRoots(roots);
  const ros = r._objects?._renderObjects;
  if (ros) {
    out.renderObjects = ros.size;
    for (const ro of [...ros]) ro.dispose();
  }
  const geos = r._geometries?._geometryDisposeListeners;
  if (geos) {
    out.geometries = geos.size;
    const calls = r._geometries?.attributeCall;
    for (const g of [...geos.keys()]) {
      const interleaved = [...Object.values(g.attributes), g.index].filter((a): a is THREE.InterleavedBufferAttribute => !!(a as THREE.InterleavedBufferAttribute | null)?.isInterleavedBufferAttribute);
      g.dispose();
      // three r186's WebGPU backend destroys an interleaved attribute's buffer but forgets it under the attribute,
      // not under its InterleavedBuffer: drawn again (a Sprite: every Sprite shares one geometry), the buffer it finds
      // is the destroyed one ("used in submit while destroyed"). Forget it there too, so it is made again.
      for (const a of interleaved) {
        r.backend?.delete?.(a.data);
        calls?.delete(a);
        calls?.delete(a.data);
      }
    }
  }
  // And everything the world uploaded or drew into (`logGpuUse`), wherever it was kept: a texture shared with the next
  // world is uploaded again when it draws it. The renderer's own output targets stay.
  if (used) {
    for (const t of used.textures) textures.add(t);
    const own = new Set((renderer as unknown as { _frameBufferTargets?: Map<unknown, THREE.RenderTarget> })._frameBufferTargets?.values() ?? []);
    for (const rt of used.renderTargets) {
      if (own.has(rt) || (rt as { isCanvasTarget?: boolean }).isCanvasTarget) continue;
      rt.dispose();
      out.renderTargets++;
    }
  }
  for (const t of textures) t.dispose();
  out.textures = textures.size;
  // Fresh render contexts (and render lists) for the next world. three r186's NodeBuilder caches every shared bind
  // group per render context in a module-level map it never prunes, and the canvas's context lives as long as the
  // renderer: the old world's shared groups (its lights' uniforms, so its lights, so its whole scene) stayed reachable
  // through it, ~100 MB a map switch. A new context object lets the old one, and its cache entry, go.
  r._renderContexts?.dispose?.();
  r._renderLists?.dispose?.();
  r._currentRenderContext = null;
  return out;
}
