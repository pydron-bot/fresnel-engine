/**
 * Curbside crowd data (`game/cityMood.ts` + `population.ts`): the five district kinds, their day/night
 * pedestrian densities and nightlife, the `70% calm / 20% fighter / 10% armed` temper split, the loot
 * dropped by armed civilians & gang members, and the district-name classifier used for crowd mood and
 * gang turf. Fed into the engine's generic `SidewalkCrowdSim` / `CityMood`.
 */
import type {
  BraveryMix,
  CrowdProfile,
  ScenarioActivity,
  ShockEventKind,
  ShockEventSpec,
} from '../../src/kits/urban/index';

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

// ============================================================================
// C1. Curbside Pedestrian AI Data Tables (Bravery, Event Ranges, Schedules)
// ============================================================================

/** Per-district bravery mixes matching Curbside's overall 70% calm / 20% fighter / 10% armed feel. */
export const CURBSIDE_BRAVERY_BY_DISTRICT: Readonly<Record<CurbsideDistrictKind, BraveryMix>> = {
  downtown: { calm: 0.65, weak: 0.12, worker: 0.08, tough: 0.1, gang: 0.02, guard: 0.03 },
  oldtown: { calm: 0.55, weak: 0.1, worker: 0.12, tough: 0.14, gang: 0.07, guard: 0.02 },
  arts: { calm: 0.58, weak: 0.08, worker: 0.05, tough: 0.16, gang: 0.11, guard: 0.02 },
  industrial: { calm: 0.35, weak: 0.05, worker: 0.3, tough: 0.18, gang: 0.08, guard: 0.04 },
  residential: { calm: 0.68, weak: 0.18, worker: 0.05, tough: 0.07, gang: 0.01, guard: 0.01 },
};

/** Curbside event-range overrides (tighter urban canyons for acoustics). */
export const CURBSIDE_SHOCK_EVENT_OVERRIDES: Readonly<Partial<Record<ShockEventKind, Partial<ShockEventSpec>>>> = {
  gunshot: { heardRange: 105, seenRange: 48, delayMin: 0.18, delayMax: 0.48 },
  explosion: { heardRange: 150, seenRange: 72, delayMin: 0.14, delayMax: 0.38 },
  crash: { heardRange: 46, seenRange: 34, delayMin: 0.15, delayMax: 0.42 },
  weaponDrawn: { heardRange: 0, seenRange: 18, delayMin: 0.18, delayMax: 0.5 },
  carAlarm: { heardRange: 32, seenRange: 12, delayMin: 0.25, delayMax: 0.85 },
  ragdoll: { heardRange: 8, seenRange: 20, delayMin: 0.15, delayMax: 0.38 },
};

export interface DistrictScenarioSchedule {
  readonly activity: ScenarioActivity;
  readonly startHour: number;
  readonly endHour: number;
  readonly allowInRain: boolean;
}

/** Curbside ambient scenario schedules per district (paired with staggered 8-per-3s rain switch). */
export const CURBSIDE_SCENARIO_SCHEDULES: Readonly<Record<CurbsideDistrictKind, readonly DistrictScenarioSchedule[]>> = {
  downtown: [
    { activity: 'phone', startHour: 7, endHour: 19, allowInRain: false },
    { activity: 'sit', startHour: 11, endHour: 15, allowInRain: false },
    { activity: 'smoke', startHour: 8, endHour: 20, allowInRain: false },
  ],
  oldtown: [
    { activity: 'chat', startHour: 10, endHour: 22, allowInRain: false },
    { activity: 'sit', startHour: 9, endHour: 20, allowInRain: false },
    { activity: 'lean', startHour: 18, endHour: 2, allowInRain: false },
  ],
  arts: [
    { activity: 'smoke', startHour: 19, endHour: 3, allowInRain: false },
    { activity: 'lean', startHour: 20, endHour: 3, allowInRain: false },
    { activity: 'chat', startHour: 16, endHour: 2, allowInRain: false },
    { activity: 'phone', startHour: 12, endHour: 23, allowInRain: false },
  ],
  industrial: [
    { activity: 'smoke', startHour: 6, endHour: 18, allowInRain: false },
    { activity: 'lean', startHour: 7, endHour: 19, allowInRain: false },
    { activity: 'sleep', startHour: 22, endHour: 6, allowInRain: false },
  ],
  residential: [
    { activity: 'sit', startHour: 8, endHour: 19, allowInRain: false },
    { activity: 'chat', startHour: 9, endHour: 20, allowInRain: false },
    { activity: 'phone', startHour: 7, endHour: 21, allowInRain: false },
  ],
};
