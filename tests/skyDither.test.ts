import { describe, expect, it } from 'vitest';
import { ignCpu, tpdfDitherCpu } from '../src/webgpu/post/dither';

describe('skyDither (TPDF IGN 8-bit dithering)', () => {
  it('stays strictly within ±1/255 with near-zero mean across a tile', () => {
    let sum = 0;
    let min = Infinity;
    let max = -Infinity;
    const n = 64 * 64;
    for (let y = 0; y < 64; y++) {
      for (let x = 0; x < 64; x++) {
        const d = tpdfDitherCpu(x, y, 1);
        sum += d;
        if (d < min) min = d;
        if (d > max) max = d;
        const g = ignCpu(x, y);
        expect(g).toBeGreaterThanOrEqual(0);
        expect(g).toBeLessThan(1);
      }
    }
    expect(min).toBeGreaterThanOrEqual(-1 / 255 - 1e-9);
    expect(max).toBeLessThanOrEqual(1 / 255 + 1e-9);
    expect(Math.abs(sum / n)).toBeLessThan(1e-4);
  });

  it('breaks dark gradient banding into distinct adjacent 8-bit levels', () => {
    const levels = new Set<number>();
    const dark = 5.4 / 255;
    for (let x = 0; x < 16; x++) {
      levels.add(Math.round(Math.max(0, Math.min(1, dark + tpdfDitherCpu(x, 12, 1))) * 255));
    }
    expect(levels.size).toBeGreaterThanOrEqual(2);
  });
});
