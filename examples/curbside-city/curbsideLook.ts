/**
 * Curbside's look on the engine's output pass (6.8.0, look parity): the original's tone curve and grade
 * (`post.ts` GRADE: `agxGradeNode`), its per-hour exposure, its bloom per quality and its day → night ramp, and the
 * post settings that keep the chain from fighting the grade. Pure data and arithmetic (no three.js): main.ts applies it.
 *
 * What the original does, and so what this does:
 * - One grade everywhere: the shipped `look.json` is empty, so every slider sits at the code's 1; no map has its own
 *   grade or sky keys. Per hour only the exposure moves: the sky keys' `exposure` (1.0 day → 1.14 golden → 1.38 dusk
 *   and night, `timeOfDay.ts` KEYS, C¹ between keys) × the LOOK panel's OVERALL BRIGHTNESS (1) × `exposureBoost`:
 *   `(1 + flash) × (1 − 0.1 rain − 0.06 snow)` (fxDirector).
 * - Bloom only on its 'high' tier (desktops; phones' tiers have none and glow from additive halos): a soft threshold
 *   of `2.9 → 0.82` radiance from day to night and strength `0.28 → 0.62` (`PostEffects.setNight`), radius 1.15,
 *   knee 0.45, firefly cap 64, six levels.
 * - No other colour work after the scene: no night (Purkinje) shift, LUT, grade, local tone mapping, auto exposure,
 *   lens vignette, grain or fringes, white balance or working-space change; fog is three's linear `Fog` in the
 *   materials, from the sky keys (its colour, near and far), not a post fog. A CSS vignette sits over the view.
 */
import { DEFAULT_AGX_GRADE_TUNING, sampleSky, createSkyState, type AgxGradeTuning, type QualityTier, type SkyState } from '../../src/index';

/** The grade's sliders as Curbside ships them (`look.json` is `{}`: the code's values). */
export const CURBSIDE_GRADE_TUNING: Readonly<AgxGradeTuning> = DEFAULT_AGX_GRADE_TUNING;

/** The original's energy bloom (`post.ts` PostEffects: `new EnergyBloomPass(size, 0.42, 1.15, 0.9, 64, 6)`). */
export const CURBSIDE_BLOOM = { radius: 1.15, knee: 0.45, maxLuma: 64, levels: 6 } as const;

/**
 * Which of the engine's tiers bloom. The original blooms on its 'high' tier only (`QUALITY_TIERS.high.bloom`): the
 * desktop default; phones start on 'medium' and drop to 'low', neither with bloom. The engine's high and ultra are
 * desktops; medium (the iPad default), low and phone are not.
 */
export const CURBSIDE_BLOOM_TIERS: Readonly<Record<QualityTier, boolean>> = {
  phone: false,
  low: false,
  medium: false,
  high: true,
  ultra: true,
};

/**
 * The bloom's day → night ramp (`PostEffects.setNight`): by day the threshold sits above sunlit white paint (~2.5)
 * so only real glows bleed; at night it drops so windows, neon, lamps and headlights glow. `lookBloom`: DESKTOP BLOOM.
 */
export function curbsideBloomForNight(night: number, lookBloom = 1): { threshold: number; strength: number } {
  return {
    threshold: 2.9 + (0.82 - 2.9) * night,
    strength: (0.28 + 0.34 * night) * lookBloom,
  };
}

/** What changes the exposure besides the hour (fxDirector `exposureBoost`). */
export interface ExposureBoost {
  /** An explosion's flash (0 none; up to ~0.87 for a blast at the player's car), easing back over ~65 ms. */
  flash?: number;
  /** How hard it's raining / snowing, 0..1. */
  rain?: number;
  snow?: number;
  /** The LOOK panel's OVERALL BRIGHTNESS (1 as shipped). */
  look?: number;
}

/** The original's `exposureBoost`: `(1 + flash) × (1 − 0.1 rain − 0.06 snow)`. */
export function curbsideExposureBoost(b: ExposureBoost = {}): number {
  return (1 + (b.flash ?? 0)) * (1 - 0.1 * (b.rain ?? 0) - 0.06 * (b.snow ?? 0));
}

const scratchSky: SkyState = createSkyState();

/** The grade's exposure at `hour` (the sky keys' exposure × OVERALL BRIGHTNESS × the boost). */
export function curbsideGradeExposure(hour: number, b: ExposureBoost = {}): number {
  return sampleSky(hour, scratchSky).exposure * (b.look ?? 1) * curbsideExposureBoost(b);
}

/**
 * The grade for a map at an hour: the same sliders on every map (the original has no per-map look), the exposure by
 * the hour. `_map` is taken so callers state the map; a map with a look of its own would branch here.
 */
export function curbsideGradeFor(_map: string, hour: number, b: ExposureBoost = {}): AgxGradeTuning {
  return { ...CURBSIDE_GRADE_TUNING, exposure: curbsideGradeExposure(hour, b) };
}

/**
 * Post settings for Curbside on a tier: the original's bloom per quality, and every chain stage that would put its
 * own colour over the grade turned off (see the module comment). Applied as tier overrides (they survive tier switches).
 */
export function curbsideLookSettings(tier: QualityTier): Record<string, string | boolean | number> {
  return {
    bloom: CURBSIDE_BLOOM_TIERS[tier] ? 'energy-conserving' : 'off',
    nightLook: 'off',
    grade: 'off',
    localTonemap: 'off',
    autoExposure: false,
    toneSpace: 'Rec.709',
    whiteBalance: 6500,
    lens: false,
    fog: false,
    froxelFog: false,
    // 6.10.1: the original's sky draws its own clouds (`island/sky.ts`): no engine cloud layer over it.
    clouds: 'off',
    cloudShadows: false,
  };
}

/** The original's CSS vignette over the game view (`look.css` `.look-vignette`): free on the GPU. */
export const CURBSIDE_VIGNETTE_CSS = 'radial-gradient(ellipse 72% 78% at 50% 50%, transparent 58%, rgba(6, 8, 18, 0.34) 100%)';

/** A material with an environment intensity of its own (three's standard / physical node materials). */
interface EnvLit {
  envMap: unknown;
  envMapIntensity: number;
  isMeshStandardNodeMaterial?: boolean;
  isMeshStandardMaterial?: boolean;
  userData: Record<string, unknown>;
}

/**
 * The original lights its world (ground, buildings, props) with the sun, the sky fill and a faint ambient only: Lambert
 * materials, no environment light; only the cars' paint and glass reflect the sky. The engine's `GameSky` lights the
 * whole scene with its sky's environment, which fills the shade and washes out the noon look. This keeps the scene's
 * environment for the cars and turns it off on the world's standard materials under `root`: each takes the same
 * environment texture as its own map at intensity 0 (set before they first compile; a uniform afterwards). Idempotent.
 */
export function worldWithoutIbl(root: { traverse(fn: (o: { material?: unknown }) => void): void }, env: unknown): number {
  if (!env) return 0;
  let n = 0;
  root.traverse((o) => {
    const mats = o.material === undefined ? [] : Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats as EnvLit[]) {
      if (!m || (!m.isMeshStandardNodeMaterial && !m.isMeshStandardMaterial) || m.userData.keepIbl || m.userData.noWorldIbl) continue;
      m.envMap = env;
      m.envMapIntensity = 0;
      m.userData.noWorldIbl = true;
      n++;
    }
  });
  return n;
}

/** The original's faint ambient light (`SceneLighting`: `AmbientLight('#8090b0', 0.12)`). */
export const CURBSIDE_AMBIENT = { colour: 0x8090b0, intensity: 0.12 } as const;
