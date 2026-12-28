import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { FURNISHING_KINDS, buildFurnishing } from '../src/experimental/furnishings';
import { getMaterialRecipe } from '../src/experimental/materialsShelf/recipes';

describe('src/experimental/furnishings (Job 166: rule-based diner & motel furnishings)', () => {
  it('contains zero Three.js or DOM imports across all furnishing modules', () => {
    for (const f of ['types.ts', 'geo.ts', 'diner.ts', 'motel.ts', 'index.ts']) {
      const src = readFileSync(resolve(process.cwd(), 'src/experimental/furnishings', f), 'utf8');
      expect(src, f).not.toMatch(/from\s+['"]three/);
      expect(src, f).not.toMatch(/\b(document|window|HTMLElement)\b/);
    }
  });

  it('builds all 15 diner & motel furnishings deterministically across 3 seeds with valid shelf recipes', () => {
    expect(FURNISHING_KINDS).toHaveLength(15);
    for (const kind of FURNISHING_KINDS) {
      const a = buildFurnishing({ kind, seed: 11, lod: 'close' });
      const b = buildFurnishing({ kind, seed: 11, lod: 'close' });
      const c = buildFurnishing({ kind, seed: 29, lod: 'close' });
      const d = buildFurnishing({ kind, seed: 53, lod: 'close' });
      expect(a.totalTriangles).toBe(b.totalTriangles);
      expect(a.totalTriangles).toBeGreaterThan(100);
      expect(a.weightKg).toBeGreaterThan(0);
      expect(a.lodTriangles[0]).toBeGreaterThanOrEqual(a.lodTriangles[1]);
      expect(a.lodTriangles[1]).toBeGreaterThanOrEqual(a.lodTriangles[2]);
      expect(a.anchors.length).toBeGreaterThan(0);
      // Every emitted part must reference a genuine materialsShelf recipe!
      for (const p of [...a.parts, ...c.parts, ...d.parts]) {
        expect(() => getMaterialRecipe(p.recipeId)).not.toThrow();
        expect(p.arrays.positions.length).toBeGreaterThan(0);
        expect(p.arrays.normals.length).toBe(p.arrays.positions.length);
        expect(p.arrays.indices.length).toBe(p.arrays.triangleCount * 3);
      }
    }
  });
});
