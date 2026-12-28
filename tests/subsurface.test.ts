import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import {
  bakeVertexThickness,
  getPreIntegratedSssLut,
  setConstantThickness,
  sssModeIndex,
} from '../src/experimental/subsurface';

describe('subsurface scattering module', () => {
  it('maps all four SssModeName values deterministically', () => {
    expect(sssModeIndex('off')).toBe(0);
    expect(sssModeIndex('wrap')).toBe(1);
    expect(sssModeIndex('lut')).toBe(2);
    expect(sssModeIndex('burley')).toBe(3);
  });

  it('bakes valid aThickness values in [0, 1] for closed spheres and thin sheets', () => {
    const sphere = new THREE.SphereGeometry(0.5, 10, 8);
    const sThick = bakeVertexThickness(sphere, { rays: 3 });
    expect(sThick.length).toBe(sphere.getAttribute('position').count);
    expect(sphere.getAttribute('aThickness')).toBeTruthy();
    for (const v of sThick) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }

    const leaf = new THREE.PlaneGeometry(0.4, 0.6, 2, 2);
    const lThick = setConstantThickness(leaf, 0.12);
    expect(lThick[0]).toBeCloseTo(0.12, 4);
  });

  it('generates a 128x64 pre-integrated Burley LUT where red scatters farther than blue at terminator', () => {
    const lut = getPreIntegratedSssLut();
    expect(lut.image.width).toBe(128);
    expect(lut.image.height).toBe(64);
    const data = lut.image.data as Uint8Array;
    // Sample near shadow terminator (u ≈ 0.45 -> x=58) on high curvature row (y=56).
    const idx = (56 * 128 + 58) * 4;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b);
    expect(r).toBeGreaterThan(20);
  });
});
