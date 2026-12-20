import * as T from 'three/webgpu';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { compileNodeMaterial } from './fixtures/nodeShaders';
import { shopWindows, windowStyle } from '../examples/curbside-city/shopWindows';

it('keeps the district mix stable and distinct', () => {
  const sample = (district: 'arts' | 'industrial') =>
    Array.from({ length: 4 }, (_, i) => windowStyle(district, 0, 0, i));
  expect(sample('arts')).toEqual([2, 1, 2, 0]);
  expect(sample('industrial')).toEqual([3, 3, 0, 3]);
});
it('addresses four independent panes with one instanced draw on both backends', () => {
  const atlas = new T.Texture();
  const rooms = shopWindows(atlas, 4);
  const mesh = new T.InstancedMesh(rooms.pane, rooms.material, 4);
  for (let i = 0; i < 4; i++) rooms.set(i, i);
  rooms.flush();
  expect([...rooms.pane.getAttribute('roomOffset').array]).toEqual([0, 0, 0.5, 0, 0, 0.5, 0.5, 0.5]);
  const scene = new T.Scene();
  scene.add(mesh);
  for (const lang of ['glsl', 'wgsl'] as const) {
    const shader = compileNodeMaterial(mesh, scene, new T.PerspectiveCamera(), lang);
    expect(shader.vertex).toContain('roomOffset');
  }
  let disposed = false;
  atlas.addEventListener('dispose', () => {
    disposed = true;
  });
  rooms.dispose();
  expect(disposed).toBe(true);
});
it('ships both packed WebP resolutions within transfer budgets', () => {
  for (const [size, kib] of [
    [512, 200],
    [1024, 600],
  ]) {
    const bytes = readFileSync('examples/public/assets/curbside/materials/shops-' + size + '.webp');
    expect(bytes.toString('ascii', 8, 12)).toBe('WEBP');
    expect(bytes.length).toBeLessThan(kib * 1024);
    expect(bytes.readUInt16LE(26) & 0x3fff).toBe(size * 2);
    expect(bytes.readUInt16LE(28) & 0x3fff).toBe(size * 2);
  }
});
