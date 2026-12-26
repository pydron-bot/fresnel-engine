import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import { shadowCentre } from '../src/world/sunShadow';
import { streetFilterOf, sunShadowOf } from '../examples/curbside-city/tierSizes';

/** The sun's shadow box moved ahead of the camera (`GameSky.shadowAhead`), with Curbside's sizes. */
const HALF = 72, AHEAD = sunShadowOf('high').ahead, TEXEL = (HALF * 2) / sunShadowOf('high').size;
const suns = [[0.4, 0.5, 0.2], [-0.8, 0.41, 0.4], [0.1, 0.95, -0.3], [0.7, 0.6, 0.7]].map(([x, y, z]) => new THREE.Vector3(x, y, z).normalize());
const lightOf = (sun: THREE.Vector3) => new THREE.Matrix4().lookAt(sun, new THREE.Vector3(), THREE.Object3D.DEFAULT_UP);
const looking = (yaw: number, down = 0) => new THREE.Vector3(Math.sin(yaw) * Math.cos(down), -Math.sin(down), Math.cos(yaw) * Math.cos(down));
/** How far `p` is from the box's middle across the light, m: it has a shadow within `HALF` both ways. */
const across = (p: THREE.Vector3, centre: THREE.Vector3, light: THREE.Matrix4) => {
  const d = p.clone().sub(centre).applyMatrix4(light.clone().invert());
  return Math.max(Math.abs(d.x), Math.abs(d.y));
};

describe('the shadow box ahead of the camera', () => {
  it('steps by whole texels, walking, turning quickly and looking up and down', () => {
    for (const sun of suns) {
      const light = lightOf(sun), inverse = light.clone().invert(), at = new THREE.Vector3(), out = new THREE.Vector3();
      for (let i = 0; i < 200; i++) {
        shadowCentre(out, at.set(i * 0.37, 3 + Math.sin(i), -i * 0.21), looking(i * 0.31, 0.2 + (i % 5) * 0.3), AHEAD, light, TEXEL).applyMatrix4(inverse);
        for (const v of [out.x, out.y]) expect(Math.abs(v / TEXEL - Math.round(v / TEXEL))).toBeLessThan(1e-3);
      }
    }
  });

  it('keeps every shadow within 30 m, whichever way the camera looks: beside the player and behind too', () => {
    const eye = new THREE.Vector3(12.3, 4, -80.7), out = new THREE.Vector3();
    for (const sun of suns) for (let yaw = 0; yaw < 6.3; yaw += 0.37) {
      const light = lightOf(sun);
      shadowCentre(out, eye, looking(yaw, 0.1), AHEAD, light, TEXEL);
      for (let a = 0; a < 6.3; a += 0.2) expect(across(new THREE.Vector3(eye.x + Math.sin(a) * 30, 0, eye.z + Math.cos(a) * 30), out, light)).toBeLessThan(HALF);
    }
  });

  it('takes nothing away from what is seen, however wide the view, and reaches 30 m further down the road', () => {
    const eye = new THREE.Vector3(5, 3, 9), out = new THREE.Vector3(), before = new THREE.Vector3();
    for (const sun of suns) for (let yaw = 0; yaw < 6.3; yaw += 0.21) {
      const light = lightOf(sun);
      shadowCentre(out, eye, looking(yaw), AHEAD, light, TEXEL);
      shadowCentre(before, eye, looking(yaw), 0, light, TEXEL);
      const spot = (side: number, far: number) => new THREE.Vector3(eye.x + Math.sin(yaw + side) * far, 0, eye.z + Math.cos(yaw + side) * far);
      // Half a very wide view is about 60 degrees.
      for (let side = -1.05; side <= 1.05; side += 0.15) for (let far = 2; far <= 72; far += 5) {
        expect(across(spot(side, far), out, light), `${side} ${far}`).toBeLessThan(HALF + 1);
      }
      expect(across(spot(0, 104), out, light)).toBeLessThan(HALF);
      expect(across(spot(0, 104), before, light)).toBeGreaterThan(across(spot(0, 104), out, light));
    }
  });

  it('stays below a camera that looks straight down', () => {
    const light = lightOf(suns[0]), eye = new THREE.Vector3(1, 60, 2), down = new THREE.Vector3(0, -1, 0);
    const a = shadowCentre(new THREE.Vector3(), eye, down, AHEAD, light, TEXEL), b = shadowCentre(new THREE.Vector3(), eye, down, 0, light, TEXEL);
    expect(a.distanceTo(b)).toBe(0);
  });

  it('no tier goes without shadows, loaded with or changed to', () => {
    const game = readFileSync(new URL('../examples/curbside-city/game.ts', import.meta.url), 'utf8');
    expect(game).toContain('shadowMapSize: sunShadowOf(pipeline.tier).size');
    expect(game.match(/setShadowMapSize\(.*?\)/g)).toEqual(['setShadowMapSize(size)']);
  });

  it('is for the strong tiers, as is the finer reading of the road', () => {
    expect((['phone', 'low', 'medium', 'high', 'ultra'] as const).map((t) => [sunShadowOf(t).size, sunShadowOf(t).ahead, streetFilterOf(t, t === 'phone' || t === 'low' ? 512 : 1024)]))
      .toEqual([[1024, 0, 2], [1024, 0, 2], [1024, 0, 4], [2048, 40, 8], [2048, 40, 8]]);
  });
});
