import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { ParticleSystem } from '../src/index';
import { DynamicFlashLights } from '../src/kits/stylized';
import { RoadGraph, SidewalkCrowdSim, TrafficSystem, type WildlifeAnimal } from '../src/kits/urban';
import type { CityLifeStepDeps } from '../examples/curbside-city/livingCity';
import { placesOf } from '../examples/curbside-city/placeLife';
import { placeFor, type CurbsideMapId } from '../examples/curbside-city/places/index';
import { CURBSIDE_CROWD_PROFILE } from '../examples/curbside-city/crowdProfile';
import { CURBSIDE_CITY_TRAFFIC, CURBSIDE_COUNTRY_TRAFFIC, TOWN_SERVICES, VALLEY_SERVICES } from '../examples/curbside-city/trafficProfile';
import { CitizenRoster } from '../examples/curbside-city/citizensAndGangs';
import { CATALOGUE } from '../examples/curbside-city/events/catalogue';
import { CurbsideEvents, shopsOf, type CurbsideEvent, type EventHooks, type EventMoment, type Shop } from '../examples/curbside-city/events/index';
import { isOpen } from '../examples/curbside-city/events/everyday';

// Let the test runner hear from us between tests: a minute without a word and it gives this file up.
afterEach(() => new Promise<void>((done) => setTimeout(done, 0)));

const DT = 1 / 20;
type Player = (t: Town) => void;

const maps = new Map<string, ReturnType<typeof read>>();
const read = (id: CurbsideMapId) => {
  const map = JSON.parse(readFileSync(`examples/public/assets/curbside/maps/${id}.json`, 'utf8'));
  return { map, graph: RoadGraph.fromNetwork(map.roads.nodes, map.roads.edges) };
};
const load = (id: CurbsideMapId) => { if (!maps.has(id)) maps.set(id, read(id)); return maps.get(id)!; };

/** A town with nothing in it but its roads, cars and people, and everything events ask of the game written down. */
function town(id: CurbsideMapId, seed: number, o: { shops?: readonly Shop[]; extra?: readonly CurbsideEvent[] } = {}) {
  const { map, graph } = load(id);
  const valley = placeFor(id).life.wild;
  const traffic = new TrafficSystem(new THREE.Scene(), graph, 70, () => 0, { seed, always: valley ? VALLEY_SERVICES : TOWN_SERVICES, profile: valley ? CURBSIDE_COUNTRY_TRAFFIC : CURBSIDE_CITY_TRAFFIC });
  const crowd = new SidewalkCrowdSim(graph, 70, { seed, profile: CURBSIDE_CROWD_PROFILE });
  const scene = new THREE.Scene();
  const long = graph.edges.filter((e) => e.length > (valley || id === 'lowkey' ? 15 : 50) && e.style !== 'causeway');
  const mid = graph.lanePosition(long[(seed * 53) % long.length], 0.5, 2.6);
  const eye = new THREE.Vector3(mid.x, 0, mid.z);
  crowd.seedAround(eye.x, eye.z);
  crowd.pedestrians.forEach((p, i) => { p.citizenId = i; });
  const log: string[] = [];
  const solids = new Set<string>();
  const state = { power: 0, fog: 0, guide: null as { x: number; z: number } | null, heli: false, shark: false, beast: false, busy: false, cash: 0, heat: 0, hurt: 0, remembered: 0, gossip: [] as string[] };
  const bear = { mode: 'graze', timer: 0, x: 0, z: 0, heading: 0, goalX: 0, goalZ: 0, awayX: 0, awayZ: 0 } as WildlifeAnimal;
  const hooks: EventHooks = {
    toast: (t) => { log.push(`toast ${t}`); }, scanner: (t) => { log.push(`scanner ${t}`); }, say: (w, t) => { log.push(`${w}: ${t}`); }, sting: (n) => { log.push(`sting ${n}`); },
    pay: (n, why) => { state.cash += n; log.push(`$${n} ${why}`); }, heat: (n, why) => { state.heat += n; log.push(`heat ${n} ${why}`); }, hurt: (n) => { state.hurt += n; },
    drag: () => {}, shake: () => {}, sound: () => {}, loop: () => {}, blast: () => {}, sparks: () => {}, firework: () => {},
    solid: (k, at) => { if (at) solids.add(k); else solids.delete(k); }, guide: (to) => { state.guide = to; }, power: (_x, _z, r) => { state.power = r; }, fog: (n) => { state.fog = n; },
    heli: (at) => { state.heli = at !== null; }, heliFree: () => true, shark: (at) => { state.shark = at !== null; }, hasShark: () => id === 'lowkey',
    beast: (_k, x, z, back) => { state.beast = !back; if (!back) { bear.x = x; bear.z = z; } return valley ? bear : null; },
    gossip: (lines) => { state.gossip.push(...lines); }, remember: () => { state.remembered++; }, areaAt: () => 'the Docks', busy: () => state.busy,
  };
  const events = new CurbsideEvents({ scene, hooks, life: { ...placeFor(id).life, events: o.extra }, seed, shops: o.shops });
  const deps = {
    dt: DT, simTime: 0, hour: 13, night: 0, playerX: eye.x, playerZ: eye.z, playerInCar: true, playerSpeed: 0,
    playerCarArch: 'sedan', sunDir: new THREE.Vector3(0, 1, 0), graph, traffic, crowd, pedModels: [], mapId: id, mountain: valley, wanted: 0, snow: 0,
    places: placesOf(map, id), particles: new ParticleSystem(scene, 64, 64), flashes: new DynamicFlashLights(), surfaceY: () => 0, restorePedLook: () => {}, inView: () => false,
  } as CityLifeStepDeps;
  const now: EventMoment = { weekday: 5, raining: 0, lightning: 0, radio: true };
  const t = {
    id, map, graph, traffic, crowd, events, deps, now, eye, log, solids, state, hooks,
    move(x: number, z: number) { eye.set(x, 0, z); deps.playerX = x; deps.playerZ = z; },
    /** Towards (x, z) at `speed` m/s, stopping `near` m short. */
    towards(at: { x: number; z: number }, speed: number, near = 0) {
      const d = Math.hypot(at.x - eye.x, at.z - eye.z);
      const v = Math.min(speed * DT, Math.max(0, d - near));
      if (v > 0) t.move(eye.x + ((at.x - eye.x) / d) * v, eye.z + ((at.z - eye.z) / d) * v);
    },
    run(seconds: number, player?: Player, until?: () => boolean): boolean {
      for (let s = 0; s < seconds; s += DT) {
        deps.simTime += DT;
        player?.(t);
        traffic.update(DT, deps.simTime, eye);
        crowd.update(DT, deps.simTime, deps.hour, now.raining, { x: eye.x, z: eye.z, inCar: deps.playerInCar, alive: true }, [], null);
        events.step(deps, now);
        if (until?.()) return true;
      }
      return false;
    },
  };
  return t;
}
type Town = ReturnType<typeof town>;

/** Where and when each event belongs, if not in the City on a dry Saturday at one o'clock. */
const SETTING: Record<string, { map?: CurbsideMapId; hour?: number; raining?: number; snow?: number; shore?: boolean; foot?: boolean }> = {
  'power-cut': { hour: 22 }, 'storm-fire': { raining: 0.9 }, 'ghost-car': { hour: 2 }, 'meteor-shower': { hour: 23 }, 'street-race': { hour: 22 },
  'crane-drop': { map: 'sterling' }, smugglers: { map: 'sterling', hour: 23 }, waterspout: { map: 'lowkey', shore: true }, 'shark-sighting': { map: 'lowkey', shore: true },
  'bear-bin': { map: 'northridge' }, avalanche: { map: 'northridge', snow: 0.8 }, rockslide: { map: 'northridge' }, 'lost-wallet': { foot: true }, 'film-star': { hour: 20 },
};

function setting(id: string, seed: number): Town {
  const s = SETTING[id] ?? {};
  const t = town(s.map ?? 'city', seed);
  t.deps.hour = s.hour ?? 13;
  t.deps.night = t.deps.hour > 20 || t.deps.hour < 5 ? 1 : 0;
  t.now.raining = s.raining ?? 0;
  t.deps.snow = s.snow ?? 0;
  if (s.foot) t.deps.playerInCar = false;
  // A straight coast 40 m along from the player.
  if (s.shore) { const x0 = t.eye.x + 40; t.deps.shore = (x) => x0 - x; }
  t.events.director.held = true;
  return t;
}

/** Start it, trying again as the town moves about, on a few seeds. */
function staged(id: string): Town {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const t = setting(id, seed);
    t.now.held = true;
    for (let k = 0; k < 6; k++) {
      t.run(1);
      const spec = t.events.director.specs.get(id)!;
      if (spec.weight(t.events.world) > 0 && t.events.start(id)) return t;
    }
  }
  throw Error(`${id} never found anywhere to happen`);
}

function expectNoTrace(t: Town): void {
  expect(t.events.director.live).toHaveLength(0);
  expect(t.traffic.closedRoads.size, 'roads still shut').toBe(0);
  expect([...t.solids], 'things still in the way').toEqual([]);
  expect(t.traffic.agents.filter((a) => a.sceneLocked).length, 'cars still held').toBe(0);
  expect(t.traffic.agents.filter((a) => a.call && !a.call.route).length).toBe(0);
  expect(t.crowd.pedestrians.filter((p) => p.sceneLocked).length - t.events.everyday.counts.asked, 'people still held').toBe(0);
  expect([t.state.power, t.state.fog, t.state.guide, t.state.heli, t.state.shark, t.state.beast]).toEqual([0, 0, null, false, false, false]);
  expect(t.events.mark).toBeNull();
}

describe('the catalogue', () => {
  it('has at least twenty-four different events, every one of them for somewhere', () => {
    expect(CATALOGUE.length).toBeGreaterThanOrEqual(24);
    expect(new Set(CATALOGUE.map((e) => e.id)).size).toBe(CATALOGUE.length);
    for (const id of Object.keys(SETTING)) expect(CATALOGUE.some((e) => e.id === id), id).toBe(true);
  });

  describe.each(CATALOGUE.map((e) => e.id))('%s', (id) => {
    it('happens, ends by itself and leaves nothing behind', () => {
      const t = staged(id);
      let most = 0;
      const over = t.run(330, undefined, () => {
        most = Math.max(most, t.events.props.things.length + t.events.props.waters.length);
        for (const a of t.traffic.agents) if (!Number.isFinite(a.x + a.z + a.yaw + a.speed)) throw Error(`a car is nowhere: ${a.archetype}`);
        for (const p of t.crowd.pedestrians) if (!Number.isFinite(p.x + p.z + p.yaw)) throw Error('somebody is nowhere');
        return t.events.director.live.length === 0;
      });
      if (process.env.EVENT_LOG) console.log(id, t.deps.simTime.toFixed(0), 's,', most, 'things\n ', t.log.join('\n  '));
      expect(over, 'still going').toBe(true);
      expectNoTrace(t);
      // Nobody is looking: what lay about is soon gone too.
      t.run(60, undefined, () => t.events.props.things.length === t.events.everyday.counts.boards + t.events.everyday.counts.pigeons && t.events.world.tidied);
      expect(t.events.props.waters).toHaveLength(0);
    }, 60000);

    it('goes back to nothing when it is cut short with the player in the middle of it', () => {
      const t = staged(id);
      t.run(14, (w) => { const m = w.events.mark ?? w.events.director.live[0]?.run as unknown as { x: number; z: number } | undefined; if (m) w.towards(m, 13, 3); });
      t.events.stop();
      expectNoTrace(t);
      expect(t.events.props.things).toHaveLength(0);
    }, 30000);
  });
});
