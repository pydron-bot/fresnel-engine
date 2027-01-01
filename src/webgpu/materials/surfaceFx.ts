/**
 * TSL surface & optical shading helpers for game materials — the WebGPU/TSL replacements of the legacy GLSL chunks in
 * `src/render/webgl/surfaceGlsl.ts`:
 *
 * | GLSL chunk (legacy)      | TSL helper (here)                                                              |
 * | ------------------------ | ------------------------------------------------------------------------------ |
 * | `HEX_TILING_GLSL`        | {@link sampleHexTiled} (Heitz & Neyret 3-tap hex-tiling, from `terrain/surface`) |
 * | `SPECULAR_AA_GLSL`       | {@link specularAaRoughness} (Kaplanyan curvature widening, `applySpecularAa`)   |
 * | `METAMATERIAL_CAR_GLSL`  | {@link metamaterialPaintColor} (from Render Lab's `carShowcase`)                  |
 * | `RETROREFLECT_GLSL`      | {@link retroreflectEmissive} (from Render Lab's `carShowcase`)                    |
 * | `WET_PUDDLE_GLSL`        | {@link rainRippleSlope} (Lagarde rain ripples, from `water/ripples`)             |
 * | `SILHOUETTE_RIM_GLSL`    | {@link silhouetteRimFeature} (a `shaderfx` emissive feature)                     |
 *
 * Everything composes through `core/shaderfx` features (stackable, removable, clone-safe via `cloneFeatures`) instead
 * of `onBeforeCompile` string patches.
 */
import * as THREE from 'three/webgpu';
import { abs, clamp, dot, float, fwidth, length, max, mix, normalView, positionViewDirection, positionWorld, pow, smoothstep, uniform } from 'three/tsl';
import type { Feature } from '../core/shaderfx';
import { applySpecularAa } from '../terrain/surface';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

export { hexTileTaps, sampleHexTiled, type HexTileTap } from '../terrain/surface';
export { metamaterialPaintColor, retroreflectEmissive, type MetamaterialPaintOptions, type RetroreflectOptions } from './opticalEffects';
export { rainRippleSlope } from '../water/ripples';

/**
 * Kaplanyan (SIGGRAPH 2016) geometric-curvature specular anti-aliasing: widens `rough` by the screen-space variance of
 * the geometric world normal (0 extra textures). `mode`: 1 = Toksvig on `worldN`, 2 = Kaplanyan curvature (default),
 * 3 = both. Branchless (safe inside any slot).
 */
export function specularAaRoughness(rough: N, worldN: N, mode: N = float(2)): N {
  return applySpecularAa(rough, worldN, mode);
}

/** Uniform handles of a {@link silhouetteRimFeature} (change colour, strength and exponent live). */
export interface SilhouetteRim {
  readonly feature: Feature;
  readonly color: THREE.UniformNode<'color', THREE.Color>;
  readonly exponent: THREE.UniformNode<'float', number>;
  readonly strength: THREE.UniformNode<'float', number>;
}

/** Feature id used by {@link silhouetteRimFeature}. */
export const SILHOUETTE_RIM_ID = 'silhouette-rim';

/**
 * View-dependent Fresnel silhouette rim (`rimColor · (1 − N·V)^exponent · strength`) added to the emissive slot, for
 * night / combat figure-ground readability. Add it with `fx(material).add(rim.feature)`.
 */
export function silhouetteRimFeature(rimColor: THREE.ColorRepresentation, strength = 0.42, exponent = 3): SilhouetteRim {
  const color = uniform(new THREE.Color(rimColor));
  const uStrength = uniform(strength);
  const uExponent = uniform(exponent);
  const feature: Feature = {
    id: SILHOUETTE_RIM_ID,
    slots: {
      emissive: (prev) => {
        const ndv = clamp(dot(normalView, positionViewDirection), 0, 1);
        return prev.add(color.mul(pow(max(float(1).sub(ndv), 0.0001), uExponent)).mul(uStrength));
      },
    },
  };
  return {
    feature,
    color: color as unknown as SilhouetteRim['color'],
    strength: uStrength as unknown as SilhouetteRim['strength'],
    exponent: uExponent as unknown as SilhouetteRim['exponent'],
  };
}

/** Feature id used by {@link footprintSpecularAaFeature}. */
export const FOOTPRINT_SPEC_AA_ID = 'footprint-spec-aa';

/**
 * v6.6.2: specular anti-aliasing for detailed flat surfaces (window facades): a surface whose detail (window frames,
 * glossy panes, bumps) is finer than a pixel at this distance and angle gets rougher, so its highlights can't flicker
 * from pixel to pixel as the camera moves. The pixel's footprint on the surface, m (`fwidth(positionWorld)`), raises
 * the roughness toward `floor` between `from` and `to` m per pixel, and a grazing view (the facades along a street at
 * the screen's edges) by up to `grazing` more. Near and face-on, nothing changes.
 */
export function footprintSpecularAaFeature(o: { from?: number; to?: number; floor?: number; grazing?: number } = {}): Feature {
  const from = o.from ?? 0.025;
  const to = o.to ?? 0.2;
  const floorRough = o.floor ?? 0.6;
  const grazing = o.grazing ?? 0.35;
  return {
    id: FOOTPRINT_SPEC_AA_ID,
    shape: `${from},${to},${floorRough},${grazing}`,
    slots: {
      roughness: (prev) => {
        const footprint = length(fwidth(positionWorld));
        const far = smoothstep(from, to, footprint);
        const ndv = clamp(abs(dot(normalView, positionViewDirection)), 0, 1);
        const graze = pow(float(1).sub(ndv), 3).mul(grazing).mul(smoothstep(from * 0.5, to * 0.5, footprint));
        return clamp(max(prev as N, mix(prev as N, float(floorRough), far)).add(graze), 0, 1) as N;
      },
    },
  };
}
