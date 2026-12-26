/** The sky's light tables worked out a few rows at a time beside a running game are the ones made in one go. */
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { buildAtmosphere } from '../src/webgpu/sky/atmosphere';

const frame = (sunDir: THREE.Vector3, rain = 0) => ({
  dt: 0, time: 0, sunDir, night: 0, mode: 'physical (Hillaire)', rayleighSpace: 'LMS', weatherMode: 'Manual', manualRain: rain, manualWind: 1,
  manualCloudCov: 0.5, manualCloudType: 0.5, manualSnow: 0, underwater: 0, autoExposureOn: false, manualExposure: 1,
}) as const;

describe('a sky made in steps', () => {
  it('is the same sky, in many small pieces, and is not worked out again by the first update', () => {
    const sun = new THREE.Vector3(0.5, 0.4, 0.3).normalize();
    const whole = buildAtmosphere(new THREE.Scene(), 1), steps = buildAtmosphere(new THREE.Scene(), 1);
    whole.update(frame(sun, 0.4));
    const names = [...steps.prepare({ sunDir: sun, rayleighSpace: 'LMS', rain: 0.4, snow: 0 })];
    expect(names.length).toBeGreaterThan(20);
    const made = steps.skyViewTex.version;
    steps.update(frame(sun, 0.4));
    expect(steps.skyViewTex.version).toBe(made);
    expect(steps.skyViewTex.image.data).toEqual(whole.skyViewTex.image.data);
    expect(steps.horizonColor).toEqual(whole.horizonColor);
    expect(steps.zenithColor).toEqual(whole.zenithColor);
    // Another hour or another weather by then: worked out as ever.
    const later = new THREE.Vector3(0.5, 0.1, 0.3).normalize();
    whole.update(frame(later));
    steps.update(frame(later));
    expect(steps.skyViewTex.version).toBeGreaterThan(made);
    expect(steps.skyViewTex.image.data).toEqual(whole.skyViewTex.image.data);
    whole.dispose();
    steps.dispose();
  });
});
