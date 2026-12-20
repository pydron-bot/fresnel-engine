import { describe, expect, it, vi } from 'vitest';
import * as T from 'three/webgpu';
import { sailboats } from '../examples/bay/sailboats';
import { GERSTNER_WAVES, gerstnerWaveScale } from '../src/world/water';

function build(phone: boolean) {
  const scene = new T.Scene();
  const boats = sailboats(scene, phone);
  const hero = scene.getObjectByName('Bay sloop') as T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>;
  const fleet = scene.getObjectByName('Offshore sloops') as T.InstancedMesh;
  const foam = scene.getObjectByName('Bow wave') as T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>;
  return { scene, boats, hero, fleet, foam };
}

describe('Bay sailboats', () => {
  it('batches seven sailboats plus animated contact foam into three meshes with reduced phone tessellation', () => {
    const phone = build(true),
      high = build(false);
    expect(phone.scene.children.length).toBe(3);
    expect(phone.fleet.count).toBe(6);
    expect(phone.hero.material).toBe(phone.fleet.material);
    const triangles = (mesh: T.Mesh) => mesh.geometry.attributes.position.count / 3;
    expect(triangles(phone.hero)).toBeLessThan(triangles(high.hero));
    expect(triangles(phone.hero) + 6 * triangles(phone.fleet) + phone.foam.geometry.index!.count / 3).toBeLessThan(
      10000,
    );
    expect(phone.foam.geometry.attributes.position.count).toBeLessThan(
      high.foam.geometry.attributes.position.count,
    );
    for (const model of [phone, high]) {
      for (const mesh of [model.hero, model.fleet, model.foam]) {
        expect(mesh.geometry.attributes.position.array.every(Number.isFinite)).toBe(true);
      }
      const released = [
        model.hero.geometry,
        model.hero.material,
        model.fleet,
        model.fleet.geometry,
        model.foam.geometry,
        model.foam.material,
      ].map((resource) => vi.spyOn(resource, 'dispose'));
      model.boats.dispose();
      for (const spy of released) expect(spy).toHaveBeenCalledTimes(1);
      expect(model.scene.children).toHaveLength(0);
    }
  });
  it.each([true, false])('tracks offshore swell and foam at the matching wave count (phone = %s)', (phone) => {
    const { boats, hero, fleet, foam } = build(phone);
    const start = hero.position.y;
    const before = fleet.instanceMatrix.array.slice();
    const rain = 0.8,
      time = 6.35;
    boats.update(time, 0.9, rain);
    expect(hero.position.y).not.toBeCloseTo(start, 3);
    expect(hero.position.x).toBe(-9);
    expect(hero.position.z).toBe(-22);
    expect(fleet.instanceMatrix.array.some((v, i) => before[i] !== v)).toBe(true);
    const a = foam.geometry.attributes.position;
    const waves = phone ? GERSTNER_WAVES.slice(0, 4) : GERSTNER_WAVES;
    for (let i = 0; i < a.count; i += 4) {
      const x = a.getX(i),
        z = a.getZ(i);
      const amplitude = 1.15 * gerstnerWaveScale(0.72 + rain * 0.65) * T.MathUtils.smoothstep(-z - 9, 0, 14);
      const height = waves.reduce(
        (sum, w) => sum + amplitude * w.amp * Math.sin((w.dx * x + w.dz * z) * w.freq + w.speed * time),
        -0.65,
      );
      expect(a.getY(i)).toBeCloseTo(height + 0.035, 5);
    }
    boats.update(0, 1, 0);
    expect(hero.position.y).toBe(start);
    expect(fleet.instanceMatrix.array).toEqual(before);
    boats.dispose();
  });
});
