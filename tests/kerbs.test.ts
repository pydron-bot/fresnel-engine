import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildKerbGeometry } from '../src/kits/urban/index';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { pavingKerbs } from '../examples/curbside-city/island/islandPaving';

describe('kerb stones', () => {
  it('face the road, rise over the pavement and drop flush where asked', () => {
    const points = [{ x: 0, z: 0 }, { x: 0, z: 10 }, { x: 0, z: 11, drop: 1 }];
    for (const side of [1, -1] as const) {
      const [g] = buildKerbGeometry([{ points, side }], { pavement: 0.07, rise: 0.07 });
      const p = g.getAttribute('position');
      const n = g.getAttribute('normal');
      const i = g.index!;
      g.computeBoundingBox();
      expect(g.boundingBox!.min.y).toBe(0);
      expect(g.boundingBox!.max.y).toBeCloseTo(0.144, 3);
      // The pavement is on −x for the right of +z.
      expect(Math.sign(g.boundingBox!.min.x + g.boundingBox!.max.x)).toBe(-side);
      for (let v = 0; v < p.count; v++) if (p.getZ(v) === 11) expect(p.getY(v)).toBeLessThanOrEqual(0.0741);
      // Every triangle winds the way its normal points, so none is culled from the road.
      for (let t = 0; t < i.count; t += 3) {
        const [a, b, c] = [i.getX(t), i.getX(t + 1), i.getX(t + 2)];
        const u = [p.getX(b) - p.getX(a), p.getY(b) - p.getY(a), p.getZ(b) - p.getZ(a)];
        const w = [p.getX(c) - p.getX(a), p.getY(c) - p.getY(a), p.getZ(c) - p.getZ(a)];
        const dot =
          (u[1] * w[2] - u[2] * w[1]) * n.getX(a) + (u[2] * w[0] - u[0] * w[2]) * n.getY(a) + (u[0] * w[1] - u[1] * w[0]) * n.getZ(a);
        expect(dot).toBeGreaterThan(-1e-9);
      }
      g.dispose();
    }
  });

  it.each(['city', 'lowkey', 'northridge', 'testlake'])('%s: line its streets, never across another road, in a small budget', (id) => {
    const map = JSON.parse(readFileSync(resolve(__dirname, `../examples/public/assets/curbside/maps/${id}.json`), 'utf8'));
    const graph = graphFromMap(map);
    const lines = pavingKerbs(graph, map.pads ?? [], graph.cityStreets);
    expect(lines.length).toBeGreaterThan(20);
    const P = { x: 0, z: 0, tx: 0, tz: 1 };
    // Each edge's middle: no kerb stands in the lanes there (a boulevard's median is its own kerb).
    graph.edges.forEach((E, e) => {
      if (E.deck) return;
      graph.centre(e, E.length / 2, P);
      for (const l of lines)
        for (const q of l.points) {
          const d = Math.hypot(q.x - P.x, q.z - P.z);
          const across = Math.abs(-P.tz * (q.x - P.x) + P.tx * (q.z - P.z));
          if (d < E.width / 2 - 0.3) expect(across).toBeLessThan(E.median / 2 + 0.5);
        }
    });
    const all = buildKerbGeometry(lines);
    expect(all.reduce((n, g) => n + g.index!.count / 3, 0)).toBeLessThan(150_000);
    for (const g of all) {
      expect([...g.getAttribute('position').array].every(Number.isFinite)).toBe(true);
      g.dispose();
    }
  });
});
