import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CurbsideFracture } from '../examples/curbside-city/fracture';
import { CurbsideStreetDamage } from '../examples/curbside-city/streetDamage';
import { Breaches } from '../src/world/breaches';
import { compileNodeMaterial, wgslVertexInputs } from './fixtures/nodeShaders';

const bytes = readFileSync(new URL('../examples/public/assets/curbside/fracture.glb', import.meta.url));
const parts = new GLTFLoader().parseAsync(
  bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  '',
);
const view = { minX: -60, maxX: 60, minZ: -60, maxZ: 60 };

async function make(phone = true) {
  const scene = new THREE.Scene();
  const fx = new CurbsideFracture(scene, phone, () => 2);
  expect(fx.setParts((await parts).scene)).toBe(true);
  const meshes = scene.children as THREE.InstancedMesh[];
  return {
    scene,
    fx,
    meshes,
    matrices: () => meshes.map((m) => Array.from(m.instanceMatrix.array.slice(0, m.count * 16))),
  };
}

describe('Curbside Blender fragments', () => {
  it('loads only three bounded instanced draws with normals and facet colours on both backends', async () => {
    expect(bytes.length).toBeLessThan(32 * 1024);
    const { scene, fx, meshes } = await make();
    expect(meshes).toHaveLength(3);
    fx.preview(0, 0, 0, 1);
    fx.frame(0.08, view);
    for (const m of meshes) {
      expect(m.visible).toBe(true);
      expect(m.isInstancedMesh).toBe(true);
      expect(m.geometry.index!.count).toBeLessThan(500);
      expect(m.geometry.getAttribute('color').count).toBe(m.geometry.getAttribute('position').count);
      for (const backend of ['glsl', 'wgsl'] as const) {
        const shader = compileNodeMaterial(m, scene, new THREE.PerspectiveCamera(), backend);
        expect(shader.fragment).not.toMatch(/NaN|Infinity/);
        if (backend === 'wgsl') expect(wgslVertexInputs(shader.vertex)).toBeLessThanOrEqual(16);
      }
    }
    fx.dispose();
    expect(scene.children).toHaveLength(0);
    expect(fx.setParts((await parts).scene)).toBe(false);
  });
  it('uses fixed ticks, freezes while paused, rests on the local surface and retires every fragment', async () => {
    const a = await make(),
      b = await make();
    for (const { fx } of [a, b]) fx.vehicle(1, 2, -3, 0xf70045);
    for (let i = 0; i < 18; i++) a.fx.frame(1 / 30, view);
    for (let i = 0; i < 36; i++) b.fx.frame(1 / 60, view);
    expect(a.matrices()).toEqual(b.matrices());
    a.fx.frame(0, view);
    expect(a.matrices()).toEqual(b.matrices());
    for (let i = 0; i < 130; i++) a.fx.frame(1 / 60, view);
    for (const values of a.matrices())
      for (let i = 13; i < values.length; i += 16) {
        expect(values[i]).toBeGreaterThan(2);
        expect(values[i]).toBeLessThan(2.15);
      }
    for (let i = 0; i < 240; i++) a.fx.frame(1 / 60, view);
    expect(a.fx.count).toBe(0);
    expect(a.meshes.every((m) => m.count === 0 && !m.visible)).toBe(true);
    a.fx.dispose();
    b.fx.dispose();
  });
  it('bounds repeated impacts, culls outside view and accepts missing assets', async () => {
    for (const phone of [true, false]) {
      const { fx, meshes } = await make(phone);
      for (let i = 0; i < 80; i++) fx.preview(210, 200, 1, 0);
      expect(fx.count).toBe(phone ? 54 : 162);
      fx.frame(1 / 60, view);
      expect(meshes.every((m) => !m.visible)).toBe(true);
      fx.clear();
      fx.knock(0, 0, 10, 1, true);
      fx.frame(1 / 60, view);
      expect(meshes.filter((m) => m.visible)).toHaveLength(2);
      fx.dispose();
    }
    const empty = new CurbsideFracture(new THREE.Scene(), true);
    expect(empty.setParts(new THREE.Group())).toBe(false);
    empty.vehicle(1, 2, 3, 0);
    expect(empty.count).toBe(0);
  });
  it('targets an actual visible facade and respects the destruction switch', async () => {
    const { fx, meshes } = await make();
    const breaches = new Breaches([
      { minX: -9, maxX: 9, minZ: -18, maxZ: -15, height: 10, district: 'downtown', wall: 0xadbac7 },
    ]);
    const damage = Object.assign(Object.create(CurbsideStreetDamage.prototype), {
      breaches,
      destruction: { mode: 'auto', blast: breaches.blast.bind(breaches) },
      d: { fracture: fx },
    }) as CurbsideStreetDamage;
    const camera = new THREE.PerspectiveCamera(68, 2, 0.1, 100);
    camera.position.set(0, 3, 1);
    expect(damage.previewWall(camera, 0, 0)).toBe('wall');
    fx.frame(1 / 60, view);
    expect(breaches.count).toBe(1);
    expect(meshes.filter((m) => m.visible)).toHaveLength(2);
    camera.rotateY(Math.PI);
    expect(damage.previewWall(camera, 0, 0)).toBe('fragments');
    damage.destruction.mode = 'off';
    expect(damage.previewWall(camera, 0, 0)).toBe('off');
    fx.dispose();
  });
});
