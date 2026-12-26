import { describe, expect, it } from 'vitest';
import { dropSpareCanvas, holdCanvas } from '../src/webgpu/core/holdCanvas';

function webgpu() {
  const made: { size: number[]; destroyed: boolean; destroy(): void }[] = [];
  const device = { createTexture: (d: { size: number[] }) => { const t = { size: d.size, destroyed: false, destroy() { t.destroyed = true; } }; made.push(t); return t; } };
  class Context {
    getCurrentTexture() { return 'the canvas' as unknown; }
    getConfiguration() { return { format: 'bgra8unorm' }; }
  }
  const context = new Context(), domElement = { width: 1081, height: 499 };
  const renderer = { backend: { device, context }, domElement } as never;
  /** An unseen frame; what it was drawn into. */
  const unseen = () => { const show = holdCanvas(renderer); try { return context.getCurrentTexture(); } finally { show(); } };
  return { made, context, domElement, renderer, unseen };
}

describe('frames nobody sees (WebGPU)', () => {
  it('are all drawn into one texture, and the canvas is back after each', () => {
    const { made, context, unseen } = webgpu();
    for (let i = 0; i < 137; i++) expect(unseen()).toBe(made[0]);
    expect(made).toHaveLength(1);
    expect(made[0].destroyed).toBe(false);
    expect(context.getCurrentTexture()).toBe('the canvas');
  });

  it('get another when the canvas has another size, and none is kept once there are no more', () => {
    const { made, domElement, renderer, unseen } = webgpu();
    unseen();
    domElement.width = 951;
    expect(unseen()).toBe(made[1]);
    expect(made.map((t) => [t.size[0], t.destroyed])).toEqual([[1081, true], [951, false]]);
    dropSpareCanvas(renderer);
    dropSpareCanvas(renderer);
    expect(made[1].destroyed).toBe(true);
    expect(unseen()).toBe(made[2]);
  });
});
