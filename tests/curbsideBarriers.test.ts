/**
 * Closed roads. The owner's phone, up on Northridge's pass: "The cars are going through the barrier." The traffic's
 * lanes ran on over a shut bridge to the far end of its road, and a car on its lane asks nothing what stands there.
 */
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { CollisionWorld } from '../src/index';
import { RoadGraph, TrafficSystem, type CityMapFile, type RoadEdge, type TrafficAgent } from '../src/kits/urban';
import { withCausewayShapeNodes, withLiveLinks } from '../examples/curbside-city/bridges';
import type { VehicleArchetype } from '../examples/curbside-city/economy';
import { addBarrierSolids } from '../examples/curbside-city/island/islandModels';
import { placeFor } from '../examples/curbside-city/places';
import { PLACE_IDS } from '../examples/curbside-city/places/ids';
import { VEHICLE_BODIES, VEHICLE_HEALTH, VEHICLE_SPECS } from '../examples/curbside-city/vehicles';
import { barriersOf, cutOff, insideBarrier, loadMap } from './helpers/roadBarriers';

const DT = 1 / 30;

interface Seen {
  /** Who was in a barrier. */
  through: string[];
  /** Who slid, jumped or span on its lane, and who stood about: both only near a barrier. */
  odd: string[];
}

/** `map`'s traffic as the game starts it, or one car alone. */
function trafficOn(map: CityMapFile, graph: RoadGraph, seed: number, alone?: string): TrafficSystem {
  const { streets } = placeFor(map.id);
  return new TrafficSystem(new THREE.Scene(), graph, alone ? 1 : 62, () => 0, {
    seed, profile: streets.traffic, ...(alone ? { always: [alone] } : { metresPerCar: streets.metresPerCar, always: streets.always }), parkedCount: alone ? 0 : 30,
    parkingSpots: (map as { parking?: { x: number; z: number; heading: number; archetype?: string }[] }).parking,
    physics: {
      specFor: (a) => VEHICLE_SPECS[a as VehicleArchetype],
      bodyFor: (a) => VEHICLE_BODIES[a as VehicleArchetype],
      healthFor: (a) => VEHICLE_HEALTH[a as VehicleArchetype],
    },
  });
}

/** `seconds` of `map`'s traffic with the player up at each of its barriers in turn: what went wrong, and what was seen there. */
async function atBarriers(map: CityMapFile, seconds: number): Promise<Seen> {
  const barriers = barriersOf(map);
  const collision = new CollisionWorld(24);
  addBarrierSolids(collision, barriers);
  const roads = withLiveLinks(withCausewayShapeNodes(map));
  const through = new Map<string, string>();
  const odd = new Map<string, string>();
  for (let k = 0; k < barriers.length; k++) {
    await new Promise((done) => setTimeout(done, 0));
    const at = barriers[k];
    const traffic = trafficOn(map, RoadGraph.fromNetwork(roads.nodes, roads.edges), 5 + k);
    const eye = new THREE.Vector3(at.x + Math.cos(at.heading) * 14, 0, at.z - Math.sin(at.heading) * 14);
    const was = traffic.agents.map(() => ({ x: 0, z: 0, yaw: 0, near: false, still: 0, round: 0 }));
    for (let t = 0, f = 0; t < seconds; t += DT, f++) {
      // In the second half one of those near it is knocked off its lane now and then, as the player or a chase would.
      const knocks = t > seconds / 2;
      if (knocks && f % 150 === 149) {
        const hit = traffic.agents.find((a) => !a.away && !a.parked && !a.loose && Math.hypot(a.x - at.x, a.z - at.z) < 60);
        if (hit) {
          hit.sim.vx += Math.cos(f) * 7;
          hit.sim.vz += Math.sin(f) * 7;
          traffic.wake(hit);
        }
      }
      traffic.update(DT, t, eye, 0, collision);
      traffic.consumeEvents();
      for (const a of traffic.agents) {
        const w = was[a.id];
        const near = !a.away && !a.parked && !a.loose && Math.hypot(a.x - at.x, a.z - at.z) < 60;
        w.round = near && !knocks && traffic.turningRound(a) ? 45 : w.round - 1;
        if (near && w.near && w.round > 0) {
          const who = `${a.archetype} ${a.id} at ${a.x.toFixed(0)}, ${a.z.toFixed(0)} after ${t.toFixed(1)} s`;
          const mx = a.x - w.x, mz = a.z - w.z;
          const moved = Math.hypot(mx, mz);
          const turned = Math.abs(Math.atan2(Math.sin(a.yaw - w.yaw), Math.cos(a.yaw - w.yaw))) / DT;
          const aside = Math.abs(-mx * Math.cos(a.yaw) + mz * Math.sin(a.yaw)) / DT;
          if (moved > Math.max(3, Math.abs(a.speed) * 1.5) * DT + 0.05) odd.set(who, `jumped ${moved.toFixed(2)} m`);
          if (turned > 1.9) odd.set(who, `span at ${turned.toFixed(1)} rad/s`);
          if (Math.abs(a.speed) < 4 && aside > 0.4 + Math.abs(a.speed) * 0.6) odd.set(who, `slid sideways at ${aside.toFixed(1)} m/s`);
          w.still = Math.abs(a.speed) < 0.2 ? w.still + DT : 0;
          if (w.still > 25) odd.set(`${a.archetype} ${a.id}`, 'stood about for 25 s');
        }
        Object.assign(w, { x: a.x, z: a.z, yaw: a.yaw, near });
        if (a.away) continue;
        const body = a.sim.body!;
        for (const b of barriers) {
          // Knocked about, its corners stand a little proud of the round body the physics keeps out.
          const corner = Math.hypot(body.reach - Math.max(...body.offsets), body.halfWidth) - body.radius;
          const deep = insideBarrier(b, a.x, a.z, a.yaw, body.reach, body.halfWidth);
          if (deep > (a.loose ? corner + 0.05 : 0.02)) through.set(`${a.archetype} ${a.id}`, `${deep.toFixed(2)} m into the barrier at ${b.x.toFixed(0)}, ${b.z.toFixed(0)} after ${t.toFixed(0)} s (${a.parked ? 'parked' : a.loose ? 'knocked off its lane' : 'on its lane'})`);
        }
      }
    }
    traffic.dispose();
  }
  const said = (m: Map<string, string>): string[] => [...m].map(([who, what]) => `${who}: ${what}`);
  return { through: said(through), odd: said(odd) };
}

describe('no vehicle of the traffic goes through a barrier', () => {
  for (const id of PLACE_IDS) {
    for (const [name, map] of [[id, loadMap(id)], [`${id} with every road out closed`, cutOff(loadMap(id))]] as const) {
      if (barriersOf(map).length === 0) continue;
      it(name, async () => {
        const seen = await atBarriers(map, 60);
        expect(seen.through).toEqual([]);
        expect(seen.odd).toEqual([]);
      }, 240_000);
    }
  }
});

describe('up to a barrier and back', () => {
  for (const id of ['northridge', 'lowkey'] as const) {
    it(`${id}: whoever drives up a closed road turns round before it and is soon gone again`, () => {
      const map = cutOff(loadMap(id));
      const barriers = barriersOf(map);
      const roads = withLiveLinks(withCausewayShapeNodes(map));
      const graph = RoadGraph.fromNetwork(roads.nodes, roads.edges);
      const ends = graph.edges.filter((e) => graph.nodes[e.to].closed && graph.outgoing.get(e.to)!.length === 1);
      expect(ends.length).toBeGreaterThan(0);
      for (const end of ends) {
        // Its last 90 m, and the player at the roadside by the barrier.
        let from = end;
        for (let left = end.length; left < 90 && graph.nodes[from.from].shape; left += from.length) from = graph.edges.find((e) => e.to === from.from && e.from !== from.to)!;
        const player = new THREE.Vector3(graph.nodes[end.to].x + end.dz * 25, 0, graph.nodes[end.to].z - end.dx * 25);
        for (const [kind] of placeFor(id).streets.traffic.mix) {
          const { reach, halfWidth } = VEHICLE_BODIES[kind as VehicleArchetype];
          // The long ones keep off a road that ends.
          if (reach > 3.4) continue;
          const traffic = trafficOn(map, graph, 5, kind);
          const a = traffic.agents[0];
          expect(a.archetype).toBe(kind);
          (traffic as unknown as { placeOnLane(a: TrafficAgent, e: RoadEdge, t: number): void }).placeOnLane(a, from, 0.1);
          const who = `${kind} on road ${end.id}`;
          let turned = false;
          let t = 0;
          for (; t < 60 && !(turned && !traffic.turningRound(a) && a.speed > 4); t += DT) {
            traffic.update(DT, t, player, 0);
            turned ||= traffic.turningRound(a);
            for (const b of barriers) expect(insideBarrier(b, a.x, a.z, a.yaw, reach + 0.5, halfWidth), `${who} at ${t.toFixed(1)} s`).toBe(0);
          }
          expect(turned, `${who} never turned round`).toBe(true);
          expect(t, `${who} never got away again`).toBeLessThan(59);
          traffic.dispose();
        }
      }
    });
  }
});
