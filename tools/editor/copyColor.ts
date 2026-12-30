import * as T from 'three/webgpu';
import type { SceneNode, Surface } from '../../src/experimental/scene';

/** Bake fading toward dusty brown into the linear instance multiplier.
 * No custom shader or material variant per colour. */
export function copyColor(n: SceneNode) {
  const v = n.variation;
  if (!v) return new T.Color(0xffffff);
  return new T.Color(v.tint).lerp(new T.Color(0xc6ac89), v.wear * 0.8).multiplyScalar(v.brightness);
}

export function propFinish(n: SceneNode, s: Surface) {
  // A graph can read the original material colour itself.
  return s.shader
    ? { surface: s, color: copyColor(n) }
    : { surface: { ...s, color: '#ffffff' }, color: new T.Color(s.color).multiply(copyColor(n)) };
}

export type CopyPart = { matrix: T.Matrix4; color: T.Color };
export function paintInstances(mesh: T.InstancedMesh, parts: CopyPart[]) {
  mesh.count = parts.length;
  for (const [i, part] of parts.entries()) {
    mesh.setMatrixAt(i, part.matrix);
    mesh.setColorAt(i, part.color);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.boundingBox = mesh.boundingSphere = null;
}

/** Standalone and edited models keep their catalog materials immutable. */
const restores = new WeakMap<T.Object3D, () => void>();
export function tintObject(root: T.Object3D, n: SceneNode) {
  if (!n.variation || root.userData.standIn) return;
  const color = copyColor(n);
  const changed = new Map<T.Mesh, T.Material | T.Material[]>();
  const copies = new Map<T.Material, T.Material>();
  function tint(material: T.Material) {
    if (!('color' in material) || !(material.color instanceof T.Color)) return material;
    let next = copies.get(material);
    if (!next) {
      next = material.clone();
      (next as T.MeshStandardMaterial).color.multiply(color);
      copies.set(material, next);
    }
    return next;
  }
  root.traverse((o) => {
    if (o instanceof T.Mesh) {
      changed.set(o, o.material);
      o.material = Array.isArray(o.material) ? o.material.map(tint) : tint(o.material);
    }
  });
  restores.set(root, () => {
    for (const [mesh, original] of changed) mesh.material = original;
    for (const mat of copies.values()) mat.dispose();
  });
}
export function releaseTint(root: T.Object3D) {
  restores.get(root)?.();
  restores.delete(root);
}
