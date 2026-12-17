/**
 * `src/world/worldEffects.ts` — Standalone 1:1 ports of Curbside's signature Phase 6 world effects:
 *  - Midnight Fireworks (`fireworks.ts`: `fireworksLevel`, `FIREWORKS_COLOURS`)
 *  - Rooftop Searchlights (`searchlights.ts`: `searchlightHeading`, `SEARCH_REACH`)
 *  - Park Sprinklers (`parkWater.ts`: `sprinklerOn`, `sprinklerAngle`)
 *  - Daytime Flyovers (`flyovers.ts`: `flyoverHours`, `FLYOVER_SPECS`)
 *  - Rain Umbrellas & Street Mood (`streetMood.ts` & `atmosphereLook.ts`)
 *  - Steam Vent District Tints (`steamLook.ts`)
 *  - Swimmer/Car Water Ripples (`island/ripples.ts`)
 */

// ---- 1. Midnight Fireworks (`src/render/fireworks.ts`)
export const FIREWORKS_CENTRE = [0, 0] as const;
export const FIREWORKS_RADIUS = 150;
export const FIREWORKS_EVERY = 0.7;
export const FIREWORKS_FLASH = 0.9;
export const FIREWORKS_MAX_BURSTS = 8;
export const FIREWORKS_COLOURS: readonly (readonly [number, number, number])[] = [
  // The original's (`render/fireworks.ts`): the logo's pink and cyan, gold, violet, green, white. (Five were off before.)
  [1.0, 0.18, 0.55],
  [0.2, 0.85, 1.0],
  [1.0, 0.72, 0.2],
  [0.65, 0.3, 1.0],
  [0.3, 1.0, 0.45],
  [1.0, 0.95, 0.85],
];

/**
 * 1:1 midnight fireworks envelope (`fireworks.ts`):
 * 23:30 → 23:50 linear ramp (`t / 0.33`), 1.0 until 00:30 (`t <= 1.0`), 00:30 → 00:45 fade (`(1.25 - t) / 0.25`).
 */
export function fireworksLevel(hour: number): number {
  const h = ((hour % 24) + 24) % 24;
  const t = h >= 23.5 ? h - 23.5 : h < 1.0 ? h + 0.5 : -1;
  if (t < 0 || t > 1.25) return 0;
  if (t < 0.33) return Math.min(1, t / 0.33);
  if (t <= 1.0) return 1;
  return Math.max(0, (1.25 - t) / 0.25);
}

// ---- 2. Rooftop Searchlights (`src/world/searchlights.ts` & `look.ts`)
export const SEARCHLIGHT_MAX = 6;
export const SEARCHLIGHT_APART = 110;
export const SEARCHLIGHT_MIN_HEIGHT = 9.5;
export const SEARCHLIGHT_REACH = 60;

export interface SearchlightSpec {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly heading: number;
  readonly phase: number;
}

/** 1:1 sweeping rooftop searchlight heading (`searchlights.ts`). */
export function searchlightHeading(s: Pick<SearchlightSpec, 'heading' | 'phase'>, t: number): number {
  return s.heading + 1.1 * Math.sin(t * 0.27 + s.phase);
}

// ---- 3. Park Sprinklers (`src/world/parkWater.ts`)
export const SPRINKLER_CYCLE = 75;
export const SPRINKLER_ON = 45;

/** 1:1 park sprinkler duty cycle (`45s` on out of `75s`). */
export function sprinklerOn(phase: number, t: number): boolean {
  const u = (((t + phase) % SPRINKLER_CYCLE) + SPRINKLER_CYCLE) % SPRINKLER_CYCLE;
  return u < SPRINKLER_ON;
}

/** 1:1 oscillating park sprinkler sweep angle (±65° / `1.13 rad` over `7s`). */
export function sprinklerAngle(facing: number, phase: number, t: number): number {
  return facing + Math.sin(((t + phase) / 7) * Math.PI * 2) * 1.13;
}

// ---- 4. Daytime Flyover Shadows (`src/render/flyovers.ts`)
export const FLYOVER_GAP_MIN = 70;
export const FLYOVER_GAP_SPREAD = 70;
export const FLYOVER_INITIAL_WAIT = 25;

export const FLYOVER_SPECS = {
  plane: { speed: 48, reach: 260, code: 1 },
  blimp: { speed: 7, reach: 120, code: 2 },
  bomber: { speed: 34, reach: 220, code: 3 },
} as const;

/** 1:1 daytime flyover window (`7 <= h < 18.5`). */
export function flyoverHours(hour: number): boolean {
  const h = ((hour % 24) + 24) % 24;
  return h >= 7 && h < 18.5;
}

// ---- 5. Rain Umbrellas & Street Mood (`streetMood.ts` & `atmosphereLook.ts`)
export const STREET_MOOD = {
  hurryRain: 0.15,
  shelterRain: 0.3,
  dryThreshold: 0.12,
  umbrellaShare: 0.4,
} as const;

export const UMBRELLA_COLOURS: readonly (readonly [number, number, number])[] = [
  [0.85, 0.16, 0.24],
  [0.14, 0.52, 0.85],
  [0.92, 0.72, 0.14],
  [0.18, 0.68, 0.44],
  [0.64, 0.24, 0.78],
  [0.18, 0.2, 0.26],
];

// ---- 6. Road Steam Vents (`steamLook.ts`)
export const STEAM_EVERY = 0.18;
export const STEAM_TINTS = {
  pink: [1.0, 0.28, 0.6] as readonly [number, number, number],
  cyan: [0.3, 0.85, 1.0] as readonly [number, number, number],
  warm: [1.0, 0.72, 0.45] as readonly [number, number, number],
} as const;

export function steamTintForDistrict(district: string, index: number): readonly [number, number, number] {
  if (district === 'arts') return index % 2 === 0 ? STEAM_TINTS.pink : STEAM_TINTS.cyan;
  if (district === 'downtown') return STEAM_TINTS.cyan;
  return STEAM_TINTS.warm;
}

// ---- 7. Swimmer / Car Water Ripples (`island/ripples.ts`)
export function waterRippleFrame(t: number, phaseIndex: 0 | 1, size: number, night: number): { diameter: number; alpha: number } {
  const u = (((t * 0.6 + phaseIndex * 0.5) % 1) + 1) % 1;
  return {
    diameter: size * (1.2 + 2.6 * u),
    alpha: (0.12 + 0.25 * night) * (1 - u),
  };
}
