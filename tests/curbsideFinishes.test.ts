import { readFileSync } from 'node:fs';
import { describe, it, expect, vi } from 'vitest';
import * as T from 'three/webgpu';
import { CarPartMaterial } from '../src/assets/carShading';
import {
  loadStreetTiles,
  parkSurfaces,
  surfaces,
  applyStreetMaterials,
} from '../examples/curbside-city/streetMaterials';
import { compileNodeMaterial } from './fixtures/nodeShaders';

describe('Street Detail finishes', () => {
  it('ships one bounded set per tier, with an up-to-date Blender manifest', () => {
    const dir = 'examples/public/assets/curbside/materials/';
    const { files } = JSON.parse(readFileSync(dir + 'manifest.json', 'utf8'));
    for (const side of [512, 1024]) {
      let total = 0;
      for (const key of surfaces) {
        const file = key + '-' + side + '.webp';
        const data = readFileSync(dir + file);
        expect(data.toString('ascii', 8, 12)).toBe('WEBP');
        expect(data.byteLength).toBe(files[file].bytes);
        expect(files[file].luminance).toBeGreaterThan(0.05);
        total += data.byteLength;
      }
      expect(total).toBeLessThan((side === 512 ? 300 : 1024) * 1024);
    }
  });

  it('keeps the park pair within a separate transfer budget on both tiers', () => {
    const dir = 'examples/public/assets/curbside/materials/';
    const { files } = JSON.parse(readFileSync(dir + 'manifest.json', 'utf8'));
    for (const side of [512, 1024]) {
      let total = 0;
      for (const name of parkSurfaces) {
        const key = name + '-' + side + '.webp';
        const data = readFileSync(dir + key);
        expect(data.toString('ascii', 8, 12)).toBe('WEBP');
        expect(files[key].bytes).toBe(data.byteLength);
        total += data.byteLength;
      }
      expect(total).toBeLessThan((side === 512 ? 150 : 640) * 1024);
    }
  });

  it('retains the original for an unavailable map and releases the other maps', async () => {
    const loader = new T.TextureLoader();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(loader, 'loadAsync').mockImplementation(async (url) => {
      expect(url).toContain('-512.webp?v=v');
      if (url.includes('brick')) throw new Error('missing brick');
      return new T.Texture();
    });
    try {
      const { tiles, dispose } = await loadStreetTiles('/assets/', 512, 'v', loader);
      expect(tiles.brick).toBeUndefined();
      expect(warn).toHaveBeenCalledOnce();
      expect(Object.values(tiles)).toHaveLength(3);
      const spy = vi.fn();
      for (const t of Object.values(tiles)) {
        expect(t.wrapS).toBe(T.RepeatWrapping);
        expect(t.colorSpace).toBe(T.SRGBColorSpace);
        t.addEventListener('dispose', spy);
      }
      dispose();
      expect(spy).toHaveBeenCalledTimes(3);
    } finally {
      warn.mockRestore();
    }
  });

  it('compiles the finish layers on both backends and applies shared finishes only once', () => {
    const scene = new T.Scene();
    const camera = new T.PerspectiveCamera();
    const maps = Object.fromEntries(surfaces.map((k) => [k, new T.Texture()]));
    for (const name of [
      'curbside-paving-streets',
      'curbside-paving-walks',
      'fe-city-brick-pbr-ao',
      'fe-city-glass-pbr-ao',
      'street-enamel',
      'fe-single-car-dec',
    ]) {
      const m = name.startsWith('fe-single') ? new CarPartMaterial() : new T.MeshStandardNodeMaterial();
      m.name = name;
      if (name.startsWith('fe-city')) m.roughnessMap = new T.Texture();
      const geo = new T.BoxGeometry();
      geo.setAttribute('aPartKind', new T.Float32BufferAttribute(new Float32Array(24), 1));
      scene.add(new T.Mesh(geo, m), new T.Mesh(geo, m));
    }
    expect(applyStreetMaterials(scene, maps)).toEqual({
      paving: 2,
      masonry: 1,
      glazing: 1,
      alloy: 1,
      vehicles: 1,
    });
    for (const mesh of scene.children.filter((_, i) => i % 2 === 0)) {
      for (const lang of ['glsl', 'wgsl'] as const)
        expect(compileNodeMaterial(mesh, scene, camera, lang).fragment).toBeTruthy();
    }
  });
});
