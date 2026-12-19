import * as T from 'three/webgpu';
import type { SceneNode } from '../../src/experimental/scene';
import type { ModelCatalog } from './models';
const cube = new T.BoxGeometry();
const bulb = new T.OctahedronGeometry(0.14);
const trunk = new T.CylinderGeometry(0.07, 0.13, 1, 8);
const branches = new T.ConeGeometry(0.65, 1.65, 10);
const rock = new T.DodecahedronGeometry(0.55);
export function createObject(n: SceneNode, catalog: ModelCatalog): T.Object3D {
  if (n.prop) {
    const g = new T.Group();
    if (n.prop === 'pine') {
      const bark = new T.Mesh(trunk, new T.MeshStandardMaterial({ color: 0x684338 }));
      bark.position.y = 0.5;
      const crown = new T.Mesh(branches, new T.MeshStandardMaterial(n.surface));
      crown.position.y = 1.43;
      g.add(bark, crown);
    } else {
      const stone = new T.Mesh(rock, new T.MeshStandardMaterial(n.surface));
      stone.scale.set(1.3, 0.7, 0.94);
      stone.position.y = 0.21;
      g.add(stone);
    }
    g.userData.prop = true;
    return g;
  }
  if (n.group) return new T.Group();
  if (n.model) return catalog.instance(n.model);
  if (!n.light) return new T.Mesh(cube, new T.MeshStandardMaterial(n.surface));
  const { kind, color, intensity } = n.light;
  const obj = new T.Group();
  const lamp =
    kind === 'point'
      ? new T.PointLight(color, intensity)
      : kind === 'spot'
        ? new T.SpotLight(color, intensity)
        : new T.DirectionalLight(color, intensity);
  if ('target' in lamp) {
    lamp.target.position.set(0, -1, 0);
    obj.add(lamp.target);
  }
  const handle = new T.Mesh(bulb, new T.MeshBasicMaterial({ color }));
  obj.add(lamp, handle);
  obj.userData.handle = handle;
  return obj;
}
export function releaseObject(obj: T.Object3D) {
  if (obj instanceof T.Mesh) obj.material.dispose();
  else if (obj.userData.prop) {
    for (const m of obj.children) (m as T.Mesh<T.BufferGeometry, T.Material>).material.dispose();
  } else if (obj.userData.handle) {
    obj.userData.handle.material.dispose();
    for (const child of obj.children) if (child instanceof T.Light) child.dispose();
  } else
    obj.traverse((child) => {
      if ((child as T.SkinnedMesh).isSkinnedMesh) (child as T.SkinnedMesh).skeleton.dispose();
    });
}
