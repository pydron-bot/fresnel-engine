/**
 * Player-model helpers (`src/assets/humanoid/avatar.ts`) for a body cloned out of a humanoid GLB and drawn as plain
 * meshes (e.g. `CharacterActor.attachSkinnedModel`), not through a `CharacterBatch`:
 *  - {@link keepHumanoidLod}: drop the other level of detail's parts;
 *  - {@link mergeRigidParts}: fold the visible parts into one skinned mesh per material (each vertex on its part's
 *    bone, blended toward the second one its `HUMANOID_BLEND` names), so the player costs a draw per material (skin, hair, shirt, …) instead of one per part.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HUMANOID_BLEND } from './body';
import { HUMANOID_BONES } from './rig';

/** Remove the meshes tagged for another level of detail (`userData.lod`); untagged meshes stay. */
export function keepHumanoidLod(root: THREE.Object3D, lod: 0 | 1 = 0): number {
  const drop: THREE.Object3D[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && typeof o.userData?.lod === 'number' && o.userData.lod !== lod) drop.push(o);
  });
  for (const o of drop) o.removeFromParent();
  return drop.length;
}

function shownUnder(o: THREE.Object3D, root: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p && p !== root; p = p.parent) if (!p.visible) return false;
  return true;
}

/** The geometry's vertex colours as three floats (white where it has none), so parts merge whatever they store. */
function plainColor(geo: THREE.BufferGeometry): THREE.BufferAttribute {
  const from = geo.getAttribute('color');
  const n = geo.getAttribute('position').count;
  const out = new Float32Array(n * 3).fill(1);
  if (from) for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) out[i * 3 + c] = from.getComponent(i, c);
  return new THREE.BufferAttribute(out, 3);
}

/**
 * Merge every visible mesh under `root` (parts parented to bones, at rest) into one `SkinnedMesh` per material name,
 * bound to those bones, keeping their baked shade as vertex colours; hidden parts are dropped. Animation keeps working (the mixer moves the same bones). Returns
 * the new meshes (children of `root`).
 */
export function mergeRigidParts(root: THREE.Object3D): THREE.SkinnedMesh[] {
  root.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && !(m as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(m);
  });
  const invRoot = root.matrixWorld.clone().invert();
  const bones: THREE.Object3D[] = [];
  const groups = new Map<string, { material: THREE.Material; mesh: THREE.Mesh; geos: THREE.BufferGeometry[] }>();
  const m = new THREE.Matrix4();
  const boneAt = (bone: THREE.Object3D): number => {
    const i = bones.indexOf(bone);
    return i >= 0 ? i : bones.push(bone) - 1;
  };
  for (const mesh of meshes) {
    if (!shownUnder(mesh, root)) continue;
    const bone = mesh.parent ?? root;
    const bi = boneAt(bone);
    const material = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.Material;
    const key = material.name || material.uuid;
    const geo = (mesh.geometry as THREE.BufferGeometry).clone();
    for (const name of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(name)) geo.deleteAttribute(name);
    geo.applyMatrix4(m.multiplyMatrices(invRoot, mesh.matrixWorld));
    if (!geo.getAttribute('normal')) geo.computeVertexNormals();
    const n = geo.getAttribute('position').count;
    const index = new Uint16Array(n * 4);
    const weight = new Float32Array(n * 4);
    const blend = mesh.geometry.getAttribute(HUMANOID_BLEND);
    for (let i = 0; i < n; i++) {
      const other = blend && blend.getY(i) > 0 ? root.getObjectByName(HUMANOID_BONES[blend.getX(i)]) : undefined;
      index[i * 4] = bi;
      weight[i * 4] = other ? 1 - blend.getY(i) : 1;
      if (!other) continue;
      index[i * 4 + 1] = boneAt(other);
      weight[i * 4 + 1] = blend.getY(i);
    }
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(index, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weight, 4));
    if (!groups.has(key)) groups.set(key, { material, mesh, geos: [] });
    groups.get(key)!.geos.push(geo);
  }
  for (const mesh of meshes) mesh.removeFromParent();
  const skeleton = new THREE.Skeleton(bones as THREE.Bone[]);
  const out: THREE.SkinnedMesh[] = [];
  for (const { material, mesh, geos } of groups.values()) {
    const withUv = geos.every((g) => g.getAttribute('uv'));
    if (!withUv) for (const g of geos) if (g.getAttribute('uv')) g.deleteAttribute('uv');
    const shaded = geos.some((g) => g.getAttribute('color'));
    if (shaded) for (const g of geos) g.setAttribute('color', plainColor(g));
    const indexed = geos.every((g) => g.index);
    const merged = mergeGeometries(indexed ? geos : geos.map((g) => (g.index ? g.toNonIndexed() : g)));
    for (const g of geos) g.dispose();
    if (!merged) continue;
    if (shaded && !material.vertexColors) {
      material.vertexColors = true;
      material.needsUpdate = true;
    }
    const sm = new THREE.SkinnedMesh(merged, material);
    sm.name = material.name || mesh.name;
    sm.castShadow = mesh.castShadow;
    sm.receiveShadow = mesh.receiveShadow;
    sm.frustumCulled = false;
    root.add(sm);
    sm.updateMatrixWorld(true);
    sm.bind(skeleton);
    out.push(sm);
  }
  return out;
}
