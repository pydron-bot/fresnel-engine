import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  ROAD_VEHICLE_STEP, RoadVehicle, dryRoad, moveAlongRoad, moveInPlane, steerFor, torqueAt, type RoadVehicleInput, type RoadVehicleSpec,
} from '../src/physics/roadVehicle';
import type { DrivableModelId, RouteService } from '../examples/night-drive/contract';
import { isWheel, PedalAxis } from '../examples/night-drive/driving/controls';
import { RoadDriver, turnLimit, type DriveWish } from '../examples/night-drive/driving/driver';
import { DRIVABLE, MOTORCYCLE, PICKUP, SEDAN, SEMI } from '../examples/night-drive/driving/specs';
import { loadI44Route } from '../examples/night-drive/route/routeData';

const MPH = 0.44704;
const FT = 0.3048;
const DT = ROAD_VEHICLE_STEP;
const coast: RoadVehicleInput = { throttle: 0, brake: 0, steer: 0, reverse: false };
const none: DriveWish = { throttle: 0, brake: 0, steer: 0, direct: false };

function to60(spec: RoadVehicleSpec): number {
  const c = new RoadVehicle(spec);
  let t = 0;
  while (c.forward < 60 * MPH && t < 200) { c.step({ ...coast, throttle: 1 }, dryRoad()); t += DT; }
  return t;
}
function stopFeet(spec: RoadVehicleSpec, grip = 1): number {
  const c = new RoadVehicle(spec);
  c.reset(70 * MPH);
  let d = 0;
  for (let t = 0; t < 30 && c.forward > 0; t += DT) { c.step({ ...coast, brake: 1 }, { ...dryRoad(), grip }); d += c.forward * DT; }
  expect(c.forward).toBe(0);
  return d / FT;
}
function flatOut(spec: RoadVehicleSpec, percent = 0, from = 65 * MPH): RoadVehicle {
  const c = new RoadVehicle(spec);
  c.reset(from);
  for (let t = 0; t < 300; t += DT) c.step({ ...coast, throttle: 1 }, { ...dryRoad(), grade: Math.atan(percent / 100) });
  return c;
}
const between = (x: number, lo: number, hi: number): void => {
  expect(x).toBeGreaterThan(lo);
  expect(x).toBeLessThan(hi);
};

describe('a road vehicle in real units', () => {
  it('goes from 0 to 60 as its kind does', () => {
    between(to60(SEDAN), 7.5, 9.5);
    between(to60(PICKUP), 5.3, 7.5);
    between(to60(SEMI), 50, 75);
    between(to60(MOTORCYCLE), 3.4, 4.6);
  });
  it('stops from 70 as its kind does, and later in the wet', () => {
    between(stopFeet(SEDAN), 160, 200);
    between(stopFeet(PICKUP), 175, 220);
    between(stopFeet(SEMI), 250, 335);
    between(stopFeet(MOTORCYCLE), 150, 200);
    for (const s of Object.values(DRIVABLE)) expect(stopFeet(s, 0.68)).toBeGreaterThan(stopFeet(s) * 1.2);
  });
  it('has its top speed', () => {
    between(flatOut(SEDAN).forward / MPH, 122, 132);
    between(flatOut(PICKUP).forward / MPH, 100, 108);
    between(flatOut(SEMI).forward / MPH, 67, 71);
    between(flatOut(MOTORCYCLE).forward / MPH, 125, 140);
  });
  it('a loaded semi climbs 4 percent at 33 to 43 mph, in one gear, and 6 percent slower', () => {
    const c = flatOut(SEMI, 4);
    between(c.forward / MPH, 33, 43);
    const { gear } = c;
    for (let t = 0; t < 60; t += DT) { c.step({ ...coast, throttle: 1 }, { ...dryRoad(), grade: Math.atan(0.04) }); expect(c.gear).toBe(gear); }
    between(flatOut(SEMI, 6).forward / MPH, 20, 32);
  });
  it('changes a lane without swinging past it, and the trailer follows', () => {
    for (const spec of Object.values(DRIVABLE)) {
      const c = new RoadVehicle(spec);
      c.reset(70 * MPH);
      const p = { along: 0, offset: 0, angle: 0 };
      let most = 0;
      let swing = 0;
      let when = 0;
      for (let t = 0; t < 14; t += DT) {
        const want = -1.6 * (c.forward * Math.sin(p.angle) + c.sideways) - 0.64 * (p.offset - 3.66);
        c.step({ ...coast, throttle: 0.3, steer: steerFor(spec, c.forward, Math.max(-2, Math.min(2, want))) }, dryRoad());
        moveAlongRoad(p, c, 0);
        most = Math.max(most, p.offset);
        swing = Math.max(swing, Math.abs(c.hitch));
        if (!when && p.offset > 3.3) when = t;
      }
      expect(p.offset).toBeCloseTo(3.66, 1);
      expect(most).toBeLessThan(3.8);
      between(when, 2, 5.5);
      expect(swing).toBeLessThan(0.05);
      if (spec.trailer) expect(swing).toBeGreaterThan(0.005);
    }
  });
  it('braking in a bend stays in the lane, dry and wet', () => {
    for (const spec of Object.values(DRIVABLE)) {
      for (const grip of [1, 0.68]) {
        const c = new RoadVehicle(spec);
        c.reset(70 * MPH);
        const p = { along: 0, offset: 0, angle: 0 };
        for (let t = 0; t < 9; t += DT) {
          const back = -1.7 * (c.forward * Math.sin(p.angle) + c.sideways);
          c.step({ ...coast, brake: t > 1 ? 1 : 0, steer: steerFor(spec, c.forward, c.forward ** 2 / 700 + Math.max(-1.6, Math.min(1.6, back))) }, { ...dryRoad(), grip });
          moveAlongRoad(p, c, 1 / 700);
          expect(Math.abs(p.offset)).toBeLessThan(1);
          expect(Math.abs(c.hitch)).toBeLessThan(0.08);
        }
      }
    }
  });
  it('a swerve swings the trailer after the cab, farther on ice than on a dry road, and it settles', () => {
    const swerve = (grip: number): [number, number] => {
      const c = new RoadVehicle(SEMI);
      c.reset(27);
      let worst = 0;
      for (let t = 0; t < 14; t += DT) {
        const steer = t < 2.5 ? 0.045 * Math.sin((t / 2.5) * 2 * Math.PI) : 0;
        c.step({ ...coast, throttle: 0.2, brake: t > 1.2 && t < 4 ? 0.5 : 0, steer }, { ...dryRoad(), grip });
        worst = Math.max(worst, Math.abs(c.hitch));
        expect(Number.isFinite(c.forward + c.sideways + c.yawRate + c.hitch)).toBe(true);
      }
      return [worst, Math.abs(c.hitch)];
    };
    const [dry, after] = swerve(1);
    const [ice] = swerve(0.2);
    between(dry, 0.02, 0.15);
    expect(after).toBeLessThan(0.002);
    expect(ice).toBeGreaterThan(dry * 1.15);
  });
  it('backing up, the trailer goes the other way, as it should', () => {
    const c = new RoadVehicle(SEMI);
    for (let t = 0; t < 5; t += DT) c.step({ throttle: 0.4, brake: 0, steer: 0.2, reverse: true }, dryRoad());
    expect(c.forward).toBeLessThan(-0.5);
    // Backing with the wheel to the right turns the cab left; the trailer folds against it and does not come back.
    expect(c.yawRate).toBeLessThan(0);
    expect(c.hitch).toBeLessThan(-0.1);
  });
  it('turns tightly in a lot', () => {
    for (const [spec, lo, hi] of [[SEDAN, 3.6, 5.6], [PICKUP, 5, 7.5], [SEMI, 8, 13], [MOTORCYCLE, 1.8, 3.6]] as const) {
      const c = new RoadVehicle(spec);
      const p = { x: 0, z: 0, heading: 0 };
      let way = 0;
      let turned = 0;
      for (let t = 0; t < 30; t += DT) {
        c.step({ ...coast, throttle: c.forward < 2.2 ? 0.25 : 0, steer: spec.lock }, dryRoad());
        moveInPlane(p, c);
        if (t > 15) { way += c.forward * DT; turned += c.yawRate * DT; }
      }
      between(way / turned, lo, hi);
      // Steering right from facing +Z ends up toward -X.
      expect(p.heading).toBeLessThan(0);
    }
  });
  it('a motorcycle leans before it turns, and as far as the turn asks', () => {
    const c = new RoadVehicle(MOTORCYCLE);
    c.reset(25);
    const steer = steerFor(MOTORCYCLE, 25, 5);
    for (let t = 0; t < 0.05; t += DT) c.step({ ...coast, throttle: 0.2, steer }, dryRoad());
    expect(c.yawRate * c.forward).toBeLessThan(0.6);
    for (let t = 0; t < 1.5; t += DT) c.step({ ...coast, throttle: 0.2, steer }, dryRoad());
    expect(c.roll).toBeCloseTo(Math.atan((c.yawRate * c.forward) / 9.81), 2);
    between(c.roll, 0.38, 0.55);
  });
  it('stands on a hill with the brake, and does not creep on a bank', () => {
    const c = new RoadVehicle(SEDAN);
    const hill = { ...dryRoad(), grade: 0.07, bank: 0.05 };
    for (let t = 0; t < 20; t += DT) c.step({ ...coast, brake: 0.4 }, hill);
    expect(c.forward).toBe(0);
    expect(Math.abs(c.sideways)).toBeLessThan(1e-3);
  });
});

describe('the drive on the real road', () => {
  let route: RouteService;
  beforeAll(async () => {
    const dir = 'examples/night-drive/route/data/';
    const bytes = readFileSync(`${dir}route.bin.gz`);
    ({ service: route } = await loadI44Route({
      binUrl: `data:application/octet-stream;base64,${bytes.toString('base64')}`,
      manifest: JSON.parse(readFileSync(`${dir}route.json`, 'utf8')),
      rawExits: JSON.parse(readFileSync(`${dir}exits.json`, 'utf8')),
    } as never));
  }, 60_000);

  function on(model: DrivableModelId, way: 'wb' | 'eb', s: number, speed: number): RoadDriver {
    const d = new RoadDriver(route, model);
    d.put({ way, s, offset: way === 'wb' ? 1.83 : -1.83 }, speed);
    return d;
  }

  it('drives itself 15 miles of the hills in its lane, both ways, all four vehicles', () => {
    for (const model of ['sedan', 'pickup', 'semi', 'motorcycle'] as const) {
      for (const way of ['wb', 'eb'] as const) {
        const d = on(model, way, 150_000, 29);
        d.laneHelp = true;
        d.setCruise(true, 65 * MPH);
        let far = 0;
        let slowest = 99;
        let lanes = d.frame.lanes;
        let since = 9;
        for (let t = 0; t < 830; t += 1 / 30) {
          d.drive(1 / 30, none);
          // Where the road gains or loses a lane, the lanes shift by half of one: time to move over.
          since = d.frame.lanes === lanes ? since + 1 / 30 : 0;
          ({ lanes } = d.frame);
          if (since > 6) far = Math.max(far, Math.abs(d.pose.offset - d.laneAt(d.pose.offset)));
          slowest = Math.min(slowest, d.car.forward);
        }
        expect(Math.abs(d.s - 150_000)).toBeGreaterThan(model === 'semi' ? 19_000 : 23_500);
        expect(d.dir * (d.s - 150_000)).toBeGreaterThan(0);
        expect(far, `${model} ${way}`).toBeLessThan(0.55);
        if (model !== 'semi') expect(slowest).toBeGreaterThan(27.5);
        expect(d.events.some((e) => e.kind === 'crash' || e.kind === 'bump')).toBe(false);
      }
    }
  }, 60_000);

  it('gives the same drive at 30, 60 and 144 pictures a second', () => {
    const run = (fps: number): RoadDriver => {
      const d = on('sedan', 'wb', 90_000, 30);
      for (let i = 0; i < fps * 12; i++) d.drive(1 / fps, { ...none, throttle: 0.3 });
      return d;
    };
    const a = run(60);
    for (const fps of [30, 144]) {
      const b = run(fps);
      expect(Math.abs(b.s - a.s)).toBeLessThan(1);
      expect(Math.abs(b.pose.offset - a.pose.offset)).toBeLessThan(0.05);
    }
  });

  it('changes the lane by indicator with lane help, and the indicator goes off', () => {
    const d = on('sedan', 'wb', 90_000, 30);
    d.setCruise(true, 30);
    d.laneHelp = true;
    d.indicate(-1);
    expect(d.signal).toBe(-1);
    for (let t = 0; t < 8; t += 1 / 60) d.drive(1 / 60, none);
    expect(d.pose.offset).toBeCloseTo(-1.83, 0);
    expect(d.signal).toBe(0);
  });

  it('the rumble strip shakes it where the paint ends, and not in the lane', () => {
    const d = on('sedan', 'wb', 90_000, 30);
    d.drive(1 / 60, none);
    expect(d.rumble).toBe(0);
    d.pose.offset = d.frame.lanes * 1.83 - 0.45;
    d.drive(1 / 60, none);
    expect(d.rumble).toBeGreaterThan(0.9);
  });

  it('scrapes along a rail when it brushes it, and crashes when it dives into it', () => {
    let s = 60_000;
    while (!route.sample({ way: 'wb', s, offset: 0 }).bridge) s += 10;
    const brush = on('sedan', 'wb', s, 30);
    const edge = (brush.frame.lanes * brush.frame.laneWidth) / 2 + brush.frame.shoulderRight;
    brush.pose.offset = edge - 1.2;
    brush.pose.angle = 0.06;
    for (let t = 0; t < 0.8; t += 1 / 60) brush.drive(1 / 60, none);
    expect(brush.phase).toBe('driving');
    expect(brush.events.some((e) => e.kind === 'bump')).toBe(true);
    expect(brush.car.forward).toBeGreaterThan(26);

    const dive = on('sedan', 'wb', s, 32);
    dive.setCruise(true);
    dive.pose.offset = edge - 2.7;
    dive.pose.angle = 0.4;
    let crashed = false;
    let t = 0;
    for (; t < 15 && !(crashed && dive.phase === 'driving'); t += 1 / 60) {
      dive.drive(1 / 60, { ...none, throttle: 1 });
      if (dive.phase === 'crashed') crashed = true;
      expect(Math.abs(dive.pose.offset)).toBeLessThan(edge);
    }
    expect(crashed).toBe(true);
    expect(t).toBeLessThan(10);
    // Back on the shoulder, straight, standing, hazards on.
    const f = dive.frame;
    expect(dive.pose.offset).toBeGreaterThan((f.lanes * f.laneWidth) / 2 + 1);
    expect(Math.abs(dive.pose.angle)).toBeLessThan(0.05);
    expect(dive.car.forward).toBeLessThan(1);
    expect(dive.hazard).toBe(true);
    expect(dive.cruise).toBe(0);
  });

  it('a new press of the brake at a standstill backs up, and the gas goes on', () => {
    const d = on('sedan', 'wb', 90_000, 3);
    const press = (w: Partial<DriveWish>, s: number): void => { for (let t = 0; t < s; t += 1 / 60) d.drive(1 / 60, { ...none, ...w }); };
    press({ brake: 1 }, 3);
    expect(d.car.forward).toBe(0);
    press({}, 0.2);
    press({ brake: 1 }, 2);
    expect(d.car.forward).toBeLessThan(-0.5);
    press({ throttle: 1 }, 3);
    expect(d.car.forward).toBeGreaterThan(3);
  });

  it('is calm at speed and light when slow', () => {
    expect(turnLimit('sedan', 33)).toBeLessThan(3.1);
    expect(turnLimit('sedan', 4)).toBeGreaterThan(6);
    expect(steerFor(SEDAN, 3, turnLimit('sedan', 3))).toBe(SEDAN.lock);
    expect(steerFor(SEDAN, 33, turnLimit('sedan', 33))).toBeLessThan(0.03);
  });
});

it('reads the torque between two points of its curve, and none past the last', () => {
  const curve = [1000, 200, 4000, 380, 6500, 300];
  expect(torqueAt(curve, 800)).toBe(200);
  expect(torqueAt(curve, 2500)).toBeCloseTo(290);
  expect(torqueAt(curve, 7000)).toBe(0);
});

it('knows a steering wheel by its name and a pedal by where it rests', () => {
  expect(isWheel('Logitech G29 Driving Force Racing Wheel')).toBe(true);
  expect(isWheel('Xbox Wireless Controller (STANDARD GAMEPAD)')).toBe(false);
  const p = new PedalAxis();
  expect(p.read(0)).toBe(0);
  expect(p.read(1)).toBe(0);
  expect(p.read(0)).toBe(0.5);
  expect(p.read(-1)).toBe(1);
});
