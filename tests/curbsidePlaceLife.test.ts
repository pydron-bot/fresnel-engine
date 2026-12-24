import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { ParticleSystem } from '../src/index';
import { DynamicFlashLights } from '../src/kits/stylized';
import { RoadGraph, SidewalkCrowdSim, TrafficSystem } from '../src/kits/urban';
import { LivingCityDirector, type ActiveCityScene, type CityLifeStepDeps, type CurbsideMapId } from '../examples/curbside-city/livingCity';
import { placesOf } from '../examples/curbside-city/placeLife';
import { CURBSIDE_CROWD_PROFILE } from '../examples/curbside-city/crowdProfile';
import { CURBSIDE_CITY_TRAFFIC, CURBSIDE_COUNTRY_TRAFFIC, TOWN_SERVICES, VALLEY_SERVICES } from '../examples/curbside-city/trafficProfile';

// Let the test runner hear from us between tests: a minute without a word and it gives this file up.
afterEach(() => new Promise<void>((done) => setTimeout(done, 0)));

const DT = 1 / 30;

function world(id: CurbsideMapId, seed: number, at?: { x: number; z: number }, cars = 60) {
  const map = JSON.parse(readFileSync(`examples/public/assets/curbside/maps/${id}.json`, 'utf8'));
  const graph = RoadGraph.fromNetwork(map.roads.nodes, map.roads.edges);
  const valley = id === 'northridge';
  const traffic = new TrafficSystem(new THREE.Scene(), graph, cars, () => 0, { seed, always: valley ? VALLEY_SERVICES : TOWN_SERVICES, profile: valley ? CURBSIDE_COUNTRY_TRAFFIC : CURBSIDE_CITY_TRAFFIC });
  const crowd = new SidewalkCrowdSim(graph, 60, { seed, profile: CURBSIDE_CROWD_PROFILE });
  const scene = new THREE.Scene();
  const director = new LivingCityDirector(scene);
  const long = graph.edges.filter((e) => e.length > (id === 'lowkey' ? 15 : 60));
  const mid = graph.lanePosition(long[(seed * 53) % long.length], 0.5, 2.6);
  const eye = new THREE.Vector3(at?.x ?? mid.x + 6, 0, at?.z ?? mid.z + 6);
  crowd.seedAround(eye.x, eye.z);
  const deps = {
    dt: DT, simTime: 0, hour: 12, night: 0, playerX: eye.x, playerZ: eye.z, playerInCar: false, playerSpeed: 0,
    playerCarArch: 'sedan', sunDir: new THREE.Vector3(0, 1, 0), graph, traffic, crowd, pedModels: [], mapId: id, mountain: valley,
    places: placesOf(map, id),
    particles: new ParticleSystem(scene, 64, 64), flashes: new DynamicFlashLights(), surfaceY: () => 0, restorePedLook: () => {},
  } as CityLifeStepDeps;
  (director as unknown as { nextAmbientTimer: number }).nextAmbientTimer = Infinity;
  const run = (seconds: number, until?: () => boolean): boolean => {
    for (let t = 0; t < seconds; t += DT) {
      deps.simTime += DT;
      traffic.update(DT, deps.simTime, eye);
      crowd.update(DT, deps.simTime, 12, 0, { x: eye.x, z: eye.z, inCar: deps.playerInCar, alive: true }, [], null);
      director.stepCityLife(deps);
      if (until?.()) return true;
    }
    return false;
  };
  const begin = (kind: ActiveCityScene['kind']): ActiveCityScene | null => {
    for (let k = 0; k < 20; k++) {
      const sc = (director as unknown as { startAmbient(k: string, d: CityLifeStepDeps): ActiveCityScene | null }).startAmbient(kind, deps);
      if (sc) return sc;
      run(1);
    }
    return null;
  };
  return { map, graph, traffic, crowd, director, eye, deps, run, begin };
}

describe('work in the road', () => {
  it('a crew works in front of its truck; traffic goes round the whole site and never through it', () => {
    let past = 0;
    for (const seed of [1, 2, 3]) {
      const t = world('city', seed);
      const sc = t.begin('road_works');
      if (!sc) continue;
      expect(sc.pedIds).toHaveLength(3);
      const truck = t.traffic.agents[sc.carIds[0]];
      const { dx, dz } = truck.edge;
      const behind = new Set<number>();
      t.run(60, () => {
        for (const a of t.traffic.agents) {
          if (a === truck || a.away || a.edge !== truck.edge || a.inTurn) continue;
          const along = (a.x - truck.x) * dx + (a.z - truck.z) * dz;
          const side = -(a.x - truck.x) * dz + (a.z - truck.z) * dx;
          if (along < -4) behind.add(a.id);
          if (along > 3 && along < 11) expect(Math.abs(side), `a car in the works, ${along.toFixed(1)} m along`).toBeGreaterThan(1.6);
          if (along > 14 && behind.delete(a.id)) past++;
        }
        return false;
      });
      expect(t.director.placeLife.props.cones.count).toBe(12);
    }
    if (process.env.ROW_LOG) console.log('round the works', past);
    expect(past).toBeGreaterThan(1);
  }, 60000);

  it('a courier runs three parcels to a door, gets in and drives on', () => {
    let done = 0;
    for (const seed of [1, 2, 3]) {
      const t = world('city', seed);
      const sc = t.begin('delivery');
      if (!sc) continue;
      const van = t.traffic.agents[sc.carIds[0]];
      t.run(115, () => !t.director.activeScenes.includes(sc));
      if (sc.stage === 6 && !van.sceneLocked && van.occupied) done++;
    }
    expect(done).toBeGreaterThanOrEqual(2);
  }, 60000);
});

describe('places', () => {
  it('a food cart has somebody at it, and people stop, are served and walk on', () => {
    const map = JSON.parse(readFileSync('examples/public/assets/curbside/maps/city.json', 'utf8'));
    const cart = placesOf(map, 'city').filter((p) => p.kind === 'stall')[40];
    const t = world('city', 1, { x: cart.x + 26, z: cart.z });
    const served = new Set<number>();
    t.run(80, () => {
      for (const s of t.director.placeLife.spots) for (const q of s.queue) served.add(q.id);
      return false;
    });
    expect(t.director.placeLife.spots.some((s) => s.kind === 'stall')).toBe(true);
    const still = t.director.placeLife.spots.flatMap((s) => s.queue).length;
    expect(served.size - still).toBeGreaterThan(0);
  }, 30000);

  it.each([['lowkey', ['angler', 'beach']], ['sterling', ['dock', 'angler']], ['testlake', ['angler', 'beach']]] as const)('%s has people by the water', (id, kinds) => {
    const probe = world(id, 1);
    const pier = (probe.map.piers ?? [])[0];
    const t = world(id, 2, pier ? { x: pier.x + 24, z: pier.z - 24 } : undefined);
    // A straight coast 30 m along from the player.
    t.deps.shore = (x) => t.eye.x + 30 - x;
    if (id !== 'sterling') t.deps.graph.nearestLane = () => null;
    const seen = new Set<string>();
    t.run(40, () => {
      for (const s of t.director.placeLife.spots) seen.add(s.kind);
      return false;
    });
    expect([...seen].some((k) => (kinds as readonly string[]).includes(k)), [...seen].join()).toBe(true);
    // Never more of the crowd than its share.
    expect(t.director.placeLife.spots.reduce((n, s) => n + s.crew.length, 0)).toBeLessThanOrEqual(8);
  }, 30000);

  it('campers sit round a fire on Northridge in the evening, and leave when the player has', () => {
    const map = JSON.parse(readFileSync('examples/public/assets/curbside/maps/northridge.json', 'utf8'));
    const fire = placesOf(map, 'northridge').find((p) => p.kind === 'camp')!;
    const t = world('northridge', 1, { x: fire.x + 30, z: fire.z });
    t.deps.hour = 20;
    expect(t.run(10, () => t.director.placeLife.spots.some((s) => s.kind === 'camp' && s.crew.length > 1))).toBe(true);
    const crew = t.director.placeLife.spots.flatMap((s) => s.crew);
    t.deps.playerX += 300;
    t.run(0.2);
    expect(crew.every((p) => !p.sceneLocked)).toBe(true);
  }, 30000);

  it('hikers walk a trail on Northpass from end to end and turn back, together; a ranger looks at whoever comes up', () => {
    const map = JSON.parse(readFileSync('examples/public/assets/curbside/maps/northpass.json', 'utf8'));
    const places = placesOf(map, 'northpass');
    const walk = places.find((p) => p.kind === 'trail')!, end = walk.way![walk.way!.length - 1];
    const t = world('northpass', 1, { x: walk.x + 24, z: walk.z + 24 });
    const pair = () => t.director.placeLife.spots.find((s) => s.kind === 'trail');
    expect(t.run(10, () => (pair()?.crew.length ?? 0) > 1)).toBe(true);
    const spot = pair()!, [a, b] = spot.crew;
    let far = 0, turned = false, close = Infinity;
    t.run(400, () => {
      // The player strolls along with them.
      Object.assign(t.deps, { playerX: a.x + 12, playerZ: a.z + 12 });
      t.eye.set(a.x + 12, 0, a.z + 12);
      far = Math.max(far, Math.hypot(a.x - b.x, a.z - b.z));
      close = Math.min(close, Math.hypot(a.x - end[0], a.z - end[1]), Math.hypot(a.x - walk.x, a.z - walk.z) > 60 ? Math.hypot(a.x - spot.way[spot.way.length - 1][0], a.z - spot.way[spot.way.length - 1][1]) : Infinity);
      turned ||= spot.leg < 0;
      return turned && close < 1;
    });
    expect(turned).toBe(true);
    expect(close).toBeLessThan(1);
    expect(far).toBeLessThan(4);

    const post = places.find((p) => p.kind === 'ranger')!;
    const r = world('northpass', 2, { x: post.x + 25, z: post.z });
    const on = () => r.director.placeLife.spots.find((s) => s.kind === 'ranger' && Math.hypot(s.x - post.x, s.z - post.z) < 1);
    expect(r.run(20, () => !!on())).toBe(true);
    Object.assign(r.deps, { playerX: post.x + 4, playerZ: post.z });
    r.run(1);
    expect(Math.sin(on()!.crew[0].yaw)).toBeGreaterThan(0.95);
  }, 60000);
});

describe('roads drawn in short pieces', () => {
  it.each(['lowkey', 'northridge'] as const)('%s: crashes and road rage pull over, and the traffic keeps moving past them', async (id) => {
    let words = 0;
    let through = 0;
    let longest = 0;
    let towed = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      await new Promise((done) => setTimeout(done, 0));
      const at = world(id, 1).graph;
      const bends = at.edges.filter((e) => e.length < 20);
      const e = bends[(seed * 211) % bends.length];
      const mid = at.lanePosition(e, 0.5);
      // Beside the road, not in it: traffic waits for the player.
      const by = { x: mid.x, z: mid.z };
      for (let k = 0; k < 24 && (k === 0 || at.nearestLane(by.x, by.z, 9)); k++) Object.assign(by, { x: mid.x + Math.sin(k) * 15, z: mid.z + Math.cos(k) * 15 });
      const t = world(id, seed, by, id === 'lowkey' ? 40 : 70);
      t.run(6);
      const sc = t.begin(seed % 2 ? 'crash' : 'road_rage') ?? t.begin('crash');
      if (!sc) continue;
      const cars = sc.row!.cars.map((c) => t.traffic.agents[c]);
      const still = new Map<number, number>();
      const met = new Set<number>();
      t.run(100, () => {
        if (sc.row!.stage === 'words') words |= 1 << seed;
        const tow = t.director.activeScenes.find((s) => s.kind === 'tow');
        if (tow?.phase === 'depart') towed |= 1 << seed;
        for (const a of t.traffic.agents) {
          if (cars.includes(a) || a.away || a.parked || a.sceneLocked || a.call || Math.hypot(a.x - sc.x, a.z - sc.z) > 14) {
            if (still.delete(a.id) && !a.away) through++;
            continue;
          }
          met.add(a.id);
          still.set(a.id, a.speed < 0.3 ? (still.get(a.id) ?? 0) + DT : 0);
          longest = Math.max(longest, still.get(a.id)!);
        }
        return !t.director.activeScenes.includes(sc);
      });
    }
    const count = (n: number) => n.toString(2).replaceAll('0', '').length;
    if (process.env.ROW_LOG) console.log(id, 'words', count(words), 'past', through, 'longest wait', longest.toFixed(1), 'towed', count(towed));
    expect(count(words)).toBeGreaterThanOrEqual(2);
    expect(longest).toBeLessThan(40);
  }, 90000);
});

describe('Northridge', () => {
  it('the snowplough comes out past the player when there is snow, and only then', () => {
    const t = world('northridge', 2);
    const ambient = t.director as unknown as { nextAmbientTimer: number };
    ambient.nextAmbientTimer = 0;
    t.run(40);
    expect(t.director.activeScenes.some((s) => s.kind === 'plough')).toBe(false);
    t.deps.snow = 0.8;
    let near = Infinity;
    t.run(120, () => {
      const sc = t.director.activeScenes.find((s) => s.kind === 'plough');
      if (sc) near = Math.min(near, Math.hypot(sc.x - t.eye.x, sc.z - t.eye.z));
      return near < 50;
    });
    expect(near).toBeLessThan(110);
  }, 60000);

  it('hunters stand about in the woods off the road, with shots far away', () => {
    const t = world('northridge', 1);
    const shots: number[] = [];
    t.deps.onFarShot = (x, z) => shots.push(Math.hypot(x - t.eye.x, z - t.eye.z));
    const sc = t.begin('hunters')!;
    expect(sc.pedIds.length).toBeGreaterThan(0);
    expect(t.graph.nearestLane(sc.x, sc.z, 14)).toBeNull();
    t.run(90);
    expect(shots.length).toBeGreaterThan(1);
    expect(Math.min(...shots)).toBeGreaterThan(60);
  }, 30000);
});
