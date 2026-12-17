/**
 * The maps' edges (7.2.0, STATUS "map edges"): on every Curbside map, with the roads the game builds (the causeways cut
 * into straight pieces through shape nodes, `bridges.ts`), the people stay off the causeways and the bridge traffic
 * drives through the shape nodes without stopping, as in the original (`systems/sidewalks.ts`: no walks down a
 * causeway; its shape nodes are no junctions). The walkers and the cars run together, the cars yielding to the
 * walkers' crossings as in the game (`crossingBusyPredicate`), with the player standing on each bridge.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three/webgpu';
import { RoadGraph } from '../src/ai/roadGraph';
import { SidewalkCrowdSim, buildSidewalkNetwork } from '../src/ai/sidewalks';
import { TrafficSystem } from '../src/ai/traffic';
import { withCausewayShapeNodes } from '../examples/curbside-city/bridges';
import type { CityMapFile } from '../src/world/cityMap';

function loadMap(name: string): CityMapFile {
  return JSON.parse(readFileSync(resolve(__dirname, `../examples/public/assets/curbside/maps/${name}.json`), 'utf8')) as CityMapFile;
}

/** Distance from (x, z) to segment a–b. */
function segDist(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const vx = bx - ax;
  const vz = bz - az;
  const l2 = vx * vx + vz * vz || 1;
  const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / l2));
  return Math.hypot(x - (ax + vx * t), z - (az + vz * t));
}

// Northridge has no causeway (its link to Low Key is the pass road).
const MAPS = ['city', 'lowkey'] as const;

describe('Map edges: people off the causeways, bridge traffic through their shape nodes', () => {
  for (const id of MAPS) {
    const map = loadMap(id);
    const roads = withCausewayShapeNodes(map);
    const g = RoadGraph.fromNetwork(roads.nodes, roads.edges);
    const causeway = g.edges.filter((e) => e.style === 'causeway');
    const realEnd = (n: number) => !g.nodes[n].shape;
    /** On a causeway's deck (its half-width), not within 14 m of where it meets the land's roads. */
    const onDeck = (x: number, z: number): boolean => {
      for (const e of causeway) {
        const a = g.nodes[e.from];
        const b = g.nodes[e.to];
        if (segDist(x, z, a.x, a.z, b.x, b.z) > e.roadWidth / 2) continue;
        if ((realEnd(e.from) && Math.hypot(x - a.x, z - a.z) < 14) || (realEnd(e.to) && Math.hypot(x - b.x, z - b.z) < 14)) continue;
        return true;
      }
      return false;
    };

    it(`${id}: has causeways, and no walk, crossing or signal on them`, () => {
      expect(causeway.length).toBeGreaterThan(0);
      const net = buildSidewalkNetwork(g, { inset: 1.5 });
      for (const e of causeway) expect(net.crossingAtDirectedEdgeEnd[e.id]).toBe(-1);
      for (const c of net.crossings) expect(g.nodes[c.node].shape).not.toBe(true);
      let onIt = 0;
      for (const w of net.walks) for (let i = 0; i < w.xs.length; i++) if (onDeck(w.xs[i], w.zs[i])) onIt++;
      expect(onIt).toBe(0);
      for (const e of causeway) {
        if (!g.nodes[e.to].shape) continue;
        for (let t = 0; t < 120; t += 7) expect(g.getSignalState(e.to, e.dx, e.dz, t)).not.toBe('red');
      }
    });

    it(`${id}: with the player on the bridge, no walker sets foot on it and its cars never stop at a shape node`, () => {
      // The player at the middle of the longest causeway piece chain (its middle piece).
      const mid = causeway[Math.floor(causeway.length / 2)];
      const px = (g.nodes[mid.from].x + g.nodes[mid.to].x) / 2;
      const pz = (g.nodes[mid.from].z + g.nodes[mid.to].z) / 2;
      const scene = new THREE.Scene();
      const traffic = new TrafficSystem(scene, g, 40, () => 0, { seed: 7, parkedCount: 0 });
      const crowd = new SidewalkCrowdSim(g, 80, { seed: 11, inset: 1.5 });
      traffic.crossingBusyPredicate = (edgeId) => crowd.isEdgeCrossingBusy(edgeId);
      const player = new THREE.Vector3(px, 0, pz);
      const target = { x: px, z: pz, inCar: true, alive: true };
      const dt = 1 / 30;
      let pedsOnDeck = 0;
      let busyOnCauseway = 0;
      /**
       * Cars on a causeway piece that ends at a shape node braking from speed (over 5 m/s) to nearly stopped (under
       * 1 m/s) with nothing ahead within 20 m: a stop for nothing. (Cars starting from rest there, a spawn or a turn
       * round at a barrier, aren't stops.)
       */
      let phantomStops = 0;
      const wasFast = new Map<number, boolean>();
      const stops: string[] = [];
      let bridgeCarSteps = 0;
      for (let step = 0; step < 90 * 30; step++) {
        const t = step * dt;
        traffic.update(dt, t, player, 0);
        crowd.update(dt, t, 14, 0, target, [], null);
        for (const p of crowd.pedestrians) if (onDeck(p.x, p.z)) pedsOnDeck++;
        for (const e of causeway) if (crowd.isEdgeCrossingBusy(e.id)) busyOnCauseway++;
        for (const a of traffic.agents) {
          if (a.parked || !a.occupied || a.wrecked || a.edge.style !== 'causeway') continue;
          bridgeCarSteps++;
          if (a.speed > 5) wasFast.set(a.id, true);
          if (!g.nodes[a.edge.to].shape || a.speed > 1 || !wasFast.get(a.id)) continue;
          wasFast.set(a.id, false);
          const isAhead = (x: number, z: number) => Math.hypot(x - a.x, z - a.z) < 20 && (x - a.x) * Math.sin(a.yaw) + (z - a.z) * Math.cos(a.yaw) > 0;
          // The player's car, standing on the bridge, is in the way too.
          const ahead = isAhead(px, pz) || traffic.agents.some((b) => b !== a && isAhead(b.x, b.z));
          if (!ahead) {
            phantomStops++;
            stops.push(`car ${a.id} at ${a.x.toFixed(0)},${a.z.toFixed(0)} t=${t.toFixed(1)} edge ${a.edge.id} (${(1 - a.t) * a.edge.length | 0} m to its end)`);
          }
        }
        // Off the causeways (or slowed for a car ahead), a car may stop again.
        for (const a of traffic.agents) if (a.edge.style !== 'causeway') wasFast.delete(a.id);
      }
      if (process.env.CAUSEWAY_DEBUG) console.log(id, { bridgeCarSteps, busyOnCauseway, pedsOnDeck, phantomStops, player: [Math.round(px), Math.round(pz)], stops: stops.slice(0, 8), deckPeds: crowd.pedestrians.filter((p) => onDeck(p.x, p.z)).map((p) => [Math.round(p.x), Math.round(p.z), (p as unknown as { state?: string }).state]) });
      expect(bridgeCarSteps).toBeGreaterThan(300);
      expect(busyOnCauseway).toBe(0);
      expect(pedsOnDeck).toBe(0);
      expect(phantomStops).toBe(0);
    }, 120_000);
  }

  it('lowkey: a driver who gets out mid-causeway (no sidewalk within 240 m) stands, and never heads for a far sidewalk', () => {
    const map = loadMap('lowkey');
    const roads = withCausewayShapeNodes(map);
    const g = RoadGraph.fromNetwork(roads.nodes, roads.edges);
    const crowd = new SidewalkCrowdSim(g, 4, { seed: 3, inset: 1.5 });
    const net = crowd.network;
    const nearestWalk = (x: number, z: number) => {
      let best = Infinity;
      for (const w of net.walks) for (let i = 0; i < w.xs.length; i++) best = Math.min(best, Math.hypot(w.xs[i] - x, w.zs[i] - z));
      return best;
    };
    // The causeway shape node farthest from any sidewalk.
    let far = g.nodes[0];
    let farD = 0;
    for (const n of g.nodes) {
      if (!n.shape) continue;
      const d = nearestWalk(n.x, n.z);
      if (d > farD) {
        farD = d;
        far = n;
      }
    }
    expect(farD).toBeGreaterThan(240);
    const p = crowd.pedestrians[0];
    p.x = far.x;
    p.z = far.z;
    p.walk.walk = 0; // a walk somewhere else on the map (what the borrowed slot had)
    crowd.resumeWalking(p);
    expect(p.walk.walk).toBe(-1);
    const target = { x: far.x + 30, z: far.z, inCar: true, alive: true };
    for (let i = 0; i < 300; i++) crowd.update(1 / 30, i / 30, 14, 0, target, [], null);
    expect(Math.hypot(p.x - far.x, p.z - far.z)).toBeLessThan(1.5);
    // Near the land, the nearest sidewalk within 240 m (the original's `WALK_REACH × 4`).
    const q = crowd.pedestrians[1];
    const w = net.walks[5];
    q.x = w.xs[0] + 150;
    q.z = w.zs[0];
    crowd.resumeWalking(q);
    expect(q.walk.walk).toBeGreaterThanOrEqual(0);
    const k = net.walks[q.walk.walk];
    expect(Math.hypot(k.xs[q.walk.i] - q.x, k.zs[q.walk.i] - q.z)).toBeLessThanOrEqual(150 + 1e-6);
  });
});
