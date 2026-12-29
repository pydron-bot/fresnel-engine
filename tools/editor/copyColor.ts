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
