import { expect, it } from 'vitest';
import { DesignedTree } from '../src/experimental/trees/grow';
import { inSteps } from '../src/core/steps';

it('matches all geometry bytes between stepped and direct builds and varies with seed', async () => {
  const a = DesignedTree.build({ seed: 0 });
  let rests = 0;
  const b = await inSteps(DesignedTree.steps({ seed: 0 }), () => {
    rests++;
  });
  expect(rests).toBeGreaterThan(5);
  expect(a.shape.limbs).toEqual(b.shape.limbs);
  for (const [i, g] of a.lod.entries()) {
    for (const k in g.attributes)
      expect(
        Buffer.from(g.attributes[k].array.buffer).equals(Buffer.from(b.lod[i].attributes[k].array.buffer)),
      ).toBe(true);
    expect(g.index!.array).toEqual(b.lod[i].index!.array);
  }
  const c = DesignedTree.build({ seed: 1 });
  expect(c.shape.limbs[0]).not.toEqual(a.shape.limbs[0]);
  for (const t of [a, b, c]) t.dispose();
});
it('bounds every editor parameter including hostile documents', () => {
  for (const [key, [lo, hi]] of Object.entries(DesignedTree.limits))
    for (const value of [lo - 0.01, hi + 0.01, NaN, Infinity, null, '1'])
      expect(() => DesignedTree.build({ [key]: value })).toThrow();
  expect(() => DesignedTree.recipe({ seed: 0.2 })).toThrow();
  expect(() => DesignedTree.recipe({ preset: 'constructor' as never })).toThrow();
  expect(() => DesignedTree.build({}, 'low' as never)).toThrow();
});
it('keeps all presets finite and below the triangle cap at each tier', () => {
  expect(DesignedTree.presets).toHaveLength(16);
  for (const tier of ['phone', 'high'] as const)
    for (const preset of DesignedTree.presets) {
      const t = DesignedTree.build({ preset, leaves: 2, twist: 0.6, droop: 0.45, age: 0.15, spread: 2 }, tier);
      const cap = tier === 'phone' ? [1400, 480, 156] : [6400, 1800, 500];
      for (const [i, g] of t.lod.entries()) {
        expect(t.triangles[i]).toBeLessThanOrEqual(cap[i]);
        expect(t.triangles[i]).toBeGreaterThan(0);
        if (i) expect(t.triangles[i]).toBeLessThan(t.triangles[i - 1]);
        for (const a of Object.values(g.attributes)) expect(a.array.every(Number.isFinite), preset).toBe(true);
        expect(g.index!.array.every((v) => v < g.attributes.position.count)).toBe(true);
      }
      expect(t.shape.limbs.length).toBeLessThan(400);
      expect(t.shape.sprigs.length).toBeLessThan(10000);
      t.dispose();
    }
});
it('keeps wood independent of thinning and grows along a trellis', () => {
  const a = DesignedTree.build({ preset: 'trellis', leaves: 0 }),
    b = DesignedTree.build({ preset: 'trellis' });
  expect(a.shape.limbs).toEqual(b.shape.limbs);
  expect(a.shape.sprigs).toHaveLength(0);
  expect(a.shape.limbs.filter((l) => l.order === 0)).toHaveLength(16);
  a.dispose();
  b.dispose();
});
