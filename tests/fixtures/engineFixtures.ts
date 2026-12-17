/**
 * Neutral, game-agnostic data fixtures for engine-mechanism tests (no demo game's content).
 */
import {
  DEFAULT_TRAFFIC_PROFILE,
  type CrowdDensityProfile,
  type TrafficProfile,
  type WildlifeSpeciesDef,
} from '../../src/kits/urban/index';
import {
  type HeldWeaponDef,
} from '../../src/kits/characters/index';
import {
  type WeaponSpec,
} from '../../src/kits/combat/index';

const normal = DEFAULT_TRAFFIC_PROFILE.driverTraits.normal;

/** Two archetypes (one police) and three driver personalities, incl. an overtaking `speeder`. */
export const TEST_TRAFFIC_PROFILE: TrafficProfile = {
  ...DEFAULT_TRAFFIC_PROFILE,
  archetypes: { car: {}, patrol: { paint: 0xf2f2f2, police: true }, medic: { paint: 0xffffff, emergencyShare: 0.5 } },
  mix: [['car', 0.9], ['patrol', 0.05], ['medic', 0.05]],
  driverTraits: {
    normal,
    speeder: { ...normal, cruise: 1.25, turn: 1.15, gap: 0.6, amber: 4.5, honkPlayer: 1.0, honkSlow: 4, overtakes: true, hit: [0.45, 0.4], rage: [0.4, 0.15] },
    hothead: { ...normal, cruise: 1.1, turn: 1.05, gap: 0.55, amber: 6.0, honkPlayer: 0.5, honkSlow: 2, hit: [0.2, 0.7], rage: [0.35, 0.3] },
  },
  driverTraitShares: [['normal', 0.7], ['speeder', 0.2], ['hothead', 0.1]],
};

/** Day-quiet / night-busy district vs. a district that empties at night. */
export const TEST_DENSITY_PROFILE: CrowdDensityProfile = {
  districts: ['nightlife', 'works'],
  dayDensity: { nightlife: 0.9, works: 0.55 },
  nightDensity: { nightlife: 1.3, works: 0.22 },
  nightlife: { nightlife: 1.0, works: 0.0 },
};

/** A grazing herd animal (freezes in headlights) and a perching flier. */
export const TEST_SPECIES: readonly WildlifeSpeciesDef[] = [
  {
    id: 'grazer', herdSize: 4, coat: 0x8a6440, fallbackScale: 2, modelScale: 1.2, mass: 0.2,
    eyes: [0.7, 1.2, 0.09], fleeSpeed: 9, freezesInHeadlights: true,
    poses: { stride: 'grazer_stride', graze: 'grazer_graze' },
  },
  {
    id: 'flier', herdSize: 2, coat: 0x785a3c, fallbackScale: 0.6, modelScale: 1.5, mass: 0.02,
    eyes: [0.08, 0.44, 0.05], fleeSpeed: 9, flier: true,
    poses: { fly: 'flier_fly' },
  },
];

/** One-handed and two-handed guns plus a thrown item. */
export const TEST_HELD_WEAPONS: readonly HeldWeaponDef[] = [
  { id: 'pistol', node: 'pistol', pose: 'one', muzzle: 0.2, muzzleHeight: 0.05 },
  { id: 'rifle', node: 'rifle', pose: 'two', muzzle: 0.5, muzzleHeight: 0.07 },
  { id: 'launcher', node: 'launcher', pose: 'rocket', muzzle: 0.76, muzzleHeight: 0.11 },
  { id: 'grenade', node: 'grenade', pose: false, muzzle: 0, muzzleHeight: 0 },
];

/** A splash rocket and a bouncing mortar (generic ballistics fixtures). */
export const TEST_ROCKET: WeaponSpec = {
  slot: 0, id: 'rocket', name: 'Rocket', short: 'RKT', kind: 'rocket',
  damage: 78, pellets: 1, refire: 0.85, spread: 0.018, range: 160, speed: 46, gravity: 0,
  splashRadius: 6.2, bounces: 0, maxAmmo: 30, spawnAmmo: 12, color: 0xff6b2b, idealMin: 14, idealMax: 85,
};
export const TEST_MORTAR: WeaponSpec = {
  slot: 1, id: 'mortar', name: 'Mortar', short: 'MTR', kind: 'mortar',
  damage: 85, pellets: 1, refire: 0.92, spread: 0.025, range: 110, speed: 30, gravity: 18,
  splashRadius: 6.8, bounces: 2, maxAmmo: 24, spawnAmmo: 10, color: 0xfacc15, idealMin: 16, idealMax: 70,
};
