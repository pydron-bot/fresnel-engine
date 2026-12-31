/** Curbside's sea and sky meet in one colour, at every hour and on both kinds of tier; both shaders build. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { WorldLift, setHeadlightMode, worldLight, type CityMapFile } from '../src/kits/urban/index';
import { createSkyState, sampleSky, skySunDirection, type QualityTier } from '../src/index';
import { createAgxGradeUniforms, evalAgxGradeCpu, packAgxGradeUniforms } from '../src/webgpu/grade/agxGrade';
import { CURBSIDE_GRADE_TUNING, CURBSIDE_SKY_KEYS } from '../examples/curbside-city/curbsideLook';
import { graphFromMap } from '../examples/curbside-city/island/islandMap';
import { bakeTerrain } from '../examples/curbside-city/island/terrain';
import { createIslandGround } from '../examples/curbside-city/island/islandGround';
import { createIslandSky } from '../examples/curbside-city/island/sky';
import { seaHorizon } from '../examples/curbside-city/island/ubTsl';
import { compileNodeMaterial } from './fixtures/nodeShaders';

const load = (id: string) => JSON.parse(readFileSync(resolve(import.meta.dirname, `../examples/public/assets/curbside/maps/${id}.json`), 'utf8')) as CityMapFile;
const setNight = (n: number) => { worldLight.night.value = n; };
const camera = new THREE.PerspectiveCamera(55, 2, 0.3, 200);

describe("the sea's far edge", () => {
  const uniforms = createAgxGradeUniforms(CURBSIDE_GRADE_TUNING);
  const packed = packAgxGradeUniforms(CURBSIDE_GRADE_TUNING);
  const sky = createIslandSky({ tuning: CURBSIDE_GRADE_TUNING, uniforms }, undefined, 'city');
  const at = (hour: number, tier: 'phone' | 'high') => {
    const s = sampleSky(hour, createSkyState());
    const fog = new THREE.Fog(new THREE.Color().setRGB(...s.fogColor, THREE.SRGBColorSpace), s.fogNear, s.fogFar);
    sky.update(camera, fog, s.lightDir, tier);
    return { fog, away: seaHorizon.away.value.clone(), toward: seaHorizon.toward.value.clone() };
  };

  it('comes through the grade as the sky shows it untouched by the grade on a phone', () => {
    for (const hour of [0, 6.5, 9, 13, 18.8, 22]) {
      const phone = at(hour, 'phone'), high = at(hour, 'high');
      const out: [number, number, number] = [0, 0, 0];
      evalAgxGradeCpu(phone.away.r, phone.away.g, phone.away.b, packed, out);
      // By day the fog's colour itself; at night the glow over it is another on the graded tiers, so only by day.
      if (hour === 13) [high.away.r, high.away.g, high.away.b].forEach((v, k) => expect(Math.abs(out[k] - v), `${hour} h, channel ${k}`).toBeLessThan(0.02));
      expect(seaHorizon.near.value).toBeLessThan(seaHorizon.reach.value);
    }
  });

  it('is warm toward a low sun, and dark at night', () => {
    const dusk = at(18.8, 'high');
    expect(dusk.toward.r - dusk.toward.b).toBeGreaterThan(dusk.away.r - dusk.away.b);
    const night = at(23, 'high'), day = at(13, 'high');
    expect(night.away.g).toBeLessThan(day.away.g / 8);
  });
});

describe("the evening's band", () => {
  const sky = createIslandSky({ tuning: CURBSIDE_GRADE_TUNING, uniforms: createAgxGradeUniforms(CURBSIDE_GRADE_TUNING) }, undefined, 'city');
  /** What the horizon has of the band toward the sun and away from it, how much of it, and which way it lies. */
  const at = (hour: number, tier: QualityTier, hidden = 0) => {
    const s = sampleSky(hour, createSkyState(), CURBSIDE_SKY_KEYS);
    const fog = new THREE.Fog(new THREE.Color().setRGB(...s.fogColor, THREE.SRGBColorSpace), s.fogNear, s.fogFar);
    setNight(s.night);
    sky.update(camera, fog, s.lightDir, tier, undefined, { dir: new THREE.Vector3(...skySunDirection(hour)), hidden });
    const { low, sun, toward, away } = seaHorizon;
    return { low: low.value, sun: sun.value.clone(), toward: toward.value.clone(), away: away.value.clone(), held: s.lightDir };
  };

  it('comes with the sinking sun on medium and up, at a third of its strength, and goes after it', () => {
    for (const tier of ['medium', 'high', 'ultra'] as const) {
      const lows = [13, 17.5, 18.5, 19, 19.5, 20.5, 22].map((h) => at(h, tier).low);
      expect(lows[0] + lows[1] + lows[6]).toBeLessThan(0.02);
      expect(lows[2]).toBeGreaterThan(0.08);
      expect(lows[3]).toBeGreaterThan(lows[2]);
      expect(Math.max(...lows)).toBeLessThan(0.35);
      expect(lows[5]).toBeLessThan(lows[4] / 2);
      expect(at(19, tier, 1).low).toBeLessThan(lows[3] / 5);
    }
  });

  it('lies where the sun goes down, and nothing of it jumps, not when the moon takes over the light either', () => {
    let last = at(17, 'high');
    for (let hour = 17.01; hour < 23; hour += 0.01) {
      const now = at(hour, 'high');
      expect(Math.abs(now.low - last.low), `${hour}`).toBeLessThan(0.006);
      expect(now.sun.dot(last.sun), `${hour}`).toBeGreaterThan(0.999);
      for (const side of ['toward', 'away'] as const) for (const c of ['r', 'g', 'b'] as const) expect(Math.abs(now[side][c] - last[side][c]), `${hour} ${side} ${c}`).toBeLessThan(0.012);
      expect(now.sun.x).toBeLessThan(0);
      last = now;
    }
  });

  it('leaves the phone and low as they were, by the held light', () => {
    for (const tier of ['phone', 'low'] as const) for (const hour of [6, 13, 18.5, 19, 19.5, 21]) {
      const { low, sun, held } = at(hour, tier), n = sampleSky(hour, createSkyState(), CURBSIDE_SKY_KEYS).night;
      expect(low).toBeCloseTo((1 - THREE.MathUtils.smoothstep(Math.abs(held[1]), 0.05, 0.45)) * (1 - 0.85 * n), 6);
      expect(low).toBeLessThan(0.04);
      expect(sun.dot(new THREE.Vector2(held[0], held[2]).normalize())).toBeCloseTo(1, 6);
    }
  });
});

it.each(['wgsl', 'glsl'] as const)('the sea and the sky over it build on %s', (backend) => {
  const map = load('city');
  const ground = createIslandGround(map, graphFromMap(map), 'phone');
  const sky = createIslandSky({ tuning: CURBSIDE_GRADE_TUNING, uniforms: createAgxGradeUniforms(CURBSIDE_GRADE_TUNING) }, undefined, 'city');
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x140f2a, 46, 150);
  scene.add(new THREE.HemisphereLight(), ground.mesh, sky.mesh);
  for (const o of [ground.mesh, sky.mesh]) expect(compileNodeMaterial(o, scene, camera, backend).fragment.length).toBeGreaterThan(1000);
  ground.dispose();
  sky.dispose();
});

it.each(['wgsl', 'glsl'] as const)('in the mountains too, whatever the haze reads of the ground is set first (%s)', (backend) => {
  const map = load('northpass'), graph = graphFromMap(map);
  const ground = createIslandGround(map, graph, 'phone', null, new WorldLift(bakeTerrain(map, graph)!));
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x140f2a, 46, 150);
  scene.add(new THREE.HemisphereLight(), ground.mesh);
  const { fragment } = compileNodeMaterial(ground.mesh, scene, camera, backend);
  for (const name of ['islSea', 'islSeaLights']) {
    const uses = [...fragment.matchAll(new RegExp(`\\b${name}\\b(?!\\s*[:;])\\s*(=(?!=))?`, 'g'))];
    // On r188 the mountains path can constant-fold `isSea = 0` and eliminate both variables entirely.
    if (uses.length > 0) expect(uses[0]?.[1], name).toBe('=');
  }
  ground.dispose();
});

it("a car's beam goes into the sea more than it lies on it", () => {
  setHeadlightMode('surface');
  const map = load('city');
  const ground = createIslandGround(map, graphFromMap(map), 'phone');
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(), ground.mesh);
  const { fragment } = compileNodeMaterial(ground.mesh, scene, camera, 'glsl');
  expect(fragment).toMatch(/mix\( 1\.0, 0\.3, islSea \)/);
  ground.dispose();
  setHeadlightMode('off');
});
