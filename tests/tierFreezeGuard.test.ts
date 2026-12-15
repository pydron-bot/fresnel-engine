import { describe, it, expect, vi } from 'vitest';
import { GamePipeline, LOADING_SLICE_MS, RECORD_SLICE_MS } from '../src/webgpu/game/gamePipeline';

describe('GamePipeline async-apply render guard & loading slice budget', () => {
  it('exports LOADING_SLICE_MS > RECORD_SLICE_MS', () => {
    expect(RECORD_SLICE_MS).toBe(40);
    expect(LOADING_SLICE_MS).toBeGreaterThan(RECORD_SLICE_MS);
  });

  it('blocks external render() calls while applying or inPrewarm, even across async yields', () => {
    const fake = Object.create(GamePipeline.prototype) as Record<string, unknown>;
    const renderFrame = vi.fn();
    Object.assign(fake, {
      disposed: false,
      applying: true,
      inPrewarm: true,
      inInternalRender: false,
      dirty: false,
      post: {},
      hasPrewarmed: true,
      asyncApply: true,
      perf: { renderBegin: vi.fn(), renderEnd: vi.fn(), markWarm: vi.fn() },
      renderer: { info: { render: { drawCalls: 0, triangles: 0 } } },
      warmSettleFrames: 0,
      lastDraws: 0,
      lastTriangles: 0,
      renderFrame,
    });

    // External render() during startAsyncApply yield (applying=true, inPrewarm=true, inInternalRender=false)
    (fake as unknown as GamePipeline).render(1 / 60);
    expect(renderFrame).not.toHaveBeenCalled();

    // External render() during explicit prewarm yield (applying=false, inPrewarm=true, inInternalRender=false)
    fake.applying = false;
    (fake as unknown as GamePipeline).render(1 / 60);
    expect(renderFrame).not.toHaveBeenCalled();

    // Synchronous internal renderInternal() IS allowed and resets inInternalRender afterward
    (fake as unknown as { renderInternal: (dt: number) => void }).renderInternal(0);
    expect(renderFrame).toHaveBeenCalledTimes(1);
    expect(fake.inInternalRender).toBe(false);

    // Once applying and inPrewarm are both false, normal render() resumes
    fake.inPrewarm = false;
    (fake as unknown as GamePipeline).render(1 / 60);
    expect(renderFrame).toHaveBeenCalledTimes(2);
  });
});
