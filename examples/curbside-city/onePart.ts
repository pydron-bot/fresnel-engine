/**
 * The small models made of many plain-coloured parts (weapons, crates) as one mesh each: a crate was up to ten draws,
 * a gun seven, for a hundred triangles. Every part keeps its colour and roughness, now per vertex, so all the models
 * of a set share one material.
 */
import * as THREE from 'three/webgpu';
import { attribute, materialRoughness } from 'three/tsl';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { declareTwinShape } from '../../src/webgpu/core/twinShape';
import { NO_CUT, setShadowCut } from '../../src/webgpu/core/shadowCut';

const KEPT = ['position', 'normal', 'uv'];

/** One material for models merged by {@link onePart}, over the parts' shared textures. */
export function onePartMaterial(name: string, params: THREE.MeshStandardNodeMaterialParameters): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({ ...params, vertexColors: true, roughness: 1 });
  mat.name = name;
  mat.roughnessNode = materialRoughness.mul(attribute<'float'>('partRoughness', 'float'));
  declareTwinShape(mat, 'one-part-gunmetal');
  setShadowCut(mat, NO_CUT);
  return mat;
}

/**
 * `model`'s meshes merged into one of `material`, in the model's own space (its root transform left out). Null when
 * there is nothing to merge or a part has no normals or texture coordinates.
 */
export function onePart(model: THREE.Object3D, material: THREE.Material): THREE.Mesh | null {
  model.updateMatrixWorld(true);
  const inverse = model.matrixWorld.clone().invert();
  const toModel = new THREE.Matrix4();
  const parts: THREE.BufferGeometry[] = [];
  let complete = true;
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !complete) return;
    if (!KEPT.every((name) => mesh.geometry.hasAttribute(name))) {
      complete = false;
      return;
    }
    const src = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
    const g = new THREE.BufferGeometry();
    for (const name of KEPT) g.setAttribute(name, src.getAttribute(name).clone());
    if (src !== mesh.geometry) src.dispose();
    g.applyMatrix4(toModel.multiplyMatrices(inverse, mesh.matrixWorld));
    const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
    const n = g.getAttribute('position').count;
    const colour = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) mat.color.toArray(colour, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(colour, 3));
    g.setAttribute('partRoughness', new THREE.BufferAttribute(new Float32Array(n).fill(mat.roughness), 1));
    parts.push(g);
  });
  const merged = complete && parts.length > 0 ? mergeGeometries(parts, false) : null;
  for (const g of parts) g.dispose();
  if (!merged) return null;
  merged.computeBoundingSphere();
  const mesh = new THREE.Mesh(merged, material);
  mesh.name = model.name;
  return mesh;
}
