import * as T from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
export type Detail = 'Near' | 'Phone' | 'Middle' | 'Far';
export const quality = (detail: Detail) => ({ Near: 1, Phone: 0.56, Middle: 0.4, Far: 0.18 })[detail];
export type Model = { root: T.Group; update: (time: number, open: boolean) => void; dispose?: () => void };
export type Point = [number, number, number];
export const vec = (p: Point) => new T.Vector3(...p);
export function paint(color: number, roughness = 0.52, metalness = 0) {
  return new T.MeshStandardMaterial({ color, roughness, metalness, side: T.DoubleSide });
}
export function put(node: T.Object3D, geometry: T.BufferGeometry, mat: T.Material, p: Point = [0, 0, 0]) {
  const mesh = new T.Mesh(geometry, mat);
  mesh.position.set(...p);
  node.add(mesh);
  return mesh;
}
export function block(node: T.Object3D, mat: T.Material, at: Point, size: Point, radius = 0) {
  return put(node, radius ? new RoundedBoxGeometry(...size, 1, radius) : new T.BoxGeometry(...size), mat, at);
}
export function pipe(node: T.Object3D, m: T.Material, r: number, points: Point[], n = 12, sides = 6) {
  return put(node, new T.TubeGeometry(new T.CatmullRomCurve3(points.map(vec)), n, r, sides), m);
}
export function sheet(
  node: T.Object3D,
  mat: T.Material,
  n: number,
  m: number,
  at: (u: number, v: number, i: number, j: number) => Point,
) {
  const p: number[] = [],
    uv: number[] = [],
    ix: number[] = [];
  for (let j = 0; j <= m; j++)
    for (let i = 0; i <= n; i++) {
      p.push(...at(i / n, j / m, i, j));
      uv.push(i / n, j / m);
      const a = j * (n + 1) + i;
      if (i && j) ix.push(a - n - 2, a - n - 1, a - 1, a - 1, a - n - 1, a);
    }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(p, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setIndex(ix);
  g.computeVertexNormals();
  return put(node, g, mat);
}
// Keep each moving hinge or wheel independent. Merge rigid siblings only.
export function batch(root: T.Group) {
  const batches = new Map<T.Material, T.BufferGeometry[]>();
  for (const child of [...root.children]) {
    if (child instanceof T.Group) {
      batch(child);
      continue;
    }
    if (!(child instanceof T.Mesh)) continue;
    child.updateMatrix();
    const g = child.geometry.index ? child.geometry.toNonIndexed() : child.geometry;
    g.applyMatrix4(child.matrix);
    if (!batches.has(child.material)) batches.set(child.material, []);
    batches.get(child.material)!.push(g);
    root.remove(child);
  }
  for (const [mat, parts] of batches) {
    const g = mergeGeometries(parts);
    if (!g) throw new Error('Incompatible surfaces');
    put(root, g, mat);
    for (const part of parts) part.dispose();
  }
}
