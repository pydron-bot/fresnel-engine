import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { ARTICULATED_BODY } from '../../src/physics/articulatedBody';
import { ClusteredLightManager, CLUSTERED_LIGHTING_ID } from '../../src/webgpu/lighting/clusteredLights';
import { fx } from '../../src/webgpu/core/shaderfx';
import { createCloakMaterial, createSlagMaterial, createTerrainMaterial } from '../../examples/tethered/src/client/materials';
import { FloodlightShafts } from '../../examples/tethered/src/client/floodlights';
import { buildFrame } from '../../examples/tethered/src/client/models';
import { TetherDmsRagdollPool } from '../../examples/tethered/src/client/dmsRagdoll';
import { OrbitalBackdrop } from '../../examples/tethered/src/client/orbit';
import { RoleFx } from '../../examples/tethered/src/client/rolefx';
import { VehicleFx } from '../../examples/tethered/src/client/vehiclefx';
import { dressMap, type Kit } from '../../examples/tethered/src/kit/dress';
import { makeMap } from '../../examples/tethered/src/sim/map';
import { World, type Player } from '../../examples/tethered/src/sim/world';

describe('TETHER Phase 2 visuals & rendering systems', () => {
  it('builds TSL slag, terrain, and cloak materials cleanly with optional clustered lighting', () => {
    const uTime = uniform(1.5);
    const slag = createSlagMaterial(uTime);
    expect(slag).toBeInstanceOf(THREE.MeshStandardNodeMaterial);
    expect(slag.colorNode).toBeTruthy();
    expect(slag.emissiveNode).toBeTruthy();
    expect(slag.roughnessNode).toBeTruthy();

    const clustered = new ClusteredLightManager({ zNear: 0.1, zFar: 220, tier: 'high' });
    const terrain = createTerrainMaterial(-2, 18, clustered);
    expect(terrain).toBeInstanceOf(THREE.MeshStandardNodeMaterial);
    expect(terrain.colorNode).toBeTruthy();
    expect(terrain.roughnessNode).toBeTruthy();
    expect(fx(terrain).has(CLUSTERED_LIGHTING_ID)).toBe(true);

    const cloakAlly = createCloakMaterial(true, uTime);
    const cloakEnemy = createCloakMaterial(false, uTime);
    expect(cloakAlly.transparent).toBe(true);
    expect(cloakEnemy.transparent).toBe(true);
    expect(cloakAlly.colorNode).toBeTruthy();
    expect(cloakEnemy.colorNode).toBeTruthy();

    slag.dispose();
    terrain.dispose();
    cloakAlly.dispose();
    cloakEnemy.dispose();
    clustered.dispose();
  });

  it('creates and disposes FloodlightShafts oriented toward target points', () => {
    const shafts = new FloodlightShafts(0xffdda6, 13, 0.22);
    const mesh = shafts.add(new THREE.Vector3(0, 10, 0), new THREE.Vector3(0, 0, 0));
    expect(shafts.group.children.length).toBe(1);
    expect(mesh.position.y).toBe(10);
    expect(mesh.castShadow).toBe(false);
    shafts.clear();
    expect(shafts.group.children.length).toBe(0);
    shafts.dispose();
  });

  it('attaches Fresnel shield uniforms and sculpted plasma blade on box fallback frames', () => {
    const frame = buildFrame(0, false);
    expect(frame.shieldU).toBeDefined();
    expect(frame.shieldU?.charge.value).toBeDefined();
    expect(frame.shieldU?.hit.value).toBeDefined();
    expect(frame.shieldU?.time.value).toBeDefined();
    // Hilt + guard + core + outer energy sheath.
    expect(frame.blade.children.length).toBeGreaterThanOrEqual(4);
    for (const m of frame.mats) m.dispose();
  });

  it('supports tier-scaled ragdoll pools, wall push-out callbacks, and arcCombo impulses', () => {
    const scene = new THREE.Scene();
    const pushOut = vi.fn((p: { x: number; y: number; z: number }, r: number) => {
      if (p.x < 10 + r) p.x = 10 + r;
    });
    const pool = new TetherDmsRagdollPool(scene, () => 0, 6, pushOut);
    const boxes = scene.getObjectByName('ragdoll_boxes') as THREE.InstancedMesh;
    expect(boxes.instanceMatrix.count).toBe(6 * 13);

    pool.spawn({ pos: { x: 10, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, team: 0 } as Player, { x: 12, y: 0, z: 0 }, 'arcCombo');
    for (let i = 0; i < 6; i++) pool.update(1 / 60);
    expect(pushOut).toHaveBeenCalled();
    const m = new THREE.Matrix4();
    const pelvis = new THREE.Vector3();
    boxes.getMatrixAt(0, m);
    pelvis.setFromMatrixPosition(m);
    expect(pelvis.x).toBeGreaterThanOrEqual(10);

    // Clamping lower bound (min 2) and upper bound (max 8).
    const smallScene = new THREE.Scene();
    const smallPool = new TetherDmsRagdollPool(smallScene, () => 0, 1);
    expect((smallScene.getObjectByName('ragdoll_boxes') as THREE.InstancedMesh).instanceMatrix.count).toBe(2 * 13);
    const bigScene = new THREE.Scene();
    const bigPool = new TetherDmsRagdollPool(bigScene, () => 0, 16);
    expect((bigScene.getObjectByName('ragdoll_boxes') as THREE.InstancedMesh).instanceMatrix.count).toBe(8 * 13);

    pool.dispose();
    smallPool.dispose();
    bigPool.dispose();
  });

  it('dresses maps with MeshStandardNodeMaterial and clustered lighting when clustered manager is supplied', () => {
    const map = makeMap('yard');
    const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    const dummySurf = { info: { tile: 4, tint: true }, albedo: tex, normal: tex, orm: tex };
    const kit: Kit = {
      surfaces: {
        concrete: dummySurf,
        cladding: dummySurf,
        tread: dummySurf,
        plate: dummySurf,
        grating: dummySurf,
        corrugated: dummySurf,
        tank: dummySurf,
      },
      pieces: {},
    };
    const clustered = new ClusteredLightManager({ zNear: 0.1, zFar: 220, tier: 'high' });
    const group = dressMap(map, kit, { detailed: false, clustered });
    let nodeMats = 0;
    let clusteredCount = 0;
    group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const m = (o as THREE.Mesh).material;
        if (m instanceof THREE.MeshStandardNodeMaterial) {
          nodeMats++;
          if (fx(m).has(CLUSTERED_LIGHTING_ID)) clusteredCount++;
        }
      }
    });
    expect(nodeMats).toBeGreaterThan(0);
    expect(clusteredCount).toBe(nodeMats);
    tex.dispose();
    clustered.dispose();
  });

  it('switches OrbitalBackdrop moods cleanly without shader rebuilds', () => {
    const noopCtx = {
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      globalAlpha: 1,
      fillRect() {},
      beginPath() {},
      arc() {},
      fill() {},
      moveTo() {},
      lineTo() {},
      stroke() {},
      createLinearGradient() { return { addColorStop() {} }; },
      createRadialGradient() { return { addColorStop() {} }; },
      createImageData(w: number, h: number) { return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; },
      putImageData() {},
    };
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => noopCtx }) });
    try {
      const orbit = new OrbitalBackdrop(true, 'twilight');
      expect(() => orbit.setMood('dust')).not.toThrow();
      expect(() => orbit.setMood('storm')).not.toThrow();
      expect(() => orbit.setMood('twilight')).not.toThrow();
      orbit.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('drives VehicleFx plumes/brakes and RoleFx sentry recoil and disposes cleanly', () => {
    const scene = new THREE.Scene();
    const map = makeMap('rift');
    const w = new World(map);
    const roleFx = new RoleFx(scene);
    const vehFx = new VehicleFx(scene);
    w.sentries.push({ id: 1, owner: 0, team: 0, pos: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, health: 100, born: 0, refireT: 0, target: -1, targetT: 0, dead: false });
    roleFx.update(w, [], 0, 1.0, false);
    expect(() => roleFx.recoil(1)).not.toThrow();
    roleFx.update(w, [], 0, 1.1, false);
    vehFx.update(w, 1, 1.0, () => {});
    expect(() => roleFx.dispose()).not.toThrow();
    expect(() => vehFx.dispose()).not.toThrow();
  });
});
