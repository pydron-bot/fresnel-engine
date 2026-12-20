import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { Fn, float, uniform, vec3, vec4 } from 'three/tsl';
import { bakeFormationLight } from '../src/webgpu/sky/formationLight';
import { formationLighting } from '../src/webgpu/sky/formationScatter';
import { compileNodeMaterial, wgslTextureBindings } from './fixtures/nodeShaders';

describe('local cloud light transport', () => {
  const n = 17;
  const middle = (n ** 3 - 1) / 2;
  const density = () => new Float32Array(n ** 3);
  function bake(mass: Float32Array, sun: number[]) {
    const field = new Uint8Array(mass.length * 4);
    bakeFormationLight(mass, n, sun, field);
    return (i: number, channel = 3) => field[i * 4 + channel];
  }

  it.each([0, 1, 2])('scatters preferentially away from the sun and reverses along axis %i', (axis) => {
    const stride = n ** axis;
    const side = n ** ((axis + 1) % 3);
    const mass = density();
    mass[middle] = 1;
    const sun = [0, 0, 0];
    sun[axis] = 1;
    const a = bake(mass, sun);
    sun[axis] = -1;
    const b = bake(mass, sun);
    expect(a(middle - stride)).toBeGreaterThan(a(middle + side));
    expect(a(middle + side)).toBeGreaterThan(a(middle + stride));
    expect(a(middle + side)).toBe(a(middle - side));
    expect(a(middle - stride)).toBe(b(middle + stride));
    expect(a(middle + stride)).toBe(b(middle - stride));
    expect(a(middle - stride * 5)).toBeLessThan(a(middle - stride));
  });

  it('relays light around a corner only when there are droplets to scatter it again', () => {
    const mass = density();
    const sun = [0, 0, 1];
    const sensor = middle + n;
    mass[middle + 1] = 1;
    const diagonal = bake(mass, sun);
    expect(diagonal(sensor)).toBe(0);
    mass[middle] = 1;
    const both = bake(mass, sun);
    mass[middle + 1] = 0;
    const one = bake(mass, sun);
    // The diagonal source leaves the direct sun and sky paths at the sensor unchanged.
    expect(both(sensor, 1)).toBe(one(sensor, 1));
    expect(both(sensor, 2)).toBe(one(sensor, 2));
    expect(both(sensor)).toBeGreaterThan(one(sensor));
  });

  it('never wraps light across rows or slices', () => {
    const mass = density();
    mass[n - 1] = 1;
    mass[n * n - 1] = 1;
    const at = bake(mass, [0, 0, 1]);
    expect(at(n)).toBe(0);
    expect(at(n * n)).toBe(0);
  });

  it.each(['glsl', 'wgsl'] as const)('builds the atmospheric source for %s with no extra samplers', (backend) => {
    const mat = new THREE.NodeMaterial();
    mat.fragmentNode = Fn(() => {
      const sky = {
        sunDir: uniform(new THREE.Vector3(0, 1, 0)),
        sunCol: uniform(new THREE.Color(1, 1, 1)),
        skyTop: uniform(new THREE.Color(0.3, 0.5, 1)),
        skyHoriz: uniform(new THREE.Color(0.5, 0.65, 0.85)),
        skyShadow: uniform(new THREE.Color(0.25, 0.35, 0.5)),
        rain: uniform(0),
      };
      const light = formationLighting(sky, vec3(0, 0, -1), uniform(1));
      return vec4(
        light(
          vec4(1, 0.3, 0.4, 0.1),
          float(1),
          float(0.4),
          float(1),
          float(1),
          float(2500),
          uniform(0.5),
          uniform(0.2),
        ),
        1,
      );
    })();
    const { fragment } = compileNodeMaterial(
      new THREE.QuadMesh(mat),
      new THREE.Scene(),
      new THREE.PerspectiveCamera(),
      backend,
    );
    expect(fragment).toContain('exp(');
    expect(fragment).not.toMatch(/NaN|Infinity|uniform [^;]*sampler[23]D/);
    expect(wgslTextureBindings(fragment)).toBe(0);
    mat.dispose();
  });
});
