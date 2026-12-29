import { tintObject, releaseTint } from './copyColor';
import { applyCoats, releaseCoats } from './coats';
import * as T from 'three/webgpu';
import type { SceneNode, Surface } from '../../src/experimental/scene';
import { createStudioMaterial, disposeSurfaceMaterial } from './materials';
import type { ModelCatalog } from './models';
const cube = new T.BoxGeometry();
const bulb = new T.OctahedronGeometry(0.14);
const trunk = new T.CylinderGeometry(0.07, 0.13, 1, 8);
const branches = new T.ConeGeometry(0.65, 1.65, 10);
const rock = new T.DodecahedronGeometry(0.55);
// Shared geometry is owned by this module. Cell teardown disposes only instance buffers and materials.
const barkLocal = new T.Matrix4().makeTranslation(0, 0.5, 0);
const crownLocal = new T.Matrix4().makeTranslation(0, 1.43, 0);
const rockLocal = new T.Matrix4().makeScale(1.3, 0.7, 0.94).setPosition(0, 0.21, 0);
const barkSurface: Surface = { color: '#684338', metalness: 0, roughness: 1 };
export function propParts(n: SceneNode): { geometry: T.BufferGeometry; local: T.Matrix4; surface: Surface }[] {
  return n.prop === 'pine'
    ? [
        { geometry: trunk, local: barkLocal, surface: barkSurface },
        { geometry: branches, local: crownLocal, surface: n.surface },
      ]
    : [{ geometry: rock, local: rockLocal, surface: n.surface }];
}
// Stand-ins for a model that is still loading (grey) or missing or damaged (magenta). Shared and
// never disposed; the node keeps its model reference so nothing is lost.
const standIn = new T.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
const standInEdges = new T.EdgesGeometry(standIn);
const standInLook = {
  loading: [new T.MeshBasicMaterial({ color: 0x9aa7b5, transparent: true, opacity: 0.18, depthWrite: false }), new T.LineBasicMaterial({ color: 0x9aa7b5 })],
  failed: [new T.MeshBasicMaterial({ color: 0xff3fb4, transparent: true, opacity: 0.3, depthWrite: false }), new T.LineBasicMaterial({ color: 0xff3fb4 })],
} as const;
export function modelStandIn(state: 'loading' | 'failed') {
  const [fill, line] = standInLook[state];
  const g = new T.Group();
  g.add(new T.Mesh(standIn, fill), new T.LineSegments(standInEdges, line));
  g.userData.standIn = state;
  return g;
}
export function createObject(n: SceneNode, catalog: ModelCatalog, missing?: (id: string) => 'loading' | 'failed'): T.Object3D {
  const object = rawObject(n, catalog, missing);
  applyCoats(object,n.surface.coats);
  tintObject(object, n);
  return object;
}
function rawObject(n: SceneNode, catalog: ModelCatalog, missing?: (id: string) => 'loading' | 'failed'): T.Object3D {
  if (n.prop) {
    const g = new T.Group();
    for (const part of propParts(n)) {
      const child = new T.Mesh(part.geometry, createStudioMaterial(part.surface));
      child.applyMatrix4(part.local);
      g.add(child);
    }
    g.userData.prop = true;
    return g;
  }
  if (n.group) return new T.Group();
  if (n.model) return !missing || catalog.has(n.model) ? catalog.instance(n.model) : modelStandIn(missing(n.model));
  if (!n.light) return new T.Mesh(cube, createStudioMaterial(n.surface));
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
  if (obj.userData.sharedFinish) return;
  releaseTint(obj);
  releaseCoats(obj);
  if (obj instanceof T.Mesh) disposeSurfaceMaterial(obj.material);
  else if (obj.userData.prop) {
    for (const m of obj.children) disposeSurfaceMaterial((m as T.Mesh<T.BufferGeometry, T.Material>).material);
  } else if (obj.userData.handle) {
    obj.userData.handle.material.dispose();
    for (const child of obj.children) if (child instanceof T.Light) child.dispose();
  } else
    obj.traverse((child) => {
      if ((child as T.SkinnedMesh).isSkinnedMesh) (child as T.SkinnedMesh).skeleton.dispose();
    });
}
