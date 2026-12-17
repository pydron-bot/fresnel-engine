import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { RoadGraph, TrafficSystem } from '../src/kits/urban';
import { VEHICLE_BODIES, VEHICLE_HEALTH, VEHICLE_SPECS } from '../examples/curbside-city/vehicles';
import type { VehicleArchetype } from '../examples/curbside-city/economy';
import { CURBSIDE_CITY_TRAFFIC } from '../examples/curbside-city/trafficProfile';

const DT = 1 / 60;
const physics = {
  specFor: (a: string) => VEHICLE_SPECS[a as VehicleArchetype],
  bodyFor: (a: string) => VEHICLE_BODIES[a as VehicleArchetype],
  healthFor: (a: string) => VEHICLE_HEALTH[a as VehicleArchetype],
};

// A small map (Low Key-sized): every lane and parking spot lies within the 62-138 m ring the game asks for.
function smallTown(moving: number, spots: { x: number; z: number; heading: number }[]) {
  const graph = RoadGraph.createGrid({ cols: 2, rows: 2, spacing: 30 });
  return new TrafficSystem(new THREE.Scene(), graph, moving, () => 0, {
    profile: CURBSIDE_CITY_TRAFFIC,
    parkedCount: spots.length,
    parkingSpots: spots,
    physics,
  });
}

describe('a stolen car never stays behind as a duplicate (takeAgent / takeParked)', () => {
  it('a carjacked car with nowhere free to respawn is put away, not left where it stood', () => {
    const traffic = smallTown(2, []);
    const p = new THREE.Vector3(0, 0, 0);
    traffic.update(DT, 0, p);
    const ag = traffic.agents.find((a) => !a.parked)!;
    const [sx, sz] = [ag.x, ag.z];
    traffic.takeAgent(ag, sx, sz, 64, 132);
    expect(ag.x === sx && ag.z === sz).toBe(false);
    if (!ag.away) expect(Math.hypot(ag.x - sx, ag.z - sz)).toBeGreaterThan(20);
  });

  it('a parked car with no other free spot is put away, and comes back once one clears', () => {
    const traffic = smallTown(0, [{ x: 5, z: 5, heading: 0 }]);
    const p = new THREE.Vector3(5, 0, 5);
    traffic.update(DT, 0, p);
    const ag = traffic.agents.find((a) => a.parked)!;
    traffic.takeParked(ag, ag.x, ag.z, 62, 138);
    expect(ag.away).toBe(true);
    // The player drives off: the spot is free again and far enough, so the car returns there.
    const far = new THREE.Vector3(200, 0, 200);
    for (let i = 0; i < 40; i++) traffic.update(DT, i * DT, far);
    expect(ag.away).toBe(false);
    expect([ag.x, ag.z]).toEqual([5, 5]);
  });
});
