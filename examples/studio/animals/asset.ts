import { Matrix4 } from 'three/webgpu';
import {
  ANIMAL_BONE,
  ANIMAL_BONE_PARENTS as parents,
  type AnimalSkinMesh,
} from '../../../src/experimental/animals';
import { packGlb } from '../modelGlb';
import type { Design } from './design';
import { animalSkin } from './skin';
import { animalClips } from './clips';

export function animalGlb(d: Design, source?: AnimalSkinMesh) {
  const skin = animalSkin(d, source),
    { bind, clips } = animalClips(d);
  const parts: Uint8Array[] = [],
    bufferViews: { buffer: number; byteOffset: number; byteLength: number }[] = [],
    accessors: object[] = [];
  let size = 0;
  function add(array: Float32Array | Uint8Array | Uint16Array, n: number, bounds = false) {
    const view = parts.length;
    parts.push(new Uint8Array(array.buffer, array.byteOffset, array.byteLength));
    bufferViews.push({ buffer: 0, byteOffset: size, byteLength: array.byteLength });
    size = (size + array.byteLength + 3) & ~3;
    const accessor = {
      bufferView: view,
      componentType: array instanceof Float32Array ? 5126 : array instanceof Uint16Array ? 5123 : 5121,
      count: array.length / n,
      type: n === 16 ? 'MAT4' : n === 1 ? 'SCALAR' : 'VEC' + n,
    };
    if (bounds) {
      const min = Array(n).fill(Infinity),
        max = Array(n).fill(-Infinity);
      array.forEach((v, i) => {
        min[i % n] = Math.min(min[i % n], v);
        max[i % n] = Math.max(max[i % n], v);
      });
      Object.assign(accessor, { min, max });
    }
    return accessors.push(accessor) - 1;
  }
  const inverse = new Float32Array(16 * bind.length);
  const nodes: object[] = bind.map((v, i) => {
    new Matrix4()
      .makeTranslation(v)
      .invert()
      .toArray(inverse, 16 * i);
    const children = parents.flatMap((p, k) => (p === i ? [k] : []));
    const translation = (i ? v.clone().sub(bind[parents[i]]) : v).toArray();
    return { name: Object.keys(ANIMAL_BONE)[i], translation, ...(children.length ? { children } : {}) };
  });
  const skins = [{ inverseBindMatrices: add(inverse, 16), joints: bind.map((_, i) => i), skeleton: 0 }];
  const mesh = nodes.push({ name: d.breed, mesh: 0, skin: 0 }) - 1;
  const attributes = {
    POSITION: add(skin.positions, 3, true),
    NORMAL: add(skin.normals, 3),
    JOINTS_0: add(skin.joints, 4),
    WEIGHTS_0: add(skin.weights, 4),
    COLOR_0: add(skin.colors, 3),
  };
  const meshes = [{ primitives: [{ attributes, indices: add(skin.indices, 1), material: 0 }] }];
  const materials = [
    { doubleSided: true, pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.81 } },
  ];
  const animations = clips
    .sort((a, b) => Number(b.name === d.motion) - Number(a.name === d.motion))
    .map(({ name, time, tracks }) => {
      const input = add(time, 1, true),
        samplers: object[] = [],
        channels: object[] = [];
      tracks.forEach(({ position, rotation }, node) => {
        for (const path of ['translation', 'rotation']) {
          const output = path === 'translation' ? add(position, 3) : add(rotation, 4);
          channels.push({ sampler: samplers.length, target: { node, path } });
          samplers.push({ input, output });
        }
      });
      return { name, samplers, channels };
    });
  const asset = {
    version: '2.0',
    generator: 'Fresnel Animals',
    extras: { fresnelAnimal: { ...d, version: 1 } },
  };
  const bytes = packGlb(
    {
      asset,
      scene: 0,
      scenes: [{ nodes: [0, mesh] }],
      nodes,
      meshes,
      materials,
      skins,
      animations,
      buffers: [{ byteLength: size }],
      bufferViews,
      accessors,
    },
    parts,
    bufferViews,
    size,
  );
  return { bytes, triangles: skin.triangles };
}
