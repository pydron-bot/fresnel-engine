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

it.each([false, true])('shares normals and atlas weights across the temple, phone %s', (phone) => {
  const head = face(phone);
  for (const y of [86, 155, 225, 295, 350]) {
    for (const sign of [-1, 1]) {
      const point = scalp(sign * 230, y);
      const indices = head.vertices.flatMap((v, i) => (v.p.distanceTo(point) < 1e-7 ? [i] : []));
      expect(indices).toHaveLength(1);
      expect(head.vertices[indices[0]].side![2]).toBe(1);
      // Four adjoining cells contribute six triangles at an interior vertex.
      expect(head.indices.filter((i) => i === indices[0])).toHaveLength(6);
    }
  }
});

it('rounds the last half-step into the profile instead of creasing along the ear', () => {
  for (const y of [155, 225, 295, 350]) {
    const edge = scalp(230, y);
    const near = scalp(229.5, y);
    const outer = scalp(229, y);
    // At a circular tangent the setback is proportional to the square root of the inset.
    const ratio = (near.z - edge.z) / (outer.z - edge.z);
    expect(ratio).toBeCloseTo(Math.SQRT1_2, 4);
  }
});
