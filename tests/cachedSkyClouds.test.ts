import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildStripRanges,
  DEFAULT_CACHED_SKY_OPTIONS,
  fractionOfRowsBelowDeg,
  skyElevationFromV,
  skyVFromElevation,
} from '../src/webgpu/sky/cachedSkyClouds';
import { copyCloudUniforms, createCloudUniforms } from '../src/webgpu/sky/clouds';
import { CloudSheet } from '../src/webgpu/sky/cloudSheet';

describe('CachedSkyClouds math & isolation', () => {
  it('inverts the rational elevation warp exactly across [0°, 90°]', () => {
    const k = DEFAULT_CACHED_SKY_OPTIONS.warpK;
    for (let deg = 0; deg <= 90; deg += 2.5) {
      const el = (deg * Math.PI) / 180;
      const v = skyVFromElevation(el, k);
      const back = skyElevationFromV(v, k);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
      expect(back).toBeCloseTo(el, 6);
    }
    expect(skyElevationFromV(0, k)).toBe(0);
    expect(skyElevationFromV(1, k)).toBeCloseTo(Math.PI / 2, 6);
  });

  it('allocates more than 60% of panorama rows to the lowest 25° of sky', () => {
    const share = fractionOfRowsBelowDeg(25, DEFAULT_CACHED_SKY_OPTIONS.warpK);
    expect(share).toBeGreaterThan(0.6);
    expect(share).toBeLessThan(0.8);
  });

  it('partitions rows contiguously with zero gaps or overlaps and weights horizon strips narrower', () => {
    for (const balanced of [false, true]) {
      const ranges = buildStripRanges(256, 24, balanced, DEFAULT_CACHED_SKY_OPTIONS.warpK);
      expect(ranges.length).toBe(24);
      let cursor = 0;
      for (const r of ranges) {
        expect(r.y0).toBe(cursor);
        expect(r.rows).toBeGreaterThanOrEqual(1);
        cursor += r.rows;
      }
      expect(cursor).toBe(256);
      if (balanced) {
        expect(ranges[0].rows).toBeLessThan(ranges[ranges.length - 1].rows);
      }
    }
  });

  it('keeps cachedSkyClouds out of the shared WebGPU barrel and CloudSheet', () => {
    const webgpuIndex = readFileSync(resolve('src/webgpu/index.ts'), 'utf8');
    const cloudSheet = readFileSync(resolve('src/webgpu/sky/cloudSheet.ts'), 'utf8');
    expect(webgpuIndex).not.toContain('cachedSkyClouds');
    expect(cloudSheet).not.toContain('cachedSkyClouds');
    expect(cloudSheet).not.toContain("from './clouds'");
  });

  it('copies every CloudUniforms field without aliasing mutable objects', () => {
    const src = createCloudUniforms();
    const dst = createCloudUniforms();
    src.time.value = 123.4;
    src.coverage.value = 0.77;
    src.sunDir.value.set(0.3, 0.8, -0.5);
    src.sunCol.value.setRGB(1.2, 0.6, 0.3);
    src.lightning.value.set(100, 2000, -300, 0.9);
    src.coverageBias.value.set(0.11, -0.22);
    copyCloudUniforms(dst, src);
    expect(dst.time.value).toBe(123.4);
    expect(dst.coverage.value).toBe(0.77);
    expect(dst.sunDir.value.toArray()).toEqual(src.sunDir.value.toArray());
    expect(dst.sunCol.value.toArray()).toEqual(src.sunCol.value.toArray());
    expect(dst.lightning.value.toArray()).toEqual(src.lightning.value.toArray());
    expect(dst.coverageBias.value.toArray()).toEqual(src.coverageBias.value.toArray());
    // Mutating src after copy must not mutate dst snapshot.
    src.sunDir.value.set(-1, 0, 0);
    src.lightning.value.set(0, 0, 0, 0);
    expect(dst.sunDir.value.x).toBeCloseTo(0.3);
    expect(dst.lightning.value.w).toBeCloseTo(0.9);
  });

  it('constructs CloudSheet in both default and rich modes without affecting default', () => {
    const basic = new CloudSheet({ coverage: 0.5 });
    const rich = new CloudSheet({ coverage: 0.5, shading: 'rich' });
    expect(basic.shading).toBe('default');
    expect(rich.shading).toBe('rich');
    expect(basic.mesh.name).toBe('cloud-sheet');
    expect(rich.mesh.name).toBe('cloud-sheet-rich');
    basic.dispose();
    rich.dispose();
  });
});
