import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three/webgpu';
import { CloudFormation } from '../src/webgpu/sky/formation';
import { bakeFormationLight } from '../src/webgpu/sky/formationLight';

describe('formation optics', () => {
  it.each([0, 1, 2])('propagates occlusion away from light along axis %i', (axis) => {
    const n = 9,
      stride = n ** axis;
    const density = new Float32Array(n ** 3);
    const i = Math.floor(n ** 3 / 2);
    density[i] = 1;
    const out = new Uint8Array(4 * density.length);
    for (const sign of [-1, 1]) {
      const direction = [0, 0, 0];
      direction[axis] = sign;
      bakeFormationLight(density, n, direction, out);
      const behind = 4 * (i - stride * sign);
      expect(out[4 * i]).toBe(255);
      expect(out[behind + 1]).toBeLessThan(100);
      expect(out[4 * (i + stride * sign) + 1]).toBe(255);
      expect(out[4 * (i - n) + 2]).toBeLessThan(150);
      expect(out[4 * i + 3]).toBeGreaterThan(0);
      expect(out[behind + 3]).toBeGreaterThan(0);
    }
  });
  it('interpolates the column across oblique slice boundaries and resets cleanly', () => {
    const n = 7,
      d = new Float32Array(n ** 3),
      o = new Uint8Array(d.length * 4);
    const i = Math.floor(n ** 3 / 2);
    d[i] = 1;
    bakeFormationLight(d, n, [2 / Math.sqrt(5), 1 / Math.sqrt(5), 0], o);
    expect(o[4 * (i - 1) + 1]).toBe(o[4 * (i - 1 - n) + 1]);
    expect(o[4 * (i - 1) + 1]).toBeLessThan(255);
    expect(o[4 * (i - 1 + n) + 1]).toBe(255);
    d.fill(0);
    bakeFormationLight(d, n, [1, 0, 0], o);
    expect(o.every((v, i) => v === [0, 255, 255, 0][i % 4])).toBe(true);
  });
  it('preserves texture identity and only rebakes for changes in sun or shape', () => {
    const cloud = new CloudFormation({ quality: 'phone', seed: 18 });
    const field = cloud.field;
    const sun = new Vector3(1, 1, 0).normalize();
    expect(cloud.illuminate(sun)).toBe(true);
    const initial = field.version;
    cloud.center.x += 520;
    cloud.regenerate('cumulus', 18);
    expect(cloud.illuminate(sun)).toBe(false);
    expect(field.version).toBe(initial);
    expect(cloud.illuminate(sun.negate())).toBe(true);
    cloud.regenerate('supercell', -1);
    expect(cloud.seed).toBe(4294967295);
    expect(cloud.illuminate(sun)).toBe(true);
    expect(cloud.field).toBe(field);
    expect(field.version).toBe(initial + 2);
    cloud.dispose();
  });
});
