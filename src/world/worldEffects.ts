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
/** Shell colours (linear, bright): the logo's pink and cyan, gold, violet, green, white (`fireworks.ts` COLOURS). */
export const FIREWORKS_COLOURS: readonly (readonly [number, number, number])[] = [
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

/** A building as `planSearchlights` reads it (the original's `Building` and its plan's `seed`). */
export interface SearchlightBuilding {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly height: number;
  readonly district: string;
  /** The building plan's seed, 0..1 (`BuildingPlan.seed`). */
  readonly seed: number;
  /** The roof as drawn, if a port draws it at another height than `height` (which still picks the roofs). */
  readonly roof?: number;
}

/**
 * 1:1 `planSearchlights` (`world/searchlights.ts`): downtown's tallest roofs (≥ 9.5 m), at most 6, at least 110 m
 * apart, tallest first (ties by minX, then minZ); each heads toward the city's middle, turned by its plan's seed, the
 * lamp 1.2 m over the roof.
 */
export function planSearchlights(buildings: readonly SearchlightBuilding[]): SearchlightSpec[] {
  const tall = buildings
    .filter((b) => b.district === 'downtown' && b.height >= SEARCHLIGHT_MIN_HEIGHT)
    .sort((a, b) => b.height - a.height || a.minX - b.minX || a.minZ - b.minZ);
  const out: SearchlightSpec[] = [];
  for (const b of tall) {
    if (out.length >= SEARCHLIGHT_MAX) break;
    const x = (b.minX + b.maxX) / 2;
    const z = (b.minZ + b.maxZ) / 2;
    if (out.some((q) => (q.x - x) ** 2 + (q.z - z) ** 2 < SEARCHLIGHT_APART * SEARCHLIGHT_APART)) continue;
    const heading = Math.atan2(-x, -z) + (b.seed - 0.5) * 1.6;
    out.push({ x, y: (b.roof ?? b.height) + 1.2, z, heading, phase: b.seed * Math.PI * 2 });
  }
  return out;
}

/** 1:1 sweeping rooftop searchlight heading (`searchlights.ts`). */
export function searchlightHeading(s: Pick<SearchlightSpec, 'heading' | 'phase'>, t: number): number {
  return s.heading + 1.1 * Math.sin(t * 0.27 + s.phase);
}

// ---- 3. Park Sprinklers (`src/world/parkWater.ts`)
export const SPRINKLER_CYCLE = 75;
export const SPRINKLER_ON = 45;

/** A lawn sprinkler (`parkWater.ts` `Sprinkler`): its sweep's middle (radians from +X) and its place in its cycle at 0 s. */
export interface SprinklerSpec {
  readonly x: number;
  readonly z: number;
  readonly facing: number;
  readonly phase: number;
}

/** 1:1 `mulberry32` + `keyedStream` (`world/random.ts`; the urban kit's `steamVents.ts` has its own copy). */
function keyedStream(seed: number, salt: number, a: number, b: number): () => number {
  let h = Math.imul(seed ^ 0x2545f491, 0x9e3779b1) ^ salt;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) ^ (a | 0);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) ^ (b | 0);
  h = Math.imul(h ^ (h >>> 16), 0x27d4eb2f);
  let s = (h ^ (h >>> 15)) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 1:1 `mapParkWater`'s sprinklers (`parkWater.ts`): a map sprinkler's heading (facing (sin, cos)) as a facing from +X,
 * and its phase seeded from the map's seed and where it stands.
 */
export function mapSprinklers(seed: number, sprinklers: readonly { x: number; z: number; heading?: number }[]): SprinklerSpec[] {
  return sprinklers.map((s) => ({
    x: s.x,
    z: s.z,
    facing: Math.PI / 2 - (s.heading ?? 0),
    phase: keyedStream(seed, 0x5a71, Math.round(s.x * 100), Math.round(s.z * 100))() * SPRINKLER_CYCLE,
  }));
}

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

export type FlyerKind = keyof typeof FLYOVER_SPECS;

/** A pass over a point (`flyovers.ts` `FlyoverPath`): heading 0 = +Z. */
export interface FlyoverPath {
  kind: FlyerKind;
  x0: number;
  z0: number;
  heading: number;
  duration: number;
  speed: number;
}

/** 1:1 `flyoverPath`: straight over (cx, cz) on `heading`, starting and ending `reach` m away. */
export function flyoverPath(kind: FlyerKind, cx: number, cz: number, heading: number): FlyoverPath {
  const { reach, speed } = FLYOVER_SPECS[kind];
  return { kind, x0: cx - Math.sin(heading) * reach, z0: cz - Math.cos(heading) * reach, heading, duration: (2 * reach) / speed, speed };
}

/** 1:1 `flyoverAt`: where a flyover is `t` s in. */
export function flyoverAt(p: FlyoverPath, t: number, out: { x: number; z: number }): { x: number; z: number } {
  out.x = p.x0 + Math.sin(p.heading) * p.speed * t;
  out.z = p.z0 + Math.cos(p.heading) * p.speed * t;
  return out;
}

/**
 * 1:1 `Flyovers` (`render/flyovers.ts`) without the renderer: by day, every 70–140 s (the first after 25 s) a plane
 * (¾), a blimp or (a `bombers` share, Northridge) the water-bomber passes over near (x, z). `shadow` is the shader's
 * `uFlyer`: x, z, heading, kind code (0 = nothing overhead).
 */
export class Flyovers {
  private path: FlyoverPath | null = null;
  private t = 0;
  private wait = FLYOVER_INITIAL_WAIT;
  private readonly at = { x: 0, z: 0 };
  /** This share of the flyovers are the water-bomber (Northridge sets it; 0 elsewhere). */
  bombers = 0;
  /** `uFlyer`: x, z, heading, code. */
  readonly shadow = { x: 0, z: 0, heading: 0, code: 0 };

  constructor(private readonly rand: () => number = Math.random) {}

  get current(): FlyoverPath | null {
    return this.path;
  }

  get position(): { readonly x: number; readonly z: number } {
    return this.at;
  }

  update(dt: number, hour: number, x: number, z: number): void {
    const u = this.shadow;
    if (this.path) {
      this.t += dt;
      if (this.t >= this.path.duration) {
        this.path = null;
        u.code = 0;
        return;
      }
      flyoverAt(this.path, this.t, this.at);
      u.x = this.at.x;
      u.z = this.at.z;
      u.heading = this.path.heading;
      u.code = FLYOVER_SPECS[this.path.kind].code;
      return;
    }
    u.code = 0;
    if (!flyoverHours(hour)) return;
    this.wait -= dt;
    if (this.wait > 0) return;
    const rand = this.rand;
    this.wait = FLYOVER_GAP_MIN + rand() * FLYOVER_GAP_SPREAD;
    const r = rand();
    const kind: FlyerKind = r < this.bombers ? 'bomber' : r < this.bombers + (1 - this.bombers) * 0.75 ? 'plane' : 'blimp';
    this.path = flyoverPath(kind, x + (rand() - 0.5) * 30, z + (rand() - 0.5) * 20, rand() * Math.PI * 2);
    this.t = 0;
  }

  /** Testing: one passing right over (x, z) now (`ahead` m before it gets there). */
  sendNow(kind: FlyerKind, x: number, z: number, heading = Math.PI / 4, ahead = 0): void {
    this.path = flyoverPath(kind, x, z, heading);
    this.t = Math.max(0, this.path.duration / 2 - ahead / this.path.speed);
  }
}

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

/** A vent's tint by its district (`steamLook.ts` `ventTints`: in the arts quarter odd vents pink, even cyan). */
export function steamTintForDistrict(district: string, index: number): readonly [number, number, number] {
  if (district === 'arts') return index % 2 ? STEAM_TINTS.pink : STEAM_TINTS.cyan;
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
