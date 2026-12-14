/**
 * Curbside's per-tier sizes (v6.6.2): what `applyLoadSizes` in main.ts gives each quality tier, at load and on every
 * tier switch (both ways), and the phone tier's draw distances for low views.
 */
import type { QualityTier } from '../../src/index';

/** The phone tier's draw distance for traffic in low views, m (a car is a few pixels there on a phone). */
export const PHONE_DRAW_DISTANCE = 100;
/** The phone tier's street-prop radius in low views, m (top-down keeps its 105 m). */
export const PHONE_PROP_DISTANCE = 85;
/** The phone tier's draw distance for the pickups (multi-part crates, ~1 m across, 5–9 draws each), m. */
export const PHONE_PICKUP_DISTANCE = 60;

/**
 * The load-sized pools (traffic, crowd, weather, blast effects) are built for the biggest tier and sized to the
 * current one (before 6.6.2 they were sized once, at load: High → Phone kept High's 122 cars). Phone: the sizes a
 * phone-tier load always had (48 + 14 cars, 72 people, about a third of the rain and snow, half the blast effects);
 * every other tier: the full ones.
 */
export const LOAD_SIZES = {
  phone: { moving: 48, parked: 14, crowd: 72, weather: 0.32, fx: 0.5 },
  full: { moving: 96, parked: 26, crowd: 120, weather: 1, fx: 1 },
} as const;

/** The sizes for tier `t`. */
export const loadSizesOf = (t: QualityTier): (typeof LOAD_SIZES)['phone'] | (typeof LOAD_SIZES)['full'] => (t === 'phone' ? LOAD_SIZES.phone : LOAD_SIZES.full);
