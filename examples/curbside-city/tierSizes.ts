/**
 * Curbside's per-tier sizes (v6.6.2): what `applyLoadSizes` in main.ts gives each quality tier, at load and on every
 * tier switch (both ways), and the phone tier's draw distances for low views.
 */
import { MobileDetailBudget } from '../../src/experimental/mobileBudget';
import type { QualityTier } from '../../src/index';

/** The phone tier's draw distance for traffic in low views, m (a car is a few pixels there on a phone). */
export const PHONE_DRAW_DISTANCE = 100;
/** The phone tier's street-prop radius in low views, m. */
export const PHONE_PROP_DISTANCE = 85;
/** The same from above, the furthest the phone tier ever draws them, m. */
export const PHONE_PROP_REACH = 105;
/** The phone tier's draw distance for the pickups (crates ~1 m across, a draw each), m. */
export const PHONE_PICKUP_DISTANCE = 60;

/**
 * The load-sized pools (traffic, crowd, weather, blast effects) are built for the biggest tier and sized to the
 * current one (before 6.6.2 they were sized once, at load: High → Phone kept High's 122 cars). Phone: the sizes a
 * phone-tier load always had (48 moving cars and 30 parked, 72 people, about a third of the rain and snow, half the blast effects);
 * every other tier: the full ones.
 */
export const LOAD_SIZES = {
  phone: { moving: 48, parked: 30, crowd: 72, weather: 0.32, fx: 0.5 },
  full: { moving: 96, parked: 54, crowd: 120, weather: 1, fx: 1 },
} as const;

/** The length of a road graph's roads, m: it has an edge for each direction. */
export const roadMetresOf = (edges: readonly { length: number }[]): number => edges.reduce((sum, e) => sum + e.length, 0) / 2;

/**
 * How many people and parked cars `metres` of road have room for, up to a tier's: a town of one short street would
 * have the whole crowd round the player. A person to 15 m of road is about what the City's streets show. The published
 * places have road enough for the full sizes.
 */
export const streetLoad = (size: { crowd: number; parked: number }, metres: number): { crowd: number; parked: number } => ({
  crowd: Math.min(size.crowd, Math.ceil(metres / 15)),
  parked: Math.min(size.parked, Math.ceil(metres / 15)),
});

/** The sizes for tier `t`. */
export const loadSizesOf = (t: QualityTier): (typeof LOAD_SIZES)['phone'] | (typeof LOAD_SIZES)['full'] => (t === 'phone' ? LOAD_SIZES.phone : LOAD_SIZES.full);

const WEATHER_CHASE = { traffic: 90, props: 75, density: 0.22, reflections: 95 } as const;
const WEATHER_CHASE_LIGHT = { traffic: 78, props: 62, density: 0.15, reflections: 70 } as const;

/**
 * Only render ranges and precipitation change. Simulation counts, collision,
 * fog and wet grip remain independent of frame rate. The loop already smooths
 * frame time. Require sustained pressure and a longer recovery before restoring
 * distant detail so a single hitch or a borderline frame rate won't toggle it.
 */
export class PhoneWeatherBudget {
  private readonly budget = new MobileDetailBudget([WEATHER_CHASE, WEATHER_CHASE_LIGHT] as const);
  current: typeof WEATHER_CHASE | typeof WEATHER_CHASE_LIGHT | null = null;

  get stats() {
    return this.current ? this.budget.stats : null;
  }

  update(lowPhoneView: boolean, dt: number, emaMs: number) {
    if (!lowPhoneView) {
      if (this.current) this.budget.reset();
      return (this.current = null);
    }
    if (dt === 0) this.budget.pause();
    else this.budget.sample(dt * 1000, emaMs);
    return (this.current = this.budget.current);
  }
}

/** Plain crowns drawn past where trees are trees, on a map in relief (`island/mountainLand.ts`): one draw, ten triangles each on a phone's worth. */
export const FAR_CROWNS: Readonly<Record<QualityTier, number>> = { phone: 2400, low: 3600, medium: 7000, high: 11000, ultra: 16000 };

/** Can this tier's machine pay for looks that cost a little? */
const strong = (t: QualityTier): boolean => t === 'high' || t === 'ultra';

/** Job 484 trial switch (`?sunMap=4096`), strictly OFF by default (Ultra only). */
export const sunMap4096On = (search = typeof location === 'undefined' ? '' : location.search): boolean =>
  new URLSearchParams(search).get('sunMap') === '4096';

/**
 * Curbside's own sun shadow bias by map size (applied in Curbside so `GameSky`'s shared defaults stay unchanged).
 * Same 72 m half-span & 2..320 m depth range: doubling 2048 → 4096 halves texel width (7.03 cm → 3.52 cm),
 * so both bias and normalBias halve proportionally to preserve 0.64× texel acne margin without floating shadows.
 */
export const CURBSIDE_SUN_SHADOW_BIAS = {
  2048: { bias: -0.0005, normalBias: 0.045 },
  4096: { bias: -0.00025, normalBias: 0.0225 },
} as const;

export const sunShadowBiasOf = (size: number): { bias: number; normalBias: number } =>
  size >= 4096 ? CURBSIDE_SUN_SHADOW_BIAS[4096] : CURBSIDE_SUN_SHADOW_BIAS[2048];

/**
 * The sun's shadow map, texels a side, and how far ahead of the camera its box is moved, m: 40 of the 72 it reaches each
 * way (`GameSky.shadowAhead`). Every tier has shadows, loaded with or changed to.
 */
export const sunShadowOf = (t: QualityTier, sun4096 = sunMap4096On()): { size: number; ahead: number } =>
  strong(t) ? { size: t === 'ultra' && sun4096 ? 4096 : 2048, ahead: 40 } : { size: 1024, ahead: 0 };

/** How many times a street's pictures are read along a road seen at a low angle: the grain reaches further before it smears. */
export const streetFilterOf = (t: QualityTier, side: number): number => (strong(t) ? 8 : side === 512 ? 2 : 4);
