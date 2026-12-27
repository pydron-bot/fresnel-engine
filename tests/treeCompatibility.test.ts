import { it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { DesignedTree, type TreeRecipe } from '../src/experimental/trees/grow';

// First 96 bits of SHA-256 of generation 1 (58a9f957) for seed 77.
// All index and attribute bytes of all three levels on both tiers, in build order.
// One representative per species on each side, or year one for unchanged species.
const previous: [TreeRecipe['preset'], number, string][] = [
  ['ash_medium', 3, '3d26b2993756ae9f9e4aee54'],
  ['ash_medium', 4, '030b650cd647f7d9563fb473'],
  ['aspen_medium', 3, 'd151bb8a43c192b6360f08e6'],
  ['aspen_medium', 4, '21f3e399c259a610f493e2e4'],
  ['bush_1', 3, '60df03aa5140543e7cd7a28e'],
  ['bush_1', 4, 'aedfb179376139bc6b0afcd2'],
  ['trellis', 60, 'b9c28acbea7799ecc3a8479f'],
  ['oak_medium', 46, '428913635dba51f8b0381146'],
  ['oak_medium', 47, '14e08ac08ae66a7befe1f5a4'],
  ['pine_medium', 31, '858bf8e79d301b11e382def5'],
  ['pine_medium', 32, '1ee2ff0e084be34d7628602a'],
  ['weeping_willow', 17, '94d574470796a5733ee64d48'],
  ['weeping_willow', 18, 'f43384b573543fc1ae826828'],
  ['lombardy_poplar', 20, 'e7a5c3b40078d51b7f1af227'],
  ['lombardy_poplar', 21, '2ebc2688fce44a3dfdbd5597'],
  ['birch', 19, 'ff57362664a6c60574f22f50'],
  ['birch', 20, '091e4b838e72409c2b53183d'],
  ['cypress', 43, 'eb2392d92facb50ce095a3ad'],
  ['cypress', 44, '1ed754aa947204a08d7917ce'],
  ['umbrella_acacia', 1, '21eda7945be66ae219291445'],
  ['cherry_blossom', 17, '646383ecc3ce307bc4a200ef'],
  ['cherry_blossom', 18, '01ebcd5c6f7b3ae1737f98fe'],
  ['baobab', 47, '8e6d68ce8bee6c3ac921e937'],
  ['baobab', 48, '4cdd8ca982db05f9de7b0986'],
  ['coconut_palm', 1, 'e2805035c81cb152a87dd7fe'],
  ['date_palm', 1, '020bde594112dce47ed94601'],
  ['fan_palm', 1, '306e03a09699d3f1d8202277'],
  ['saguaro', 1, 'c19f27442b4dbc1e4b925f95'],
  ['prickly_pear', 1, '2793c09b00f02c6a6e595829'],
  ['barrel_cactus', 1, '0932e82e5f9193a14644e3db'],
  ['bamboo', 1, '3e35a10229d30255b3cb2948'],
];

for (const [preset, years, reference] of previous) {
  it('classifies generation 1 ' + preset + ' at year ' + years + ' by its actual mesh bytes', () => {
    const recipe = DesignedTree.recipe({ preset, years, seed: 77 });
    const hash = createHash('sha256');
    for (const tier of ['phone', 'high'] as const) {
      const tree = DesignedTree.build(recipe, tier);
      for (const g of tree.lod)
        for (const a of [g.index!, ...Object.values(g.attributes)])
          hash.update(Buffer.from(a.array.buffer, a.array.byteOffset, a.array.byteLength));
      tree.dispose();
    }
    expect(DesignedTree.compatible(1, recipe)).toBe(hash.digest('hex').slice(0, 24) === reference);
  });
}
