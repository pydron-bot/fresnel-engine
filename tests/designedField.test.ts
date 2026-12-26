import { it, expect } from 'vitest';
import { PerspectiveCamera, Vector4 } from 'three/webgpu';
import { FoliageField, FOLIAGE_BUDGETS } from '../src/webgpu/foliage/foliageField';
import { buildWind } from '../src/webgpu/foliage/wind';
import { DesignedTree } from '../src/experimental/trees/grow';
import { DesignedFoliageField } from '../src/experimental/trees/field';

it('mixes built-in and authored kinds in one field without a global registration or owning the breeze', () => {
  const wind = buildWind(),
    camera = new PerspectiveCamera(55, 1, 0.1, 500);
  camera.position.set(0, 2, 6);
  camera.updateMatrixWorld();
  const tree = DesignedTree.build({ preset: 'weeping_willow' });
  const planted = { x: 0, y: 0, z: 0, turn: 0, scale: 1 };
  const field = new DesignedFoliageField({
    budget: FOLIAGE_BUDGETS.phone,
    wind,
    season: 'autumn',
    plants: [
      { kind: 'maple', ...planted, seed: 0.3 },
      { kind: tree, ...planted, x: 2 },
      { kind: tree, ...planted, z: -150 },
    ],
  });
  expect(field).toBeInstanceOf(FoliageField);
  wind.update(0.016, 11, 1, camera, new Vector4());
  field.update(camera, 540);
  expect(field.stats.plants).toBe(1);
  expect(field.treeStats.counts).toEqual([1, 0, 0, 1]);
  expect(field.treeStats.draws).toBe(2);
  expect(field.designed.atlasBytes).toBe(524288);
  expect(wind.uTime.value).toBe(11);
  field.dispose();
  expect(field.group.children).toHaveLength(0);
  wind.update(0.016, 12, 1, camera, new Vector4());
  expect(wind.uTime.value).toBe(12);
  tree.dispose();
  wind.dispose();
});
