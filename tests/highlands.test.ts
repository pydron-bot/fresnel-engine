import { expect, test } from 'vitest';
import * as T from 'three/webgpu';
import {
  buildHighlandTile,
  HIGHLANDS,
  highlandHeight,
  highlandProfile,
  highlandTileTriangles,
  selectHighlandTiles,
  stitchHighland,
  tileSurfaceY,
  vegetationForTile,
} from '../src/experimental/highlands';
import { highlands } from '../examples/bay/highlands';

test('terrain meets the district, recedes below water on all other edges and has a reproducible summit', () => {
  for (let x = -90; x <= 90; x += 10) expect(highlandHeight(x, 70)).toBeCloseTo(0, 6);
  for (const [x, z] of [
    [1024, 230],
    [-1024, 150],
    [150, 838],
  ])
    expect(highlandHeight(x, z)).toBeLessThan(-0.65);
  expect(highlandHeight(-554, 508)).toBeGreaterThan(130);
  expect(highlandHeight(NaN, 0)).toBe(0);
  expect(selectHighlandTiles(0, -500, { phone: true })).toEqual([]);
});
test.each([true, false])(
  'seamless stitched heights across unequal LOD and reversible borders, phone=%s',
  (phone) => {
    const specs = selectHighlandTiles(-488, 640, { phone });
    const a = specs.find((s) => s.id === '2,2')!,
      b = specs.find((s) => s.id === '3,2')!;
    expect(a.lod).toBeLessThan(b.lod);
    const left = buildHighlandTile(a, phone),
      right = buildHighlandTile(b, phone);
    expect(left.triangleCount).toBe(highlandTileTriangles(a.lod, phone));
    expect(Math.max(...left.indices)).toBeLessThan(left.vertexCount);
    for (let t = 0; t <= 256; t++) {
      const z = left.z0 + t;
      expect(tileSurfaceY(left, right.x0, z)).toBeCloseTo(tileSurfaceY(right, right.x0, z), 4);
    }
    stitchHighland(left, [0, 0, 0, 0]);
    expect(left.grid).toEqual(left.original);
    // One grid square has a diagonal from the upper right to the lower left.
    const step = HIGHLANDS.tile / left.segments;
    expect(tileSurfaceY(left, left.x0 + step * 0.5, left.z0 + step * 0.5)).toBeCloseTo(
      (left.grid[1] + left.grid[left.segments + 1]) * 0.5,
      5,
    );
  },
);
test('tree and rock instances respect bounds and use the rendered surface', () => {
  const make = () => vegetationForTile(3, 0, 100, 40, () => 13);
  const a = make();
  expect(a).toEqual(make());
  expect(a.treeCount).toBeGreaterThan(0);
  expect(a.treeCount).toBeLessThanOrEqual(100);
  expect(a.rockCount).toBeLessThanOrEqual(40);
  for (let i = 0; i < a.treeCount; i++) expect(a.trees[i * 5 + 1]).toBe(13);
});
test.each([true, false])(
  'budgeted rendering covers a jump in one tick, refines and releases resources, phone=%s',
  (phone) => {
    const scene = new T.Scene();
    const hills = highlands(scene, phone);
    for (const [x, z] of [
      [10, 0],
      [-488, 640],
      [500, 312],
      [-488, 640],
    ]) {
      const eye = new T.Vector3(x, 135, z);
      const wanted = selectHighlandTiles(x, z, { phone });
      hills.update(eye);
      expect(hills.count).toBe(wanted.length);
      expect(hills.count).toBeLessThanOrEqual(highlandProfile(phone).maxTiles);
      if (z > 0) expect(hills.heightAt(x, z)).toBeGreaterThan(10);
      for (let i = 0; i < 12; i++) hills.update(eye);
      let tris = 0;
      for (const obj of scene.children) {
        if (!(obj instanceof T.Mesh)) continue;
        const g = obj.geometry;
        tris +=
          ((g.index?.count ?? g.getAttribute('position').count) / 3) *
          (obj instanceof T.InstancedMesh ? obj.count : 1);
      }
      expect(tris).toBeLessThan(phone ? 20000 : 30000);
      for (const spec of wanted) {
        const mesh = scene.getObjectByName('Highlands ' + spec.id) as T.Mesh;
        expect(mesh.geometry.index!.count / 3).toBe(highlandTileTriangles(spec.lod, phone));
      }
    }
    hills.dispose();
    expect(scene.children).toHaveLength(0);
    expect(hills.count).toBe(0);
  },
);
