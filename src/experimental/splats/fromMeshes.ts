/**
 * Turns things made of triangles into splats: spots spread evenly over their surfaces, flat against them, each in the colour
 * the surface has there. For places that are half scanned and half built, and for test files that belong to nobody else.
 */
import * as THREE from 'three/webgpu';
import { emptyCloud, type SplatCloud } from './cloud';

export interface FromMeshesOptions {
  /** How many splats in all. */
  splats?: number;
  /**
   * Light that falls on a spot, in three's linear colours; it is baked in. Default: soft light from above.
   * Do not keep `at` and `normal`, they are used again.
   */
  light?: (at: THREE.Vector3, normal: THREE.Vector3, out: THREE.Color) => void;
  /** How far each spot reaches over to its neighbours: 1 just touches. */
  overlap?: number;
  seed?: number;
}

type Reader = (u: number, v: number, out: THREE.Color) => void;

/** Reads the colours of a picture, if this one can be read here (its pixels are plain bytes). */
function reader(map: THREE.Texture | null): Reader | null {
  const image = map?.image as { data?: ArrayLike<number>; width: number; height: number } | undefined;
  if (!map || !image?.data || map.type !== THREE.UnsignedByteType || image.data.length < image.width * image.height * 4) return null;
  const { data, width, height } = image as { data: ArrayLike<number>; width: number; height: number };
  return (u, v, out) => {
    const x = Math.floor((u - Math.floor(u)) * width) % width, y = Math.floor((v - Math.floor(v)) * height) % height, i = (y * width + x) * 4;
    out.setRGB(data[i] / 255, data[i + 1] / 255, data[i + 2] / 255, map.colorSpace === THREE.SRGBColorSpace ? THREE.SRGBColorSpace : THREE.LinearSRGBColorSpace);
  };
}

/** All visible meshes below `root`, as one cloud in the root's own space. Every copy of an instanced mesh counts. */
export function splatsFromMeshes(root: THREE.Object3D, options: FromMeshesOptions = {}): SplatCloud {
  const count = Math.max(1, Math.floor(options.splats ?? 50_000)), overlap = options.overlap ?? 1.25;
  const light = options.light ?? ((_at, normal, out) => { const l = 0.55 + 0.45 * normal.y; out.setRGB(l, l, l); });
  root.updateWorldMatrix(true, true);
  const home = new THREE.Matrix4().copy(root.matrixWorld).invert(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  interface Part { mesh: THREE.Mesh; matrix: THREE.Matrix4; sums: Float64Array; from: number }
  const parts: Part[] = [];
  let area = 0;
  const corner = (g: THREE.BufferGeometry, k: number): number => (g.index ? g.index.getX(k) : k);
  root.traverseVisible((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry.attributes.position) return;
    const g = mesh.geometry, triangles = Math.floor((g.index?.count ?? g.attributes.position.count) / 3), many = (mesh as unknown as THREE.InstancedMesh).isInstancedMesh ? (mesh as unknown as THREE.InstancedMesh).count : 1;
    for (let i = 0; i < many; i++) {
      const matrix = new THREE.Matrix4();
      if ((mesh as unknown as THREE.InstancedMesh).isInstancedMesh) (mesh as unknown as THREE.InstancedMesh).getMatrixAt(i, matrix);
      matrix.premultiply(mesh.matrixWorld).premultiply(home);
      const sums = new Float64Array(triangles), from = area;
      for (let t = 0; t < triangles; t++) {
        a.fromBufferAttribute(g.attributes.position, corner(g, t * 3)).applyMatrix4(matrix);
        b.fromBufferAttribute(g.attributes.position, corner(g, t * 3 + 1)).applyMatrix4(matrix);
        c.fromBufferAttribute(g.attributes.position, corner(g, t * 3 + 2)).applyMatrix4(matrix);
        const s = e1.subVectors(b, a).cross(e2.subVectors(c, a)).length() / 2;
        if (s > 0) area += s;
        sums[t] = area;
      }
      parts.push({ mesh, matrix, sums, from });
    }
  });
  if (!(area > 0)) return emptyCloud(0, 0);
  const cloud = emptyCloud(count, 0), wide = Math.sqrt(area / count) * 0.5 * overlap;
  const readers = new Map<THREE.Texture, Reader | null>(), n = new THREE.Vector3(), nn = new THREE.Vector3(), t = new THREE.Vector3(), basis = new THREE.Matrix4(), q = new THREE.Quaternion(), color = new THREE.Color(), more = new THREE.Color(), lit = new THREE.Color();
  let part = 0, seed = (options.seed ?? 1) >>> 0;
  const random = (): number => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < count; i++) {
    // Even steps through the area: big faces get many, and none is forgotten by chance.
    const want = ((i + random()) / count) * area;
    while (part < parts.length - 1 && !(want < (parts[part].sums[parts[part].sums.length - 1] ?? parts[part].from))) part++;
    const { mesh, matrix, sums } = parts[part], g = mesh.geometry;
    let lo = 0, hi = sums.length - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (sums[m] > want) hi = m;
      else lo = m + 1;
    }
    const k = [corner(g, lo * 3), corner(g, lo * 3 + 1), corner(g, lo * 3 + 2)];
    let u = random(), v = random();
    if (u + v > 1) { u = 1 - u; v = 1 - v; }
    const w = 1 - u - v, p = g.attributes.position;
    a.fromBufferAttribute(p, k[0]).applyMatrix4(matrix);
    b.fromBufferAttribute(p, k[1]).applyMatrix4(matrix);
    c.fromBufferAttribute(p, k[2]).applyMatrix4(matrix);
    n.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a)).normalize();
    t.copy(e1).normalize();
    a.multiplyScalar(w).addScaledVector(b, u).addScaledVector(c, v);
    cloud.position.set([a.x, a.y, a.z], i * 3);
    basis.makeBasis(t, e2.crossVectors(n, t), n);
    q.setFromRotationMatrix(basis);
    cloud.rotation.set([q.x, q.y, q.z, q.w], i * 4);
    cloud.scale.set([wide, wide, wide * 0.12], i * 3);
    const material = (Array.isArray(mesh.material) ? mesh.material[g.groups.find((x) => lo * 3 >= x.start && lo * 3 < x.start + x.count)?.materialIndex ?? 0] : mesh.material) as THREE.MeshStandardMaterial;
    color.copy(material?.color ?? color.set(1, 1, 1));
    const paint = g.attributes.color, uv = g.attributes.uv, map = material?.map ?? null;
    if (paint && material?.vertexColors) color.multiply(more.setRGB(paint.getX(k[0]) * w + paint.getX(k[1]) * u + paint.getX(k[2]) * v, paint.getY(k[0]) * w + paint.getY(k[1]) * u + paint.getY(k[2]) * v, paint.getZ(k[0]) * w + paint.getZ(k[1]) * u + paint.getZ(k[2]) * v));
    if (map && uv) {
      if (!readers.has(map)) readers.set(map, reader(map));
      const read = readers.get(map);
      if (read) {
        read(uv.getX(k[0]) * w + uv.getX(k[1]) * u + uv.getX(k[2]) * v, uv.getY(k[0]) * w + uv.getY(k[1]) * u + uv.getY(k[2]) * v, more);
        color.multiply(more);
      }
    }
    const normal = g.attributes.normal;
    if (normal) {
      // The bent normal, turned like the mesh; a stretched one is close enough for baked light.
      nn.set(normal.getX(k[0]) * w + normal.getX(k[1]) * u + normal.getX(k[2]) * v, normal.getY(k[0]) * w + normal.getY(k[1]) * u + normal.getY(k[2]) * v, normal.getZ(k[0]) * w + normal.getZ(k[1]) * u + normal.getZ(k[2]) * v).transformDirection(matrix);
      if (nn.dot(n) < 0) n.negate();
    } else nn.copy(n);
    light(a, nn, lit.setRGB(1, 1, 1));
    color.multiply(lit).convertLinearToSRGB();
    const byte = (x: number): number => Math.max(0, Math.min(255, Math.round(x * 255)));
    cloud.color.set([byte(color.r), byte(color.g), byte(color.b), Math.max(0, Math.min(255, Math.round((material?.transparent ? material.opacity : 1) * 250)))], i * 4);
  }
  return cloud;
}
