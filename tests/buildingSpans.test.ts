import { expect, it } from 'vitest';
import * as T from 'three/webgpu';
import { splitSpans } from '../examples/features/buildings/spans';
import { design } from '../src/experimental/buildings/parcel';

it('preserves area and paint across cuts through both storeys and piers', () => {
  const r = design({ kind: 'brick' }),
    h = r.floors * r.storey;
  const g = new T.PlaneGeometry(r.width, h);
  g.translate(0, h / 2, 0);
  g.setDrawRange(0, 6);
  const spans = splitSpans(g, r);
  expect(spans.size).toBe(r.bays * r.floors);
  let area = 0;
  for (const [key, part] of spans) {
    const j = Number(key.split(':')[2]);
    const p = part.getAttribute('position'),
      uv = part.getAttribute('uv');
    for (let i = 0; i < p.count; i++) {
      expect(Math.abs(uv.getX(i) * r.bays - j - 0.5)).toBeLessThan(0.50001);
      expect(uv.getX(i)).toBeCloseTo(0.5 + p.getX(i) / r.width, 5);
      expect(uv.getY(i)).toBeCloseTo(p.getY(i) / h, 5);
    }
    for (let k = 0; k < p.count; k += 3) {
      const v = (i: number) => new T.Vector3().fromBufferAttribute(p, k + i);
      area += new T.Triangle(v(0), v(1), v(2)).getArea();
    }
  }
  expect(area).toBeCloseTo(r.width * h, 4);
});
