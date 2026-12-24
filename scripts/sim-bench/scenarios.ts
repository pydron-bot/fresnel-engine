/**
 * The simulation half of a frame with nothing drawn, for `scripts/sim-bench.mjs`: Curbside's traffic, people, police
 * and street scenes on its real maps, and DMS characters. Each scenario is a fixed script from a fixed seed, so two
 * builds of the engine do the same work, and `fingerprint` (every body's exact numbers) says whether they came to the
 * same result, to the last bit.
 */
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { CollisionWorld, ParticleSystem } from '../../src/index';
import { ARTICULATED_BODY as B, ArticulatedHumanoid, DmsSupervisor } from '../../src/kits/characters/index';
import { DynamicFlashLights } from '../../src/kits/stylized/index';
import type { VehicleState } from '../../src/kits/vehicles/index';
import { RoadGraph, SidewalkCrowdSim, TrafficSystem } from '../../src/kits/urban/index';
import { CURBSIDE_CROWD_PROFILE } from '../../examples/curbside-city/crowdProfile';
import { collideCurbsideCars, collideCurbsideStatic, createPhysicsCar, stepCurbsideCar, type PhysicsCarState } from '../../examples/curbside-city/curbsidePhysics';
import type { VehicleArchetype } from '../../examples/curbside-city/economy';
import { LivingCityDirector, type CityLifeStepDeps, type CurbsideMapId } from '../../examples/curbside-city/livingCity';
import { CurbsidePedAiRuntime } from '../../examples/curbside-city/pedestrianAiRuntime';
import { placesOf } from '../../examples/curbside-city/placeLife';
import { CurbsidePoliceForce } from '../../examples/curbside-city/police';
import { CURBSIDE_CITY_TRAFFIC, CURBSIDE_COUNTRY_TRAFFIC, CURBSIDE_PORT_TRAFFIC, CURBSIDE_RESORT_TRAFFIC, TOWN_SERVICES, VALLEY_SERVICES } from '../../examples/curbside-city/trafficProfile';
import { VEHICLE_BODIES, VEHICLE_HEALTH, VEHICLE_SPECS } from '../../examples/curbside-city/vehicles';

const DT = 1 / 60;

/** A running scenario. `parts`: ms spent since the last read, by system. */
export interface SimRun {
  step(): void;
  parts: Record<string, number>;
  /** Off: steps don't add to the fingerprint (reading everybody makes garbage of its own). */
  recording: boolean;
  fingerprint(): string;
}

export interface SimScenario {
  name: string;
  what: string;
  /** Steps let go by before measuring (everyone finds their place, the code warms up), and steps measured. */
  warm: number;
  steps: number;
  start(root: string): SimRun;
}

/** FNV-1a over the exact bits of every number given. */
class Bits {
  private h = 0x811c9dc5;
  private readonly f = new Float64Array(1);
  private readonly u = new Uint32Array(this.f.buffer);

  add(v: number): void {
    this.f[0] = v;
    this.h = Math.imul(this.h ^ this.u[0], 0x01000193);
    this.h = Math.imul(this.h ^ this.u[1], 0x01000193);
  }

  /**
   * Every number and flag kept in `o`, and in the objects named in `inside`. By name, and leaving out what is unset,
   * false or nought, so that how an object is laid out makes no difference, only what it says.
   */
  object(o: object, inside: readonly string[] = []): void {
    for (const k of Object.keys(o).sort()) {
      if (Object.getOwnPropertyDescriptor(o, k)!.get) continue;
      const v = (o as Record<string, unknown>)[k];
      if (typeof v === 'object' && v && inside.includes(k)) this.object(v);
      if (typeof v !== 'number' && v !== true) continue;
      if (Object.is(v, 0)) continue;
      this.h = Math.imul(this.h ^ (k.length * 256 + k.charCodeAt(0)), 0x01000193);
      this.add(v === true ? 1 : v);
    }
  }

  get text(): string {
    return (this.h >>> 0).toString(16).padStart(8, '0');
  }
}

/** Marsaglia's xorshift: the scenario's own dice, apart from the systems'. */
function dice(seed: number): () => number {
  let x = seed | 0;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) / 4294967296;
  };
}

/** A list filled afresh every step from objects it keeps, so that the script itself makes no garbage. */
class Refilled<T> {
  private readonly filled: T[] = [];
  private readonly kept: T[] = [];
  private count = 0;

  constructor(private readonly make: () => T) {}

  /** What has been filled in since `clear`. (Cut to length only here: a list emptied gives its memory back.) */
  get list(): T[] {
    if (this.filled.length !== this.count) this.filled.length = this.count;
    return this.filled;
  }

  clear(): void {
    this.count = 0;
  }

  /** The next record, to be written all over: it still says what it said last frame. */
  next(): T {
    const n = this.count++;
    return (this.filled[n] = this.kept[n] ??= this.make());
  }
}

interface TownOptions {
  map: CurbsideMapId;
  moving: number;
  parked: number;
  people: number;
  /** Police after the player. */
  stars?: number;
  /** Street scenes, services and people's reactions as well as traffic. */
  life?: boolean;
  /** A car near the player is shoved off its lane every so many steps. */
  shoveEvery?: number;
}

/** A town as the game steps it: the player drives a slow loop about the start. */
function town(root: string, o: TownOptions): SimRun {
  const map = JSON.parse(readFileSync(`${root}/examples/public/assets/curbside/maps/${o.map}.json`, 'utf8'));
  const graph = RoadGraph.fromNetwork(map.roads.nodes, map.roads.edges);
  const valley = o.map === 'northridge' || o.map === 'northpass';
  const collision = new CollisionWorld(24);
  for (const l of map.lots ?? []) if (l.kind === 'building') collision.addOrientedBox(l.id, l.x, l.z, l.w, l.d, l.rot, 'building', l.h);
  const scene = new THREE.Scene();
  const traffic = new TrafficSystem(scene, graph, o.moving, () => 0, {
    seed: 1337,
    parkedCount: o.parked,
    metresPerCar: o.map === 'city' ? 0 : 50,
    always: valley ? VALLEY_SERVICES : TOWN_SERVICES,
    profile: valley ? CURBSIDE_COUNTRY_TRAFFIC : o.map === 'sterling' ? CURBSIDE_PORT_TRAFFIC : o.map === 'palmera' ? CURBSIDE_RESORT_TRAFFIC : CURBSIDE_CITY_TRAFFIC,
    physics: {
      specFor: (a) => VEHICLE_SPECS[a as VehicleArchetype],
      bodyFor: (a) => VEHICLE_BODIES[a as VehicleArchetype],
      healthFor: (a) => VEHICLE_HEALTH[a as VehicleArchetype],
    },
  });
  // The game draws them per frame (`refreshVisuals`), not per step.
  traffic.visualHooks = {};
  const crowd = new SidewalkCrowdSim(graph, Math.max(1, o.people), { seed: 1337, profile: CURBSIDE_CROWD_PROFILE });
  const player = createPhysicsCar('sedan', map.places.spawn.x, map.places.spawn.z, 0);
  crowd.seedAround(player.x, player.z);
  const force = new CurbsidePoliceForce(10, 14);
  const pedAi = new CurbsidePedAiRuntime(crowd, { seed: 1337, districtAt: () => 'downtown' });
  const director = new LivingCityDirector(scene);
  const eye = new THREE.Vector3(player.x, 0, player.z);
  const spawn = { x: player.x, z: player.z };
  const deps = {
    dt: DT, simTime: 0, hour: 12, night: 0, playerX: eye.x, playerZ: eye.z, playerInCar: true, playerSpeed: 9,
    playerCarArch: 'sedan', sunDir: new THREE.Vector3(0, 1, 0), graph, traffic, crowd, pedModels: [], mapId: o.map, mountain: valley,
    places: placesOf(map, o.map), wanted: o.stars ?? 0,
    particles: new ParticleSystem(scene, 64, 64), flashes: new DynamicFlashLights(), surfaceY: () => 0, restorePedLook: () => {},
  } as CityLifeStepDeps;
  const parts = { traffic: 0, crowd: 0, reactions: 0, police: 0, life: 0 };
  const rand = dice(4242);
  const bodies: VehicleState[] = [];
  const sirens = new Refilled(() => ({ x: 0.5, z: 0.5, vx: 0.5, vz: 0.5 }));
  const vehicles = new Refilled(() => ({ x: 0.5, z: 0.5, vx: 0.5, vz: 0.5, halfWidth: 1, halfLength: 2.2, heading: 0.5, body: player.body }));
  const others = new Refilled(() => ({ x: 0.5, z: 0.5 }));
  // The lists the game hands its sims, filled by small functions of their own so that V8 compiles them early.
  const fillBodies = (): void => {
    sirens.clear();
    bodies.length = 0;
    bodies.push(player);
    for (const s of force.slots) {
      if (!s.inDuty) continue;
      bodies.push(s.phys);
      if (s.dismissed) continue;
      const w = sirens.next();
      w.x = s.phys.x;
      w.z = s.phys.z;
      w.vx = s.phys.vx;
      w.vz = s.phys.vz;
    }
    traffic.sirenSources = sirens.list;
    traffic.externalBodies = bodies;
  };
  const fillVehicles = (): void => {
    vehicles.clear();
    const own = vehicles.next();
    own.x = player.x;
    own.z = player.z;
    own.vx = player.vx;
    own.vz = player.vz;
    own.heading = player.heading;
    own.body = player.body;
    for (const c of traffic.agents) {
      if (Math.abs(c.x - eye.x) > 75 || Math.abs(c.z - eye.z) > 75) continue;
      const v = vehicles.next();
      v.x = c.x;
      v.z = c.z;
      v.vx = Math.sin(c.yaw) * c.speed;
      v.vz = Math.cos(c.yaw) * c.speed;
      v.heading = c.yaw;
      v.body = c.sim.body;
    }
  };
  const fillOthers = (): void => {
    others.clear();
    for (const s of force.slots) {
      if (!s.inDuty || s.carLost) continue;
      const o = others.next();
      o.x = s.phys.x;
      o.z = s.phys.z;
    }
    for (const c of traffic.agents) {
      if (Math.abs(c.x - eye.x) >= 75 || Math.abs(c.z - eye.z) >= 75) continue;
      const o = others.next();
      o.x = c.x;
      o.z = c.z;
    }
  };
  /** A police car against the traffic: whoever it touches is woken. */
  const shoulder = (cop: PhysicsCarState): void => {
    for (const c of traffic.agents) {
      if (c.away || c.sceneLocked) continue;
      const x = c.sim.x;
      const z = c.sim.z;
      const hit = collideCurbsideCars(cop, c.sim, undefined, c.archetype as VehicleArchetype);
      if (hit > 0 || x !== c.sim.x || z !== c.sim.z) traffic.wake(c);
    }
  };
  const target = { x: 0, z: 0, inCar: true, alive: true };
  const view = { minX: 0, maxX: 0, minZ: 0, maxZ: 0 };
  const bits = new Bits();
  let frame = 0;
  let time = 0;

  const step = (): void => {
    frame++;
    time += DT;
    const a = time * 0.12;
    const heading = a + Math.PI / 2;
    player.vx = -Math.sin(a) * 60 * 0.12;
    player.vz = Math.cos(a) * 60 * 0.12;
    player.x = eye.x = spawn.x + Math.cos(a) * 60;
    player.z = eye.z = spawn.z + Math.sin(a) * 60;
    player.heading = heading;
    if (o.shoveEvery && frame % o.shoveEvery === 0) {
      const near = traffic.agents.filter((c) => !c.away && !c.parked && !c.loose && !c.sceneLocked && Math.hypot(c.x - eye.x, c.z - eye.z) < 90);
      const c = near[Math.floor(rand() * near.length)];
      if (c) {
        const way = rand() * Math.PI * 2;
        c.sim.vx += Math.cos(way) * 6;
        c.sim.vz += Math.sin(way) * 6;
        c.sim.yawRate += (rand() - 0.5) * 3;
        traffic.wake(c);
      }
    }
    fillBodies();

    let t0 = performance.now();
    traffic.update(DT, time, eye, 0, collision);
    traffic.consumeEvents();
    let t1 = performance.now();
    parts.traffic += t1 - t0;

    if (o.people > 0) {
      fillVehicles();
      target.x = eye.x;
      target.z = eye.z;
      view.minX = eye.x - 36;
      view.maxX = eye.x + 36;
      view.minZ = eye.z - 32;
      view.maxZ = eye.z + 32;
      t0 = performance.now();
      crowd.update(DT, time, 12, 0, target, vehicles.list, view, collision);
      t1 = performance.now();
      parts.crowd += t1 - t0;
      if (o.life && frame % 900 === 0) pedAi.emit('crash', eye.x + 12, eye.z, { isPlayerSource: true });
      t0 = performance.now();
      pedAi.tick(DT, eye.x, eye.z, 7, false, 'fists');
      parts.reactions += performance.now() - t0;
    }

    if (o.stars) {
      fillOthers();
      t0 = performance.now();
      force.step({
        dt: DT, simTime: time, stars: o.stars, tracked: true, lead: null, suspectX: eye.x, suspectZ: eye.z, suspectVx: player.vx, suspectVz: player.vz,
        suspectHeading: heading, suspectInCar: true, suspectArmed: true, suspectStunned: false,
        viewRect: view, graph, collision, otherCars: others.list,
      });
      for (const s of force.slots) {
        if (!s.inDuty || s.carLost) continue;
        const fromX = s.phys.x;
        const fromZ = s.phys.z;
        stepCurbsideCar(s.phys, force.driveSlot(s, o.stars, DT, graph, others.list, player.body), DT, s.phys.damage);
        collideCurbsideStatic(s.phys, collision, fromX, fromZ);
        shoulder(s.phys);
      }
      parts.police += performance.now() - t0;
    }

    if (o.life) {
      deps.simTime = time;
      deps.playerX = eye.x;
      deps.playerZ = eye.z;
      t0 = performance.now();
      director.stepCityLife(deps);
      parts.life += performance.now() - t0;
    }

    if (run.recording && frame % 20 === 0) {
      for (const c of traffic.agents) bits.object(c, ['sim', 'damage']);
      for (const p of crowd.pedestrians) bits.object(p, ['walk']);
      for (const s of force.slots) bits.object(s, ['phys']);
      for (const f of force.officers) bits.object(f);
    }
  };
  const run: SimRun = { step, parts, recording: true, fingerprint: () => bits.text };
  return run;
}

/** `count` DMS characters: standing, shoved, falling, shot and getting up again, on a loop. */
function bodies(count: number): SimRun {
  const flat = { heightAt: () => 0 };
  const sups = Array.from({ length: count }, (_, i) => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(i * 2.5, 0, 0, (i * 0.7) % (Math.PI * 2));
    return new DmsSupervisor(rig);
  });
  const parts = { bodies: 0 };
  const bits = new Bits();
  const push = new THREE.Vector3();
  let frame = 0;
  const step = (): void => {
    const f = frame++ % 480;
    for (let i = 0; i < count; i++) {
      const { rig } = sups[i];
      if (f === 60 && i % 3 === 1) rig.applyImpulseAtBody(B.CHEST, push.set(28, 0, 12));
      if (f === 60 && i % 3 === 2) {
        rig.applyImpulseAtBody(B.CHEST, push.set(0, 18, 60));
        sups[i].send('catchFall');
      }
      if (f === 240 && i % 4 === 0) sups[i].send('shot', { bodyIndex: B.CHEST, dir: new THREE.Vector3(0.4, 0, -1), impulse: 30 });
    }
    const t0 = performance.now();
    for (let i = 0; i < count; i++) sups[i].step(DT, flat);
    parts.bodies += performance.now() - t0;
    if (run.recording && frame % 20 === 0) {
      for (const s of sups) for (const b of s.rig.bodies) {
        bits.object(b.pos);
        bits.object(b.vel);
        for (const v of [b.quat.x, b.quat.y, b.quat.z, b.quat.w]) bits.add(v);
      }
    }
  };
  const run: SimRun = { step, parts, recording: true, fingerprint: () => bits.text };
  return run;
}

export const SCENARIOS: readonly SimScenario[] = [
  { name: 'city traffic', what: '96 moving and 54 parked cars in the City, one shoved off its lane every 2 s', warm: 600, steps: 1200, start: (r) => town(r, { map: 'city', moving: 96, parked: 54, people: 0, shoveEvery: 120 }) },
  { name: 'phone street', what: 'a phone\'s City: 48 moving and 30 parked cars, 72 people, street scenes', warm: 600, steps: 1200, start: (r) => town(r, { map: 'city', moving: 48, parked: 30, people: 72, life: true }) },
  { name: 'city chase', what: 'the full City: 96 and 54 cars, 120 people, street scenes and four stars of police', warm: 600, steps: 1200, start: (r) => town(r, { map: 'city', moving: 96, parked: 54, people: 120, life: true, stars: 4, shoveEvery: 300 }) },
  { name: 'northridge', what: 'Northridge: curved country roads, 48 moving and 30 parked cars, 72 people', warm: 600, steps: 1200, start: (r) => town(r, { map: 'northridge', moving: 48, parked: 30, people: 72, life: true, shoveEvery: 300 }) },
  { name: 'eight bodies', what: 'eight DMS characters standing, shoved, falling and getting up', warm: 240, steps: 720, start: () => bodies(8) },
];
