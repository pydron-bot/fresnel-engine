import { readFileSync } from 'node:fs';
import * as T from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';
import type { CityMapFile } from '../src/kits/urban/index';
import { parkFlowers } from '../examples/curbside-city/island/parkFlowers';
import { compileNodeMaterial } from './fixtures/nodeShaders';

const city = JSON.parse(readFileSync('examples/public/assets/curbside/maps/city.json', 'utf8')) as CityMapFile;
const parks = city.surfaces.filter((s) => s.kind === 'park');

describe('Curbside park flowers', () => {
  it('keeps the centre and gravel ring clear on both quality tiers', () => {
    for (const small of [true, false]) {
      const garden = parkFlowers(city, small)!;
      const { geometry } = garden.mesh;
      const pos = geometry.getAttribute('position'),
        normals = geometry.getAttribute('normal');
      let min = Infinity,
        max = 0,
        height = 0,
        normalMin = Infinity;
      for (let i = 0; i < pos.count; i++) {
        const r = Math.hypot(pos.getX(i), pos.getZ(i));
        min = Math.min(min, r);
        max = Math.max(max, r);
        height = Math.max(height, pos.getY(i));
        normalMin = Math.min(normalMin, Math.hypot(normals.getX(i), normals.getY(i), normals.getZ(i)));
      }
      expect(min).toBeGreaterThan(2.2);
      expect(max).toBeLessThan(5);
      expect(height).toBeGreaterThan(0.45);
      expect(normalMin).toBeCloseTo(1);
      expect(geometry.index!.count / 3).toBeLessThan(small ? 7400 : 13200);
      expect(garden.mesh.material.transparent).toBe(false);
      garden.dispose();
    }
  });

  it('reuses one mesh across every stock park, tapers at distance and releases both resources', () => {
    const garden = parkFlowers(city, true)!;
    const { mesh } = garden;
    expect(parks.length).toBeGreaterThan(5);
    for (const p of parks) {
      const x = (p.poly[0][0] + p.poly[2][0]) / 2,
        z = (p.poly[0][1] + p.poly[2][1]) / 2;
      garden.update(x, z);
      expect(mesh.visible).toBe(true);
      expect(mesh.position.toArray()).toEqual([x, 0.058, z]);
      expect(mesh.scale.y).toBe(1);
      garden.update(x + 26, z);
      expect(mesh.scale.y).toBeCloseTo(0.5);
      garden.update(x + 32, z);
      expect(mesh.visible).toBe(false);
    }
    const onDispose = vi.fn();
    mesh.geometry.addEventListener('dispose', onDispose);
    mesh.material.addEventListener('dispose', onDispose);
    garden.dispose();
    expect(onDispose).toHaveBeenCalledTimes(2);
  });

  it('does not add flowers outside the clipped beds of small or irregular custom parks', () => {
    expect(
      parkFlowers(
        {
          ...city,
          surfaces: [
            {
              id: 'narrow',
              kind: 'park',
              poly: [
                [0, 0],
                [6, 0],
                [6, 30],
                [0, 30],
              ],
            },
            {
              id: 'wedge',
              kind: 'park',
              poly: [
                [0, 0],
                [30, 0],
                [2, 25],
                [0, 30],
              ],
            },
          ],
        },
        true,
      ),
    ).toBeNull();
  });

  it('builds the lit flower material for both renderers', () => {
    const garden = parkFlowers(city, true)!;
    const scene = new T.Scene();
    scene.add(garden.mesh);
    for (const lang of ['glsl', 'wgsl'] as const) {
      const result = compileNodeMaterial(garden.mesh, scene, new T.PerspectiveCamera(), lang);
      expect(result.vertex).toContain('color');
      expect(result.fragment.length).toBeGreaterThan(100);
    }
    garden.dispose();
  });
});
