/** Cars that used to stand for good on a narrow road: beside a parked car, and behind each other before a barrier. */
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { bodyOverlap } from '../src/ai/traffic';
import { RoadGraph, TrafficSystem, type RoadEdge, type TrafficAgent } from '../src/kits/urban';
import type { VehicleArchetype } from '../examples/curbside-city/economy';
import { placeFor } from '../examples/curbside-city/places';
import { VEHICLE_BODIES, VEHICLE_HEALTH, VEHICLE_SPECS } from '../examples/curbside-city/vehicles';

const DT = 1 / 30;
const FAR = new THREE.Vector3(60, 0, 150);

/** Cars of these kinds on `graph`, and `parked` at its kerbs. */
function cars(graph: RoadGraph, kinds: VehicleArchetype[], parked = 0): TrafficSystem {
  const traffic = new TrafficSystem(new THREE.Scene(), graph, kinds.length, () => 0, {
    seed: 3, profile: placeFor('northridge').streets.traffic, always: kinds, parkedCount: parked,
    physics: {
      specFor: (a) => VEHICLE_SPECS[a as VehicleArchetype],
      bodyFor: (a) => VEHICLE_BODIES[a as VehicleArchetype],
      healthFor: (a) => VEHICLE_HEALTH[a as VehicleArchetype],
    },
  });
  // The population settles about the player in its first step.
  traffic.update(DT, 0, FAR);
  return traffic;
}

const put = (traffic: TrafficSystem, a: TrafficAgent, e: RoadEdge, t: number): void =>
  (traffic as unknown as { placeOnLane(a: TrafficAgent, e: RoadEdge, t: number): void }).placeOnLane(a, e, t);

describe('a wide vehicle on a street with cars at the kerb', () => {
  // Straight, and round a bend laid in short pieces.
  const roads = {
    straight: { via: undefined, width: 11 },
    bend: { via: [[25, 100], [25, 200]] as [number, number][], width: 12 },
  };
  for (const [name, { via, width }] of Object.entries(roads)) {
    for (const kind of ['tow_truck', 'ambulance', 'firetruck'] as const) {
      it(`${kind}, ${name}: drives past them without stopping, on its own side and clear of them`, () => {
        // Nobody parks near a road's end: it goes on at both.
        const ends = [{ id: 'a0', x: 0, z: -100 }, { id: 'a', x: 0, z: 0 }, { id: 'b', x: 0, z: 300 }, { id: 'b0', x: 0, z: 400 }];
        const graph = RoadGraph.fromNetwork(ends, [{ a: 'a', b: 'b', width, via }, { a: 'a0', b: 'a', width }, { a: 'b', b: 'b0', width }]);
        const traffic = cars(graph, [kind], 6);
        const a = traffic.agents.find((x) => x.archetype === kind && !x.parked)!;
        const first = graph.edges.find((e) => e.from === 1)!;
        put(traffic, a, first, first.length > 100 ? 0.05 : 0.3);
        const parked = traffic.agents.filter((x) => x.parked);
        expect(parked.length).toBe(6);
        let slowest = Infinity, near = 0;
        for (let t = 0; t < 60 && a.z < 236; t += DT) {
          traffic.update(DT, t, FAR);
          expect(a.loose, `knocked itself off its lane at z ${a.z.toFixed(0)}`).toBe(false);
          if (t > 3) slowest = Math.min(slowest, a.speed);
          if (!a.inTurn) near = Math.max(near, 2.6 - a.laneOffset);
          for (const p of parked) expect(bodyOverlap(a.x, a.z, a.yaw, a.sim.body!, p.x, p.z, p.yaw, p.sim.body!)).toBeLessThanOrEqual(0);
        }
        expect(a.z).toBeGreaterThan(235);
        expect(parked.filter((p) => p.z < a.z).length).toBeGreaterThanOrEqual(4);
        expect(slowest).toBeGreaterThan(2);
        expect(near).toBeLessThan(1.4);
        traffic.dispose();
      });
    }
  }
});

describe('before a barrier', () => {
  const graph = RoadGraph.fromNetwork(
    [{ id: 'a', x: 0, z: 0 }, { id: 'b', x: 0, z: 200, barrier: true }, { id: 'c', x: -200, z: 0 }, { id: 'd', x: 200, z: 0 }],
    [{ a: 'a', b: 'b', width: 14 }, { a: 'a', b: 'c', width: 14 }, { a: 'a', b: 'd', width: 14 }],
  );
  const up = graph.edges.find((e) => graph.nodes[e.to].closed)!;

  it('one that came onto the road ahead of whoever was next turns first, and both are gone again', () => {
    const traffic = cars(graph, ['pickup', 'van']);
    const [first, second] = traffic.agents;
    const seen = new Set<TrafficAgent>();
    second.away = true;
    second.x = second.z = 1e6;
    put(traffic, first, up, 0.6);
    let gone = Infinity;
    for (let t = 0; t < 90 && gone === Infinity; t += DT) {
      if (Math.abs(t - 0.5) < DT / 2) {
        second.away = false;
        put(traffic, second, up, 0.82);
      }
      traffic.update(DT, t, FAR);
      for (const a of [first, second]) if (traffic.turningRound(a)) seen.add(a);
      if (seen.size === 2 && [first, second].every((a) => a.edge !== up && !traffic.turningRound(a))) gone = t;
    }
    expect([...seen]).toEqual([second, first]);
    expect(gone).toBeLessThan(80);
    traffic.dispose();
  });
});
