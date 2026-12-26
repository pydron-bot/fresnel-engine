import { DesignedTree } from 'fresnel-engine/experimental';

/** Grow a five-metre oak from a reproducible seed and inspect all three detail levels. */
export function growOak() {
  const oak = DesignedTree.build({ preset: 'oak_small', seed: 17, height: 5 });
  const result = { branches: oak.shape.limbs.length, triangles: oak.triangles };
  oak.dispose();
  return result;
}
