import * as T from 'three/webgpu';
import type { SceneNode } from '../../src/experimental/scene';
import type { ModelCatalog } from './models';
const cube = new T.BoxGeometry();
const bulb = new T.OctahedronGeometry(0.14);
export function createObject(n: SceneNode, catalog: ModelCatalog): T.Object3D {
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
  else if (obj.userData.handle) {
    obj.userData.handle.material.dispose();
    for (const child of obj.children) if (child instanceof T.Light) child.dispose();
  } else
    obj.traverse((child) => {
      if ((child as T.SkinnedMesh).isSkinnedMesh) (child as T.SkinnedMesh).skeleton.dispose();
    });
}
