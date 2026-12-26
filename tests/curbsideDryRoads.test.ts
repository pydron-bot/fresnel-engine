import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { CityMapFile } from '../src/world/cityMap';
import { SIDEWALK_W } from '../examples/curbside-city/island/islandPaving';
import { bakeMapField } from '../examples/curbside-city/island/islandGround';
import { BRIDGE_WALL, spanDecks, waterAt } from '../examples/curbside-city/island/islandBuoys';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { ruralRoad } from '../examples/curbside-city/island/roadGraph';
import { alongSpan } from '../examples/curbside-city/island/terrain';
import { PLACE_IDS } from '../examples/curbside-city/places/ids';

// A car on the pavement of one of Palmera's bridges sank through it (Curbside 0.102.4): only the road was dry.
describe('Where a car can go in town is never the sea', () => {
  it.each(PLACE_IDS)('%s: its roads and their pavements, over its bridges too', (id) => {
    const map = JSON.parse(readFileSync(`examples/public/assets/curbside/maps/${id}.json`, 'utf8')) as CityMapFile;
    const graph = graphFromMap(map), field = bakeMapField(map, graph), P = { x: 0, z: 0, tx: 0, tz: 1 }, sunk = new Set<string>();
    const wet = waterAt(graph, field, [...((map.piers ?? []) as unknown as Parameters<typeof waterAt>[2]), ...spanDecks(map.terrain?.spans)], true);
    /** Past a humped bridge's wall: a road that bends on it has its pavement run on under the wall. */
    const outside = (x: number, z: number) => (map.terrain?.spans ?? []).some((s) => { const a = alongSpan(s, x, z); return s.rise && a.t > 0 && a.t < 1 && Math.abs(a.side) < s.width && Math.abs(a.side) > s.width / 2 - BRIDGE_WALL; });
    graph.edges.forEach((E, e) => {
      // (A raised deck's rail stands at its kerb.)
      const reach = E.width / 2 + (E.deck || E.kind === 'causeway' || ruralRoad(E.kind) ? 0 : SIDEWALK_W);
      for (let s = 0; s <= E.length; s++) {
        graph.centre(e, s, P);
        for (let out = -reach; out <= reach; out += 0.5) {
          const x = P.x - P.tz * out, z = P.z + P.tx * out;
          if (wet(x, z) && !outside(x, z)) sunk.add(`road ${e}, ${s} m along, ${out} m out`);
        }
      }
    });
    expect([...sunk].slice(0, 5)).toEqual([]);
  });

  it('leaves the water beside a bridge wet, and dries nothing but its deck', () => {
    const map = JSON.parse(readFileSync('examples/public/assets/curbside/maps/palmera.json', 'utf8')) as CityMapFile;
    const graph = graphFromMap(map), wet = waterAt(graph, bakeMapField(map, graph), spanDecks(map.terrain?.spans), true);
    const humped = map.terrain!.spans!.filter((s) => s.rise);
    expect(humped).toHaveLength(7);
    for (const { from: [x, z], to: [u, v], width } of humped) {
      const l = Math.hypot(u - x, v - z), at = (out: number): boolean => wet((x + u) / 2 - ((v - z) / l) * out, (z + v) / 2 + ((u - x) / l) * out);
      for (const side of [-1, 1]) { expect(at(side * (width / 2 - 0.7))).toBe(false); expect(at(side * (width / 2 + 0.5))).toBe(true); }
    }
  });
});
