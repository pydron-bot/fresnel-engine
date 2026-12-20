import * as T from 'three/webgpu';
import type { HumanoidRig } from '../../src/assets/humanoid/rig';

/** Soft contact under the soles on the two flat demonstration surfaces, even without shadow maps. */
export function footShadows(group: T.Group, rig: HumanoidRig) {
  const size = 32;
  const pixels = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const x = (((i % size) + 0.5) / size) * 2 - 1;
    const y = ((Math.floor(i / size) + 0.5) / size) * 2 - 1;
    pixels.set([255, 255, 255, Math.round(255 * Math.max(0, 1 - x * x - y * y) ** 2)], 4 * i);
  }
  const map = new T.DataTexture(pixels, size, size);
  map.magFilter = map.minFilter = T.LinearFilter;
  map.needsUpdate = true;
  const plane = new T.PlaneGeometry(0.42, 0.68).rotateX(-Math.PI / 2);
  const contacts = [rig.bones.footL, rig.bones.footR].map((foot) => {
    const material = new T.MeshBasicMaterial({ map, color: 0x200f1b, transparent: true, depthWrite: false });
    const shadow = new T.Mesh(plane, material);
    group.add(shadow);
    const shoe = foot.getObjectByName('BayAthlete_' + foot.name) as T.Mesh;
    return { foot, shadow, shoe, vertices: shoe.geometry.getAttribute('position') };
  });
  const pos = new T.Vector3();
  return {
    update() {
      for (const { foot, shadow, shoe, vertices } of contacts) {
        // The physical rig has separate toe links while the display shoe is rigid.
        // Fit its sole to the flat deck without changing the bones or physics contacts.
        foot.updateWorldMatrix(true, false);
        const m = foot.matrixWorld.elements;
        let bottom = Infinity;
        for (let i = 0; i < vertices.count; i++) {
          bottom = Math.min(bottom, m[1] * vertices.getX(i) + m[5] * vertices.getY(i) + m[9] * vertices.getZ(i));
        }
        const height = bottom + m[13] - group.position.y;
        shoe.position.set(m[1], m[5], m[9]).multiplyScalar(T.MathUtils.clamp(-height, 0, 0.03));
        pos.set(0, -0.075, 0.06);
        group.worldToLocal(foot.localToWorld(pos));
        shadow.position.set(pos.x, 0.003, pos.z);
        shadow.material.opacity = 0.54 * (1 - T.MathUtils.smoothstep(height, 0, 0.24));
      }
    },
    dispose() {
      for (const { shadow } of contacts) {
        shadow.removeFromParent();
        shadow.material.dispose();
      }
      plane.dispose();
      map.dispose();
    },
  };
}
