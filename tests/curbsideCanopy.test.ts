import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { Box3, type Mesh, type MeshStandardMaterial } from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { boulevardPlants, upgradeCanopy } from '../examples/curbside-city/canopy';
import type { MapPropDef } from '../src/world/mapTypes';

const root = 'examples/public/assets/curbside/';

describe('Blender curbside canopy', () => {
  it('preserves prop pivots and carries distinct paints through the real glTF importer within budget', async () => {
    const file = readFileSync(root + 'canopy.glb');
    expect(file.length).toBeLessThan(300 * 1024);
    const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(file).buffer, '');
    const limits: Record<string, number> = {
      tree_tall: 6,
      tree_round: 6,
      flame_tree: 5,
      palm: 8.2,
      planter: 4.4,
      potted_plant: 1.5,
      hedge: 1.3,
      shrub: 1.3,
      shrub_flower: 1.3,
    };
    expect(scene.children.map((c) => c.name).sort()).toEqual(Object.keys(limits).sort());
    for (const tree of scene.children) {
      const box = new Box3().setFromObject(tree, true);
      expect(tree.position.length()).toBe(0);
      expect(Math.abs(box.min.y)).toBeLessThan(0.1);
      expect(box.max.y).toBeLessThan(limits[tree.name]);
      expect(box.max.y).toBeGreaterThan(limits[tree.name] * 0.75);
      const paints = new Set<number>();
      let triangles = 0;
      tree.traverse((child) => {
        const mesh = child as Mesh;
        if (!mesh.isMesh) return;
        const geom = mesh.geometry;
        triangles += (geom.index?.count ?? geom.getAttribute('position').count) / 3;
        expect(geom.getAttribute('normal').count).toBe(geom.getAttribute('position').count);
        paints.add((mesh.material as MeshStandardMaterial).color.getHex());
      });
      expect(paints.size).toBeGreaterThanOrEqual(4);
      expect(triangles).toBeLessThanOrEqual(600);
    }
  });

  it('plants only clear lamp gaps on the central avenue and leaves original objects untouched', () => {
    const props: MapPropDef[] = JSON.parse(readFileSync(root + 'maps/city.json', 'utf8')).props;
    const count = props.length;
    const trees = boulevardPlants(props);
    expect(props).toHaveLength(count);
    expect(trees).toEqual(boulevardPlants(props));
    expect(trees.length).toBeLessThanOrEqual(64);
    const launch = trees.filter((t) => t.z < -14 && t.z > -50);
    expect(launch.map((t) => t.kind).sort()).toEqual(['palm', 'palm', 'planter', 'planter']);
    for (const tree of trees) {
      expect(Math.abs(tree.x)).toBeCloseTo(8.6);
      expect(Math.abs(tree.z - Math.round(tree.z / 64) * 64)).toBeGreaterThanOrEqual(20);
      expect(props.some((p) => Math.hypot(p.x - tree.x, p.z - tree.z) < 2.5)).toBe(false);
      expect(trees.some((p) => p !== tree && Math.hypot(p.x - tree.x, p.z - tree.z) < 8)).toBe(false);
    }
    expect(boulevardPlants([])).toHaveLength(0);
  });

  it('uses the new roots first and retries the original packs without losing forest props', async () => {
    const upgradeFromGlb = vi.fn().mockRejectedValueOnce(new Error('no optional asset')).mockResolvedValue(42);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      expect(await upgradeCanopy({ upgradeFromGlb }, root, '7', 'northridge', true)).toBe(42);
      const packs = ['props', 'forest'].map((k) => root + k + '.glb?v=7');
      expect(upgradeFromGlb.mock.calls).toEqual([[[root + 'canopy.glb?v=7', ...packs]], [packs]]);
      upgradeFromGlb.mockClear();
      await upgradeCanopy({ upgradeFromGlb }, root, '7', 'city', false);
      expect(upgradeFromGlb.mock.calls).toEqual([[[packs[0]]]]);
    } finally {
      warn.mockRestore();
    }
  });
});
