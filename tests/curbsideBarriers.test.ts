/**
 * Closed roads. The owner's phone, up on Northridge's pass: "The cars are going through the barrier." The traffic's
 * lanes ran on over a shut bridge to the far end of its road, and a car on its lane asks nothing what stands there.
 */
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { CollisionWorld } from '../src/index';
import { RoadGraph, TrafficSystem, type CityMapFile } from '../src/kits/urban';
import { withCausewayShapeNodes } from '../examples/curbside-city/bridges';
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
  /** Cars that came up to a barrier and went back the way they came. */
  back: number;
  /** The most cars waiting there at once. */
  queue: number;
}

/** `seconds` of `map`'s traffic with the player up at each of its barriers in turn: what went wrong, and what was seen there. */
async function atBarriers(map: CityMapFile, seconds: number): Promise<Seen> {
  const place = placeFor(map.id);
  const barriers = barriersOf(map);
  const collision = new CollisionWorld(24);
  addBarrierSolids(collision, barriers);
  const roads = withCausewayShapeNodes(map);
  const through = new Map<string, string>();
  const odd = new Map<string, string>();
  let back = 0, queue = 0;
  for (let k = 0; k < barriers.length; k++) {
    await new Promise((done) => setTimeout(done, 0));
    const at = barriers[k];
    const traffic = new TrafficSystem(new THREE.Scene(), RoadGraph.fromNetwork(roads.nodes, roads.edges), 62, () => 0, {
      seed: 5 + k, profile: place.streets.traffic, metresPerCar: place.streets.metresPerCar, always: place.streets.always, parkedCount: 30,
      parkingSpots: (map as { parking?: { x: number; z: number; heading: number; archetype?: string }[] }).parking,
      physics: {
        specFor: (a) => VEHICLE_SPECS[a as VehicleArchetype],
        bodyFor: (a) => VEHICLE_BODIES[a as VehicleArchetype],
        healthFor: (a) => VEHICLE_HEALTH[a as VehicleArchetype],
      },
    });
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
      queue = Math.max(queue, traffic.agents.filter((a) => !a.away && !a.parked && !a.loose && Math.abs(a.speed) < 0.3 && Math.hypot(a.x - at.x, a.z - at.z) < 60).length);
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
          if (!traffic.turningRound(a) && w.round === 44) back++;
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
  return { through: said(through), odd: said(odd), back, queue };
}

describe('no vehicle of the traffic goes through a barrier', () => {
  for (const id of PLACE_IDS) {
    for (const [name, map] of [[id, loadMap(id)], [`${id} with every road out closed`, cutOff(loadMap(id))]] as const) {
      if (barriersOf(map).length === 0) continue;
      it(name, async () => {
        const seen = await atBarriers(map, 120);
        console.log(name, seen.back, seen.queue, seen.odd.length, seen.odd.slice(0, 30));
        expect(seen.through).toEqual([]);
      }, 600_000);
    }
  }
});
