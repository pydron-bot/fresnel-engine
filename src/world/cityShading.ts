/**
 * TSL shading features shared by the city builders (`CityBuilder`, `MapCityBuilder`, `PropInstancer`).
 *
 * Every feature is a `shaderfx` feature (`fx(material).add(...)`), so it stacks with other world features (cloud
 * shadows, wetness, debug views) instead of owning the material's slots. Ported 1:1 from the former GLSL
 * `onBeforeCompile` patches; constants are unchanged.
 */
import * as THREE from 'three/webgpu';
import {
  cameraPosition, cos, diffuseColor, float, instancedBufferAttribute, max, mix, normalize, positionWorld, pow, sin,
  smoothstep, uniform, vec3, vec4,
} from 'three/tsl';
import { fx } from '../webgpu/core/shaderfx';

/** TSL node graphs mix many node types; typed loosely, checked by building them on both backends. */
type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Live inputs of the city's wet-asphalt shading (TSL uniforms: set `.value`). */
export interface CityShadingUniforms {
  time: THREE.UniformNode<"float", number>;
  wetness: THREE.UniformNode<"float", number>;
  night: THREE.UniformNode<"float", number>;
}

/** Tuning of one wet-asphalt look (the two city builders use slightly different puddle fields). */
export interface WetAsphaltTuning {
  /** Puddle noise: `sin(x·a)·cos(z·b) + 0.45·sin(x·c + z·d)`. */
  noise: readonly [number, number, number, number];
  /** Puddle mask smoothstep edges (roughness / albedo). */
  puddle: readonly [number, number];
  /** Puddle mask smoothstep edges (neon reflection). */
  reflect: readonly [number, number];
  /** Roughness inside puddles. */
  roughness: number;
  /** Albedo darkening: `mix(1, dark, wetness·wetAll + puddle·wetPuddle)`. */
  dark: number;
  wetAll: number;
  wetPuddle: number;
  /** Fresnel exponent of the reflection. */
  fresnelPow: number;
  /** Neon reflection hue field: `mix(a, b, 0.5 + 0.5·sin(x·hx + z·hz))`. */
  neonA: readonly [number, number, number];
  neonB: readonly [number, number, number];
  hue: readonly [number, number];
  /** Reflection strength: `(base + fres·fresnel)·(dayFloor + nightGain·night)`. */
  base: number;
  fres: number;
  dayFloor: number;
  nightGain: number;
}

/** `MapCityBuilder` roads. */
export const MAP_ROAD_WET: WetAsphaltTuning = {
  noise: [0.14, 0.16, 0.31, 0.25],
  puddle: [0.42, 0.8],
  reflect: [0.44, 0.82],
  roughness: 0.055,
  dark: 0.56,
  wetAll: 0.45,
  wetPuddle: 0.55,
  fresnelPow: 3.4,
  neonA: [0.08, 0.28, 0.45],
  neonB: [0.38, 0.1, 0.36],
  hue: [0.07, 0.06],
  base: 0.04,
  fres: 0.4,
  dayFloor: 0.18,
  nightGain: 0.95,
};

/** `CityBuilder` ground plane. */
export const GRID_ROAD_WET: WetAsphaltTuning = {
  noise: [0.16, 0.19, 0.37, 0.29],
  puddle: [0.42, 0.82],
  reflect: [0.45, 0.84],
  roughness: 0.06,
  dark: 0.52,
  wetAll: 0,
  wetPuddle: 1,
  fresnelPow: 3.6,
  neonA: [0.06, 0.26, 0.42],
  neonB: [0.36, 0.08, 0.34],
  hue: [0.11, 0.08],
  base: 0.04,
  fres: 0.42,
  dayFloor: 0.25,
  nightGain: 0.95,
};

/** Create the shading uniforms (time 0, wetness, night). */
export function createCityShadingUniforms(wetness = 0.35, night = 0.5): CityShadingUniforms {
  return { time: uniform(0), wetness: uniform(wetness), night: uniform(night) };
}

/**
 * Wet asphalt: procedural puddle field (low roughness + darker albedo) and a fresnel-weighted neon street-light
 * reflection in the puddles that grows at night.
 */
export function addWetAsphalt(material: THREE.NodeMaterial, u: CityShadingUniforms, t: WetAsphaltTuning): void {
  const w = positionWorld;
  const pNoise = (): N => sin(w.x.mul(t.noise[0])).mul(cos(w.z.mul(t.noise[1]))).add(sin(w.x.mul(t.noise[2]).add(w.z.mul(t.noise[3]))).mul(0.45));
  const puddle = (): N => smoothstep(t.puddle[0], t.puddle[1], pNoise().mul(0.5).add(0.5)).mul(u.wetness);
  fx(material).add({
    id: 'city-wet-asphalt',
    slots: {
      roughness: (prev) => mix(prev, float(t.roughness), puddle()),
      color: (prev) => {
        const dark = mix(float(1), float(t.dark), u.wetness.mul(t.wetAll).add(puddle().mul(t.wetPuddle)));
        return vec4((prev as N).rgb.mul(dark), (prev as N).a);
      },
      emissive: (prev) => {
        const pN2 = smoothstep(t.reflect[0], t.reflect[1], pNoise().mul(0.5).add(0.5)).mul(u.wetness);
        const vDir = normalize(cameraPosition.sub(w));
        const fresR = pow(max(float(1).sub(max(vDir.y, 0)), 1e-6), t.fresnelPow);
        const neon = mix(vec3(...t.neonA), vec3(...t.neonB), sin(w.x.mul(t.hue[0]).add(w.z.mul(t.hue[1]))).mul(0.5).add(0.5));
        const k = fresR.mul(t.fres).add(t.base).mul(u.night.mul(t.nightGain).add(t.dayFloor));
        return (prev as N).add(neon.mul(pN2).mul(k));
      },
    },
  });
}

/** Facade ground occlusion: walls darken to 68 % at street level, fading out by 5.2 m. */
export function addGroundAo(material: THREE.NodeMaterial): void {
  fx(material).add({
    id: 'city-ground-ao',
    shape: '1',
    slots: {
      color: (prev) => {
        const ao = mix(float(0.68), float(1.0), smoothstep(0.0, 5.2, positionWorld.y));
        return vec4((prev as N).rgb.mul(ao), (prev as N).a);
      },
    },
  });
}

/** Emission tinted by the shaded base colour (per-instance colour included): neon glows in its true hue. */
export function addColourTintedEmissive(material: THREE.NodeMaterial): void {
  fx(material).add({
    id: 'city-tinted-emissive',
    slots: { emissive: (prev) => (prev as N).mul(diffuseColor.rgb) },
  });
}

/**
 * A camera-facing, size-attenuated point cloud (replacement for `THREE.Points` + `PointsMaterial`, whose points
 * are 1 px on WebGPU): ONE instanced `Sprite` draw whose per-sprite centre comes from `positions` (xyz per sprite).
 * Update `positions` in place and call `markPointSpritesDirty(sprite)`.
 */
export function createPointSprites(positions: Float32Array, params: THREE.PointsMaterialParameters): THREE.Sprite {
  const count = positions.length / 3;
  const attr = new THREE.InstancedBufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage);
  const material = new THREE.PointsNodeMaterial({ sizeAttenuation: true, ...params });
  material.positionNode = instancedBufferAttribute(attr);
  const sprite = new THREE.Sprite(material);
  sprite.count = count;
  sprite.frustumCulled = false;
  sprite.userData.pointPositions = attr;
  return sprite;
}

/** Upload a point-sprite cloud's edited positions. */
export function markPointSpritesDirty(sprite: THREE.Sprite): void {
  const attr = sprite.userData.pointPositions as THREE.InstancedBufferAttribute | undefined;
  if (attr) attr.needsUpdate = true;
}
