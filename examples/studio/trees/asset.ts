import { parseGlb } from '../../../src/experimental/glb';
import type { SceneNode } from '../../../src/experimental/scene';
import { DesignedTree, type TreeRecipe } from '../../../src/experimental/trees/grow';
import { treeMaps } from '../../../src/experimental/trees/grove';
import { trunkCollider } from './trunks';

interface Saved {
  version: number;
  /** The generator that grew the mesh in this file. */
  generation: number;
  recipe: TreeRecipe;
  /** The box that stands for its trunk. Null while it has none, like a young palm. */
  trunk: NonNullable<SceneNode['collider']> | null;
}
/** Ordinary glTF for any editor. The authoring parameters travel with the model. */
export function savedTree(bytes: ArrayBuffer): (Omit<Saved, 'version'> & { current: boolean }) | undefined {
  const { asset } = parseGlb(bytes).doc as { asset?: { extras?: { fresnelTree?: Saved } } };
  const data = asset?.extras?.fresnelTree;
  if (data?.version !== 1) return;
  const { generation, trunk } = data;
  const sound = ({ size, offset }: NonNullable<Saved['trunk']>) =>
    size?.length === 3 &&
    offset?.length === 3 &&
    [...size, ...offset].every(Number.isFinite) &&
    size.every((v) => v > 0);
  if (!Number.isInteger(generation) || trunk === undefined || (trunk && !sound(trunk)))
    throw Error('This tree file is damaged.');
  const recipe = DesignedTree.recipe(data.recipe);
  return {
    recipe,
    generation,
    trunk: trunk && { size: [...trunk.size], offset: [...trunk.offset] },
    current: DesignedTree.compatible(generation, recipe),
  };
}
export const readTree = (bytes: ArrayBuffer) => savedTree(bytes)?.recipe;

/** The same recipe in the shape that this generator gives it, at the detail it was saved with. */
export async function growAgain(bytes: ArrayBuffer) {
  const recipe = readTree(bytes);
  if (!recipe) throw Error('No editable tree recipe in this model.');
  const { accessors } = parseGlb(bytes).doc as { accessors: { count: number }[] };
  const high = accessors[4].count / 3 > recipe.phoneNear;
  const tree = DesignedTree.build(recipe, high ? 'high' : 'phone'),
    maps = treeMaps(high);
  try {
    return await treeGlb(tree, maps);
  } finally {
    tree.dispose();
    maps.dispose();
  }
}

export async function treeGlb(tree: DesignedTree, maps: ReturnType<typeof treeMaps>) {
  const { shape } = tree,
    g = tree.lod[0],
    {
      wood: { image: bark },
      leaves: { image: leaf },
    } = maps.get(shape);
  // One draw per model, with edge padding. Bake the season-independent summer art once.
  const side = leaf.width,
    canvas = document.createElement('canvas');
  canvas.width = side * 2;
  canvas.height = side;
  const ctx = canvas.getContext('2d')!;
  for (const [i, map] of [bark, leaf].entries()) {
    const image = ctx.createImageData(map.width, map.height);
    image.data.set(map.data!);
    ctx.putImageData(image, i * side, 0);
  }
  const png = new Uint8Array(
    await (
      await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(Error('Could not pack foliage.')))),
      )
    ).arrayBuffer(),
  );
  const layers = g.attributes.aFoliage,
    uv = new Float32Array(layers.count * 2);
  for (let i = 0; i < layers.count; i++) {
    const mask = layers.getX(i),
      v = g.attributes.uv.getY(i);
    uv[i * 2] = mask * 0.5 + 0.01 + g.attributes.uv.getX(i) * 0.48;
    uv[i * 2 + 1] = 0.01 + (0.98 * v) / (mask ? 1 : 5);
  }
  const parts: Uint8Array[] = [],
    views: { buffer: number; byteOffset: number; byteLength: number }[] = [];
  let size = 0;
  function view(bytes: ArrayBufferView) {
    parts.push(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    views.push({ buffer: 0, byteOffset: size, byteLength: bytes.byteLength });
    size = (size + bytes.byteLength + 3) & ~3;
    return parts.length - 1;
  }
  const floats = (data: ArrayBufferView, n: number) => ({
    bufferView: view(data),
    componentType: 5126,
    type: 'VEC' + n,
    count: data.byteLength / (4 * n),
  });
  const json = {
    asset: {
      version: '2.0',
      generator: 'Fresnel Trees',
      extras: {
        fresnelTree: {
          version: 1,
          generation: DesignedTree.generation,
          recipe: shape.recipe,
          trunk: trunkCollider(shape),
        } satisfies Saved,
      },
    },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: 'Crown', mesh: 0 }],
    meshes: [
      {
        primitives: [
          {
            attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2, COLOR_0: 3 },
            indices: 4,
            material: 0,
            // Surface puts the origin on the ground, and the foot of the trunk below it.
            extras: { planted: true },
          },
        ],
      },
    ],
    accessors: [
      {
        ...floats(g.attributes.position.array, 3),
        min: g.boundingBox!.min.toArray(),
        max: g.boundingBox!.max.toArray(),
      },
      floats(g.attributes.normal.array, 3),
      floats(uv, 2),
      floats(g.attributes.color.array, 3),
      {
        bufferView: view(new Uint16Array(g.index!.array)),
        type: 'SCALAR',
        componentType: 5123,
        count: g.index!.count,
      },
    ],
    materials: [
      {
        doubleSided: true,
        alphaMode: 'MASK',
        alphaCutoff: 0.36,
        pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.94, baseColorTexture: { index: 0 } },
      },
    ],
    images: [{ bufferView: view(png), mimeType: 'image/png' }],
    textures: [{ source: 0 }],
    bufferViews: views,
    buffers: [{ byteLength: size }],
  };
  const text = new TextEncoder().encode(JSON.stringify(json));
  const len = (text.length + 3) & ~3;
  const buf = new ArrayBuffer(28 + len + size);
  const header = new DataView(buf);
  [0x46546c67, 2, buf.byteLength, len, 0x4e4f534a].forEach((n, i) => header.setUint32(i * 4, n, true));
  new Uint8Array(buf, 20, len).fill(32).set(text);
  header.setUint32(20 + len, size, true);
  header.setUint32(24 + len, 0x004e4942, true);
  parts.forEach((bytes, i) => new Uint8Array(buf, 28 + len + views[i].byteOffset, bytes.length).set(bytes));
  return buf;
}
