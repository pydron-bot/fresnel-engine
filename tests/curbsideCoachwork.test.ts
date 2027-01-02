import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  Box3,
  Group,
  BufferGeometry,
  Raycaster,
  Scene,
  Texture,
  TextureLoader,
  Vector3,
  type Mesh,
  type MeshStandardMaterial,
} from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CAR_PART_KIND as part, VehicleGlbLibrary } from '../src/assets/vehicleGlb';
import { RoadGraph, TrafficSystem } from '../src/kits/urban/index';
import { compileNodeMaterial, wgslVertexInputs } from './fixtures/nodeShaders';
import { PerspectiveCamera } from 'three/webgpu';
import { loadFleet } from '../examples/curbside-city/coachwork';
import { ALL_VEHICLE_ARCHETYPES, isBike } from '../examples/curbside-city/vehicles';
import { sportCars, SportDrive } from '../examples/curbside-city/sportDrive';
import { attachSportWheels } from '../examples/curbside-city/sportWheels';

const root = 'examples/public/assets/curbside/';

afterEach(() => vi.restoreAllMocks());

describe('Curbside Blender coachwork', () => {
  it('loads the full fleet in one GLB without losing steering, paint, lamps or damage', async () => {
    vi.spyOn(TextureLoader.prototype, 'loadAsync').mockResolvedValue(new Texture());
    const reads = vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(async (url) => {
      const file = readFileSync(root + url.split('?')[0]);
      // Previous normal launch fetched both packs (2,353,992 bytes).
      if (url.startsWith('coachwork.glb')) expect(file.length).toBeLessThan(2298 * 1024);
      return new GLTFLoader().parseAsync(Uint8Array.from(file).buffer, '');
    });
    const { lib: fleet, coachwork } = await loadFleet(true, '', 'test', false);
    expect(coachwork).toBe(true);
    expect(reads).toHaveBeenCalledTimes(1);
    expect(reads).toHaveBeenCalledWith('coachwork.glb?v=test');
    const { lib: classic, coachwork: detailed } = await loadFleet(false, '', 'test', false);
    expect(detailed).toBe(false);
    const originals = classic.roots;
    expect(fleet.roots.size).toBe(ALL_VEHICLE_ARCHETYPES.length);
    for (const id of ALL_VEHICLE_ARCHETYPES) {
      const source = fleet.roots.get(id)!;
      const old = originals.get(id)!;
      expect(source.getObjectByName(id + (isBike(id) ? '_controls' : '_cabin')), id).toBeDefined();
      const before = new Box3().setFromObject(old, true);
      const bounds = new Box3().setFromObject(source, true);
      expect(Math.abs(bounds.min.y), id).toBeLessThan(0.002);
      expect(Math.abs(bounds.min.z - before.min.z), id).toBeLessThan(0.16);
      expect(Math.abs(bounds.max.z - before.max.z), id).toBeLessThan(0.16);
      for (const child of old.children.filter((c) => c.name.startsWith(id + '_wheel_'))) {
        expect(source.getObjectByName(child.name)!.position.distanceTo(child.position), child.name).toBeLessThan(
          0.001,
        );
      }
      expect(fleet.seatOf(id)?.toArray(), id).toEqual(classic.seatOf(id)?.toArray());
      const batch = fleet.instancedGeometries.get(id)!;
      const kind = batch.getAttribute('aPartKind');
      const present = new Set(Array.from({ length: kind.count }, (_, i) => kind.getX(i)));
      expect(kind.count / 3, id).toBeLessThanOrEqual(2400);
      const originalKind = classic.instancedGeometries.get(id)!.getAttribute('aPartKind');
      for (const k of new Set(Array.from({ length: originalKind.count }, (_, i) => originalKind.getX(i)))) {
        expect(present.has(k), id + ' part ' + k).toBe(true);
      }
      if (!isBike(id)) {
        expect(source.userData.decals, id).toBe(1);
        const uv = batch.getAttribute('aDecalUv');
        expect(
          Array.from({ length: uv.count }, (_, i) => uv.getX(i)).some((x) => x > 0),
          id,
        ).toBe(true);
      }
      const handle = fleet.createInstance(id, 0x2288aa)!;
      expect(handle.root.children, id).toHaveLength(1);
      const radius = handle.frontWheels[0].userData.wheelRadius;
      if (id === 'snowmobile') expect(radius).toBe(0);
      else expect(radius, id).toBeCloseTo(source.getObjectByName(id + '_wheel_FL')!.position.y, 5);
      const pivots = batch.getAttribute('aWheelPivot');
      const wheels = new Set<string>();
      for (let i = 0; i < pivots.count; i++) {
        if (pivots.getZ(i) !== 0) wheels.add([pivots.getX(i), pivots.getY(i), pivots.getZ(i)].join(':'));
      }
      for (const child of source.children.filter((c) => c.name.startsWith(id + '_wheel_'))) {
        const pivot = [child.position.x, child.position.z, child.name.includes('_wheel_F') ? 1 : -1].join(':');
        expect(wheels.has(pivot), child.name).toBe(true);
      }
      handle.dispose();
    }
    const windscreenRay = new Raycaster();
    const towardRear = new Vector3(0, 0, -1);
    for (const id of sportCars) {
      const source = fleet.roots.get(id)!;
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
      expect(hubs.size, id + ' ' + [...hubs]).toBe(2);
      expect(color.getX(tags.indexOf(part.tyre))).toBeLessThan(0.1);
      expect(pos.getZ(tags.indexOf(part.headlight))).toBeGreaterThan(1.85);
      expect(pos.getZ(tags.indexOf(part.taillight))).toBeLessThan(-1.85);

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
    classic.dispose();
    fleet.dispose();
    expect(unload).toHaveBeenCalledOnce();
  });

  it('rolls visible traffic by signed travel and keeps the phase with each car when packed or parked', async () => {
    vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementation(async () => {
      const file = readFileSync(root + 'coachwork.glb');
      return new GLTFLoader().parseAsync(Uint8Array.from(file).buffer, '');
    });
    const fleet = await VehicleGlbLibrary.load('coachwork.glb');
    const scene = new Scene();
    const graph = RoadGraph.createGrid({ cols: 3, rows: 3, spacing: 60, roadWidth: 11 });
    const traffic = new TrafficSystem(scene, graph, 3, () => 0, { seed: 42, parkedCount: 0 });
    traffic.attachVehicleArchetypes(new Map([['sports', fleet.instancedGeometries.get('sports')!]]));
    const { mesh } = traffic.archetypeBatches[0];
    const roll = mesh.geometry.getAttribute('aWheelRoll');
    const [forwards, backwards, stopped] = traffic.agents;
    for (const [i, agent] of traffic.agents.entries()) {
      agent.occupied = false;
      agent.sim.heading = 0;
      agent.sim.x = i * 50;
      agent.sim.z = 0;
      agent.sim.vx = 0;
      agent.sim.vz = [5, -5, 0][i];
      traffic.wake(agent);
    }
    traffic.update(0.04, 0.04);
    expect(forwards.speed).toBeGreaterThan(0);
    expect(backwards.speed).toBeLessThan(0);
    expect(stopped.speed).toBe(0);
    for (const [i, a] of traffic.agents.entries()) {
      const theta = (a.speed * 0.04) / 0.31;
      expect(roll.getX(i)).toBeCloseTo(Math.cos(theta), 5);
      expect(roll.getY(i)).toBeCloseTo(Math.sin(theta), 5);
      expect(roll.getZ(i)).toBeCloseTo(0.31, 5);
    }
    const reverse = roll.getY(1);
    traffic.setDrawRange(backwards.x, backwards.z, 4);
    traffic.refreshVisuals();
    expect(mesh.count).toBe(1);
    expect(roll.getY(0)).toBe(reverse);
    backwards.sim.vz = 0;
    traffic.wake(backwards);
    traffic.update(0.04, 0.08);
    expect(roll.getY(0)).toBe(reverse);
    for (const backend of ['glsl', 'wgsl'] as const) {
      const compiled = compileNodeMaterial(mesh, scene, new PerspectiveCamera(), backend);
      expect(compiled.vertex).toContain('aWheelRoll');
      if (backend === 'wgsl') expect(wgslVertexInputs(compiled.vertex)).toBeLessThanOrEqual(16);
    }
    traffic.dispose();
    fleet.dispose();
  });

  it('retains the entire original fleet when a pack is incomplete', async () => {
    const base = new VehicleGlbLibrary();
    const pack = new VehicleGlbLibrary();
    const read = vi.spyOn(VehicleGlbLibrary, 'load').mockResolvedValueOnce(pack).mockResolvedValueOnce(base);
    const car = new Group();
    base.roots.set('sports', car);
    pack.roots.set('sports', new Group());
    pack.instancedGeometries.set('sports', new BufferGeometry());
    const result = await loadFleet(true, 'art/', 'test', true);
    expect(result.coachwork).toBe(false);
    expect(result.lib).toBe(base);
    expect(read).toHaveBeenLastCalledWith('art/vehicles.glb?v=test', 'art/vehicle_decals.png?v=test', {
      decalMaxSize: 1024,
      // (Their pictures are let go of once they are on the card.)
      once: true,
    });
    expect(base.roots.get('sports')).toBe(car);
    expect(pack.roots.size).toBe(0);
    base.dispose();
  });
});
