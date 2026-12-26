import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { createSkyState, sampleSky } from '../src/index';
import { hazeUnder } from '../examples/curbside-city/island/sky';
import { placeFor } from '../examples/curbside-city/places/index';

const hueOf = (c: THREE.Color): number => Math.max(c.r, c.g, c.b) / Math.max(1e-6, Math.min(c.r, c.g, c.b));

describe('the haze under a storm', () => {
  it('is the grey of its cloud at every hour of every coast, and the hour’s own without one', () => {
    const cloud = { day: new THREE.Color(0.2, 0.24, 0.31), night: new THREE.Color(0.012, 0.014, 0.028) };
    for (const id of ['city', 'lowkey', 'palmera', 'sterling'] as const) for (let hour = 0; hour < 24; hour += 0.5) {
      const { look } = placeFor(id), sky = sampleSky(hour, createSkyState(), look.keys as never);
      const fog = new THREE.Fog(0, sky.fogNear, sky.fogFar);
      fog.color.setRGB(sky.fogColor[0], sky.fogColor[1], sky.fogColor[2], THREE.SRGBColorSpace);
      look.air?.(fog, { hour, mist: 0 } as never);
      const clear = fog.color.clone();
      hazeUnder(fog.color, 0, sky.night);
      expect(fog.color.equals(clear)).toBe(true);
      hazeUnder(fog.color, 1, sky.night);
      const over = cloud.day.clone().lerp(cloud.night, sky.night);
      // No more than a fifth of the way from the sky's own cloud to what the air was.
      for (const k of ['r', 'g', 'b'] as const) expect(Math.abs(fog.color[k] - over[k]), `${id} ${hour} ${k}`).toBeLessThanOrEqual(Math.abs(clear[k] - over[k]) * 0.2 + 1e-6);
      expect(hueOf(fog.color), `${id} ${hour}`).toBeLessThan(hueOf(over) * 1.5);
    }
  });

  it('is lit by lightning as the cloud over it is, and only under a cloud', () => {
    const dark = new THREE.Color(0.012, 0.014, 0.028), lit = dark.clone(), clear = dark.clone();
    hazeUnder(lit, 1, 1, 1);
    hazeUnder(clear, 0, 1, 1);
    expect(clear.equals(dark)).toBe(true);
    for (const [k, light] of [['r', 0.42], ['g', 0.47], ['b', 0.66]] as const) expect(lit[k] - dark[k]).toBeCloseTo(light / 2, 5);
  });
});
