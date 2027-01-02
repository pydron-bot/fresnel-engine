import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three/webgpu';
import {
  CollisionWorld,
} from '../src/index';
import {
  RoadGraph,
  SidewalkCrowdSim,
  TrafficSystem,
  type TrafficAgent,
} from '../src/kits/urban/index';
import {
  PED_RADIUS,
  applyDamage,
  bodyDistance,
  collidePedVehicle,
  collideVehicles,
  collideVehiclesFully,
  createDamage,
  createVehicleState,
  damageStage,
  stepVehicle,
  type DamageState,
  type VehicleSpec,
  type VehicleState,
} from '../src/kits/vehicles/index';
import { LONG_PIVOT_REACH, REAR_AXLES, VEHICLE_BODIES, VEHICLE_HEALTH, VEHICLE_SPECS } from '../examples/curbside-city/vehicles';
import type { VehicleArchetype } from '../examples/curbside-city/economy';
import { CURBSIDE_CITY_TRAFFIC } from '../examples/curbside-city/trafficProfile';
import { CurbsideWeapons, VEHICLE_SHARE, rayHitVehicle, type CombatContext, type CombatPoliceTarget } from '../examples/curbside-city/weapons';
import { penetration } from './fixtures/vehicleOverlap';

const DT = 1 / 60;

function car(arch: VehicleArchetype, x: number, z: number, heading: number): VehicleState {
  const s = createVehicleState(x, z, heading);
  s.body = VEHICLE_BODIES[arch];
  return s;
}

// --- 3. Long vehicles turn about their rear axle ------------------------------------------------------------------

/** The bus's spec as the original has it: turning about its middle. */
const BUS_ORIGINAL: VehicleSpec = { ...VEHICLE_SPECS.bus, pivot: undefined };

/**
 * A bus rolling at `speed`, then full lock for `seconds`: how far its rear bumper swings out (away from the turn,
 * off the line it was driving along), m.
 */
function tailSwing(spec: VehicleSpec, speed: number, seconds: number): number {
  const s = car('bus', 0, 0, 0);
  s.vz = speed;
  const rear = -(VEHICLE_BODIES.bus.offsets[0] - VEHICLE_BODIES.bus.radius); // 6.04 m behind the middle
  let worst = 0;
  for (let t = 0; t < seconds; t += DT) {
    stepVehicle(s, { throttle: 0.2, steer: 1, handbrake: false }, spec, DT);
    // Full lock right-hand (steer +1): the heading falls, the nose swings toward −x; out is +x.
    const bx = s.x - Math.sin(s.heading) * rear;
    worst = Math.max(worst, bx);
  }
  return worst;
}

describe('6.6.1 — long vehicles turn about their rear axle (user-approved departure from the original)', () => {
  it("takes each long model's rear axle from vehicles.glb's wheel nodes, and only for the long bodies", () => {
    const glb = readFileSync(resolve(__dirname, '../examples/public/assets/curbside/vehicles.glb'));
    const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8')) as {
      nodes: { name?: string; translation?: number[]; children?: number[] }[];
      scenes: { nodes: number[] }[];
    };
    const wheels = new Map<string, number[]>();
    for (const r of json.scenes[0].nodes) {
      const root = json.nodes[r];
      const zs = new Set<number>();
      const walk = (i: number) => {
        const n = json.nodes[i];
        if (/_wheel_/.test(n.name ?? '')) zs.add(n.translation?.[2] ?? 0);
        for (const c of n.children ?? []) walk(c);
      };
      for (const c of root.children ?? []) walk(c);
      wheels.set(root.name!, [...zs].sort((a, b) => a - b));
    }
    for (const [arch, body] of Object.entries(VEHICLE_BODIES) as [VehicleArchetype, (typeof VEHICLE_BODIES)[VehicleArchetype]][]) {
      const long = body.reach > LONG_PIVOT_REACH;
      expect(REAR_AXLES[arch] !== undefined, arch).toBe(long);
      expect(VEHICLE_SPECS[arch].pivot, arch).toBe(REAR_AXLES[arch]);
      if (!long) continue;
      // The front axle steers; the rest (a truck's tandem, the logging truck's trailer) carry the rear.
      const z = wheels.get(arch)!;
      const unsteered = z.slice(0, -1);
      const axle = -unsteered.reduce((s, v) => s + v, 0) / unsteered.length;
      expect(REAR_AXLES[arch]!, arch).toBeCloseTo(axle, 3);
    }
    expect(REAR_AXLES.bus).toBe(3.6);
  });

  it("a bus's tail barely swings out in a tight turn (it swung out like a car's before)", () => {
    for (const speed of [4, 8, 12]) {
      const before = tailSwing(BUS_ORIGINAL, speed, 2);
      const after = tailSwing(VEHICLE_SPECS.bus, speed, 2);
      expect(before, `${speed} m/s`).toBeGreaterThan(0.6);
      expect(after, `${speed} m/s`).toBeLessThan(before * 0.45);
    }
  });

  it('on grip its rear axle runs (nearly) where it points; turning about its middle it skated sideways', () => {
    const slip = (spec: VehicleSpec) => {
      const s = car('bus', 0, 0, 0);
      s.vz = 8;
      const p = REAR_AXLES.bus!;
      let worst = 0;
      for (let t = 0; t < 3; t += DT) {
        const rx = s.x - Math.sin(s.heading) * p, rz = s.z - Math.cos(s.heading) * p;
        stepVehicle(s, { throttle: 0.2, steer: 0.7, handbrake: false }, spec, DT);
        const vx = (s.x - Math.sin(s.heading) * p - rx) / DT, vz = (s.z - Math.cos(s.heading) * p - rz) / DT;
        // Sideways speed of the rear axle against its forward speed (only the tyres' slip angle is left).
        const side = Math.abs(vx * Math.cos(s.heading) - vz * Math.sin(s.heading));
        worst = Math.max(worst, side / Math.max(1, Math.hypot(vx, vz)));
      }
      return worst;
    };
    const before = slip(BUS_ORIGINAL);
    const after = slip(VEHICLE_SPECS.bus);
    expect(after).toBeLessThan(before * 0.5);
    expect(after).toBeLessThan(0.2);
  });

  it('short cars keep the original turning about their middle (same trajectory to the bit)', () => {
    for (const arch of ['sedan', 'sports', 'van', 'police', 'muscle', 'police_suv', 'wagon', 'scooter'] as VehicleArchetype[]) {
      expect(VEHICLE_SPECS[arch].pivot, arch).toBeUndefined();
      const a = car(arch, 0, 0, 0);
      const b = car(arch, 0, 0, 0);
      a.vz = b.vz = 10;
      for (let t = 0; t < 2; t += DT) {
        stepVehicle(a, { throttle: 0.5, steer: 1, handbrake: false }, VEHICLE_SPECS[arch], DT);
        stepVehicle(b, { throttle: 0.5, steer: 1, handbrake: false }, { ...VEHICLE_SPECS[arch], pivot: 0 }, DT);
      }
      expect([a.x, a.z, a.heading]).toEqual([b.x, b.z, b.heading]);
    }
  });

  it("a drift or a spin turns it about its middle again (the rear is loose: it's not pinned)", () => {
    const a = car('bus', 0, 0, 0);
    const b = car('bus', 0, 0, 0);
    a.vz = b.vz = 12;
    a.spin = b.spin = 1;
    a.yawRate = b.yawRate = 2;
    stepVehicle(a, { throttle: 0, steer: 0, handbrake: false }, VEHICLE_SPECS.bus, DT);
    stepVehicle(b, { throttle: 0, steer: 0, handbrake: false }, BUS_ORIGINAL, DT);
    expect(a.x).toBeCloseTo(b.x, 12);
    expect(a.z).toBeCloseTo(b.z, 12);
  });

  it("lane traffic's bus: its middle keeps to the lane, its rear axle trails without slipping sideways", () => {
    const graph = RoadGraph.createGrid({ cols: 3, rows: 3, spacing: 90 });
    const traffic = new TrafficSystem(new THREE.Scene(), graph, 3, () => 0, {
      profile: CURBSIDE_CITY_TRAFFIC,
      parkedCount: 0,
      seed: 5,
      physics: { specFor: (a) => VEHICLE_SPECS[a as VehicleArchetype], bodyFor: (a) => VEHICLE_BODIES[a as VehicleArchetype] },
    });
    const bus = traffic.agents[0];
    bus.archetype = 'bus';
    bus.sim.body = VEHICLE_BODIES.bus;
    const p = REAR_AXLES.bus!;
    let turns = 0;
    let worst = 0;
    let rx = bus.x - Math.sin(bus.yaw) * p, rz = bus.z - Math.cos(bus.yaw) * p;
    for (let f = 0; f < 60 * 60; f++) {
      traffic.update(DT, f * DT);
      const nx = bus.x - Math.sin(bus.yaw) * p, nz = bus.z - Math.cos(bus.yaw) * p;
      const mx = nx - rx, mz = nz - rz;
      if (bus.inTurn) turns++;
      const m = Math.hypot(mx, mz);
      if (!bus.loose && bus.speed > 2 && m > 0.02 && m < 1) worst = Math.max(worst, Math.abs(mx * Math.cos(bus.yaw) - mz * Math.sin(bus.yaw)) / m);
      rx = nx;
      rz = nz;
    }
    expect(turns).toBeGreaterThan(60);
    expect(worst).toBeLessThan(0.12);
  });
});

// --- 1. Vehicles never pass through each other ---------------------------------------------------------------------

function laneTraffic(n: number): TrafficSystem {
  const graph = RoadGraph.createGrid({ cols: 2, rows: 2, spacing: 220 });
  return new TrafficSystem(new THREE.Scene(), graph, n, () => 0, {
    profile: CURBSIDE_CITY_TRAFFIC,
    parkedCount: 0,
    seed: 9,
    physics: {
      specFor: (a) => VEHICLE_SPECS[a as VehicleArchetype],
      bodyFor: (a) => VEHICLE_BODIES[a as VehicleArchetype],
      healthFor: (a) => VEHICLE_HEALTH[a as VehicleArchetype],
    },
  });
}

describe('6.6.1 — vehicles never pass through each other', () => {
  it('a car following a stopped bus stops at its tail, not its middle (the original sees a long body a point per circle)', () => {
    const traffic = laneTraffic(2);
    traffic.update(DT, 0);
    const [bus, follower] = traffic.agents;
    bus.archetype = 'bus';
    bus.sim.body = VEHICLE_BODIES.bus;
    follower.archetype = 'sedan';
    follower.sim.body = VEHICLE_BODIES.sedan;
    follower.edge = bus.edge;
    bus.t = 0.6;
    bus.maxSpeed = 0;
    bus.speed = 0;
    follower.t = 0.6 - 22 / bus.edge.length;
    follower.speed = 10;
    follower.maxSpeed = 10;
    for (let f = 0; f < 60 * 8; f++) traffic.update(DT, f * DT);
    expect(follower.loose).toBe(false);
    expect(follower.speed).toBeLessThan(0.1);
    // Its nose short of the bus's tail (6.04 m behind the bus's middle).
    expect(penetration(bus.sim, follower.sim)).toBeLessThan(-0.2);
    expect(Math.hypot(bus.x - follower.x, bus.z - follower.z)).toBeGreaterThan(6.04 + 2.36);
  });

  it("a lane car stops short of the game's own vehicles (the player's car, a police car) instead of driving into them", () => {
    const traffic = laneTraffic(1);
    traffic.update(DT, 0);
    const a = traffic.agents[0];
    a.maxSpeed = 12;
    a.speed = 12;
    // The player's car stopped in its lane 25 m ahead, at an angle.
    const ahead = traffic.agents[0].edge;
    const p = { x: a.x + ahead.dx * 25, z: a.z + ahead.dz * 25 };
    const player = car('van', p.x, p.z, Math.atan2(ahead.dx, ahead.dz) + 0.7);
    traffic.externalBodies = [player];
    for (let f = 0; f < 60 * 6; f++) traffic.update(DT, f * DT);
    expect(penetration(a.sim, player)).toBeLessThan(0);
    expect(a.speed).toBeLessThan(0.1);
  });

  it('two long bodies hit deep are parted in one step (one pair of circles a step left them inside each other)', () => {
    const mk = () => [car('bus', 0, 0, 0), car('firetruck', 1.6, 0.5, 0.1)] as const;
    const [a1, b1] = mk();
    collideVehicles(a1, b1, undefined, VEHICLE_SPECS.bus.mass, VEHICLE_SPECS.firetruck.mass);
    expect(penetration(a1, b1)).toBeGreaterThan(0.3);
    const [a2, b2] = mk();
    const impact = collideVehiclesFully(a2, b2, undefined, VEHICLE_SPECS.bus.mass, VEHICLE_SPECS.firetruck.mass);
    expect(impact).toBe(0); // at rest: a shove apart, no crash
    expect(penetration(a2, b2)).toBeLessThan(0.02);
  });
});

// --- 2. People can't walk through vehicles -------------------------------------------------------------------------

describe('6.6.1 — vehicles are solid to people on foot (1:1 original collidePedVehicle, the real footprint)', () => {
  it("someone walking into a bus anywhere along it stops at its side, its front or its back", () => {
    const bus = car('bus', 10, -4, 0.6);
    const fx = Math.sin(bus.heading), fz = Math.cos(bus.heading);
    const lx = Math.cos(bus.heading), lz = -Math.sin(bus.heading);
    for (const [along, side] of [[5.5, 0], [-5.8, 0.3], [4, 1.1], [-3, -1.2], [0, 0.4]]) {
      const ped = { x: bus.x + fx * along + lx * side, z: bus.z + fz * along + lz * side, vx: -fx, vz: -fz };
      for (let k = 0; k < 3; k++) collidePedVehicle(ped, bus, PED_RADIUS);
      expect(bodyDistance(bus, ped.x, ped.z), `${along},${side}`).toBeGreaterThan(PED_RADIUS - 1e-6);
    }
    // ...and not out of thin air: someone clear of it isn't moved.
    const clear = { x: bus.x + lx * 3, z: bus.z + lz * 3 };
    expect(collidePedVehicle(clear, bus)).toBe(0);
  });

  it('the crowd is pushed out of a vehicle that carries its body (a parked bus on the pavement edge)', () => {
    const graph = RoadGraph.createGrid({ cols: 3, rows: 3, spacing: 60 });
    const sim = new SidewalkCrowdSim(graph, 12, { seed: 3 });
    const target = { x: 0, z: 0, inCar: false, alive: true };
    sim.update(DT, 0, 12, 0, target, [], null);
    const p = sim.pedestrians[0];
    const bus = { x: p.x + 0.5, z: p.z + 2, vx: 0, vz: 0, heading: 0, body: VEHICLE_BODIES.bus };
    sim.update(DT, DT, 12, 0, target, [bus], null);
    if (p.mode !== 'down') expect(bodyDistance({ ...createVehicleState(bus.x, bus.z, 0), body: bus.body }, p.x, p.z)).toBeGreaterThan(PED_RADIUS - 1e-6);
  });
});

// --- 5. Gunfire on cars --------------------------------------------------------------------------------------------

interface FakeCar {
  x: number;
  z: number;
  yaw: number;
  speed: number;
  isPolice: boolean;
  away: boolean;
  sim: VehicleState;
  damage: DamageState;
}

function fakeTraffic(arch: VehicleArchetype, x: number, z: number, yaw: number): FakeCar {
  return { x, z, yaw, speed: 0, isPolice: false, away: false, sim: car(arch, x, z, yaw), damage: createDamage(VEHICLE_HEALTH[arch]) };
}

function weaponsWith(targets: FakeCar[], police: CombatPoliceTarget[] = [], leftCar: { sim: VehicleState; damage: DamageState } | null = null): CurbsideWeapons {
  const noop = () => {};
  const ctx = {
    scene: new THREE.Scene(),
    collision: new CollisionWorld(),
    particles: { burst: noop },
    decals: { spawn: noop },
    debris: {},
    flashes: { flash: noop },
    audio: { playWeaponSfx: noop },
    traffic: targets as unknown as TrafficAgent[],
    peds: [],
    police,
    officers: [],
    heliPos: new THREE.Vector3(0, 30, 0),
    heliActive: false,
    onAddHeat: noop,
    onAddCred: noop,
    onCameraShake: noop,
    onToast: noop,
    onTrafficDamaged: (ag: TrafficAgent, dmg: number) => applyDamage((ag as unknown as FakeCar).damage, dmg),
    onPoliceDamaged: (u: CombatPoliceTarget, dmg: number) => applyDamage((u as unknown as { dmg: DamageState }).dmg, dmg),
    leftCar: () => leftCar,
    onLeftCarDamaged: (dmg: number) => leftCar && applyDamage(leftCar.damage, dmg),
  } as unknown as CombatContext;
  return new CurbsideWeapons(ctx);
}

function shoot(w: CurbsideWeapons, origin: THREE.Vector3, at: THREE.Vector3, n: number): void {
  const dir = at.clone().sub(origin).normalize();
  for (let i = 0; i < n; i++) {
    w.update(2, i * 2);
    w.tryFire({ origin, aimDir: dir, driving: false, isTriggerDown: true, justPressed: true });
  }
}

describe('6.6.1 — gunfire damages cars by their real footprint and height', () => {
  it('counts a quick SMG tap once even when release precedes the simulation tick', () => {
    const w = weaponsWith([]);
    w.selectId('smg');
    w.addAmmo('smg', 6);
    const args = { origin: new THREE.Vector3(0,1,0), aimDir: new THREE.Vector3(0,0,1), driving: false, isTriggerDown: false, justPressed: true };
    const before = w.getAmmo('smg');
    expect(w.tryFire(args).fired).toBe(true);
    expect(w.tryFire(args).fired).toBe(false);
    w.update(1, 1);
    expect(w.tryFire({ ...args, justPressed: false }).fired).toBe(false);
    expect(w.getAmmo('smg')).toBe(before - 1);
  });

  it('pistol rounds into a sedan: smoking from the 4th (60%), on fire from the 7th (20%), as the original numbers say', () => {
    const sedan = fakeTraffic('sedan', 0, 10, Math.PI / 2);
    const w = weaponsWith([sedan]);
    w.selectId('pistol');
    const per = 34 * VEHICLE_SHARE; // 11.9 a round
    const stages: string[] = [];
    for (let k = 1; k <= 7; k++) {
      // Top-down aim from 10 m: the gun at 1.28 m, nearly level (the game's `aimDir.y` 0.01).
      shoot(w, new THREE.Vector3(0, 1.28, 0), new THREE.Vector3(0, 1.38, 10), 1);
      expect(sedan.damage.health, `round ${k}`).toBeCloseTo(100 - per * k, 9);
      stages.push(damageStage(sedan.damage));
    }
    expect(stages).toEqual(['ok', 'ok', 'ok', 'smoking', 'smoking', 'smoking', 'burning']);
  });

  it("a bus side-on far from its middle, and end-on from behind (the old 1.8 m circle round its middle missed both)", () => {
    const bus = fakeTraffic('bus', 0, 12, Math.PI / 2); // lying across the line of fire, its length along x
    const w = weaponsWith([bus]);
    w.selectId('pistol');
    // Side-on into its back third: 4.2 m from its middle.
    shoot(w, new THREE.Vector3(-4.2, 1.28, 0), new THREE.Vector3(-4.2, 1.3, 12), 2);
    expect(bus.damage.health).toBeCloseTo(VEHICLE_HEALTH.bus - 2 * 34 * VEHICLE_SHARE, 9);
    // End-on, from 15 m behind its tail, along its axis.
    const bus2 = fakeTraffic('bus', 0, 0, 0);
    const w2 = weaponsWith([bus2]);
    w2.selectId('pistol');
    shoot(w2, new THREE.Vector3(0.3, 1.28, -21), new THREE.Vector3(0.3, 1.3, 0), 3);
    expect(bus2.damage.health).toBeCloseTo(VEHICLE_HEALTH.bus - 3 * 34 * VEHICLE_SHARE, 9);
  });

  it('every gun: SMG rounds and shotgun pellets hit; a high first-person shot down into a door hits; one over the roof misses', () => {
    const sedan = fakeTraffic('sedan', 0, 8, Math.PI / 2);
    const w = weaponsWith([sedan]);
    w.selectId('smg');
    shoot(w, new THREE.Vector3(0, 1.28, 0), new THREE.Vector3(0, 1.3, 8), 5);
    expect(sedan.damage.health).toBeCloseTo(100 - 5 * 15 * VEHICLE_SHARE, 9);
    const s2 = fakeTraffic('sedan', 0, 6, Math.PI / 2);
    const w2 = weaponsWith([s2]);
    w2.selectId('shotgun');
    shoot(w2, new THREE.Vector3(0, 1.28, 0), new THREE.Vector3(0, 1.0, 6), 1);
    // Seven pellets, a car side-on at 6 m: most go in.
    expect(100 - s2.damage.health).toBeGreaterThanOrEqual(5 * 16 * VEHICLE_SHARE - 1e-9);
    // First person: the eye at 1.7 m, looking down at the door 5 m off; the ground under it doesn't stop the round first.
    const v = car('sedan', 0, 5, Math.PI / 2);
    const dir = new THREE.Vector3(0, 0.6 - 1.7, 5 - 0.98).normalize();
    expect(rayHitVehicle(0, 1.7, 0, dir.x, dir.y, dir.z, v)).toBeLessThan(Infinity);
    // Over its roof (aimed at a point 3 m up behind it): no hit.
    const up = new THREE.Vector3(0, 3 - 1.28, 10).normalize();
    expect(rayHitVehicle(0, 1.28, 0, up.x, up.y, up.z, v)).toBe(Infinity);
    // Straight down onto its roof from above (a high view): hits the roof.
    expect(rayHitVehicle(0, 6, 5, 0, -1, 0, v)).toBeCloseTo(6 - 1.7, 9);
  });

  it("police cars (and a burnt-out one) by their body, and the player's own car while they're out of it", () => {
    const phys = car('police_suv', 0, 9, Math.PI / 2);
    const unit = { active: true, pos: new THREE.Vector3(0, 0, 9), yaw: phys.heading, speed: 0, hp: 100, stunTimer: 0, phys, dmg: createDamage(120) };
    const husk = { active: false, husk: true, pos: new THREE.Vector3(0, 0, 30), yaw: 0, speed: 0, hp: 0, stunTimer: 0, phys: car('police', 2.5, 30, 0), dmg: createDamage(100) };
    const own = { sim: car('sports', 0, 18, 0), damage: createDamage(90) };
    const w = weaponsWith([], [unit, husk], own);
    w.selectId('pistol');
    shoot(w, new THREE.Vector3(1.6, 1.28, 0), new THREE.Vector3(1.6, 1.3, 9), 1); // 1.6 m off its middle, toward its nose
    expect(unit.dmg.health).toBeCloseTo(120 - 34 * VEHICLE_SHARE, 9);
    shoot(w, new THREE.Vector3(2.5, 1.28, 12), new THREE.Vector3(2.5, 1.3, 30), 1);
    expect(husk.dmg.health).toBeCloseTo(100 - 34 * VEHICLE_SHARE, 9);
    shoot(w, new THREE.Vector3(-3, 1.28, 18), new THREE.Vector3(0, 1.3, 18), 1);
    expect(own.damage.health).toBeCloseTo(90 - 34 * VEHICLE_SHARE, 9);
  });
});

describe('a spike strip laid in play', () => {
  it('is made of what the prewarmed one is made of, street light and all', () => {
    const w = weaponsWith([]) as unknown as { prewarmGroup(): THREE.Group; ctx: { scene: THREE.Scene }; stingers: CurbsideWeapons['stingers']; syncStingerMeshes(): void };
    const materials = (o: THREE.Object3D) => { const all = new Set<THREE.Material>(); o.traverse((m) => { if (m instanceof THREE.Mesh) all.add(m.material as THREE.Material); }); return all; };
    const warmed = materials(w.prewarmGroup());
    w.stingers.lay({ x: 0, z: 0, ax: 1, az: 0 } as Parameters<CurbsideWeapons['stingers']['lay']>[0], true);
    w.syncStingerMeshes();
    const laid = materials(w.ctx.scene);
    expect(laid.size).toBe(3);
    expect([...laid].filter((m) => !warmed.has(m))).toEqual([]);
  });
});
