import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  DEEP_SURFACE_PRESETS,
  generateHeightMap,
  raymarchHeightField,
  type DeepSurfaceKind,
} from '../src/experimental/deepSurfaces';

const KINDS: DeepSurfaceKind[] = ['brick', 'cobbles', 'bark', 'roof_tiles', 'gravel', 'carved_stone'];

describe('src/experimental/deepSurfaces (Job 155: surfaces with real depth)', () => {
  it('keeps heights.ts pure TypeScript (zero Three.js / DOM)', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/experimental/deepSurfaces/heights.ts'), 'utf8');
    expect(src).not.toMatch(/from\s+['"]three/);
    expect(src).not.toMatch(/\b(document|window|HTMLElement)\b/);
  });

  it('generates tileable height, albedo & normal buffers for all 6 surface kinds with strong relief', () => {
    for (const k of KINDS) {
      const m = generateHeightMap(k, 64);
      expect(m.height.length).toBe(64 * 64);
      expect(m.albedo.length).toBe(64 * 64 * 4);
      expect(m.normal.length).toBe(64 * 64 * 4);
      let minH = 255, maxH = 0;
      for (const h of m.height) { if (h < minH) minH = h; if (h > maxH) maxH = h; }
      expect(maxH - minH).toBeGreaterThan(100);
    }
  });

  it('offsets UVs steeply along grazing view rays and flags silhouette edge clips cleanly', () => {
    const brick = generateHeightMap('brick', 64);
    const straight = raymarchHeightField(brick, 0.5, 0.5, [0, 0, 1], DEEP_SURFACE_PRESETS.brick.depthScale, 12, false);
    const grazed = raymarchHeightField(brick, 0.5, 0.5, [0.85, 0.0, 0.35], DEEP_SURFACE_PRESETS.brick.depthScale, 12, false);
    const edgeClip = raymarchHeightField(brick, 0.99, 0.5, [-0.9, 0.0, 0.25], 0.12, 12, true);
    expect(Math.abs(grazed.u - 0.5)).toBeGreaterThan(Math.abs(straight.u - 0.5));
    expect(edgeClip.clipped).toBe(true);
  });
});
