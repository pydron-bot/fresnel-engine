import { DesignedTree, grove, treeMaps } from 'fresnel-engine/experimental';

/** Grow a five-metre oak from a reproducible seed and inspect all three detail levels. */
export function growOak() {
  const oak = DesignedTree.build({ preset: 'oak_small', seed: 17, height: 5 });
  const maps = treeMaps();
  const planting = grove([{ tree: oak, plants: [{ x: 0, y: 0, z: 0, yaw: 0, scale: 1 }] }], maps, false);
  const result = { branches: oak.shape.limbs.length, triangles: oak.triangles };
  planting.dispose();
  maps.dispose();
  oak.dispose();
  return result;
}
