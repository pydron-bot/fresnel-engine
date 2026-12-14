import type * as THREE from 'three/webgpu';
import { mrt, output, vec4 } from 'three/tsl';
/**
 * v6.6.2: a transparent effect material (smoke, glows, rain streaks …) writes no motion: in the scene pass's velocity
 * target it outputs zero at zero alpha, which its own (normal or additive) blending turns into "leave what is there".
 * Motion blur and TAA then move what is behind it with its own motion instead of smearing it with the quad's. Its
 * colour is untouched (and where no pass has a velocity target, the output is the plain colour).
 */
export function keepSceneVelocity(material: THREE.Material): void {
  (material as THREE.Material & { mrtNode: unknown }).mrtNode = mrt({ output, velocity: vec4(0, 0, 0, 0) });
}
