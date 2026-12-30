import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { FURNISHING_KINDS, FURNISHING_LAYOUT_SPECS, buildFurnishing } from '../src/experimental/furnishings';
import { getMaterialRecipe } from '../src/experimental/materialsShelf/recipes';

describe('src/experimental/furnishings (Job 166 + Job 171: 30 rule-based room furnishings)', () => {
  it('contains zero Three.js or DOM imports across all furnishing modules', () => {
    for (const f of ['types.ts', 'geo.ts', 'diner.ts', 'motel.ts', 'fixtures.ts', 'roomsExtra.ts', 'index.ts']) {
      const src = readFileSync(resolve(process.cwd(), 'src/experimental/furnishings', f), 'utf8');
      expect(src, f).not.toMatch(/from\s+['"]three/);
      expect(src, f).not.toMatch(/\b(document|window|HTMLElement)\b/);
    }
  });

  it('builds all 30 furnishings deterministically across 3 seeds with Studio origins (y >= 0), clearances & valid shelf recipes', () => {
    expect(FURNISHING_KINDS).toHaveLength(30);
    for (const kind of FURNISHING_KINDS) {
      const spec = FURNISHING_LAYOUT_SPECS[kind];
      expect(spec, kind).toBeDefined();
      expect(spec.clearanceFrontM).toBeGreaterThanOrEqual(0);

      const a = buildFurnishing({ kind, seed: 11, lod: 'close' });
      const b = buildFurnishing({ kind, seed: 11, lod: 'close' });
      const c = buildFurnishing({ kind, seed: 29, lod: 'close' });
      const d = buildFurnishing({ kind, seed: 53, lod: 'close' });
      expect(a.totalTriangles).toBe(b.totalTriangles);
      expect(a.totalTriangles).toBeGreaterThan(80);
      expect(a.weightKg).toBeGreaterThan(0);
      expect(a.clearanceFrontM).toBe(spec.clearanceFrontM);
      expect(a.wallContact).toBe(spec.wallContact);
      expect(a.lodTriangles[0]).toBeGreaterThanOrEqual(a.lodTriangles[1]);
      expect(a.lodTriangles[1]).toBeGreaterThanOrEqual(a.lodTriangles[2]);
      expect(a.anchors.length).toBeGreaterThan(0);

      // Verify origin rests at y = 0 (allow slight rounding slack from beveled cushions/lathe seams)
      let minY = Infinity;
      for (const p of [...a.parts, ...c.parts, ...d.parts]) {
        expect(() => getMaterialRecipe(p.recipeId)).not.toThrow();
        expect(p.arrays.positions.length).toBeGreaterThan(0);
        expect(p.arrays.normals.length).toBe(p.arrays.positions.length);
        expect(p.arrays.indices.length).toBe(p.arrays.triangleCount * 3);
        for (let i = 1; i < p.arrays.positions.length; i += 3) {
          if (p.arrays.positions[i] < minY) minY = p.arrays.positions[i];
        }
      }
      expect(minY, `${kind} minY`).toBeGreaterThanOrEqual(-0.04);
      expect(minY, `${kind} minY`).toBeLessThanOrEqual(0.08);
    }
  });

  it('gives pie_case distinct crusts/fillings and bath a smooth rounded interior basin', () => {
    const pie = buildFurnishing({ kind: 'pie_case', seed: 11, lod: 'close' });
    const ids = new Set(pie.parts.map((p) => p.id));
    expect(ids.has('crust_gold')).toBe(true);
    expect(ids.has('cherry')).toBe(true);
    expect(ids.has('pumpkin')).toBe(true);
    expect(ids.has('top_fill')).toBe(true);
    expect(ids.has('cream')).toBe(true);

    const bath = buildFurnishing({ kind: 'bath', seed: 11, lod: 'close' });
    const porc = bath.parts.find((p) => p.id === 'porcelain')!;
    expect(porc.arrays.triangleCount).toBeGreaterThan(600);
  });
});
