/** Two worlds in one renderer: what falls between them. The GPU can go while no world is on screen: the old one retired, the next one's code still loading. */
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { checkTexture } from '../src/webgpu/core/textureCheck';
import { GamePipeline } from '../src/webgpu/game/gamePipeline';

/** A world that waits, on a renderer whose loss was heard with `early`. */
function waiting(early: string | null) {
  const onLost = vi.fn();
  const shared = { live: null as unknown, early };
  const p = Object.assign(Object.create(GamePipeline.prototype) as object, {
    waiting: true, disposed: false, failedWhy: null, slot: null, shared, onLost, onFatal: vi.fn(), applyRendererSettings: vi.fn(),
    settings: {}, governor: { setBaseRenderScale: vi.fn(), pause: vi.fn() },
  }) as unknown as GamePipeline;
  return { p, onLost, shared };
}

describe('a world put on screen after the GPU was lost', () => {
  it('says so, once, instead of drawing nothing for ever', () => {
    const { p, onLost, shared } = waiting('WebGL context lost');
    p.activate();
    expect(shared.live).toBe(p);
    expect(p.failed).toBe('WebGL context lost');
    p.activate();
    expect(onLost.mock.calls).toEqual([['WebGL context lost']]);
  });

  it('goes on as usual when nothing was lost', () => {
    const { p, onLost } = waiting(null);
    p.activate();
    expect(p.failed).toBeNull();
    expect(onLost).not.toHaveBeenCalled();
  });
});

it('looks at a waiting world\'s textures in that world, though the look comes between two tasks', async () => {
  let inside = false;
  const drawnIn: boolean[] = [];
  const known: Record<string, unknown> = { getClearColor: (c: THREE.Color) => c, render: () => drawnIn.push(inside) };
  const renderer = new Proxy(known, { get: (o, k: string) => (o[k] ??= vi.fn()) });
  const looked = checkTexture(renderer as never, new THREE.RenderTarget(4, 4).texture, undefined, undefined, (draw) => {
    inside = true;
    try {
      return draw();
    } finally {
      inside = false;
    }
  });
  expect(await looked).toBe('unread');
  expect(drawnIn).toEqual([true]);
});

describe('a world that is left', () => {
  /** A pipeline off screen, its slot with `parts` things of `bytes` each to free. */
  function left(parts: number, bytes: number) {
    const did: string[] = [];
    const slot = {
      active: false,
      run: (fn: () => void) => { did.push('in its world'); fn(); },
      *freeing() {
        for (let i = 0; i < parts; i++) { did.push('part'); yield bytes; }
        return { renderObjects: parts, geometries: 0, textures: 0, renderTargets: 0 };
      },
    };
    const p = Object.assign(Object.create(GamePipeline.prototype) as object, {
      waiting: false, disposed: false, slot, shared: { live: null }, prewarmObjects: new Set(), removeHoldFrame: vi.fn(), unbindResize: vi.fn(),
      disposeEffects: () => did.push('effects'), post: { dispose: () => did.push('chain') }, instanceCuller: { detach: vi.fn() },
    }) as unknown as GamePipeline;
    return { p, did };
  }

  it('goes a little at a time, and the chain it was drawn through only once nothing is left in it', async () => {
    const { p, did } = left(6, 3 * 1024 * 1024);
    const freed = await p.retireSlowly([], async () => void did.push('rest'));
    expect(did).toEqual([...Array.from({ length: 6 }, () => ['part', 'rest']).flat(), 'in its world', 'effects', 'chain']);
    expect(freed.renderObjects).toBe(6);
    expect(await p.retireSlowly([], async () => {})).toMatchObject({ renderObjects: 0 });
  });

  it('goes at once when nothing else is on screen', () => {
    const { p, did } = left(3, 0);
    expect(p.retire().renderObjects).toBe(3);
    expect(did).toEqual(['part', 'part', 'part', 'in its world', 'effects', 'chain']);
  });
});
