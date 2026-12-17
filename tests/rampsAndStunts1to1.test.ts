import { readFileSync } from 'node:fs';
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
  LAUNCH_SPEED,
  LANDING_THRESHOLD,
  MIN_AIRTIME,
  NITRO_DRIFT,
  NITRO_MIN,
  NITRO_NEAR_MISS,
  NITRO_SECONDS,
  NITRO_START,
  NITRO_STUNT,
  NearMissTracker,
  Nitro,
  RAMP_PITCH,
  RAMP_SIZES,
  StuntTracker,
  addRampSolids,
  collideVehicleStatic,
  createVehicleState,
  enteringRamp,
  jumpAirtime,
  landingDamage,
  nitroDriftFill,
  rampBodyPitch,
  rampHeight,
  rampSolids,
  rampSurfaceHeight,
  rideRamps,
  stepVehicle,
  stuntLabel,
  stuntPoints,
  type Ramp,
  type RampKind,
} from '../src/kits/vehicles/index';
import { VEHICLE_BODIES, VEHICLE_HEALTH, VEHICLE_SPECS } from '../examples/curbside-city/vehicles';
import type { VehicleArchetype } from '../examples/curbside-city/economy';
import { curbsideRampsFor, drawnRoadsOf, isRampProp, placeCurbsideRamps, placedRampCount, rampProps, type RampMapSource } from '../examples/curbside-city/ramps';

const DT = 1 / 60;
const ramp = (kind: RampKind, x: number, z: number, heading = 0): Ramp => ({ kind, x, z, heading, ...RAMP_SIZES[kind] });

/**
 * Original Curbside, run headless (`entities/vehicle.ts` `stepVehicle` + `world/ramps.ts` `rideRamps` +
 * `systems/stunts.ts` `StuntTracker` + `systems/damage.ts` `landingDamage`): a sports car 20 m before a ramp at
 * (0, 20) heading `heading`, flat out, 1/60 s steps. Events: [launch|drop, step, y, vy, x, z] and
 * [land, step, impact, damage, slide].
 */
const GOLDEN = {
  rampFast: {
    ev: [['launch', 47, 1.6, 11.18949347707498, 0, 23.004249694912936], ['land', 115, 13.743839856258356, 11.231519568775068, 0]],
    stunt: { airtime: 1.1333333333333342, distance: 34.82408129979304, spin: 0, height: 4.3530800718708225, points: 1830, label: 'STUNT' },
  },
  rampSlow: {
    ev: [['launch', 80, 1.6, 8.697894912001551, 0, 23.007712228365293], ['land', 136, 11.835438421331778, 5.506315263995335, 0]],
    stunt: { airtime: 0.9333333333333346, distance: 22.337175277769127, spin: 0, height: 3.247526382933929, points: 1380, label: 'STUNT' },
  },
  kicker: {
    ev: [['launch', 49, 0.6, 6.856366137972389, 0, 21.30587676924684], ['land', 91, 8.543633862027605, 0, 0]],
    stunt: { airtime: 0.7000000000000005, distance: 19.85506818969161, spin: 0, height: 1.6119098413917172, points: 1097, label: 'STUNT' },
  },
  spin: {
    ev: [['launch', 43, 1.6, 12.076667345420272, 0, 23.40560238249717], ['land', 116, 14.689999321246399, 14.069997963739196, 0.5403862773789921]],
    stunt: { airtime: 1.2166666666666672, distance: 40.31528527751558, spin: 518.3580592148089, height: 4.814222584224144, points: 3523, label: '540 INSANE STUNT' },
  },
  angled: {
    ev: [['launch', 50, 1.6, 10.80257780207574, 2.0456317416361864, 22.428659576796633], ['land', 116, 13.39742219792426, 10.192266593772782, 8.472067697536201e-16]],
    stunt: { airtime: 1.100000000000001, distance: 32.6419365479782, spin: 0, height: 4.162912604336606, points: 1753, label: 'STUNT' },
  },
} as const;

function jump(kind: RampKind, speed: number, spinAt: number | null, heading = 0) {
  const r = ramp(kind, 0, 20, heading);
  const fx = Math.sin(heading), fz = Math.cos(heading);
  const s = createVehicleState(r.x - fx * 20, r.z - fz * 20, heading);
  s.vx = fx * speed;
  s.vz = fz * speed;
  const st = new StuntTracker();
  const ev: (string | number)[][] = [];
  let stunt: ReturnType<StuntTracker['step']> = null;
  for (let i = 0; i < 400; i++) {
    const landed = stepVehicle(s, { throttle: 1, steer: 0, handbrake: false }, VEHICLE_SPECS.sports, DT);
    if (landed > 0) ev.push(['land', i, landed, landingDamage(landed), s.slide]);
    const e = rideRamps(s, [r]);
    if (e === 'launch' || e === 'drop') ev.push([e, i, s.y, s.vy, s.x, s.z]);
    if (spinAt !== null && e !== 'none' && e !== 'riding') s.yawRate = spinAt;
    const res = st.step(s, DT);
    if (res) {
      stunt = { ...res };
      break;
    }
  }
  return { ev, stunt };
}

function expectGolden(got: ReturnType<typeof jump>, want: (typeof GOLDEN)[keyof typeof GOLDEN]): void {
  expect(got.ev.length).toBe(want.ev.length);
  got.ev.forEach((e, i) => {
    expect(e[0]).toBe(want.ev[i][0]);
    expect(e[1]).toBe(want.ev[i][1]);
    for (let k = 2; k < e.length; k++) expect(e[k] as number).toBeCloseTo(want.ev[i][k] as number, 9);
  });
  expect(got.stunt).not.toBeNull();
  const s = got.stunt!;
  expect(s.airtime).toBeCloseTo(want.stunt.airtime, 9);
  expect(s.distance).toBeCloseTo(want.stunt.distance, 9);
  expect(s.spin).toBeCloseTo(want.stunt.spin, 7);
  expect(s.height).toBeCloseTo(want.stunt.height, 9);
  expect(s.points).toBe(want.stunt.points);
  expect(s.label).toBe(want.stunt.label);
}

describe('v6.1.0 — 1:1 ramps & kickers (original world/ramps.ts)', () => {
  it('ports the two models and the launch rule constants', () => {
    expect(RAMP_SIZES.ramp).toEqual({ length: 6, width: 3.2, height: 1.6, kick: 0.36 });
    expect(RAMP_SIZES.kicker).toEqual({ length: 2.5, width: 2.2, height: 0.6, kick: 0.24 });
    expect(LAUNCH_SPEED).toBe(14);
    expect(rampHeight(3)).toBeCloseTo(0.8, 12);
    expect(rampHeight(-1)).toBe(0);
    expect(rampHeight(9)).toBe(1.6);
    expect(RAMP_PITCH).toBeCloseTo(-Math.atan2(1.6, 6), 12);
  });

  it('launches off a ramp lip at speed: climb, kick, flight, landing and stunt identical to the original', () => {
    expectGolden(jump('ramp', 26, null), GOLDEN.rampFast);
    expectGolden(jump('ramp', 8, null), GOLDEN.rampSlow);
    expectGolden(jump('ramp', 24, null, 0.7), GOLDEN.angled);
  });

  it('a kicker is a hop: 0.6 m lip, two-thirds kick, short flight', () => {
    expectGolden(jump('kicker', 22, null), GOLDEN.kicker);
  });

  it('crawling over the lip is a drop, not a launch (k ramps from 0.55 to 1.0 × LAUNCH_SPEED)', () => {
    const r = ramp('ramp', 0, 0);
    const s = createVehicleState(0, 3.05, 0);
    s.y = 1.59;
    s.vz = LAUNCH_SPEED * 0.5;
    expect(rideRamps(s, [r])).toBe('drop');
    expect(s.airborne).toBe(true);
    expect(s.vy).toBe(0);
    expect(s.y).toBe(1.6);
    const f = createVehicleState(0, 3.05, 0);
    f.y = 1.59;
    f.vz = LAUNCH_SPEED;
    expect(rideRamps(f, [r])).toBe('launch');
    expect(f.vy).toBeCloseTo(0.36 * LAUNCH_SPEED, 12);
    expect(jumpAirtime(f)).toBeCloseTo((f.vy + Math.sqrt(f.vy * f.vy + 2 * 22 * 1.6)) / 22, 12);
  });

  it('rides only from the front: a car coming on from the side or back stays on the ground', () => {
    const r = ramp('ramp', 0, 0);
    const side = createVehicleState(0, 1, -Math.PI / 2);
    side.vx = -8;
    expect(rideRamps(side, [r])).toBe('none');
    expect(side.y).toBe(0);
    const back = createVehicleState(0, 2.5, Math.PI);
    back.vz = -8;
    expect(rideRamps(back, [r])).toBe('none');
    expect(back.y).toBe(0);
    // Sideways off a ramp's slope: a drop from where it was.
    const on = createVehicleState(0, 0, 0);
    on.y = 0.8;
    on.x = 2.2;
    expect(rideRamps(on, [r])).toBe('drop');
    expect(on.airborne).toBe(true);
  });

  it('solid sides and back (rampSolids), except to a car lined up on the front (enteringRamp)', () => {
    const solids = rampSolids([ramp('ramp', 5, 7, 0.7), ramp('kicker', -3, 2, Math.PI / 2)]);
    // Original values.
    expect(solids[0].minX).toBeCloseTo(3.1320348131071274, 12);
    expect(solids[0].maxX).toBeCloseTo(8.156400561368255, 12);
    expect(solids[0].minZ).toBeCloseTo(5.204409513135206, 12);
    expect(solids[0].maxZ).toBeCloseTo(10.325274861433773, 12);
    expect(solids[0].obb!.cx).toBeCloseTo(5.644217687237691, 12);
    expect(solids[0].obb!.cz).toBeCloseTo(7.764842187284489, 12);
    expect(solids[0].obb).toMatchObject({ hx: 1.6, hz: 2, rot: 0.7 });
    expect(solids[1].obb).toBeUndefined();
    expect(solids[1].minX).toBeCloseTo(-3.25, 12);
    expect(solids[1].maxX).toBeCloseTo(-1.75, 12);
    expect(solids[1].minZ).toBeCloseTo(0.9, 12);
    expect(solids[1].maxZ).toBeCloseTo(3.1, 12);

    const r = ramp('ramp', 0, 20);
    const front = createVehicleState(0, 14, 0);
    front.vz = 10;
    const fromSide = createVehicleState(3, 20, -Math.PI / 2);
    fromSide.vx = -10;
    expect(enteringRamp(front, [r])).toBe(true);
    expect(enteringRamp(fromSide, [r])).toBe(false);

    // A car driven into the ramp's flank stops against it (the ordinary wall response).
    const world = new CollisionWorld(16);
    addRampSolids(world, [r]);
    const s = createVehicleState(1.9, 20.5, -Math.PI / 2);
    s.vx = -12;
    const impact = collideVehicleStatic(s, world);
    expect(impact).toBeGreaterThan(2);
    expect(s.vx).toBeGreaterThan(-12 * 0.3);
    // An angled ramp registers its rotated box: the car's side hit is resolved along the ramp's normal.
    const w2 = new CollisionWorld(16);
    addRampSolids(w2, [ramp('ramp', 0, 0, 0.7)]);
    const c = w2.get('ramp-0');
    expect(c?.kind).toBe('obb');
  });

  it('draws the slope height (rampSurfaceHeight) and pitches the body up the slope and along the arc', () => {
    const r = ramp('ramp', 0, 0);
    expect(rampSurfaceHeight(0, 0, [r])).toBeCloseTo(0.8, 12);
    expect(rampSurfaceHeight(0, -3.5, [r])).toBe(0);
    expect(rampSurfaceHeight(1.7, 0, [r])).toBe(0);
    const s = createVehicleState();
    expect(rampBodyPitch(s)).toBe(0);
    s.y = 0.5;
    expect(rampBodyPitch(s)).toBe(RAMP_PITCH);
    s.airborne = true;
    s.vy = 20;
    expect(rampBodyPitch(s)).toBe(-0.35);
    s.vy = -20;
    expect(rampBodyPitch(s)).toBe(0.3);
  });
});

describe('v6.1.0 — airborne lock-out, landing damage and crooked-landing slide', () => {
  it('ignores throttle, steering, handbrake and boost in the air (only gravity, drag and the spin it left with)', () => {
    const fly = (c: { throttle: number; steer: number; handbrake: boolean; boost?: boolean }) => {
      const s = createVehicleState(0, 0, 0.3);
      s.vx = 4;
      s.vz = 22;
      s.yawRate = 0.8;
      s.y = 1.6;
      s.airborne = true;
      s.vy = 9;
      const trace: number[] = [];
      for (let i = 0; i < 40; i++) {
        stepVehicle(s, c, VEHICLE_SPECS.muscle, DT);
        trace.push(s.x, s.z, s.y, s.heading, s.vx, s.vz);
      }
      return trace;
    };
    const idle = fly({ throttle: 0, steer: 0, handbrake: false });
    expect(fly({ throttle: 1, steer: -1, handbrake: true, boost: true })).toEqual(idle);
    expect(fly({ throttle: -1, steer: 1, handbrake: false })).toEqual(idle);
  });

  it('hurts only landings faster than 10 m/s down (3 HP per m/s over)', () => {
    expect(LANDING_THRESHOLD).toBe(10);
    expect(landingDamage(9.9)).toBe(0);
    expect(landingDamage(10)).toBe(0);
    expect(landingDamage(12)).toBeCloseTo(6, 12);
    expect(landingDamage(20)).toBeCloseTo(30, 12);
  });

  it('a crooked landing skids out like a drift (slide = min(1, 2 · |vL| / max(4, speed)))', () => {
    const s = createVehicleState(0, 0, 0);
    s.vx = 6; // sideways to a car facing +Z
    s.vz = 18;
    s.y = 0.01;
    s.airborne = true;
    s.vy = -5;
    const impact = stepVehicle(s, { throttle: 0, steer: 0, handbrake: false }, VEHICLE_SPECS.sedan, DT);
    expect(impact).toBeCloseTo(5 + 22 * DT, 9);
    expect(s.airborne).toBe(false);
    expect(s.slide).toBeCloseTo(Math.min(1, (2 * Math.abs(s.vx)) / Math.hypot(s.vx, s.vz)), 9);
    expect(s.slide).toBeGreaterThan(0.6);
  });
});

describe('v6.1.0 — stunt scoring (original systems/stunts.ts)', () => {
  it('scores airtime, distance and half-turns, and rates them STUNT / GREAT / INSANE with 180 / 360 spins', () => {
    expect(MIN_AIRTIME).toBe(0.45);
    expect(stuntPoints(1, 30, 0)).toBe(1000 + 600);
    expect(stuntPoints(1, 30, 150)).toBe(1600 + 500); // 150° + 30 grace = a half turn
    expect(stuntPoints(1, 30, 149)).toBe(1600);
    expect(stuntLabel(1999, 0)).toBe('STUNT');
    expect(stuntLabel(2000, 0)).toBe('GREAT STUNT');
    expect(stuntLabel(3500, 0)).toBe('INSANE STUNT');
    expect(stuntLabel(2500, 170)).toBe('180 GREAT STUNT');
    expect(stuntLabel(4000, 340)).toBe('360 INSANE STUNT');
    expect(stuntLabel(1200, 700)).toBe('720 STUNT');
  });

  it('a spinning jump off a ramp is a 540 INSANE STUNT, as in the original', () => {
    expectGolden(jump('ramp', 30, 9), GOLDEN.spin);
  });

  it("doesn't count hops under 0.45 s or a cancelled jump", () => {
    const st = new StuntTracker();
    const s = createVehicleState();
    s.airborne = true;
    for (let i = 0; i < 26; i++) expect(st.step(s, DT)).toBeNull();
    s.airborne = false;
    expect(st.step(s, DT)).toBeNull(); // 0.433 s
    s.airborne = true;
    for (let i = 0; i < 40; i++) st.step(s, DT);
    expect(st.airborne).toBe(true);
    st.cancel();
    s.airborne = false;
    expect(st.step(s, DT)).toBeNull();
  });
});

describe('v6.1.0 — style-only nitro (original game/nitro.ts)', () => {
  it('starts half full, burns a full tank in 3.2 s and never recharges by itself', () => {
    const events: boolean[] = [];
    const n = new Nitro((on) => events.push(on));
    expect(n.charge).toBe(NITRO_START);
    expect(NITRO_START).toBe(0.5);
    const car = { x: 0, z: 0 };
    // Idling with the button up: nothing changes (no passive recharge).
    for (let i = 0; i < 600; i++) n.step(DT, false, car);
    expect(n.charge).toBe(0.5);
    n.add(1);
    expect(n.charge).toBe(1);
    let t = 0;
    while (n.step(DT, true, car)) t += DT;
    expect(t).toBeCloseTo(NITRO_SECONDS, 1);
    expect(n.charge).toBe(0);
    expect(events).toEqual([true, false]);
  });

  it('needs 0.12 in the tank to light, but once lit burns on below it (hysteresis)', () => {
    expect(NITRO_MIN).toBe(0.12);
    const n = new Nitro();
    const car = { x: 0, z: 0 };
    n.charge = 0.11;
    expect(n.step(DT, true, car)).toBe(false);
    expect(n.ready).toBe(false);
    n.charge = 0.13;
    expect(n.step(DT, true, car)).toBe(true);
    for (let i = 0; i < 20; i++) expect(n.step(DT, true, car)).toBe(true);
    expect(n.charge).toBeLessThan(NITRO_MIN);
    expect(n.ready).toBe(true);
    // Let go: below the threshold it can't be relit.
    expect(n.step(DT, false, car)).toBe(false);
    expect(n.step(DT, true, car)).toBe(false);
    // On foot nothing burns.
    n.charge = 1;
    expect(n.step(DT, true, null)).toBe(false);
  });

  it('refills only from style: drifting +0.14/s, near miss +0.15, stunt +0.30, scaled by the perk', () => {
    expect([NITRO_DRIFT, NITRO_NEAR_MISS, NITRO_STUNT]).toEqual([0.14, 0.15, 0.3]);
    const n = new Nitro();
    n.charge = 0;
    n.add(NITRO_STUNT);
    n.add(NITRO_NEAR_MISS);
    expect(n.charge).toBeCloseTo(0.45, 12);
    expect(nitroDriftFill(4, 12, 1)).toBeCloseTo(0.14, 12);
    expect(nitroDriftFill(3.5, 12, 1)).toBe(0);
    expect(nitroDriftFill(5, 8, 1)).toBe(0);
    n.fill = 1.3;
    n.charge = 0;
    n.add(NITRO_STUNT);
    expect(n.charge).toBeCloseTo(0.39, 12);
    n.add(-1);
    expect(n.charge).toBeCloseTo(0.39, 12);
    n.reset();
    expect(n.charge).toBe(NITRO_START);
  });

  it('counts a near miss once per car per 2.5 s, between 2.05 and 3.4 m, passing at 10 m/s or more', () => {
    const nm = new NearMissTracker<object>();
    const me = { x: 0, z: 0, vx: 0, vz: 15 };
    const key = {};
    expect(nm.fast(me)).toBe(true);
    expect(nm.fast({ x: 0, z: 0, vx: 0, vz: 9 })).toBe(false);
    expect(nm.check(me, key, { x: 3, z: 0, vx: 0, vz: 0 }, 10)).toBe(true);
    expect(nm.check(me, key, { x: 3, z: 0, vx: 0, vz: 0 }, 11)).toBe(false);
    expect(nm.check(me, key, { x: 3, z: 0, vx: 0, vz: 0 }, 12.6)).toBe(true);
    expect(nm.check(me, {}, { x: 2, z: 0, vx: 0, vz: 0 }, 20)).toBe(false); // touching
    expect(nm.check(me, {}, { x: 3.5, z: 0, vx: 0, vz: 0 }, 20)).toBe(false); // too far
    expect(nm.check(me, {}, { x: 3, z: 0, vx: 0, vz: 8 }, 20)).toBe(false); // pacing it
  });
});

describe('v6.1.0 — Curbside ramp placement (original world/islandExtras.ts)', () => {
  const load = (id: string) => JSON.parse(readFileSync(`examples/public/assets/curbside/maps/${id}.json`, 'utf8')) as RampMapSource;
  /** Original `placeIslandExtras(islandFromMap(parseMapFile(map))).ramps`: [kind ('pier' = the pier ramp), x, z, heading]. */
  const ORIGINAL: Record<string, [string, number, number, number][]> = {
    city: [],
    lowkey: [
      ['ramp', -215.533929, -18.943908, -1.422162],
      ['ramp', 198.213184, -23.051334, 0.056464],
      ['ramp', 43.849481, 71.741852, -1.852003],
      ['ramp', -337.9821, 6.657027, -1.305533],
      ['ramp', 394.334291, -33.017605, -1.232595],
      ['ramp', -94.551779, -22.577293, 1.476033],
      ['kicker', 100.366841, -28.449375, 2.949459],
      ['kicker', 21.199112, -6.422876, -1.75466],
      ['kicker', -430.908297, 32.966727, -1.308031],
      ['kicker', -157.921531, -70.786087, -3.096088],
      ['kicker', 241.851848, 49.416423, 0.109683],
      ['kicker', -317.719447, -71.573922, 1.858654],
      ['pier', -220.850365, 178.538389, 0.1927],
    ],
    northridge: [
      ['ramp', 828.389982, 658.439406, -2.526977],
      ['ramp', -900.710455, -130.959935, -1.994815],
      ['ramp', -743.795794, 141.477163, 2.137332],
      ['ramp', -822.459234, 241.146277, -1.061314],
      ['ramp', 689.248836, -35.784668, -1.291618],
      ['ramp', -531.400577, -642.160869, 0.926506],
      ['kicker', 817.392069, -78.311797, 1.907044],
      ['kicker', -852.926151, 386.400127, -0.848395],
      ['kicker', 157.757972, -434.130452, -0.987088],
      ['kicker', 715.386387, 33.432465, -2.012618],
      ['kicker', 0, 15, 0],
      ['kicker', -765.96081, -199.385284, -2.251782],
      ['ramp', 705, -560, 1.7708],
      ['ramp', 785, -520, -1.5708],
      ['kicker', 740, -600, 1.5708],
    ],
    testlake: [
      ['ramp', 150, 62, 3.141593],
      ['ramp', 150, -118, 0],
      ['ramp', -150, 54, 0],
      ['ramp', -110, -150, 1.570796],
      ['ramp', -38, 150, 1.570796],
      ['ramp', 32, -150, 1.570796],
      ['kicker', -110, 150, 1.570796],
      ['kicker', -104, 0, -1.570796],
    ],
  };

  for (const id of Object.keys(ORIGINAL)) {
    it(`places ${id}'s ${ORIGINAL[id].length} ramps and kickers exactly where the original does`, () => {
      const got = placeCurbsideRamps(load(id));
      expect(got.length).toBe(ORIGINAL[id].length);
      got.forEach((r, i) => {
        const [kind, x, z, heading] = ORIGINAL[id][i];
        expect(kind === 'pier' ? r.id : r.kind).toBe(kind === 'pier' ? 'pier-ramp' : kind);
        expect(r.x).toBeCloseTo(x, 5);
        expect(r.z).toBeCloseTo(z, 5);
        expect(r.heading).toBeCloseTo(heading, 5);
        expect(r).toMatchObject(RAMP_SIZES[r.kind]);
      });
    });
  }

  it("fits the placed ones onto Fresnel's straight drawn roads (the map's own and the pier jump stay put)", () => {
    for (const id of ['lowkey', 'northridge', 'testlake']) {
      const map = load(id);
      const placed = placeCurbsideRamps(map);
      const fitted = curbsideRampsFor(map);
      const n = placedRampCount(placed, map);
      expect(n).toBe(12 - (id === 'testlake' ? 4 : 0));
      const roads = drawnRoadsOf(map);
      fitted.forEach((r, i) => {
        const o = placed[i];
        expect(r.kind).toBe(o.kind);
        if (i >= n) {
          expect(r).toEqual(o);
          return;
        }
        // On a drawn centreline, squared to it, facing the same way, moved a few metres at most.
        const onRoad = roads.some((e) => {
          const dx = e.bx - e.ax, dz = e.bz - e.az;
          const t = ((r.x - e.ax) * dx + (r.z - e.az) * dz) / (dx * dx + dz * dz);
          const across = Math.abs((r.x - e.ax) * dz - (r.z - e.az) * dx) / Math.hypot(dx, dz);
          const sq = Math.abs(Math.sin(r.heading - Math.atan2(dx, dz)));
          return t >= 0 && t <= 1 && across < 1e-6 && sq < 1e-9;
        });
        expect(onRoad).toBe(true);
        expect(Math.hypot(r.x - o.x, r.z - o.z)).toBeLessThan(6.5);
        expect(Math.cos(r.heading - o.heading)).toBeGreaterThan(Math.cos(0.2));
      });
    }
  });

  it('draws them as props.glb ramp / kicker / pier_ramp props (the map\'s own ramp props are not drawn twice)', () => {
    const props = rampProps(placeCurbsideRamps(load('lowkey')));
    expect(props.filter((p) => p.kind === 'ramp').length).toBe(6);
    expect(props.filter((p) => p.kind === 'kicker').length).toBe(6);
    expect(props.filter((p) => p.kind === 'pier_ramp').length).toBe(1);
    expect(isRampProp('ramp') && isRampProp('kicker') && isRampProp('pier_ramp')).toBe(true);
    expect(isRampProp('streetlamp')).toBe(false);
  });
});

describe('v6.1.0 — woken traffic rides the ramps (TrafficSystem afterStep / collideExtra hooks)', () => {
  it('hands each woken car to the game after stepVehicle and after its walls, and draws it at sim.y', () => {
    const graph = RoadGraph.createGrid({ cols: 3, rows: 3, spacing: 64 });
    const calls: string[] = [];
    let ramps: Ramp[] = [];
    const world = new CollisionWorld(16);
    const traffic = new TrafficSystem(new THREE.Scene(), graph, 4, () => 0, {
      parkedCount: 0,
      physics: {
        specFor: (a) => VEHICLE_SPECS[a as VehicleArchetype],
        bodyFor: (a) => VEHICLE_BODIES[a as VehicleArchetype],
        healthFor: (a) => VEHICLE_HEALTH[a as VehicleArchetype],
        afterStep: (a) => {
          calls.push('after');
          rideRamps(a.sim, ramps);
        },
        collideExtra: (a, from) => {
          calls.push('extra');
          if (!a.sim.airborne && a.sim.y <= 0 && !enteringRamp(a.sim, ramps)) collideVehicleStatic(a.sim, world, undefined, from);
        },
      },
    });
    traffic.update(DT, 0);
    expect(calls).toEqual([]); // lane-following cars aren't stepped by physics
    const a = traffic.agents[0];
    a.occupied = false; // nobody steering it back: it just coasts
    // A ramp right ahead of it, then shove it up to speed toward it.
    const fx = Math.sin(a.sim.heading), fz = Math.cos(a.sim.heading);
    ramps = [ramp('ramp', a.sim.x + fx * 8, a.sim.z + fz * 8, a.sim.heading)];
    addRampSolids(world, ramps);
    a.sim.vx = fx * 24;
    a.sim.vz = fz * 24;
    traffic.wake(a);
    let flew = false;
    for (let i = 0; i < 40; i++) {
      traffic.update(DT, i * DT);
      if (a.sim.airborne) flew = true;
    }
    expect(calls.slice(0, 2)).toEqual(['after', 'extra']);
    expect(flew).toBe(true);
  });
});

