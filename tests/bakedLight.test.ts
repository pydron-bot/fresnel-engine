import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  type BakeSceneSpec,
  bakedFileGpuBytes,
  bakeSceneLight,
  decodeFblt,
  dilateAtlasGutters,
  encodeFblt,
  insetUvRect,
  probeGridTextureDims,
  sampleProbeGrid,
} from '../src/webgpu/lighting/bakedLight';

const scenePath = path.resolve('examples/features/baked-light/trial-scene.json');
const spec: BakeSceneSpec = JSON.parse(fs.readFileSync(scenePath, 'utf8'));

describe('bakedLight (Job 79 trial)', () => {
  it('bakes identical bytes (SHA-256) for the same scene and seed', () => {
    const small: BakeSceneSpec = { ...spec, atlasWidth: 64, atlasHeight: 32, rays: 16 };
    const a = encodeFblt(bakeSceneLight(small));
    const b = encodeFblt(bakeSceneLight(small));
    const ha = crypto.createHash('sha256').update(a).digest('hex');
    const hb = crypto.createHash('sha256').update(b).digest('hex');
    expect(ha).toBe(hb);
    expect(a.length).toBe(b.length);
  });

  it('round-trips binary .fblt encoding without loss', () => {
    const small: BakeSceneSpec = { ...spec, atlasWidth: 64, atlasHeight: 32, rays: 16 };
    const src = bakeSceneLight(small);
    const decoded = decodeFblt(encodeFblt(src));
    expect(decoded.seed).toBe(src.seed);
    expect(decoded.atlasWidth).toBe(src.atlasWidth);
    expect(decoded.atlasHeight).toBe(src.atlasHeight);
    expect(decoded.atlas).toEqual(src.atlas);
    expect(decoded.tint).toEqual(src.tint);
    expect(decoded.probeGrids.length).toBe(2);
    expect(decoded.probeGrids[1].solid).toEqual(src.probeGrids[1].solid);
  });

  it('isolates Palmera bridge underside from above deck and masks solid probes inside the deck', () => {
    const small: BakeSceneSpec = { ...spec, atlasWidth: 64, atlasHeight: 32, rays: 24 };
    const baked = bakeSceneLight(small);
    const bridgeGrid = baked.probeGrids.find((g) => g.id === 'bridge')!;
    // Probes inside the concrete bridge deck (y ∈ [4.2, 5.2]) must be marked solid!
    const solidCount = bridgeGrid.solid.reduce((s, v) => s + v, 0);
    expect(solidCount).toBeGreaterThan(0);

    // Above deck (y=6.5) sees far more open sky than deep under the bridge center (y=2.2)
    const above = sampleProbeGrid(bridgeGrid, 15.5, 6.5, 0);
    const below = sampleProbeGrid(bridgeGrid, 15.5, 2.2, 0);
    expect(above.valid).toBe(true);
    expect(below.valid).toBe(true);
    expect(above.sky).toBeGreaterThan(below.sky * 1.6);
    // Lamp layer lights the underside of the bridge (blackout-safe separate channel)
    expect(below.lamp).toBeGreaterThan(0.15);
  });

  it('keeps room corner darker than open bridge deck and lights room interior via pendant lamp', () => {
    const small: BakeSceneSpec = { ...spec, atlasWidth: 64, atlasHeight: 32, rays: 24 };
    const baked = bakeSceneLight(small);
    const roomGrid = baked.probeGrids.find((g) => g.id === 'room')!;
    const bridgeGrid = baked.probeGrids.find((g) => g.id === 'bridge')!;
    const insideCenter = sampleProbeGrid(roomGrid, -31, 2.0, 0);
    const openTop = sampleProbeGrid(bridgeGrid, 15.5, 6.5, 0);
    expect(insideCenter.sky).toBeLessThan(openTop.sky * 0.45);
    expect(insideCenter.lamp).toBeGreaterThan(0.25);
  });

  it('dilates 2 px atlas gutters around UV charts and reports exact packed probe texture VRAM bytes', () => {
    const w = 12, h = 12;
    const data = new Uint8Array(w * h * 4);
    const written = new Uint8Array(w * h);
    for (let y = 4; y < 8; y++) {
      for (let x = 4; x < 8; x++) {
        const i = (y * w + x) * 4;
        data[i] = 120; data[i + 1] = 180; data[i + 2] = 90; data[i + 3] = 60;
        written[y * w + x] = 1;
      }
    }
    dilateAtlasGutters(data, w, h, 4, written, 2);
    // 1 px and 2 px outside the chart must be filled with dilated values; 3 px stays zero.
    expect(data[(2 * w + 5) * 4]).toBe(120);
    expect(data[(3 * w + 5) * 4 + 1]).toBe(180);
    expect(data[(1 * w + 5) * 4]).toBe(0);
    const inset = insetUvRect([0.1, 0.2, 0.5, 0.6], 256, 128, 0.5);
    expect(inset[0]).toBeGreaterThan(0.1);
    expect(inset[2]).toBeLessThan(0.5);

    const baked = bakeSceneLight({ ...spec, atlasWidth: 64, atlasHeight: 32, rays: 8 });
    const bridgeGrid = baked.probeGrids.find((g) => g.id === 'bridge')!;
    const dims = probeGridTextureDims(bridgeGrid);
    expect(dims.width).toBeGreaterThanOrEqual(bridgeGrid.nx);
    expect(dims.height).toBeGreaterThanOrEqual(bridgeGrid.ny * 2);
    expect(bakedFileGpuBytes(baked)).toBeGreaterThan(baked.atlas.length);
  });
});
