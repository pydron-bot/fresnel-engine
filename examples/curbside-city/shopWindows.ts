import * as T from 'three/webgpu';
import {
  attribute,
  cameraPosition,
  clamp,
  dot,
  float,
  mix,
  normalWorldGeometry,
  normalize,
  positionWorld,
  pow,
  smoothstep,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { powerAt } from '../../src/kits/urban/index';
import type { District } from './cityPlan';

// The bottom row is cafe / florist. The upper row is records / workshop.
const mixByDistrict = {
  downtown: [0, 2, 1, 0, 3],
  oldtown: [1, 0, 2, 0],
  residential: [1, 0, 1, 2],
  industrial: [3, 3, 0, 3],
  arts: [2, 1, 2, 0],
} satisfies Record<District, number[]>;

export function windowStyle(district: District, lot: number, side: number, bay: number) {
  const styles = mixByDistrict[district] ?? mixByDistrict.downtown;
  return styles[(lot * 7 + side * 3 + bay) % styles.length];
}

/** One draw for all shop windows. The pane is recessed behind the Blender frame.
 * The viewing ray shifts the room behind the fixed opening. A sky tint grows at grazing angles. */
export function shopWindows(atlas: T.Texture, capacity: number) {
  atlas.colorSpace = T.SRGBColorSpace;
  const pane = new T.PlaneGeometry(3.36, 1.89).translate(-0.68, 1.45, 0.145);
  const offsets = new T.InstancedBufferAttribute(new Float32Array(capacity * 2), 2);
  offsets.setUsage(T.DynamicDrawUsage);
  pane.setAttribute('roomOffset', offsets);
  const material = new T.MeshBasicNodeMaterial();
  const night = uniform(0);
  const n = normalWorldGeometry;
  const delta = cameraPosition.sub(positionWorld);
  const eye = normalize(delta);
  const angle = clamp(dot(n, eye), 0, 1);
  const lateral = dot(eye, vec3(n.z, 0, n.x.negate()));
  const local = uv().sub(0.5).mul(vec2(0.86, 0.66)).add(0.5);
  const projected = local.sub(vec2(lateral, eye.y).mul(vec2(0.095, 0.16)).div(angle.add(0.42)));
  const tile = clamp(projected, 0.025, 0.975).mul(0.5).add(attribute('roomOffset', 'vec2'));
  // With the power out at night the interior falls dark (only faint ambient sky bounce in the glass).
  const lit = mix(mix(float(0.55), float(0.008), night), float(1), powerAt(positionWorld.xz));
  const inside = texture(atlas, tile).rgb.mul(night.mul(0.62).add(0.85)).mul(lit);
  const tint = mix(vec3(0.23, 0.39, 0.51), vec3(0.055, 0.093, 0.19), night);
  const glare = pow(float(1).sub(angle), 3).mul(0.62).add(0.07);
  const fog = smoothstep(42, 72, delta.length());
  material.colorNode = vec4(mix(inside, tint, mix(glare, float(1), fog)), 1);
  return {
    pane,
    material,
    night,
    set(index: number, style: number) {
      offsets.setXY(index, (style & 1) * 0.5, (style >> 1) * 0.5);
    },
    flush() {
      offsets.needsUpdate = true;
    },
    dispose() {
      atlas.dispose();
    },
  };
}
