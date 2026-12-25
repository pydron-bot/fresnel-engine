import { describe, expect, it } from 'vitest';
import { GamePipeline } from '../src/webgpu/game/gamePipeline';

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
    advanceNodeFrame() {}, renderInternal() { renderer._renderObjectDirect(objects[0], { name: 'quad' }); },
  });
  Object.defineProperty(pipeline, 'renderer', { value: renderer });
  return { built, record: (ms: number, settled: WeakSet<object>) => pipeline.recordFrame([], ms, settled) as boolean };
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
