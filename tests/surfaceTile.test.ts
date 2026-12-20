import { expect, test } from 'vitest';
import { surfaceTile } from '../src/experimental/surfaceTile';
test.each(['granite', 'asphalt', 'cedar'] as const)(
  'tile %s produces repeatable roughness and unit normals',
  (kind) => {
    const a = surfaceTile(kind, 64),
      b = surfaceTile(kind, 64);
    expect(a.color).toEqual(b.color);
    expect(a.roughness).toEqual(b.roughness);
    let deviation = 0;
    for (let i = 0; i < 64 * 64 * 4; i += 4) {
      const [x, y, z] = Array.from(a.normal.subarray(i, i + 3), (c) => (2 * c) / 255 - 1);
      deviation = Math.max(deviation, Math.abs(1 - Math.hypot(x, y, z)));
    }
    expect(deviation).toBeLessThan(0.008);
    expect(new Set(a.roughness.filter((_, i) => i % 4 === 1)).size).toBeGreaterThan(8);
  },
);
test('reject wrong material sizes before allocation', () => {
  for (const n of [NaN, 24, 63, 1024]) expect(() => surfaceTile('cedar', n)).toThrow();
});
