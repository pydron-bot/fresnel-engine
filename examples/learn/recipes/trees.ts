import { buildWind, FOLIAGE_BUDGETS } from 'fresnel-engine/webgpu';
import { DesignedFoliageField, DesignedTree, grove, treeMaps } from 'fresnel-engine/experimental';

/** Grow a five-metre oak from a reproducible seed and inspect all three detail levels. */
export function growOak() {
  const oak = DesignedTree.build({ preset: 'oak_small', seed: 17, height: 5, years: 65, phoneNear: 1700 });
  const maps = treeMaps();
  const planting = grove([{ tree: oak, plants: [{ x: 0, y: 0, z: 0, yaw: 0, scale: 1 }] }], maps, false);
  const result = { branches: oak.shape.limbs.length, triangles: oak.triangles };
  planting.dispose();
  maps.dispose();
  oak.dispose();
  return result;
}

/** A built-in maple and two copies of one custom willow in the same FoliageField. */
export function plantWillows() {
  const willow = DesignedTree.build({ preset: 'weeping_willow', seed: 41, years: 48, droop: 0.22 });
  const wind = buildWind();
  const position = { x: 0, y: 0, z: 0, turn: 0, scale: 1 };
  const field = new DesignedFoliageField({
    wind,
    budget: FOLIAGE_BUDGETS.phone,
    season: 'autumn',
    plants: [
      { kind: 'maple', ...position, seed: 0.2 },
      { kind: willow, ...position, x: 8 },
      { kind: willow, ...position, x: -8, turn: 1.2 },
    ],
  });
  const result = { stock: field.stats.plants, willowAtlasBytes: field.designed.atlasBytes };
  field.dispose();
  wind.dispose();
  willow.dispose();
  return result;
}
