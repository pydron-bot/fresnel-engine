/** The GPU can go while no world is on screen: the old one retired, the next one's code still loading. */
import { describe, expect, it, vi } from 'vitest';
import { GamePipeline } from '../src/webgpu/game/gamePipeline';

/** A world that waits, on a renderer whose loss was heard with `early`. */
function waiting(early: string | null) {
  const onLost = vi.fn();
  const shared = { live: null as unknown, early };
  const p = Object.assign(Object.create(GamePipeline.prototype) as object, {
    waiting: true, disposed: false, failedWhy: null, slot: null, shared, onLost, onFatal: vi.fn(), applyRendererSettings: vi.fn(),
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
