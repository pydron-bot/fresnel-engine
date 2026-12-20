import { describe, expect, it, vi } from 'vitest';
import {
  Color,
  InstancedMesh,
  BufferGeometry,
  Mesh,
  MeshStandardMaterial,
  Scene,
  DataTexture,
  Vector3,
  Raycaster,
} from 'three/webgpu';
import { buildHarbour } from '../examples/bay/harbour';
import { facades } from '../examples/bay/facades';
import { district } from '../examples/bay/district';
import { worldMatrices } from '../src/experimental/hierarchy';

type Layer = Mesh<BufferGeometry, MeshStandardMaterial>;

describe('Harbour Row facade materials', () => {
  it.each([true, false])('budgets two batches, four textures and no per-room lights (phone=%s)', (phone) => {
    const scene = new Scene();
    const doc = district();
    const kit = facades(scene, doc, worldMatrices(doc), phone);
    expect(scene.children).toHaveLength(2);
    const [stone, glass] = scene.children as Layer[];
    const maps = [
      stone.material.map,
      stone.material.normalMap,
      glass.material.map,
      glass.material.emissiveMap,
    ] as DataTexture[];
    const bytes = maps.reduce((n, map) => n + map.image.data!.byteLength, 0);
    const tris = (stone.geometry.index!.count + glass.geometry.index!.count) / 3;
    expect(tris).toBeLessThan(phone ? 4400 : 4700);
    expect(bytes).toBeLessThanOrEqual(phone ? 262144 : 1048576);
    for (const map of maps) expect(map.generateMipmaps).toBe(true);
    const spies = [...maps, glass.material, stone.material, glass.geometry, stone.geometry].map((obj) =>
      vi.spyOn(obj, 'dispose'),
    );
    kit.dispose();
    for (const spy of spies) expect(spy).toHaveBeenCalledOnce();
    expect(scene.children).toHaveLength(0);
  });
  it('keeps glass in front of plaster on both sides of the hotel and at the flower shop', () => {
    const scene = new Scene();
    const doc = district();
    const kit = facades(scene, doc, worldMatrices(doc), true);
    scene.updateMatrixWorld();
    for (const [x, y, z, dz] of [
      [22, 4.89, 5, 1],
      [22, 2, 13.45, 1],
      [22, 2, 22, -1],
    ]) {
      const ray = new Raycaster(new Vector3(x, y, z), new Vector3(0, 0, dz));
      expect(ray.intersectObjects(scene.children)[0].object.name).toBe('Harbour Row · rooms');
    }
    kit.dispose();
  });
  it('preserves the original Studio window material when previewing a project', async () => {
    const scene = new Scene();
    const doc = district();
    const pane = doc.nodes.find((node) => node.name === 'Pane')!;
    pane.surface.color = '#ff00ff';
    const harbour = await buildHarbour(scene, doc, { scene: doc, models: new Map() }, true);
    expect(scene.getObjectByName('Harbour Row · limestone')).toBeUndefined();
    expect(scene.getObjectByName('Harbour Row · rooms')).toBeUndefined();
    scene.updateMatrixWorld();
    const ray = new Raycaster(new Vector3(-24.2, 4.89, 5), new Vector3(0, 0, 1));
    const hit = ray.intersectObjects(scene.children)[0];
    const colour = new Color();
    (hit.object as InstancedMesh).getColorAt(hit.instanceId!, colour);
    expect(colour.getHex()).toBe(0xff00ff);
    harbour.dispose();
  });
  it('adjusts the glass and stone without replacing buffers', () => {
    const scene = new Scene();
    const doc = district();
    const kit = facades(scene, doc, worldMatrices(doc), true);
    const [stone, glass] = scene.children as Layer[];
    kit.update(1, 0);
    const before = stone.material.roughness;
    const light = glass.material.emissiveIntensity;
    const version = glass.material.version;
    kit.update(0, 1);
    expect(stone.material.roughness).toBeLessThan(before);
    expect(glass.material.emissiveIntensity).toBeGreaterThan(light);
    expect(glass.material.version).toEqual(version);
    kit.dispose();
  });
});
