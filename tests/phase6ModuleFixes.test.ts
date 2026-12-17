/**
 * Fixes to the Phase 6 modules found wiring them into Curbside (6.10.x):
 *  - `world/puddles.ts`: the CPU hash / noise / fBm are the original's (`ubHash`'s PCG lattice hash, `ubNoise`'s
 *    256² noise texture, `ubFbm`'s 0.6 / 0.28 / 0.12 octaves), not a sine hash and a 0.5 / 0.25 / 0.125 fBm;
 *  - `webgpu/water/disturbers.ts`: a half-float field (32-bit floats don't filter linearly everywhere), no work or
 *    upload while idle, the rim kept calm with reused buffers;
 *  - `render/seeThrough.ts`: the analytic Bayer threshold is the original's matrix.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import {
  BAYER_4X4,
  WaterDisturbers,
  puddleFbmCpu,
  puddleHashCpu,
  puddleNoiseCpu,
  evalPuddleMaskCpu,
} from '../src/index';
import {
  makeWorldNoiseTexture,
} from '../src/kits/urban/index';

/** The original's `ubHash` (shaderLib.ts), written out. */
function ubHash(x: number, z: number): number {
  const q0 = (Math.trunc(x) + 1048576) >>> 0;
  const q1 = (Math.trunc(z) + 1048576) >>> 0;
  const v = (Math.imul(q0, 1597334677) ^ Math.imul(q1, 3812015801)) >>> 0;
  const state = (Math.imul(v, 747796405) + 2891336453) >>> 0;
  const word = Math.imul((state >>> ((state >>> 28) + 4)) ^ state, 277803737) >>> 0;
  return (((word >>> 22) ^ word) >>> 0) / 4294967296;
}

describe('puddles.ts reads the original noise', () => {
  it('puddleHashCpu is ubHash (the PCG lattice hash)', () => {
    for (const [x, z] of [[0, 0], [1, 2], [-7, 13], [123, -456], [20.9, 3.2]]) expect(puddleHashCpu(x, z)).toBe(ubHash(x, z));
  });

  it('puddleNoiseCpu is the shared noise texture at lattice points, bilinear (smoothstepped) between', () => {
    const tex = makeWorldNoiseTexture();
    const data = tex.image.data as Uint8Array;
    for (const [x, z] of [[0, 0], [5, 9], [255, 3], [-1, -1], [300, 17]]) {
      const ix = ((x % 256) + 256) % 256;
      const iz = ((z % 256) + 256) % 256;
      expect(puddleNoiseCpu(x, z)).toBeCloseTo(data[iz * 256 + ix] / 255, 9);
    }
    const mid = puddleNoiseCpu(10.5, 20);
    expect(mid).toBeCloseTo((data[20 * 256 + 10] + data[20 * 256 + 11]) / 2 / 255, 9);
    tex.dispose();
  });

  it('puddleFbmCpu is ubFbm (0.6 / 0.28 / 0.12, ×2.13 + 17, ×4.37 + 41)', () => {
    const x = 13.7, z = -4.1;
    const want = puddleNoiseCpu(x, z) * 0.6 + puddleNoiseCpu(x * 2.13 + 17, z * 2.13 + 17) * 0.28 + puddleNoiseCpu(x * 4.37 + 41, z * 4.37 + 41) * 0.12;
    expect(puddleFbmCpu(x, z)).toBeCloseTo(want, 12);
    // Some puddles somewhere along a street at full wetness, none dry.
    let wet = 0;
    for (let i = 0; i < 400; i++) if (evalPuddleMaskCpu(i * 0.7, 3, 1, 1) > 0.5) wet++;
    expect(wet).toBeGreaterThan(5);
    expect(evalPuddleMaskCpu(3, 3, 0, 1)).toBe(0);
  });
});

describe('WaterDisturbers', () => {
  it('uploads a half-float field (filterable on WebGPU and WebGL 2)', () => {
    const d = new WaterDisturbers({ tier: 'phone' });
    expect(d.texture.type).toBe(THREE.HalfFloatType);
    expect(d.texture.image.data).toBeInstanceOf(Uint16Array);
    expect(d.res).toBe(64);
    d.dispose();
  });

  it('does no work and uploads nothing while idle; settles back to idle', () => {
    const d = new WaterDisturbers({ tier: 'phone', span: 32 });
    const v0 = d.texture.version;
    for (let i = 0; i < 10; i++) d.step(1 / 60, 0, 0, []);
    expect(d.texture.version).toBe(v0);
    d.step(1 / 60, 0, 0, [{ id: 'a', x: 0, y: 2, z: 0, radius: 1 }]);
    d.step(1 / 60, 0, 0, [{ id: 'a', x: 0, y: 0, z: 0, radius: 1 }]);
    expect(d.texture.version).toBeGreaterThan(v0);
    for (let i = 0; i < 3000; i++) d.step(1 / 60, 0, 0, []);
    const v1 = d.texture.version;
    d.step(1 / 60, 0, 0, []);
    expect(d.texture.version).toBe(v1);
    d.dispose();
  });

  it('keeps the rim calm while the field follows the focus', () => {
    const d = new WaterDisturbers({ tier: 'phone', span: 32 });
    for (let i = 0; i < 120; i++) {
      const x = i * 0.2;
      d.step(1 / 60, x, 0, [{ id: 'car', x, y: 0.3, z: 0, radius: 1.4 }]);
    }
    const res = d.res;
    const h = d.texture.image.data as Uint16Array;
    let rim = 0;
    for (let k = 0; k < res; k++) {
      rim += Math.abs(THREE.DataUtils.fromHalfFloat(h[k * 4]));
      rim += Math.abs(THREE.DataUtils.fromHalfFloat(h[((res - 1) * res + k) * 4]));
    }
    expect(rim).toBe(0);
    d.dispose();
  });
});

describe('seeThrough.ts Bayer threshold', () => {
  it('the analytic form (bayer4x4Node) is the original matrix', () => {
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 4; x++) {
        const x0 = x % 2, x1 = Math.floor(x / 2), y0 = y % 2, y1 = Math.floor(y / 2);
        expect(Math.abs(x0 - y0) * 8 + y0 * 4 + Math.abs(x1 - y1) * 2 + y1).toBe(BAYER_4X4[y * 4 + x]);
      }
    }
  });
});
