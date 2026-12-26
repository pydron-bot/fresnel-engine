import { Color, Matrix3, Matrix4, Mesh, Vector3, type BufferAttribute, type BufferGeometry, type Material, type Object3D } from 'three';
import type { MeshArrays } from './solid';

/**
 * What {@link breakModel} takes, from a geometry, or from an object with all the meshes in it as one: in the object's own
 * space, with their materials' colours (each triangle that of its own, where a mesh has several). Compressed and interleaved attributes are written out. Skins and morphs are not
 * applied.
 */
export function meshArrays(from: BufferGeometry | Object3D): MeshArrays {
  if ((from as BufferGeometry).isBufferGeometry) return written(from as BufferGeometry);
  const root = from as Object3D, parts: { arrays: MeshArrays; matrix: Matrix4; color: Color }[] = [];
  root.updateWorldMatrix(true, true);
  const back = new Matrix4().copy(root.matrixWorld).invert();
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    const arrays = written(mesh.geometry), matrix = new Matrix4().multiplyMatrices(back, mesh.matrixWorld), { groups } = mesh.geometry, several = Array.isArray(mesh.material);
    const add = (a: MeshArrays, material: (Material & { color?: Color }) | undefined): void => void parts.push({ arrays: a, matrix, color: material?.color ?? new Color(1, 1, 1) });
    if (!several || !groups.length) add(arrays, (several ? (mesh.material as unknown as Material[])[0] : mesh.material) as Material);
    // (Two materials may share a point, so each takes its own along.)
    else for (const { start, count, materialIndex } of groups) add(corners(arrays, start, count), (mesh.material as unknown as Material[])[materialIndex ?? 0]);
  });
  const count = parts.reduce((n, p) => n + p.arrays.position.length, 0) / 3, index: number[] = [];
  const position = new Float32Array(count * 3), normal = new Float32Array(count * 3), uv = new Float32Array(count * 2), color = new Float32Array(count * 3), v = new Vector3(), turn = new Matrix3();
  let first = 0;
  for (const { arrays: a, matrix, color: c } of parts) {
    const n = a.position.length / 3;
    turn.getNormalMatrix(matrix);
    for (let i = 0; i < n; i++) {
      v.fromArray(a.position as number[], i * 3).applyMatrix4(matrix).toArray(position, (first + i) * 3);
      if (a.normal) v.fromArray(a.normal as number[], i * 3).applyMatrix3(turn).normalize().toArray(normal, (first + i) * 3);
      for (let k = 0; k < 3; k++) color[(first + i) * 3 + k] = (a.color ? a.color[i * 3 + k] : 1) * c.toArray()[k];
      if (a.uv) uv.set([a.uv[i * 2], a.uv[i * 2 + 1]], (first + i) * 2);
    }
    // (Mirrored: the triangles run the other way round.)
    const at = a.index, m = at ? at.length : n, other = matrix.determinant() < 0;
    for (let i = 0; i + 2 < m; i += 3) for (const k of other ? [0, 2, 1] : [0, 1, 2]) index.push(first + (at ? at[i + k] : i + k));
    first += n;
  }
  return { position, normal: parts.every((p) => p.arrays.normal) ? normal : null, uv, color, index };
}

/** Some of the triangles, with points of their own. */
function corners(a: MeshArrays, start: number, count: number): MeshArrays {
  const all = a.index ? a.index.length : a.position.length / 3, n = Math.max(0, Math.min(count, all - start));
  const take = (from: ArrayLike<number> | null | undefined, wide: number): Float32Array | null => from ? Float32Array.from({ length: n * wide }, (_, i) => {
    const c = start + Math.floor(i / wide);
    return from[(a.index ? a.index[c] : c) * wide + (i % wide)];
  }) : null;
  return { position: take(a.position, 3)!, normal: take(a.normal, 3), uv: take(a.uv, 2), color: take(a.color, 3), index: null };
}

function written(g: BufferGeometry): MeshArrays {
  const read = (name: string, wide: number): Float32Array | null => {
    const a = g.getAttribute(name) as BufferAttribute | undefined;
    if (!a) return null;
    const out = new Float32Array(a.count * wide);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < wide; k++) out[i * wide + k] = a.getComponent(i, k);
    return out;
  };
  return { position: read('position', 3) ?? [], normal: read('normal', 3), uv: read('uv', 2), color: read('color', 3), index: g.index?.array ?? null };
}
