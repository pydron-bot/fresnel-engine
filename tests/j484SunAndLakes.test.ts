/**
 * Job 484 (`?lakePlus=1` and `?sunMap=4096`):
 * - Off by default: `mountainWater` shaders are character-for-character identical on every tier,
 *   and `sunShadowOf` returns 2048 on High/Ultra with `GameSky`'s shared defaults untouched.
 * - `?lakePlus=1`: Phone and Low stay character-for-character identical; Medium+ adds `rainRippleSlope`
 *   driven by `islandEnv.rain` (guarded by `If(rain > 0.05)`); High/Ultra also bisect the first mirror
 *   shore hit 4 times.
 * - `?sunMap=4096`: Ultra only jumps to 4096 with Curbside-side halved shadow bias/normalBias;
 *   High/Medium/Low/Phone stay unchanged.
 */
import { readFileSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { WorldLift } from '../src/kits/urban/index';
import type { CityMapFile } from '../src/world/cityMap';
import { createIslandGround } from '../examples/curbside-city/island/islandGround';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { lakePlusOn, mountainWaterFeatures } from '../examples/curbside-city/island/mountainLand';
import { bakeTerrain } from '../examples/curbside-city/island/terrain';
import { CURBSIDE_SUN_SHADOW_BIAS, sunMap4096On, sunShadowBiasOf, sunShadowOf } from '../examples/curbside-city/tierSizes';
import { compileNodeMaterial } from './fixtures/nodeShaders';

const TIERS = ['phone', 'low', 'medium', 'high', 'ultra'] as const;

const northpass = JSON.parse(readFileSync('examples/public/assets/curbside/maps/northpass.json', 'utf8')) as CityMapFile;
const northpassGraph = graphFromMap(northpass);
const northpassLift = new WorldLift(bakeTerrain(northpass, northpassGraph)!);

function compileGround(tier: (typeof TIERS)[number], lakePlus: boolean, backend: 'wgsl' | 'glsl' = 'wgsl') {
  const ground = createIslandGround(northpass, northpassGraph, tier, null, northpassLift, false, lakePlus);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.3, 2500);
  scene.add(new THREE.HemisphereLight(), ground.mesh);
  try {
    return compileNodeMaterial(ground.mesh, scene, camera, backend);
  } finally {
    ground.dispose();
  }
}

describe('Job 484: ?lakePlus=1 mountainWater', () => {
  it('defaults off and gates features strictly by tier', () => {
    expect(lakePlusOn('')).toBe(false);
    expect(lakePlusOn('?lakePlus=0')).toBe(false);
    expect(lakePlusOn('?sunMap=4096')).toBe(false);
    expect(lakePlusOn('?lakePlus=1')).toBe(true);

    expect(TIERS.map((t) => mountainWaterFeatures(t, false))).toEqual([
      { phone: true, refineShore: false, rainRings: false },
      { phone: true, refineShore: false, rainRings: false },
      { phone: false, refineShore: false, rainRings: false },
      { phone: false, refineShore: false, rainRings: false },
      { phone: false, refineShore: false, rainRings: false },
    ]);
    expect(TIERS.map((t) => mountainWaterFeatures(t, true))).toEqual([
      { phone: true, refineShore: false, rainRings: false },
      { phone: true, refineShore: false, rainRings: false },
      { phone: false, refineShore: false, rainRings: true },
      { phone: false, refineShore: true, rainRings: true },
      { phone: false, refineShore: true, rainRings: true },
    ]);
  });

  it('keeps Phone and Low shaders character-for-character identical on WGSL and GLSL', () => {
    for (const backend of ['wgsl', 'glsl'] as const) {
      for (const tier of ['phone', 'low'] as const) {
        const off = compileGround(tier, false, backend);
        const on = compileGround(tier, true, backend);
        expect(on.fragment, `${tier} ${backend}`).toBe(off.fragment);
        expect(on.vertex, `${tier} ${backend}`).toBe(off.vertex);
      }
    }
  });

  it('adds rainRippleSlope on Medium+ and 4-step shore bisection on High/Ultra only (WGSL & GLSL)', () => {
    for (const backend of ['wgsl', 'glsl'] as const) {
      const medOff = compileGround('medium', false, backend);
      const medOn = compileGround('medium', true, backend);
      const highOff = compileGround('high', false, backend);
      const highOn = compileGround('high', true, backend);
      const ultraOn = compileGround('ultra', true, backend);

      // Medium gains rain rings (from rainRippleSlope guarded by rain > 0.05), without shore bisection.
      expect(medOn.fragment).not.toBe(medOff.fragment);
      expect(medOn.fragment.length).toBeGreaterThan(medOff.fragment.length + 400);
      expect(highOn.fragment.length).toBeGreaterThan(medOn.fragment.length + 200);
      // High and Ultra share the same shader with both rain rings (2 octaves) and 4-step bisection.
      expect(ultraOn.fragment).toBe(highOn.fragment);
      // High off stays strictly smaller than High on.
      expect(highOff.fragment.length).toBeLessThan(highOn.fragment.length);
      // Check rain gate & 4-step bisection loop appear in WGSL/GLSL output.
      expect(medOn.fragment).toMatch(/0\.05/);
      expect(highOn.fragment).toMatch(/< 4\b|< 4u\b|4\.0/);
    }
  });

  it('keeps rain rings compiled unconditionally inside ?lakePlus=1 (no runtime compile when rain starts)', () => {
    const src = readFileSync(new URL('../examples/curbside-city/island/mountainLand.ts', import.meta.url), 'utf8');
    expect(src).toContain('rainRippleSlope(w, time, islandEnv.rain,');
    expect(src).toContain('Loop(4,');
    // Uses islandEnv.rain directly, never imports unused mapWater.ts.
    expect(src).not.toContain('mapWater');
  });
});

describe('Job 484: ?sunMap=4096 sun shadow map (Ultra only)', () => {
  it('defaults off, raises only Ultra to 4096 when enabled, and preserves box ahead distance', () => {
    expect(sunMap4096On('')).toBe(false);
    expect(sunMap4096On('?sunMap=2048')).toBe(false);
    expect(sunMap4096On('?lakePlus=1')).toBe(false);
    expect(sunMap4096On('?sunMap=4096')).toBe(true);

    expect(TIERS.map((t) => [sunShadowOf(t, false).size, sunShadowOf(t, false).ahead])).toEqual([
      [1024, 0],
      [1024, 0],
      [1024, 0],
      [2048, 40],
      [2048, 40],
    ]);
    expect(TIERS.map((t) => [sunShadowOf(t, true).size, sunShadowOf(t, true).ahead])).toEqual([
      [1024, 0],
      [1024, 0],
      [1024, 0],
      [2048, 40],
      [4096, 40],
    ]);
  });

  it('sets Curbside-side halved bias/normalBias at 4096 and leaves gameSky.ts defaults untouched', () => {
    expect(sunShadowBiasOf(1024)).toEqual(CURBSIDE_SUN_SHADOW_BIAS[2048]);
    expect(sunShadowBiasOf(2048)).toEqual({ bias: -0.0005, normalBias: 0.045 });
    expect(sunShadowBiasOf(4096)).toEqual({ bias: -0.00025, normalBias: 0.0225 });
    // Exact half texel ratio (normalBias / texelSize preserved for 144 m box).
    expect(sunShadowBiasOf(4096).normalBias / (144 / 4096)).toBeCloseTo(sunShadowBiasOf(2048).normalBias / (144 / 2048), 6);

    const gameSky = readFileSync(new URL('../src/webgpu/game/gameSky.ts', import.meta.url), 'utf8');
    expect(gameSky).toContain('this.sun.shadow.bias = -0.0005;');
    expect(gameSky).toContain('this.sun.shadow.normalBias = 0.045;');
    expect(gameSky).not.toContain('4096');

    const game = readFileSync(new URL('../examples/curbside-city/game.ts', import.meta.url), 'utf8');
    expect(game).toContain('applyCurbsideSunBias(sky.sun.shadow.mapSize.x)');
    expect(game).toContain('applyCurbsideSunBias(size)');
  });
});
