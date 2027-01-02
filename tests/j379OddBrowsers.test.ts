import { describe, expect, it } from 'vitest';
import { hasWebGL2FloatRenderTarget, NO_FLOAT_RT_MESSAGE } from '../src/webgpu/core/renderer';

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

  it('stays safe on Node mocks lacking a gl context', () => {
    expect(hasWebGL2FloatRenderTarget({ backend: { isWebGPUBackend: false } } as never)).toBe(true);
  });
});
