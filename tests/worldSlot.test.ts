/** Two worlds on one renderer (`GamePipeline.fork`): what each draws and uploads is its own, and goes with it alone. */
import { describe, expect, it, vi } from 'vitest';
import type * as THREE from 'three/webgpu';
import { WorldSlot } from '../src/webgpu/game/worldSlot';

const gone: string[] = [];
const thing = (name: string, extra: object = {}) => ({ name, dispose: () => void gone.push(name), attributes: {}, index: null, ...extra });

class Objects {
  _renderObjects = new Set<{ geometry: unknown; dispose(): void }>();
  dispose(): void {}
}
class Contexts { dispose(): void {} }
class Lists { dispose(): void {} }

function fake() {
  gone.length = 0;
  const held = new Map<unknown, unknown>();
  const r = {
    _objects: new Objects(), _renderContexts: new Contexts(), _renderLists: new Lists(), _currentRenderContext: null as unknown,
    _geometries: { _geometryDisposeListeners: held, attributeCall: new WeakMap() },
    _textures: { updateTexture: () => {}, updateRenderTarget: () => {} } as { updateTexture(t: unknown): void; updateRenderTarget(t: unknown): void },
    _frameBufferTargets: new Map(), backend: { delete: () => {} },
  };
  /** Draw an object of `geometry` with `texture`, in the world the renderer is in. */
  const draw = (geometry: { dispose(): void }, texture?: unknown) => {
    const books = r._objects;
    const ro = { geometry, dispose: () => void books._renderObjects.delete(ro) };
    books._renderObjects.add(ro);
    held.set(geometry, () => {});
    const { dispose } = geometry;
    geometry.dispose = () => { held.delete(geometry); dispose(); };
    if (texture) r._textures.updateTexture(texture);
  };
  return { renderer: r as unknown as THREE.WebGPURenderer, r, draw };
}

describe('WorldSlot', () => {
  it('keeps what a world being prepared draws out of the one on screen, and puts that one back', () => {
    const { renderer, r, draw } = fake();
    const first = WorldSlot.current(renderer);
    draw(thing('town'));
    const next = WorldSlot.open(renderer);
    const context = (r._currentRenderContext = {});
    next.run(() => {
      expect(next.active).toBe(true);
      draw(thing('island'));
      draw(thing('sea'));
      r._currentRenderContext = {};
    });
    expect(first.active).toBe(true);
    expect(r._currentRenderContext).toBe(context);
    expect(first.size.renderObjects).toBe(1);
    expect(next.size.renderObjects).toBe(2);
    expect(() => next.run(() => { throw new Error('x'); })).toThrow('x');
    expect(first.active).toBe(true);
  });

  it('frees a world without touching what the other draws too', () => {
    const { renderer, r, draw } = fake();
    const first = WorldSlot.current(renderer);
    const next = WorldSlot.open(renderer);
    const car = thing('car'), paint = thing('paint'), rt = thing('mirror');
    draw(car, paint);
    draw(thing('town'), thing('bricks'));
    r._textures.updateRenderTarget(rt);
    next.run(() => { draw(car, paint); draw(thing('island'), thing('sand')); r._textures.updateRenderTarget(rt); });
    next.adopt();
    const freed = first.free();
    expect(freed).toEqual({ renderObjects: 2, geometries: 1, textures: 1, renderTargets: 0 });
    expect(gone.sort()).toEqual(['bricks', 'town']);
    expect(next.active).toBe(true);
    expect(next.size.renderObjects).toBe(2);
    // Nothing left to share with: all of it goes.
    expect(next.free()).toEqual({ renderObjects: 2, geometries: 2, textures: 2, renderTargets: 1 });
  });

  it('frees the storage buffers only it reads: three frees none but a geometry\'s', () => {
    const { renderer, r } = fake();
    const freed: object[] = [];
    const attributes = { update: (_a: object, _type: number) => {}, delete: (a: object) => void freed.push(a) };
    (r as unknown as { _attributes: object })._attributes = attributes;
    const first = WorldSlot.current(renderer);
    const next = WorldSlot.open(renderer);
    const bones = {}, shared = {}, positions = {};
    attributes.update(bones, 3);
    attributes.update(shared, 4);
    attributes.update(positions, 1);
    next.run(() => attributes.update(shared, 4));
    next.adopt();
    first.free();
    expect(freed).toEqual([bones]);
    next.free();
    expect(freed).toEqual([bones, shared]);
  });

  it('frees the instanced attributes no geometry has: a mesh\'s matrices and colours', () => {
    for (const isWebGPUBackend of [true, false]) {
      const { renderer, r } = fake();
      const freed: object[] = [];
      const attributes = { update: (_a: object, _type: number) => {}, delete: (a: object) => void freed.push(a) };
      Object.assign(r, { _attributes: attributes, backend: { isWebGPUBackend, delete: () => {} } });
      const first = WorldSlot.current(renderer);
      const colours = { isInstancedBufferAttribute: true }, column = { isInstancedBufferAttribute: true, isInterleavedBufferAttribute: true };
      for (const a of [colours, column, {}]) attributes.update(a, 1);
      WorldSlot.open(renderer).adopt();
      first.free();
      expect(freed).toEqual(isWebGPUBackend ? [colours] : [colours, column]);
    }
  });

  it('frees the storage buffers even when the collector runs while it rests', () => {
    // What a weak reference points at, until the "collector" takes it.
    const weak = { collected: false };
    vi.stubGlobal('WeakRef', class<T> {
      constructor(private readonly x: T) {}
      deref(): T | undefined { return weak.collected ? undefined : this.x; }
    });
    try {
      const { renderer, r, draw } = fake();
      let freed = 0;
      const attributes = { update: (_a: object, _type: number) => {}, delete: () => void freed++ };
      (r as unknown as { _attributes: object })._attributes = attributes;
      const first = WorldSlot.current(renderer);
      for (let i = 0; i < 200; i++) draw(thing(`t${i}`));
      for (let i = 0; i < 5; i++) attributes.update({}, 3);
      WorldSlot.open(renderer).adopt();
      const steps = first.freeing();
      expect(steps.next().done).toBe(false);
      weak.collected = true;
      while (!steps.next().done);
      expect(freed).toBe(5);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('frees in small parts with frames in between, sparing what the other world starts to draw meanwhile', () => {
    const { renderer, draw } = fake();
    const first = WorldSlot.current(renderer);
    for (let i = 0; i < 200; i++) draw(thing(`t${i}`));
    const late = thing('late');
    draw(late);
    const next = WorldSlot.open(renderer);
    next.adopt();
    const steps = first.freeing();
    let rests = 0;
    for (;;) {
      const s = steps.next();
      if (s.done) {
        expect(s.value.geometries).toBe(200);
        break;
      }
      if (rests++ === 0) draw(late);
      // Drawing goes on in the world on screen.
      expect(next.active).toBe(true);
    }
    expect(rests).toBeGreaterThan(4);
    expect(gone).not.toContain('late');
  });

  it('rests after a couple of megabytes too, however few things they were in', () => {
    const { renderer, draw } = fake();
    const first = WorldSlot.current(renderer);
    const MB = 1024 * 1024;
    for (let i = 0; i < 4; i++) draw(thing(`big${i}`, { attributes: { position: { array: { byteLength: 3 * MB } } } }));
    for (let i = 0; i < 4; i++) first.noteTexture(thing(`picture${i}`, { image: { width: 1024, height: 1024 } }) as never);
    first.noteTarget(thing('target', { width: 1024, height: 1024, depthBuffer: true }) as never);
    WorldSlot.open(renderer).adopt();
    const went: number[] = [];
    let n = 0;
    for (const steps = first.freeing(); ; ) {
      const s = steps.next();
      if (s.done) break;
      went.push(s.value / MB, gone.length - n);
      n = gone.length;
    }
    // A big buffer at a time, then the target, then each picture (bytes, things).
    expect(went).toEqual([3, 1, 3, 1, 3, 1, 3, 1, 12, 1, 4, 1, 4, 1, 4, 1, 4, 1]);
  });
});
