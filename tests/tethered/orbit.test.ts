import { test, expect, vi } from 'vitest';
import * as T from 'three/webgpu';
import { Skyline } from '../../examples/tethered/src/client/sky.ts';
import { OrbitalBackdrop } from '../../examples/tethered/src/client/orbit.ts';
import { dressMap, type Kit } from '../../examples/tethered/src/kit/dress.ts';
import { makeMap } from '../../examples/tethered/src/sim/map.ts';

vi.mock('../../examples/tethered/src/client/textures.ts', () => ({
  gasGiant: () => new T.Texture(),
}));

test.each([false, true])(
  'camera-relative orbit stays behind combat and within the 900 m far plane, detailed = %s',
  (detailed) => {
    const orbit = new OrbitalBackdrop(detailed);
    const camera = new T.PerspectiveCamera();
    camera.position.set(130, 22, -184);
    orbit.update(camera, 2);
    orbit.group.updateMatrixWorld();
    const geometry = new Set<T.BufferGeometry>();
    const materials = new Set<T.Material>();
    orbit.group.traverse((o) => {
      if (!(o instanceof T.Mesh)) return;
      expect(o.castShadow).toBe(false);
      const p = o.geometry.getAttribute('position');
      const v = new T.Vector3();
      let min = Infinity,
        max = 0;
      for (let i = 0; i < p.count; i++) {
        const d = v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).distanceTo(camera.position);
        min = Math.min(d, min);
        max = Math.max(d, max);
      }
      expect(min).toBeGreaterThan(275);
      expect(max).toBeLessThan(900);
      geometry.add(o.geometry);
      materials.add(o.material);
    });
    expect(geometry.size).toBe(detailed ? 5 : 3);
    let disposed = 0;
    for (const m of materials) m.addEventListener('dispose', () => disposed++);
    orbit.dispose();
    expect(disposed).toBe(materials.size);
  },
);

test('mobile skyline keeps lit decks and beacons in two static batches', () => {
  const dot = new T.Texture();
  const compact = new Skyline(dot, 130, true),
    full = new Skyline(dot, 130, false);
  for (const sky of [compact, full]) {
    sky.update(1 / 60, 45);
    const meshes = sky.group.children.filter((o): o is T.Mesh => o instanceof T.Mesh && !(o as T.InstancedMesh).isInstancedMesh);
    const batches = sky.group.children.filter((o) => (o as T.InstancedMesh).isInstancedMesh);
    expect(meshes.length).toBe(2);
    expect(batches.length).toBe(sky === compact ? 0 : 2);
    expect(meshes[0].geometry.attributes.color.count).toBe(meshes[0].geometry.attributes.position.count);
    for (const mesh of meshes) expect(mesh.geometry.attributes.position.array.every(Number.isFinite)).toBe(true);
    sky.dispose();
  }
  expect(compact.group.children.length).toBe(2);
  expect(full.group.children.length).toBeGreaterThan(2);
});

test('weathered and mobile kit paths preserve identical geometry and map data', () => {
  const map = makeMap('terminal');
  const before = JSON.stringify(map.boxes);
  const surface = {
    info: { tile: 1, tint: true },
    albedo: new T.Texture(),
    normal: new T.Texture(),
    orm: new T.Texture(),
  };
  const kit: Kit = { pieces: {}, surfaces: new Proxy({}, { get: () => surface }) };
  const sizes = [false, true].map((detailed) => {
    const group = dressMap(map, kit, { detailed, trims: false });
    return group.children.map((child) => {
      const mesh = child as T.Mesh;
      const geo = mesh.geometry;
      expect(mesh.material instanceof T.MeshStandardNodeMaterial).toBe(detailed);
      expect(geo.attributes.color.count).toBe(geo.attributes.position.count);
      return geo.attributes.position.count;
    });
  });
  expect(sizes[0]).toEqual(sizes[1]);
  expect(sizes[0].length).toBeGreaterThan(1);
  expect(JSON.stringify(map.boxes)).toBe(before);
});
