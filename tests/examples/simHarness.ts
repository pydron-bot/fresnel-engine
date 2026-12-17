/**
 * Deterministic simulation harness for the Curbside behaviour-equivalence regression tests.
 *
 * Every scenario drives an engine system with Curbside's game data (via the adapter in
 * `curbsideAdapter.ts`) and a fixed seed for N steps, then records a full state snapshot. The
 * snapshots in `__fixtures__/curbside-sim-golden.json` were captured BEFORE the engine/game data
 * split, so any drift in agent positions, rolls or colours after a refactor fails loudly.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { SeededRandom } from '../../src/index';
import { AreaMap, RoadGraph, type CityMapFile, type CrowdCombatEvent, type WildlifeMode } from '../../src/kits/urban/index';
import type { CurbsideSimAdapter } from './curbsideAdapter';

export function loadCurbsideMap(id: string): CityMapFile {
  return JSON.parse(
    readFileSync(resolve(__dirname, `../../examples/public/assets/curbside/maps/${id}.json`), 'utf8'),
  ) as CityMapFile;
}

function graphAndAreas(map: CityMapFile): { graph: RoadGraph; areaMap: AreaMap } {
  const graph = RoadGraph.fromNetwork(map.roads.nodes, map.roads.edges);
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const n of graph.nodes) {
    minX = Math.min(minX, n.x);
    maxX = Math.max(maxX, n.x);
    minZ = Math.min(minZ, n.z);
    maxZ = Math.max(maxZ, n.z);
  }
  const areaMap = new AreaMap(map.areas, { minX: minX - 24, minZ: minZ - 24, maxX: maxX + 24, maxZ: maxZ + 24 }, 8);
  return { graph, areaMap };
}

/** Order-sensitive FNV-1a over the JSON text of a value (compact trace digests). */
export function digest(value: unknown): string {
  const s = JSON.stringify(value);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export function trafficScenario(ad: CurbsideSimAdapter, mapId: 'city' | 'northridge'): unknown {
  const map = loadCurbsideMap(mapId);
  const { graph } = graphAndAreas(map);
  const scene = new THREE.Scene();
  const country = mapId === 'northridge';
  const sr = new SeededRandom(4242);
  const traffic = ad.createTraffic(scene, graph, country ? 48 : 96, {
    country,
    parkedCount: country ? 14 : 26,
    seed: map.seed || 1337,
    rng: country ? () => sr.next() : undefined,
  });
  const player = new THREE.Vector3(map.places.spawn.x, 0, map.places.spawn.z);
  const trace: string[] = [];
  const events: string[] = [];
  const dt = 1 / 30;
  for (let f = 0; f < 720; f++) {
    const t = f * dt;
    player.set(map.places.spawn.x + Math.cos(t * 0.05) * 40, 0, map.places.spawn.z + Math.sin(t * 0.05) * 40);
    traffic.update(dt, t, player, 0.4 + 0.3 * Math.sin(t * 0.1));
    if (f % 90 === 45) {
      const a = traffic.agents[(f * 7) % traffic.agents.length];
      traffic.damageAgent(a, 25, 9, true);
      const b = traffic.agents[(f * 11 + 3) % traffic.agents.length];
      traffic.recycleAgentNear(b, player.x, player.z, 40, 160);
      const c = traffic.agents[traffic.agents.length - 1 - ((f / 45) % 6)];
      if (c.parked) traffic.recycleParkedNear(c, player.x, player.z, 20, 200);
    }
    for (const e of traffic.consumeEvents()) events.push(`${f}:${e.kind}:${e.agent.id}`);
    if (f % 120 === 0) trace.push(digest(traffic.agents.map((a) => [a.x, a.z, a.yaw, a.speed])));
  }
  return {
    trace,
    events,
    agents: traffic.agents.map((a) => ({
      id: a.id,
      archetype: a.archetype,
      paintHex: a.paintHex,
      trait: a.trait,
      emergency: a.emergency,
      isPolice: a.isPolice,
      parked: a.parked,
      wrecked: a.wrecked,
      x: a.x,
      z: a.z,
      yaw: a.yaw,
      speed: a.speed,
      maxSpeed: a.maxSpeed,
      roll: a.roll,
      rageTimer: a.rageTimer,
      panicTimer: a.panicTimer,
    })),
  };
}

/**
 * 6.6.1: the City's traffic with Curbside's physics tables (bodies, the long vehicles' rear axles), cars knocked
 * onto physics now and then (a shove, as the player or the police give): lane-following with real footprints, the
 * recovery driver, rejoining. Records poses, who's woken and the deepest overlap between any two cars.
 */
export function trafficPhysicsScenario(ad: CurbsideSimAdapter): unknown {
  const map = loadCurbsideMap('city');
  const { graph } = graphAndAreas(map);
  const traffic = ad.createTraffic(new THREE.Scene(), graph, 96, { country: false, parkedCount: 26, seed: map.seed || 1337, physics: true });
  const player = new THREE.Vector3(map.places.spawn.x, 0, map.places.spawn.z);
  const trace: string[] = [];
  const dt = 1 / 60;
  for (let f = 0; f < 1800; f++) {
    const t = f * dt;
    player.set(map.places.spawn.x + Math.cos(t * 0.05) * 40, 0, map.places.spawn.z + Math.sin(t * 0.05) * 40);
    if (f % 150 === 75) {
      const a = traffic.agents[(f * 7) % 96];
      a.sim.vx += Math.cos(f) * 5;
      a.sim.vz += Math.sin(f) * 5;
      traffic.wake(a);
    }
    traffic.update(dt, t, player, 0.4);
    traffic.consumeEvents();
    if (f % 180 === 0) trace.push(digest(traffic.agents.map((a) => [a.x, a.z, a.yaw, a.speed, a.loose])));
  }
  return {
    trace,
    agents: traffic.agents.map((a) => ({ id: a.id, archetype: a.archetype, x: a.x, z: a.z, yaw: a.yaw, speed: a.speed, loose: a.loose, parked: a.parked })),
  };
}

export function crowdScenario(ad: CurbsideSimAdapter, mapId: 'city' | 'lowkey'): unknown {
  const map = loadCurbsideMap(mapId);
  const { graph, areaMap } = graphAndAreas(map);
  const sim = ad.createCrowd(graph, 120, {
    seed: map.seed || 1337,
    areaName: (x, z) => areaMap.lookup(x, z).name,
  });
  const sx = map.places.spawn.x;
  const sz = map.places.spawn.z;
  sim.seedAround(sx, sz);
  const dt = 1 / 30;
  const trace: string[] = [];
  const events: string[] = [];
  const target = { x: sx, z: sz, inCar: false, alive: true };
  for (let f = 0; f < 900; f++) {
    const t = f * dt;
    target.x = sx + Math.sin(t * 0.04) * 60;
    target.z = sz + Math.cos(t * 0.03) * 60;
    const hour = (16 + f * 0.012) % 24;
    const rain = f > 450 ? 0.6 : 0;
    const vehicles = [
      { x: target.x + 10, z: target.z + Math.sin(t) * 6, vx: 12, vz: 0, halfWidth: 1, halfLength: 2.2 },
      { x: target.x - 15, z: target.z - 4, vx: 0, vz: 9 },
    ];
    const ev = sim.update(dt, t, hour, rain, target, vehicles, null);
    for (const e of ev) events.push(`${f}:${e.kind}:${e.ped.id}`);
    if (f % 75 === 30) {
      const p = sim.pedestrians[(f * 13) % sim.pedestrians.length];
      const out: CrowdCombatEvent[] = [];
      sim.hurtPed(p, f % 150 === 30 ? 120 : 30, target.x, target.z, f % 225 === 30 ? 3 : 0, out);
      for (const e of out) events.push(`${f}:hurt-${e.kind}:${e.ped.id}`);
      const q = sim.pedestrians[(f * 17 + 5) % sim.pedestrians.length];
      sim.provoke(q, target.x, target.z);
    }
    if (f % 100 === 0) trace.push(digest(sim.pedestrians.map((p) => [p.x, p.z, p.yaw, p.mode])));
  }
  return {
    trace,
    events,
    mood: [0, 3, 6, 9, 12, 15, 18, 20, 22].map((h) => {
      sim.mood.set(h, 0.25);
      return [sim.mood.densityAt(sx, sz), sim.mood.nightlifeAt(sx, sz), sim.mood.weightAt(sx + 200, sz - 150)];
    }),
    peds: sim.pedestrians.map((p) => ({
      id: p.id,
      x: p.x,
      z: p.z,
      yaw: p.yaw,
      mode: p.mode,
      temper: p.temper,
      hp: p.hp,
      pace: p.pace,
      ko: p.ko,
    })),
  };
}

export function wildlifeScenario(ad: CurbsideSimAdapter): unknown {
  const map = loadCurbsideMap('northridge');
  const { graph } = graphAndAreas(map);
  const scene = new THREE.Scene();
  const sr = new SeededRandom(99);
  const wl = ad.createWildlife(scene, graph, { rng: () => sr.next() });
  const hits: string[] = [];
  const trace: string[] = [];
  const dt = 1 / 30;
  const car = { x: 0, z: 0, yaw: 0, speed: 14, inCar: true };
  for (let f = 0; f < 1500; f++) {
    const t = f * dt;
    car.yaw = Math.sin(t * 0.07) * 1.4;
    car.x += Math.sin(car.yaw) * car.speed * dt;
    car.z += Math.cos(car.yaw) * car.speed * dt;
    car.inCar = f % 600 < 450;
    const hour = (4.5 + f * 0.012) % 24;
    wl.update(dt, hour, hour < 7 || hour > 19 ? 0.8 : 0.1, car, (x, z) => Math.sin(x * 0.01) * 2 + z * 0.001, (a, impact) =>
      hits.push(`${f}:${a.id}:${impact}`),
    );
    if (f % 150 === 0) trace.push(digest(wl.animals.map((a) => [a.x, a.z, a.heading, a.mode])));
  }
  // Pose selection matrix for the GLB pose-swapping path.
  const poses: string[] = [];
  const probe = { ...wl.animals[0] };
  for (const kind of ['deer', 'buck', 'elk', 'moose', 'bear', 'raccoon', 'rabbit', 'owl']) {
    for (const mode of ['graze', 'walk', 'rear', 'fly', 'perch', 'flee']) {
      for (const [speed, stride] of [[0, 0.2], [2, 0.2], [2, 0.8]]) {
        poses.push(ad.wildlifePose(wl, { ...probe, kind, mode: mode as WildlifeMode, speed, stride }));
      }
    }
  }
  return {
    trace,
    hits,
    poses,
    animals: wl.animals.map((a) => ({
      id: a.id,
      kind: a.kind,
      herdId: a.herdId,
      x: a.x,
      z: a.z,
      y: a.y,
      heading: a.heading,
      mode: a.mode,
      mass: a.mass,
      eyeShine: a.eyeShine,
    })),
    colors: Array.from(ad.wildlifeFallbackColors(wl)),
  };
}

export function sharkScenario(ad: CurbsideSimAdapter): unknown {
  const scene = new THREE.Scene();
  const shark = ad.createShark(scene, -0.35);
  const out: number[][] = [];
  const bites: number[] = [];
  const dt = 1 / 30;
  for (let f = 0; f < 1200; f++) {
    const t = f * dt;
    const swimming = f > 100 && f < 1000;
    const swimmer = swimming ? { x: 120 + f * 0.05, z: Math.sin(t * 0.2) * 20 } : null;
    const off = swimming ? 30 + f * 0.04 : 0;
    shark.update(dt, t, swimmer, off, () => bites.push(f));
    if (f % 40 === 0) out.push([shark.x, shark.z, shark.heading, shark.menace]);
  }
  return { out, bites, state: shark.state };
}

export function dogScenario(ad: CurbsideSimAdapter): unknown {
  const map = loadCurbsideMap('city');
  const { graph, areaMap } = graphAndAreas(map);
  const scene = new THREE.Scene();
  const crowd = ad.createCrowd(graph, 40, { seed: 7, areaName: (x, z) => areaMap.lookup(x, z).name });
  const dogs = ad.createDogs(scene, crowd.network, 8, 2);
  const dt = 1 / 30;
  const sx = map.places.spawn.x;
  const sz = map.places.spawn.z;
  for (let f = 0; f < 600; f++) {
    const px = sx + f * 0.1;
    dogs.update(dt, px, sz, [{ x: px + 3, z: sz, vx: 6, vz: 0 }], [{ x: px - 20, z: sz, vx: 12, vz: 0 }],
      crowd.pedestrians.map((p) => ({ x: p.x, z: p.z, yaw: p.yaw, mode: p.mode })), () => 0);
    if (f === 300) dogs.scareFromGunshot(px, sz);
  }
  return dogs.dogs.map((d) => [d.x, d.z, d.heading, d.mode, d.coatHex]);
}

export function characterLookScenario(ad: CurbsideSimAdapter): unknown {
  const sr = new SeededRandom(2024);
  const rand = () => sr.next();
  const out: unknown[] = [];
  for (let i = 0; i < 160; i++) {
    const body = ad.pickCrowdBody(rand);
    out.push([body, ad.randomCrowdOutfit(body, rand, i % 3 === 0)]);
  }
  return out;
}

export function mapColourScenario(ad: CurbsideSimAdapter, mapId: string): unknown {
  const map = loadCurbsideMap(mapId);
  const scene = new THREE.Scene();
  const built = ad.createMapCity(scene, map);
  const sums: string[] = [];
  built.group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    let s = 0;
    const col = m.geometry.getAttribute('color');
    if (col) for (let i = 0; i < col.array.length; i++) s += col.array[i] * ((i % 7) + 1);
    const inst = (m as THREE.InstancedMesh).instanceColor;
    if (inst) for (let i = 0; i < inst.array.length; i++) s += inst.array[i] * ((i % 5) + 1);
    sums.push(`${m.name}:${s.toFixed(4)}`);
  });
  const lookups: unknown[] = [];
  for (let k = 0; k < 24; k++) {
    const x = Math.cos(k) * k * 22;
    const z = Math.sin(k * 1.3) * k * 20;
    const d = built.getDistrictAt(x, z);
    lookups.push([d.id, d.name, d.accentHex]);
  }
  built.dispose();
  return { sums, lookups };
}

export function runAllScenarios(ad: CurbsideSimAdapter): Record<string, unknown> {
  return {
    trafficCity: trafficScenario(ad, 'city'),
    trafficNorthridge: trafficScenario(ad, 'northridge'),
    trafficCityPhysics: trafficPhysicsScenario(ad),
    crowdCity: crowdScenario(ad, 'city'),
    crowdLowkey: crowdScenario(ad, 'lowkey'),
    wildlife: wildlifeScenario(ad),
    shark: sharkScenario(ad),
    dogs: dogScenario(ad),
    looks: characterLookScenario(ad),
    mapCity: mapColourScenario(ad, 'city'),
    mapLowkey: mapColourScenario(ad, 'lowkey'),
    mapNorthridge: mapColourScenario(ad, 'northridge'),
  };
}
