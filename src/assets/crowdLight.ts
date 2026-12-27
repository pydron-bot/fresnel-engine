/** What lights people besides the scene's lamps (`src/assets/crowdLight.ts`): a rim of sky by day and of lamps by night. */
import * as THREE from 'three/webgpu';
import { cameraPosition, clamp, dot, float, max, mix, normalize, positionWorld, pow, uniform } from 'three/tsl';

type N = any; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Lighting shared by every character batch (TSL uniforms: set `.value`). */
export const characterSharedUniforms = {
  uNight: uniform(0),
  uSkyTint: uniform(new THREE.Color('#bcd2ff')),
  uLampColor: uniform(new THREE.Color('#ffb866')),
};

export function crowdRim(worldNormal: N): N {
  const u = characterSharedUniforms;
  const crN = normalize(worldNormal);
  const crV = normalize(cameraPosition.sub(positionWorld));
  const rim = pow(max(float(1).sub(clamp(dot(crN, crV), 0, 1)), 1e-6), 2.8).mul(clamp(crN.y.mul(0.5).add(0.5), 0.25, 1.0));
  const rimCol = mix(u.uSkyTint.mul(0.14), mix(u.uSkyTint, u.uLampColor, 0.45).mul(0.28), u.uNight);
  return rimCol.mul(rim);
}
