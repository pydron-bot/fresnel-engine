import { DesignedTree, type TreeRecipe } from '../../../src/experimental/trees/grow';
import { treeMaps } from '../../../src/experimental/trees/grove';
import { box } from '../../../src/experimental/scene';
import { projectRef, type ProjectDraft } from 'fresnel-engine/experimental';
import { sampleWorld } from '../../../tools/editor/worldSamples';
import { treeGlb } from './asset';

const varieties: [string, number, number, Partial<TreeRecipe>][] = [
  ['Meadow ash', -4, -2, { preset: 'ash_medium', height: 6, seed: 8791, droop: 0.09, spread: 1.4 }],
  ['Summer oak', 0, -5, { preset: 'oak_medium', height: 9, seed: 89, leaves: 1.25 }],
  ['Ridge pine', 4, -1, { preset: 'pine_large', height: 8, seed: 174, twist: 0.08 }],
];

/** Save exactly the same ordinary GLBs as the tree editor. Every instance can be reshaped from Files. */
export async function threeTrees(d: ProjectDraft) {
  const world = sampleWorld();
  world.name = 'Three trees';
  for (const t of world.tiles) {
    t.nodes = [];
    t.terrain.heights.fill(0);
  }
  const centre = world.tiles.find((t) => t.x === 0 && t.z === 0)!;
  const maps = treeMaps();
  try {
    for (const [label, x, z, options] of varieties) {
      const tree = DesignedTree.build(options);
      try {
        const glb = await treeGlb(tree, maps);
        const id = await d.addAsset('model', label, glb, 'glb');
        const n = box(crypto.randomUUID());
        n.name = label;
        n.model = projectRef('model', id);
        n.position = [x, 0, z];
        centre.nodes.push(n);
      } finally {
        tree.dispose();
      }
    }
  } finally {
    maps.dispose();
  }
  const key = await d.add('world', world.name, { version: 1, ...world });
  if (!d.manifest.entry) d.set({ entry: projectRef('world', key) });
  return key;
}
