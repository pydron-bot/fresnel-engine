/**
 * Fixes from the 6.1.0 engine audit re-check (docs/ENGINE_REVIEW_STATUS.md), one describe per finding.
 */
import { describe, expect, it } from 'vitest';
import { FrameOverrides } from '../src/webgpu/game/frameOverrides';

describe('B1 GamePipeline.render extra holds for one frame (FrameOverrides)', () => {
  interface F { fogMul?: number; underwater?: number; time: number }
  it('applies extra for the frame and restores the previous values after', () => {
    const f: F = { time: 1, fogMul: 1 };
    const o = new FrameOverrides<F>();
    o.apply(f, { underwater: 0.8, fogMul: 0.5 });
    expect(f.underwater).toBe(0.8);
    expect(f.fogMul).toBe(0.5);
    o.restore(f);
    expect(f.underwater).toBeUndefined();
    expect(f.fogMul).toBe(1);
    expect(f.time).toBe(1);
  });
  it('is a no-op without extra and restores cleanly across many frames', () => {
    const f: F = { time: 0, fogMul: 2 };
    const o = new FrameOverrides<F>();
    for (let i = 0; i < 100; i++) {
      o.apply(f, i % 2 ? { fogMul: i } : undefined);
      o.restore(f);
    }
    expect(f.fogMul).toBe(2);
  });
});
