/**
 * 6.14.1: traffic round a crossing's arrival. A user's iPhone, back in the City over the bridge from Low Key, had
 * dozens of cars piled on the bridge round the arrival: every car out past 140 m came back round the player in the
 * same frame, and on a bridge the only roads in reach are the causeway's pieces (some heading out to its dead end).
 * Now, as the original's population upkeep: at most 4 every 0.25 s, never onto a causeway lane heading for its dead end.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { RoadGraph } from '../src/ai/roadGraph';
import { FAR_RESPAWNS_PER_BEAT, TrafficSystem } from '../src/ai/traffic';
import type { CityMapFile } from '../src/kits/urban/index';
import { withCausewayShapeNodes } from '../examples/curbside-city/bridges';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { ARRIVE_AT, crossingRoads, pointIn } from '../examples/curbside-city/crossing';

const load = (id: string): CityMapFile => JSON.parse(readFileSync(resolve(__dirname, `../examples/public/assets/curbside/maps/${id}.json`), 'utf8'));

describe('traffic round an arrival over a bridge (6.14.1)', () => {
  for (const [id, from] of [['city', 'lowkey'], ['lowkey', 'city']] as const) {
    it(`${id}: arriving from ${from}, the cars come back a few at a time, none heading out to the bridge's dead end`, () => {
      const map = load(id);
      const roads = withCausewayShapeNodes(map);
      const g = RoadGraph.fromNetwork(roads.nodes, roads.edges);
      const traffic = new TrafficSystem(new THREE.Scene(), g, 62, () => 0, { seed: 1337 });
      // Driving about the middle of the map a while.
      const p = new THREE.Vector3(0, 0, 0);
      const mid = g.realNodes()[Math.floor(g.realNodes().length / 2)];
      p.set(mid.x, 0, mid.z);
      let t = 0;
      for (let i = 0; i < 120; i++) traffic.update(1 / 60, (t += 1 / 60), p);
      // Then out of the mist on the bridge (crossing.ts: ARRIVE_AT in from the cut).
      const road = crossingRoads({ id, roads: map.roads as unknown as { nodes: Array<{ link?: string }> } }, graphFromMap(map)).find((r) => r.to === from)!;
      const at = pointIn(road, ARRIVE_AT, 0);
      p.set(at.x, 0, at.z);
      const near = () => traffic.agents.filter((a) => !a.away && Math.hypot(a.x - p.x, a.z - p.z) < 130);
      const before = near().length;
      traffic.update(1 / 60, (t += 1 / 60), p);
      // The first frame: a beat's worth at most (until 6.14.1: every far car at once, 20–26 on the bridge).
      expect(near().length - before).toBeLessThanOrEqual(FAR_RESPAWNS_PER_BEAT);
      const deadEnd = (e: { to: number; from: number }) => {
        let cur = e;
        for (let k = 0; k < 256; k++) {
          const on = (g.outgoing.get(cur.to) ?? []).filter((o) => o.to !== cur.from);
          if (on.length === 0) return true;
          if (on.length > 1 || !g.nodes[cur.to].shape) return false;
          cur = on[0];
        }
        return false;
      };
      const seen = new Set<number>();
      let maxNear = 0;
      for (let i = 0; i < 60 * 4; i++) {
        const prev = new Map(traffic.agents.map((a) => [a.id, Math.hypot(a.x - p.x, a.z - p.z)]));
        traffic.update(1 / 60, (t += 1 / 60), p);
        for (const a of traffic.agents) {
          if (a.away) continue;
          const d = Math.hypot(a.x - p.x, a.z - p.z);
          // Just brought back round the player (it was far off a frame ago): never on a lane into the dead end.
          if (prev.get(a.id)! > 140 && d < 130 && !seen.has(a.id)) {
            seen.add(a.id);
            expect(a.edge.style === 'causeway' && deadEnd(a.edge), `${id}: car ${a.id} spawned heading for the dead end`).toBe(false);
          }
        }
        maxNear = Math.max(maxNear, near().length);
      }
      // Over 4 s at most 16 per second came back.
      expect(seen.size).toBeGreaterThan(0);
      expect(seen.size).toBeLessThanOrEqual(FAR_RESPAWNS_PER_BEAT * 17);
      expect(maxNear).toBeGreaterThan(0);
      traffic.dispose();
    });
  }
});
