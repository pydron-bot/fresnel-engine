import { describe, expect, it } from 'vitest';
import { sculptCloud, type CloudShape } from '../src/webgpu/sky/sculpt';

const shapes: CloudShape[] = ['cumulus', 'anvil', 'supercell', 'lenticular'];

describe('local volumetric cloud formations', () => {
  it.each(shapes)('%s has a dense core, soft shell and empty border', (shape) => {
    // One seed per layout, sampled at the lowest production resolution.
    const n = 56;
    const masses = [1, 3, 4, 18].map((seed) => {
      const field = sculptCloud(shape, seed, n);
      expect(field).toHaveLength(n ** 3);
      let core = 0,
        shell = 0,
        border = 0;
      expect(field.every((v) => v >= 0 && v <= 1)).toBe(true);
      for (let i = 0; i < field.length; i++) {
        if (field[i] === 0) continue;
        if (field[i] === 1) core++;
        else shell++;
        const x = i % n,
          y = Math.floor(i / n) % n,
          z = Math.floor(i / (n * n));
        if (Math.min(x, y, z) < 2 || Math.max(x, y, z) >= n - 2) border++;
      }
      expect(border).toBe(0);
      const mass = field.reduce((a, b) => a + b, 0);
      expect(core).toBeGreaterThan(mass * 0.05);
      expect(shell).toBeGreaterThan(n ** 3 * 0.01);
      return mass;
    });
    // Changing the seed should affect the bulk composition in addition to edge detail.
    expect(Math.max(...masses)).toBeGreaterThan(1.25 * Math.min(...masses));
  });

  it.each(shapes)('%s preserves the composition across quality tiers and changes with seed', (shape) => {
    const n = 24,
      m = 3 * n;
    const low = sculptCloud(shape, 123, n);
    const high = sculptCloud(shape, 123, m);
    const changed = sculptCloud(shape, 124, n);
    // Every third texel in the finer grid shares a centre with the coarse grid.
    let error = 0,
      difference = 0;
    for (let z = 1; z < n - 1; z++)
      for (let y = 1; y < n - 1; y++)
        for (let x = 1; x < n - 1; x++) {
          const i = x + n * (y + n * z),
            j = 3 * x + 1 + m * (3 * y + 1 + m * (3 * z + 1));
          error = Math.max(error, Math.abs(low[i] - high[j]));
          difference += Math.abs(low[i] - changed[i]);
        }
    expect(error).toBeLessThan(0.00001);
    expect(difference).toBeGreaterThan(n ** 3 * 0.005);
  });

  it('rejects invalid dimensions before allocation', () => {
    for (const size of [0, 1.5, 256 + 1, NaN]) expect(() => sculptCloud('anvil', 0, size)).toThrow(RangeError);
  });
});
