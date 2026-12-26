import { describe, expect, it } from 'vitest';
import { snowSparkleCpu } from '../src/world/snowSparkle';

describe('snowSparkle', () => {
  it('shifts crystal glints as the camera moves', () => {
    const sample = (vx: number, vy: number, vz: number) => {
      const len = Math.hypot(vx, vy, vz);
      const out: number[] = [];
      for (let i = 0; i < 600; i++) {
        out.push(snowSparkleCpu(i * 0.031, (i * 0.017) % 1.7, vx / len, vy / len, vz / len, 0.3, 0.7, 0.6));
      }
      return out;
    };
    const a = sample(0.2, 0.5, 0.8);
    const b = sample(-0.6, 0.4, 0.65);
    const maxA = Math.max(...a);
    const maxB = Math.max(...b);
    expect(maxA).toBeGreaterThan(0);
    expect(maxB).toBeGreaterThan(0);
    const changed = a.filter((v, i) => Math.abs(v - b[i]) > 0.005).length;
    expect(changed).toBeGreaterThan(0);
  });

  it('keeps most points dark so sparkles read as pinpoints rather than flat noise', () => {
    let lit = 0;
    const total = 30 * 30;
    for (let x = 0; x < 30; x++) {
      for (let z = 0; z < 30; z++) {
        if (snowSparkleCpu(x * 0.035, z * 0.037, 0.1, 0.8, 0.5, 0.1, 0.8, 0.5) > 0.005) lit++;
      }
    }
    expect(lit).toBeGreaterThan(0);
    expect(lit).toBeLessThan(total * 0.2);
  });
});
