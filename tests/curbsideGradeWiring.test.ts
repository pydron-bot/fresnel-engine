/**
 * Curbside's output pass: one grade on every map, its own sky keys' exposure by the hour, the rain's and a blast's
 * boost on it, through the original's tone curve, checked
 * against the 1:1 CPU reference of the original's GLSL (`evalAgxGradeCpu`, pinned in `lookGrade1to1.test.ts`).
 */
import { readFileSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';
import { createSkyState, evalAgxGradeCpu, SKY_KEYS as KEYS, packAgxGradeUniforms, sampleSky } from '../src/index';
import {
  CURBSIDE_BLOOM_TIERS,
  CURBSIDE_GRADE_TUNING,
  CURBSIDE_SKY_KEYS,
  curbsideBloomForNight,
  curbsideExposureBoost,
  curbsideGradeExposure,
  curbsideGradeFor,
  curbsideLookSettings,
  CURBSIDE_NEON_NEAR,
  CURBSIDE_RUNTIME_EFFECTS,
  curbsideRuntimeEffects,
} from '../examples/curbside-city/curbsideLook';
import { DEFAULTS, PRESETS } from '../src/webgpu/core/features';
import { GAME_SETTING_OVERRIDES, TIER_PRESET } from '../src/webgpu/game/gamePipeline';
import { NeonReflectRenderer, packNeonSources } from '../src/webgpu/grade/neonReflect';
import { createWorldQuery } from '../src/webgpu/core/world';
import { buildPost } from '../src/webgpu/post/post';

const TIERS = ['phone', 'low', 'medium', 'high', 'ultra'] as const;

describe('Curbside grade wiring', () => {
  const game = readFileSync(new URL('../examples/curbside-city/game.ts', import.meta.url), 'utf8');
  const maps = ['city', 'lowkey', 'northridge', 'testlake'];
  const hours = [0, 3, 4.6, 5.6, 6, 6.4, 7, 8, 12.5, 15, 16.5, 17.5, 18.2, 18.6, 19, 19.5, 19.8, 20.2, 20.6, 21.3, 22, 23.5];

  it("takes Curbside's own sky keys: the original's hours, night and swaps, a stronger warmer sun over less fill by day", () => {
    const s = createSkyState();
    for (const h of hours) expect(curbsideGradeExposure(h)).toBe(sampleSky(h, s, CURBSIDE_SKY_KEYS).exposure);
    expect(CURBSIDE_SKY_KEYS.map((k) => [k.h, k.band, k.night, k.env])).toEqual(KEYS.map((k) => [k.h, k.band, k.night, k.env]));
    CURBSIDE_SKY_KEYS.forEach((k, i) => {
      const o = KEYS[i];
      // The light still fades to 0 where the sun and the moon swap, and the night is the original's.
      if (o.light === 0 || o.night > 0.5) return expect(k).toEqual(o);
      // Sun against fill: at least twice the original's contrast at midday, and brighter light takes less exposure.
      expect(k.light / k.hemi).toBeGreaterThan(o.light / o.hemi);
      if (o.night === 0 && o.band === 'day') expect(k.light / k.hemi).toBeGreaterThan(2 * (o.light / o.hemi));
      expect(k.exposure).toBeLessThan(o.exposure);
      // A warm sun, a blue sky.
      expect(k.lightColor[0]).toBeGreaterThan(k.lightColor[2]);
      expect(k.sky[2]).toBeGreaterThan(k.sky[0]);
    });
  });

  it('keeps sunlit surfaces off white and shade off black through the day', () => {
    const s = createSkyState();
    const out: [number, number, number] = [0, 0, 0];
    const luma = (h: number, sun: number) => {
      sampleSky(h, s, CURBSIDE_SKY_KEYS);
      const lit = ([0, 1, 2] as const).map((c) => 0.6 * (sun * s.lightIntensity * s.lightColor[c] ** 2.2 + s.hemiIntensity * s.skyColor[c] ** 2.2) / Math.PI);
      evalAgxGradeCpu(lit[0], lit[1], lit[2], packAgxGradeUniforms(curbsideGradeFor('city', h)), out);
      return (out[0] * 0.2126 + out[1] * 0.7152 + out[2] * 0.0722) ** (1 / 2.2);
    };
    for (let h = 7.5; h <= 18.5; h += 0.5) {
      expect(luma(h, 0.9), `sun at ${h}`).toBeLessThan(0.93);
      expect(luma(h, 0), `shade at ${h}`).toBeGreaterThan(0.12);
      expect(luma(h, 0.9) / luma(h, 0), `contrast at ${h}`).toBeGreaterThan(1.6);
    }
  });

  it('applies the original exposure boost: (1 + flash) (1 - 0.1 rain - 0.06 snow)', () => {
    expect(curbsideExposureBoost()).toBe(1);
    expect(curbsideExposureBoost({ rain: 1 })).toBeCloseTo(0.9, 12);
    expect(curbsideExposureBoost({ snow: 1 })).toBeCloseTo(0.94, 12);
    expect(curbsideExposureBoost({ flash: 0.87, rain: 0.5 })).toBeCloseTo(1.87 * 0.95, 12);
    expect(curbsideGradeExposure(22, { rain: 1 })).toBeCloseTo(1.38 * 0.9, 12);
  });

  it('grades every map with the same (shipped) sliders and per-hour exposure, pixel for pixel against the reference', () => {
    const rgbs: [number, number, number][] = [[0.02, 0.01, 0.04], [0.18, 0.18, 0.18], [0.9, 0.2, 0.6], [3, 2.4, 1.1], [0.05, 0.6, 0.9]];
    const ref: [number, number, number] = [0, 0, 0];
    const got: [number, number, number] = [0, 0, 0];
    for (const h of hours) {
      const want = packAgxGradeUniforms({ ...CURBSIDE_GRADE_TUNING, exposure: sampleSky(h, createSkyState(), CURBSIDE_SKY_KEYS).exposure });
      for (const m of maps) {
        const u = packAgxGradeUniforms(curbsideGradeFor(m, h));
        for (let i = 0; i < 16; i++) expect(u[i]).toBe(want[i]);
        for (const [r, g, b] of rgbs) {
          evalAgxGradeCpu(r, g, b, u, got);
          evalAgxGradeCpu(r, g, b, want, ref);
          expect(got).toEqual(ref);
        }
      }
    }
  });

  it('blooms where the original blooms, less by night', () => {
    expect(CURBSIDE_BLOOM_TIERS).toEqual({ phone: false, low: false, medium: false, high: true, ultra: true });
    for (const t of ['phone', 'low', 'medium', 'high', 'ultra'] as const) {
      const s = curbsideLookSettings(t);
      expect(s.bloom).toBe(CURBSIDE_BLOOM_TIERS[t] ? 'energy-conserving' : 'off');
      // Nothing else grades over the grade.
      expect([s.nightLook, s.grade, s.localTonemap, s.autoExposure, s.lens, s.fog, s.froxelFog]).toEqual(['off', 'off', 'off', false, false, false, false]);
    }
    expect(curbsideBloomForNight(0)).toEqual({ threshold: 4.3, strength: 0.28 });
    const n = curbsideBloomForNight(1);
    expect(n.threshold).toBeCloseTo(1.05, 12);
    expect(n.strength).toBeCloseTo(0.36, 12);
  });

  it('marches no sunlit haze and traces no screen reflections on any tier', () => {
    vi.stubGlobal('Image', class {}); // three's SMAA loads its two tables into one
    const chain = (settings: Record<string, string | boolean | number>) => {
      const post = buildPost(createWorldQuery(), new THREE.WebGPURenderer({ canvas: { style: {}, addEventListener() {} } as never }), new THREE.Scene(), new THREE.PerspectiveCamera(), settings);
      const n = post.nodes;
      return { ssr: !!n.ssr, haze: !!n.vol || !!n.volShadow, ao: !!n.ao };
    };
    for (const t of TIERS) {
      const look = curbsideLookSettings(t);
      expect([look.volumetric, look.ssr], t).toEqual([false, false]);
      const settings = { ...DEFAULTS, ...PRESETS[TIER_PRESET[t]], ...GAME_SETTING_OVERRIDES, ...look };
      expect(chain(settings), t).toEqual({ ssr: false, haze: false, ao: t === 'high' || t === 'ultra' });
    }
    // The chain's own answer, not an empty one: Ultra's preset has both when a game doesn't say no.
    expect(chain({ ...DEFAULTS, ...PRESETS.Ultra, ...GAME_SETTING_OVERRIDES, froxelFog: false })).toEqual({ ssr: true, haze: true, ao: true });
    vi.unstubAllGlobals();
    // The wet streets' reflections are the one thing that turns it on: Ultra on WebGPU, compiled with the rest of the
    // level, so a strength above 0 has nothing left to compile in play.
    expect(CURBSIDE_RUNTIME_EFFECTS).toEqual(['motionBlur']);
    expect(curbsideRuntimeEffects(false)).toEqual(['motionBlur']);
    expect(curbsideRuntimeEffects(true)).toEqual(['motionBlur', 'ssr']);
    expect(game).toContain("const wetSsr = pipeline.isWebGPU && urlParams.get('wetSsr') !== '0';");
    expect(game).toContain("const wetSsrForTier = (t: QualityTier): boolean => wetSsr && t === 'ultra';");
    // The paving knows how to mirror whatever level the town was built on: Ultra may be picked later, in Settings.
    expect(game).toMatch(/enhanceCurbsideVisualParity\([^;]*, reactGround, wetSsr\), rest\);/);
    expect(game).toContain('runtimeEffects: curbsideRuntimeEffects(wetSsrForTier(pipeline.tier))');
    expect(game).toMatch(/pipeline\.setSsr\(wetSsrStrength\)/);
  });

  it('puts the neon in the wet street as strongly on every tier', () => {
    // The street's wetness goes in as it is, worked out from the weather and the night alone.
    expect(game).toMatch(/neonReflect\.update\([^;]*, sky\.night, streetSheen, /);
    expect(game).toMatch(/const streetSheen = nightRun \? Math\.max\(weather\.wetness, sky\.night \* 0\.82\) : weather\.wetness;/);
    // What a wetness of 0 cost high and ultra in full rain: 22 times the light.
    const neon = new NeonReflectRenderer(16);
    const sources = packNeonSources([{ x: 0, z: 30, height: 4, length: 6, color: 0xff2d95 }]);
    const red = (wet: number) => (neon.update(sources, new THREE.Vector3(0, 3, 0), 1, wet, 1, { isOnRoad: () => true }), neon.mesh.geometry.getAttribute('aStreakColor').getX(0));
    expect(red(1) / red(0)).toBeCloseTo(0.199 / 0.009, 1);
    neon.dispose();
  });

  it('softens the neon’s streaks right behind the car, by values alone', () => {
    const neon = new NeonReflectRenderer(16), material = neon.mesh.material as THREE.Material;
    const values = () => { const n = neon as unknown as Record<'nearRate' | 'nearKeep', { value: number }>; return [n.nearRate.value, n.nearKeep.value]; };
    const sources = packNeonSources([{ x: 0, z: 30, height: 4, length: 6, color: 0xff2d95 }]), eye = new THREE.Vector3(0, 3, 0);
    const update = (near?: { within: number; keep: number }) => neon.update(sources, eye, 1, 1, 1, { isOnRoad: () => true, near });
    // Any other game: as bright and as rough a hand's breadth away as down the street.
    update();
    expect(values()[0] * 0.05).toBeGreaterThan(1);
    expect(values()[1]).toBe(1);
    const version = material.version;
    update(CURBSIDE_NEON_NEAR);
    expect(values()).toEqual([1 / CURBSIDE_NEON_NEAR.within, CURBSIDE_NEON_NEAR.keep]);
    update();
    expect(values()[1]).toBe(1);
    expect(material.version).toBe(version); // nothing to compile
    neon.dispose();
    expect(CURBSIDE_NEON_NEAR.keep).toBeLessThan(0.6);
    expect(game).toMatch(/const CITY_STREAKS = \{ [^}]*near: CURBSIDE_NEON_NEAR \}/);
  });
});
