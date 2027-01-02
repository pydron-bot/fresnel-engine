import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { VirtualLocalShadowAtlas, getAtlasConfig, overlapsMoved, type ShadowedLightDesc } from '../src/experimental/manyShadows';

const makeStreet = (n: number): ShadowedLightDesc[] =>
  Array.from({ length: n }, (_, i) => ({
    id: i + 1,
    kind: i < 6 ? 'spot' : 'point',
    position: [(i % 2 ? -6 : 6), i < 6 ? 0.8 : 7.5, -40 + i * 2.5],
    direction: i < 6 ? [0, -0.1, 1] : [0, -1, 0],
    color: i < 6 ? [1, 0.95, 0.85] : [1, 0.65, 0.3],
    intensity: i < 6 ? 3.2 : 1.8,
    range: 18,
    angleRad: i < 6 ? 0.45 : 1.1,
    isMoving: i < 2,
  }));

describe('src/experimental/manyShadows (Job 153: cached paged local shadow atlas)', () => {
  it('keeps atlas.ts pure TypeScript (zero Three.js / DOM)', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/experimental/manyShadows/atlas.ts'), 'utf8');
    expect(src).not.toMatch(/from\s+['"]three/);
    expect(src).not.toMatch(/\b(document|window|HTMLElement)\b/);
  });

  it('allocates up to 50+ shadowed lights on High and caches static tiles to 0 redraws when nothing moves', () => {
    const atlas = new VirtualLocalShadowAtlas('high');
    const staticLamps = makeStreet(50).map((l) => ({ ...l, isMoving: false }));
    let bakedTotal = 0;
    for (let f = 0; f < 30; f++) {
      const r = atlas.planFrame(staticLamps, [0, 3, 20], []);
      expect(r.toBake.length).toBeLessThanOrEqual(2);
      bakedTotal += r.toBake.length;
      if (f === 29) {
        expect(r.selected.length).toBe(50);
        expect(r.toBake.length).toBe(0); // steady-state = 0 redraws!
        expect(r.tilesCached).toBe(50);
      }
    }
    expect(bakedTotal).toBe(50);
  });

  it('re-bakes ONLY moving headlights and lights overlapping a moving car bounding sphere', () => {
    const atlas = new VirtualLocalShadowAtlas('high');
    const lights = makeStreet(50);
    for (let f = 0; f < 40; f++) atlas.planFrame(lights, [0, 3, 20], []);
    const steady = atlas.planFrame(lights, [0, 3, 20], [{ cx: 0, cy: 1, cz: -40, radius: 2.5 }]);
    expect(steady.toBake.length).toBe(2);
    expect(steady.tilesCached).toBeGreaterThan(30);
  });

  it('caps Phone tier to the 4 highest-priority lights and keeps Phone tiles <= High tiles', () => {
    const phoneCfg = getAtlasConfig('phone');
    const highCfg = getAtlasConfig('high');
    expect(phoneCfg.tilePx).toBeLessThanOrEqual(highCfg.tilePx);
    expect(phoneCfg.tilePx).toBe(128);
    expect(phoneCfg.atlasPx).toBe(256);

    const atlas = new VirtualLocalShadowAtlas('phone');
    const lights = makeStreet(50);
    const res = atlas.planFrame(lights, [0, 2, -36], []);
    expect(res.selected.length).toBe(4);
    expect(res.toBake.length).toBeLessThanOrEqual(1);
  });

  it('uses exact spot-cone overlap so cars outside a narrow cone do not dirty static lamp tiles', () => {
    const lamp: ShadowedLightDesc = {
      id: 99,
      kind: 'spot',
      position: [0, 7.25, 0],
      direction: [0, -1, 0],
      color: [1, 0.7, 0.3],
      intensity: 4,
      range: 21,
      angleRad: 0.45,
      isMoving: false,
    };
    // Car at (14, 1, 0) is inside the 21 + 2.5 = 23.5 m sphere, yet well outside the 0.45 rad downward cone (~3 m radius at y=1).
    expect(overlapsMoved(lamp, [{ cx: 14, cy: 1, cz: 0, radius: 2.5 }])).toBe(false);
    // Car at (2, 1, 0) is directly inside the cone.
    expect(overlapsMoved(lamp, [{ cx: 2, cy: 1, cz: 0, radius: 2.5 }])).toBe(true);
    // Car behind the lamp apex is rejected.
    expect(overlapsMoved(lamp, [{ cx: 0, cy: 12, cz: 0, radius: 2.5 }])).toBe(false);

    const rSrc = readFileSync(resolve(process.cwd(), 'src/experimental/manyShadows/renderer.ts'), 'utf8');
    expect(rSrc).toMatch(/if\s*\(\s*showAtlas\s*\)\s*\{[\s\S]*tileStateTex\.needsUpdate\s*=\s*true/);
  });
});
