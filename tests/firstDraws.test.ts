/** Every pipeline's first draw, a few per frame (`firstDraws.ts`), and waiting for the GPU (`gpuIdle.ts`). */
import { describe, expect, it } from 'vitest';
import type * as THREE from 'three/webgpu';
import { FirstDraws } from '../src/webgpu/core/firstDraws';
import { gpuIdle } from '../src/webgpu/core/gpuIdle';

interface Thing { name: string; pipeline: string; needs?: Thing[]; compiling?: boolean }

/** Draws `things` as three does: an object's own passes (`needs`) are rendered on the way to it. */
function stage(things: Thing[]) {
  const pipelines = new Map<string, object>();
  const drew: string[] = [];
  const pipeline = (n: string) => pipelines.get(n) ?? (pipelines.set(n, { n }), pipelines.get(n)!);
  class Renderer {
    _currentRenderContext = {};
    _objects = { get: (o: unknown) => o as object };
    _pipelines = {
      get: (o: object) => ({ pipeline: pipeline((o as Thing).pipeline) }),
      isReady: (o: object) => !(o as Thing).compiling,
    };
    _nodes = { updateBefore: (o: object) => this.pass((o as Thing).needs ?? []) };
    _renderObjectDirect(o: unknown) {
      this._nodes.updateBefore(o as object);
      if (this._pipelines.isReady(o as object)) drew.push((o as Thing).name);
    }
    pass(list: Thing[]) { for (const o of list) this._renderObjectDirect(o); }
  }
  const renderer = new Renderer();
  const first = new FirstDraws(renderer as unknown as THREE.WebGPURenderer);
  const frame = (alone = false) => {
    drew.length = 0;
    const done = first.frame(() => renderer.pass(things), alone);
    return { done, drew: [...drew] };
  };
  return { renderer, first, frame };
}
const things = (n: number, of = n): Thing[] => Array.from({ length: n }, (_, i) => ({ name: `o${i}`, pipeline: `p${i % of}` }));

describe('first draws', () => {
  it('draws each pipeline once, only so many in a frame, and gives the renderer its own draw back', () => {
    const { renderer, frame } = stage(things(30, 10));
    const all: string[] = [];
    let done = false;
    let frames = 0;
    for (; !done; frames++) {
      const f = frame();
      expect(f.drew.length).toBeLessThanOrEqual(4);
      all.push(...f.drew);
      done = f.done;
      expect(Object.hasOwn(renderer, '_renderObjectDirect')).toBe(false);
    }
    expect(all.sort()).toEqual(things(10).map((t) => t.name).sort());
    expect(frames).toBe(3);
  });

  it('goes through the passes behind an object until nothing in them is left', () => {
    const shadow = things(9).map((t) => ({ ...t, name: `s-${t.name}`, pipeline: `s-${t.pipeline}` }));
    const { frame } = stage([{ name: 'lit', pipeline: 'lit', needs: shadow }, { name: 'also lit', pipeline: 'lit' }]);
    const all: string[] = [];
    for (let done = false, n = 0; !done && n < 20; n++) {
      const f = frame();
      all.push(...f.drew);
      done = f.done;
    }
    expect(all.filter((n) => n.startsWith('s-')).sort()).toEqual(shadow.map((t) => t.name).sort());
    expect(all).toContain('lit');
    expect(all).not.toContain('also lit');
  });

  it('goes through everything again for a next round, but draws only what has not drawn', () => {
    const all = things(3);
    const { first, frame } = stage(all);
    expect(frame()).toEqual({ done: true, drew: ['o0', 'o1', 'o2'] });
    all.push({ name: 'out of view', pipeline: 'p9' });
    all[0].needs = [{ name: 'its shadow', pipeline: 's9' }];
    first.nextRound();
    expect(frame()).toEqual({ done: true, drew: ['its shadow', 'out of view'] });
  });

  it('is not held up by a pipeline that never gets ready', () => {
    const { frame } = stage([...things(8).map((t) => ({ ...t, compiling: true })), { name: 'last', pipeline: 'last' }]);
    let n = 0;
    while (!frame().done) expect(++n).toBeLessThan(10);
  });

  it('draws more at a time while the GPU keeps up, and fewer when it does not', () => {
    const quick = stage(things(200));
    quick.frame();
    quick.first.took(5);
    expect(quick.frame().drew).toHaveLength(8);
    quick.first.took(5);
    expect(quick.frame().drew).toHaveLength(16);
    const slow = stage(things(200));
    for (let i = 0; i < 5; i++) {
      slow.frame();
      slow.first.took(900);
    }
    expect(slow.frame().drew).toHaveLength(2);
    // Nobody plays: they'd rather be there.
    expect(slow.frame(true).drew).toHaveLength(16);
  });

  it('says how far along it is, by what it has come past', () => {
    const { first, frame } = stage(things(8));
    expect(first.progress).toBe(0);
    frame();
    expect(first.progress).toBe(0.5);
    frame();
    expect(first.progress).toBe(1);
  });
});

describe('a first draw', () => {
  /** What the backend is told to draw for `ro`, during its first draw and after it. */
  const drawnOf = (ro: object) => {
    const told: unknown[] = [];
    type Asked = { getDrawParameters(): unknown };
    const renderer = {
      _currentRenderContext: {},
      _objects: { get: () => ro },
      _pipelines: { get: () => ({ pipeline: {} }), isReady: () => true },
      _nodes: { updateBefore() {} },
      _renderObjectDirect() { told.push((ro as Asked).getDrawParameters()); },
    };
    new FirstDraws(renderer as unknown as THREE.WebGPURenderer).frame(() => renderer._renderObjectDirect());
    return { first: told[0], after: (ro as Asked).getDrawParameters() };
  };
  class RenderObject {
    constructor(private readonly all: object | null, readonly geometry: object) {}
    getDrawParameters() { return this.all; }
  }

  it('is one triangle of one instance, and the object draws whole again after it', () => {
    const all = { vertexCount: 900, firstVertex: 60, instanceCount: 40, firstInstance: 0 };
    const { first, after } = drawnOf(new RenderObject(all, { index: { count: 900 } }));
    expect(first).toEqual({ vertexCount: 3, firstVertex: 60, instanceCount: 1, firstInstance: 0 });
    expect(after).toBe(all);
  });

  it('happens for a pool with nothing in it yet, but not for a geometry without a triangle', () => {
    expect(drawnOf(new RenderObject(null, { index: null, attributes: { position: { count: 24 } } })).first)
      .toEqual({ vertexCount: 3, firstVertex: 0, instanceCount: 1, firstInstance: 0 });
    expect(drawnOf(new RenderObject(null, { attributes: {} })).first).toBeNull();
  });
});

describe('waiting for the GPU', () => {
  it('on WebGL 2, until the fence has passed; not for ever on a lost context', async () => {
    let looks = 0;
    let deleted = 0;
    let lost = false;
    const gl = {
      SYNC_GPU_COMMANDS_COMPLETE: 1, SYNC_STATUS: 2, SIGNALED: 3,
      fenceSync: () => ({}), flush: () => {}, isContextLost: () => lost,
      getSyncParameter: () => (++looks >= 3 ? 3 : 0), deleteSync: () => void deleted++,
    };
    const renderer = { backend: { gl } } as unknown as THREE.WebGPURenderer;
    await gpuIdle(renderer);
    expect([looks, deleted]).toEqual([3, 1]);
    looks = -1000;
    lost = true;
    await gpuIdle(renderer);
    expect(deleted).toBe(2);
  });

  it('on WebGPU, until the queue is done, or at once when the device is lost', async () => {
    const wait = (p: Promise<void>) => gpuIdle({ backend: { device: { queue: { onSubmittedWorkDone: () => p } } } } as unknown as THREE.WebGPURenderer);
    await wait(Promise.resolve());
    await expect(wait(Promise.reject(new Error('lost')))).resolves.toBeUndefined();
    await expect(gpuIdle({ backend: {} } as unknown as THREE.WebGPURenderer)).resolves.toBeUndefined();
  });
});
