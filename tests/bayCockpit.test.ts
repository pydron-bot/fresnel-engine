import { describe, it, expect } from 'vitest';
import * as T from 'three/webgpu';
import { CollisionWorld } from 'fresnel-engine';
import { createTraffic, BAY_PLAYER_START } from '../examples/bay/traffic';

describe('Bay cockpit', () => {
  it.each([true, false])('leaves the road clear ahead of the dedicated spawn, phone=%s', (phone) => {
    const scene = new T.Scene(),
      world = new CollisionWorld();
    const traffic = createTraffic(scene, phone, true);
    expect(traffic.x).toBe(-16);
    expect(traffic.z).toBe(1.5);
    expect(traffic.yaw).toBeCloseTo(Math.PI / 2);
    const fleet = scene.getObjectByName('bay-traffic')!.children;
    for (const other of fleet.slice(1))
      expect(other.position.distanceTo(fleet[0].position)).toBeGreaterThanOrEqual(10);
    traffic.setCockpit(true);
    const camera = new T.PerspectiveCamera(60, 0.6, 0.08, 500);
    const cabin = scene.getObjectByName('bay-cockpit')!;
    let triangles = 0,
      draws = 0;
    cabin.traverseVisible((m) => {
      if (m instanceof T.Mesh) {
        triangles += m.geometry.index.count / 3;
        draws++;
      }
    });
    expect(draws).toBe(8);
    expect(triangles).toBeLessThan(phone ? 9500 : 18000);
    for (const aspect of [0.6, 2.66]) {
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      traffic.cockpitCamera(camera);
      camera.updateMatrixWorld();
      scene.updateMatrixWorld();
      const ray = new T.Raycaster();
      for (const y of [0, 0.23, 0.41]) {
        ray.setFromCamera(new T.Vector2(0, y), camera);
        expect(ray.intersectObject(cabin).length).toBe(0);
      }
      expect(camera.getWorldDirection(new T.Vector3()).x).toBeGreaterThan(0.97);
      const digit = new T.Vector3(0.295, 0.805, 0.335).applyMatrix4(cabin.matrixWorld).project(camera);
      ray.setFromCamera(new T.Vector2(digit.x, digit.y), camera);
      expect(ray.intersectObject(cabin)[0].object.name).toBe('speed-kmh');
    }
    const x = camera.position.x;
    const marker = cabin.getObjectByName('quay-map')!;
    const original = marker.position.x;
    const display = cabin.getObjectByName('speed-kmh') as T.Mesh;
    const colors = display.geometry.getAttribute('color') as T.BufferAttribute;
    const initial = colors.version;
    traffic.update(1 / 60, true, 0, 0, 0, world);
    expect(colors.version).toBe(initial);
    for (let i = 0; i < 45; i++) traffic.update(1 / 60, true, 1, 0.2, 0, world);
    traffic.cockpitCamera(camera);
    expect(camera.position.x).toBeGreaterThan(x + 1);
    expect(marker.position.x).toBeLessThan(original);
    expect(colors.version).toBeGreaterThan(initial);
    expect(cabin.getObjectByName('steering')!.rotation.z).toBeGreaterThan(0);
    expect(cabin.getObjectByName('speed-needle')!.rotation.z).toBeGreaterThan(-1.77);
    traffic.dispose();
  });
  it('allocates once, restores the exterior without teleporting and retires each resource', () => {
    const scene = new T.Scene();
    const car = createTraffic(scene, true);
    const camera = new T.PerspectiveCamera();
    car.setCockpit(false);
    car.cockpitCamera(camera);
    expect(camera.position.length()).toBe(0);
    expect(scene.getObjectByName('bay-cockpit')).toBeUndefined();
    car.setCockpit(true);
    expect(car.z).toBe(BAY_PLAYER_START.z);
    const cabin = scene.getObjectByName('bay-cockpit')!;
    const shell = scene.getObjectByName('lacquer')!.parent!;
    expect(shell.visible).toBe(false);
    car.setCockpit(false);
    expect(shell.visible).toBe(true);
    expect(cabin.visible).toBe(false);
    car.setCockpit(true);
    expect(scene.getObjectByName('bay-cockpit')).toBe(cabin);
    const resources = new Set<T.Material | T.BufferGeometry>();
    cabin.traverse((m) => {
      if (m instanceof T.Mesh) {
        resources.add(m.geometry);
        resources.add(m.material);
      }
    });
    let retired = 0;
    for (const item of resources) item.addEventListener('dispose', () => retired++);
    car.dispose();
    car.dispose();
    expect(retired).toBe(12);
    expect(scene.children).toHaveLength(0);
  });
});
