/**
 * 6.18.0: going to another map (a crossing, a map switch) boots it in the same page instead of reloading: no title
 * screen on the far side, and the renderer's compiled pipelines are kept for the far map (only its own shaders
 * compile). The pieces: the shader-cache hold, the world free, and the page scope that takes a session off the page.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type * as THREE from 'three/webgpu';
import { freeWorld, holdShaderCaches, logGpuUse } from '../src/webgpu/game/worldSwap';
import { PageScope } from '../examples/curbside-city/pageScope';

/** three r186's caches as `Pipelines` keeps them, with its release rules. */
function fakeRenderer() {
  const caches = new Map<string, { usedTimes: number; cacheKey: string }>();
  const programs = { vertex: new Map<string, { usedTimes: number; code: string; stage: 'vertex' }>(), fragment: new Map(), compute: new Map() };
  const pipes = {
    caches,
    programs,
    _releasePipeline: (p: { cacheKey: string }) => caches.delete(p.cacheKey),
    _releaseProgram: (p: { code: string; stage: 'vertex' }) => programs[p.stage].delete(p.code),
  };
  const add = (key: string) => {
    caches.set(key, { usedTimes: 1, cacheKey: key });
    programs.vertex.set(key, { usedTimes: 1, code: key, stage: 'vertex' });
  };
  /** The last render object using `key` is disposed (three's `Pipelines.delete` / `NodeManager.delete`). */
  const drop = (key: string) => {
    const p = caches.get(key)!;
    if (--p.usedTimes === 0) pipes._releasePipeline(p);
    const v = programs.vertex.get(key)!;
    if (--v.usedTimes === 0) pipes._releaseProgram(v);
  };
  /** A new render object compiles with `key`: found in the cache, or compiled anew. */
  const use = (key: string): 'cached' | 'compiled' => {
    if (caches.has(key)) {
      caches.get(key)!.usedTimes++;
      programs.vertex.get(key)!.usedTimes++;
      return 'cached';
    }
    add(key);
    return 'compiled';
  };
  const renderer = { _pipelines: pipes } as unknown as THREE.WebGPURenderer;
  return { renderer, add, drop, use, caches, programs };
}

describe('6.18.0 holdShaderCaches: the old map\'s compiled pipelines outlive its disposal', () => {
  it('keeps every pipeline through the old world\'s free, and lets go only of what the new world did not take up', () => {
    const r = fakeRenderer();
    r.add('car');
    r.add('road');
    r.add('city-only');
    const hold = holdShaderCaches(r.renderer);
    expect(hold.held).toBe(6);
    // The old world goes: without the hold, all three would be freed here.
    for (const k of ['car', 'road', 'city-only']) r.drop(k);
    expect([...r.caches.keys()]).toEqual(['car', 'road', 'city-only']);
    // The new map's prewarm: the shared shaders are found compiled, its own compile.
    expect(r.use('car')).toBe('cached');
    expect(r.use('road')).toBe('cached');
    expect(r.use('lowkey-only')).toBe('compiled');
    expect(hold.reused()).toEqual({ pipelines: 2, programs: 2 });
    hold.release();
    expect([...r.caches.keys()].sort()).toEqual(['car', 'lowkey-only', 'road']);
    expect([...r.programs.vertex.keys()].sort()).toEqual(['car', 'lowkey-only', 'road']);
    expect(r.caches.get('car')!.usedTimes).toBe(1);
    // Idempotent.
    hold.release();
    expect(r.caches.get('car')!.usedTimes).toBe(1);
  });

  it('holds nothing on a renderer without three\'s internals', () => {
    const hold = holdShaderCaches({} as THREE.WebGPURenderer);
    expect(hold.held).toBe(0);
    expect(() => hold.release()).not.toThrow();
  });
});

describe('6.18.0 freeWorld', () => {
  it('disposes every render object and geometry the renderer holds, the old scene\'s textures and shadows, and the render contexts', () => {
    const disposed: string[] = [];
    const ro = (n: string) => ({ dispose: () => disposed.push(n) });
    const geo = (n: string, attributes: Record<string, unknown> = {}) => ({ attributes, index: null, dispose: () => disposed.push(n) });
    const tex = (n: string) => ({ isTexture: true, dispose: () => disposed.push(n) });
    const mapTex = tex('map');
    const nodeTex = tex('node-tex');
    const material = { isMaterial: true, map: mapTex, colorNode: { isNode: true, value: nodeTex } };
    const light = { isLight: true, shadow: { dispose: () => disposed.push('shadow') } };
    const mesh = { material };
    const scene = {
      isScene: true,
      background: tex('bg'),
      environment: null,
      traverse: (fn: (o: unknown) => void) => [scene, mesh, light].forEach(fn),
    };
    // A Sprite's geometry: interleaved, shared by every Sprite.
    const interleavedBuffer = {};
    const position = { isInterleavedBufferAttribute: true, data: interleavedBuffer };
    const forgotten: object[] = [];
    const attributeCall = new WeakMap<object, number>([[position, 7], [interleavedBuffer, 7]]);
    const renderer = {
      _objects: { _renderObjects: new Set([ro('ro1'), ro('ro2')]) },
      _geometries: { _geometryDisposeListeners: new Map([[geo('g1'), () => {}], [geo('sprite', { position }), () => {}]]), attributeCall },
      backend: { delete: (o: object) => void forgotten.push(o) },
      _renderContexts: { dispose: () => disposed.push('render-contexts') },
      _renderLists: { dispose: () => disposed.push('render-lists') },
      _currentRenderContext: {},
    } as unknown as THREE.WebGPURenderer & { _currentRenderContext: unknown };
    const out = freeWorld(renderer, [scene as unknown as THREE.Object3D]);
    expect(out).toEqual({ renderObjects: 2, geometries: 2, textures: 3, renderTargets: 0 });
    expect(disposed.sort()).toEqual(['bg', 'g1', 'map', 'node-tex', 'render-contexts', 'render-lists', 'ro1', 'ro2', 'shadow', 'sprite']);
    // The interleaved buffer's destroyed GPU buffer is forgotten (three r186 forgets it only under the attribute), and
    // its upload bookkeeping cleared: drawn again, it is uploaded again.
    expect(forgotten).toEqual([interleavedBuffer]);
    expect(attributeCall.has(position)).toBe(false);
    expect(attributeCall.has(interleavedBuffer)).toBe(false);
    // Fresh render contexts: three's shared bind-group cache is keyed by them (it kept every old world alive).
    expect(renderer._currentRenderContext).toBeNull();
  });
});

describe('6.18.0 logGpuUse: what a world uploaded, freed with it (not left to the garbage collector)', () => {
  it('records each texture and render target the renderer touches, once, and starts afresh on take()', () => {
    const calls: string[] = [];
    const textures = {
      updateTexture: (t: { n: string }) => void calls.push(`tex:${t.n}`),
      updateRenderTarget: (rt: { n: string }) => void calls.push(`rt:${rt.n}`),
    };
    const renderer = { _textures: textures } as unknown as THREE.WebGPURenderer;
    const log = logGpuUse(renderer);
    const a = { n: 'a' }, rtTex = { n: 'rt-colour', isRenderTargetTexture: true }, rt = { n: 'shadow' };
    const tx = textures as unknown as { updateTexture(t: object): void; updateRenderTarget(t: object): void };
    tx.updateTexture(a);
    tx.updateTexture(a);
    tx.updateTexture(rtTex);
    tx.updateRenderTarget(rt);
    expect(calls).toEqual(['tex:a', 'tex:a', 'tex:rt-colour', 'rt:shadow']);
    const used = log.take();
    // A render target's own textures go with the render target.
    expect(used.textures).toEqual([a]);
    expect(used.renderTargets).toEqual([rt]);
    expect(log.take()).toEqual({ textures: [], renderTargets: [] });
    // Used again by the next world: recorded for it.
    tx.updateTexture(a);
    expect(log.take().textures).toEqual([a]);
  });
});

describe('6.18.0 PageScope: a session comes off the page', () => {
  function fakeWindow() {
    class Target {
      readonly on = new Map<string, Set<unknown>>();
      addEventListener(type: string, fn: unknown) {
        if (!this.on.has(type)) this.on.set(type, new Set());
        this.on.get(type)!.add(fn);
      }
      removeEventListener(type: string, fn: unknown) {
        this.on.get(type)?.delete(fn);
      }
    }
    const pending = new Map<number, () => void>();
    let next = 1;
    const win = {
      EventTarget: Target,
      Node: class {},
      document: {},
      setTimeout: (fn: () => void, _ms?: number) => (pending.set(next, fn), next++),
      clearTimeout: (id: number) => void pending.delete(id),
      setInterval: () => next++,
      clearInterval: () => {},
      console: { log: () => {}, info: () => {}, warn: () => {}, error: () => {}, debug: () => {} } as Record<string, unknown>,
      onerror: null as unknown,
      onunhandledrejection: null as unknown,
    };
    return { win, Target, pending };
  }

  it('takes off the listeners and timers made while open, not those made before or while paused', async () => {
    const { win, Target, pending } = fakeWindow();
    const scope = new PageScope(win as unknown as Window & typeof globalThis);
    const t = new Target();
    t.addEventListener('resize', () => {}); // before: the host's
    scope.open();
    t.addEventListener('keydown', () => {});
    t.addEventListener('keydown', () => {});
    await scope.pause(() => t.addEventListener('resize', () => {})); // the renderer's
    win.setTimeout(() => {}, 100);
    const origError = win.console.error;
    win.console.error = () => origError;
    expect(t.on.get('keydown')!.size).toBe(2);
    expect(pending.size).toBe(1);
    const took = scope.close();
    expect(took.listeners).toBe(2);
    expect(took.timers).toBe(1);
    expect(t.on.get('keydown')!.size).toBe(0);
    expect(t.on.get('resize')!.size).toBe(2);
    expect(pending.size).toBe(0);
    // A log capture's console wrapper is undone (else it keeps its session, and the next wraps it).
    expect(win.console.error).toBe(origError);
    // Closed: nothing more is recorded.
    t.addEventListener('keydown', () => {});
    expect(scope.close().listeners).toBe(0);
  });
});

describe('6.18.0 the game goes on to another map in the page', () => {
  const game = readFileSync(resolve(__dirname, '../examples/curbside-city/game.ts'), 'utf8');
  it('the crossing, the menu and the title switch through the host, not a navigation', () => {
    expect(game).toMatch(/leave: \(to\) => \{[\s\S]{0,400}host\.switchMap\(to, 'crossing'\)/);
    // The menu's list and the title's list are one world map now, with one way to go.
    expect(game).toMatch(/onGo: \(id\) => \{[\s\S]{0,200}host\.switchMap\(id as CurbsideMapId, 'switch'\)/);
    expect(game).toMatch(/onWorldMap: \(\) => frontDoor\.openWorldMap\(\)/);
    expect(game).toMatch(/addButton\('World map', 'globe', \(\) => frontDoor\.openWorldMap\(\)\)/);
    expect(game).not.toMatch(/releaseThenGo/);
  });
  it('no title screen on the far side', () => {
    expect(game).toMatch(/const skipFrontDoor =[^;]*host\.skipTitle;/);
  });
});

describe('6.18.0 shaderfx registry: weak, still listed for the debug view', () => {
  it('lists the live materials with features', async () => {
    const THREE_ = await import('three/webgpu');
    const { fx, registry } = await import('../src/webgpu/core/shaderfx');
    const m = new THREE_.MeshStandardNodeMaterial();
    const set = fx(m);
    expect([...registry]).toContain(set);
  });
});
