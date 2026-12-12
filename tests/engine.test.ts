import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  EngineLoop,
  GameWorld,
  WindField,
  WaterSurface,
  TerrainSystem,
  BoatActor,
  VehicleActor,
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

describe('Fresnel Engine (fresnel-engine) v0.3.1', () => {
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
    expect(QUALITY_PROFILES.phone.enableBloom).toBe(false);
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
    expect(AGX_GLSL).toContain('feAgxToneMapping');
    expect(HEX_TILING_GLSL).toContain('feSampleHex');
    expect(SPECULAR_AA_GLSL).toContain('feSpecularAA');
    expect(METAMATERIAL_CAR_GLSL).toContain('feMetamaterialCarCoat');
    expect(RETROREFLECT_GLSL).toContain('feRetroreflect');
    expect(WET_PUDDLE_GLSL).toContain('feRainRippleSlope');
    expect(SILHOUETTE_RIM_GLSL).toContain('feSilhouetteRim');
  });

  it('simulates BoatActor 4-point Gerstner buoyancy and throttle/steering', () => {
    const scene = new THREE.Scene();
    const water = new WaterSurface(scene, { waterLevel: 0.0, size: 60, segments: 8 });
    const boat = new BoatActor(
      scene,
      (x, z, t, w) => water.waveHeightAt(x, z, t, w),
      () => -3.5,
      new THREE.Vector3(0, 0, 0),
      0.0,
    );
    const startZ = boat.position.z;
    for (let i = 0; i < 30; i++) {
      boat.update(1 / 60, i / 60, 1.0, 0.0, { throttle: 1, steer: 0.3, boost: false });
    }
    expect(boat.speed).toBeGreaterThan(2.5);
    expect(boat.position.z).not.toBeCloseTo(startZ, 1);
    expect(Math.abs(boat.position.y)).toBeLessThan(0.8);
    boat.dispose();
    water.dispose();
  });

  it('supports VehicleActor airborne ramp launch, gravity landing & paint swap', () => {
    const scene = new THREE.Scene();
    // Ramp rises linearly from z=0..10 to y=3.0, then drops back to y=0.
    const rampHeight = (_x: number, z: number) => (z >= 0 && z <= 10 ? (z / 10) * 3.0 : 0);
    const car = new VehicleActor(scene, rampHeight, new THREE.Vector3(0, 0, 1), -2.0);
    car.setPaintColor(0xb91c1c, 0.85);
    // Drive forward off the ramp lip at z=10
    const sunDir = new THREE.Vector3(0.4, 0.7, 0.5).normalize();
    const sunCol = new THREE.Color(0xffe0b2);
    let sawAirborne = false;
    for (let i = 0; i < 120; i++) {
      car.update(1 / 60, { throttle: 1, steer: 0, handbrake: false, boost: true }, sunDir, sunCol, 0);
      if (!car.grounded && car.position.y > 0.5) sawAirborne = true;
    }
    expect(sawAirborne).toBe(true);
    // Let car settle back on flat ground
    for (let i = 0; i < 180; i++) {
      car.update(1 / 60, { throttle: 0, steer: 0, handbrake: true, boost: false }, sunDir, sunCol, 0);
    }
    expect(car.grounded).toBe(true);
    expect(car.position.y).toBeCloseTo(0, 1);
    car.dispose();
  });
});
