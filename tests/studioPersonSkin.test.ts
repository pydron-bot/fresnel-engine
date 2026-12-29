import { describe, expect, it } from 'vitest';
import { face, scalp } from '../examples/studio-person/head';
import { unit } from '../examples/studio-person/mesh';

describe('removable hairline and cheek surface', () => {
  it.each([true, false])('keeps both atlas projections on the head, phone %s', (phone) => {
    const g = face(phone);
    const valid = (x: number) => x >= 0 && x <= 1;
    expect(
      g.vertices.every((v) => v.p.toArray().every(Number.isFinite) && v.uv?.every(valid) && v.side?.every(valid)),
    ).toBe(true);
    for (const y of [86, 155, 295, 450, 512, 588, 644]) {
      for (const sign of [-1, 1]) {
        expect(scalp(230 * sign, y).distanceTo(scalp(sign, y, true))).toBeLessThan(1e-6);
      }
    }
  });

  it('keeps the cheeks smooth under grazing light while retaining the nose and lips', () => {
    // Compare changes in the vertical slope at 2.5 mm intervals.
    for (const x of [138, 167]) {
      let peak = 0;
      for (let y = 520; y < 660; y += 8) {
        const z = (h: number) => scalp(x, h).z / unit;
        peak = Math.max(peak, Math.abs(z(y + 8) - 2 * z(y) + z(y - 8)) / 8);
      }
      expect(peak).toBeLessThan(0.1);
    }
    expect(scalp(0, 543).z - scalp(0, 588).z).toBeGreaterThan(0.012);
    expect(scalp(0, 644).z - scalp(0, 659).z).toBeGreaterThan(0.003);
  });
});
