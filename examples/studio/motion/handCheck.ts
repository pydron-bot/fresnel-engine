import { Box3, Ray, SkinnedMesh, Vector3 } from 'three';

const tolerance = 0.015;
const directions = [new Vector3(1, 0, 0), new Vector3(0, 0, 1), new Vector3(-1, 0, 0)];
type Face = { a: Vector3; b: Vector3; c: Vector3; box: Box3 };

// Same 15 mm, two-of-three ray test as scripts/clip-check.mjs. Use the actual
// posed meshes, including the second joint's share at the seams.
function inside(p: Vector3, bounds: Box3, faces: Face[], ray: Ray, hit: Vector3) {
  if (!bounds.containsPoint(p)) return false;
  let votes = 0;
  for (const axis of directions) {
    ray.set(p, axis);
    let n = 0,
      nearest = Infinity;
    for (const { a, b, c, box } of faces) {
      if (p.y < box.min.y || p.y > box.max.y) continue;
      if (axis.z ? p.x < box.min.x || p.x > box.max.x : p.z < box.min.z || p.z > box.max.z) continue;
      if (!ray.intersectTriangle(a, b, c, false, hit)) continue;
      const d = hit.distanceTo(p);
      if (d > 1e-5) {
        n++;
        nearest = Math.min(nearest, d);
      }
    }
    if (n % 2) {
      if (nearest <= tolerance) return false;
      votes++;
    }
  }
  return votes >= 2;
}

export function handCheck(meshes: SkinnedMesh[]) {
  const hands: { side: string; p: Vector3 }[] = [];
  const vertices: { mesh: SkinnedMesh; index: number; p: Vector3 }[] = [];
  const garments: { faces: Face[]; bounds: Box3 }[] = [];
  const ray = new Ray(),
    hit = new Vector3();
  for (const mesh of meshes) {
    const slot = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material).userData.slot;
    if (!['skin', 'shirt', 'pants'].includes(slot)) continue;
    const g = mesh.geometry,
      owners = g.getAttribute('skinIndex');
    const owner = (i: number) => mesh.skeleton.bones[owners.getX(i)].name;
    const map = new Map<number, Vector3>();
    function vertex(index: number) {
      let p = map.get(index);
      if (!p) {
        p = new Vector3();
        vertices.push({ mesh, index, p });
        map.set(index, p);
      }
      return p;
    }
    if (slot === 'skin') {
      for (let i = 0; i < owners.count; i++) {
        const name = owner(i);
        if (name === 'handL' || name === 'handR')
          hands.push({ side: name === 'handL' ? 'Left' : 'Right', p: vertex(i) });
      }
      continue;
    }
    const faces: Face[] = [];
    const torso = (i: number) => ['hips', 'spine', 'chest'].includes(owner(i));
    const count = g.index?.count ?? owners.count;
    for (let j = 0; j < count; j += 3) {
      const idx = [j, j + 1, j + 2].map((k) => g.index?.getX(k) ?? k);
      if (slot === 'shirt' && !idx.some(torso)) continue;
      faces.push({ a: vertex(idx[0]), b: vertex(idx[1]), c: vertex(idx[2]), box: new Box3() });
    }
    if (faces.length) garments.push({ faces, bounds: new Box3() });
  }
  return () => {
    for (const { mesh, index, p } of vertices) mesh.getVertexPosition(index, p).applyMatrix4(mesh.matrixWorld);
    for (const { faces, bounds } of garments) {
      bounds.makeEmpty();
      for (const { a, b, c, box } of faces) {
        box.makeEmpty().expandByPoint(a).expandByPoint(b).expandByPoint(c);
        bounds.union(box);
      }
      bounds.expandByScalar(-tolerance);
    }
    return hands.filter(({ p }) => garments.some(({ faces, bounds }) => inside(p, bounds, faces, ray, hit)));
  };
}
