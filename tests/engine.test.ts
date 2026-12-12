import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  EngineLoop,
  GameWorld,
  WindField,
  WaterSurface,
  TerrainSystem,
  QUALITY_PROFILES,
  computeSafePixelRatio,
  AGX_GLSL,
  HEX_TILING_GLSL,
  SPECULAR_AA_GLSL,
  METAMATERIAL_CAR_GLSL,
  RETROREFLECT_GLSL,
  WET_PUDDLE_GLSL,
  SILHOUETTE_RIM_GLSL,
  holdShadows,
} from '../src/index';

describe('@render-lab/engine v0.2.0', () => {
  it('runs deterministic fixed-timestep substeps with interpolation alpha', () => {
    let fixedCount = 0;
    let lastAlpha = -1;
    const loop = new EngineLoop({
      fixedStep: 1 / 60,
      onFixedUpdate: () => { fixedCount++; },
      onRender: (_dt, alpha) => { lastAlpha = alpha; },
    });
    loop.step(0);
    loop.step(50);
    expect(fixedCount).toBe(3);
    expect(lastAlpha).toBeGreaterThanOrEqual(0);
    expect(lastAlpha).toBeLessThan(1);
  });

  it('manages entities, components, queries and systems cleanly in GameWorld ECS', () => {
    const world = new GameWorld();
    const e1 = world.createEntity();
    const e2 = world.createEntity();
    world.addComponent(e1, 'pos', { x: 0 });
    world.addComponent(e1, 'vel', { vx: 10 });
    world.addComponent(e2, 'pos', { x: 5 });

    world.addSystem({
      name: 'move',
      fixedUpdate(dt, w) {
        for (const id of w.query(['pos', 'vel'])) {
          const p = w.getComponent<{ x: number }>(id, 'pos')!;
          const v = w.getComponent<{ vx: number }>(id, 'vel')!;
          p.x += v.vx * dt;
        }
      },
    });
    world.fixedUpdate(0.5);
    expect(world.getComponent<{ x: number }>(e1, 'pos')!.x).toBeCloseTo(5);
    expect(world.getComponent<{ x: number }>(e2, 'pos')!.x).toBeCloseTo(5);
    world.destroyEntity(e1);
    expect(world.entityCount).toBe(1);
    world.dispose();
  });

  it('propagates radial WindField gusts and samples Gerstner water height on CPU', () => {
    const wind = new WindField();
    const calm = wind.sampleAt(5, 0).length();
    wind.triggerGust(0, 0, 3.0);
    wind.update(0.2);
    const gusted = wind.sampleAt(5, 0).length();
    expect(gusted).toBeGreaterThan(calm);

    const scene = new THREE.Scene();
    const water = new WaterSurface(scene, { waterLevel: 2.0, size: 40, segments: 8 });
    const h0 = water.waveHeightAt(3, 4, 0, 1.0);
    const h1 = water.waveHeightAt(3, 4, 1.2, 1.0);
    expect(Math.abs(h0 - 2.0)).toBeLessThan(0.5);
    expect(h0).not.toBeCloseTo(h1, 3);
    water.dispose();
  });

  it('computes accurate terrain height & analytical slope normals', () => {
    const scene = new THREE.Scene();
    const terrain = new TerrainSystem(scene, {
      size: 40,
      segments: 8,
      heightAt: (x, z) => x * 0.5 + z * 0.0,
    });
    const n = terrain.normalAt(0, 0);
    expect(n.x).toBeLessThan(-0.4);
    expect(n.y).toBeGreaterThan(0.8);
    expect(n.length()).toBeCloseTo(1, 5);
    terrain.dispose();
  });

  it('caps DPR safely across iPhone 3x, iPad 2x, and HiDPI desktop', () => {
    expect(computeSafePixelRatio({ isIPad: false, isIOS: true, isPhone: true, dpr: 3 }, 1)).toBeCloseTo(1.85);
    expect(computeSafePixelRatio({ isIPad: true, isIOS: true, isPhone: false, dpr: 2 }, 1)).toBeCloseTo(1.5);
    expect(computeSafePixelRatio({ isIPad: false, isIOS: false, isPhone: false, dpr: 1.25 }, 1.5)).toBeCloseTo(1.5);
    expect(QUALITY_PROFILES.phone.enableBloom).toBe(true);
    expect(QUALITY_PROFILES.ultra.bloomMips).toBe(7);
  });

  it('holds and restores light castShadow safely around secondary renders', () => {
    const scene = new THREE.Scene();
    const sun = new THREE.DirectionalLight();
    sun.castShadow = true;
    scene.add(sun);
    let inside = true;
    holdShadows(scene, () => { inside = sun.castShadow; });
    expect(inside).toBe(false);
    expect(sun.castShadow).toBe(true);
  });

  it('exports valid GLSL helper functions', () => {
    expect(AGX_GLSL).toContain('rlAgxToneMapping');
    expect(HEX_TILING_GLSL).toContain('rlSampleHex');
    expect(SPECULAR_AA_GLSL).toContain('rlSpecularAA');
    expect(METAMATERIAL_CAR_GLSL).toContain('rlMetamaterialCarCoat');
    expect(RETROREFLECT_GLSL).toContain('rlRetroreflect');
    expect(WET_PUDDLE_GLSL).toContain('rlRainRippleSlope');
    expect(SILHOUETTE_RIM_GLSL).toContain('rlSilhouetteRim');
  });
});
