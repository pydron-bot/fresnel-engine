/**
 * What the loading screen compiles must be all that play needs. A batch the camera draws only part of has a twin, and a
 * twin made again in play (the batch gained colours, or another attribute) is another shader: a stall the moment the
 * first dog trots into view. Every batch the game culls by name is warmed with nothing about, then used.
 */
import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DogPackSystem, RoadGraph, SeagullFlockSystem, SidewalkCrowdSim, WildlifeHerdSystem } from '../src/kits/urban/index';
import { ContactShadows, HeldWeapons } from '../src/assets/characterBatch';
import { DebrisSystem } from '../src/physics/debris';
import { CarPartDebris } from '../src/vfx/carDebris';
import { InstanceCuller } from '../src/webgpu/core/instanceCuller';
import { StreetFronts } from '../examples/curbside-city/facades';
import { CurbsideFracture } from '../examples/curbside-city/fracture';
import { SceneProps } from '../examples/curbside-city/placeLife';
import { buildSearchlightHousings } from '../examples/curbside-city/worldFx';
import { VIEW_CULLED } from '../examples/curbside-city/viewCull';
import type { PlanBuilding } from '../examples/curbside-city/cityPlan';
import { TEST_SPECIES } from './fixtures/engineFixtures';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const load = async (file: string) => {
  const b = readFileSync(`examples/public/assets/curbside/${file}.glb`);
  return (await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '')).scene;
};

it('compiles behind the loading screen every culled batch that play will draw', async () => {
  const ctx = new Proxy({}, { get: () => () => undefined, set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
  const scene = new THREE.Scene();
  const graph = RoadGraph.createGrid({ cols: 3, rows: 3 });
  const dogs = new DogPackSystem(scene, new SidewalkCrowdSim(graph, 2).network, 4, 1);
  const gulls = new SeagullFlockSystem(scene, 4);
  const herd = new WildlifeHerdSystem(scene, graph, true, { species: TEST_SPECIES });
  const poses = new THREE.Group();
  for (const sp of TEST_SPECIES) {
    for (const name of [sp.poses?.base ?? sp.id, sp.poses?.stride, sp.poses?.graze, sp.poses?.rear, sp.poses?.fly]) {
      if (!name || poses.getObjectByName(name)) continue;
      const node = new THREE.Group();
      node.name = name;
      node.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
      poses.add(node);
    }
  }
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockResolvedValue({ scene: poses, animations: [] } as never);
  await herd.upgradeFromGlb('wildlife.glb');
  vi.restoreAllMocks();

  // No building has a street here until the player drives to one.
  const lot: PlanBuilding = { minX: 989, maxX: 1011, minZ: -5.5, maxZ: 5.5, lot: 1, tint: 0, street: 15, height: 12, district: 'downtown' };
  const fronts = new StreetFronts(scene, [lot, { ...lot, lot: 2, minZ: 20, maxZ: 31 }]);
  fronts.install(await load('facades'), new THREE.Texture());
  const fracture = new CurbsideFracture(scene, true, () => 0);
  expect(fracture.setParts(await load('fracture'))).toBe(true);
  const parts = new CarPartDebris();
  expect(parts.setParts(await load('debris'))).toBe(true);
  const chunks = new DebrisSystem(scene, { maxChunks: 16 });
  const things = new SceneProps(scene);
  scene.add(parts.mesh, new HeldWeapons().mesh, new ContactShadows(8).mesh, buildSearchlightHousings([{ x: 0, y: 20, z: 0 }] as never)!);

  type Fn = (...a: unknown[]) => void;
  let draw: Fn | null = null;
  const cull = new InstanceCuller({ getRenderObjectFunction: () => draw, setRenderObjectFunction: (f: Fn) => { draw = f; }, renderObject: () => {} } as never);
  cull.watch(scene, (m) => VIEW_CULLED.test(m.name) && { pad: 0.3 }, { depth: 2 });
  cull.prewarm()();
  const twins = () => new Map(cull.registered.map((m) => [m.name, m.children.filter((c) => c.name.includes('view culled'))]));
  const warm = twins();
  expect([...warm.keys()].map((n) => n.replace(/[ -]\w+$/, '')).filter((n, i, a) => a.indexOf(n) === i)).toEqual(expect.arrayContaining(['StreetFronts', 'dogs', 'seagulls', 'wildlife', 'curbside-fracture', 'fe-car', 'fresnel', 'scene', 'searchlight', 'held', 'contactShadows']));
  for (const [name, t] of warm) expect(t, name).toHaveLength(1);

  // Play: everything there is comes out.
  for (let i = 0; i < 90; i++) {
    dogs.update(0.05, 0, 0, [], [], [], () => 0);
    herd.update(0.05, i % 24, 0, { x: 0, z: 0, yaw: 0, speed: 0, inCar: false }, () => 0);
  }
  gulls.update(1, 0, 0);
  fronts.update(new THREE.Vector3(1000, 2, 12), 0, true, [], 0.05);
  fracture.preview(0, 0, 0, 1);
  fracture.frame(0.02, { minX: -60, maxX: 60, minZ: -60, maxZ: 60 });
  parts.burst(0, 0, 1, 0, 0, 9);
  parts.update(0.02);
  chunks.spawnExplosion({ x: 0, y: 1, z: 0 });
  chunks.update(0.02);
  things.begin();
  things.box(0, 0, 0, 0, 1, 1, 1, 0xff0000);
  things.cone(0, 0, 0);
  things.end();
  expect(dogs.standMesh.count + dogs.strideMesh.count).toBe(4);
  expect(fronts.counts.filter((n) => n > 0).length).toBeGreaterThan(5);

  const camera = new THREE.PerspectiveCamera();
  cull.begin(camera);
  for (const [name, t] of twins()) {
    expect(t[0], name).toBe(warm.get(name)![0]);
    // And with colours or without, as it was compiled.
    expect(!!(t[0] as THREE.InstancedMesh).instanceColor, name).toBe(!!cull.registered.find((m) => m.name === name)!.instanceColor);
  }
});
