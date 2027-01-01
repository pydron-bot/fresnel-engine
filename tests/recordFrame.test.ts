import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { PerfProbe } from '../src/webgpu/core/perfProbe';
import { drawnPictures, GamePipeline } from '../src/webgpu/game/gamePipeline';
import { WorldSlot } from '../src/webgpu/game/worldSlot';

/** A renderer that draws a post quad whose pass draws `inner` objects; looking an object up takes a millisecond. */
function chain(inner: number) {
  const built: string[] = [];
  const wait = (ms: number) => { const until = performance.now() + ms; while (performance.now() < until); };
  const objects = Array.from({ length: inner + 1 }, (_, i) => ({ name: i ? `o${i}` : 'quad', geometry: { drawRange: {} } }));
  const kept = new Map<object, { object: (typeof objects)[number] }>();
  const renderer: any = {
    backend: {},
    _renderObjectDirect() { throw new Error('drawn'); },
    _objects: { get(o: (typeof objects)[number]) { wait(1); if (!kept.has(o)) kept.set(o, { object: o }); return kept.get(o); } },
    _nodes: {
      updateBefore(ro: { object: object }) { if (ro.object === objects[0]) for (const o of objects.slice(1)) renderer._renderObjectDirect(o, { name: o.name }); },
      updateForRender() {}, updateAfter() {},
    },
    _geometries: { updateForRender() {} }, _bindings: { updateForRender() {} },
    _pipelines: { getForRender(ro: { object: { name: string } }) { built.push(ro.object.name); } },
  };
  const pipeline: any = Object.assign(Object.create(GamePipeline.prototype), {
    advanceNodeFrame() {}, async rebuildInSteps() {}, renderInternal() { renderer._renderObjectDirect(objects[0], { name: 'quad' }); },
  });
  Object.defineProperty(pipeline, 'renderer', { value: renderer });
  return { built, pipeline, record: (ms: number, settled: WeakSet<object>) => pipeline.recordFrame([], ms, settled) as boolean };
}

describe('preparing the chain a slice of time a frame', () => {
  it('prepares something new every frame, however long it takes to get past what is ready', () => {
    const { built, record } = chain(12), settled = new WeakSet<object>();
    let frames = 0, done = false;
    while (!done && frames < 40) {
      const before = built.length;
      done = record(3, settled);
      frames++;
      expect(built.length, `frame ${frames}`).toBeGreaterThan(before);
    }
    expect(done).toBe(true);
    // Each object once, and the pass that holds them last.
    expect(built).toEqual([...Array.from({ length: 12 }, (_, i) => `o${i + 1}`), 'quad']);
  });

  it('does it all in one frame without a limit', () => {
    const { built, record } = chain(5);
    expect(record(Infinity, new WeakSet())).toBe(true);
    expect(built).toHaveLength(6);
  });
});

describe('getting a world ready before play', () => {
  it('shows it a share at a time, prepares each object once, and says how far along it is', async () => {
    const { built, pipeline } = chain(24);
    let share = 1;
    // Only this batch's share of the world is there to be drawn.
    const { renderer } = pipeline;
    const objects = Array.from({ length: 24 }, (_, i) => ({ name: `o${i + 1}`, geometry: { drawRange: {} } }));
    renderer._nodes.updateBefore = (ro: { object: { name: string } }) => {
      if (ro.object.name === 'quad') for (const o of objects.slice(0, Math.ceil(24 * share))) renderer._renderObjectDirect(o, { name: o.name });
    };
    // (The frames after it are drawn.)
    renderer._renderObjectDirect = () => {};
    Object.assign(pipeline, {
      scene: new THREE.Scene(), links: { check: () => true }, shaderCache: { commit() {} }, waiting: true, disposed: false,
      perf: { snapshot: () => ({ pipelines: 0, computePipelines: 0, postRebuilds: 0 }) },
      setApplyingUi() {}, sharedPipelines: () => 0, reusedBuilds: () => 0,
      forcePrewarmState(_: boolean, slice?: { batch: number; batches: number }) { share = slice ? (slice.batch + 1) / slice.batches : 1; return () => {}; },
    });
    const told: string[] = [];
    await pipeline.prewarm({ batches: 4, sliceMs: 3, frames: 1, awaitGpu: false, onProgress: (d: number, t: number, phase: string) => { if (phase === 'build') told.push(`${d}/${t}`); } });
    expect(told).toEqual(['1/4', '2/4', '3/4', '4/4']);
    const count = new Map<string, number>();
    for (const name of built) count.set(name, (count.get(name) ?? 0) + 1);
    expect([...count.keys()].filter((n) => n !== 'quad')).toHaveLength(24);
    // Gone over again once for every batch after its own, not once for every slice of time.
    expect(count.get('o1')).toBeLessThanOrEqual(4);
    expect(count.get('o24')).toBe(1);
  });

  /** A world of `n` objects waiting behind another, whose pipelines are ready when `ready` says so. */
  const waiting = (n: number, ready: () => Promise<unknown>) => {
    const { built, pipeline } = chain(n);
    const { getForRender } = pipeline.renderer._pipelines;
    let compiling = 0, most = 0;
    pipeline.renderer._pipelines.getForRender = (ro: never, promises: Promise<unknown>[]) => {
      getForRender(ro);
      most = Math.max(most, ++compiling);
      promises.push(ready().then(() => compiling--));
    };
    Object.assign(pipeline, {
      scene: new THREE.Scene(), links: { check: () => true }, shaderCache: { commit() {} }, waiting: true, disposed: false,
      instanceCuller: { twinSteps: () => [] },
      perf: { snapshot: () => ({ pipelines: 0, computePipelines: 0, postRebuilds: 0 }) },
      setApplyingUi() {}, sharedPipelines: () => 0, reusedBuilds: () => 0, forcePrewarmState: () => () => {},
    });
    return { built, pipeline, most: () => most };
  };

  it('has two compiling at a time behind a game, and all at once where nothing is being played', async () => {
    const most = async (alone: boolean) => {
      const w = waiting(12, () => new Promise((r) => setTimeout(r, 150)));
      w.pipeline.alone = alone;
      await w.pipeline.prewarm({ pace: () => new Promise((r) => setTimeout(r, 1, 2)), frames: 0, awaitGpu: false });
      expect(w.built).toHaveLength(13);
      return w.most();
    };
    expect(await most(false)).toBeLessThan(6);
    expect(await most(true)).toBeGreaterThan(8);
  });

  it('sends a waiting world\'s pictures up a megabyte a turn, before its first shader', async () => {
    const { built, pipeline } = chain(3), scene = new THREE.Scene();
    for (const [i, size] of [512, 512, 128, 64, 64].entries()) {
      const map = new THREE.Texture({ width: size, height: size } as never);
      map.name = `p${i}`;
      map.needsUpdate = true;
      scene.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardNodeMaterial({ map })));
    }
    pipeline.renderer.initTexture = (t: THREE.Texture) => void built.push(t.name);
    Object.assign(pipeline, {
      scene, links: { check: () => true }, shaderCache: { commit() {} }, waiting: true, disposed: false,
      perf: { snapshot: () => ({ pipelines: 0, computePipelines: 0, postRebuilds: 0 }) }, instanceCuller: { *twinSteps() {} },
      setApplyingUi() {}, sharedPipelines: () => 0, reusedBuilds: () => 0, forcePrewarmState: () => () => {},
    });
    await pipeline.prewarm({ frames: 0, awaitGpu: false, pace: async () => (built.push('|'), 50) });
    expect(built.join(' ')).toMatch(/^\| p0 \| p1 \| p2 p3 p4 \| o1 o2 o3 quad/);
  });

  it('makes a waiting world\'s instances for the distance one batch a turn, not all at once with its list of pictures', async () => {
    const { pipeline } = chain(1), missing = ['lamps', 'trees', 'kerbs'], turns: string[][] = [[]];
    const make = () => void turns.at(-1)!.push(missing.shift()!);
    Object.assign(pipeline, {
      scene: new THREE.Scene(), links: { check: () => true }, shaderCache: { commit() {} }, waiting: true, disposed: false,
      perf: { snapshot: () => ({ pipelines: 0, computePipelines: 0, postRebuilds: 0 }) },
      setApplyingUi() {}, sharedPipelines: () => 0, reusedBuilds: () => 0,
      instanceCuller: { *twinSteps() { while (missing.length) { make(); yield 'instances for the distance'; } } },
      // (What the culler does when all is shown for a prewarm: it makes those that aren't there yet.)
      forcePrewarmState: () => { while (missing.length) make(); return () => {}; },
    });
    await pipeline.prewarm({ frames: 0, awaitGpu: false, pace: async () => (turns.push([]), 50) });
    expect(turns.filter((t) => t.length)).toEqual([['lamps'], ['trees'], ['kerbs']]);
  });

  it('counts those pictures as the waiting world\'s own: dropped, it takes them along, and the game played has uploaded nothing', async () => {
    const { pipeline } = chain(1), { renderer } = pipeline, scene = new THREE.Scene();
    const gone: string[] = [];
    const picture = (name: string) => {
      const t = new THREE.Texture({ width: 512, height: 512 } as never);
      t.name = name;
      t.needsUpdate = true;
      t.addEventListener('dispose', () => void gone.push(name));
      return t;
    };
    const [road, sand, signs] = ['road', 'sand', 'signs'].map(picture);
    for (const map of [road, sand, signs]) scene.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardNodeMaterial({ map })));
    class Objects { _renderObjects = new Set(); get = renderer._objects.get; dispose() {} }
    class Empty { dispose() {} }
    const sent = new Map<THREE.Texture, { version: number }>();
    Object.assign(renderer.backend, { updateTexture: (t: THREE.Texture) => void sent.set(t, { version: t.version }), has: (t: THREE.Texture) => sent.has(t), get: (t: THREE.Texture) => sent.get(t) });
    Object.assign(renderer, {
      _objects: new Objects(), _renderContexts: new Empty(), _renderLists: new Empty(),
      _textures: { updateTexture: (t: THREE.Texture) => renderer.backend.updateTexture(t), updateRenderTarget() {} },
      initTexture(t: THREE.Texture) { this._textures.updateTexture(t); },
    });
    const played = WorldSlot.current(renderer), slot = WorldSlot.open(renderer);
    // The road is drawn over here too.
    renderer.initTexture(road);
    const perf = PerfProbe.attach(renderer, { autoWarmFrames: 1e9 });
    Object.assign(pipeline, {
      scene, slot, perf, links: { check: () => true }, shaderCache: { commit() {} }, waiting: true, disposed: false, shared: { live: null }, prewarmObjects: new Set(),
      instanceCuller: { *twinSteps() {}, detach() {} }, setApplyingUi() {}, sharedPipelines: () => 0, reusedBuilds: () => 0, forcePrewarmState: () => () => {},
      removeHoldFrame() {}, unbindResize() {}, disposeEffects() {}, post: null,
    });
    await pipeline.prewarm({ frames: 0, awaitGpu: false, pace: async () => 50 });
    expect([perf.totals.textures, perf.backgroundTotals.textures]).toEqual([0, 3]);
    expect([played.size.textures, slot.size.textures]).toEqual([1, 3]);
    expect(played.active).toBe(true);
    pipeline.retire();
    expect(gone.sort()).toEqual(['sand', 'signs']);
    perf.detach();
  });

  it('says how far along a paced warm-up is after every slice', async () => {
    const w = waiting(12, async () => {});
    const far: number[] = [];
    await w.pipeline.prewarm({ pace: async () => 3, frames: 0, awaitGpu: false, onProgress: (d: number, t: number, phase: string) => { if (phase === 'build') far.push(d / t); } });
    expect(far.length).toBeGreaterThan(3);
    expect(far).toEqual([...far].sort((a, b) => a - b));
    expect(far.at(-1)).toBe(1);
    expect(far[0]).toBeLessThan(0.5);
  });

  it('sends up the pictures that are drawn, and no others', () => {
    const picture = (name: string, ready = true) => { const t = new THREE.Texture({ width: 4, height: 4 } as never); t.name = name; if (ready) t.needsUpdate = true; return t; };
    const mesh = (m: THREE.Material) => new THREE.Mesh(new THREE.BoxGeometry(), m);
    const shared = picture('shared');
    const plain = new THREE.MeshStandardNodeMaterial({ map: shared, normalMap: picture('bumps') });
    const again = new THREE.MeshBasicNodeMaterial({ map: shared, alphaMap: picture('not here yet', false) });
    const own = new THREE.MeshStandardNodeMaterial({ map: picture('never read') });
    own.colorNode = new THREE.Node() as never;
    const data = new THREE.MeshBasicNodeMaterial({ map: new THREE.DataTexture(new Uint8Array(4), 1, 1) });
    data.map!.needsUpdate = true;
    const hidden = mesh(new THREE.MeshBasicNodeMaterial({ map: picture('hidden') }));
    hidden.visible = false;
    const scene = new THREE.Scene();
    scene.add(mesh(plain), mesh(again), mesh(own), mesh(data), hidden);
    expect(drawnPictures(scene).map((t) => t.name)).toEqual(['shared', 'bumps']);
  });

  it('restores scene.matrixWorldAutoUpdate after paced prewarm even when a build throws', async () => {
    const { pipeline } = chain(2);
    const scene = new THREE.Scene();
    scene.matrixWorldAutoUpdate = true;
    const seenAuto: boolean[] = [];
    let fail = false;
    let hidden = 0;
    const origBefore = pipeline.renderer._nodes.updateBefore;
    pipeline.renderer._nodes.updateBefore = (ro: { object: object }) => {
      seenAuto.push(scene.matrixWorldAutoUpdate);
      if (fail) throw new Error('boom');
      return origBefore(ro);
    };
    Object.assign(pipeline, {
      scene, links: { check: () => true }, shaderCache: { commit() {} }, waiting: true, disposed: false,
      info: { isWebGPU: false },
      instanceCuller: { twinSteps: () => [] }, inWorld: (fn: () => unknown) => fn(),
      perf: { snapshot: () => ({ pipelines: 0, computePipelines: 0, postRebuilds: 0 }) },
      setApplyingUi() {}, sharedPipelines: () => 0, reusedBuilds: () => 0,
      forcePrewarmState: () => { hidden--; return () => { hidden++; }; },
    });
    await pipeline.prewarm({ pace: async () => 8, batches: 1, sliceMs: 3, frames: 0, awaitGpu: false });
    expect(seenAuto[0]).toBe(false);
    expect(scene.matrixWorldAutoUpdate).toBe(true);
    fail = true;
    await expect(pipeline.prewarm({ pace: async () => 8, batches: 1, sliceMs: 3, frames: 0, awaitGpu: false })).rejects.toThrow('boom');
    expect(scene.matrixWorldAutoUpdate).toBe(true);
    // Also where the scene itself can't be brought up to date: nothing in it stays shown.
    scene.updateMatrixWorld = () => { throw new Error('no matrices'); };
    await expect(pipeline.prewarm({ pace: async () => 8, batches: 1, sliceMs: 3, frames: 0, awaitGpu: false })).rejects.toThrow('no matrices');
    expect(scene.matrixWorldAutoUpdate).toBe(true);
    expect(hidden).toBe(0);
  });
});
