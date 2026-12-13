import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import * as GPU from 'three/webgpu';
import {
  ParticleSystem,
  WeatherSystem,
  PrintedConstruction,
  ShieldDomes,
  DecalSystem,
  VolumetricCloudLayer,
  DynamicFlashLights,
  FLASH_SLOTS,
  createStylizedRimController,
  applyBandedRimShader,
  addStylizedOutline,
  setStylizedOutlineSize,
  createReflectionPlane,
  addPlanarReflection,
} from '../src/index';

describe('Fresnel Engine v0.5.0 — ParticleSystem & WeatherSystem', () => {
  it('pools, updates, and expires soft & additive particles cleanly', () => {
    const scene = new THREE.Scene();
    const ps = new ParticleSystem(scene, 64, 64);

    ps.emitTireSmoke(0, 0, 0, 5, 0);
    ps.emitNitroFlame(0, 0.5, 0, 0, -1);
    ps.burst({ x: 1, y: 1, z: 1, count: 12, lifeMin: 0.2, lifeMax: 0.3, additive: true });
    ps.update(0.05);
    expect(ps.activeCount).toBe(14);

    // Advance well beyond max lifetime -> all particles should expire
    for (let i = 0; i < 40; i++) ps.update(0.05);
    expect(ps.activeCount).toBe(0);
    ps.dispose();
  });

  it('ramps WeatherSystem precipitation, wetness & visibility across modes', () => {
    const scene = new THREE.Scene();
    const weather = new WeatherSystem(scene, 64, 48);
    const cam = new THREE.Vector3(10, 4, 10);

    weather.setMode('clear', true);
    weather.update(0.016, cam);
    expect(weather.rainMesh.visible).toBe(false);
    expect(weather.snowMesh.visible).toBe(false);
    expect(weather.wetness).toBe(0);

    weather.setMode('storm');
    for (let i = 0; i < 40; i++) weather.update(0.05, cam, 3.0, 1.0);
    expect(weather.rainMesh.visible).toBe(true);
    expect(weather.rainIntensity).toBeGreaterThan(0.8);
    expect(weather.wetness).toBeGreaterThan(0.5);

    weather.setMode('snow', true);
    weather.update(0.05, cam);
    expect(weather.snowMesh.visible).toBe(true);
    expect(weather.rainMesh.visible).toBe(false);
    weather.dispose();
  });

  it('tracks PrintedConstruction progress, ShieldDomes sync & hit-flash, and DynamicFlashLights top-4 selection', () => {
    // 1. PrintedConstruction
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(2, 4, 2),
      new THREE.MeshStandardMaterial({ color: '#cccccc' }),
    );
    box.position.y = 2;
    const printed = new PrintedConstruction(box);
    expect(printed.height).toBeCloseTo(4, 2);
    // WebGPU/TSL: the classic source material becomes a node-material solid (print-cut shaderfx feature).
    expect((box.material as unknown as GPU.MeshStandardNodeMaterial).isNodeMaterial).toBe(true);
    printed.setProgress(0.5, 1.2);
    expect(printed.cutHeight).toBeGreaterThan(1.5);
    expect(printed.cutHeight).toBeLessThan(2.5);
    printed.dispose();

    // 2. ShieldDomes
    const domes = new ShieldDomes({ heightAt: () => 1.0 });
    domes.sync([{ id: 's1', x: 10, z: -5, radius: 12, charge: 1.0, up: true }], 0.5, 0.016);
    expect(domes.activeCount).toBe(1);
    expect(((domes.group.children[0] as THREE.Mesh).material as GPU.MeshBasicNodeMaterial).isNodeMaterial).toBe(true);
    domes.sync([{ id: 's1', x: 10, z: -5, radius: 12, charge: 0.7, up: true }], 0.6, 0.016);
    expect(domes.activeCount).toBe(1);
    expect(domes.hitLevel('s1')).toBeGreaterThan(0.9);
    domes.sync([], 0.7, 0.016);
    expect(domes.activeCount).toBe(0);
    domes.dispose();

    // 3. DynamicFlashLights selects brightest 4 and fades bursts cleanly
    const flashes = new DynamicFlashLights();
    const cam = new THREE.PerspectiveCamera(60, 1.6, 0.1, 200);
    cam.position.set(0, 10, 20);
    cam.lookAt(0, 0, 0);
    for (let i = 0; i < 6; i++) {
      flashes.flash(i * 2, 1, 0, '#ffaa44', 0.5 + i * 0.5, 8, 0.3);
    }
    flashes.update(cam, 0.016, 1.0);
    expect(flashes.activeSlots).toBe(FLASH_SLOTS);
    for (let i = 0; i < 30; i++) flashes.update(cam, 0.02, 1.0 + i * 0.02);
    expect(flashes.activeSlots).toBe(0);
  });

  it('applies Sign Off stylized banded-rim shader, welded screen-space outline, and planar reflection copies', () => {
    const root = new THREE.Group();
    const mat = new GPU.MeshLambertNodeMaterial({ color: '#4488ff' });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), mat);
    mesh.name = 'body';
    const fxMesh = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), mat);
    fxMesh.name = 'fx_slash';
    root.add(mesh, fxMesh);

    const rim = createStylizedRimController(0x99ccff, 0.6);
    rim.setSignal(1.5, 0.8);
    const flashes = new DynamicFlashLights();
    applyBandedRimShader(mat, rim, { wear: { value: 0.4 }, flashes });
    expect(mat.userData.fresnelStylized).toBe('banded-rim-flash');
    expect(mat.outputNode).toBeTruthy();

    setStylizedOutlineSize(1080);
    const outlines = addStylizedOutline(root);
    expect(outlines.length).toBe(1); // fx_slash is skipped
    expect(outlines[0].geometry.hasAttribute('outlineNormal')).toBe(true);

    const floorPlane = createReflectionPlane([0, 1, 0], 0, 1.8);
    floorPlane.strength.value = 0.5;
    const refs = addPlanarReflection(root, floorPlane);
    expect(refs.length).toBe(1);
    expect(refs[0].renderOrder).toBe(2);
  });

  it('spawns and expires pooled DecalSystem marks and updates VolumetricCloudLayer', () => {
    const scene = new THREE.Scene();
    const decals = new DecalSystem(scene, 32);
    decals.spawn({ kind: 'skid', x: 1, y: 0, z: 2, angle: 0.4, life: 1.0 });
    decals.spawn({ kind: 'scorch', x: 4, y: 0, z: -3, width: 2.5, life: 2.0 });
    decals.spawn({ kind: 'bullet', x: 0, y: 1.5, z: 0, nx: 1, ny: 0, nz: 0, life: 1.0 });
    expect(decals.activeCount).toBe(3);
    decals.update(1.2);
    expect(decals.activeCount).toBe(1);
    decals.update(1.2);
    expect(decals.activeCount).toBe(0);
    decals.dispose();

    const clouds = new VolumetricCloudLayer(scene, { coverage: 0.55, godRays: 0.7 });
    clouds.update(
      new THREE.Vector3(0, 10, 0),
      12.5,
      new THREE.Color(0x2255aa),
      new THREE.Color(0xaaccff),
      new THREE.Vector3(0.4, 0.7, 0.5).normalize(),
      new THREE.Color(0xfff0d0),
      0,
    );
    const groundMat = new THREE.MeshStandardMaterial({ color: '#668844' });
    clouds.injectCloudShadows(groundMat);
    expect(groundMat.customProgramCacheKey()).toContain('fresnel-cloudshadow');
    clouds.dispose();
  });
});
