import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  FIRE_VOLUME_DEFAULT_BUDGET,
  FireVolume,
  fireRainResponse,
  selectVolumetricFires,
} from '../src/experimental/fireVolume';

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

  it('guards velocityCellAverage against approximate-division truncation to 0', () => {
    const sampling = readFileSync(join(fvRoot, 'engine/shaders/fluidSampling.ts'), 'utf8');
    expect(sampling).not.toContain('u32(ratio) / 2u');
    expect(sampling).toContain('max(u32(ratio + 0.5) / 2u, 1u)');
  });
});
