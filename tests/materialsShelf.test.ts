import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  HERO_TWELVE_IDS,
  MATERIAL_FAMILIES,
  MATERIAL_RECIPES,
  getMaterialRecipe,
  listMaterialRecipes,
  shelfFamilyProgramKey,
} from '../src/experimental/materialsShelf';

describe('materialsShelf recipes', () => {
  it('contains 44 unique recipes covering all 8 families', () => {
    expect(MATERIAL_RECIPES).toHaveLength(44);
    const ids = new Set(MATERIAL_RECIPES.map((r) => r.id));
    expect(ids.size).toBe(44);
    for (const fam of MATERIAL_FAMILIES) {
      expect(listMaterialRecipes(fam).length).toBeGreaterThanOrEqual(4);
    }
    expect(MATERIAL_FAMILIES).toHaveLength(8);
  });

  it('has 12 hero recipes covering at least 5 families', () => {
    expect(HERO_TWELVE_IDS).toHaveLength(12);
    const heroIds = new Set(HERO_TWELVE_IDS);
    expect(heroIds.size).toBe(12);
    const fams = new Set(HERO_TWELVE_IDS.map((id) => getMaterialRecipe(id).family));
    expect(fams.size).toBeGreaterThanOrEqual(5);
  });

  it('keeps physical ranges valid and metric sizes positive', () => {
    for (const r of MATERIAL_RECIPES) {
      expect(r.tileMeters).toBeGreaterThan(0);
      expect(r.patternScale).toBeGreaterThan(0);
      expect(r.roughness).toBeGreaterThanOrEqual(0);
      expect(r.roughness).toBeLessThanOrEqual(1);
      expect(r.metalness).toBeGreaterThanOrEqual(0);
      expect(r.metalness).toBeLessThanOrEqual(1);
      expect(r.clearcoat).toBeGreaterThanOrEqual(0);
      expect(r.clearcoat).toBeLessThanOrEqual(1);
      expect(r.ior).toBeGreaterThanOrEqual(1);
      expect(r.sssMm).toHaveLength(3);
      for (const c of r.sssMm) expect(c).toBeGreaterThanOrEqual(0);
    }
  });

  it('maps all 44 recipes to at most 8 family shader keys', () => {
    const keys = new Set(MATERIAL_RECIPES.map((r) => shelfFamilyProgramKey(r.family, false)));
    expect(keys.size).toBe(8);
  });

  it('keeps recipes.ts completely free of Three.js and DOM imports', () => {
    const src = readFileSync(resolve('src/experimental/materialsShelf/recipes.ts'), 'utf8');
    expect(src).not.toMatch(/from\s+['"]three/);
    expect(src).not.toMatch(/\b(document|window|HTMLCanvasElement)\b/);
  });
});
