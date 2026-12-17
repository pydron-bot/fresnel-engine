import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { wrapVehicleAngle as wrapAngle } from '../src/index';
import { RoadGraph, TrafficSystem, type CityMapFile } from '../src/kits/urban/index';
import { VEHICLE_BODIES, VEHICLE_HEALTH, VEHICLE_SPECS } from '../examples/curbside-city/vehicles';
import type { VehicleArchetype } from '../examples/curbside-city/economy';
import { CURBSIDE_CITY_TRAFFIC } from '../examples/curbside-city/trafficProfile';
import { CurbsidePursuitAI, collideCurbsideCars, createPhysicsCar, stepCurbsideCar, type PhysicsCarState } from '../examples/curbside-city/curbsidePhysics';

/**
 * 6.6.1: police pursuit steering, headless. Four cruisers chase a car through the City's dense traffic (the quarry
 * is a lane-following traffic car, so it brakes, queues and turns): how often each cruiser's wheel swaps sides, and
 * whether any goes round in circles.
 */
const DT = 1 / 60;

export interface PursuitStats {
  maxFlipRate: number;
  meanFlipRate: number;
  circling: number;
  steps: number;
}

export function runPursuit(seconds: number, seed = 7): PursuitStats {
  const map = JSON.parse(readFileSync(resolve(__dirname, '../examples/public/assets/curbside/maps/city.json'), 'utf8')) as CityMapFile;
  const graph = RoadGraph.fromNetwork(map.roads.nodes, map.roads.edges);
  const traffic = new TrafficSystem(new THREE.Scene(), graph, 96, () => 0, {
    profile: CURBSIDE_CITY_TRAFFIC,
    parkedCount: 0,
    seed,
    physics: {
      specFor: (a) => VEHICLE_SPECS[a as VehicleArchetype],
      bodyFor: (a) => VEHICLE_BODIES[a as VehicleArchetype],
      healthFor: (a) => VEHICLE_HEALTH[a as VehicleArchetype],
    },
  });
  traffic.update(DT, 0);
  const quarry = traffic.agents.find((a) => a.archetype === 'sedan' && a.edge.length > 100) ?? traffic.agents[0];
  quarry.maxSpeed = 16;
  const cops: { car: PhysicsCarState; ai: CurbsidePursuitAI; flips: number; last: number; turned: number; wx: number; wz: number; wt: number }[] = [];
  for (let k = 0; k < 4; k++) {
    const back = 25 + k * 12;
    const car = createPhysicsCar('police', quarry.x - Math.sin(quarry.yaw) * back, quarry.z - Math.cos(quarry.yaw) * back, quarry.yaw);
    const ai = new CurbsidePursuitAI();
    ai.reset(null);
    cops.push({ car, ai, flips: 0, last: 0, turned: 0, wx: car.x, wz: car.z, wt: 0 });
  }
  let circling = 0;
  const others: { x: number; z: number }[] = [];
  const steps = Math.round(seconds / DT);
  for (let f = 0; f < steps; f++) {
    const t = f * DT;
    const player = new THREE.Vector3(quarry.x, 0, quarry.z);
    traffic.externalBodies = cops.map((c) => c.car);
    traffic.update(DT, t, player, 0.2);
    others.length = 0;
    for (const a of traffic.agents) if (a !== quarry) others.push({ x: a.x, z: a.z });
    for (const c of cops) others.push({ x: c.car.x, z: c.car.z });
    for (let k = 0; k < cops.length; k++) {
      const c = cops[k];
      const q = { x: quarry.x, z: quarry.z, vx: Math.sin(quarry.yaw) * quarry.speed, vz: Math.cos(quarry.yaw) * quarry.speed, heading: quarry.yaw, inCar: true, seen: true, known: true };
      const ctrl = c.ai.step(c.car, q, 3, k, DT, graph, others);
      const prevHeading = c.car.heading;
      stepCurbsideCar(c.car, ctrl, DT);
      for (const a of traffic.agents) {
        const sx = a.sim.x, sz = a.sim.z;
        const hit = collideCurbsideCars(c.car, a.sim, undefined, a.archetype as VehicleArchetype);
        if (hit > 0 || sx !== a.sim.x || sz !== a.sim.z) traffic.wake(a);
      }
      for (let j = 0; j < k; j++) collideCurbsideCars(c.car, cops[j].car);
      const sgn = ctrl.steer > 0.15 ? 1 : ctrl.steer < -0.15 ? -1 : 0;
      if (sgn !== 0) {
        if (c.last !== 0 && sgn !== c.last) c.flips++;
        c.last = sgn;
      }
      c.turned += Math.abs(wrapAngle(c.car.heading - prevHeading));
      c.wt += DT;
      if (c.wt > 20) {
        if (c.turned > Math.PI * 3 && Math.hypot(c.car.x - c.wx, c.car.z - c.wz) < 25) circling++;
        c.wt = 0;
        c.turned = 0;
        c.wx = c.car.x;
        c.wz = c.car.z;
      }
    }
  }
  const rates = cops.map((c) => c.flips / seconds);
  return { maxFlipRate: Math.max(...rates), meanFlipRate: rates.reduce((s, v) => s + v, 0) / rates.length, circling, steps };
}

describe('6.6.1 — police pursuit steering through dense traffic (headless)', () => {
  // 6.6.0 on this run (seed 3, 120 s): the cruisers' wheels swapped sides 1.5 times a second (1.9 the worst), and
  // went round in circles 8 times (a quarry crawling at about 3 m/s flicked them between box and chase each step,
  // the swerve picked a side afresh every step, the aim sat inside their turning circle).
  it('cruisers chasing a car through traffic steer steadily and never circle', () => {
    const st = runPursuit(Number(process.env.PURSUIT_SECONDS ?? 120), Number(process.env.SEED ?? 3));
    if (process.env.DENSE_LOG) console.log(JSON.stringify(st));
    expect(st.circling).toBe(0);
    expect(st.maxFlipRate).toBeLessThan(0.6);
  }, 600000);
});
