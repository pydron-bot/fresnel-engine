import * as T from 'three/webgpu';
import { attribute, max, smoothstep, uniform } from 'three/tsl';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CollisionWorld } from '../../src/index';
import { CURBSIDE_GAME_VERSION, curbsideAssetUrl } from './curbsideRelease';

export const cranes = [[-91, -61], [-24, -61], [67, -61], [93, 61], [-57, 61]] as const;
export const stacks = [-1, 1].flatMap(side => [-196, -107, -80, -44, 25, 49, 76, 188, 204].map(
  (x, i) => ({ x, z: (i % 2 ? 74 : 71) * side, count: 1 + (i + side + 3) % 3 }),
));

// Fixed landmarks are tied to the published quay outlines, like district signs.
export function buildHarbor(parent: T.Group, collision?: CollisionWorld) {
  const group = new T.Group();
  group.name = 'port-sterling';
  const night = uniform(0);
  const steel = new T.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.78 });
  const paint = attribute('color', 'vec3');
  steel.emissiveNode = paint.mul(smoothstep(0.74, 0.99, max(paint.r, paint.g, paint.b))).mul(night).mul(0.42);
  const resources = new Set<{ dispose(): void }>([steel]);
  const keys: string[] = [];
  const matrix = new T.Object3D();
  let hooks: T.InstancedMesh | undefined;
  let disposed = false;
  function solid(x: number, z: number, w: number, d: number, h: number) {
    const key = 'quay-' + keys.length;
    collision?.addBoxCenter(key, x, z, w, d, 'solid', h);
    keys.push(key);
  }
  function update(t: number, dark: number) {
    night.value = dark;
    if (!hooks) return;
    for (const [i, [x, z]] of cranes.entries()) {
      const phase = t * 0.19 + i * 2;
      const reach = 11 + 9 * Math.sin(phase);
      matrix.position.set(x, 11.2 - 3 * Math.cos(phase) ** 8, z - Math.sign(z) * reach);
      matrix.updateMatrix();
      hooks.setMatrixAt(i, matrix.matrix);
    }
    hooks.instanceMatrix.needsUpdate = true;
  }
  function clear() {
    group.removeFromParent();
    for (const key of keys.splice(0)) collision?.remove(key);
    for (const resource of resources) resource.dispose();
    resources.clear();
  }
  const ready = new GLTFLoader().loadAsync(curbsideAssetUrl('curbside/harbor.glb') + '?v=' + CURBSIDE_GAME_VERSION)
    .then(({ scene }) => {
      const models = new Map<string, T.BufferGeometry>();
      scene.traverse(obj => {
        if (!(obj as T.Mesh).isMesh) return;
        const mesh = obj as T.Mesh;
        for (const material of [mesh.material].flat()) material.dispose();
        resources.add(mesh.geometry);
        models.set(mesh.name, mesh.geometry);
      });
      if (disposed) return clear();
      const parts: T.BufferGeometry[] = [];
      function place(name: string, x: number, y: number, z: number, rotate = false) {
        const geo = models.get(name)!.clone();
        if (rotate) geo.rotateY(Math.PI);
        parts.push(geo.translate(x, y, z));
      }
      for (const [x, z] of cranes) {
        place('Gantry', x, 0, z, z > 0);
        for (const dx of [-5, 5]) for (const dz of [-5, 5]) solid(x + dx, z + dz, 2, 3, 19);
      }
      for (const [i, {x, z, count}] of stacks.entries()) {
        for (let k = 0; k < count; k++) place('Box' + (i * 3 + k) % 5, x, 2.74 * k, z);
        solid(x, z, 12.1, 2.65, 2.74 * count);
      }
      for (const z of [-21, 21]) place('Tower', -140, 0, z);
      place('Freighter', 0, -0.4, -27);
      const quay = mergeGeometries(parts);
      for (const geo of parts) geo.dispose();
      resources.add(quay);
      group.add(new T.Mesh(quay, steel));
      hooks = new T.InstancedMesh(models.get('Spreader')!, steel, cranes.length);
      hooks.frustumCulled = false;
      resources.add(hooks);
      group.add(hooks);
      update(0, 0);
      parent.add(group);
    }).catch(error => {
      clear();
      console.warn('Port Sterling dock kit unavailable', error);
    });
  return { ready, update, dispose() { disposed = true; clear(); } };
}
