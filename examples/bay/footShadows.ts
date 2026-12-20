import * as T from 'three/webgpu';
import type { HumanoidRig } from '../../src/assets/humanoid/rig';

/** Soft contacts on the flat pier and pavement, including the body during a fall.
 * All patches share one transparent draw. Update only 4 vertices per joint. */
export function footShadows(group: T.Group, rig: HumanoidRig) {
  const size = 32;
  const pixels = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const x = (((i % size) + 0.5) / size) * 2 - 1;
    const y = ((Math.floor(i / size) + 0.5) / size) * 2 - 1;
    pixels.set([255, 255, 255, Math.round(255 * Math.max(0, 1 - x * x - y * y) ** 2)], i * 4);
  }
  const map = new T.DataTexture(pixels, size, size);
  map.magFilter = map.minFilter = T.LinearFilter;
  map.needsUpdate = true;
  const b = rig.bones;
  const shoes = [b.footL, b.footR].map((foot) => {
    const shoe = foot.getObjectByName('BayAthlete_' + foot.name) as T.Mesh;
    return { foot, shoe, vertices: shoe.geometry.getAttribute('position') };
  });
  const body = [
    b.hips,
    b.spine,
    b.chest,
    b.head,
    b.upperArmL,
    b.upperArmR,
    b.lowerArmL,
    b.lowerArmR,
    b.handL,
    b.handR,
    b.shinL,
    b.shinR,
  ];
  const count = shoes.length + body.length;
  const positions = new T.BufferAttribute(new Float32Array(12 * count), 3).setUsage(T.DynamicDrawUsage);
  const colors = new T.BufferAttribute(new Float32Array(16 * count).fill(1), 4).setUsage(T.DynamicDrawUsage);
  const uv = new Float32Array(8 * count);
  const index: number[] = [];
  for (let i = 0; i < count; i++) {
    const j = 4 * i;
    uv.set([0, 0, 0, 1, 1, 1, 1, 0], 8 * i);
    index.push(j, j + 1, j + 2, j, j + 2, j + 3);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', positions);
  geometry.setAttribute('color', colors);
  geometry.setAttribute('uv', new T.BufferAttribute(uv, 2));
  geometry.setIndex(index);
  const material = new T.MeshBasicMaterial({
    map,
    vertexColors: true,
    color: 0x1f1020,
    transparent: true,
    depthWrite: false,
  });
  const mesh = new T.Mesh(geometry, material);
  mesh.name = 'Bay actor contact shadows';
  mesh.frustumCulled = false;
  group.add(mesh);
  const pos = new T.Vector3(),
    inverse = new T.Matrix4();
  let vertex = 0;
  function patch(rx: number, rz: number, alpha: number) {
    for (let j = 0; j < 4; j++) {
      positions.setXYZ(vertex, pos.x + (j < 2 ? -rx : rx), 0.003, pos.z + (j === 0 || j === 3 ? -rz : rz));
      colors.setW(vertex++, alpha);
    }
  }
  return {
    setVisible(visible: boolean) {
      mesh.visible = visible;
    },
    update() {
      group.updateWorldMatrix(true, true);
      inverse.copy(group.matrixWorld).invert();
      vertex = 0;
      for (const { foot, shoe, vertices } of shoes) {
        // The rig has separate toe links. Keep the one-piece shoe above the
        // surface without changing the skeleton or any physical measurement.
        const m = foot.matrixWorld.elements;
        let bottom = Infinity;
        for (let i = 0; i < vertices.count; i++) {
          bottom = Math.min(bottom, m[1] * vertices.getX(i) + m[5] * vertices.getY(i) + m[9] * vertices.getZ(i));
        }
        const height = bottom + m[13] - group.position.y;
        shoe.position.set(m[1], m[5], m[9]).multiplyScalar(T.MathUtils.clamp(-height, 0, 0.03));
        pos.set(0, -0.075, 0.06).applyMatrix4(foot.matrixWorld).applyMatrix4(inverse);
        patch(0.23, 0.36, 0.68 * (1 - T.MathUtils.smoothstep(height, 0, 0.24)));
      }
      for (const joint of body) {
        pos.setFromMatrixPosition(joint.matrixWorld).applyMatrix4(inverse);
        const torso = joint === b.hips || joint === b.spine || joint === b.chest;
        const height = T.MathUtils.clamp(pos.y, 0, 1.4);
        const radius = (torso ? 0.4 : 0.25) + height * 0.4;
        const alpha = (torso ? 0.46 : 0.5) * (1 - T.MathUtils.smoothstep(height, 0, torso ? 1.4 : 0.55));
        patch(radius, radius, alpha);
      }
      positions.needsUpdate = colors.needsUpdate = true;
    },
    dispose() {
      mesh.removeFromParent();
      geometry.dispose();
      material.dispose();
      map.dispose();
    },
  };
}
