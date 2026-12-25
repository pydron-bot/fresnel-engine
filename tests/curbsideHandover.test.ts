/**
 * The road from one place to the next is the same road in both: the cars on it round the player must be the same cars
 * before and after the hand-over, each where it was. (They were eight before it and four others after it.)
 */
import { deckAsMade, deckMoved } from '../examples/curbside-city/travel/deck';
import { bridgeDeck } from '../examples/curbside-city/island/ubTsl';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three/webgpu';
import { afterEach, describe, expect, it } from 'vitest';
import { RoadGraph } from '../src/ai/roadGraph';
import { TrafficSystem, type TrafficAgent } from '../src/ai/traffic';
import type { CityMapFile } from '../src/kits/urban/index';
import { withCausewayShapeNodes } from '../examples/curbside-city/bridges';
import { CurbsideCarFx, type CarFxFrame } from '../examples/curbside-city/carFx';
import { crossingRoads, pointIn, type WorldId } from '../examples/curbside-city/crossing';
import { gateOf } from '../examples/curbside-city/crossingRuntime';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { PLACES } from '../examples/curbside-city/places/index';
import { LOAD_SIZES } from '../examples/curbside-city/tierSizes';
import { CARRIED_CARS, CARRY_WITHIN, guestCars, moved } from '../examples/curbside-city/travel/carry';
import { withLinks } from '../examples/curbside-city/travel/links';

const load = (id: string): CityMapFile => withLinks(JSON.parse(readFileSync(resolve(__dirname, id === 'city' ? '../examples/curbside-city/maps/city.json' : `../examples/public/assets/curbside/maps/${id}.json`), 'utf8')));

function town(id: keyof typeof PLACES, size: 'phone' | 'full') {
  const map = load(id);
  const net = withCausewayShapeNodes(map);
  const streets = PLACES[id].streets;
  const traffic = new TrafficSystem(new THREE.Scene(), RoadGraph.fromNetwork(net.nodes, net.edges), LOAD_SIZES[size].moving, () => 0, {
    profile: streets.traffic, parkedCount: LOAD_SIZES[size].parked, metresPerCar: streets.metresPerCar, always: streets.always,
    guests: { archetypes: guestCars(id), each: 8 }, seed: 1337,
  });
  return { map, traffic, roads: crossingRoads({ id, roads: map.roads } as never, graphFromMap(map)) };
}
const near = (t: TrafficSystem, x: number, z: number, r: number): TrafficAgent[] => t.agents.filter((a) => !a.away && !a.parked && Math.hypot(a.x - x, a.z - z) < r);
const VIEW = 75;

describe('the cars round a hand-over', () => {
  for (const size of ['phone', 'full'] as const) for (const [from, to] of [['city', 'lowkey'], ['lowkey', 'city'], ['lowkey', 'northridge'], ['northridge', 'lowkey'], ['city', 'sterling'], ['sterling', 'city']] as [WorldId, WorldId][]) {
    it(`${from} to ${to}: the ones in view stay, and no others appear (${size})`, () => {
      const old = town(from as keyof typeof PLACES, size), now = town(to as keyof typeof PLACES, size);
      const p = new THREE.Vector3((now.map as unknown as { places: { spawn: { x: number; z: number } } }).places.spawn.x, 0, (now.map as unknown as { places: { spawn: { x: number; z: number } } }).places.spawn.z);
      let clock = 0;
      for (let i = 0; i < 60; i++) now.traffic.update(1 / 60, (clock += 1 / 60), p);
      const road = old.roads.find((r) => r.to === to)!;
      const at = new THREE.Vector3();
      for (let d = 420; d > -60; d -= 40 / 60) {
        const q = pointIn(road, d, 0);
        old.traffic.update(1 / 60, (clock += 1 / 60), at.set(q.x, 0, q.z));
      }
      const gate = gateOf(now.roads, from, -60)!;
      const dx = gate.x - at.x, dz = gate.z - at.z;
      const seen = near(old.traffic, at.x, at.z, VIEW);
      const cars = near(old.traffic, at.x, at.z, 1e9).map((a) => ({ archetype: a.archetype, paint: a.paintHex, x: a.x, z: a.z, yaw: a.yaw, speed: a.speed, emergency: a.emergency }));
      now.traffic.arrive(moved(cars, at.x, at.z, dx, dz, CARRIED_CARS), gate.x, gate.z, CARRY_WITHIN);
      const here = near(now.traffic, gate.x, gate.z, VIEW + 2);
      for (const a of seen) expect(here.some((b) => b.archetype === a.archetype && b.paintHex === a.paintHex && Math.hypot(b.x - a.x - dx, b.z - a.z - dz) < 2), `the ${a.archetype} at ${Math.round(a.x)}, ${Math.round(a.z)}`).toBe(true);
      expect(near(now.traffic, gate.x, gate.z, VIEW - 2).length).toBeLessThanOrEqual(seen.length);
      expect(new Set(now.traffic.agents.filter((a) => !a.away)).size).toBeGreaterThan(0);
    });
  }

  it('draws as many cars of each kind as there are, in as many places as were kept for them', () => {
    const { traffic } = town('northridge', 'phone');
    const kinds = [...new Set([...guestCars('northridge'), ...traffic.agents.map((a) => a.archetype)])];
    const box = () => new THREE.BoxGeometry(2, 1.4, 4);
    traffic.attachVehicleArchetypes(new Map(kinds.map((k) => [k, box()])) as never, new Map() as never);
    const count = () => traffic.agents.length;
    const before = count();
    const kind = guestCars('northridge').find((k) => !traffic.agents.some((a) => a.archetype === k)) ?? 'bus';
    const road = traffic['graph'].edges.reduce((a, b) => (b.length > a.length ? b : a));
    const cars = Array.from({ length: 5 }, (_, i) => {
      const q = traffic['graph'].lanePosition(road, (i + 1) / 7, 2.6);
      return { archetype: kind, paint: 0x123456 + i, x: q.x, z: q.z, yaw: Math.atan2(road.dx, road.dz), speed: 8 };
    });
    const mid = traffic['graph'].lanePosition(road, 0.5, 2.6);
    expect(traffic.arrive(cars, mid.x, mid.z, CARRY_WITHIN)).toBe(5);
    expect(count()).toBe(before);
    traffic.update(1 / 60, 1, new THREE.Vector3(mid.x, 0, mid.z));
    for (const b of traffic.archetypeBatches) {
      expect(b.agentIndices.every((i) => traffic.agents[i].archetype === b.archetype)).toBe(true);
      expect(b.agentIndices.length).toBeLessThanOrEqual(b.mesh.instanceMatrix.count);
      expect(b.mesh.count).toBe(b.agentIndices.filter((i) => !traffic.agents[i].away).length);
    }
    expect(traffic.archetypeBatches.reduce((n, b) => n + b.agentIndices.length, 0)).toBe(traffic.agents.length);
  });
});

describe('a car put down somewhere else', () => {
  const frame = (over: Partial<CarFxFrame> = {}): CarFxFrame => ({
    dt: 1 / 60, time: 0, player: null, throttle: 0, handbrake: false, focusX: 0, focusZ: 0, view: { minX: -500, maxX: 500, minZ: -500, maxZ: 500 },
    night: 0, wetness: 0, rain: 0, snow: 0, scale: 1, surfaceAt: null, lawnAt: null, wetAt: null, ...over,
  });
  const drive = () => {
    let puffs = 0;
    const fx = new CurbsideCarFx(new THREE.Scene(), { emit: () => void puffs++ } as never, () => 0);
    const key = {}, sim = { x: 0, y: 0, z: 0, heading: 0, vx: 0, vz: 20, spin: 0, airborne: false, yawRate: 0, steer: 0 };
    const run = (frames: number, change: () => void = () => {}) => {
      for (let i = 0; i < frames; i++) {
        change();
        sim.z += sim.vz / 60;
        fx.begin();
        Object.assign(fx.car(), { key, archetype: 'sedan', sim, visible: true, charred: false, wrecked: false, flat: 0, siren: false });
        fx.update(frame({ focusX: sim.x, focusZ: sim.z }));
      }
      return puffs;
    };
    return { run, sim };
  };
  it('does not smoke its tyres there for going slower than whatever it was before', () => {
    const { run, sim } = drive();
    run(60);
    sim.z += 150;
    sim.vz = 9;
    expect(run(60)).toBe(0);
  });
  it('still does when it brakes that hard on its own road', () => {
    const { run, sim } = drive();
    run(60);
    expect(run(60, () => (sim.vz = Math.max(0, sim.vz - 0.6)))).toBeGreaterThan(0);
  });
});

describe('the patches of the bridge between two places', () => {
  /** Where the deck at (x, z) has them from (`deckAt` in the paving's shader). */
  const from = (x: number, z: number): [number, number] => {
    const { cut: { value: c }, shift: { value: s } } = bridgeDeck;
    return (x - c.x) * c.z + (z - c.y) * c.w > 1e-3 ? [x + s.x, z + s.y] : [x, z];
  };
  const city = { x: 300, z: 830, dx: 0, dz: -1 }, sterling = { x: -30, z: -530, dx: 0, dz: 1 };
  afterEach(() => deckAsMade());

  it('stay under the car when the road goes on a step, and when it goes over to the other map and back', () => {
    deckAsMade();
    let car: [number, number] = [303, 942];
    const under = from(...car);
    expect(under).toEqual(car);
    const move = (a: typeof city, b: typeof city, dx: number, dz: number) => {
      deckMoved(a, b, dx, dz);
      car = [car[0] + dx, car[1] + dz];
      expect(from(...car)).toEqual(under);
    };
    move(city, city, 0, -96);
    move(city, sterling, -330, -1436);
    move(sterling, city, 330, 1500);
  });

  it('are the map\'s own in town, on any other bridge, and after coming in another way', () => {
    deckMoved(city, sterling, -330, -1436);
    expect(from(-30, -400)).toEqual([-30, -400]);
    const other = { x: 700, z: 0, dx: -1, dz: 0 };
    deckMoved(other, other, -96, 0);
    expect(from(710, 3)).toEqual([806, 3]);
    deckAsMade();
    expect(from(710, 3)).toEqual([710, 3]);
  });
});
