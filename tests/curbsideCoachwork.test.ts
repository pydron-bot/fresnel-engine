import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  Box3,
  Group,
  BufferGeometry,
  Raycaster,
  Vector3,
  type Mesh,
  type MeshStandardMaterial,
} from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CAR_PART_KIND as part, VehicleGlbLibrary } from '../src/assets/vehicleGlb';
import { installCoachwork } from '../examples/curbside-city/coachwork';
import { sportCars, SportDrive } from '../examples/curbside-city/sportDrive';
import { attachSportWheels } from '../examples/curbside-city/sportWheels';

const root = 'examples/public/assets/curbside/';

afterEach(() => vi.restoreAllMocks());

describe('Curbside Blender coachwork', () => {
  it('replaces selected shells in a real fleet without losing steering, paint, lamps or damage', async () => {
    vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(async (url) => {
      const file = readFileSync(root + url);
      if (url === 'coachwork.glb') expect(file.length).toBeLessThan(800 * 1024);
      return new GLTFLoader().parseAsync(Uint8Array.from(file).buffer, '');
    });
    const fleet = await VehicleGlbLibrary.load('vehicles.glb', undefined, { strict: true });
    const originals = new Map(fleet.roots);
    const release = vi.spyOn(fleet.instancedGeometries.get('sports')!, 'dispose');
    expect(await installCoachwork(fleet, 'coachwork.glb')).toBe(true);
    expect(release).toHaveBeenCalledOnce();
    expect(fleet.roots.size).toBe(originals.size);
    expect(fleet.roots.get('van')).toBe(originals.get('van'));
    const windscreenRay = new Raycaster();
    const towardRear = new Vector3(0, 0, -1);
    for (const id of ['sports', 'sedan', 'muscle', 'police', 'pickup', 'taxi', 'police_suv', 'wagon']) {
      const source = fleet.roots.get(id)!;
      const old = originals.get(id)!;
      expect(source).not.toBe(old);
      expect(old.parent).toBeNull();
      const bounds = new Box3().setFromObject(source, true);
      const before = new Box3().setFromObject(old, true);
      expect(Math.abs(bounds.min.y)).toBeLessThan(0.002);
      expect(Math.abs(bounds.max.z - before.max.z)).toBeLessThan(0.16);
      expect(Math.abs(bounds.min.z - before.min.z)).toBeLessThan(0.16);

      for (const wheel of ['FL', 'FR', 'RL', 'RR']) {
        const name = id + '_wheel_' + wheel;
        expect(
          source.getObjectByName(name)!.position.distanceTo(old.getObjectByName(name)!.position),
        ).toBeLessThan(0.001);
      }

      // The near window must leave the headrests visible. Test a ray from
      // in front of the car through the actual exported, single-sided panels.
      const cabin = source.getObjectByName(id + '_cabin')!;
      const cabinParts = new Set<string>();
      const heads = new Box3();
      cabin.traverse((node) => {
        const mesh = node as Mesh;
        if (!mesh.isMesh) return;
        const material = mesh.material as MeshStandardMaterial;
        cabinParts.add(material.name);
        if (material.name === 'leather') heads.setFromObject(mesh, true);
      });
      for (const partName of ['glass', 'tint', 'dial', 'leather', 'graphite'])
        expect(cabinParts.has(partName)).toBe(true);
      for (const x of [-0.38, 0.38]) {
        windscreenRay.set(new Vector3(x, heads.max.y - 0.035, 4), towardRear);
        const hit = windscreenRay.intersectObject(source, true)[0].object as Mesh;
        expect((hit.material as MeshStandardMaterial).name, id).toBe('leather');
      }
      const batch = fleet.instancedGeometries.get(id)!;
      const kind = batch.getAttribute('aPartKind');
      const color = batch.getAttribute('aPartColor');
      const pos = batch.getAttribute('position');
      const steer = batch.getAttribute('aWheelPivot');
      expect(pos.count / 3).toBeLessThanOrEqual(2400);
      const tags = Array.from({ length: kind.count }, (_, i) => kind.getX(i));
      const present = new Set(tags);
      for (const k of [part.paint, part.glass, part.headlight, part.taillight, part.tyre, part.trim])
        expect(present.has(k)).toBe(true);
      expect(source.userData.decals).toBe(1);
      const decals = batch.getAttribute('aDecalUv');
      expect(tags.some((k, i) => k === part.paint && decals.getX(i) > 0)).toBe(true);
      if (id === 'police' || id === 'police_suv') {
        expect(present.has(part.sirenRed)).toBe(true);
        expect(present.has(part.sirenBlue)).toBe(true);
      }
      const hubs = new Set<number>();
      for (let i = 0; i < pos.count; i++) {
        if (kind.getX(i) === part.tyre && steer.getZ(i) === 1) hubs.add(steer.getX(i));
      }
      expect(hubs.size).toBe(2);
      expect(color.getX(tags.indexOf(part.tyre))).toBeLessThan(0.1);
      expect(pos.getZ(tags.indexOf(part.headlight))).toBeGreaterThan(2);
      expect(pos.getZ(tags.indexOf(part.taillight))).toBeLessThan(-2);

      const car = fleet.createInstance(id, 0x2b66ef)!;
      expect(car.root.children).toHaveLength(1);
      expect(sportCars.has(id)).toBe(true);
      const drive = new SportDrive();
      const wheels = attachSportWheels(car.root, source, drive)!;
      const mesh = car.root.children[0] as Mesh;
      const moved = mesh.geometry.getAttribute('position');
      wheels.dent({ x: 0, z: 0, heading: 0 }, { x: 0.4, z: -2 }, 25);
      expect(moved.array.some((v, i) => v !== pos.array[i])).toBe(true);
      wheels.repair();
      expect(moved.array.every((v, i) => v === pos.array[i])).toBe(true);
      drive.wheels.fl.angle = Math.PI / 2;
      wheels.update(null);
      expect(tags.some((k, i) => k === part.tyre && moved.getY(i) !== pos.getY(i))).toBe(true);
      expect(tags.every((k, i) => k !== part.paint || moved.getY(i) === pos.getY(i))).toBe(true);
      wheels.dispose();
      expect(mesh.geometry).toBe(batch);
      car.dispose();
    }
    const unload = vi.spyOn(fleet.instancedGeometries.get('sports')!, 'dispose');
    fleet.dispose();
    expect(unload).toHaveBeenCalledOnce();
  });

  it('retains the entire original fleet when a pack is incomplete', async () => {
    const base = new VehicleGlbLibrary();
    const pack = new VehicleGlbLibrary();
    vi.spyOn(VehicleGlbLibrary, 'load').mockResolvedValue(pack);
    const car = new Group();
    base.roots.set('sports', car);
    pack.roots.set('sports', new Group());
    pack.instancedGeometries.set('sports', new BufferGeometry());
    expect(await installCoachwork(base, 'partial')).toBe(false);
    expect(base.roots.get('sports')).toBe(car);
    expect(pack.roots.size).toBe(0);
    base.dispose();
  });
});
