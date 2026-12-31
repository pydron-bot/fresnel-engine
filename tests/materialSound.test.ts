import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  computeModalSpec,
  computeShardSpecs,
  MATERIAL_ACOUSTICS,
  MAX_MATERIAL_VOICES,
  measurePeakHz,
  renderHitToPcm,
} from '../src/experimental/materialSound';
import { getMaterialRecipe } from '../src/experimental/materialsShelf';

describe('src/experimental/materialSound (Job 150: material modal synthesis)', () => {
  it('loads zero audio files, voices, or Three.js in the pure acoustic database', () => {
    const dir = resolve(process.cwd(), 'src/experimental/materialSound');
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.ts')) continue;
      const src = readFileSync(resolve(dir, f), 'utf8');
      expect(src, f).not.toMatch(/from\s+['"]three/);
      expect(src, f).not.toMatch(/\.(wav|mp3|ogg|flac|m4a)\b/i);
      expect(src, f).not.toMatch(/speechSynthesis|decodeAudioData/i);
    }
    expect(MAX_MATERIAL_VOICES).toBe(24);
  });

  it('maps all 12 acoustic profiles to real materialsShelf recipe IDs', () => {
    expect(MATERIAL_ACOUSTICS.length).toBe(12);
    for (const m of MATERIAL_ACOUSTICS) {
      const r = getMaterialRecipe(m.recipeId);
      expect(r.id, m.recipeId).toBe(m.recipeId);
    }
  });

  it('scales pitch accurately by material, size, shape, and half-plank length', () => {
    const smallGlass = computeModalSpec('glass_clear', 'small', 'plate');
    const medGlass = computeModalSpec('glass_clear', 'medium', 'plate');
    const largeSteelDrum = computeModalSpec('steel', 'large', 'drum');
    const wholePlank = computeModalSpec('wood_raw', 'medium', 'bar', 0.35, 1.0);
    const halfPlank = computeModalSpec('wood_raw', 'medium', 'bar', 0.35, 0.5);

    expect(smallGlass.fundamentalHz).toBeGreaterThan(medGlass.fundamentalHz * 2.0);
    expect(smallGlass.fundamentalHz).toBeGreaterThan(largeSteelDrum.fundamentalHz * 6.0);
    expect(halfPlank.fundamentalHz).toBeGreaterThan(wholePlank.fundamentalHz * 1.5);

    // Measure actual rendered PCM peaks (material-aware vs generic "before" thud!)
    const pkSmallGlass = measurePeakHz(renderHitToPcm(smallGlass, 48000, 0.4, true));
    const pkSteelDrum = measurePeakHz(renderHitToPcm(largeSteelDrum, 48000, 0.4, true));
    const pkBeforeGlass = measurePeakHz(renderHitToPcm(smallGlass, 48000, 0.4, false));
    const pkBeforeDrum = measurePeakHz(renderHitToPcm(largeSteelDrum, 48000, 0.4, false));

    expect(pkSmallGlass).toBeGreaterThan(pkSteelDrum * 4.0);
    expect(Math.abs(pkBeforeGlass - pkBeforeDrum)).toBeLessThan(15); // generic thud sounds identical!
  });

  it('creates higher-pitched shard voices when breaking an object', () => {
    const parent = computeModalSpec('glass_clear', 'large', 'plate');
    const shards = computeShardSpecs('glass_clear', 'large', 'plate', 5, 77);
    expect(shards.length).toBe(5);
    for (const sh of shards) {
      expect(sh.fundamentalHz).toBeGreaterThan(parent.fundamentalHz * 1.5);
    }
  });
});
