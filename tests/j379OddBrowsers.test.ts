import { describe, expect, it, vi } from 'vitest';
import { hasWebGL2FloatRenderTarget, NO_FLOAT_RT_MESSAGE } from '../src/webgpu/core/renderer';
import { watchGraphics } from '../examples/features/graphicsStopped';

describe('Job 379 — odd browser capability guards', () => {
  it('allows WebGPU backends unconditionally', () => {
    expect(hasWebGL2FloatRenderTarget({ backend: { isWebGPUBackend: true } } as never)).toBe(true);
  });

  it('allows WebGL 2 when either EXT_color_buffer_float or EXT_color_buffer_half_float is present', () => {
    const withFloat = {
      backend: {
        isWebGPUBackend: false,
        gl: { getExtension: (name: string) => (name === 'EXT_color_buffer_float' ? {} : null) },
      },
    };
    const withHalf = {
      backend: {
        isWebGPUBackend: false,
        gl: { getExtension: (name: string) => (name === 'EXT_color_buffer_half_float' ? {} : null) },
      },
    };
    expect(hasWebGL2FloatRenderTarget(withFloat as never)).toBe(true);
    expect(hasWebGL2FloatRenderTarget(withHalf as never)).toBe(true);
  });

  it('rejects WebGL 2 when neither float render-target extension exists', () => {
    const noFloat = {
      backend: {
        isWebGPUBackend: false,
        gl: { getExtension: () => null },
      },
    };
    expect(hasWebGL2FloatRenderTarget(noFloat as never)).toBe(false);
    expect(NO_FLOAT_RT_MESSAGE).toContain('floating-point textures');
  });

  it('stops a feature page with a card that has no button', () => {
    const shown: { id?: string; children: unknown[] }[] = [];
    const element = () => ({ style: {}, children: [] as unknown[], setAttribute() {}, addEventListener() {}, append(...c: unknown[]) { this.children.push(...c); }, appendChild(c: unknown) { this.children.push(c); } });
    vi.stubGlobal('document', { body: { appendChild: (e: never) => void shown.push(e) }, createElement: element, getElementById: () => null });
    vi.stubGlobal('addEventListener', () => {});
    const renderer = { onDeviceLost: () => {}, backend: { isWebGPUBackend: false, gl: { getExtension: () => null } } };
    expect(() => watchGraphics(renderer as never)).toThrow(NO_FLOAT_RT_MESSAGE);
    expect(shown).toHaveLength(1);
    expect(JSON.stringify(shown)).toContain('Graphics not supported');
    expect(JSON.stringify(shown)).not.toContain('Load again');
    vi.unstubAllGlobals();
  });

  it('stays safe on Node mocks lacking a gl context', () => {
    expect(hasWebGL2FloatRenderTarget({ backend: { isWebGPUBackend: false } } as never)).toBe(true);
  });
});
