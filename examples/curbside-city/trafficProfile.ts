/**
 * Curbside traffic data (`game/population.ts`): the 24 traffic vehicle archetypes with their liveries,
 * police units & emergency responders, the 15-vehicle City and 18-vehicle Northridge mixes, the parkable
 * set, and the 5 driver personalities (`normal 55%, speeder 12%, cautious 12%, hothead 10%,
 * distracted 11%`) with their tunings and road-rage odds. Fed into the engine's generic `TrafficSystem`.
 */
import type { DriverTraitTune, TrafficArchetypeDef, TrafficProfile } from '../../src/kits/urban/index';
import { leanShare } from './vehicles';

export type CurbsideTrafficArchetype =
  | 'sedan'
  | 'compact'
  | 'sports'
  | 'muscle'
  | 'pickup'
  | 'van'
  | 'taxi'
  | 'police'
  | 'police_suv'
  | 'swat'
  | 'cop_bike'
  | 'scooter'
  | 'atv'
  | 'bus'
  | 'limo'
  | 'garbage_truck'
  | 'tow_truck'
  | 'ice_cream_van'
  | 'ambulance'
  | 'firetruck'
  | 'wagon'
  | 'logging_truck'
  | 'rv'
  | 'snowplough'
  | 'snowmobile';

export type CurbsideDriverTrait = 'normal' | 'speeder' | 'cautious' | 'hothead' | 'distracted';

export const DRIVER_TRAIT_SHARES: ReadonlyArray<readonly [CurbsideDriverTrait, number]> = [
  ['normal', 0.55],
  ['speeder', 0.12],
  ['cautious', 0.12],
  ['hothead', 0.10],
  ['distracted', 0.11],
];

export const DRIVER_TRAITS: Readonly<Record<CurbsideDriverTrait, DriverTraitTune>> = {
  normal: { cruise: 1.0, turn: 1.0, gap: 1.0, amber: 7.0, react: [0, 0], honkPlayer: 1.5, honkSlow: 12, drift: 0, overtakes: false, hit: [0.55, 0.25], rage: [0.15, 0.15] },
  speeder: { cruise: 1.25, turn: 1.15, gap: 0.6, amber: 4.5, react: [0, 0], honkPlayer: 1.0, honkSlow: 4, drift: 0, overtakes: true, hit: [0.45, 0.40], rage: [0.40, 0.15] },
  cautious: { cruise: 0.70, turn: 0.75, gap: 1.5, amber: 10.0, react: [1.5, 2.5], honkPlayer: 4.0, honkSlow: 999, drift: 0, overtakes: false, hit: [0.55, 0.05], rage: [0.0, 0.05] },
  hothead: { cruise: 1.10, turn: 1.05, gap: 0.55, amber: 6.0, react: [0, 0], honkPlayer: 0.5, honkSlow: 2, drift: 0, overtakes: false, hit: [0.20, 0.70], rage: [0.35, 0.30] },
  distracted: { cruise: 0.95, turn: 0.90, gap: 1.0, amber: 7.0, react: [1.0, 3.0], honkPlayer: 2.5, honkSlow: 999, drift: 0.45, overtakes: false, hit: [0.50, 0.10], rage: [0.10, 0.10] },
};

/** Original Curbside 15-vehicle City traffic mix (`game/population.ts`). */
export const CITY_TRAFFIC_MIX: ReadonlyArray<readonly [CurbsideTrafficArchetype, number]> = [
  ['sedan', 0.23],
  ['compact', 0.18],
  ['taxi', 0.12],
  ['pickup', 0.10],
  ['van', 0.10],
  ['sports', 0.07],
  ['muscle', 0.04],
  ['scooter', 0.025],
  ['bus', 0.025],
  ['limo', 0.02],
  ['garbage_truck', 0.015],
  ['tow_truck', 0.015],
  ['ice_cream_van', 0.015],
  ['ambulance', 0.015],
  ['firetruck', 0.01],
  ['police', 0.02],
];

/** Original Curbside 18-vehicle Northridge mountain-valley traffic mix (`game/population.ts`). */
export const COUNTRY_TRAFFIC_MIX: ReadonlyArray<readonly [CurbsideTrafficArchetype, number]> = [
  ['pickup', 0.30],
  ['sedan', 0.14],
  ['van', 0.12],
  ['compact', 0.08],
  ['wagon', 0.06],
  ['muscle', 0.06],
  ['logging_truck', 0.04],
  ['tow_truck', 0.035],
  ['rv', 0.025],
  ['sports', 0.025],
  ['taxi', 0.015],
  ['garbage_truck', 0.015],
  ['bus', 0.015],
  ['scooter', 0.01],
  ['atv', 0.01],
  ['ice_cream_van', 0.01],
  ['ambulance', 0.015],
  ['firetruck', 0.015],
  ['police_suv', 0.01],
];

export const PARKABLE_ARCHETYPES: readonly CurbsideTrafficArchetype[] = [
  'sedan', 'compact', 'pickup', 'van', 'sports', 'muscle', 'wagon', 'taxi', 'scooter', 'rv',
];

export const STREET_PAINTS: readonly number[] = [0xc8342b, 0x2f6fc0, 0xd9d6cc, 0xe8b923, 0x3d7a4a, 0x1f2328, 0x8a8f96, 0x7a2f5a, 0xc86a2b];

/** Per-archetype liveries (fixed hex or pool), police units, emergency share (`50%` respond) & two-wheelers. */
export const TRAFFIC_ARCHETYPES: Readonly<Record<CurbsideTrafficArchetype, TrafficArchetypeDef>> = {
  sedan: {},
  compact: {},
  sports: {},
  muscle: {},
  pickup: {},
  van: {},
  taxi: { paint: 0xf2c12e },
  police: { paint: 0xf2f2f2, police: true },
  police_suv: { paint: 0xf2f2f2, police: true },
  swat: { paint: 0x1b1f27, police: true },
  // Ridden astride (v6.2.0): they lean the original's way (`leanShare`: a bike all, a snowmobile some, a quad hardly).
  cop_bike: { paint: 0xf2f2f2, police: true, twoWheeler: true, leanShare: leanShare('cop_bike') },
  scooter: { twoWheeler: true, leanShare: leanShare('scooter') },
  atv: { leanShare: leanShare('atv') },
  bus: { paint: 0xe8a21e },
  limo: { paint: [0x121316, 0xf2f2ee, 0x1c1c24] },
  garbage_truck: { paint: 0x3f7a3a },
  tow_truck: { paint: 0xe8b923 },
  ice_cream_van: { paint: [0xf7c6d9, 0xbfe8d8, 0xf5ead0, 0xc9dcf5] },
  ambulance: { paint: 0xf4f4f0, emergencyShare: 0.5 },
  firetruck: { paint: 0xc3191c, emergencyShare: 0.5 },
  wagon: {},
  logging_truck: { paint: [0xc8342b, 0x2f6fc0, 0x3d7a4a, 0xe8b923, 0x1f2328] },
  rv: { paint: [0xefe8d6, 0xe6dcc4] },
  snowplough: { paint: 0xe8782a },
  // Only ever the map's own (Northridge's parked pair: `parking[].archetype`), in its own red.
  snowmobile: { leanShare: leanShare('snowmobile') },
};

/** Curbside City traffic (downtown mix). */
export const CURBSIDE_CITY_TRAFFIC: TrafficProfile = {
  archetypes: TRAFFIC_ARCHETYPES,
  mix: CITY_TRAFFIC_MIX,
  parkable: PARKABLE_ARCHETYPES,
  streetPaints: STREET_PAINTS,
  fallbackArchetype: 'sedan',
  driverTraits: DRIVER_TRAITS,
  driverTraitShares: DRIVER_TRAIT_SHARES,
  defaultTrait: 'normal',
  emergencySpeed: 17.0,
};

/** Curbside Northridge traffic (mountain-valley mix). */
export const CURBSIDE_COUNTRY_TRAFFIC: TrafficProfile = { ...CURBSIDE_CITY_TRAFFIC, mix: COUNTRY_TRAFFIC_MIX };

/** What the town always has one of on the road, to answer its call-outs (`TrafficSystem` option `always`). */
export const TOWN_SERVICES: readonly CurbsideTrafficArchetype[] = ['ambulance', 'firetruck', 'tow_truck', 'police'];
/** Northridge has a snowplough as well. */
export const VALLEY_SERVICES: readonly CurbsideTrafficArchetype[] = [...TOWN_SERVICES, 'snowplough'];

/** Port Sterling. More fleet vans, pickups and estates at shift change. Keep
 * emergency and police shares identical to the City's. */
export const CURBSIDE_PORT_TRAFFIC: TrafficProfile = {
  ...CURBSIDE_CITY_TRAFFIC,
  mix: [
    ['sedan', 0.18], ['compact', 0.15], ['taxi', 0.07], ['pickup', 0.14],
    ['van', 0.16], ['wagon', 0.03], ...CITY_TRAFFIC_MIX.filter(
      ([id]) => !['sedan', 'compact', 'taxi', 'pickup', 'van'].includes(id),
    ),
  ],
  streetPaints: [0x325463, 0xe5dcc6, 0x628789, 0x862c23, 0x1d2934, 0xb78b5c, 0x7f8c95, 0x375543, 0xb9cbd1],
  archetypes: {
    ...TRAFFIC_ARCHETYPES,
    van: { paint: [0xf2efdc, 0xcb7533, 0x395368, 0x568881, 0xa9b2b5] },
    pickup: { paint: [0x9e3e30, 0x467880, 0xd5c4a2, 0x353e49, 0xf0b03f] },
    bus: { paint: [0x258884, 0xce5a32, 0xf1b843] },
    garbage_truck: { paint: [0x306257, 0xbb6932] },
  },
};

/** Palmera: open sports cars and taxis nose to tail, scooters between them, limos at the hotels. The emergency and police shares are the City's. */
export const CURBSIDE_RESORT_TRAFFIC: TrafficProfile = {
  ...CURBSIDE_CITY_TRAFFIC,
  mix: [
    ['sedan', 0.14], ['compact', 0.15], ['taxi', 0.16], ['pickup', 0.04], ['van', 0.06], ['sports', 0.16], ['muscle', 0.07], ['scooter', 0.07], ['limo', 0.045],
    ...CITY_TRAFFIC_MIX.filter(([id]) => !['sedan', 'compact', 'taxi', 'pickup', 'van', 'sports', 'muscle', 'scooter', 'limo'].includes(id)),
  ],
  streetPaints: [0xf49ab0, 0x5cc4bb, 0xf6e7c8, 0xf2b84b, 0xe8553f, 0x3f8fc6, 0xfafafa, 0x20242c, 0xa98fd6, 0xf0744f],
  archetypes: {
    ...TRAFFIC_ARCHETYPES,
    taxi: { paint: 0xf49ab0 },
    bus: { paint: [0x33b3a6, 0xf4a259] },
    sports: { paint: [0xe33b3b, 0xffffff, 0x24c1c9, 0xffb300, 0xff6fae, 0x14161c] },
  },
};
