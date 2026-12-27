/**
 * Curbside engine modules on node materials: every material is a `NodeMaterial` (no GLSL patches), and the TSL
 * graphs compile to WGSL and GLSL in Node for the real objects (instancing, lights, shadows), within WebGPU's
 * vertex-buffer and texture-binding limits.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CharacterBatch, CharacterBodies, characterSharedUniforms, ContactShadows, HeldWeapons } from '../src/assets/characterBatch';
import { MapCityBuilder, type CityMapFile } from '../src/world/cityMap';
import { CityBuilder } from '../src/world/city';
import { RoadGraph } from '../src/ai/roadGraph';
import { TrafficSystem } from '../src/ai/traffic';
import { buildTaggedArchetypeGeometry, VehicleGlbLibrary } from '../src/assets/vehicleGlb';
import { CarPartMaterial, carPartColor } from '../src/assets/carShading';
import { uniform } from 'three/tsl';
import { CrestOcean, DEFAULT_OCEAN_CASCADES } from '../src/webgpu/water/ocean';
import { fx } from '../src/webgpu/core/shaderfx';
import { buildNodeMaterial, compileNodeMaterial, wgslTextureBindings, wgslVertexInputs } from './fixtures/nodeShaders';
import { TEST_HELD_WEAPONS, TEST_TRAFFIC_PROFILE } from './fixtures/engineFixtures';
import { CurbsideRampMesh } from '../examples/curbside-city/rampMesh';
import { RAMP_SIZES } from '../src/physics/ramps';

function litScene(): { scene: THREE.Scene; camera: THREE.PerspectiveCamera } {
  const scene = new THREE.Scene();
  const sun = new THREE.DirectionalLight(0xffffff, 3);
  sun.castShadow = true;
  scene.add(sun, sun.target, new THREE.HemisphereLight(0x8899aa, 0x332211, 0.6));
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 900);
  camera.position.set(0, 20, 30);
  camera.lookAt(0, 0, 0);
  return { scene, camera };
}

/** Compile on both backends; return the WGSL. */
function compileBoth(object: THREE.Object3D, scene: THREE.Scene, camera: THREE.Camera): { vertex: string; fragment: string } {
  const glsl = compileNodeMaterial(object, scene, camera, 'glsl');
  expect(glsl.vertex.length).toBeGreaterThan(100);
  expect(glsl.fragment.length).toBeGreaterThan(100);
  return compileNodeMaterial(object, scene, camera, 'wgsl');
}

function vertexBuffers(mesh: THREE.Mesh): number {
  const sources = new Set<unknown>();
  for (const a of Object.values(mesh.geometry.attributes)) {
    sources.add((a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute ? (a as THREE.InterleavedBufferAttribute).data : a);
  }
  const inst = mesh as THREE.InstancedMesh;
  return sources.size + (inst.isInstancedMesh ? 1 + (inst.instanceColor ? 1 : 0) : 0);
}

function syntheticRig(): { rig: THREE.Group; clips: THREE.AnimationClip[] } {
  const rig = new THREE.Group();
  const hips = new THREE.Group();
  hips.name = 'hips';
  const chest = new THREE.Group();
  chest.name = 'chest';
  chest.position.set(0, 0.9, 0);
  const armR = new THREE.Group();
  armR.name = 'armR';
  armR.position.set(-0.22, 0.35, 0);
  hips.add(chest);
  chest.add(armR);
  rig.add(hips);
  const part = (w: number, h: number, slot: string, parent: THREE.Object3D, variant?: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.2), Object.assign(new THREE.MeshStandardMaterial({ color: 0x808080 }), { name: `ped_${slot}` }));
    if (variant !== undefined) m.userData.variant = variant;
    parent.add(m);
  };
  part(0.4, 0.5, 'shirt', chest);
  part(0.2, 0.1, 'accent', chest, 256 + 4);
  part(0.1, 0.5, 'shirt', armR);
  const q0 = new THREE.Quaternion().toArray();
  const q1 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.6).toArray();
  return { rig, clips: [new THREE.AnimationClip('Walk', 0.8, [new THREE.QuaternionKeyframeTrack('armR.quaternion', [0, 0.4, 0.8], [...q0, ...q1, ...q0])])] };
}

describe('CharacterBatch on TSL', () => {
  it('skins from the crowd texture, stores the instance transform per row and compiles on both backends', () => {
    const { scene, camera } = litScene();
    const batch = new CharacterBatch('', 'test', 4, 16, true);
    scene.add(batch.mesh);
    const { rig, clips } = syntheticRig();
    batch.useModel(rig, clips);
    const material = batch.mesh.material as THREE.NodeMaterial;
    expect(material.isNodeMaterial).toBe(true);
    expect(material.positionNode).toBeTruthy();
    expect(material.colorNode).toBeTruthy();
    expect(batch.mesh.customDepthMaterial).toBeUndefined();

    const a = batch.create({ shirt: '#4f7cc9', look: { hair: 0, hat: 2, back: 0, pattern: 4 } });
    const b = batch.create({ shirt: '#c94f4f', look: { hair: 1, hat: 0, back: 1, pattern: 5, face: 1 } });
    scene.add(a.root, b.root);
    a.root.position.set(3, 0, -2);
    b.root.position.set(-4, 0, 6);
    b.root.rotation.y = 1.2;
    a.update(0.1, 1.5);
    b.update(0.1, 0);
    a.flash();
    batch.flush();
    expect(batch.mesh.count).toBe(2);

    // Row layout: bones (2 × 4 texels: chest, armR), palette (8), misc (1), instance transform (4).
    const data = (batch as unknown as { data: Float32Array }).data;
    const rowTexels = (batch as unknown as { rowTexels: number }).rowTexels;
    const bones = 2;
    expect(rowTexels).toBe(bones * 4 + 8 + 1 + 4);
    const inst = new THREE.Matrix4();
    batch.mesh.getMatrixAt(1, inst);
    const row1 = data.subarray(rowTexels * 4, rowTexels * 8);
    expect(Array.from(row1.subarray((bones * 4 + 9) * 4, (bones * 4 + 13) * 4))).toEqual(Array.from(new Float32Array(inst.elements)));
    const misc = row1.subarray((bones * 4 + 8) * 4, (bones * 4 + 9) * 4);
    expect(Array.from(misc)).toEqual([0, 1, 0 + 16 * 1, 1 + 8 * 5]);
    const shirt = row1.subarray((bones * 4 + 2) * 4, (bones * 4 + 2) * 4 + 3);
    const c = new THREE.Color('#c94f4f');
    expect(Array.from(shirt)).toEqual(Array.from(new Float32Array([c.r, c.g, c.b])));

    const wgsl = compileBoth(batch.mesh, scene, camera);
    expect(wgsl.vertex).toMatch(/textureLoad/);
    expect(wgslTextureBindings(wgsl.fragment)).toBeLessThanOrEqual(8);
    expect(wgslVertexInputs(wgsl.vertex)).toBeLessThanOrEqual(16);
    expect(vertexBuffers(batch.mesh)).toBeLessThanOrEqual(8);

    // The shadow pass reuses positionNode: compile it with three's shadow-pass override material.
    const depth = new THREE.MeshBasicNodeMaterial();
    depth.positionNode = material.positionNode;
    expect(compileNodeMaterial(batch.mesh, scene, camera, 'wgsl', depth).vertex).toMatch(/textureLoad/);
    batch.dispose();
  });

  it('keeps CharacterBodies / ContactShadows / HeldWeapons APIs and shared lighting uniforms', () => {
    const { scene, camera } = litScene();
    const bodies = new CharacterBodies(scene, '', { bodies: ['a', 'b'], heldWeapons: TEST_HELD_WEAPONS });
    bodies.setLighting(0.75, '#ff0000', '#00ff00');
    expect(characterSharedUniforms.uNight.value).toBe(0.75);
    expect(characterSharedUniforms.uSkyTint.value.getHex()).toBe(0xff0000);
    bodies.setLighting(0);

    const cs = new ContactShadows(8);
    scene.add(cs.mesh);
    cs.begin();
    cs.add(1, 2, 0.3, 0.3, 0.3, 0.25, 0.5);
    cs.end();
    expect(cs.mesh.count).toBe(1);
    expect((cs.mesh.material as THREE.MeshBasicNodeMaterial).isNodeMaterial).toBe(true);
    compileBoth(cs.mesh, scene, camera);

    const held = new HeldWeapons('', 8, TEST_HELD_WEAPONS);
    const weapons = new THREE.Group();
    const pistol = new THREE.Group();
    pistol.name = TEST_HELD_WEAPONS[0].node;
    pistol.add(new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.1, 0.2), new THREE.MeshStandardMaterial({ color: 0x222222 })));
    weapons.add(pistol);
    held.useModel(weapons);
    scene.add(held.mesh);
    held.mesh.count = 1;
    compileBoth(held.mesh, scene, camera);
    bodies.dispose();
    cs.dispose();
    held.dispose();
  });
});

describe('CharacterBatch crowd growth on the velocity (motion blur) path', () => {
  // 6.4.0/6.5.0 crash on the high tier: three caches a clone of `instanceMatrix` per InstancedMesh when it builds the
  // velocity path and copies the live matrices into it after every object update. Growing the crowd swapped in a
  // bigger attribute + rebuilt the material, so the copy threw `RangeError: offset is out of bounds`.
  it('growing the crowd never replaces the instance matrices, rebuilds the material or breaks the previous-matrix copy', () => {
    const { scene, camera } = litScene();
    const batch = new CharacterBatch('', 'test', 4, 16, true);
    scene.add(batch.mesh);
    const { rig, clips } = syntheticRig();
    batch.useModel(rig, clips);
    const matrices = batch.mesh.instanceMatrix;
    const material = batch.mesh.material as THREE.Material;
    const version = material.version;

    for (const backend of ['wgsl', 'glsl'] as const) {
      const built = buildNodeMaterial(batch.mesh, scene, camera, backend, { velocity: true });
      expect(built.updateAfterNodes.length).toBeGreaterThan(0);
      for (const n of built.updateAfterNodes) n.updateAfter({ object: batch.mesh });
    }

    // 4 → 8 → 16 rows: the crowd data texture grows twice.
    for (let i = 0; i < 12; i++) {
      const m = batch.create({});
      m.root.position.set(i * 1.5 - 9, 0, 0);
      scene.add(m.root);
      m.update(0.1, 1);
    }
    batch.flush();
    expect(batch.mesh.count).toBe(12);
    expect((batch as unknown as { capacity: number }).capacity).toBe(16);

    // A rebuild (e.g. the post chain toggling motion blur) must still copy into a same-sized previous buffer.
    for (const backend of ['wgsl', 'glsl'] as const) {
      const built = buildNodeMaterial(batch.mesh, scene, camera, backend, { velocity: true });
      expect(() => {
        for (const n of built.updateAfterNodes) n.updateAfter({ object: batch.mesh });
      }).not.toThrow();
    }
    // The invariant behind it: the attribute is allocated at max capacity once and never swapped or rebuilt.
    expect(batch.mesh.instanceMatrix).toBe(matrices);
    expect(matrices.count).toBe(16);
    expect(material.version).toBe(version);
    batch.dispose();
  });
});

describe('city builders on node materials', () => {
  const map = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../examples/public/assets/curbside/maps/city.json'), 'utf8')) as CityMapFile;

  it('MapCityBuilder: wet asphalt / facade AO / tinted neon are shader features; every object compiles', () => {
    const { scene, camera } = litScene();
    const city = new MapCityBuilder(scene, map);
    const ids = new Set<string>();
    let sprites = 0;
    const objects: THREE.Object3D[] = [];
    scene.traverse((o) => {
      const mat = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (!mat || Array.isArray(mat)) return;
      expect((mat as THREE.NodeMaterial).isNodeMaterial, `${o.name} ${mat.type}`).toBe(true);
      expect(mat.onBeforeCompile).toBe(THREE.Material.prototype.onBeforeCompile);
      fx(mat as THREE.NodeMaterial).ids().forEach((id) => ids.add(id));
      if ((o as THREE.Sprite).isSprite) sprites++;
      objects.push(o);
    });
    // v6.5.0: the facades' living windows and dawn mist (worldLight.ts); v6.6.0: their wall breaches (breachScars.ts);
    // v6.6.2: their specular anti-aliasing (surfaceFx.ts `footprintSpecularAaFeature`); a district without power (worldLight.ts `addPowerCut`).
    expect([...ids].sort()).toEqual(['breach-scars', 'city-ground-ao', 'city-tinted-emissive', 'city-wet-asphalt', 'footprint-spec-aa', 'living-windows', 'morning-mist', 'power-cut']);
    expect(sprites).toBe(2); // fountain spray + steam vents
    // One of each material kind (the city has ~60 objects; compiling all of them twice takes a while).
    const seen = new Set<THREE.Material>();
    for (const o of objects) {
      const mat = (o as THREE.Mesh).material as THREE.Material;
      if (seen.has(mat)) continue;
      seen.add(mat);
      const wgsl = compileNodeMaterial(o, scene, camera, 'wgsl');
      expect(wgslTextureBindings(wgsl.fragment), o.name).toBeLessThanOrEqual(12);
    }
    for (const o of objects.filter((x) => fx((x as THREE.Mesh).material as THREE.NodeMaterial).ids().length > 0)) {
      compileNodeMaterial(o, scene, camera, 'glsl');
    }

    // update(): uniforms + animated sprite positions.
    const spray = city.group.getObjectByName('city-fountain-spray') as THREE.Sprite;
    const attr = spray.userData.pointPositions as THREE.InstancedBufferAttribute;
    const v0 = attr.version;
    city.update(3.2, 0.8, 0.9);
    expect(attr.version).toBeGreaterThan(v0);
    expect(spray.count).toBe(city.fountainCount * 16 + city.sprinklerCount * 12);
    city.dispose();
  });

  it('CityBuilder grid city compiles with the wet-asphalt feature', () => {
    const { scene, camera } = litScene();
    const graph = RoadGraph.createGrid({ cols: 3, rows: 3, spacing: 60, roadWidth: 11 });
    const city = new CityBuilder(scene, graph, { cols: 3, rows: 3, spacing: 60 });
    const road = city.group.children[0] as THREE.Mesh;
    expect(fx(road.material as THREE.NodeMaterial).ids()).toEqual(['city-wet-asphalt']);
    compileBoth(road, scene, camera);
    city.update(1, 0.6, 1);
    city.dispose();
  });
});

describe('vehicles on node materials', () => {
  /** A tiny vertex-tagged archetype (paint body + steered wheel + headlight) as `VehicleGlbLibrary` builds them. */
  function tagged(): THREE.BufferGeometry {
    const root = new THREE.Group();
    root.name = 'coupe';
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.8, 4.2), Object.assign(new THREE.MeshStandardMaterial({ color: 0xffffff }), { name: 'paint' }));
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.25, 8), Object.assign(new THREE.MeshStandardMaterial({ color: 0x111111 }), { name: 'tyre' }));
    wheel.name = 'coupe_wheel_FL';
    wheel.position.set(0.8, 0.35, 1.3);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.1, 0.05), Object.assign(new THREE.MeshStandardMaterial({ color: 0xffffff }), { name: 'headlight' }));
    root.add(body, wheel, head);
    const geo = buildTaggedArchetypeGeometry(root);
    expect(geo).toBeTruthy();
    return geo!;
  }

  it('traffic GLB archetypes: one CarPartMaterial draw each, ≤ 8 vertex buffers, compiles on both backends', () => {
    const { scene, camera } = litScene();
    const graph = RoadGraph.createGrid({ cols: 3, rows: 3, spacing: 60, roadWidth: 11 });
    const traffic = new TrafficSystem(scene, graph, 6, () => 0, { profile: TEST_TRAFFIC_PROFILE, parkedCount: 2, seed: 7 });
    const geo = tagged();
    expect((geo.getAttribute('aPartKind') as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute).toBe(true);
    traffic.attachVehicleArchetypes(new Map([['car', geo]]), null);
    traffic.update(0.05, 1, new THREE.Vector3(), 1);
    const batch = scene.children.find((o) => (o as THREE.Mesh).material instanceof CarPartMaterial) as THREE.InstancedMesh;
    expect(batch).toBeTruthy();
    expect(vertexBuffers(batch)).toBeLessThanOrEqual(8);
    const wgsl = compileBoth(batch, scene, camera);
    expect(wgslVertexInputs(wgsl.vertex)).toBeLessThanOrEqual(16);
    traffic.dispose();
  });

  it('composites decals as mix(paint, decal.rgb, decal.a × 0.92)', () => {
    const { scene, camera } = litScene();
    const geo = tagged();
    const decals = new THREE.DataTexture(new Uint8Array(16), 2, 2);
    decals.needsUpdate = true;
    const m = new THREE.MeshStandardNodeMaterial();
    m.colorNode = carPartColor(uniform(new THREE.Color(1, 0, 0)), decals);
    const mesh = new THREE.Mesh(geo, m);
    scene.add(mesh);
    const f = compileNodeMaterial(mesh, scene, camera, 'wgsl').fragment;
    // The paint uniform is mix's FIRST argument (TSL's chained `t.mix(a, b)` would put it last).
    expect(f).toMatch(/mix\( object\.nodeUniform\d+, \w+\.xyz, \( \w+\.w \* 0\.92 \) \)/);
  });

  it('single-draw hero cars and civic batches compile; proxies keep the plain-material API', () => {
    const { scene, camera } = litScene();
    const lib = new VehicleGlbLibrary();
    const geo = tagged();
    (lib as unknown as { roots: Map<string, THREE.Object3D> }).roots.set('coupe', new THREE.Group());
    lib.instancedGeometries.set('coupe', geo);
    const inst = lib.createInstance('coupe', 0x2dd4bf)!;
    expect(inst.paintMats[0]).toBeInstanceOf(THREE.MeshStandardMaterial);
    inst.paintMats[0].color.setHex(0xff0000);
    inst.frontWheels[0].rotation.y = 0.4;
    scene.add(inst.root);
    const mesh = inst.root.children[0] as THREE.Mesh;
    mesh.onBeforeRender(undefined as never, scene, camera, mesh.geometry, mesh.material as THREE.Material, null as never);
    compileBoth(mesh, scene, camera);
    const civic = new THREE.InstancedMesh(geo, lib.createBatchMaterial(0xc3191c), 2);
    scene.add(civic);
    compileBoth(civic, scene, camera);
    // 6.5.1: every single-draw car shares one node material (a new police / SWAT car or a carjacked ride builds no
    // node graph after warm-up); its per-car values are object-group uniforms set per draw from the proxies.
    const other = lib.createInstance('coupe', 0x1b1f27)!;
    const otherMesh = other.root.children[0] as THREE.Mesh;
    expect(otherMesh.material).toBe(mesh.material);
    const u = (lib as unknown as { singleCar: { u: { paint: { value: THREE.Color }; steer: { value: number } } } }).singleCar.u;
    otherMesh.onBeforeRender(undefined as never, scene, camera, otherMesh.geometry, otherMesh.material as THREE.Material, null as never);
    expect(u.paint.value.getHex()).toBe(0x1b1f27);
    expect(u.steer.value).toBe(0);
    mesh.onBeforeRender(undefined as never, scene, camera, mesh.geometry, mesh.material as THREE.Material, null as never);
    expect(u.paint.value.getHex()).toBe(0xff0000);
    expect(u.steer.value).toBeCloseTo(0.4);
    inst.dispose();
    // Disposing one car leaves the shared material alone.
    let disposed = false;
    (mesh.material as THREE.Material).addEventListener('dispose', () => { disposed = true; });
    other.dispose();
    expect(disposed).toBe(false);
    lib.dispose();
    expect(disposed).toBe(true);
  });
});

describe('CrestOcean', () => {
  it('CPU sampling is the analytic 4-cascade Gerstner field (unchanged from the WebGL CrestWaveField)', () => {
    const ocean = new CrestOcean({ waterLevel: -0.35, chopScale: 0.95 });
    const x = 12.5, z = -40.25, t = 7.3;
    let h = -0.35, dx = 0, dz = 0, jac = 1;
    for (const c of DEFAULT_OCEAN_CASCADES) {
      const len = Math.hypot(c.dirX, c.dirZ);
      const ux = c.dirX / len, uz = c.dirZ / len;
      const k = (Math.PI * 2) / c.wavelength;
      const a = c.amplitude * 0.95;
      const ph = k * (ux * x + uz * z) - c.speed * t;
      h += a * Math.sin(ph);
      dx += ux * k * a * Math.cos(ph);
      dz += uz * k * a * Math.cos(ph);
      jac -= c.steepness * k * a * Math.sin(ph);
    }
    const s = ocean.sample(x, z, t);
    expect(s.height).toBeCloseTo(h, 12);
    expect(s.foam).toBeCloseTo(Math.min(1, Math.max(0, 1 - jac)), 12);
    expect(s.normal.x).toBeCloseTo(new THREE.Vector3(-dx, 1, -dz).normalize().x, 12);
  });

  it('builds a transparent node-material sea that compiles on both backends', () => {
    const { scene, camera } = litScene();
    const ocean = new CrestOcean({ waterLevel: -0.35 });
    const { mesh, uniforms } = ocean.createMesh({ size: 200, segments: 8 });
    scene.add(mesh);
    uniforms.uTime.value = 3;
    uniforms.uSunDir.value.set(0, 1, 0);
    expect(mesh.position.y).toBe(-0.35);
    const wgsl = compileBoth(mesh, scene, camera);
    expect(wgslTextureBindings(wgsl.fragment)).toBe(0);
  });

});

describe('Curbside stunt ramps on node materials', () => {
  it('Curbside stunt ramps: painted wedges and approach chevrons are instanced node materials that compile on both backends', () => {
    const { scene, camera } = litScene();
    const ramps = [
      { kind: 'ramp' as const, x: 0, z: 0, heading: 0.4, ...RAMP_SIZES.ramp },
      { kind: 'kicker' as const, x: 12, z: 5, heading: -1.2, ...RAMP_SIZES.kicker },
    ];
    const rm = new CurbsideRampMesh(scene, ramps);
    rm.update(2, 0.8, 0, 0);
    expect(rm.wedges.count).toBe(2);
    expect(rm.chevrons.count).toBe(6);
    expect(rm.chevrons.visible).toBe(true);
    for (const mesh of [rm.wedges, rm.chevrons]) {
      expect((mesh.material as THREE.Material & { isNodeMaterial?: boolean }).isNodeMaterial).toBe(true);
      expect(vertexBuffers(mesh)).toBeLessThanOrEqual(8);
      const wgsl = compileBoth(mesh, scene, camera);
      expect(wgslVertexInputs(wgsl.vertex)).toBeLessThanOrEqual(8);
    }
    // Far from every ramp: the chevrons don't draw. No ramps at all: nothing draws.
    rm.update(3, 0, 900, 900);
    expect(rm.chevrons.visible).toBe(false);
    const none = new CurbsideRampMesh(new THREE.Scene(), []);
    expect(none.wedges.visible || none.chevrons.visible).toBe(false);
    rm.useGlbModels();
    expect(rm.wedges.parent).toBeNull();
    rm.dispose();
    none.dispose();
  });
});
