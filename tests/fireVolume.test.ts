import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  FIRE_VOLUME_DEFAULT_BUDGET,
  FireVolume,
  fireRainResponse,
  fireVoxelScale,
  selectVolumetricFires,
} from '../src/experimental/fireVolume';

import { sliceSize } from '../src/experimental/fireVolume/engine/VolumeSlices';
import { sceneVolumeWgsl } from '../src/experimental/fireVolume/engine/shaders/sceneVolume';
import { smokeStrain } from '../src/experimental/fireVolume/library/FireSimulation';

const root = resolve(import.meta.dirname, '..');
const fvRoot = join(root, 'src/experimental/fireVolume');

function walkTs(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkTs(full));
    else if (entry.name.endsWith('.ts')) out.push(full);
  }
  return out;
}

describe('FireVolume budget and rain helpers', () => {
  it('assigns only the nearest maxVolumetric fires and applies hysteresis', () => {
    const candidates = [
      { handle: 0, x: 0, y: 0, z: 3, intensity: 1, wasVolumetric: false },
      { handle: 1, x: 0, y: 0, z: 12, intensity: 1, wasVolumetric: true },
      { handle: 2, x: 0, y: 0, z: 10.5, intensity: 1, wasVolumetric: false },
      { handle: 3, x: 0, y: 0, z: 30, intensity: 1, wasVolumetric: false },
      { handle: 4, x: 0, y: 0, z: 1, intensity: 0, wasVolumetric: false },
    ];
    // Handle 1 has 2.5 m hysteresis (12 - 2.5 = 9.5 < 10.5), so it keeps its slot over 2.
    const chosen = selectVolumetricFires(candidates, [0, 0, 0], 2, 2.5);
    expect([...chosen].sort()).toEqual([0, 1]);

    // Without hysteresis, handle 2 wins over handle 1.
    const noHyst = selectVolumetricFires(candidates, [0, 0, 0], 2, 0);
    expect([...noHyst].sort()).toEqual([0, 2]);
  });

  it('leaves out what is beyond the reach, and lets one that burns go a little further', () => {
    const far = (z: number, wasVolumetric: boolean) => selectVolumetricFires([{ handle: 0, x: 0, y: 0, z, intensity: 1, wasVolumetric }], [0, 0, 0], 1, 2.5, 40).size;
    expect([far(39, false), far(41, false), far(47, true), far(49, true)]).toEqual([1, 0, 1, 0]);
  });

  it('makes the voxels larger with the distance, so that they stay about as large on the screen', () => {
    expect([5, 17, 20, 40].map(fireVoxelScale)).toEqual([1, 1, 1.5, 2.25]);
    for (let d = 18; d < 60; d++) expect((d / fireVoxelScale(d)) / 8).toBeGreaterThan(1); // Never coarser than the finest seen from 8 m.
  });

  it('feels the voxel ceiling before it is reached', () => {
    expect([0, 0.7, 0.95, 1, 2].map(smokeStrain)).toEqual([0, 0, 1, 1, 1]);
    expect(smokeStrain(0.82)).toBeGreaterThan(0.3);
  });

  it('makes the slices as large as the fire on the screen, and not anew for every pixel', () => {
    const half: [number, number] = [960, 540];
    expect(sliceSize(40, 60, half)).toEqual([64, 64]);
    expect(sliceSize(900, 500, half)).toEqual([960, 512]);
    expect(sliceSize(960, 540, half)).toEqual([960, 540]);
    let made = 0, now: [number, number] | undefined;
    for (let i = 0; i < 200; i++) {
      const next = sliceSize(190 + (i % 7), 190 - (i % 5), half, now);
      if (next[0] !== now?.[0] || next[1] !== now[1]) made++;
      expect(next[0]).toBeGreaterThanOrEqual(190 + (i % 7));
      now = next;
    }
    expect(made).toBeLessThanOrEqual(2);
    expect(sliceSize(40, 40, half, [960, 540])).toEqual([64, 64]);
    expect(sliceSize(300, 300, [400, 300], [960, 540])).toEqual([384, 300]); // The picture became smaller.
  });

  it('returns an empty set when volumetric slots are zero or no fire burns', () => {
    expect(selectVolumetricFires([], [0, 0, 0], 3).size).toBe(0);
    expect(
      selectVolumetricFires([{ handle: 0, x: 0, y: 0, z: 1, intensity: 1, wasVolumetric: false }], [0, 0, 0], 0).size,
    ).toBe(0);
  });

  it('attenuates flames/heat and increases steam smoothly under rain', () => {
    const dry = fireRainResponse(0);
    const wet = fireRainResponse(1);
    expect(dry.flameMul).toBe(1);
    expect(dry.steamBlend).toBe(0);
    expect(wet.flameMul).toBeLessThan(dry.flameMul);
    expect(wet.heatMul).toBeLessThan(dry.heatMul);
    expect(wet.smokeMul).toBeGreaterThan(dry.smokeMul);
    expect(wet.steamBlend).toBeGreaterThan(0.5);
  });

  it('defines a positive shared voxel budget', () => {
    expect(FIRE_VOLUME_DEFAULT_BUDGET.maxVoxels).toBeGreaterThan(0);
    expect(FIRE_VOLUME_DEFAULT_BUDGET.maxVolumetricFires).toBeGreaterThanOrEqual(1);
    expect(FIRE_VOLUME_DEFAULT_BUDGET.voxelSize).toBeGreaterThan(0);
  });

  it('returns null cleanly when WebGPU is unavailable', async () => {
    const fakeRenderer = { backend: { isWebGPUBackend: false } } as never;
    expect(FireVolume.isSupported(fakeRenderer)).toBe(false);
    expect(await FireVolume.create({ renderer: fakeRenderer })).toBeNull();
  });
});

describe('FireVolume port hygiene & MIT attribution', () => {
  it('omits GpuProfiler, createCommandEncoder patching, ?raw, and import.meta.glob', () => {
    expect(existsSync(join(fvRoot, 'engine/GpuProfiler.ts'))).toBe(false);
    const files = walkTs(fvRoot);
    expect(files.length).toBeGreaterThan(20);
    for (const file of files) {
      const code = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
      expect(code, file).not.toMatch(/device\.createCommandEncoder\s*=/);
      expect(code, file).not.toContain('GpuProfiler');
      expect(code, file).not.toContain('?raw');
      expect(code, file).not.toContain('import.meta.glob');
    }
  });

  it('carries MIT attribution headers on adapted files and full text in ASSETS_CREDITS.md', () => {
    const credits = readFileSync(join(root, 'ASSETS_CREDITS.md'), 'utf8');
    expect(credits).toContain('threejs-fire-pro');
    expect(credits).toContain('Copyright (c) 2026 Daniel Greenheck');
    expect(credits).toContain('Permission is hereby granted, free of charge');
    for (const file of walkTs(fvRoot)) {
      if (file.endsWith('gpuTypes.ts') || file.endsWith('fireVolume.ts') || file.endsWith('index.ts')) continue;
      const text = readFileSync(file, 'utf8');
      expect(text, file).toContain('Copyright (c) 2026 Daniel Greenheck');
    }
  });

  it('keeps f32 fallback shaders free of f16 syntax', () => {
    for (const rel of [
      'engine/shaders/pressureF32.ts',
      'engine/shaders/fluidPressureBuffersF32.ts',
      'engine/shaders/fluidScalarTransport.ts',
    ]) {
      const text = readFileSync(join(fvRoot, rel), 'utf8');
      expect(text, rel).not.toMatch(/enable f16|\bvec[234]h\b|array<f16>|\b0h\b|\b1\.0h\b/);
    }
  });

  it('has no comment among the parameters of the function the material calls: Three.js puts them on one line', () => {
    const signature = sceneVolumeWgsl.slice(sceneVolumeWgsl.indexOf('fn fireProSceneVolume('), sceneVolumeWgsl.indexOf(') -> vec4f {'));
    expect(signature).toContain('sliceArea: vec4f');
    expect(signature).not.toContain('//');
  });

  it('guards velocityCellAverage against approximate-division truncation to 0', () => {
    const sampling = readFileSync(join(fvRoot, 'engine/shaders/fluidSampling.ts'), 'utf8');
    expect(sampling).not.toContain('u32(ratio) / 2u');
    expect(sampling).toContain('max(u32(ratio + 0.5) / 2u, 1u)');
  });
});
