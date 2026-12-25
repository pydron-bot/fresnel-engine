/** Roads nobody drives on: closed ones, those for people on foot, and what lies behind a dead end's barrier. */
import { describe, expect, it } from 'vitest';
import { CollisionWorld } from '../src/index';
import { RoadGraph } from '../src/ai/roadGraph';
import { buildSidewalkNetwork } from '../src/ai/sidewalks';
import { withCausewayShapeNodes, withLiveLinks } from '../examples/curbside-city/bridges';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { addBarrierSolids, closedRoadBarrels, planClosedRoadBarriers } from '../examples/curbside-city/island/islandModels';
import { KNOCKABLE } from '../examples/curbside-city/streetDamage';
import { barriersOf, cutOff, loadMap } from './helpers/roadBarriers';

const NODES = [
  { id: 'a', x: 0, z: 0 },
  { id: 'b', x: 0, z: 100 },
  { id: 'shut', x: 0, z: 200, barrier: true },
  { id: 'on', x: 100, z: 0, barrier: true, link: 'elsewhere' },
  { id: 'c', x: -100, z: 0 },
  { id: 'far', x: -200, z: 0 },
];
const EDGES = [
  { a: 'a', b: 'b', width: 11 },
  { a: 'b', b: 'shut', width: 11 },
  { a: 'a', b: 'on', width: 11 },
  { a: 'a', b: 'c', width: 11 },
  { a: 'c', b: 'far', width: 11, access: 'closed' },
];

describe('RoadGraph.fromNetwork: roads that are shut', () => {
  const g = RoadGraph.fromNetwork(NODES, EDGES);

  it('lays no lane on a closed road or behind a barrier, and keeps both for whoever draws the streets', () => {
    expect(g.edges.some((e) => g.nodes[e.to].x < -100 || g.nodes[e.to].z > 190)).toBe(false);
    const shut = g.shut.filter((e) => e.from < e.to || g.nodes[e.to].z > g.nodes[e.from].z);
    expect(shut.some((e) => g.nodes[e.from].x === -200 || g.nodes[e.to].x === -200)).toBe(true);
    expect(g.shut.some((e) => g.nodes[e.to].z === 200)).toBe(true);
    // Both ways, like any other road, and together as long as the road was.
    expect(g.shut.length % 2).toBe(0);
    const metres = (edges: { length: number }[]) => edges.reduce((m, e) => m + e.length, 0) / 2;
    expect(metres(g.edges) + metres(g.shut)).toBeCloseTo(500, 5);
  });

  it('marks where the road is shut and where it only leaves the map', () => {
    const closed = g.nodes.filter((n) => n.closed);
    expect(closed.map((n) => [Math.round(n.x), Math.round(n.z)])).toEqual(expect.arrayContaining([[-100, 0], [0, 190]]));
    expect(closed).toHaveLength(2);
    expect(g.nodes.filter((n) => n.onward).map((n) => n.x)).toEqual([100]);
  });

  it('finds no way, and sends nobody, past a barrier', () => {
    const past = g.nearestNode(0, 200)!;
    expect([past.x, past.z]).toEqual([0, 190]);
    expect(g.nearestNode(-200, 0)!.x).toBe(-100);
    expect(g.realNodes().some((n) => n.z === 200 || n.x === -200)).toBe(false);
  });
});

describe("Curbside's closed roads", () => {
  it('has pavements along a street closed to cars, none past a country road’s barrier, no crossing at either', () => {
    for (const id of ['testlake', 'northridge']) {
      const roads = withLiveLinks(withCausewayShapeNodes(loadMap(id)));
      const g = RoadGraph.fromNetwork(roads.nodes, roads.edges);
      expect(g.shut.length).toBeGreaterThan(0);
      const net = buildSidewalkNetwork(g);
      const walked = net.segments.filter((s) => g.shut.some((e) => e.from === s.a && e.to === s.b));
      expect(walked.length > 0, id).toBe(id === 'testlake');
      expect(net.crossings.some((c) => g.nodes[c.node].closed && g.outgoing.get(c.node)!.length < 2), id).toBe(false);
    }
  });

  it('bars a road out only where this build has no map for it to lead to', () => {
    const northridge = loadMap('northridge');
    const links = (map: typeof northridge) => withLiveLinks(withCausewayShapeNodes(map)).nodes.flatMap((n) => (n as { link?: string }).link ?? []);
    const nodes = northridge.roads.nodes.map((n) => (n.id === 'north-end' ? { ...n, link: 'nowhere' } : n));
    expect(links({ ...northridge, roads: { ...northridge.roads, nodes } })).toEqual(['lowkey']);
    expect(barriersOf(loadMap('city'))).toEqual([]);
    expect(barriersOf(cutOff(loadMap('city')))).toHaveLength(1);
  });

  it('is solid along the whole row of barriers, square to the road, and its barrels fly when hit', () => {
    for (const id of ['northridge', 'testlake', 'lowkey']) {
      const graph = graphFromMap(cutOff(loadMap(id)));
      const { placements, solids } = planClosedRoadBarriers(graph);
      const world = new CollisionWorld(24);
      addBarrierSolids(world, solids);
      const row = placements.filter((p) => p.kind === 'road_barrier_long');
      expect(row.length).toBeGreaterThan(0);
      for (const p of row) {
        // Each barrier is 4 m long: at both its ends a small thing is pushed out of it.
        for (const along of [-1.9, 0, 1.9]) {
          const x = p.x + Math.cos(p.heading) * along, z = p.z - Math.sin(p.heading) * along;
          const out = world.resolveCircle(x, z, 0.1);
          expect(Math.hypot(out.x - x, out.z - z), `${id} ${x}, ${z}`).toBeGreaterThan(0.1);
        }
        const clear = world.resolveCircle(p.x + Math.sin(p.heading) * 0.8, p.z + Math.cos(p.heading) * 0.8, 0.1);
        expect(clear.x).toBeCloseTo(p.x + Math.sin(p.heading) * 0.8, 6);
      }
      expect(closedRoadBarrels(graph)).toHaveLength(5 * solids.length);
    }
    expect(KNOCKABLE.traffic_barrel).toBeGreaterThan(0);
  });
});
