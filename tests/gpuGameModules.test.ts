/**
 * Wave A (WebGPU/TSL migration of the alpine / collision engine modules): CPU-side logic and TSL wiring checks.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import {
  AssetLibrary,
  evalGerstner,
  FoliageSystem,
  GERSTNER_WAVES,
  gerstnerWaveScale,
  NODE_WAVE_MATH,
  NUMBER_WAVE_MATH,
  PointSpriteCloud,
  ParticleSystem,
  TerrainSystem,
  WaterSurface,
  WeatherSystem,
  WindField,
  type WaveMath,
} from '../src/index';
import {
  VehicleActor,
} from '../src/kits/vehicles/index';
import { cloneFeatures, fx, fxOf } from '../src/webgpu/core/shaderfx';
import { SILHOUETTE_RIM_ID } from '../src/webgpu/materials/surfaceFx';

/** The pre-migration GLSL/CPU wave table, kept verbatim: the migration must not change the lake. */
const LEGACY_WAVES = [
  [0.88, 0.47, 0.11, 0.24, 1.45],
  [-0.52, 0.85, 0.08, 0.36, 1.75],
  [0.34, -0.94, 0.055, 0.58, 2.1],
  [-0.91, -0.41, 0.038, 0.86, 2.55],
  [0.71, 0.70, 0.022, 1.35, 3.1],
  [-0.25, 0.97, 0.015, 1.95, 3.6],
];

function legacyHeight(x: number, z: number, t: number, wind: number, level: number): number {
  const s = 0.45 + 0.65 * Math.min(2, Math.max(0, wind));
  let y = level;
  for (const [dx, dz, amp, freq, speed] of LEGACY_WAVES) y += amp * s * Math.sin((x * dx + z * dz) * freq + t * speed);
  return y;
}

describe('Gerstner water: one wave routine for CPU and GPU', () => {
  it('keeps the legacy 6-wave table and wind scale', () => {
    expect(GERSTNER_WAVES.map((w) => [w.dx, w.dz, w.amp, w.freq, w.speed])).toEqual(LEGACY_WAVES);
    expect(gerstnerWaveScale(0.85)).toBeCloseTo(0.45 + 0.65 * 0.85, 12);
    expect(gerstnerWaveScale(-1)).toBe(0.45);
    expect(gerstnerWaveScale(5)).toBeCloseTo(1.75, 12);
  });

  it('waveHeightAt matches the legacy formula exactly', () => {
    const water = new WaterSurface(new THREE.Scene(), { waterLevel: 0.7, size: 30, segments: 4, reflections: false });
    for (let i = 0; i < 50; i++) {
      const x = Math.sin(i * 1.7) * 40, z = Math.cos(i * 0.9) * 40, t = i * 0.37, wind = (i % 7) * 0.33;
      expect(water.waveHeightAt(x, z, t, wind)).toBeCloseTo(legacyHeight(x, z, t, wind, 0.7), 12);
    }
    water.dispose();
  });

  it('feeds the GPU the same wave scale and time (uniform parity) and builds the displacement from the table', () => {
    const water = new WaterSurface(new THREE.Scene(), { size: 30, segments: 4, reflections: false });
    water.update(12.5, 1.3, new THREE.Vector3(0, 1, 0), new THREE.Color(1, 1, 1), new THREE.Color(0, 0, 1), new THREE.Color(1, 1, 1), undefined, 0.4);
    expect(water.uniforms.uTime.value).toBe(12.5);
    expect(water.uniforms.uWaveScale.value).toBe(gerstnerWaveScale(1.3));
    expect(water.uniforms.uRain.value).toBe(0.4);
    expect(water.material.positionNode).toBeTruthy();
    expect(water.material.outputNode).toBeTruthy();
    // The GPU path is the same generic routine with TSL arithmetic: one sin/cos per wave, constants from the table.
    const consts: number[] = [];
    let sines = 0;
    const tracing: WaveMath<unknown> = {
      ...NODE_WAVE_MATH,
      num: (v) => { consts.push(v); return NODE_WAVE_MATH.num(v); },
      sin: (a) => { sines++; return NODE_WAVE_MATH.sin(a); },
    };
    const n = NODE_WAVE_MATH.num(1);
    evalGerstner(tracing, n, n, n, n);
    expect(sines).toBe(GERSTNER_WAVES.length);
    for (const w of GERSTNER_WAVES) for (const k of [w.dx, w.dz, w.amp, w.freq, w.speed]) expect(consts).toContain(k);
    water.dispose();
  });

  it('returns the analytic slope (finite-difference check) and non-negative crest energy', () => {
    const s = gerstnerWaveScale(1);
    for (const [x, z, t] of [[3, 4, 0.5], [-20, 7, 3.2], [11, -9, 8.8]]) {
      const c = evalGerstner(NUMBER_WAVE_MATH, x, z, t, s);
      const e = 1e-4;
      const gx = (evalGerstner(NUMBER_WAVE_MATH, x + e, z, t, s).y - evalGerstner(NUMBER_WAVE_MATH, x - e, z, t, s).y) / (2 * e);
      const gz = (evalGerstner(NUMBER_WAVE_MATH, x, z + e, t, s).y - evalGerstner(NUMBER_WAVE_MATH, x, z - e, t, s).y) / (2 * e);
      expect(c.gx).toBeCloseTo(gx, 6);
      expect(c.gz).toBeCloseTo(gz, 6);
      expect(c.crest).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('TSL engine materials', () => {
  it('TerrainSystem is a node material with a stackable surface feature and clamped weather inputs', () => {
    const terrain = new TerrainSystem(new THREE.Scene(), { size: 20, segments: 4, heightAt: () => 1 });
    expect(terrain.material.isNodeMaterial).toBe(true);
    expect(fxOf(terrain.material)?.ids()).toEqual(['terrain-surface']);
    terrain.setWetness(3);
    terrain.setSnowCover(-1);
    // Private uniforms are observable through the feature's behaviour only; the setters must not throw and clamp.
    expect((terrain as unknown as { uWetness: { value: number } }).uWetness.value).toBe(1);
    expect((terrain as unknown as { uSnow: { value: number } }).uSnow.value).toBe(0);
    terrain.dispose();
  });

  it('FoliageSystem uses wind features and per-instance roots driven by the shared WindField uniforms', () => {
    const wind = new WindField();
    const foliage = new FoliageSystem(new THREE.Scene(), wind, { heightAt: () => 3, treeCount: 6, grassCount: 20, spreadRadius: 30 });
    expect(fxOf(foliage.crownsMesh.material as THREE.Material)?.ids()).toEqual(['conifer-wind', 'conifer-lit']);
    expect(fxOf(foliage.grassMesh.material as THREE.Material)?.ids()).toEqual(['grass-wind', 'grass-lit']);
    const roots = foliage.crownsMesh.geometry.getAttribute('aTreeRoot') as THREE.InstancedBufferAttribute;
    expect(roots.count).toBeGreaterThanOrEqual(foliage.treeColliders.length);
    expect(roots.getX(0)).toBeCloseTo(foliage.treeColliders[0][0], 5);
    expect(roots.getY(0)).toBeCloseTo(foliage.treeColliders[0][1], 5);
    const t0 = wind.uniforms.uWindTime.value;
    wind.update(0.5);
    expect(wind.uniforms.uWindTime.value).toBeCloseTo(t0 + 0.5, 9);
    expect((wind.uniforms.uWindTime as unknown as { isNode?: boolean }).isNode).toBe(true);
    foliage.dispose();
  });

  it('VehicleActor maps the demo paint hexes to the photonic finishes and other colours to custom', () => {
    const car = new VehicleActor(new THREE.Scene(), () => 0, new THREE.Vector3(), -2);
    expect(car.paintMode).toBe('metamaterial flop');
    car.setPaintColor(0xe2e8f0, 0.25);
    expect(car.paintMode).toBe('retro-rally white');
    car.setPaintColor(0x161a24, 0.9);
    expect(car.paintMode).toBe('liquid obsidian');
    car.setPaintColor(0xb91c1c, 0.85);
    expect(car.paintMode).toBe('custom');
    car.setPaintMode('metamaterial flop');
    expect(car.paintMode).toBe('metamaterial flop');
    car.dispose();
  });
});

describe('shaderfx features survive material clones', () => {
  it('cloneFeatures re-adds the source features onto the clone without doubling them', () => {
    const mat = new THREE.MeshStandardNodeMaterial();
    fx(mat).add({ id: 'tint', slots: { emissive: (p) => p } });
    const copy = mat.clone();
    expect(fxOf(copy)).toBeUndefined();
    cloneFeatures(mat, copy);
    expect(fxOf(copy)?.ids()).toEqual(['tint']);
    expect(fxOf(copy)?.own('emissive')).toBeNull();
    cloneFeatures(mat, copy); // no-op the second time
    expect(fxOf(copy)?.ids()).toEqual(['tint']);
  });

  it('AssetLibrary silhouette rim is a shaderfx feature on node materials and is carried onto clones', () => {
    const lib = new AssetLibrary();
    const mat = new THREE.MeshStandardNodeMaterial({ name: 'hero-body' });
    const root = new THREE.Group();
    root.add(new THREE.Mesh(new THREE.BoxGeometry(), mat));
    lib.register('hero', root);
    AssetLibrary.applySilhouetteRim([mat], 0x00ffcc, 'teal');
    AssetLibrary.applySilhouetteRim([mat], 0x00ffcc, 'teal'); // idempotent
    expect(fxOf(mat)?.ids()).toEqual([SILHOUETTE_RIM_ID]);
    expect(AssetLibrary.hasSilhouetteRim(mat)).toBe(true);
    const clone = lib.clone('hero', { cloneMaterials: true })!;
    const cloned = AssetLibrary.findMaterials(clone, 'hero-body')[0] as unknown as THREE.Material;
    expect(cloned).not.toBe(mat);
    expect(AssetLibrary.hasSilhouetteRim(cloned)).toBe(true);
    expect(fxOf(cloned)?.ids()).toEqual([SILHOUETTE_RIM_ID]);
  });

  it('classic materials also get an emissiveNode so WebGPURenderer renders the rim', () => {
    const mat = new THREE.MeshStandardMaterial();
    AssetLibrary.applySilhouetteRim([mat], 0xff0000, 'red');
    expect((mat as THREE.Material & { emissiveNode?: unknown }).emissiveNode).toBeTruthy();
    const lib = new AssetLibrary();
    const root = new THREE.Group();
    mat.name = 'm';
    root.add(new THREE.Mesh(new THREE.BoxGeometry(), mat));
    lib.register('a', root);
    const c = AssetLibrary.findMaterials(lib.clone('a', { cloneMaterials: true })!, 'm')[0];
    expect((c as THREE.Material & { emissiveNode?: unknown }).emissiveNode).toBe((mat as THREE.Material & { emissiveNode?: unknown }).emissiveNode);
  });
});

describe('VFX on node materials', () => {
  it('WeatherSystem accumulates and melts snow cover and fills rain streak heads around the camera', () => {
    const weather = new WeatherSystem(new THREE.Scene(), 32, 16);
    const cam = new THREE.Vector3(10, 5, -4);
    weather.setMode('snow');
    for (let i = 0; i < 120; i++) weather.update(0.05, cam);
    const cover = weather.snowCover;
    expect(cover).toBeGreaterThan(0.3);
    expect(weather.snowMesh.visible).toBe(true);
    weather.setMode('storm', true);
    weather.update(0.05, cam);
    expect(weather.snowCover).toBeLessThan(cover);
    expect(weather.rainMesh.visible).toBe(true);
    // (x, y, z, splash ring radius: 0 for a streak.)
    const attr = weather.rainMesh.geometry.getAttribute('aRainHead') as THREE.InstancedBufferAttribute;
    expect(attr.itemSize).toBe(4);
    const heads = attr.array;
    for (let i = 0; i < heads.length; i += 4) {
      expect(Math.abs(heads[i] - cam.x)).toBeLessThanOrEqual(22.001);
      expect(Math.abs(heads[i + 2] - cam.z)).toBeLessThanOrEqual(22.001);
      expect(heads[i + 3]).toBe(0);
    }
    weather.dispose();
  });

  it('ParticleSystem exposes its two batches and PointSpriteCloud clamps its draw count', () => {
    const ps = new ParticleSystem(new THREE.Scene(), 8, 8);
    expect(ps.meshes).toHaveLength(2);
    expect(ps.meshes.every((m) => (m.material as THREE.Material & { isNodeMaterial?: boolean }).isNodeMaterial)).toBe(true);
    const sprites = new PointSpriteCloud(10, { size: 0.2 });
    sprites.count = 50;
    expect(sprites.count).toBe(10);
    sprites.count = 3;
    expect(sprites.mesh.count).toBe(3);
    expect(sprites.size.value).toBe(0.2);
    sprites.dispose();
    ps.dispose();
  });
});
