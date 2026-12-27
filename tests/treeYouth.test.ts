import { it, expect } from 'vitest';
import { DesignedTree, type TreeRecipe } from '../src/experimental/trees/grow';
import { treeMaps } from '../src/experimental/trees/grove';

function shape(preset: TreeRecipe['preset'], years: number, seed = 77) {
  const tree = DesignedTree.build({ preset, years, seed });
  tree.dispose();
  return tree.shape;
}
it('keeps foliage all the way up juvenile spires', () => {
  for (const preset of ['pine_large', 'pine_medium', 'pine_small', 'lombardy_poplar', 'cypress'] as const)
    for (const years of [5, 15])
      for (const seed of [1, 77, 459]) {
        const t = shape(preset, years, seed);
        const heights = t.sprigs.map((s) => s.point.y / t.height).sort((a, b) => a - b);
        expect(heights[0], preset).toBeLessThan(0.21);
        expect(heights.at(-1), preset).toBeGreaterThan(0.86);
        for (let i = 1; i < heights.length; i++) expect(heights[i] - heights[i - 1], preset).toBeLessThan(0.115);
      }
});
it('leaves the evergreen bush with its low forks', () => {
  expect(shape('bush_3', 1).sprigs.length).toBeLessThan(75);
});
it('thickens a baobab gradually after its first five years', () => {
  const girth = [1, 5, 15, 40, 85].map((y) => {
    const t = shape('baobab', y);
    return t.limbs[0].sections[0].radius / t.height;
  });
  expect(girth).toEqual([...girth].sort((a, b) => a - b));
  expect(girth[1]).toBeLessThan(0.02);
  expect(girth[4]).toBeGreaterThan(0.1);
});
it('adds leaflets and side shoots before the last seedling leaves fall', () => {
  const maps = treeMaps();
  for (const preset of ['oak_medium', 'ash_medium', 'aspen_medium', 'bush_1'] as const) {
    const stages = [1, 2, 3, 4].map((y) => shape(preset, y));
    const leaves = stages.map((t) => maps.get(t).leaves);
    expect(new Set(leaves).size).toBe(4);
    expect(leaves[3]).toBe(maps.get(shape(preset, 60)).leaves);
    expect(stages[1].sprigs.length).toBeGreaterThan(stages[0].sprigs.length);
    expect(stages[2].sprigs.length).toBeGreaterThan(stages[1].sprigs.length);
    expect(stages[1].limbs.length).toBeGreaterThan(1);
  }
  maps.dispose();
});

it('fills multiple heights on a young broadleaf without losing the bare stem', () => {
  for (const preset of [
    'oak_small',
    'oak_medium',
    'oak_large',
    'birch',
    'weeping_willow',
    'cherry_blossom',
  ] as const)
    for (const seed of [1, 77, 459]) {
      const tree = shape(preset, 5, seed);
      const boughs = tree.limbs.filter((l) => l.order === 1);
      expect(boughs.length, preset).toBeGreaterThanOrEqual(4);
      const bases = boughs.map((l) => l.sections[0].point.y / tree.height);
      expect(Math.min(...bases), preset).toBeGreaterThan(0.05);
      expect(Math.max(...bases) - Math.min(...bases), preset).toBeGreaterThan(0.24);
      expect(tree.sprigs.length, preset).toBeGreaterThan(40);
    }
});
