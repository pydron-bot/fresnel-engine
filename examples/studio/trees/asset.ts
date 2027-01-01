import { modelGlb } from '../modelGlb';
import { parseGlb } from '../../../src/experimental/glb';
import type { SceneNode } from '../../../src/experimental/scene';
import { DesignedTree, type TreeRecipe } from '../../../src/experimental/trees/grow';
import { treeMaps } from '../../../src/experimental/trees/grove';
import { trunkCollider } from './trunks';

/** A single editable, phone-detail specimen for the Add menu. */
export async function starterPine() {
  const tree = DesignedTree.build({ preset: 'pine_small', height: 3.6, seed: 174, phoneNear: 1400 }, 'phone');
  const maps = treeMaps();
  try {
    return await treeGlb(tree, maps, true);
  } finally {
    maps.dispose();
    tree.dispose();
  }
}

interface Saved {
  /** Use the embedded phone mesh on every tier until edited in Tree Designer. */
  fixedDetail?: true;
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
    fixedDetail: data.fixedDetail,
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

export async function treeGlb(tree: DesignedTree, maps: ReturnType<typeof treeMaps>, fixedDetail = false) {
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
  return modelGlb(
    g,
    uv,
    png,
    'Fresnel Trees',
    {
      fresnelTree: {
        version: 1,
        ...(fixedDetail ? { fixedDetail: true as const } : {}),
        generation: DesignedTree.generation,
        recipe: shape.recipe,
        trunk: trunkCollider(shape),
      } satisfies Saved,
    },
    'Crown',
    true,
  );
}
