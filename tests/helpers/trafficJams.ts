import { expect } from 'vitest';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { RoadGraph, TrafficSystem } from '../../src/kits/urban';
import { VEHICLE_BODIES, VEHICLE_HEALTH, VEHICLE_SPECS } from '../../examples/curbside-city/vehicles';
import type { VehicleArchetype } from '../../examples/curbside-city/economy';
import { CURBSIDE_CITY_TRAFFIC, CURBSIDE_COUNTRY_TRAFFIC, CURBSIDE_PORT_TRAFFIC, CURBSIDE_RESORT_TRAFFIC, TOWN_SERVICES } from '../../examples/curbside-city/trafficProfile';

const DT = 1 / 30;

/** Two minutes of a map's traffic about nine of its junctions: the share of car time spent stood over 20 s, and mean speed. */
async function jams(name: string, cars: number, metresPerCar: number): Promise<{ stuck: number; speed: number }> {
  const map = JSON.parse(readFileSync(`examples/public/assets/curbside/maps/${name}.json`, 'utf8'));
  const graph = RoadGraph.fromNetwork(map.roads.nodes, map.roads.edges);
  const junctions = graph.nodes.filter((n) => !n.shape && (graph.outgoing.get(n.id)?.length ?? 0) >= 3);
  let time = 0, stuck = 0, speed = 0;
  for (let k = 0; k < 9; k++) {
    // Let the test runner hear from us: a minute without a word and it gives this file up.
    await new Promise((done) => setTimeout(done, 0));
    const at = junctions[Math.floor(((k + 0.5) / 9) * junctions.length)];
    const traffic = new TrafficSystem(new THREE.Scene(), graph, cars, () => 0, {
      seed: 11 + k,
      always: TOWN_SERVICES,
      metresPerCar,
      profile: name === 'northridge' || name === 'northpass' ? CURBSIDE_COUNTRY_TRAFFIC : name === 'sterling' ? CURBSIDE_PORT_TRAFFIC : name === 'palmera' ? CURBSIDE_RESORT_TRAFFIC : CURBSIDE_CITY_TRAFFIC,
      physics: {
        specFor: (a) => VEHICLE_SPECS[a as VehicleArchetype],
        bodyFor: (a) => VEHICLE_BODIES[a as VehicleArchetype],
        healthFor: (a) => VEHICLE_HEALTH[a as VehicleArchetype],
      },
    });
    // Whoever looks on stands at a corner, off the roads: cars rightly wait for somebody who stands in one.
    const off = ([x, z]: number[]) => Math.min(...graph.edges.map((e) => {
      const p = graph.nodes[e.from], along = (x - p.x) * e.dx + (z - p.z) * e.dz;
      return along < -e.roadWidth / 2 || along > e.length + e.roadWidth / 2 ? Infinity : Math.abs((x - p.x) * e.dz - (z - p.z) * e.dx) - e.roadWidth / 2;
    }));
    const corners = [[14, 14], [-14, 14], [14, -14], [-14, -14]].map(([x, z]) => [at.x + x, at.z + z]);
    const [ex, ez] = corners.find((c) => off(c) > 2) ?? corners.reduce((a, b) => (off(b) > off(a) ? b : a));
    const eye = new THREE.Vector3(ex, 0, ez);
    const still = new Map<number, number>();
    for (let t = 0; t < 120; t += DT) {
      traffic.update(DT, t, eye);
      traffic.consumeEvents();
      for (const a of traffic.agents) {
        if (a.away || a.parked || a.wrecked || Math.hypot(a.x - eye.x, a.z - eye.z) > 140) {
          still.delete(a.id);
          continue;
        }
        const s = Math.abs(a.speed) < 0.5 ? (still.get(a.id) ?? 0) + DT : 0;
        still.set(a.id, s);
        // The first while is them finding their places.
        if (t < 40) continue;
        time += DT;
        speed += Math.abs(a.speed) * DT;
        if (s > 20) stuck += DT;
      }
    }
  }
  return { stuck: stuck / time, speed: speed / time };
}

/**
 * Before 0.99.21 cars on Northridge stood over 20 s for some 40 % of the time, moving at about 1 m/s on average.
 * One test file per map (`trafficJams.<map>.test.ts`), so the maps run side by side: each is minutes of traffic.
 */
export async function expectTrafficToMove(name: string, cars: number, metresPerCar: number): Promise<void> {
  const { stuck, speed } = await jams(name, cars, metresPerCar);
  if (process.env.JAM_LOG) console.log('##', name, stuck.toFixed(3), speed.toFixed(2));
  expect(stuck).toBeLessThan(0.14);
  expect(speed).toBeGreaterThan(3.2);
}
