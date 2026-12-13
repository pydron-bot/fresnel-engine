/**
 * TSL surface & optical shading helpers for game materials — the WebGPU/TSL replacements of the legacy GLSL chunks in
 * `src/render/webgl/surfaceGlsl.ts`:
 *
 * | GLSL chunk (legacy)      | TSL helper (here)                                                              |
 * | ------------------------ | ------------------------------------------------------------------------------ |
 * | `HEX_TILING_GLSL`        | {@link sampleHexTiled} (Heitz & Neyret 3-tap hex-tiling, from `terrain/surface`) |
 * | `SPECULAR_AA_GLSL`       | {@link specularAaRoughness} (Kaplanyan curvature widening, `applySpecularAa`)   |
 * | `METAMATERIAL_CAR_GLSL`  | {@link metamaterialPaintColor} (from `materials/carShowcase`)                    |
 * | `RETROREFLECT_GLSL`      | {@link retroreflectEmissive} (from `materials/carShowcase`)                      |
 * | `WET_PUDDLE_GLSL`        | {@link rainRippleSlope} (Lagarde rain ripples, from `water/ripples`)             |
 * | `SILHOUETTE_RIM_GLSL`    | {@link silhouetteRimFeature} (a `shaderfx` emissive feature)                     |
 *
 * Everything composes through `core/shaderfx` features (stackable, removable, clone-safe via `cloneFeatures`) instead
 * of `onBeforeCompile` string patches.
 */
import * as THREE from 'three/webgpu';
import { clamp, dot, float, max, normalView, positionViewDirection, pow, uniform } from 'three/tsl';
import type { Feature } from '../core/shaderfx';
import { applySpecularAa } from '../terrain/surface';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export { hexTileTaps, sampleHexTiled, type HexTileTap } from '../terrain/surface';
export { metamaterialPaintColor, retroreflectEmissive, type MetamaterialPaintOptions, type RetroreflectOptions } from './carShowcase';
export { rainRippleSlope } from '../water/ripples';

/**
 * Kaplanyan (SIGGRAPH 2016) geometric-curvature specular anti-aliasing: widens `rough` by the screen-space variance of
 * the geometric world normal (0 extra textures). `mode`: 1 = Toksvig on `worldN`, 2 = Kaplanyan curvature (default),
 * 3 = both. Branchless (safe inside any slot).
 */
export function specularAaRoughness(rough: N, worldN: N, mode: N = float(2)): N {
  return applySpecularAa(rough, worldN, mode);
}

/** Uniform handles of a {@link silhouetteRimFeature} (change colour / strength live). */
export interface SilhouetteRim {
  readonly feature: Feature;
  readonly color: THREE.UniformNode<'color', THREE.Color>;
  readonly strength: THREE.UniformNode<'float', number>;
}

/** Feature id used by {@link silhouetteRimFeature}. */
export const SILHOUETTE_RIM_ID = 'silhouette-rim';

/**
 * View-dependent Fresnel silhouette rim (`rimColor · (1 − N·V)³ · strength`) added to the emissive slot, for
 * night / combat figure-ground readability. Add it with `fx(material).add(rim.feature)`.
 */
export function silhouetteRimFeature(rimColor: THREE.ColorRepresentation, strength = 0.42): SilhouetteRim {
  const color = uniform(new THREE.Color(rimColor));
  const uStrength = uniform(strength);
  const feature: Feature = {
    id: SILHOUETTE_RIM_ID,
    slots: {
      emissive: (prev) => {
        const ndv = clamp(dot(normalView, positionViewDirection), 0, 1);
        return prev.add(color.mul(pow(max(float(1).sub(ndv), 0.0001), 3.0)).mul(uStrength));
      },
    },
  };
  return { feature, color: color as unknown as SilhouetteRim['color'], strength: uStrength as unknown as SilhouetteRim['strength'] };
}
