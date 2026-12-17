/**
 * Curbside crowd data (`game/cityMood.ts` + `population.ts`): the five district kinds, their day/night
 * pedestrian densities and nightlife, the `70% calm / 20% fighter / 10% armed` temper split, the loot
 * dropped by armed civilians & gang members, and the district-name classifier used for crowd mood and
 * gang turf. Fed into the engine's generic `SidewalkCrowdSim` / `CityMood`.
 */
import type { CrowdProfile } from '../../src/kits/urban/index';

export type CurbsideDistrictKind = 'downtown' | 'oldtown' | 'arts' | 'industrial' | 'residential';

export const CURBSIDE_DISTRICTS: readonly CurbsideDistrictKind[] = [
  'downtown',
  'oldtown',
  'arts',
  'industrial',
  'residential',
];

export const DAY_DENSITY: Readonly<Record<CurbsideDistrictKind, number>> = {
  downtown: 1.15,
  oldtown: 1.0,
  arts: 0.9,
  industrial: 0.55,
  residential: 0.8,
};

export const NIGHT_DENSITY: Readonly<Record<CurbsideDistrictKind, number>> = {
  downtown: 0.55,
  oldtown: 1.05,
  arts: 1.3,
  industrial: 0.22,
  residential: 0.3,
};

export const NIGHTLIFE_BY_DISTRICT: Readonly<Record<CurbsideDistrictKind, number>> = {
  downtown: 0.3,
  oldtown: 0.6,
  arts: 1.0,
  industrial: 0.0,
  residential: 0.1,
};

/** Curbside's complete sidewalk-crowd profile. */
export const CURBSIDE_CROWD_PROFILE: CrowdProfile = {
  districts: CURBSIDE_DISTRICTS,
  dayDensity: DAY_DENSITY,
  nightDensity: NIGHT_DENSITY,
  nightlife: NIGHTLIFE_BY_DISTRICT,
  temper: { armedBelow: 0.1, fighterBelow: 0.3 },
  loot: { armedWeapon: 'pistol', gangWeapon: 'smg', cashMin: 20, cashSpread: 45 },
};

/** Map a Curbside area name (e.g. "Neon Mile", "Rust Yards") onto its district kind. */
export function classifyDistrictName(name: string): CurbsideDistrictKind {
  const s = name.toLowerCase();
  if (s.includes('neon') || s.includes('art') || s.includes('strip') || s.includes('beach')) return 'arts';
  if (s.includes('cobble') || s.includes('old') || s.includes('harbor') || s.includes('town')) return 'oldtown';
  if (s.includes('rust') || s.includes('dock') || s.includes('yard') || s.includes('mill')) return 'industrial';
  if (s.includes('hill') || s.includes('park') || s.includes('wood') || s.includes('ridge')) return 'residential';
  return 'downtown';
}
