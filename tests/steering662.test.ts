/**
 * 6.6.2 steering feel. What the investigation pinned:
 *  1. The player's car is the original's, bit for bit (yaw-rate and position traces from Original Curbside's own
 *     `stepVehicle`, captured with its source: `fixtures/curbsideSteering1to1.json`), and the handling settings at their
 *     defaults / original ends change nothing about it.
 *  2. The keys' steer shaping (`src/input/steerShaping.ts`): a short tap is small, a held key still corners as hard,
 *     a slide keeps full lock, and it runs in sim time (the same at 30, 60, 120 and 144 Hz).
 *  3. The pad's response curve; the chase camera's follow stiffness (exponential, frame-rate independent).
 *  4. Traffic lane changes (`src/ai/laneShift.ts`): an S-curve over 2–4 s with bounded jerk, the nose along the path,
 *     indicated; and a wobble / crab metric on a dense City run.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import {
  ActionInput,
  EngineLoop,
  GameCameraRig,
  KeySteer,
  RAW_STEER,
  keySteerLimit,
  padSteerCurve,
  type SteerShaping,
} from '../src/index';
import {
  RoadGraph,
  TrafficSystem,
  type CityMapFile,
  type RoadEdge,
  type TrafficAgent,
} from '../src/kits/urban/index';
import {
  NEUTRAL_HANDLING,
  createVehicleState,
  forwardSpeed,
  stepVehicle,
  tuneSpec,
  type VehicleState,
} from '../src/kits/vehicles/index';
import { createLaneShift, laneShiftOffset, stepLaneShift } from '../src/ai/laneShift';
import { VEHICLE_BODIES, VEHICLE_HEALTH, VEHICLE_SPECS } from '../examples/curbside-city/vehicles';
import type { VehicleArchetype } from '../examples/curbside-city/economy';
import { CURBSIDE_CITY_TRAFFIC } from '../examples/curbside-city/trafficProfile';
import { CURBSIDE_BINDINGS } from '../examples/curbside-city/controls/curbsideInput';
import {
  HANDLING_DEFAULTS,
  HANDLING_ORIGINAL,
  HANDLING_SLIDERS,
  handlingShaping,
  handlingTuning,
  sanitizeHandling,
} from '../examples/curbside-city/handlingSettings';
import { stepCurbsideCar, createPhysicsCar } from '../examples/curbside-city/curbsidePhysics';
import { TEST_TRAFFIC_PROFILE } from './fixtures/engineFixtures';
import { CurbsideCameraRig, CURBSIDE_FOLLOW_RATE } from '../examples/curbside-city/curbsideCamera';

const DT = 1 / 60;
type Ctl = { steer: number; throttle: number; handbrake: boolean };

const PINNED = JSON.parse(readFileSync(resolve(__dirname, 'fixtures/curbsideSteering1to1.json'), 'utf8')) as Record<string, number[][]>;
const SCRIPTS: Record<string, { arch: VehicleArchetype; v0: number; dur: number; ctl: (t: number) => Ctl }> = {
  step5: { arch: 'sedan', v0: 5, dur: 3, ctl: (t) => ({ steer: t > 0.5 ? 1 : 0, throttle: 0.35, handbrake: false }) },
  step15: { arch: 'sedan', v0: 15, dur: 3, ctl: (t) => ({ steer: t > 0.5 ? 1 : 0, throttle: 0.35, handbrake: false }) },
  step25: { arch: 'sports', v0: 25, dur: 3, ctl: (t) => ({ steer: t > 0.5 ? 1 : 0, throttle: 0.35, handbrake: false }) },
  slalom20: { arch: 'compact', v0: 20, dur: 6, ctl: (t) => ({ steer: Math.sign(Math.sin(t * Math.PI * 0.8)), throttle: 0.4, handbrake: false }) },
  handbrake22: {
    arch: 'muscle',
    v0: 22,
    dur: 4,
    ctl: (t) => ({ steer: t > 0.3 && t < 1.2 ? 1 : t >= 1.2 && t < 1.6 ? -0.6 : 0, throttle: t < 1.2 ? 0 : 0.8, handbrake: t > 0.4 && t < 0.9 }),
  },
};

function fakeWindow(): { win: Window; send: (type: string, code: string) => void } {
  const target = new EventTarget();
  const send = (type: string, code: string) => target.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { code, repeat: false, shiftKey: false }));
  return { win: target as unknown as Window, send };
}

/** Drive a car on keys through `ActionInput.readVehicle` (the game's path), `keyAt(t)` the A/D state in sim time. */
function driveKeys(shaping: SteerShaping | null, v0: number, dur: number, keyAt: (t: number) => number, throttle = 0.5, renderHz = 60): VehicleState {
  const { win, send } = fakeWindow();
  const input = new ActionInput(CURBSIDE_BINDINGS, win, { context: 'car', steerShaping: shaping ?? undefined });
  const car = createVehicleState(0, 0, 0);
  car.vz = v0;
  let simT = 0;
  let held = 0;
  const loop = new EngineLoop({
    onFixedUpdate: (dt) => {
      const k = keyAt(simT);
      if (k !== held) {
        if (held > 0) send('keyup', 'KeyD');
        if (held < 0) send('keyup', 'KeyA');
        if (k > 0) send('keydown', 'KeyD');
        if (k < 0) send('keydown', 'KeyA');
        held = k;
      }
      const c = input.readVehicle(car, dt);
      stepVehicle(car, { steer: c.steer, throttle, handbrake: false }, VEHICLE_SPECS.sedan, dt);
      simT += dt;
    },
    onRender: () => {},
  });
  // Whole-millisecond frame times (as rAF gives), run until the sim has done exactly `dur`.
  let ms = 0;
  const frame = 1000 / renderHz;
  loop.step(0);
  while (simT < dur - 1e-9) loop.step((ms += frame));
  return car;
}

describe('6.6.2 the player car is the original, bit for bit', () => {
  for (const [name, sc] of Object.entries(SCRIPTS)) {
    it(`${name} (${sc.arch}): yaw rate, heading and position match Original Curbside's own trace`, () => {
      const s = createPhysicsCar(sc.arch, 0, 0, 0);
      s.vz = sc.v0;
      const got: number[][] = [];
      for (let i = 0; i < sc.dur * 60; i++) {
        // The game's own step, with the handling settings at their defaults (grip 100%).
        stepCurbsideCar(s, sc.ctl(i / 60), DT, undefined, undefined, handlingTuning(HANDLING_DEFAULTS));
        if ((i + 1) % 30 === 0) got.push([s.yawRate, s.heading, s.x, s.z]);
      }
      expect(got).toEqual(PINNED[name]);
    });
  }

  it('neutral handling hands back the very same spec; grip scales only the grip, drift grip and cornering limit', () => {
    for (const spec of Object.values(VEHICLE_SPECS)) {
      expect(tuneSpec(spec, NEUTRAL_HANDLING)).toBe(spec);
      expect(tuneSpec(spec, handlingTuning(HANDLING_DEFAULTS))).toBe(spec);
    }
    const t = tuneSpec(VEHICLE_SPECS.sedan, { grip: 0.8 });
    expect(t).toEqual({ ...VEHICLE_SPECS.sedan, grip: 9 * 0.8, driftGrip: 2.5 * 0.8, latAccel: 21 * 0.8 });
    expect(tuneSpec(VEHICLE_SPECS.sedan, { grip: 0.8 })).toBe(t); // cached
    expect(tuneSpec(VEHICLE_SPECS.sedan, { grip: 9 }).grip).toBeCloseTo(9 * 1.3); // clamped to a drivable range
  });

  it('the original ends of every slider are the raw input (no shaping at all)', () => {
    const sh = handlingShaping(HANDLING_ORIGINAL);
    expect(sh).toEqual({ ...RAW_STEER });
    const k = new KeySteer();
    for (const raw of [1, 0, -1, -1, 0, 1]) expect(k.step(raw, DT, 30, sh)).toBe(raw);
    expect(padSteerCurve(0.37, sh.padCurve)).toBe(0.37);
  });

  it('without shaping the keys reach the car as −1 / 0 / +1 at once (1:1)', () => {
    const raw = driveKeys(null, 20, 0.6, (t) => (t >= 0.5 ? 1 : 0));
    const ref = createVehicleState(0, 0, 0);
    ref.vz = 20;
    // The same sim clock as the loop's (summed steps), the raw key straight into the car.
    for (let t = 0; t < 0.6 - 1e-9; t += DT) stepVehicle(ref, { steer: t >= 0.5 ? 1 : 0, throttle: 0.5, handbrake: false }, VEHICLE_SPECS.sedan, DT);
    expect(raw.heading).toBe(ref.heading);
    expect(raw.yawRate).toBe(ref.yawRate);
  });
});

describe('6.6.2 keyboard steer shaping (defaults)', () => {
  const shaping = handlingShaping(HANDLING_DEFAULTS);

  it('a 100 ms tap at 20 m/s turns the car under half as far as the raw key (4.7°)', () => {
    const tap = (sh: SteerShaping | null) => driveKeys(sh, 20, 2, (t) => (t >= 0.5 && t < 0.6 ? 1 : 0));
    const rawDeg = Math.abs(tap(null).heading) * (180 / Math.PI);
    const shapedDeg = Math.abs(tap(shaping).heading) * (180 / Math.PI);
    expect(rawDeg).toBeGreaterThan(4.5);
    expect(shapedDeg).toBeLessThan(rawDeg * 0.5);
    expect(shapedDeg).toBeGreaterThan(0.5); // still answers
  });

  it('a held key still corners at the grip limit (yaw rate within 5% of the raw key once settled)', () => {
    for (const v of [15, 25]) {
      const raw = driveKeys(null, v, 2, (t) => (t >= 0.5 ? 1 : 0), 0.8);
      const shaped = driveKeys(shaping, v, 2, (t) => (t >= 0.5 ? 1 : 0), 0.8);
      const cap = VEHICLE_SPECS.sedan.latAccel / Math.max(1, forwardSpeed(shaped));
      expect(Math.abs(shaped.yawRate)).toBeGreaterThan(Math.min(Math.abs(raw.yawRate), cap) * 0.95);
    }
  });

  it('the wheel ramps in over steerSpeed and back over centreSpeed; turning the other way goes through the centre', () => {
    const k = new KeySteer();
    const sh: SteerShaping = { ...shaping, keySpeedFalloff: 0 };
    let t = 0;
    while (k.value < 1) {
      k.step(1, DT, 0, sh);
      t += DT;
    }
    expect(t).toBeCloseTo(HANDLING_DEFAULTS.steerSpeed, 1);
    let back = 0;
    while (k.value > 0) {
      k.step(0, DT, 0, sh);
      back += DT;
    }
    expect(back).toBeCloseTo(HANDLING_DEFAULTS.centreSpeed, 1);
    for (let i = 0; i < 30; i++) k.step(1, DT, 0, sh);
    const seen: number[] = [];
    for (let i = 0; i < 40; i++) seen.push(k.step(-1, DT, 0, sh));
    for (let i = 1; i < seen.length; i++) expect(seen[i]).toBeLessThanOrEqual(seen[i - 1]); // monotone, no jump
    expect(Math.max(...seen.slice(0, 3))).toBeGreaterThan(0.5); // eased back, not snapped
  });

  it('eases full lock off at speed (65% at 30 m/s) but a slide or the handbrake gets full lock', () => {
    expect(keySteerLimit(5, shaping)).toBe(1);
    expect(keySteerLimit(30, shaping)).toBeCloseTo(0.65, 2);
    const k = new KeySteer();
    k.value = 1;
    expect(k.step(1, 0, 30, shaping)).toBeCloseTo(0.65, 2);
    expect(k.step(1, 0, 30, shaping, 1)).toBe(1);
  });

  it('is the same at 30, 60, 120 and 144 Hz render rates (it runs in sim time)', () => {
    const script = (t: number) => (t >= 0.4 && t < 0.47 ? 1 : t >= 0.9 && t < 1.6 ? -1 : t >= 2 && t < 2.15 ? 1 : 0);
    const ref = driveKeys(shaping, 18, 3, script, 0.5, 60);
    for (const hz of [30, 120, 144]) {
      const s = driveKeys(shaping, 18, 3, script, 0.5, hz);
      expect(s.heading).toBe(ref.heading);
      expect(s.x).toBe(ref.x);
      expect(s.z).toBe(ref.z);
    }
  });
});

describe('6.6.2 pad curve, camera follow, settings model', () => {
  it('the stick curve keeps the ends and the sign, and is finer round the centre', () => {
    expect(padSteerCurve(1, 1.5)).toBe(1);
    expect(padSteerCurve(-1, 1.5)).toBe(-1);
    expect(padSteerCurve(0, 1.5)).toBe(0);
    expect(padSteerCurve(0.5, 1.5)).toBeCloseTo(0.3536, 4);
    expect(padSteerCurve(-0.5, 1.5)).toBeCloseTo(-0.3536, 4);
    let last = -1;
    for (let x = -1; x <= 1.0001; x += 0.05) {
      const y = padSteerCurve(x, 2.2);
      expect(y).toBeGreaterThanOrEqual(last);
      last = y;
    }
  });

  it('camera follow at 100% is the rig unchanged; any other stiffness swings the same at any frame rate', () => {
    const run = (stiff: number, hz: number) => {
      const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 500);
      const rig = new GameCameraRig(cam);
      rig.mode = 'chase';
      rig.yaw = Math.PI;
      rig.chaseFollowStiffness = stiff;
      const pos = new THREE.Vector3();
      for (let i = 0; i < hz; i++) rig.update(1 / hz, { position: pos, yaw: 0.8, speed: 15 }, 0, 0, 0);
      return rig.yaw;
    };
    // Stiffness 1: the rig's own linear swing (`min(1, dt × 2.8)`), unchanged.
    const ref = (() => {
      let y = Math.PI;
      for (let i = 0; i < 60; i++) y += (0.8 + Math.PI - y) * Math.min(1, (1 / 60) * 2.8);
      return y;
    })();
    expect(run(1, 60)).toBeCloseTo(ref, 12);
    expect(run(0.7, 30)).toBeCloseTo(run(0.7, 144), 6);
    expect(Math.abs(run(1.5, 60) - (0.8 + Math.PI))).toBeLessThan(Math.abs(run(0.6, 60) - (0.8 + Math.PI)));
  });

  it("the overhead camera sits at the original's tilt (0.12 of its height back; the port had 0.16) and follow rate", () => {
    const rig = new CurbsideCameraRig(new THREE.PerspectiveCamera(45, 16 / 9, 0.5, 400));
    expect(rig.tilt).toBe(0.12);
    expect(rig.followRate).toBe(CURBSIDE_FOLLOW_RATE);
    expect(CURBSIDE_FOLLOW_RATE).toBe(6);
  });

  it('saved settings are sanitised: missing values are the defaults, out-of-range ones clamp to the slider', () => {
    expect(sanitizeHandling(undefined)).toEqual(HANDLING_DEFAULTS);
    const h = sanitizeHandling({ grip: 7, steerSpeed: -3, cameraFollow: Number.NaN, stickCurve: 2 });
    expect(h.grip).toBe(1.25);
    expect(h.steerSpeed).toBe(0);
    expect(h.cameraFollow).toBe(HANDLING_DEFAULTS.cameraFollow);
    expect(h.stickCurve).toBe(2);
    expect(HANDLING_SLIDERS.length).toBeGreaterThanOrEqual(4);
    expect(HANDLING_SLIDERS.length).toBeLessThanOrEqual(6);
    for (const s of HANDLING_SLIDERS) {
      expect(HANDLING_DEFAULTS[s.key]).toBeGreaterThanOrEqual(s.min);
      expect(HANDLING_DEFAULTS[s.key]).toBeLessThanOrEqual(s.max);
      expect(HANDLING_ORIGINAL[s.key]).toBeGreaterThanOrEqual(s.min);
      expect(HANDLING_ORIGINAL[s.key]).toBeLessThanOrEqual(s.max);
    }
  });
});

function placeCar(g: RoadGraph, a: TrafficAgent, e: RoadEdge, t: number, trait: string, maxSpeed: number): void {
  const p = g.lanePosition(e, t, 2.6);
  Object.assign(a, {
    edge: e, t, x: p.x, z: p.z, yaw: Math.atan2(e.dx, e.dz), trait, maxSpeed, speed: maxSpeed,
    nextEdge: null, inTurn: false, laneOffset: 2.6, overtaking: false, parked: false, occupied: true,
    emergency: false, isPolice: false, reactTimer: 0,
  });
}

describe('6.6.2 traffic lane changes are S-curves the car drives through', () => {
  it('the planner: minimum-jerk from rest to rest, smooth through a change of mind', () => {
    const sh = createLaneShift(2.6);
    const xs: number[] = [];
    for (let i = 0; i < 400; i++) xs.push(stepLaneShift(sh, i < 120 ? -2.4 : 2.6, 12, DT));
    expect(laneShiftOffset(sh)).toBeCloseTo(2.6, 6);
    let maxJerk = 0;
    for (let i = 3; i < xs.length; i++) {
      const j = (xs[i] - 3 * xs[i - 1] + 3 * xs[i - 2] - xs[i - 3]) / DT ** 3;
      maxJerk = Math.max(maxJerk, Math.abs(j));
    }
    expect(maxJerk).toBeLessThan(25); // the old 3.8 / s chase: ~73 000 m/s³ at the start
  });

  for (const v of [10, 17]) {
    it(`an overtake at ${v} m/s: 2–4 s across, bounded lateral speed / accel / jerk, nose along the path, indicated`, () => {
      const g = new RoadGraph();
      for (let k = 0; k < 6; k++) g.addNode(0, k * 220, false);
      for (let k = 0; k < 5; k++) g.addBidirectional(k, k + 1, 13.5, 11);
      const traffic = new TrafficSystem(new THREE.Scene(), g, 10, () => 0, { seed: 7, profile: TEST_TRAFFIC_PROFILE });
      const A = traffic.agents;
      const fwd0 = g.edges.find((e) => e.from === 0 && e.to === 1)!;
      placeCar(g, A[0], fwd0, 0.05, 'speeder', v);
      placeCar(g, A[1], fwd0, 0.16, 'normal', v * 0.4);
      for (let q = 2; q < A.length; q++) {
        A[q].parked = true;
        A[q].occupied = false;
        A[q].x = 5000 + q * 20;
        A[q].z = 5000;
      }
      // The road runs up +z at x = 0: a car's lane offset shows in x.
      let px = A[0].x;
      let pvx = 0;
      let pax = 0;
      let maxV = 0;
      let maxA = 0;
      let maxJ = 0;
      let maxCrab = 0;
      let start = -1;
      let across = -1;
      let signalled = false;
      for (let k = 0; k < 20 * 60; k++) {
        traffic.update(DT, k * DT);
        const s = A[0];
        const vx = (s.x - px) / DT;
        const ax = (vx - pvx) / DT;
        const jx = (ax - pax) / DT;
        if (k > 3) {
          maxV = Math.max(maxV, Math.abs(vx));
          maxA = Math.max(maxA, Math.abs(ax));
          maxJ = Math.max(maxJ, Math.abs(jx));
          if (s.speed > 2) maxCrab = Math.max(maxCrab, Math.abs(Math.atan2(vx, s.speed) - s.yaw));
        }
        if (start < 0 && s.laneOffset < 2.55) start = k * DT;
        if (start >= 0 && across < 0 && s.laneOffset < -2.35) across = k * DT;
        if (start >= 0 && across < 0 && traffic.signalOf(s) === -1) signalled = true;
        px = s.x;
        pvx = vx;
        pax = ax;
      }
      expect(start).toBeGreaterThan(0);
      expect(across - start).toBeGreaterThan(1.5); // was 0.98 s at any speed
      expect(across - start).toBeLessThan(4);
      expect(maxV).toBeLessThan(4.5); // was 19 m/s sideways
      expect(maxA).toBeLessThan(7);
      expect(maxJ).toBeLessThan(60); // was ~73 000 m/s³
      expect(maxCrab).toBeLessThan(0.035); // the nose follows the path (was up to 60°)
      expect(signalled).toBe(true);
    });
  }

  it('dense City traffic: lane followers hardly ever slide sideways, and steer no more back and forth', () => {
    const map = JSON.parse(readFileSync(resolve(__dirname, '../examples/public/assets/curbside/maps/city.json'), 'utf8')) as CityMapFile;
    const graph = RoadGraph.fromNetwork(map.roads.nodes, map.roads.edges);
    const traffic = new TrafficSystem(new THREE.Scene(), graph, 96, () => 0, {
      profile: CURBSIDE_CITY_TRAFFIC,
      parkedCount: 26,
      seed: 1337,
      physics: {
        specFor: (a) => VEHICLE_SPECS[a as VehicleArchetype],
        bodyFor: (a) => VEHICLE_BODIES[a as VehicleArchetype],
        healthFor: (a) => VEHICLE_HEALTH[a as VehicleArchetype],
      },
    });
    const n = traffic.agents.length;
    const px = new Float64Array(n);
    const pz = new Float64Array(n);
    const seen = new Uint8Array(n);
    const lastSign = new Int8Array(n);
    let samples = 0;
    let sliding = 0;
    let flips = 0;
    let time = 0;
    const player = new THREE.Vector3(map.places.spawn.x, 0, map.places.spawn.z);
    for (let f = 0; f < 60 * 60; f++) {
      traffic.update(DT, f * DT, player, 0.3);
      traffic.consumeEvents();
      for (const a of traffic.agents) {
        const i = a.id;
        if (a.away || a.parked || !a.occupied || a.wrecked || a.loose) {
          seen[i] = 0;
          continue;
        }
        const vx = (a.x - px[i]) / DT;
        const vz = (a.z - pz[i]) / DT;
        const sp = Math.hypot(vx, vz);
        if (seen[i] && sp > 3 && sp < 40) {
          // Sideways speed at the axle the car turns about (a long vehicle's rear axle: its middle swings by design).
          const pivot = VEHICLE_SPECS[a.archetype as VehicleArchetype]?.pivot ?? 0;
          const lat = vx * Math.cos(a.yaw) - vz * Math.sin(a.yaw) - pivot * a.yawRate;
          samples++;
          if (Math.abs(lat) > 0.5) sliding++;
          time += DT;
        }
        seen[i] = 1;
        const sg = a.yawRate > 0.1 ? 1 : a.yawRate < -0.1 ? -1 : 0;
        if (sg !== 0) {
          if (lastSign[i] !== 0 && sg !== lastSign[i]) flips++;
          lastSign[i] = sg;
        }
        px[i] = a.x;
        pz[i] = a.z;
      }
    }
    // 6.6.1 on this run: 0.74% of samples over 0.5 m/s sideways (pull-overs and wander slid); 6.6.2: 0.06%.
    expect(sliding / samples).toBeLessThan(0.003);
    // Yaw-rate sign swaps per car-second (wobble): 0.12 on 6.6.1, unchanged.
    expect(flips / time).toBeLessThan(0.16);
  }, 60_000);
});
