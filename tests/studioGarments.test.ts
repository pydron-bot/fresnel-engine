import { describe, it, expect } from 'vitest';
import { tailor } from '../examples/studio-person/garments';
import { HUMANOID_BONES } from '../src/assets/humanoid/rig';
import { Vector3 } from 'three/webgpu';

describe.each(['overcoat', 'pleats'] as const)('%s in the original bind pose', (cut) => {
  for (const phone of [true, false])
    it('has connected rows, valid skinning and knee-length hems on ' + (phone ? 'Phone' : 'High'), () => {
      const { mesh, weights } = tailor(cut, phone);
      const {
        attributes,
        index,
        userData: { hang },
      } = mesh.geometry;
      const { pin, rows, stride, closed, lining } = hang;
      expect(weights).toHaveLength(attributes.position.count);
      expect(
        weights.every(([a, b, t]) => HUMANOID_BONES.includes(a) && HUMANOID_BONES.includes(b) && t >= 0 && t <= 1),
      ).toBe(true);
      expect(Array.from(attributes.normal.array).every(Number.isFinite)).toBe(true);
      expect(closed).toBe(cut === 'pleats');
      expect(lining).toBe(closed ? 0 : rows * stride);
      const at = (i: number) => new Vector3().fromBufferAttribute(attributes.position, i);
      const edges = new Set<number>();
      const key = (a: number, b: number) => Math.min(a, b) * attributes.position.count + Math.max(a, b);
      let minArea = Infinity;
      const ix = index!.array;
      for (let i = 0; i < ix.length; i += 3) {
        const a = ix[i],
          b = ix[i + 1],
          c = ix[i + 2];
        const v = at(a);
        minArea = Math.min(minArea, at(b).sub(v).cross(at(c).sub(v)).length());
        edges.add(key(a, b));
        edges.add(key(b, c));
        edges.add(key(c, a));
      }
      expect(minArea).toBeGreaterThan(0);
      for (const start of lining ? [0, lining] : [0]) {
        const last = start + rows * stride;
        let max = 0;
        for (let i = start + pin * stride; i < last; i++) {
          expect(weights[i][0]).toBe('hips');
          expect(weights[i][2]).toBe(0);
          const next = i % stride === stride - 1 ? i + 1 - stride : i + 1;
          expect(edges.has(key(i, next))).toBe(next > i || closed);
          max = Math.max(max, at(i).distanceTo(at(i - stride)));
          if (i + stride < last) expect(edges.has(key(i, i + stride))).toBe(true);
        }
        expect(max).toBeLessThanOrEqual(0.12);
        expect(at(last - 1).y).toBeGreaterThan(0.45);
        expect(at(last - 1).y).toBeLessThan(0.5);
      }
    });
});
