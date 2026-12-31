/**
 * Curbside's look on the engine's output pass: the tone curve and grade (`agxGradeNode`), the time of day that lights
 * the scene, its per-hour exposure, its bloom per tier and its day → night ramp, and the post settings that keep the
 * chain from fighting the grade. Pure data and arithmetic (no three.js): game.ts applies it.
 *
 * Until 0.99.3 all of it was Original Curbside's, number for number (the engine still ships those: `SKY_KEYS`, the
 * default grade). From 0.99.4 the game has a look of its own, over the same machinery:
 * - A stronger, warmer sun over a weaker, bluer fill, so shade reads as shade: `CURBSIDE_SKY_KEYS`. The hours, and so
 *   the sun's path, the lamps and the windows, are the original's.
 * - The sky lights the world as well as the cars (`worldSkylight`).
 * - Less pink in the mid-tones and more contrast: `CURBSIDE_GRADE_TUNING`.
 * - Exposure by the hour × `exposureBoost`: `(1 + flash) × (1 − 0.1 rain − 0.06 snow)`.
 * - Bloom on high and ultra only (phones glow from additive halos): a soft threshold of `4.3 → 1.05` radiance from day
 *   to night and strength `0.28 → 0.36`, radius 1.15, knee 0.45, firefly cap 64, six levels.
 * - No other colour work after the scene. Fog is three's linear `Fog` in the materials, from the sky keys.
 */
import { DEFAULT_AGX_GRADE_TUNING, sampleSky, createSkyState, SKY_KEYS, type AgxGradeTuning, type SkyKey, type QualityTier, type SkyState } from '../../src/index';

import { AmbientLightNode, HemisphereLightNode, type AmbientLight, type HemisphereLight, type Node, type NodeBuilder } from 'three/webgpu';
import { mix, normalWorld } from 'three/tsl';

/** The world and the blades among its surfaces share one sky. Car paint has its own reflections. */
export const CURBSIDE_SKYLIGHT = 0.086;

// Curbside already has a reflected sky. Since r188 a hemisphere and an ambient light also reflect
// in every surface. This adds a second sky, particularly visible at grazing angles on soaked asphalt.
// Keep the dynamic colours and intensities of both fills, with just their diffuse contribution.
type FillContext = { irradiance: Node<'vec3'> };
class SkyFillNode extends HemisphereLightNode {
  declare colorNode: Node<'vec3'>;

  override setup(builder: NodeBuilder) {
    const up = normalWorld.dot(this.lightDirectionNode as Node<'vec3'>).mul(0.5).add(0.5);
    const light = mix(this.groundColorNode as Node<'vec3'>, this.colorNode, up);
    (builder.context as FillContext).irradiance.addAssign(light);
    return null;
  }
}

class AmbientFillNode extends AmbientLightNode {
  declare colorNode: Node<'vec3'>;

  override setup(builder: NodeBuilder) {
    (builder.context as FillContext).irradiance.addAssign(this.colorNode);
    return null;
  }
}

/** Bind before first render. Scope the r188 light-node mapping to these two instances only. */
export function curbsideFill(hemi: HemisphereLight, ambient: AmbientLight): void {
  // LightsNode reads this field on the instance. Light.registerNode on the base classes
  // would also change every other game and Studio viewport on the page.
  Object.assign(hemi, { _lightNode: SkyFillNode });
  Object.assign(ambient, { _lightNode: AmbientFillNode });
}

/** The grade's sliders as Curbside ships them. */
export const CURBSIDE_GRADE_TUNING: Readonly<AgxGradeTuning> = {
  ...DEFAULT_AGX_GRADE_TUNING,
  // Keep road detail with the r188 sky. Individual looks retain their offsets.
  contrast: 1.151,
  saturation: 1.08,
  darkSaturation: 1.12,
  pinkMids: 0.2,
  roseHighlights: 0.45,
  violetShadows: 0.75,
};

/** 0xrrggbb as the sky keys hold it. */
export const rgb = (v: number): readonly [number, number, number] => [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];

/** What Curbside changes at each of the original's hours: the key light, the fill either side of it and the air. */
const RELIGHT: Readonly<Record<number, Partial<SkyKey>>> = {
  6.4: { exposure: 0.72, light: 2.3, lightColor: rgb(0xffa260), sky: rgb(0x8d9cd0), hemi: 0.72 },
  8: { exposure: 0.44, light: 3.7, lightColor: rgb(0xffdcae), sky: rgb(0x8fb4f0), ground: rgb(0x7a6146), hemi: 0.42, fog: rgb(0x9fbfe2), fogNear: 130, fogFar: 380 },
  12.5: { exposure: 0.42, light: 4.1, lightColor: rgb(0xffecd0), sky: rgb(0x8db6f8), ground: rgb(0x7d684c), hemi: 0.42, fog: rgb(0xa2c4ea), fogNear: 140, fogFar: 390 },
  16.5: { exposure: 0.44, light: 4.2, lightColor: rgb(0xffd9a6), sky: rgb(0x8cb0ee), ground: rgb(0x7f6446), hemi: 0.42, fog: rgb(0xaec0de), fogNear: 130, fogFar: 380 },
  18.2: { exposure: 0.52, light: 5.4, lightColor: rgb(0xffb066), sky: rgb(0x8f9ae2), ground: rgb(0x7c5a40), hemi: 0.72, fog: rgb(0xeca27c), fogNear: 100, fogFar: 310 },
  19: { exposure: 0.8, light: 4, lightColor: rgb(0xff8450), sky: rgb(0x8878cc), hemi: 0.82 },
};

/** The time of day that lights Curbside: the original's hours, relit. Night is the original's. */
export const CURBSIDE_SKY_KEYS: readonly SkyKey[] = SKY_KEYS.map((k) => ({ ...k, ...RELIGHT[k.h] }));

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
 * The bloom's day → night ramp (`PostEffects.setNight`): by day the threshold sits above sunlit white paint (~3.7)
 * so only real glows bleed; at night it drops so windows, neon, lamps and headlights glow. `lookBloom`: DESKTOP BLOOM.
 */
export function curbsideBloomForNight(night: number, lookBloom = 1): { threshold: number; strength: number } {
  return {
    threshold: 4.3 + (1.05 - 4.3) * night,
    strength: (0.28 + 0.08 * night) * lookBloom,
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
export function curbsideGradeExposure(hour: number, b: ExposureBoost = {}, keys = CURBSIDE_SKY_KEYS): number {
  return sampleSky(hour, scratchSky, keys).exposure * (b.look ?? 1) * curbsideExposureBoost(b);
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
    // The Ultra preset marches the sun through the air: a grey haze by day that nobody asked for here.
    volumetric: false,
    // Screen-space reflections cost a pre-pass target, a depth pyramid and a history. `game.ts` turns them on where the
    // wet streets are to mirror (Ultra on WebGPU), feeds their strength each frame (`pipeline.setSsr`) and has them
    // compiled with the rest (`curbsideRuntimeEffects`). Never feed a strength above 0 to a level that has them off:
    // it would compile them in play.
    ssr: false,
    // 6.10.1: the original's sky draws its own clouds (`island/sky.ts`): no engine cloud layer over it.
    clouds: 'off',
    cloudShadows: false,
    // On a wall the sun only grazes they find the wall itself and streak it; the ambient occlusion grounds things.
    contactShadows: false,
  };
}

/** Effects play fades in and out, compiled behind the loading screen (`GamePipeline.prewarm`). */
export const CURBSIDE_RUNTIME_EFFECTS: readonly 'motionBlur'[] = ['motionBlur'];

/** The same with the wet streets' reflections, on a level that has them. */
export function curbsideRuntimeEffects(ssrOn: boolean): readonly ('motionBlur' | 'ssr')[] {
  return ssrOn ? ['motionBlur', 'ssr'] : CURBSIDE_RUNTIME_EFFECTS;
}

/**
 * The neon's streaks close to the camera (`NeonReflectRenderer`): beside a big sign three to nine of them overlap right
 * behind the car, and at full strength and grain they looked like frost on the road.
 */
export const CURBSIDE_NEON_NEAR = { within: 20, keep: 0.35 };

/** The original's CSS vignette over the game view (`look.css` `.look-vignette`): free on the GPU. */
export const CURBSIDE_VIGNETTE_CSS = 'radial-gradient(ellipse 72% 78% at 50% 50%, transparent 58%, rgba(6, 8, 18, 0.34) 100%)';

/** A faint even light under everything, so no shade goes black. */
export const CURBSIDE_AMBIENT = { colour: 0x7088b8, intensity: 0.1 } as const;
