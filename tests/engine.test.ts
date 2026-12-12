import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  EngineLoop,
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

describe('@render-lab/engine core', () => {
  it('runs deterministic fixed-timestep substeps with interpolation alpha', () => {
    let fixedCount = 0;
    let lastAlpha = -1;
    const loop = new EngineLoop({
      fixedStep: 1 / 60,
      onFixedUpdate: () => { fixedCount++; },
      onRender: (_dt, alpha) => { lastAlpha = alpha; },
    });
    loop.step(0);
    // 50 ms = 3 full 16.67 ms steps
    loop.step(50);
    expect(fixedCount).toBe(3);
    expect(lastAlpha).toBeGreaterThanOrEqual(0);
    expect(lastAlpha).toBeLessThan(1);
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
