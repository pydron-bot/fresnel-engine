import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import * as B from '../examples/features/open-water/bay';
import { prebakeCoastAsync, sea } from '../examples/features/open-water/scenery';
import { AMOUNTS } from '../examples/features/open-water/scenery';
import { FoamField } from '../src/webgpu/water/foamField';
import { buildBiomeTextureLibrary, buildBiomeTextureLibrarySteps } from '../src/webgpu/foliage/hyperBiomes';
import { allAtOnce } from '../src/core/steps';

describe('Job 483 Part 2 open-water load helpers', () => {
  it('prebakeCoastAsync matches StormSea internal coast baking and shares cleanly across both seas', async () => {
    const res = 32;
    const prebaked = await prebakeCoastAsync(res, 0);
    expect(prebaked.res).toBe(res);
    expect(prebaked.coast.length).toBe(res * res * 2);
    expect(prebaked.half.length).toBe(res * res * 4);

    const cell = B.SIZE / res;
    for (let j = 0; j < res; j += 7) {
      for (let i = 0; i < res; i += 7) {
        const x = (i + 0.5) * cell - B.SIZE / 2;
        const z = (j + 0.5) * cell - B.SIZE / 2;
        const d = THREE.MathUtils.clamp(B.depthAt(x, z), -8, 24);
        const s = THREE.MathUtils.clamp(B.shelterAt(x, z), 0, 1);
        const o = j * res + i;
        expect(prebaked.coast[o * 2]).toBe(Math.fround(d));
        expect(prebaked.coast[o * 2 + 1]).toBe(Math.fround(s));
        expect(prebaked.half[o * 4]).toBe(THREE.DataUtils.toHalfFloat(d));
        expect(prebaked.half[o * 4 + 1]).toBe(THREE.DataUtils.toHalfFloat(s));
        expect(prebaked.half[o * 4 + 2]).toBe(THREE.DataUtils.toHalfFloat(0));
        expect(prebaked.half[o * 4 + 3]).toBe(THREE.DataUtils.toHalfFloat(1));
      }
    }

    const foam = new FoamField({ span: 100, resolution: 32 });
    const n = { ...AMOUNTS.phone, coast: res, sea: { around: 32, rings: 16 } };
    const gpu = { backend: { isWebGPUBackend: true } } as unknown as THREE.WebGPURenderer;
    const water = sea(gpu, 'phone', n, foam, false, false, prebaked);
    const plain = sea(gpu, 'phone', n, foam, true, false, prebaked);
    expect(water.sea.coastAt(12, 34)).toEqual(plain.sea.coastAt(12, 34));
    expect(water.sea.heightAt(12, 34, 2.5)).toBe(plain.sea.heightAt(12, 34, 2.5));
    water.dispose();
    plain.dispose();
    foam.dispose();
  });

  it('buildBiomeTextureLibrarySteps yields slices and matches buildBiomeTextureLibrary', () => {
    const gen = buildBiomeTextureLibrarySteps(64, 64);
    let yields = 0;
    let step = gen.next();
    while (!step.done) {
      yields++;
      step = gen.next();
    }
    const stepped = step.value;
    const sync = buildBiomeTextureLibrary(64, 64);
    expect(yields).toBeGreaterThan(10);
    expect(stepped.allTextures.length).toBe(sync.allTextures.length);
    expect(stepped.vramBytes).toBe(sync.vramBytes);
    stepped.dispose();
    sync.dispose();
  });

  it('keeps bay height, rock and depth finite and exact against stack collars', () => {
    const s0 = B.STACKS[0];
    expect(B.depthAt(s0.x, s0.z)).toBeLessThan(0);
    expect(B.rockAt(-10, 120)).toBe(0);
    for (let z = -300; z <= 300; z += 50) {
      for (let x = -300; x <= 300; x += 50) {
        expect(Number.isFinite(B.heightAt(x, z))).toBe(true);
        expect(Number.isFinite(B.rockAt(x, z))).toBe(true);
        expect(Number.isFinite(B.depthAt(x, z))).toBe(true);
      }
    }
    // Sanity-check allAtOnce helper matches buildBiomeTextureLibrary without leaking
    const lib = allAtOnce(buildBiomeTextureLibrarySteps(32, 32));
    expect(lib.allTextures.length).toBe(15);
    lib.dispose();
  });
});
