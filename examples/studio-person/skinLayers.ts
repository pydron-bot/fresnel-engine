import * as T from 'three/webgpu';
import { attribute, clamp, dot, float, mix, normalMap, pow, texture, uv, vec2, vec3 } from 'three/tsl';
import { relief } from './relief';

// Work in linear light. Divide out the broad lighting estimated from two
// prefiltered levels. The fine-to-coarse ratio keeps pores and beard hairs.
// Each projection gets its own estimate before blending at the temple.
export function diffuseSkin(map: T.Texture, neck = false) {
  const project = (coord: T.Node<'vec2'>) => {
    const raw = texture(map, coord).rgb;
    const wide = texture(map, coord).level(float(4.8)).rgb;
    const medium = texture(map, coord).level(float(3.1)).rgb;
    const illumination = dot(mix(wide, medium, 0.42), vec3(0.2126, 0.7152, 0.0722));
    const factor = clamp(pow(float(0.112).div(illumination.max(0.018)), 0.91), 0.48, 1.86);
    return raw.mul(factor).min(1);
  };
  if (neck) return project(uv());
  const side = attribute('portraitSide', 'vec3');
  return mix(project(uv()), project(side.xy), side.z);
}

export function facialRelief() {
  const side = attribute('portraitSide', 'vec3');
  const map = relief('face').normalMap;
  const samples = mix(texture(map, uv()), texture(map, side.xy), side.z);
  return { shade: samples.a, normal: normalMap(samples.rgb, vec2(0.78, 0.78)) };
}
