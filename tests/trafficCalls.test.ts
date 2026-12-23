import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { ParticleSystem } from '../src/index';
import { DynamicFlashLights } from '../src/kits/stylized';
import { RoadGraph, SidewalkCrowdSim, TrafficSystem, type TrafficAgent } from '../src/kits/urban';
import { LivingCityDirector } from '../examples/curbside-city/livingCity';
import { CURBSIDE_CROWD_PROFILE } from '../examples/curbside-city/crowdProfile';
import { CURBSIDE_CITY_TRAFFIC, CURBSIDE_COUNTRY_TRAFFIC, TOWN_SERVICES } from '../examples/curbside-city/trafficProfile';

const DT = 1 / 30;

function town(name: string, seed = 5) {
  const map = JSON.parse(readFileSync(`examples/public/assets/curbside/maps/${name}.json`, 'utf8'));
  const graph = RoadGraph.fromNetwork(map.roads.nodes, map.roads.edges);
  const traffic = new TrafficSystem(new THREE.Scene(), graph, 40, () => 0, {
    seed,
    always: TOWN_SERVICES,
    profile: name === 'northridge' ? CURBSIDE_COUNTRY_TRAFFIC : CURBSIDE_CITY_TRAFFIC,
  });
  return { graph, traffic };
}

/** How far (x, z) is outside the nearest carriageway, m (0 on it), junction corners included. */
function offRoad(graph: RoadGraph, a: TrafficAgent): number {
  let best = Infinity;
  for (const e of graph.edges) {
    const n = graph.nodes[e.from];
    const rx = a.x - n.x, rz = a.z - n.z;
    const along = Math.max(0, Math.min(e.length, rx * e.dx + rz * e.dz));
    best = Math.min(best, Math.hypot(rx - e.dx * along, rz - e.dz * along) - e.roadWidth / 2);
  }
  return Math.max(0, best);
}

describe('call-outs go by road', () => {
  for (const name of ['city', 'lowkey', 'northridge']) {
    it(`${name}: ambulances, fire engines and tow trucks reach their calls without leaving the carriageway`, () => {
      const { graph, traffic } = town(name);
      const kinds = ['ambulance', 'firetruck', 'tow_truck'] as const;
      let sent = 0, arrived = 0, worst = 0, jump = 0;
      let time = 0;
      for (let n = 0; n < 12; n++) {
        const edge = graph.edges[(n * 97 + 31) % graph.edges.length];
        const at = graph.lanePosition(edge, 0.5, n % 3 === 0 ? 7 : 2.6);
        const eye = new THREE.Vector3(at.x, 0, at.z);
        const kind = kinds[n % 3];
        const car = traffic.dispatch(kind, at.x, at.z, { fromX: at.x, fromZ: at.z, emergency: kind !== 'tow_truck', short: kind === 'firetruck' ? 10 : 0 });
        if (!car) continue;
        sent++;
        let was = { x: car.x, z: car.z };
        let t = 0;
        // The player stands well clear of the road, so traffic isn't held up by them.
        eye.x += 15;
        for (; t < (kind === 'tow_truck' ? 75 : 45) && !car.call?.onScene; t += DT) {
          time += DT;
          traffic.update(DT, time, eye);
          if (!car.call) break;
          worst = Math.max(worst, offRoad(graph, car));
          jump = Math.max(jump, Math.hypot(car.x - was.x, car.z - was.z));
          was = { x: car.x, z: car.z };
        }
        if (car.call?.onScene) {
          arrived++;
          expect(Math.hypot(car.x - at.x, car.z - at.z)).toBeLessThan(23);
        }
        traffic.endCall(car);
      }
      expect(sent).toBeGreaterThanOrEqual(8);
      // The rest sit in a jam, or were knocked off their way.
      expect(arrived / sent).toBeGreaterThan(0.6);
      expect(worst).toBeLessThan(0.8);
      expect(jump).toBeLessThan(1.6);
    }, 30000);
  }

  it('a tow truck goes round the wreck and stops ahead of it', () => {
    let sent = 0;
    let arrived = 0;
    for (let n = 1; n < 17; n++) {
      const { graph, traffic } = town('city', 5 + n);
      const edge = graph.edges[(n * 97 + 31) % graph.edges.length];
      const at = graph.lanePosition(edge, 0.5, 2.6);
      const eye = new THREE.Vector3(at.x + 15, 0, at.z);
      traffic.update(DT, 0, eye);
      const wreck = traffic.agents.find((a) => a.archetype === 'sedan' && !a.parked)!;
      Object.assign(wreck, { sceneLocked: true, wrecked: true, speed: 0, x: at.x, z: at.z, yaw: Math.atan2(edge.dx, edge.dz) });
      const truck = traffic.dispatch('tow_truck', at.x, at.z, { fromX: at.x, fromZ: at.z, short: -7, maxOff: 5 });
      if (!truck) continue;
      sent++;
      let near = Infinity;
      for (let t = 0; t < 45 && truck.call && !truck.call.onScene; t += DT) {
        traffic.update(DT, t, eye);
        near = Math.min(near, Math.hypot(truck.x - at.x, truck.z - at.z));
      }
      expect(near).toBeGreaterThan(2.1);
      if (!truck.call?.onScene) continue; // stuck in the jam the wreck made: it is let go in time
      arrived++;
      expect((truck.x - at.x) * edge.dx + (truck.z - at.z) * edge.dz).toBeGreaterThan(5.5);
    }
    expect(sent).toBeGreaterThanOrEqual(13);
    expect(arrived / sent).toBeGreaterThanOrEqual(0.5);
  }, 30000);

  it('a wreck is put out or towed away by road, start to finish', () => {
    const { graph, traffic } = town('city');
    const scene = new THREE.Scene();
    const crowd = new SidewalkCrowdSim(graph, 8, { seed: 11, profile: CURBSIDE_CROWD_PROFILE });
    const director = new LivingCityDirector(scene);
    const particles = new ParticleSystem(scene, 64, 64);
    const flashes = new DynamicFlashLights();
    const edge = graph.edges.filter((e) => e.length > 60)[200];
    const at = graph.lanePosition(edge, 0.5, 2.6);
    const eye = new THREE.Vector3(at.x + 15, 0, at.z + 15);
    traffic.update(DT, 0, eye);
    const wreck = traffic.agents.find((a) => a.archetype === 'sedan')!;
    const seen = new Set<string>();
    let worst = 0;
    let hauled = 0;
    for (let t = 0; t < 150; t += DT) {
      if (seen.size === 0) {
        Object.assign(wreck, { x: at.x, z: at.z, yaw: Math.atan2(edge.dx, edge.dz), speed: 0, wrecked: true });
      }
      traffic.update(DT, t, eye);
      director.stepCityLife({
        dt: DT, simTime: t, hour: 15, night: 0, playerX: eye.x, playerZ: eye.z, playerInCar: false, playerSpeed: 0,
        playerCarArch: 'sports', sunDir: new THREE.Vector3(0, 1, 0), graph, traffic, crowd, pedModels: [], particles, flashes,
        surfaceY: () => 0, restorePedLook: () => {},
      });
      const sc = director.activeScenes.find((s) => s.targetWreckId === wreck.id);
      if (!sc) continue;
      seen.add(`${sc.kind} ${sc.phase}`);
      const car = traffic.agents[sc.carIds[0]];
      worst = Math.max(worst, offRoad(graph, car));
      if (sc.kind === 'tow' && sc.phase === 'depart' && sc.timer > 0) {
        hauled = Math.max(hauled, Math.hypot(wreck.x - at.x, wreck.z - at.z));
        expect(Math.hypot(wreck.x - car.x, wreck.z - car.z)).toBeLessThan(7);
      }
    }
    expect([...seen].some((s) => s.endsWith('onsite')), [...seen].join()).toBe(true);
    expect(worst).toBeLessThan(0.8);
    if (seen.has('tow depart')) expect(hauled).toBeGreaterThan(20);
    expect(wreck.sceneLocked).toBe(false);
  });

  it('a pursuit stays on the suspect by road', () => {
    const { graph, traffic } = town('city');
    const suspect = traffic.agents.find((a) => a.archetype === 'sports' || a.archetype === 'sedan')!;
    const cop = traffic.agents.find((a) => a !== suspect && !a.parked)!;
    suspect.panicTimer = 25;
    suspect.maxSpeed = 17.5;
    traffic.pursue(cop, suspect, 11);
    cop.maxSpeed = 24;
    cop.emergency = true;
    let worst = 0;
    for (let t = 0; t < 20; t += DT) {
      traffic.update(DT, t);
      worst = Math.max(worst, offRoad(graph, cop));
    }
    expect(worst).toBeLessThan(0.8);
    expect(Math.hypot(cop.x - suspect.x, cop.z - suspect.z)).toBeLessThan(70);
  });

  it('lets the car go afterwards', () => {
    const { graph, traffic } = town('city');
    const p = graph.lanePosition(graph.edges[40], 0.5);
    const car = traffic.dispatch('ambulance', p.x, p.z, { fromX: p.x, fromZ: p.z, emergency: true })!;
    expect(car.emergency).toBe(true);
    traffic.endCall(car);
    expect(car.call).toBeNull();
    expect(car.emergency).toBe(false);
  });
});
