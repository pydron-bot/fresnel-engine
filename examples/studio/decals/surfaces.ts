import * as T from 'three/webgpu';

// A town wall's shader needs no normals. The projector does, to reject the
// far face. Derive them once per edit and only over the active LOD. Never
// replace the live index or attach a new buffer to the rendered geometry.
export function surfaces(root: T.Object3D) {
  root.updateWorldMatrix(true, true);
  const targets: T.Mesh[] = [];
  root.traverseVisible((object) => {
    const mesh = object as T.Mesh;
    if (!mesh.isMesh || !mesh.geometry?.attributes.position || mesh.userData.isMover) return;
    const source = mesh.geometry;
    const { start, count } = source.drawRange;
    const { position, normal } = source.attributes;
    const end = Math.min(source.index?.count ?? position.count, start + count);
    if (end <= start) return;
    let geometry = source;
    if (!normal || start || end < (source.index?.count ?? position.count)) {
      geometry = new T.BufferGeometry();
      geometry.setAttribute('position', position);
      if (normal) geometry.setAttribute('normal', normal);
      if (source.index) {
        geometry.setIndex(new T.BufferAttribute(source.index.array.subarray(start, end), 1));
      } else if (start || end < position.count) {
        geometry.setIndex(new T.BufferAttribute(Uint32Array.from({ length: end - start }, (_, i) => i + start), 1));
      }
      if (!normal) {
        if (geometry.index) geometry = geometry.toNonIndexed();
        geometry.computeVertexNormals();
      }
    }
    // Give the clipper a flat, world-space list so a hidden descendant is
    // never selected or clipped a second time. These never go to the GPU.
    const instanced = mesh as T.InstancedMesh;
    let target: T.Mesh;
    if (instanced.isInstancedMesh) {
      const instances = new T.InstancedMesh(geometry, mesh.material, 0);
      instances.instanceMatrix = instanced.instanceMatrix;
      instances.count = instanced.count;
      target = instances;
    } else target = new T.Mesh(geometry, mesh.material);
    target.name = mesh.name;
    target.matrixAutoUpdate = false;
    target.matrix.copy(mesh.matrixWorld);
    targets.push(target);
  });
  return targets;
}
