/**
 * Player-model helpers (`src/assets/humanoid/avatar.ts`) for a body cloned out of a humanoid GLB and drawn as plain
 * meshes (e.g. `CharacterActor.attachSkinnedModel`), not through a `CharacterBatch`:
 *  - {@link keepHumanoidLod}: drop the other level of detail's parts;
 *  - {@link mergeRigidParts}: fold the visible rigid parts into one skinned mesh per material (each vertex fully on
 *    its part's bone), so the player costs a draw per material (skin, hair, shirt, …) instead of one per part.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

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

/**
 * Merge every visible rigid mesh under `root` (parts parented to bones) into one `SkinnedMesh` per material name,
 * bound to those bones; hidden parts are dropped. Animation keeps working (the mixer moves the same bones). Returns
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
  for (const mesh of meshes) {
    if (!shownUnder(mesh, root)) continue;
    const bone = mesh.parent ?? root;
    let bi = bones.indexOf(bone);
    if (bi < 0) bi = bones.push(bone) - 1;
    const material = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.Material;
    const key = material.name || material.uuid;
    const geo = (mesh.geometry as THREE.BufferGeometry).clone();
    for (const name of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(name)) geo.deleteAttribute(name);
    geo.applyMatrix4(m.multiplyMatrices(invRoot, mesh.matrixWorld));
    if (!geo.getAttribute('normal')) geo.computeVertexNormals();
    const n = geo.getAttribute('position').count;
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(n * 4).map((_, i) => (i % 4 === 0 ? bi : 0)), 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Float32Array(n * 4).map((_, i) => (i % 4 === 0 ? 1 : 0)), 4));
    if (!groups.has(key)) groups.set(key, { material, mesh, geos: [] });
    groups.get(key)!.geos.push(geo);
  }
  for (const mesh of meshes) mesh.removeFromParent();
  const skeleton = new THREE.Skeleton(bones as THREE.Bone[]);
  const out: THREE.SkinnedMesh[] = [];
  for (const { material, mesh, geos } of groups.values()) {
    const withUv = geos.every((g) => g.getAttribute('uv'));
    if (!withUv) for (const g of geos) if (g.getAttribute('uv')) g.deleteAttribute('uv');
    const indexed = geos.every((g) => g.index);
    const merged = mergeGeometries(indexed ? geos : geos.map((g) => (g.index ? g.toNonIndexed() : g)));
    for (const g of geos) g.dispose();
    if (!merged) continue;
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
