import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  SKIN_TONE_PRESETS,
  bakeBurleySssLut,
  bakeSkinLut,
  sampleSkinLutCpu,
  skinReflectanceRgb,
} from '../src/experimental/faceClose/skinLut';
import { bakeSkinDetailData } from '../src/experimental/faceClose/skinDetail';

describe('faceClose Kubelka-Munk spectral skin LUT', () => {
  it('stays pure TypeScript without browser globals or measured face tables', () => {
    const src = readFileSync('src/experimental/faceClose/skinLut.ts', 'utf8');
    expect(src).not.toMatch(/\b(window|document|HTMLElement|ogrenci)\b/);
    expect(src).toContain('Copyright (c) 2026 Ediz Ege Mercan');
  });

  it('orders light > brown > dark luminance monotonically from one physical table', () => {
    const lut = bakeSkinLut();
    expect(lut.width).toBe(64);
    expect(lut.height).toBe(256);
    expect(lut.data.byteLength).toBe(64 * 256 * 4 * 4);

    const lum = ([r, g, b]: [number, number, number]): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const l = sampleSkinLutCpu(lut, SKIN_TONE_PRESETS.light.melanin, SKIN_TONE_PRESETS.light.blood, SKIN_TONE_PRESETS.light.oxygen);
    const br = sampleSkinLutCpu(lut, SKIN_TONE_PRESETS.brown.melanin, SKIN_TONE_PRESETS.brown.blood, SKIN_TONE_PRESETS.brown.oxygen);
    const d = sampleSkinLutCpu(lut, SKIN_TONE_PRESETS.dark.melanin, SKIN_TONE_PRESETS.dark.blood, SKIN_TONE_PRESETS.dark.oxygen);

    expect(lum(l)).toBeGreaterThan(lum(br));
    expect(lum(br)).toBeGreaterThan(lum(d));
    // All human skin reflectance curves have R > G > B under D65.
    for (const c of [l, br, d]) {
      expect(c[0]).toBeGreaterThan(c[1]);
      expect(c[1]).toBeGreaterThan(c[2]);
      expect(c.every((v) => Number.isFinite(v) && v >= 0 && v <= 1)).toBe(true);
    }
  });

  it('shifts redness upward with higher blood and venous oxygen drop', () => {
    const pale = skinReflectanceRgb(0.02, 0.005, 0.85);
    const flushed = skinReflectanceRgb(0.02, 0.08, 0.85);
    const rRatio = (c: [number, number, number]): number => c[0] / Math.max(c[1], 1e-4);
    expect(rRatio(flushed)).toBeGreaterThan(rRatio(pale));
  });

  it('bakes Burley normalized diffusion LUT with positive red wrap at terminator', () => {
    const sss = bakeBurleySssLut(128, 64);
    expect(sss.byteLength).toBe(128 * 64 * 4);
    // High curvature (row 50) at terminator (col 64 -> ndl = 0): red wraps farther than blue.
    const o = (50 * 128 + 64) * 4;
    expect(sss[o]).toBeGreaterThan(sss[o + 1]);
    expect(sss[o + 1]).toBeGreaterThan(sss[o + 2]);
  });

  it('bakes deterministic RGBA8 skin detail maps within Phone 2 MB budget and zero DOM deps', () => {
    const src = readFileSync('src/experimental/faceClose/skinDetail.ts', 'utf8');
    expect(src).not.toMatch(/\b(window|document|HTMLElement|ogrenci)\b/);
    const ph = bakeSkinDetailData({ size: 512, seed: 1701 });
    const ph2 = bakeSkinDetailData({ size: 512, seed: 1701 });
    expect(ph.byteLength).toBe(512 * 512 * 4);
    expect(ph.byteLength).toBeLessThanOrEqual(2 * 1024 * 1024);
    expect(ph.data).toEqual(ph2.data);
    // Verify all 4 channels carry actual non-neutral detail variance (wrinkles, veins, freckles, hatch).
    const mins = [255, 255, 255, 255];
    const maxs = [0, 0, 0, 0];
    for (let i = 0; i < ph.data.length; i += 4) {
      for (let c = 0; c < 4; c++) {
        if (ph.data[i + c] < mins[c]) mins[c] = ph.data[i + c];
        if (ph.data[i + c] > maxs[c]) maxs[c] = ph.data[i + c];
      }
    }
    for (let c = 0; c < 4; c++) expect(maxs[c] - mins[c]).toBeGreaterThan(40);
  });
});
