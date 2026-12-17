import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { RoadGraph } from '../src/ai/roadGraph';
import { buildSidewalkNetwork } from '../src/ai/sidewalks';
import { stingerAcross } from '../src/physics/stinger';
import { SurfaceRoads } from '../src/kits/urban/index';
import { Centrelines } from '../examples/curbside-city/ramps';
import { withCausewayShapeNodes } from '../examples/curbside-city/bridges';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import type { CityMapFile } from '../src/world/cityMap';

function loadMap(name: string): CityMapFile {
  return JSON.parse(readFileSync(resolve(__dirname, `../examples/public/assets/curbside/maps/${name}.json`), 'utf8')) as CityMapFile;
}

describe('Curved road traffic, sidewalks, causeways & stingers (Task 29)', () => {
  it('leaves The City non-causeway roads unchanged (no extra shape nodes on straight edges)', () => {
    const city = loadMap('city');
    const nonCausewayVia = city.roads.edges.filter((e) => e.style !== 'causeway' && e.via?.length);
    expect(nonCausewayVia.length).toBe(0);

    // Raw city edges without causeways produce zero shape nodes
    const noCausewayEdges = city.roads.edges.filter((e) => e.style !== 'causeway');
    const g = RoadGraph.fromNetwork(city.roads.nodes, noCausewayEdges);
    expect(g.nodes.length).toBe(city.roads.nodes.length);
    expect(g.nodes.some((n) => n.shape)).toBe(false);
    expect(g.realNodes().length).toBe(city.roads.nodes.length);
  });

  for (const mapName of ['lowkey', 'northridge'] as const) {
    it(`${mapName}: expands via curves into shape nodes that follow the original centreline`, () => {
      const map = loadMap(mapName);
      const roads = withCausewayShapeNodes(map);
      const g = RoadGraph.fromNetwork(roads.nodes, roads.edges);
      const orig = graphFromMap(map);

      const shapeNodes = g.nodes.filter((n) => n.shape);
      expect(shapeNodes.length).toBeGreaterThan(10);

      // Every shape node has no signal and lies on the original curved centreline (within 0.5 m)
      const hit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };
      for (const n of shapeNodes) {
        expect(n.hasSignal).toBe(false);
        const h = orig.nearest(n.x, n.z, 5, hit);
        expect(h).not.toBeNull();
        expect(Math.abs(hit.lateral)).toBeLessThan(0.5);
      }

      // Every edge midpoint lies close to the curved road (never cutting across grass on a straight chord)
      let maxDev = 0;
      for (const e of g.edges) {
        if (e.from > e.to) continue;
        const a = g.nodes[e.from];
        const b = g.nodes[e.to];
        const mx = (a.x + b.x) * 0.5;
        const mz = (a.z + b.z) * 0.5;
        const h = orig.nearest(mx, mz, 25, hit);
        expect(h).not.toBeNull();
        if (Math.abs(hit.lateral) > maxDev) maxDev = Math.abs(hit.lateral);
      }
      expect(maxDev).toBeLessThan(3.5);
    });

    it(`${mapName}: shape nodes never get crossings and causeways have no sidewalks or crossings`, () => {
      const map = loadMap(mapName);
      const roads = withCausewayShapeNodes(map);
      const g = RoadGraph.fromNetwork(roads.nodes, roads.edges);
      const net = buildSidewalkNetwork(g);

      // No crossing at any shape node
      for (const c of net.crossings) {
        expect(g.nodes[c.node].shape).not.toBe(true);
      }

      // No sidewalk segment or crossing on any causeway edge
      const causewayEdgeIds = new Set(g.edges.filter((e) => e.style === 'causeway').map((e) => e.id));
      for (const seg of net.segments) {
        expect(causewayEdgeIds.has(seg.forwardEdgeId)).toBe(false);
        expect(causewayEdgeIds.has(seg.reverseEdgeId)).toBe(false);
      }
      for (const eid of causewayEdgeIds) {
        expect(net.crossingAtDirectedEdgeEnd[eid]).toBe(-1);
      }

      // Every shape node has zero crossing links (only continuous round links along the curve)
      for (let wi = 0; wi < net.walks.length; wi++) {
        const w = net.walks[wi];
        for (const end of [0, 1] as const) {
          const nid = end === 0 ? w.a : w.b;
          if (!g.nodes[nid].shape) continue;
          const id = wi * 2 + end;
          expect(net.links.cross[id * 2]).toBe(-1);
          expect(net.links.cross[id * 2 + 1]).toBe(-1);
        }
      }
    });
  }

  it('stinger squares itself across a curved Low Key road tangent rather than the straight chord', () => {
    const map = loadMap('lowkey');
    const curvedEdge = (map.roads.edges as Array<{ a: string; b: string; via?: Array<[number, number]> }>).find(
      (e) => e.via && e.via.length >= 2,
    );
    expect(curvedEdge).toBeDefined();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const lines = new Centrelines(map as any);
    const sr = new SurfaceRoads(
      map.roads.nodes,
      lines.edges.map((e) => ({ a: e.a, b: e.b, kind: e.kind, width: e.width, xs: e.xs, zs: e.zs, deck: e.deck })),
    );
    // Pick the first via point of that curved edge
    const [vx, vz] = curvedEdge!.via![0];
    const place = { x: 0, z: 0, ax: 0, az: 0 };
    stingerAcross(vx, vz, 0, 1, place, sr);
    const hit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };
    const found = sr.nearest(vx, vz, 12, hit);
    expect(found).not.toBeNull();
    const pose = { x: 0, z: 0, tx: 0, tz: 1 };
    sr.centre(hit.edge, hit.s, pose);
    // Strip axis (ax, az) must be perpendicular to the curved road tangent (tx, tz)
    expect(Math.abs(place.ax * pose.tx + place.az * pose.tz)).toBeLessThan(1e-3);
  });
});
