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

function town(seed: number) {
  const map = JSON.parse(readFileSync('examples/public/assets/curbside/maps/city.json', 'utf8'));
  const graph = RoadGraph.fromNetwork(map.roads.nodes, map.roads.edges);
  const traffic = new TrafficSystem(new THREE.Scene(), graph, 60, () => 0, { seed, always: TOWN_SERVICES, profile: CURBSIDE_CITY_TRAFFIC });
  const crowd = new SidewalkCrowdSim(graph, 40, { seed, profile: CURBSIDE_CROWD_PROFILE });
  const scene = new THREE.Scene();
  const director = new LivingCityDirector(scene);
  const long = graph.edges.filter((e) => e.length > 60);
  const at = graph.lanePosition(long[(seed * 53) % long.length], 0.5, 2.6);
  const eye = new THREE.Vector3(at.x + 6, 0, at.z + 6);
  crowd.seedAround(eye.x, eye.z);
  const deps = {
    dt: DT, simTime: 0, hour: 15, night: 0, playerX: eye.x, playerZ: eye.z, playerInCar: false, playerSpeed: 0,
    playerCarArch: 'sedan', sunDir: new THREE.Vector3(0, 1, 0), graph, traffic, crowd, pedModels: [],
    particles: new ParticleSystem(scene, 64, 64), flashes: new DynamicFlashLights(), surfaceY: () => 0, restorePedLook: () => {},
  } as CityLifeStepDeps;
  (director as unknown as { nextAmbientTimer: number }).nextAmbientTimer = Infinity;
  const step = () => {
    deps.simTime += DT;
    traffic.update(DT, deps.simTime, eye);
    crowd.update(DT, deps.simTime, 15, 0, { x: eye.x, z: eye.z, inCar: false, alive: true }, [], null);
    director.stepCityLife(deps);
  };
  const run = (seconds: number, until?: () => boolean): boolean => {
    for (let t = 0; t < seconds; t += DT) {
      step();
      if (until?.()) return true;
    }
    return false;
  };
  run(6);
  const start = (d: CityLifeStepDeps, k: Kind) => (director as unknown as { startAmbient(k: Kind, d: CityLifeStepDeps): ActiveCityScene | null }).startAmbient(k, d);
  /** Try until there is somebody about for it. */
  const begin = (kind: Kind): ActiveCityScene | null => {
    for (let k = 0; k < 90; k++) {
      const sc = start(deps, kind);
      if (sc) return sc;
      run(0.5);
    }
    return null;
  };
  return { graph, traffic, crowd, director, eye, deps, run, begin };
}
type Town = ReturnType<typeof town>;

/** Every stage a row went through, and that it ended with nobody and nothing still held. */
function playOut(t: Town, sc: ActiveCityScene, seconds = 160): string[] {
  const stages: string[] = [];
  const cars = [...sc.row!.cars];
  const people = new Set<number>();
  t.run(seconds, () => {
    if (stages.at(-1) !== sc.row!.stage) stages.push(sc.row!.stage);
    for (const id of sc.pedIds) people.add(id);
    return !t.director.activeScenes.includes(sc);
  });
  expect(t.director.activeScenes.includes(sc), stages.join(' ')).toBe(false);
  const held = (id: number, key: 'carIds' | 'pedIds') => t.director.activeScenes.some((s) => s[key].includes(id) || s.targetWreckId === id || s.targetPatientId === id);
  for (const id of cars) if (!held(id, 'carIds')) expect(t.traffic.agents[id].sceneLocked, stages.join(' ')).toBe(false);
  // Some have stopped for a chat, or are at one of the town's places, since.
  const busy = (id: number) => held(id, 'pedIds') || t.director.footLife.chats.some((c) => c.a.id === id || c.b.id === id) ||
    t.director.footLife.jaywalkers.some((j) => j.p.id === id) || t.director.placeLife.spots.some((o) => [...o.crew, ...o.queue].some((p) => p.id === id));
  for (const id of people) if (!busy(id)) expect(t.crowd.pedestrians[id].sceneLocked).toBe(false);
  return stages;
}

describe('rows in the street', () => {
  it('a driver runs into the car in front; both get out, have words, and the road is cleared', () => {
    let words = 0;
    for (const seed of [1, 2, 3, 4]) {
      const t = town(seed);
      let bumps = 0;
      t.deps.onBump = (a, b, impact) => {
        bumps++;
        expect(impact).toBeGreaterThan(1);
        // Touching, not inside each other.
        expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(3);
      };
      const sc = t.begin('crash');
      if (!sc) continue;
      const stages = playOut(t, sc);
      if (process.env.ROW_LOG) console.log(seed, stages.join(' '));
      if (stages.includes('words')) {
        words++;
        expect(bumps).toBe(1);
      }
    }
    expect(words).toBeGreaterThanOrEqual(2);
  }, 60000);

  it('road rage ends in a row between the drivers, or a chase', () => {
    let done = 0;
    for (const seed of [1, 2, 3, 4, 5]) {
      const t = town(seed);
      const sc = t.begin('road_rage');
      if (!sc) continue;
      const stages = playOut(t, sc);
      if (process.env.ROW_LOG) console.log(seed, stages.join(' '));
      if (stages.includes('words') || stages.includes('chase')) done++;
    }
    expect(done).toBeGreaterThanOrEqual(2);
  }, 60000);

  it('two people fall out on the pavement, it comes to blows, and somebody comes off worse', () => {
    let punches = 0;
    let worse = 0;
    for (const seed of [1, 2, 3, 4]) {
      const t = town(seed);
      t.deps.onPunch = () => { punches++; };
      const sc = t.begin('street_fight');
      if (!sc) continue;
      sc.row!.fightAt = 2;
      const pair = [...sc.pedIds].map((id) => t.crowd.pedestrians[id]);
      t.run(40, () => {
        if (pair.some((p) => p.mode !== 'walk')) worse++;
        return pair.some((p) => p.mode !== 'walk') || !t.director.activeScenes.includes(sc);
      });
      playOut(t, sc);
    }
    if (process.env.ROW_LOG) console.log('fight', punches, worse);
    expect(punches).toBeGreaterThan(8);
    expect(worse).toBeGreaterThanOrEqual(2);
  }, 60000);

  it('the player’s crash: the driver stops, comes over for a word, and the car is not left in the road', () => {
    const t = town(2);
    const a = t.traffic.agents.find((o) => !o.parked && !o.away && !o.isPolice && !o.emergency && !o.call && ['sedan', 'compact', 'pickup', 'van', 'taxi'].includes(o.archetype) && Math.hypot(o.x - t.eye.x, o.z - t.eye.z) < 90)!;
    expect(t.director.rows.adopt(a, 1)).toBe(false);
    expect(t.director.rows.adopt(a, 0)).toBe(true);
    t.run(1);
    const sc = t.director.activeScenes.find((s) => s.kind === 'crash')!;
    expect(sc.row!.mine).toBe(true);
    expect(playOut(t, sc)).toContain('words');
  }, 60000);
});

describe('life on foot', () => {
  it('officers on the beat break up a fight they come across', () => {
    const t = town(3);
    const beat = t.begin('foot_patrol')!;
    expect(beat.pedIds).toHaveLength(2);
    const fight = t.begin('street_fight')!;
    fight.row!.words = 60;
    fight.row!.fightAt = Infinity;
    const lead = t.crowd.pedestrians[beat.pedIds[0]];
    const mate = t.crowd.pedestrians[beat.pedIds[1]];
    Object.assign(lead, { x: fight.x + 20, z: fight.z });
    Object.assign(mate, { x: fight.x + 21, z: fight.z });
    beat.x = lead.x;
    beat.z = lead.z;
    expect(t.run(30, () => fight.row!.stage === 'telling')).toBe(true);
  }, 30000);

  it('a shoplifter runs with the guard after them; stopped, the guard comes over', () => {
    const t = town(1);
    const sc = t.begin('shoplifter')!;
    const [thief, guard] = sc.pedIds.map((id) => t.crowd.pedestrians[id]);
    const from = { x: thief.x, z: thief.z };
    t.run(4);
    expect(Math.hypot(thief.x - from.x, thief.z - from.z)).toBeGreaterThan(6);
    t.crowd.hurtPed(thief, 100, guard.x, guard.z, 2);
    thief.suspect = false;
    expect(t.run(12, () => sc.stage === 2)).toBe(true);
  }, 30000);

  it('a pickpocket takes something, and gives it back when caught', () => {
    const t = town(2);
    t.deps.lift = () => 30;
    const sc = t.begin('pickpocket')!;
    expect(t.run(20, () => sc.stage === 1)).toBe(true);
    const p = t.crowd.pedestrians[sc.pedIds[0]];
    expect(p.suspect).toBe(true);
    t.crowd.hurtPed(p, 100, t.eye.x, t.eye.z, 2);
    expect(t.director.stepCityLife(t.deps).resolved?.reward).toBe(30);
  }, 30000);

  it('people stop to chat and cross where they shouldn’t, and go on their way after', () => {
    let chats = 0;
    let over = 0;
    for (const seed of [1, 2, 3]) {
      const t = town(seed);
      const met = new Set<unknown>();
      const crossed = new Set<number>();
      t.run(90, () => {
        for (const c of t.director.footLife.chats) if (c.met) met.add(c);
        for (const j of t.director.footLife.jaywalkers) if (j.over) crossed.add(j.p.id);
        return false;
      });
      chats += met.size;
      over += crossed.size;
      const busy = new Set([...t.director.placeLife.spots.flatMap((o) => [...o.crew, ...o.queue].map((p) => p.id)), ...t.director.activeScenes.flatMap((s) => s.pedIds), ...t.director.footLife.chats.flatMap((c) => [c.a.id, c.b.id]), ...t.director.footLife.jaywalkers.map((j) => j.p.id)]);
      expect(t.crowd.pedestrians.filter((p) => p.sceneLocked && !busy.has(p.id))).toHaveLength(0);
    }
    if (process.env.ROW_LOG) console.log('chats', chats, 'over', over);
    expect(chats).toBeGreaterThan(2);
    expect(over).toBeGreaterThan(2);
  }, 60000);
});
