import * as T from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { CollisionWorld } from 'fresnel-engine';
import { createTraffic } from '../examples/bay/traffic';

type Lamp = T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>;

describe('Bay drivable coupe', () => {
  it('keeps the inspection camera clear and restores traffic on exit', () => {
    const scene = new T.Scene();
    const traffic = createTraffic(scene, true);
    const fleet = scene.getObjectByName('bay-traffic')!.children;
    expect(fleet.length).toBeGreaterThan(1);
    traffic.isolatePlayer(true);
    traffic.update(1 / 60, false, 0, 0, 0, new CollisionWorld());
    expect(fleet.filter((car) => car.visible).map((car) => car.name)).toEqual(['bay-player-sports']);
    traffic.isolatePlayer(false);
    expect(fleet.every((car) => car.visible)).toBe(true);
    traffic.dispose();
  });

  it.each([true, false])(
    'keeps one wheel buffer, fixed drawing budget and grounded contact shadow (phone=%s)',
    (phone) => {
      const scene = new T.Scene();
      const traffic = createTraffic(scene, phone);
      const car = scene.getObjectByName('bay-player-sports')!;
      expect(car).toBe(scene.getObjectByName('bay-traffic')!.children[0]);
      const meshes: T.Mesh[] = [];
      car.traverse((object) => {
        if (object instanceof T.Mesh) meshes.push(object);
      });
      const wheels = meshes.filter((m) => m.name === 'alloy');
      expect(wheels).toHaveLength(4);
      expect(new Set(wheels.map((w) => w.geometry)).size).toBe(1);
      expect(meshes).toHaveLength(10);
      expect(meshes.reduce((tris, m) => tris + m.geometry.index!.count / 3, 0)).toBeLessThan(
        phone ? 16000 : 30000,
      );
      const shadow = meshes.find((m) => m.name === 'contact-shadow')!;
      expect(shadow.parent).toBe(car);
      expect((shadow.material as T.Material).depthWrite).toBe(false);
      const body = meshes.find((m) => m.name === 'lacquer')!;
      expect(body.parent).toBe(car.children[0]);
      expect(body.castShadow).toBe(!phone);
      body.geometry.computeBoundingBox();
      const bounds = body.geometry.boundingBox!;
      expect(bounds.max.y).toBeCloseTo(1.3, 1);
      expect(bounds.max.z).toBeGreaterThan(2.17);
      expect(bounds.min.z).toBeLessThan(-2.17);

      const resources = new Set(meshes.flatMap((m) => [m.geometry, m.material as T.Material]));
      let released = 0;
      for (const resource of resources) {
        resource.addEventListener('dispose', () => released++);
      }
      expect(resources.size).toBe(14);
      for (const m of meshes) {
        for (const attr of ['position', 'normal'])
          expect(m.geometry.attributes[attr].array.every(Number.isFinite)).toBe(true);
      }
      traffic.dispose();
      traffic.dispose();
      expect(released).toBe(resources.size);
    },
  );

  it('steers and spins the same wheels shown at rest, retaining brake priority across lighting changes', () => {
    const scene = new T.Scene(),
      world = new CollisionWorld();
    const traffic = createTraffic(scene, true);
    const car = scene.getObjectByName('bay-player-sports')!;
    const head = (car.getObjectByName('running-lights') as Lamp).material;
    const tail = (car.getObjectByName('tail-lights') as Lamp).material;
    const dayHead = head.emissiveIntensity,
      dayTail = tail.emissiveIntensity;
    traffic.setDaylight(-1);
    const nightHead = head.emissiveIntensity,
      nightTail = tail.emissiveIntensity;
    expect(nightHead).toBeGreaterThan(dayHead);
    expect(nightTail).toBeGreaterThan(dayTail);
    traffic.setDaylight(Number.NaN);
    traffic.update(1 / 60, false, 0, 0, 0, world);
    expect(head.emissiveIntensity).toBe(nightHead);
    expect(tail.emissiveIntensity).toBe(nightTail);

    for (let i = 0; i < 25; i++) traffic.update(1 / 60, true, 1, 0.4, 0, world);
    const pivots = car.getObjectsByProperty('name', 'alloy').map((w) => w.parent!);
    expect(pivots.every((p) => p.rotation.x > 0)).toBe(true);
    expect(pivots.filter((p) => p.rotation.y !== 0)).toHaveLength(2);
    traffic.update(1 / 60, true, -1, 0, 0, world);
    const braking = tail.emissiveIntensity;
    expect(braking).toBeGreaterThan(nightTail);
    traffic.setDaylight(2);
    expect(head.emissiveIntensity).toBe(dayHead);
    expect(tail.emissiveIntensity).toBe(braking);
    traffic.update(1 / 60, true, 0, 0, 0, world);
    expect(tail.emissiveIntensity).toBe(dayTail);
    traffic.dispose();
    traffic.setDaylight(0);
    expect(head.emissiveIntensity).toBe(dayHead);
  });

  it('exposes rear glass and rear lamps ahead of the van bevel at phone detail', () => {
    const scene = new T.Scene(),
      traffic = createTraffic(scene, true);
    const van = scene.getObjectByName('bay-traffic-van')!;
    expect(van).toBeDefined();
    van.position.set(0, 0, 0);
    van.rotation.set(0, 0, 0);
    van.updateMatrixWorld(true);
    function hit(x: number, y: number) {
      const ray = new T.Raycaster(new T.Vector3(x, y, -4), new T.Vector3(0, 0, 1));
      return (ray.intersectObject(van)[0].object as Lamp).material;
    }
    const glass = hit(0.39, 1.45),
      body = hit(0.39, 1.083),
      tail = hit(0.633, 0.92);
    expect(glass.color.getHex()).toBe(0x0c1726);
    expect(glass).not.toBe(body);
    expect(tail.emissive.getHex()).toBe(0xb91c1c);
    const day = tail.emissiveIntensity;
    traffic.setDaylight(0);
    expect(tail.emissiveIntensity).toBeGreaterThan(day);
    let draws = 0;
    van.traverse((object) => {
      if (object instanceof T.Mesh) draws++;
    });
    expect(draws).toBe(13);
    traffic.dispose();
  });
});
