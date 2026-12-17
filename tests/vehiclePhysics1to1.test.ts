import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  CollisionWorld,
} from '../src/index';
import {
  RoadGraph,
  TrafficSystem,
} from '../src/kits/urban/index';
import {
  ARCADE_GRAVITY,
  PitCredit,
  collideVehicleStatic,
  collideVehicles,
  createVehicleState,
  forwardSpeed,
  lateralSpeed,
  launchVehicle,
  stepVehicle,
  type CarContact,
  type VehicleState,
} from '../src/kits/vehicles/index';
import {
  ALL_VEHICLE_ARCHETYPES,
  VEHICLE_ARCHETYPE_SPECS,
  VEHICLE_BODIES,
  VEHICLE_HEALTH,
  VEHICLE_SPECS,
  vehiclePaint,
} from '../examples/curbside-city/vehicles';
import { createPhysicsCar, stepCurbsideCar } from '../examples/curbside-city/curbsidePhysics';
import type { VehicleArchetype } from '../examples/curbside-city/economy';
import { CURBSIDE_CITY_TRAFFIC } from '../examples/curbside-city/trafficProfile';

const DT = 1 / 60;
const run = (s: VehicleState, arch: VehicleArchetype, c: { throttle: number; steer: number; handbrake: boolean; boost?: boolean }, seconds: number) => {
  for (let t = 0; t < seconds; t += DT) stepVehicle(s, c, VEHICLE_SPECS[arch], DT);
};

/** Original Curbside `entities/vehicle.ts`: maxSpeed / accel / brake, steerRate / resp / grip / latAccel, hbGrip / driftGrip / recover / carry, mass, HP, body (n, r, rear, front, hw). */
const ORIGINAL: Record<VehicleArchetype, [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number]> = {
  sedan: [33, 14, 26, 2.6, 10, 9, 21, 1.4, 2.5, 2.2, 0.35, 1, 100, 3, 0.98, -1.38, 1.38, 0.98],
  compact: [30, 13, 26, 2.9, 12, 9.5, 22, 1.4, 2.5, 2.2, 0.35, 0.85, 90, 3, 0.98, -1.38, 1.38, 0.98],
  sports: [42, 20, 30, 3, 15, 10.5, 26, 1.1, 2.4, 1.8, 0.42, 0.9, 90, 3, 0.98, -1.38, 1.38, 0.98],
  van: [27, 11, 19, 2.1, 6, 7.5, 16, 1.9, 3.8, 3, 0.25, 1.6, 140, 3, 0.98, -1.38, 1.38, 0.98],
  police: [34, 17, 28, 2.7, 11, 9, 24, 1.4, 2.5, 2.2, 0.35, 1.15, 130, 3, 0.98, -1.38, 1.38, 0.98],
  taxi: [32, 13, 26, 2.6, 10, 9, 20, 1.4, 2.5, 2.2, 0.35, 1, 100, 3, 0.98, -1.38, 1.38, 0.98],
  pickup: [31, 12, 26, 2.3, 8, 8, 18, 1.6, 3.4, 2.2, 0.35, 1.35, 125, 3, 0.98, -1.38, 1.38, 0.98],
  muscle: [40, 18, 25, 2.6, 10, 8.5, 20, 1, 2, 1.5, 0.46, 1.15, 110, 3, 1, -1.45, 1.45, 1],
  limo: [32, 11, 21, 2, 4.5, 6.5, 15, 1.3, 2.8, 1.4, 0.3, 1.7, 150, 4, 1, -2.45, 2.45, 1],
  police_suv: [35, 16, 27, 2.5, 10, 8.5, 22, 1.4, 3, 2.2, 0.35, 1.45, 160, 3, 1.02, -1.48, 1.55, 1.02],
  swat: [30, 12, 20, 2, 6, 8, 16, 2, 4, 3, 0.35, 2.2, 220, 3, 1.18, -1.86, 2.07, 1.25],
  ambulance: [29, 11, 20, 2.1, 6, 7.5, 16, 1.4, 3.8, 3, 0.35, 1.8, 160, 3, 1.1, -1.94, 2.02, 1.13],
  firetruck: [25, 8, 16, 1.7, 4.5, 7, 13, 2.4, 4.5, 3.5, 0.15, 3, 300, 5, 1.28, -3.36, 3.44, 1.31],
  garbage_truck: [21, 6.5, 15, 1.7, 4, 7, 12, 2.4, 4.5, 3.5, 0.15, 3.1, 320, 4, 1.28, -3.06, 3.14, 1.31],
  tow_truck: [27, 10, 19, 2, 6, 7.5, 15, 1.4, 3.8, 3, 0.35, 2, 180, 4, 1.12, -2.38, 2.15, 1.16],
  ice_cream_van: [22, 8, 17, 2, 5, 7, 13, 1.4, 3.8, 3, 0.35, 1.5, 120, 3, 1.1, -1.64, 1.72, 1.11],
  bus: [22, 6, 14, 1.5, 4, 7, 12, 2.6, 4.8, 4, 0.1, 3.4, 320, 5, 1.3, -4.74, 4.83, 1.33],
  scooter: [24, 19, 24, 3.6, 16, 12, 29, 3, 5, 3.5, 0.3, 0.35, 35, 2, 0.44, -0.4, 0.42, 0.31],
  cop_bike: [38, 26, 28, 3.4, 15, 12, 30, 2.6, 4.5, 3, 0.35, 0.5, 60, 3, 0.45, -0.64, 0.66, 0.38],
  logging_truck: [23, 5.5, 13, 1.45, 3.8, 7, 11, 2.6, 4.8, 4, 0.1, 3.8, 340, 6, 1.25, -6.3, 5.95, 1.3],
  wagon: [31, 12.5, 26, 2.4, 8.5, 8.6, 19.5, 1.4, 2.8, 2.2, 0.35, 1.15, 105, 3, 0.98, -1.58, 1.58, 0.98],
  rv: [25, 7.5, 16, 1.8, 4.5, 7, 13, 2.2, 4, 3.2, 0.15, 2.3, 200, 4, 1.2, -3.2, 3.2, 1.3],
  snowplough: [22, 7, 16, 1.7, 4.5, 7.5, 13, 2.4, 4.5, 3.5, 0.15, 3.3, 320, 5, 1.28, -2.8, 4.25, 1.6],
  atv: [24, 17, 24, 3.2, 14, 10, 22, 2, 3.4, 2.6, 0.4, 0.5, 55, 2, 0.58, -0.4, 0.4, 0.58],
  snowmobile: [28, 16, 18, 2.9, 12, 8.5, 19, 1.6, 2.6, 2.2, 0.45, 0.45, 45, 3, 0.5, -0.95, 1.15, 0.5],
};

describe('v5.0.0 — 1:1 Curbside vehicle model (one integrator, 25 archetypes)', () => {
  it('carries all 25 archetypes with the original handling, mass, HP and footprints (no fallbacks)', () => {
    expect(ALL_VEHICLE_ARCHETYPES).toHaveLength(25);
    for (const a of ALL_VEHICLE_ARCHETYPES) {
      const [top, acc, brk, sr, resp, grip, lat, hb, dg, rec, carry, mass, hp, n, r, rear, front, hw] = ORIGINAL[a];
      const s = VEHICLE_SPECS[a];
      expect([s.maxSpeed, s.accel, s.brakeDecel, s.steerRate, s.steerResponse, s.grip, s.latAccel], a).toEqual([top, acc, brk, sr, resp, grip, lat]);
      expect([s.handbrakeGrip, s.driftGrip, s.driftRecover, s.driftCarry, s.mass], a).toEqual([hb, dg, rec, carry, mass]);
      expect(VEHICLE_HEALTH[a], a).toBe(hp);
      const b = VEHICLE_BODIES[a];
      expect(b.offsets.length, a).toBe(n);
      expect(b.radius, a).toBe(r);
      expect(b.offsets[0], a).toBeCloseTo(rear, 6);
      expect(b.offsets[n - 1], a).toBeCloseTo(front, 6);
      expect(b.halfWidth, a).toBe(hw);
      expect(VEHICLE_ARCHETYPE_SPECS[a].maxSpeed).toBe(top);
      expect(VEHICLE_ARCHETYPE_SPECS[a].maxHp).toBe(hp);
    }
    expect(VEHICLE_SPECS.muscle.launch).toBe(2.3);
    expect(VEHICLE_SPECS.muscle.burnoutCharge).toBe(0.6);
  });

  it('paints like the original population: fixed liveries, own sets, else the street palette', () => {
    const r = () => 0.5;
    expect(vehiclePaint('taxi', r)).toBe(0xf2c12e);
    expect(vehiclePaint('swat', r)).toBe(0x1b1f27);
    expect([0x121316, 0xf2f2ee, 0x1c1c24]).toContain(vehiclePaint('limo', r));
    expect([0xc8342b, 0x2f6fc0, 0xd9d6cc, 0xe8b923, 0x3d7a4a, 0x1f2328, 0x8a8f96, 0x7a2f5a, 0xc86a2b]).toContain(vehiclePaint('scooter', r));
  });

  it('reaches exactly its maxSpeed flat out, and a burst set of rims halves it', () => {
    const s = createVehicleState(0, 0, 0);
    run(s, 'sedan', { throttle: 1, steer: 0, handbrake: false }, 40);
    expect(forwardSpeed(s)).toBeGreaterThan(32.5);
    expect(forwardSpeed(s)).toBeLessThanOrEqual(33.0001);
    const f = createVehicleState(0, 0, 0);
    for (let t = 0; t < 40; t += DT) stepVehicle(f, { throttle: 1, steer: 0, handbrake: false }, VEHICLE_SPECS.sedan, DT, { flat: 1, pull: 0 });
    expect(forwardSpeed(f)).toBeLessThanOrEqual(16.5001);
  });

  it("charges a muscle car's burnout in 0.6 s (a sedan's in 0.9 s) and launches harder", () => {
    const m = createVehicleState(0, 0, 0);
    const sd = createVehicleState(0, 0, 0);
    run(m, 'muscle', { throttle: 1, steer: 0, handbrake: true }, 0.62);
    run(sd, 'sedan', { throttle: 1, steer: 0, handbrake: true }, 0.62);
    expect(m.burnout).toBe(1);
    expect(sd.burnout).toBeLessThan(0.75);
    stepVehicle(m, { throttle: 1, steer: 0, handbrake: false }, VEHICLE_SPECS.muscle, DT);
    expect(m.launchTime).toBeCloseTo(1.4, 1);
  });

  it('turning creates real sideways slip (pre-rotation axes) and corners are capped at latAccel / speed', () => {
    const s = createVehicleState(0, 0, 0);
    run(s, 'sedan', { throttle: 1, steer: 0, handbrake: false }, 6);
    const v0 = forwardSpeed(s);
    expect(v0).toBeGreaterThan(25);
    stepVehicle(s, { throttle: 1, steer: 1, handbrake: false }, VEHICLE_SPECS.sedan, DT);
    stepVehicle(s, { throttle: 1, steer: 1, handbrake: false }, VEHICLE_SPECS.sedan, DT);
    expect(Math.abs(lateralSpeed(s))).toBeGreaterThan(0.01);
    run(s, 'sedan', { throttle: 1, steer: 1, handbrake: false }, 1);
    expect(Math.abs(s.yawRate)).toBeLessThanOrEqual(21 / Math.max(1, Math.abs(forwardSpeed(s))) + 1e-6);
    // Understeer scrub: asking for more turn than grip gives costs speed.
    expect(forwardSpeed(s)).toBeLessThan(v0);
  });

  it('flies ballistic in the air (no engine or steering), lands with its impact speed and a crooked-landing slide', () => {
    const s = createVehicleState(0, 0, 0);
    s.vz = 20;
    s.vx = 6;
    launchVehicle(s, 8);
    const heading0 = s.heading;
    let impact = 0;
    let t = 0;
    while (impact === 0 && t < 3) {
      impact = stepVehicle(s, { throttle: 1, steer: 1, handbrake: false, boost: true }, VEHICLE_SPECS.sedan, DT);
      t += DT;
    }
    expect(t).toBeCloseTo((2 * 8) / ARCADE_GRAVITY, 1);
    expect(impact).toBeGreaterThan(7);
    expect(s.heading).toBe(heading0);
    expect(s.slide).toBeGreaterThan(0.3);
  });
});

describe('v5.0.0 — 1:1 collision response (walls, sweep, clearance, PIT)', () => {
  it('turns a glancing nose-in parallel to the wall (fixed `left` sign, GLANCE_ALIGN 7) and damps yaw head-on', () => {
    const cw = new CollisionWorld(16);
    cw.addBox('wall', 2, -50, 6, 50, 'building', 10);
    const s = createVehicleState(0.8, 0, 0.3); // nose toward the wall on its +X side
    s.vx = Math.sin(0.3) * 15;
    s.vz = Math.cos(0.3) * 15;
    const impact = collideVehicleStatic(s, cw);
    expect(impact).toBeGreaterThan(0);
    // A negative yaw swings the nose back toward +Z: along the wall, not into it.
    expect(s.yawRate).toBeLessThan(-1);

    const h = createVehicleState(0.3, 0, Math.PI / 2); // straight into it (front circle overlaps the face)
    h.vx = 12;
    h.yawRate = 1;
    collideVehicleStatic(h, cw);
    expect(h.yawRate).toBeCloseTo(0.6, 5);
    expect(h.vx).toBeLessThan(0);
  });

  it('sweeps a fast move so a bike cannot tunnel through a thin bollard', () => {
    const cw = new CollisionWorld(8);
    cw.addCircle('post', 0, 2, 0.14, 'prop', 1);
    const fast = createPhysicsCar('cop_bike', 0, 0, 0);
    fast.vz = 60;
    const from = { x: 0, z: 0 };
    fast.z = 3; // one 3 m step straight through the post (< SWEEP_MAX 4 m, so it's travel, not a teleport)
    collideVehicleStatic(fast, cw, undefined, from);
    expect(fast.z).toBeLessThan(2);
    // Without the sweep the end-of-move resolve pushes it out of the post's far side.
    const tunnel = createPhysicsCar('cop_bike', 0, 3, 0);
    tunnel.vz = 60;
    collideVehicleStatic(tunnel, cw);
    expect(tunnel.z).toBeGreaterThan(2);
  });

  it('lets a car more than 1.1 m up pass over another (CLEARANCE)', () => {
    const a = createPhysicsCar('sedan', 0, 0, 0);
    const b = createPhysicsCar('sedan', 0.5, 0.5, 0);
    a.y = 1.5;
    expect(collideVehicles(a, b)).toBe(0);
    expect(a.x).toBe(0);
    a.y = 0.5;
    b.vx = -5; // closing on a
    expect(collideVehicles(a, b)).toBeGreaterThan(0);
  });

  it('pays a PIT only once the victim has really slewed 1.2 rad, once per 4 s', () => {
    const quarry = createPhysicsCar('sports', 0, 0, 0);
    quarry.vz = 14;
    const cop = createPhysicsCar('police', 1.75, -2.55, -0.45);
    cop.vx = -7.5;
    cop.vz = 13.5;
    const c: CarContact = { x: 0, z: 0, nx: 0, nz: 0, closingA: 0, closingB: 0 };
    const preSpeed = forwardSpeed(quarry);
    collideVehicles(cop, quarry, c, VEHICLE_SPECS.police.mass, VEHICLE_SPECS.sports.mass);
    expect(c.spinB ?? 0).toBeGreaterThanOrEqual(0.5);
    const pit = new PitCredit<object>();
    const key = {};
    pit.hit(key, quarry, c.spinB ?? 0, preSpeed, 15, 0);
    const out: object[] = [];
    let paid = 0;
    for (let t = 0; t < 3 && paid === 0; t += DT) {
      stepCurbsideCar(quarry, { throttle: 0, steer: 0, handbrake: false }, DT);
      paid += pit.step(() => quarry, t, out).length;
    }
    expect(paid).toBe(1);
    // A second hit inside PIT_REPEAT isn't watched.
    pit.hit(key, quarry, 1, 12, 15, 2);
    expect(pit.watchedCount).toBe(0);
    // A spin whose tyres bite before it turns is dropped unpaid.
    const calm = { heading: 0, spin: 0.6 };
    const other = {};
    pit.hit(other, calm, 0.6, 12, 15, 10);
    calm.spin = 0;
    expect(pit.step(() => calm, 10.1, out)).toHaveLength(0);
    expect(pit.watchedCount).toBe(0);
  });
});

describe('v5.0.0 — hybrid traffic (lane-following, woken onto physics by a hit)', () => {
  const makeTraffic = () => {
    const graph = RoadGraph.createGrid({ cols: 3, rows: 3, spacing: 64 });
    const traffic = new TrafficSystem(new THREE.Scene(), graph, 6, () => 0, {
      profile: CURBSIDE_CITY_TRAFFIC,
      parkedCount: 0,
      physics: {
        specFor: (a) => VEHICLE_SPECS[a as VehicleArchetype],
        bodyFor: (a) => VEHICLE_BODIES[a as VehicleArchetype],
        healthFor: (a) => VEHICLE_HEALTH[a as VehicleArchetype],
      },
    });
    return traffic;
  };

  it("mirrors each car's lane motion into a persistent sim with its archetype's footprint and health", () => {
    const traffic = makeTraffic();
    traffic.update(DT, 0);
    for (const a of traffic.agents) {
      expect(a.loose).toBe(false);
      expect(a.sim.x).toBe(a.x);
      expect(a.sim.heading).toBe(a.yaw);
      expect(a.sim.body).toBe(VEHICLE_BODIES[a.archetype as VehicleArchetype]);
      expect(a.hp).toBe(VEHICLE_HEALTH[a.archetype as VehicleArchetype]);
    }
  });

  it('a shoved car slides on physics, then its driver steers it back and it rejoins lane-following', () => {
    const traffic = makeTraffic();
    traffic.update(DT, 0);
    const a = traffic.agents[0];
    const x0 = a.x, z0 = a.z;
    // A side shove: 9 m/s sideways and a twist.
    a.sim.vx += Math.cos(a.sim.heading) * 9;
    a.sim.vz -= Math.sin(a.sim.heading) * 9;
    a.sim.yawRate = 2.5;
    a.sim.spin = 0.8;
    traffic.wake(a);
    expect(a.loose).toBe(true);
    traffic.update(DT * 20, 0.3);
    expect(Math.hypot(a.x - x0, a.z - z0)).toBeGreaterThan(0.5);
    let rejoinedAt = -1;
    for (let i = 0; i < 60 * 25; i++) {
      traffic.update(DT, 0.3 + i * DT);
      if (!a.loose) {
        rejoinedAt = i;
        break;
      }
    }
    expect(rejoinedAt).toBeGreaterThan(0);
    // Back on a lane: lane-following moves it again with no physics left over.
    expect(a.sim.spin).toBe(0);
    const before = { x: a.x, z: a.z };
    for (let i = 0; i < 60; i++) traffic.update(DT, 30 + i * DT);
    expect(Math.hypot(a.x - before.x, a.z - before.z)).toBeGreaterThan(2);
  });

  it('a car with nobody in it rolls to a stop where it was shoved and stays there', () => {
    const traffic = makeTraffic();
    traffic.update(DT, 0);
    const a = traffic.agents[1];
    a.occupied = false;
    a.sim.vx = 8;
    a.sim.vz = 0;
    traffic.wake(a);
    for (let i = 0; i < 60 * 8 && a.loose; i++) traffic.update(DT, i * DT);
    expect(a.loose).toBe(false);
    const rest = { x: a.x, z: a.z };
    for (let i = 0; i < 120; i++) traffic.update(DT, 10 + i * DT);
    expect(a.x).toBeCloseTo(rest.x, 3);
    expect(a.z).toBeCloseTo(rest.z, 3);
  });
});
