/** The short cuts the simulation takes to save time each give exactly what the long way round gives. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hypot2, hypot3 } from '../src/core/math2d';
import { RoadGraph, type RoadEdge } from '../src/ai/roadGraph';
import { SpatialHash2D } from '../src/ai/spatialHash';
import { Refilled } from '../examples/curbside-city/refilled';

function rolls(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

describe('hypot2 and hypot3', () => {
  it('are Math.hypot to the last bit, over every size of number', () => {
    const r = rolls(5);
    const n = () => (r() - 0.5) * 10 ** (r() * 12 - 6);
    let wrong = 0;
    for (let i = 0; i < 200_000; i++) {
      const [x, y, z] = [n(), n(), n()];
      if (!Object.is(hypot2(x, y), Math.hypot(x, y)) || !Object.is(hypot3(x, y, z), Math.hypot(x, y, z))) wrong++;
    }
    expect(wrong).toBe(0);
  });

  it('agree on nought, infinity and not-a-number', () => {
    const odd = [0, -0, 1, -3, Infinity, -Infinity, NaN, 1e300, 5e-324];
    for (const x of odd) {
      for (const y of odd) {
        expect(hypot2(x, y), `${x}, ${y}`).toBe(Math.hypot(x, y));
        for (const z of odd) expect(hypot3(x, y, z), `${x}, ${y}, ${z}`).toBe(Math.hypot(x, y, z));
      }
    }
  });
});

const mapOf = (name: string) => {
  const m = JSON.parse(readFileSync(`examples/public/assets/curbside/maps/${name}.json`, 'utf8'));
  return RoadGraph.fromNetwork(m.roads.nodes, m.roads.edges);
};

/** How far (x, z) is from an edge's straight line, end to end. */
function offEdge(g: RoadGraph, e: RoadEdge, x: number, z: number): number {
  const a = g.nodes[e.from];
  const along = Math.min(e.length, Math.max(0, (x - a.x) * e.dx + (z - a.z) * e.dz));
  return Math.hypot(a.x + e.dx * along - x, a.z + e.dz * along - z);
}

describe('looking up roads by place', () => {
  const maps: [string, RoadGraph][] = [['a grid', RoadGraph.createGrid({ cols: 6, rows: 4 })], ['Northridge', mapOf('northridge')], ['Low Key', mapOf('lowkey')]];

  for (const [name, g] of maps) {
    const xs = g.nodes.map((n) => n.x);
    const zs = g.nodes.map((n) => n.z);
    const box = [Math.min(...xs) - 60, Math.max(...xs) + 60, Math.min(...zs) - 60, Math.max(...zs) + 60];
    const r = rolls(11);
    const places = Array.from({ length: 1500 }, () => [box[0] + r() * (box[1] - box[0]), box[2] + r() * (box[3] - box[2])] as const);

    it(`${name}: edgesNear misses none in range, gives none twice, and looks at far fewer than all`, () => {
      const out: RoadEdge[] = [];
      let looked = 0;
      for (const [x, z] of places) {
        const n = g.edgesNear(x, z, 34, out);
        const got = new Set(out.slice(0, n));
        expect(got.size).toBe(n);
        looked += n;
        for (const e of g.edges) if (offEdge(g, e, x, z) <= 34) expect(got.has(e), `${x}, ${z}: edge ${e.id}`).toBe(true);
      }
      expect(looked / places.length).toBeLessThan(g.edges.length * 0.5);
    });

    it(`${name}: nearestLane is the nearest of them all, the first of two as near`, () => {
      const spots = [...places, ...g.nodes.map((n) => [n.x, n.z] as const)];
      for (const [x, z] of spots) {
        for (const reach of [9, 30, 400]) {
          let best: RoadEdge | null = null;
          let score = reach;
          for (const e of g.edges) {
            const a = g.nodes[e.from];
            const along = (x - a.x) * e.dx + (z - a.z) * e.dz;
            const side = -(x - a.x) * e.dz + (z - a.z) * e.dx;
            const s = Math.hypot(Math.max(0, -along, along - e.length), side) + (side < 0 ? 0.01 : 0);
            if (s < score) [best, score] = [e, s];
          }
          expect(g.nearestLane(x, z, reach)?.edge.id, `${x}, ${z} within ${reach}`).toBe(best?.id);
        }
      }
    });
  }

  it('finds a road added after the first look', () => {
    const g = RoadGraph.createGrid({ cols: 2, rows: 2, spacing: 100 });
    expect(g.nearestLane(900, 0, 20)).toBeNull();
    const far = g.addNode(1000, 0);
    const [out] = g.addBidirectional(0, far.id);
    const at = g.lanePosition(out, 0.9, 2.6);
    expect(g.nearestLane(at.x, at.z, 20)!.edge).toBe(out);
  });
});

describe('SpatialHash2D.gather', () => {
  it('finds the same as queryInto, in the same order, and leaves the rest of the array alone', () => {
    const r = rolls(3);
    const items = Array.from({ length: 200 }, () => ({ x: r() * 20, z: r() * 20 }));
    const hash = new SpatialHash2D<{ x: number; z: number }>(2);
    hash.rebuild(items);
    const kept: { x: number; z: number }[] = [];
    let most = 0;
    for (const p of items) {
      const want = hash.queryInto(p.x, p.z, 2, [], p);
      const n = hash.gather(p.x, p.z, 2, kept, p);
      most = Math.max(most, n);
      expect(kept.slice(0, n)).toEqual(want);
      expect(kept.length).toBe(most);
    }
    expect(most).toBeGreaterThan(3);
  });
});

describe('Refilled', () => {
  it('holds just what this step put in it, whether more or fewer than last, in records it made before', () => {
    let made = 0;
    const r = new Refilled(() => (made++, { x: 0 }));
    const fill = (...xs: number[]) => {
      r.clear();
      for (const x of xs) r.next().x = x;
      return r.list.map((o) => o.x);
    };
    expect(fill(1, 2, 3)).toEqual([1, 2, 3]);
    const [first] = r.list;
    expect(fill()).toEqual([]);
    expect(fill(4)).toEqual([4]);
    expect(r.list[0]).toBe(first);
    expect(fill(5, 6, 7)).toEqual([5, 6, 7]);
    expect(made).toBe(3);
  });
});
