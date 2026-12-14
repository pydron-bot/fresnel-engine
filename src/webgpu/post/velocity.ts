import * as THREE from 'three/webgpu';
import { vec4, velocity } from 'three/tsl';

/**
 * v6.6.2: a transparent effect material (smoke, glows, rain streaks …) writes no motion: in the scene pass's velocity
 * target (`sceneVelocityOutput`) it outputs zero at zero alpha, which its own (normal or additive) blending turns into
 * "leave what is there". Motion blur and TAA then move what is behind it with its own motion instead of smearing it
 * with the quad's. Its colour is untouched, and passes without a velocity target are not affected.
 */
export function keepSceneVelocity(material: THREE.Material): void {
  material.userData.keepSceneVelocity = true;
}

/** The scene pass's velocity output for the material being built: its motion, or nothing for `keepSceneVelocity`. */
class SceneVelocityNode extends THREE.Node {
  constructor() {
    super('vec4');
  }

  setup(builder: THREE.NodeBuilder): THREE.Node {
    const keep = (builder.material as THREE.Material | null)?.userData?.keepSceneVelocity === true;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return keep ? vec4(0, 0, 0, 0) : vec4(velocity as any, 0, 1);
  }
}

/** The velocity MRT output (with the target's blend mode set to the material's: see `keepSceneVelocity`). */
export function sceneVelocityOutput(): THREE.Node {
  return new SceneVelocityNode();
}
