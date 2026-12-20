import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { buildCloudSystem, CLOUD_TYPES, type CloudSystem, type CloudUpdateOpts } from '../src/webgpu/sky/clouds';

// Exercise real texture baking, uniform updates and render scheduling. Skip GPU draws in Vitest.
const render = vi.fn();
const renderer = new Proxy(
  { render },
  {
    get: (target, name) => (name === 'render' ? target.render : () => undefined),
  },
) as unknown as THREE.WebGPURenderer;
const sun = new THREE.Vector3(0, 1, 0);
const color = new THREE.Color('white');
const camera = new THREE.PerspectiveCamera();
let clouds: CloudSystem;
function update(coverage: number, opts: Partial<CloudUpdateOpts> = {}) {
  // Deliberately keep the clock still to catch stale slots on preset switches while paused.
  clouds.update(renderer, camera, 1, 1, 0, sun, color, 0, {
    volumetric: true,
    coverage,
    type: 0.75,
    phase: 'Horizon',
    noise: 'Alligator',
    shadows: true,
    ...opts,
  });
}

describe('cloud deck calibration', () => {
  beforeAll(() => {
    clouds = buildCloudSystem(new THREE.Scene());
  }, 30000);
  afterAll(() => clouds.dispose());

  it('tracks the requested coverage across the baked tile without clouds at zero', () => {
    const data = clouds.weatherTex.image.data as Uint8Array;
    for (const c of [0, 0.05, 0.22, 0.32, 0.5, 0.74, 0.8, 0.9, 0.95, 1]) {
      update(c, { mid: { type: 0.3, coverage: c } });
      const { x, y } = clouds.uniforms.coverageBias.value;
      expect(y).toBe(x);
      let sum = 0;
      for (let i = 0; i < data.length; i += 4) {
        const weather = Math.max(data[i], data[i + 1] * 0.62) / 255;
        sum += THREE.MathUtils.clamp(weather * 1.25 + x, 0, 1);
      }
      const mean = sum / (data.length / 4);
      if (c === 0 || c === 1) expect(mean).toBe(c);
      else expect(mean).toBeCloseTo(c, 2);
    }
  });

  it('projects Altostratus into the core, below even its lowest local cell top', () => {
    const mid = CLOUD_TYPES.Altostratus.mid!;
    update(0, { mid });
    const u = clouds.uniforms;
    const { x: altitude, y: path } = u.midShadow.value;
    const h = (altitude - u.midBase.value) / u.midT.value;
    const lowestTop = 0.32 + 0.66 * 0.8 * mid.type;
    expect(h).toBeGreaterThan(0.09);
    expect(h).toBeLessThan(lowestTop * 0.58);
    expect(path).toBeGreaterThan(0);
    expect(path).toBeLessThan(lowestTop * u.midT.value);
    expect(u.lowOn.value).toBe(0);
    expect(u.midOn.value).toBe(1);
    expect(u.shadowsOn.value).toBe(1);
    const builds = clouds.lightMapBuilds;
    update(0, { mid: { ...mid, density: 1 } });
    expect(clouds.lightMapBuilds).toBe(builds + 1);
  });

  it('disables stale shadows at clear sky and refreshes the maps immediately for towers or a mid deck', () => {
    update(0.8);
    const u = clouds.uniforms;
    const maps = clouds.lightMapBuilds;
    const probes = clouds.skyProbeBuilds;
    update(0, { cirrus: 1 });
    expect([u.lowOn.value, u.midOn.value, u.shadowsOn.value, u.lightMapOn.value]).toEqual([0, 0, 0, 0]);
    expect(clouds.lightMapBuilds).toBe(maps);
    expect(clouds.skyProbeBuilds).toBe(probes);
    update(0, { towering: 1 });
    expect([u.lowOn.value, u.midOn.value, u.shadowsOn.value, u.lightMapOn.value]).toEqual([1, 0, 1, 1]);
    expect(clouds.skyProbeBuilds).toBe(probes + 1);
    update(0, { mid: CLOUD_TYPES.Altostratus.mid });
    expect(clouds.skyProbeBuilds).toBe(probes + 2);
    expect(clouds.lightMapBuilds).toBe(maps + 2);
  });
});
