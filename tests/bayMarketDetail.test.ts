import * as T from 'three/webgpu';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { marketDetail } from '../examples/bay/marketDetail';

afterEach(() => vi.unstubAllGlobals());

describe('Harbour Row detail', () => {
  it.each([true, false])('keeps physical details off the street and bounds geometry cost, phone=%s', (phone) => {
    const scene = new T.Scene();
    const market = marketDetail(scene, phone);
    const group = scene.children[0];
    const batches = group.children.filter((child): child is T.InstancedMesh => child instanceof T.InstancedMesh);
    expect(batches).toHaveLength(4);
    let triangles = 0;
    for (const batch of batches) {
      batch.computeBoundingBox();
      const bounds = batch.boundingBox!;
      expect(bounds.min.y).toBeGreaterThanOrEqual(0);
      const surfaceLight = batch.name.endsWith('pools');
      expect(bounds.min.z).toBeGreaterThan(surfaceLight ? 4 : 5.4);
      expect(bounds.max.z).toBeLessThan(20.4);
      expect(bounds.max.y).toBeLessThan(23.6);
      const g = batch.geometry;
      triangles += (batch.count * (g.index?.count ?? g.getAttribute('position').count)) / 3;
    }
    expect(triangles + 12).toBeLessThan(phone ? 17000 : 45000);
    market.dispose();
  });

  it('responds to dusk and wet paving without rebuilding instance buffers', () => {
    const scene = new T.Scene();
    const market = marketDetail(scene, true);
    const pools = scene.getObjectByName('Harbour Row · pools') as T.InstancedMesh<
      T.PlaneGeometry,
      T.MeshBasicMaterial
    >;
    const lamps = scene.getObjectByName('Harbour Row · lanterns and rooms') as T.InstancedMesh<
      T.BoxGeometry,
      T.MeshStandardMaterial
    >;
    const built = scene.getObjectByName('Harbour Row · architecture') as T.InstancedMesh<
      T.BoxGeometry,
      T.MeshStandardMaterial
    >;
    const version = built.instanceMatrix.version;
    const dry = built.material.roughness;
    const noon = lamps.material.emissiveIntensity;
    expect(pools.visible).toBe(false);
    market.update(1, 0, 0);
    expect(lamps.material.emissiveIntensity).toBeGreaterThan(noon);
    expect(pools.visible).toBe(true);
    expect(pools.material.depthWrite).toBe(false);
    const warm = pools.material.opacity;
    market.update(1, 0, 1);
    expect(pools.material.opacity).toBeGreaterThan(warm);
    expect(built.material.roughness).toBeLessThan(dry);
    expect(built.instanceMatrix.version).toBe(version);
    market.update(2, 1, 0);
    expect(pools.visible).toBe(false);
    market.dispose();
  });

  it('shares a single seaward sign atlas and releases shared resources exactly once', () => {
    const noop = () => {};
    const fillText = vi.fn();
    const ctx = {
      fillText,
      save: noop,
      restore: noop,
      translate: noop,
      scale: noop,
      fillRect: noop,
      strokeRect: noop,
      beginPath: noop,
      moveTo: noop,
      lineTo: noop,
      fill: noop,
    };
    const canvas = { width: 0, height: 0, getContext: () => ctx };
    vi.stubGlobal('document', { createElement: () => canvas });
    const scene = new T.Scene(),
      neighbour = new T.Group();
    scene.add(neighbour);
    const market = marketDetail(scene, true);
    const signs = scene.getObjectByName('Harbour Row · enamel signs') as T.Mesh<
      T.BufferGeometry,
      T.MeshBasicMaterial
    >;
    expect([canvas.width, canvas.height]).toEqual([512, 192]);
    expect(fillText.mock.calls.map((call) => call[0])).toEqual(
      expect.arrayContaining(['IL FORNO', 'MARINA', 'LIMONE', 'CAFFÈ LUNA', 'OLIVA', 'FIORE']),
    );
    signs.geometry.computeVertexNormals();
    const normals = signs.geometry.getAttribute('normal');
    expect(normals.count).toBe(24);
    for (let i = 0; i < normals.count; i++) expect(normals.getZ(i)).toBeCloseTo(-1);
    const architecture = scene.getObjectByName('Harbour Row · architecture') as T.InstancedMesh;
    const atlas = vi.spyOn(signs.material.map!, 'dispose');
    const cube = vi.spyOn(architecture.geometry, 'dispose');
    market.dispose();
    market.dispose();
    expect(scene.children).toEqual([neighbour]);
    expect(atlas).toHaveBeenCalledTimes(1);
    expect(cube).toHaveBeenCalledTimes(1);
  });
});
