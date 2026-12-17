/**
 * All 25 Curbside vehicle archetypes (`examples/curbside-city/vehicles.ts`) — `v5.0.0`, 1:1 with Original
 * Curbside: handling (`VEHICLE_SPECS`), collision footprints (`VEHICLE_BODIES`) and max health
 * (`VEHICLE_HEALTH`) are copied verbatim from `curbside/src/entities/vehicle.ts` (6.6.1: plus the long vehicles' rear
 * axles, `REAR_AXLES`, which they turn about: a user-approved departure); paints follow
 * `curbside/src/game/population.ts` (`trafficPaint`, mirrored by the engine's `trafficPaintHex`).
 * `VEHICLE_ARCHETYPE_SPECS` is the display view (label, top speed, HP, service role) derived from them:
 * nothing there is tuned independently.
 */
import { ARCADE_SEDAN as SEDAN, makeBody, CAR_BODY, type CarBody, type VehicleSpec } from '../../src/kits/vehicles/index';
import type { VehicleArchetype } from './economy';

/** Driven only on a country map (main.ts leaves their models out elsewhere). */
export const COUNTRY_ARCHETYPES: ReadonlySet<VehicleArchetype> = new Set<VehicleArchetype>(['logging_truck', 'wagon', 'rv', 'snowplough', 'atv', 'snowmobile']);

/** Police vehicles: the force's own (stealing one is a crime, ramming one too). */
export function isPoliceArchetype(a: VehicleArchetype): boolean {
  return a === 'police' || a === 'police_suv' || a === 'swat' || a === 'cop_bike';
}

/** Ridden astride (two-wheelers, the quad and the snowmobile): the rider on its seat, and a hard crash throws them off. */
export function isBike(a: VehicleArchetype): boolean {
  return a === 'scooter' || a === 'cop_bike' || a === 'atv' || a === 'snowmobile';
}

/** How far a ridden vehicle leans into a turn, of a bike's lean: a quad hardly, a snowmobile some. */
export function leanShare(a: VehicleArchetype): number {
  return a === 'atv' ? 0.12 : a === 'snowmobile' ? 0.4 : 1;
}

/** Ambulances and fire trucks: run with sirens now and then, and traffic gives way. */
export function isEmergency(a: VehicleArchetype): boolean {
  return a === 'ambulance' || a === 'firetruck';
}

/**
 * Handling per archetype, as tweaks on the sedan baseline: the sports car is
 * quick and twitchy (fast steering response, high cornering limit, a loose
 * rear), the van heavy and lazy (slow response, low limit, grips back fast,
 * shoves other cars about), police a little quicker than most traffic.
 */
const ORIGINAL_SPECS: Readonly<Record<VehicleArchetype, VehicleSpec>> = {
  sedan: SEDAN,
  compact: { ...SEDAN, maxSpeed: 30, accel: 13, steerRate: 2.9, steerResponse: 12, grip: 9.5, latAccel: 22, mass: 0.85 },
  sports: {
    ...SEDAN,
    maxSpeed: 42,
    accel: 20,
    brakeDecel: 30,
    steerRate: 3,
    steerResponse: 15,
    grip: 10.5,
    handbrakeGrip: 1.1,
    handbrakeYawBoost: 1.6,
    latAccel: 26,
    driftGrip: 2.4,
    driftRecover: 1.8,
    driftCarry: 0.42,
    mass: 0.9,
  },
  van: {
    ...SEDAN,
    maxSpeed: 27,
    accel: 11,
    brakeDecel: 19,
    steerRate: 2.1,
    steerResponse: 6,
    grip: 7.5,
    handbrakeGrip: 1.9,
    handbrakeYawBoost: 1.3,
    latAccel: 16,
    driftGrip: 3.8,
    driftRecover: 3,
    driftCarry: 0.25,
    mass: 1.6,
  },
  police: { ...SEDAN, maxSpeed: 34, accel: 17, brakeDecel: 28, steerRate: 2.7, steerResponse: 11, latAccel: 24, mass: 1.15 },
  taxi: { ...SEDAN, maxSpeed: 32, accel: 13, latAccel: 20 },
  pickup: {
    ...SEDAN,
    maxSpeed: 31,
    accel: 12,
    steerRate: 2.3,
    steerResponse: 8,
    grip: 8,
    handbrakeGrip: 1.6,
    latAccel: 18,
    driftGrip: 3.4,
    mass: 1.35,
  },
  // A big-block muscle car: nearly as fast as the sports car in a straight
  // line, a loose, lazy rear that loves to slide, and burnouts that launch hard.
  muscle: {
    ...SEDAN,
    maxSpeed: 40,
    accel: 18,
    brakeDecel: 25,
    steerRate: 2.6,
    steerResponse: 10,
    grip: 8.5,
    handbrakeGrip: 1,
    handbrakeYawBoost: 1.7,
    latAccel: 20,
    driftGrip: 2,
    driftRecover: 1.5,
    driftCarry: 0.46,
    mass: 1.15,
    launch: 2.3,
    burnoutCharge: 0.6,
  },
  // Long and floaty: slow to answer the wheel, soft grip, slides that hang on.
  limo: {
    ...SEDAN,
    maxSpeed: 32,
    accel: 11,
    brakeDecel: 21,
    steerRate: 2,
    steerResponse: 4.5,
    grip: 6.5,
    handbrakeGrip: 1.3,
    latAccel: 15,
    driftGrip: 2.8,
    driftRecover: 1.4,
    driftCarry: 0.3,
    mass: 1.7,
  },
  police_suv: { ...SEDAN, maxSpeed: 35, accel: 16, brakeDecel: 27, steerRate: 2.5, steerResponse: 10, grip: 8.5, latAccel: 22, driftGrip: 3, mass: 1.45 },
  swat: {
    ...SEDAN,
    maxSpeed: 30,
    accel: 12,
    brakeDecel: 20,
    steerRate: 2,
    steerResponse: 6,
    grip: 8,
    handbrakeGrip: 2,
    latAccel: 16,
    driftGrip: 4,
    driftRecover: 3,
    mass: 2.2,
  },
  ambulance: { ...SEDAN, maxSpeed: 29, accel: 11, brakeDecel: 20, steerRate: 2.1, steerResponse: 6, grip: 7.5, latAccel: 16, driftGrip: 3.8, driftRecover: 3, mass: 1.8 },
  // The heavies: slow, lazy steering, a low cornering limit, and they shove everything.
  firetruck: {
    ...SEDAN,
    maxSpeed: 25,
    accel: 8,
    brakeDecel: 16,
    steerRate: 1.7,
    steerResponse: 4.5,
    grip: 7,
    handbrakeGrip: 2.4,
    handbrakeYawBoost: 1.15,
    latAccel: 13,
    driftGrip: 4.5,
    driftRecover: 3.5,
    driftCarry: 0.15,
    mass: 3,
  },
  garbage_truck: {
    ...SEDAN,
    maxSpeed: 21,
    accel: 6.5,
    brakeDecel: 15,
    steerRate: 1.7,
    steerResponse: 4,
    grip: 7,
    handbrakeGrip: 2.4,
    handbrakeYawBoost: 1.15,
    latAccel: 12,
    driftGrip: 4.5,
    driftRecover: 3.5,
    driftCarry: 0.15,
    mass: 3.1,
  },
  tow_truck: { ...SEDAN, maxSpeed: 27, accel: 10, brakeDecel: 19, steerRate: 2, steerResponse: 6, grip: 7.5, latAccel: 15, driftGrip: 3.8, driftRecover: 3, mass: 2 },
  // Top-heavy and in no hurry.
  ice_cream_van: { ...SEDAN, maxSpeed: 22, accel: 8, brakeDecel: 17, steerRate: 2, steerResponse: 5, grip: 7, latAccel: 13, driftGrip: 3.8, driftRecover: 3, mass: 1.5 },
  bus: {
    ...SEDAN,
    maxSpeed: 22,
    accel: 6,
    brakeDecel: 14,
    steerRate: 1.5,
    steerFullSpeed: 4,
    steerResponse: 4,
    grip: 7,
    handbrakeGrip: 2.6,
    handbrakeYawBoost: 1.1,
    latAccel: 12,
    driftGrip: 4.8,
    driftRecover: 4,
    driftCarry: 0.1,
    mass: 3.4,
  },
  // Two-wheelers: quick off the line, tight turns, a high cornering limit
  // (they lean into it), light enough that anything shoves them about.
  scooter: {
    ...SEDAN,
    maxSpeed: 24,
    maxReverseSpeed: 3,
    accel: 19,
    reverseAccel: 3,
    brakeDecel: 24,
    handbrakeDecel: 8,
    steerRate: 3.6,
    steerFullSpeed: 3,
    steerFalloffSpeed: 24,
    steerResponse: 16,
    grip: 12,
    handbrakeGrip: 3,
    handbrakeYawBoost: 1.4,
    latAccel: 29,
    driftGrip: 5,
    driftRecover: 3.5,
    driftCarry: 0.3,
    mass: 0.35,
  },
  cop_bike: {
    ...SEDAN,
    maxSpeed: 38,
    maxReverseSpeed: 3,
    accel: 26,
    reverseAccel: 3,
    brakeDecel: 28,
    handbrakeDecel: 8,
    steerRate: 3.4,
    steerFullSpeed: 3,
    steerFalloffSpeed: 30,
    steerResponse: 15,
    grip: 12,
    handbrakeGrip: 2.6,
    handbrakeYawBoost: 1.5,
    latAccel: 30,
    driftGrip: 4.5,
    driftRecover: 3,
    driftCarry: 0.35,
    mass: 0.5,
  },
  // The country's: the logging truck the heaviest thing on the road, the RV a slow barge,
  // the plough heavy and in no hurry, the wagon a soft saloon, the quad and the snowmobile nimble and light.
  logging_truck: {
    ...SEDAN,
    maxSpeed: 23,
    accel: 5.5,
    brakeDecel: 13,
    steerRate: 1.45,
    steerFullSpeed: 4,
    steerResponse: 3.8,
    grip: 7,
    handbrakeGrip: 2.6,
    handbrakeYawBoost: 1.1,
    latAccel: 11,
    driftGrip: 4.8,
    driftRecover: 4,
    driftCarry: 0.1,
    mass: 3.8,
  },
  wagon: { ...SEDAN, maxSpeed: 31, accel: 12.5, steerRate: 2.4, steerResponse: 8.5, grip: 8.6, latAccel: 19.5, driftGrip: 2.8, mass: 1.15 },
  rv: { ...SEDAN, maxSpeed: 25, accel: 7.5, brakeDecel: 16, steerRate: 1.8, steerResponse: 4.5, grip: 7, handbrakeGrip: 2.2, latAccel: 13, driftGrip: 4, driftRecover: 3.2, driftCarry: 0.15, mass: 2.3 },
  snowplough: {
    ...SEDAN,
    maxSpeed: 22,
    accel: 7,
    brakeDecel: 16,
    steerRate: 1.7,
    steerResponse: 4.5,
    grip: 7.5,
    handbrakeGrip: 2.4,
    handbrakeYawBoost: 1.15,
    latAccel: 13,
    driftGrip: 4.5,
    driftRecover: 3.5,
    driftCarry: 0.15,
    mass: 3.3,
  },
  atv: {
    ...SEDAN,
    maxSpeed: 24,
    maxReverseSpeed: 5,
    accel: 17,
    reverseAccel: 5,
    brakeDecel: 24,
    handbrakeDecel: 8,
    steerRate: 3.2,
    steerFullSpeed: 3,
    steerFalloffSpeed: 24,
    steerResponse: 14,
    grip: 10,
    handbrakeGrip: 2,
    handbrakeYawBoost: 1.6,
    latAccel: 22,
    driftGrip: 3.4,
    driftRecover: 2.6,
    driftCarry: 0.4,
    mass: 0.5,
  },
  snowmobile: {
    ...SEDAN,
    maxSpeed: 28,
    maxReverseSpeed: 3,
    accel: 16,
    reverseAccel: 3,
    brakeDecel: 18,
    handbrakeDecel: 7,
    steerRate: 2.9,
    steerFullSpeed: 3,
    steerFalloffSpeed: 26,
    steerResponse: 12,
    grip: 8.5,
    handbrakeGrip: 1.6,
    handbrakeYawBoost: 1.6,
    latAccel: 19,
    driftGrip: 2.6,
    driftRecover: 2.2,
    driftCarry: 0.45,
    mass: 0.45,
  },
};

/**
 * Fresnel 6.6.1 (user-approved departure from the original, which turns every vehicle about its middle): the long
 * vehicles yaw about their rear axle (`VehicleSpec.pivot`), so a bus or a fire truck's front swings out and its tail
 * stays put instead of skating sideways. Only bodies longer than `LONG_PIVOT_REACH` (the original's own "long vehicle"
 * line in `traffic.ts`: `CAR_BODY.reach + 0.3`, where other drivers start seeing it as a point per circle): a saloon's
 * axle is 1.35 m from its middle, under the step a driver notices, and its handling stays the original's, golden
 * tests and all. The distances are vehicles.glb's: the mean of each model's unsteered wheel nodes' z (the logging
 * truck's tandem and trailer axles; the fire and garbage trucks' tandems), m behind the origin.
 */
export const LONG_PIVOT_REACH = CAR_BODY.reach + 0.3;
export const REAR_AXLES: Readonly<Partial<Record<VehicleArchetype, number>>> = {
  limo: 2.3,
  swat: 1.85,
  ambulance: 1.75,
  firetruck: 2.675,
  garbage_truck: 2.675,
  tow_truck: 1.75,
  ice_cream_van: 1.65,
  bus: 3.6,
  logging_truck: 1.1833,
  rv: 1.6,
  snowplough: 2.05,
};

/** Handling per archetype: the original's (`ORIGINAL_SPECS`), the long ones turning about their rear axle (`REAR_AXLES`). */
export const VEHICLE_SPECS: Readonly<Record<VehicleArchetype, VehicleSpec>> = Object.fromEntries(
  (Object.keys(ORIGINAL_SPECS) as VehicleArchetype[]).map((a) => [a, REAR_AXLES[a] === undefined ? ORIGINAL_SPECS[a] : { ...ORIGINAL_SPECS[a], pivot: REAR_AXLES[a] }]),
) as Record<VehicleArchetype, VehicleSpec>;

/**
 * Collision footprints per archetype, matched to the models' lengths
 * (vehicles.glb): the standard car for the five original saloons, more and
 * bigger circles for the long ones (the bus is 12 m: five circles), two
 * small ones for the bikes.
 */
export const VEHICLE_BODIES: Readonly<Record<VehicleArchetype, CarBody>> = {
  sedan: CAR_BODY,
  compact: CAR_BODY,
  sports: CAR_BODY,
  van: CAR_BODY,
  police: CAR_BODY,
  taxi: CAR_BODY,
  pickup: CAR_BODY,
  muscle: makeBody(1, -1.45, 1.45, 3),
  limo: makeBody(1, -2.45, 2.45, 4),
  police_suv: makeBody(1.02, -1.48, 1.55, 3),
  swat: makeBody(1.18, -1.86, 2.07, 3, 1.25),
  ambulance: makeBody(1.1, -1.94, 2.02, 3, 1.13),
  firetruck: makeBody(1.28, -3.36, 3.44, 5, 1.31),
  garbage_truck: makeBody(1.28, -3.06, 3.14, 4, 1.31),
  tow_truck: makeBody(1.12, -2.38, 2.15, 4, 1.16),
  ice_cream_van: makeBody(1.1, -1.64, 1.72, 3, 1.11),
  bus: makeBody(1.3, -4.74, 4.83, 5, 1.33),
  scooter: makeBody(0.44, -0.4, 0.42, 2, 0.31),
  cop_bike: makeBody(0.45, -0.64, 0.66, 3, 0.38),
  // vehicles.glb's sizes (BLENDER_TODO §17 notes): the logging truck 14.8 m with its logs, the plough's blade 3.4 m across.
  logging_truck: makeBody(1.25, -6.3, 5.95, 6, 1.3),
  wagon: makeBody(0.98, -1.58, 1.58, 3, 0.98),
  rv: makeBody(1.2, -3.2, 3.2, 4, 1.3),
  snowplough: makeBody(1.28, -2.8, 4.25, 5, 1.6),
  atv: makeBody(0.58, -0.4, 0.4, 2, 0.58),
  snowmobile: makeBody(0.5, -0.95, 1.15, 3, 0.5),
};

/**
 * Max health per archetype. Tuned with damage.ts so a car survives a couple
 * of solid crashes: big and heavy takes more, the sports car the least.
 */
export const VEHICLE_HEALTH: Readonly<Record<VehicleArchetype, number>> = {
  sedan: 100,
  compact: 90,
  sports: 90,
  van: 140,
  police: 130,
  taxi: 100,
  pickup: 125,
  muscle: 110,
  limo: 150,
  police_suv: 160,
  swat: 220,
  ambulance: 160,
  firetruck: 300,
  garbage_truck: 320,
  tow_truck: 180,
  ice_cream_van: 120,
  bus: 320,
  // Bikes are fragile: a couple of hard knocks and they burn.
  scooter: 35,
  cop_bike: 60,
  logging_truck: 340,
  wagon: 105,
  rv: 200,
  snowplough: 320,
  atv: 55,
  snowmobile: 45,
};

/** Paints (`curbside/src/game/population.ts`): a fixed livery, an archetype's own few colours, or the street palette. */
export const VEHICLE_LIVERY: Readonly<Partial<Record<VehicleArchetype, number>>> = {
  taxi: 0xf2c12e,
  ambulance: 0xf4f4f0,
  firetruck: 0xc3191c,
  bus: 0xe8a21e,
  garbage_truck: 0x3f7a3a,
  tow_truck: 0xe8b923,
  snowplough: 0xe8782a,
  police_suv: 0xf2f2f2,
  swat: 0x1b1f27,
  // POLICE_PAINT (systems/police.ts): the force's own.
  police: 0xf2f2f2,
  cop_bike: 0xf2f2f2,
};
export const VEHICLE_LIVERIES: Readonly<Partial<Record<VehicleArchetype, readonly number[]>>> = {
  limo: [0x121316, 0xf2f2ee, 0x1c1c24],
  ice_cream_van: [0xf7c6d9, 0xbfe8d8, 0xf5ead0, 0xc9dcf5],
  logging_truck: [0xc8342b, 0x2f6fc0, 0x3d7a4a, 0xe8b923, 0x1f2328],
  rv: [0xefe8d6, 0xe6dcc4],
};
export const STREET_PAINTS: readonly number[] = [0xc8342b, 0x2f6fc0, 0xd9d6cc, 0xe8b923, 0x3d7a4a, 0x1f2328, 0x8a8f96, 0x7a2f5a, 0xc86a2b];

/** A paint job for `archetype` (the original's `trafficPaint`). */
export function vehiclePaint(archetype: VehicleArchetype, rand: () => number): number {
  const fixed = VEHICLE_LIVERY[archetype];
  if (fixed !== undefined) return fixed;
  const own = VEHICLE_LIVERIES[archetype];
  if (own) return own[Math.floor(rand() * own.length)];
  return STREET_PAINTS[Math.floor(rand() * STREET_PAINTS.length)];
}

export interface VehicleArchetypeSpec {
  id: VehicleArchetype;
  label: string;
  /** `VEHICLE_SPECS[id].maxSpeed`, m/s. */
  maxSpeed: number;
  /** `VEHICLE_SPECS[id].accel`, m/s². */
  accel: number;
  /** `VEHICLE_SPECS[id].steerRate`, rad/s. */
  turnRate: number;
  /** `VEHICLE_HEALTH[id]`. */
  maxHp: number;
  /** `VEHICLE_SPECS[id].mass`. */
  mass: number;
  /**
   * Paint for a garage-picked car: its livery, else the first of its own colours, else a street-palette
   * colour (the original picks those at random; the garage needs one to show).
   */
  defaultHex: number;
  serviceRole?: 'taxi' | 'fire' | 'tow' | 'icecream' | 'garbage' | 'police' | 'ambulance' | 'delivery';
  /** Ridden astride (`isBike`): scooter, cop bike, quad, snowmobile. */
  twoWheeler?: boolean;
  country?: boolean;
}

const LABELS: Readonly<Record<VehicleArchetype, string>> = {
  compact: 'Compact',
  sedan: 'Sedan',
  van: 'Van',
  pickup: 'Pickup',
  taxi: 'Taxi Cab',
  sports: 'Sports GT',
  muscle: 'Muscle V8',
  limo: 'Stretch Limo',
  police: 'Police Cruiser',
  police_suv: 'Police SUV',
  swat: 'SWAT Enforcer',
  ambulance: 'Ambulance',
  firetruck: 'Fire Engine',
  garbage_truck: 'Garbage Truck',
  tow_truck: 'Tow Truck',
  ice_cream_van: 'Ice Cream Van',
  bus: 'City Bus',
  scooter: 'Delivery Moped',
  cop_bike: 'Police Bike',
  logging_truck: 'Logging Truck',
  wagon: 'Country Estate',
  rv: 'Motorhome RV',
  snowplough: 'Snowplough',
  atv: 'Quad ATV',
  snowmobile: 'Snowmobile',
};
const ROLES: Readonly<Partial<Record<VehicleArchetype, VehicleArchetypeSpec['serviceRole']>>> = {
  taxi: 'taxi',
  police: 'police',
  police_suv: 'police',
  swat: 'police',
  ambulance: 'ambulance',
  firetruck: 'fire',
  garbage_truck: 'garbage',
  tow_truck: 'tow',
  ice_cream_van: 'icecream',
  scooter: 'delivery',
  cop_bike: 'police',
};

export const ALL_VEHICLE_ARCHETYPES: readonly VehicleArchetype[] = Object.keys(VEHICLE_SPECS) as VehicleArchetype[];

export const VEHICLE_ARCHETYPE_SPECS: Readonly<Record<VehicleArchetype, VehicleArchetypeSpec>> = Object.fromEntries(
  ALL_VEHICLE_ARCHETYPES.map((id, i) => {
    const spec = VEHICLE_SPECS[id];
    const own = VEHICLE_LIVERIES[id];
    const role = ROLES[id];
    const entry: VehicleArchetypeSpec = {
      id,
      label: LABELS[id],
      maxSpeed: spec.maxSpeed,
      accel: spec.accel,
      turnRate: spec.steerRate,
      maxHp: VEHICLE_HEALTH[id],
      mass: spec.mass,
      defaultHex: VEHICLE_LIVERY[id] ?? (own ? own[0] : STREET_PAINTS[i % STREET_PAINTS.length]),
      ...(role ? { serviceRole: role } : {}),
      ...(isBike(id) ? { twoWheeler: true } : {}),
      ...(COUNTRY_ARCHETYPES.has(id) ? { country: true } : {}),
    };
    return [id, entry];
  }),
) as Record<VehicleArchetype, VehicleArchetypeSpec>;
