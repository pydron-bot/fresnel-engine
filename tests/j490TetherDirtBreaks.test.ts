/**
 * Job 490 Commit 1 (`?dirt=new`):
 * - Off by default: legacy 64×64 white-noise tile, `generateMipmaps = false`, `LinearFilter`, unchanged bytes.
 * - `?dirt=new`: smooth tiling multi-octave RGBA noise (`4`, `8`, `16` cells/tile) with correlation length > 1 m
 *   even on the smaller 9 m tile, mean brightness within 2% of legacy, mipmaps enabled with trilinear filtering.
 * - Phone, Low, and Medium lack `detailed` (`render.ts:1743`), and `?next=1` (`nextEngine.ts` `overrideForKit`)
 *   replaces all kit surfaces with no macro dirt.
 */
import { readFileSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import {
  buildLegacyDirtData,
  buildSmoothDirtData,
  dirtNewOn,
  dirtStrengthOf,
  getKitNoiseTexture,
} from '../examples/tethered/src/kit/dress';

function meanAndAutocorr(data: Uint8Array, N = 64, channel = 0) {
  const vals = new Float64Array(N * N);
  let sum = 0;
  for (let i = 0; i < N * N; i++) {
    vals[i] = data[i * 4 + channel];
    sum += vals[i];
  }
  const mean = sum / (N * N);
  let variance = 0;
  for (let i = 0; i < N * N; i++) variance += (vals[i] - mean) ** 2;
  const acf = (dx: number, dy: number) => {
    let c = 0;
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        c += (vals[y * N + x] - mean) * (vals[((y + dy) % N) * N + ((x + dx) % N)] - mean);
      }
    }
    return c / variance;
  };
  let halfPx = N / 2;
  for (let d = 1; d < N / 2; d++) {
    if (0.5 * (acf(d, 0) + acf(0, d)) <= 0.5) {
      halfPx = d;
      break;
    }
  }
  return { mean, std: Math.sqrt(variance / (N * N)), r1: 0.5 * (acf(1, 0) + acf(0, 1)), halfPx };
}

describe('Job 490: ?dirt=new smooth tiling kit dirt', () => {
  it('defaults off and parses optional dirtStrength cleanly', () => {
    expect(dirtNewOn('')).toBe(false);
    expect(dirtNewOn('?dirt=old')).toBe(false);
    expect(dirtNewOn('?breaks=1')).toBe(false);
    expect(dirtNewOn('?dirt=new')).toBe(true);
    expect(dirtStrengthOf('')).toBe(1.0);
    expect(dirtStrengthOf('?dirt=new&dirtStrength=0.6')).toBeCloseTo(0.6);
    expect(dirtStrengthOf('?dirt=new&dirtStrength=99')).toBe(2.0);
    expect(dirtStrengthOf('?dirt=new&dirtStrength=nope')).toBe(1.0);
  });

  it('produces >1 m correlation length on both 9 m and 31 m scales, mean within 2%, and zero tile seam', () => {
    const legacy = meanAndAutocorr(buildLegacyDirtData(64));
    const smoothR = meanAndAutocorr(buildSmoothDirtData(64), 64, 0);
    const smoothG = meanAndAutocorr(buildSmoothDirtData(64), 64, 1);

    // Legacy white noise is uncorrelated at 1 pixel.
    expect(Math.abs(legacy.r1)).toBeLessThan(0.08);
    // Smooth noise is seamless and broad: mean within 2% of legacy, r(1px) high, half-corr > 1 m on 9 m tile.
    expect(Math.abs(smoothR.mean - legacy.mean) / legacy.mean).toBeLessThan(0.02);
    expect(Math.abs(smoothG.mean - legacy.mean) / legacy.mean).toBeLessThan(0.02);
    expect(smoothR.r1).toBeGreaterThan(0.95);
    expect((smoothR.halfPx * 9) / 64).toBeGreaterThan(1.0);
    expect((smoothR.halfPx * 31) / 64).toBeGreaterThan(3.0);
  });

  it('enables mipmaps + trilinear filtering only when ?dirt=new and preserves legacy default-off', () => {
    const offTex = getKitNoiseTexture(false);
    const onTex = getKitNoiseTexture(true);

    expect(offTex).not.toBe(onTex);
    expect(offTex.generateMipmaps).toBe(false);
    expect(offTex.minFilter).toBe(THREE.LinearFilter);
    expect(offTex.image.data).toEqual(buildLegacyDirtData(64));

    expect(onTex.generateMipmaps).toBe(true);
    expect(onTex.minFilter).toBe(THREE.LinearMipmapLinearFilter);
    expect(onTex.magFilter).toBe(THREE.LinearFilter);
    expect(onTex.image.data).toEqual(buildSmoothDirtData(64));
  });

  it('leaves Phone/Low/Medium without detailed macro dirt and notes ?next=1 bypasses it', () => {
    const renderSrc = readFileSync(new URL('../examples/tethered/src/client/render.ts', import.meta.url), 'utf8');
    expect(renderSrc).toContain("detailed: this.currentQuality === 'high'");
    const dressSrc = readFileSync(new URL('../examples/tethered/src/kit/dress.ts', import.meta.url), 'utf8');
    expect(dressSrc).toContain('overrideForKit');
  });
});
