import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { ParticleSystem } from '../src/index';
import { DynamicFlashLights } from '../src/kits/stylized';
import { RoadGraph, SidewalkCrowdSim, TrafficSystem } from '../src/kits/urban';
import { LivingCityDirector, type ActiveCityScene, type CityLifeStepDeps } from '../examples/curbside-city/livingCity';
import { CURBSIDE_CROWD_PROFILE } from '../examples/curbside-city/crowdProfile';
import { CURBSIDE_CITY_TRAFFIC, TOWN_SERVICES } from '../examples/curbside-city/trafficProfile';

// Let the test runner hear from us between tests: a minute without a word and it gives this file up.
afterEach(() => new Promise<void>((done) => setTimeout(done, 0)));

const DT = 1 / 30;
type Kind = ActiveCityScene['kind'];

/** A town with somebody watching from beside a road, and nothing starting by itself unless `ambient`. */
function town(seed: number, ambient = false) {
  const map = JSON.parse(readFileSync('examples/public/assets/curbside/maps/city.json', 'utf8'));
  const graph = RoadGraph.fromNetwork(map.roads.nodes, map.roads.edges);
  const traffic = new TrafficSystem(new THREE.Scene(), graph, 40, () => 0, { seed, always: TOWN_SERVICES, profile: CURBSIDE_CITY_TRAFFIC });
  const crowd = new SidewalkCrowdSim(graph, 24, { seed, profile: CURBSIDE_CROWD_PROFILE });
  const scene = new THREE.Scene();
  const director = new LivingCityDirector(scene);
  const long = graph.edges.filter((e) => e.length > 60);
  const edge = long[(seed * 53) % long.length];
  const at = graph.lanePosition(edge, 0.5, 2.6);
  const eye = new THREE.Vector3(at.x + 12, 0, at.z + 12);
  crowd.seedAround(eye.x, eye.z);
  const seen = new Set<string>();
  const deps = {
    dt: DT, simTime: 0, hour: 15, night: 0, playerX: eye.x, playerZ: eye.z, playerInCar: false, playerSpeed: 0,
    playerCarArch: 'sedan', sunDir: new THREE.Vector3(0, 1, 0), graph, traffic, crowd, pedModels: [],
    particles: new ParticleSystem(scene, 64, 64), flashes: new DynamicFlashLights(), surfaceY: () => 0, restorePedLook: () => {},
  } as CityLifeStepDeps;
  if (!ambient) (director as unknown as { nextAmbientTimer: number }).nextAmbientTimer = Infinity;
  traffic.update(DT, 0, eye);
  const run = (seconds: number, until?: () => boolean): boolean => {
    for (let t = 0; t < seconds; t += DT) {
      deps.simTime += DT;
      traffic.update(DT, deps.simTime, eye);
      crowd.update(DT, deps.simTime, 15, 0, { x: eye.x, z: eye.z, inCar: false, alive: true }, [], null);
      director.stepCityLife(deps);
      for (const s of director.activeScenes) seen.add(`${s.kind} ${s.phase}`);
      if (until?.()) return true;
    }
    return false;
  };
  const begin = (kind: Kind) => (director as unknown as { startAmbient(k: Kind, d: CityLifeStepDeps): ActiveCityScene | null }).startAmbient(kind, deps);
  return { graph, traffic, crowd, director, edge, at, eye, seen, deps, run, begin };
}

/** How many of a few towns `job` comes off in: traffic decides who gets through. */
const comesOff = (seeds: number[], job: (t: ReturnType<typeof town>) => boolean): number => seeds.filter((s) => job(town(s))).length;

describe('the town’s services', () => {
  it('an ambulance crew of two treats someone knocked out, walks them over and drives off', () => {
    const n = comesOff([1, 2, 3, 4], (t) => {
      const p = t.crowd.pedestrians[0];
      Object.assign(p, { x: t.at.x + 3, z: t.at.z + 3, mode: 'down', ko: true, injured: true, timer: 8, hp: 0 });
      let crew = 0;
      const gone = t.run(75, () => {
        const sc = t.director.activeScenes.find((s) => s.kind === 'medics');
        if (sc?.phase === 'onsite') crew = Math.max(crew, sc.pedIds.length);
        return t.seen.has('medics depart') && p.mode === 'walk' && !p.sceneLocked;
      });
      if (gone) expect(crew).toBe(2);
      return gone && !p.injured;
    });
    expect(n).toBeGreaterThanOrEqual(2);
  }, 60000);

  it('a wreck burns until it is put out, and then a tow truck takes it', () => {
    let burning = 0;
    const n = comesOff([1, 2, 3, 4], (t) => {
      const wreck = t.traffic.agents.find((a) => a.archetype === 'sedan' && !a.parked)!;
      t.traffic.standOnLane(wreck, t.edge, 0.5);
      wreck.sceneLocked = false;
      wreck.wrecked = true;
      const out = t.run(80, () => {
        const sc = t.director.activeScenes.find((s) => s.kind === 'fire_call');
        if (sc?.phase === 'onsite' && !sc.clock) burning = Math.max(burning, wreck.wreckAge);
        return t.seen.has('fire_call depart');
      });
      if (out) expect(wreck.wreckAge).toBeGreaterThanOrEqual(25);
      return out && t.run(90, () => t.seen.has('tow depart'));
    });
    expect(burning).toBeLessThan(5);
    expect(n).toBeGreaterThanOrEqual(2);
  }, 90000);

  it('a car left empty in the road is towed away', () => {
    const n = comesOff([1, 2, 3, 4], (t) => {
      const car = t.traffic.agents.find((a) => a.archetype === 'sedan' && !a.parked)!;
      t.traffic.standOnLane(car, t.edge, 0.5);
      car.sceneLocked = false;
      car.occupied = false;
      return t.run(90, () => t.seen.has('tow depart'));
    });
    expect(n).toBeGreaterThanOrEqual(2);
  }, 60000);

  it('the police run a mugger down and drive them away', () => {
    const n = comesOff([1, 2, 3, 4], (t) => {
      const sc = t.begin('mugging');
      if (!sc) return false;
      const mugger = t.crowd.pedestrians[sc.pedIds[0]];
      let held = false;
      return t.run(110, () => {
        const patrol = t.director.activeScenes.find((s) => s.kind === 'patrol');
        held ||= patrol?.pedIds.includes(mugger.id) ?? false;
        return held && t.seen.has('patrol depart');
      });
    });
    expect(n).toBeGreaterThanOrEqual(2);
  }, 60000);

  it('a chase ends with the driver pulled over and arrested, and the car left for the tow truck', () => {
    const n = comesOff([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], (t) => {
      const sc = t.begin('chase');
      if (!sc) return false;
      const suspect = t.traffic.agents[sc.carIds[0]];
      const over = t.run(80, () => t.seen.has('chase depart') && !t.director.activeScenes.includes(sc));
      return over && !suspect.occupied;
    });
    expect(n).toBeGreaterThanOrEqual(3);
  }, 60000);

  it('leaves nobody and nothing held once it is all over', () => {
    const t = town(7, true);
    t.run(150);
    (t.director as unknown as { nextAmbientTimer: number }).nextAmbientTimer = Infinity;
    t.run(150, () => t.director.activeScenes.length === 0);
    expect(t.director.activeScenes.map((s) => s.kind)).toEqual([]);
    expect(t.traffic.agents.filter((a) => a.sceneLocked).length).toBe(0);
    // People stopped for a chat, or crossing, are nobody's leftovers.
    const { chats, jaywalkers } = t.director.footLife;
    const about = new Set([...chats.flatMap((c) => [c.a.id, c.b.id]), ...jaywalkers.map((j) => j.p.id)]);
    expect(t.crowd.pedestrians.filter((p) => p.sceneLocked && !about.has(p.id)).length).toBe(0);
  }, 60000);

  it('has no buskers, buses or bin lorries in a mountain valley', () => {
    const t = town(9, true);
    t.deps.mountain = true;
    t.run(200);
    const kinds = [...t.seen].map((s) => s.split(' ')[0]);
    expect(kinds.length).toBeGreaterThan(0);
    for (const k of ['mugging', 'busker', 'ice_cream', 'bus_stop', 'bin_day']) expect(kinds).not.toContain(k);
  }, 60000);
});
