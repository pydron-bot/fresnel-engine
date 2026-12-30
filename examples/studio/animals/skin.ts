import { Color, Vector3 } from 'three/webgpu';
import {
  ANIMAL_COAT_PROFILES,
  buildAnimalMesh,
  evaluateAnimalGroom,
  type AnimalFeatureMesh,
  type AnimalGroomSample,
  type AnimalSkinMesh,
} from '../../../src/experimental/animals';
import { parameters, sizes, scaleOf, type Design } from './design';

// Cluster within each part separately. An eye must never collapse into the head
// and a hoof should keep its own joints even at a distance.
function reduce(m: AnimalFeatureMesh, cell: number) {
  if (!cell) return m;
  const bins = new Map<string, number>(),
    source: number[] = [],
    index: number[] = [],
    remap: number[] = [];
  const p = m.positions;
  for (let i = 0; i < p.length; i += 3) {
    const key =
      Math.round(p[i] / cell) + ',' + Math.round(p[i + 1] / cell) + ',' + Math.round(p[i + 2] / cell);
    let j = bins.get(key);
    if (j === undefined) {
      j = source.length;
      bins.set(key, j);
      source.push(i / 3);
    }
    remap.push(j);
  }
  for (let i = 0; i < m.indices.length; i += 3) {
    const a = remap[m.indices[i]],
      b = remap[m.indices[i + 1]],
      c = remap[m.indices[i + 2]];
    if (a !== b && b !== c && a !== c) index.push(a, b, c);
  }
  function copy<T extends Float32Array | Uint8Array>(arr: T, n: number) {
    const result = arr.slice(0, n * source.length);
    source.forEach((v, i) => result.set(arr.subarray(v * n, v * n + n), i * n));
    return result;
  }
  return {
    positions: copy(p, 3),
    normals: copy(m.normals, 3),
    indices: new Uint16Array(index),
    skinIndices: copy(m.skinIndices, 4),
    skinWeights: copy(m.skinWeights, 4),
  };
}

export function animalSkin(
  d: Design,
  mesh: AnimalSkinMesh = buildAnimalMesh(parameters(d), d.detail === 'Near' ? 'full' : 'low'),
) {
  const p = parameters(d),
    coat = ANIMAL_COAT_PROFILES[p.coat],
    limit = sizes[d.detail];
  const parts = [mesh, mesh.eyes, mesh.nose, mesh.hardParts, mesh.hairCurtain];
  const height = p.shoulderHeight,
    scale = scaleOf(d);
  let cell = 0;
  let pieces = parts;
  const count = () => pieces.reduce((total, m) => total + (m?.indices.length ?? 0), 0) / 3;
  while (count() > limit) {
    cell = cell ? cell * 1.13 : height * (d.detail === 'Far' ? 0.047 : 0.021);
    if (cell > height * 0.2) throw Error('Could not meet this triangle budget.');
    pieces = parts.map((m, i) => (m ? reduce(m, cell * [1, 0.18, 0.26, 0.42, 0.53][i]) : null));
  }
  const vertices = pieces.reduce((v, m) => v + (m?.positions.length ?? 0), 0) / 3;
  const positions = new Float32Array(vertices * 3),
    normals = new Float32Array(vertices * 3),
    colors = new Float32Array(vertices * 3),
    weights = new Float32Array(vertices * 4),
    joints = new Uint8Array(vertices * 4),
    indices = new Uint16Array(count() * 3);
  const base = new Color(d.color),
    accent = new Color(d.accent),
    cream = new Color(coat.light),
    color = new Color();
  const sample = {} as AnimalGroomSample;
  const q = new Vector3();
  let v = 0,
    ix = 0;
  pieces.forEach((m, part) => {
    if (!m) return;
    for (const i of m.indices) indices[ix++] = i + v;
    weights.set(m.skinWeights, 4 * v);
    joints.set(m.skinIndices, 4 * v);
    normals.set(m.normals, 3 * v);
    for (let i = 0; i < m.positions.length; i += 3, v++) {
      q.fromArray(m.positions, i);
      const { x, y, z } = q;
      q.multiplyScalar(scale).toArray(positions, 3 * v);
      if (part === 0) {
        evaluateAnimalGroom(
          x,
          y,
          z,
          m.normals[i],
          m.normals[i + 1],
          m.normals[i + 2],
          p,
          mesh.skeleton,
          sample,
        );
        const a = x / height,
          b = y / height,
          c = z / height;
        let mask = sample.dark;
        switch (d.pattern) {
          case 'Solid':
            mask = 0;
            break;
          case 'Socks':
            mask = b < 0.24 ? 1 : 0;
            break;
          case 'Saddle':
            mask = b > 0.76 + 0.6 * c * c && c < 0.39 ? 1 : 0;
            break;
          case 'Spots':
            mask = Math.sin(a * 21 + c * 7) + Math.cos(c * 26 + b * 6) + Math.sin(b * 23) > 1.27 ? 1 : 0;
            break;
          case 'Stripes':
            mask = Math.sin(c * 49 + 3 * Math.sin(b * 12) + a * 5) > 0.36 ? 1 : 0;
            break;
        }
        color
          .copy(base)
          .lerp(cream, d.pattern === 'Natural' ? sample.light : 0)
          .lerp(accent, mask);
        if (d.age === 'Senior' && z > mesh.skeleton.restPos[5].z) color.lerp(cream, 0.48);
      } else
        color.setHex(
          part === 1
            ? coat.eyeColor
            : part === 2
              ? coat.noseColor
              : part === 4
                ? coat.maneColor
                : y > height * 0.6
                  ? coat.antlerColor
                  : coat.hoofColor,
        );
      color.toArray(colors, v * 3);
    }
  });
  return { positions, normals, weights, joints, colors, indices, triangles: count() };
}
