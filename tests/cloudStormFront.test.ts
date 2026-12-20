import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { Fn, float, vec3 } from 'three/tsl';
import { StormFront } from '../src/webgpu/sky/stormFront';
import { buildCloudSystem } from '../src/webgpu/sky/clouds';
import { marchStorm } from '../src/webgpu/sky/stormMarch';
import { GameSky } from '../src/webgpu/game/gameSky';
import { WeatherCycle } from '../src/world/weatherCycle';
import { compileNodeMaterial, wgslTextureBindings } from './fixtures/nodeShaders';

function front() {
  return new StormFront({ seed: 18, quality: 'phone', center: new THREE.Vector3(8200, 3000, -1530), size: 4200 });
}

describe('StormFront', () => {
  it('places the rain underneath each shifted updraft, leaves the high sky and neighbouring districts dry', () => {
    const f = front();
    for (const time of [0, 17, 33, 58, 79]) {
      f.time = time;
      f.advance(0);
      const wet = f.cells.reduce((a, b) => (a.rain > b.rain ? a : b));
      const x = f.center.x + wet.rainX * 4200,
        z = f.center.z + wet.rainZ * 4200;
      expect(f.rainAt(x, z)).toBeGreaterThan(0.25);
      expect(f.rainAt(x, z, 4000)).toBe(0);
      expect(f.rainAt(x + 10000, z)).toBe(0);
      expect(f.rainAt(x, z, -1)).toBe(0);
      f.precipitation = 0;
      f.advance(0);
      expect(f.rainAt(x, z)).toBe(0);
      f.precipitation = 1;
    }
    f.dispose();
  });
  it('follows the world cycle, freezes and seeks without rebuilding irradiance every tick', () => {
    const f = front();
    const weather = new WeatherCycle(() => 0.5);
    f.weather = weather;
    f.advance(0);
    expect(f.volumes[0].shower.value.w).toBe(0);
    weather.set(true, 100, false);
    weather.step(10);
    f.autoAdvance = false;
    f.advance(10);
    expect(f.time).toBe(0);
    expect(f.volumes[0].shower.value.w).toBeGreaterThan(0);
    const sun = new THREE.Vector3(1, 0.1, 0.2).normalize();
    f.illuminate(sun);
    const versions = [f, ...f.companions].map((c) => c.field.version);
    f.autoAdvance = true;
    f.advance(1);
    expect(f.illuminate(sun)).toBe(false);
    expect(f.time).toBe(1);
    expect(f.volumes.some((v) => v.activity.value.z < 0.99)).toBe(true);
    expect([f, ...f.companions].map((c) => c.field.version)).toEqual(versions);
    f.regenerate('anvil', 889);
    expect(f.illuminate(sun)).toBe(true);
    expect([f, ...f.companions].map((c) => c.field.version)).toEqual(versions.map((v) => v + 1));
    const disposed = vi.fn();
    for (const cell of [f, ...f.companions]) cell.field.addEventListener('dispose', disposed);
    f.dispose();
    expect(disposed).toHaveBeenCalledTimes(3);
  });
  it('keeps discharges opt-in even when holding a seeded flash', () => {
    const f = front();
    f.time = 3;
    f.advance(0);
    expect(f.flash).toBe(0);
    f.lightning = true;
    f.advance(0);
    expect(f.flash).toBeGreaterThan(0.1);
    f.humidity = 0;
    f.advance(0);
    expect(f.flash).toBe(0);
    expect(f.volumes.every((v) => v.activity.value.x === 0)).toBe(true);
    f.dispose();
  });
  it('installs the front once and restores manual weather on removal', () => {
    const f = front(),
      invalidate = vi.fn();
    const sky = Object.assign(Object.create(GameSky.prototype), {
      rain: 0.25,
      shower: 0,
      pipeline: { invalidate },
      cloudSystem: {},
    }) as GameSky;
    sky.setStormFront(f);
    sky.setStormFront(f);
    expect(sky.stormFront).toBe(f);
    expect(invalidate).toHaveBeenCalledTimes(1);
    const x = f.center.x + f.cells[0].rainX * 4200,
      z = f.center.z + f.cells[0].rainZ * 4200;
    expect(sky.rainAt(x, z)).toBeCloseTo(0.25 + 0.75 * f.rainAt(x, z));
    expect(sky.rainAt(x + 20000, z)).toBe(0.25);
    sky.setStormFront(null);
    expect(invalidate).toHaveBeenCalledTimes(2);
    expect(sky.rainAt(x, z)).toBe(0.25);
    f.dispose();
  });
  it.each(['wgsl', 'glsl'] as const)('builds a bounded joint march on %s', (backend) => {
    const f = front(),
      sky = buildCloudSystem(new THREE.Scene());
    const material = new THREE.NodeMaterial();
    material.fragmentNode = Fn(() =>
      marchStorm(f, sky, vec3(0, 0, 2), vec3(0, 0, -1), float(10), float(1).greaterThan(0), float(0.5)),
    )();
    const { fragment } = compileNodeMaterial(
      new THREE.QuadMesh(material),
      new THREE.Scene(),
      new THREE.PerspectiveCamera(),
      backend,
    );
    expect(fragment).not.toMatch(/NaN|Infinity/);
    expect(fragment).toContain('exp(');
    if (backend === 'wgsl') expect(wgslTextureBindings(fragment)).toBeLessThanOrEqual(7);
    material.dispose();
    sky.dispose();
    f.dispose();
  });
});
