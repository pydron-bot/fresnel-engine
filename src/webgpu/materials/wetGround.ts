import { type Node, Vector3 } from 'three/webgpu';
import {
  cameraPosition,
  cameraViewMatrix,
  clamp,
  dot,
  float,
  length,
  max,
  mix,
  normalWorld,
  normalize,
  positionWorld,
  pow,
  reflect,
  smoothstep,
  uniform,
  vec3,
  vec4,
} from 'three/tsl';
import { type Feature, fxNoise } from '../core/shaderfx';
import { rainRippleSlope } from '../water/ripples';
import { patchyWetnessNode } from '../../world/puddles';

/**
 * Porous ground with a thin rain film and sky glints. Attach via fx(material).add(ground.feature).
 * Uses world metres and Y up. Lamp positions are fixed at construction. Supply up to four
 * visible emitters for highlights without a reflection pass. The sky is an analytic approximation.
 * Set `patchy: true` to drive colour, roughness, normal flattening, sky sheen, and lamp reflections
 * from a single local drying value (tire tracks first -> open road -> shade -> gutters -> puddles last).
 */
export function wetGround(options: {
  lamps?: readonly Vector3[];
  ripples?: 0 | 1 | 2;
  /** Enable patchy drying/wetting driven by one shared local wetness per point. */
  patchy?: boolean;
  /** Optional 0..1 tire-track node (dries first, wets last) when `patchy` is enabled. */
  tire?: Node<'float'>;
  /** Optional 0..1 shade node (dries after open road) when `patchy` is enabled. */
  shade?: Node<'float'>;
  /** Optional 0..1 gutter node (dries after shade) when `patchy` is enabled. */
  gutter?: Node<'float'>;
} = {}) {
  const lamps = options.lamps ?? [];
  if (lamps.length > 4) throw new RangeError('Expected at most four lamps');
  const wet = uniform(0),
    time = uniform(0),
    day = uniform(1);
  const view = cameraPosition.sub(positionWorld);
  const v = normalize(view);
  const p = positionWorld.xz;
  const field = fxNoise(p.mul(0.53))
    .mul(0.6)
    .add(fxNoise(p.mul(2.3).add(17)).mul(0.4));
  const mask = smoothstep(0.55, 0.95, normalWorld.y);
  const rawPool = smoothstep(0.61, 0.78, field.add(wet.mul(0.43))).mul(mask);
  const localWet = options.patchy
    ? patchyWetnessNode(wet, {
        tire: options.tire,
        shade: options.shade,
        gutter: options.gutter,
        puddle: rawPool,
        noise: field,
      })
    : wet;
  const pool = rawPool.mul(localWet);
  const film = localWet.mul(0.28).mul(mask).add(pool.mul(0.72));
  const slope =
    options.ripples === 0
      ? null
      : rainRippleSlope(p, time, localWet, length(view), options.ripples === 1 ? 10 : 20, options.ripples);
  const surface = slope ? normalize(vec3(slope.x, 1, slope.y)) : vec3(0, 1, 0);
  const reflection = reflect(v.negate(), surface);
  const fresnel = pow(float(1).sub(clamp(dot(v, surface), 0, 1)), 5)
    .mul(0.96)
    .add(0.04);
  const horizon = mix(vec3(0.55, 0.27, 0.17), vec3(1.4, 1.65, 1.9), day);
  const zenith = mix(vec3(0.06, 0.105, 0.21), vec3(0.28, 0.62, 1.0), day);
  const sky = mix(horizon, zenith, smoothstep(0, 0.62, reflection.y));
  let glow: Node<'float'> = float(0);
  for (const lamp of lamps) {
    const toLamp = vec3(lamp.x, lamp.y, lamp.z).sub(positionWorld);
    const alignment = max(0, dot(normalize(toLamp), reflection));
    const attenuation = float(1).div(dot(toLamp, toLamp).mul(0.025).add(1));
    glow = glow.add(pow(alignment, 160).mul(attenuation));
  }
  const highlights = vec3(4.5, 1.75, 0.44).mul(glow).mul(float(1).sub(day));
  const feature: Feature = {
    id: 'wet-ground',
    slots: {
      color: (prev) => vec4(prev.rgb.mul(float(1).sub(film.mul(0.62))), prev.a),
      roughness: (prev) => mix(prev, 0.105, film),
      normal: (prev) => normalize(mix(prev, cameraViewMatrix.mul(vec4(surface, 0)).xyz, pool)),
      emissive: (prev) => prev.add(sky.mul(fresnel).add(highlights).mul(film)),
    },
  };
  return {
    feature,
    /** Single local wetness node (0..1) shared by colour, roughness, normals, ripples, sky sheen, and lamp highlights. */
    localWet,
    update(seconds: number, rain: number, daylight: number) {
      time.value = seconds;
      wet.value = Math.min(1, Math.max(0, rain));
      day.value = Math.min(1, Math.max(0, daylight));
    },
  };
}
