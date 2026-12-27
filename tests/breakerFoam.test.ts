import { describe, expect, it } from 'vitest';
import { langmuirStreakWeight, ShoreSprayEmitter } from '../src/webgpu/water/breakerFoam';
import { StormSea } from '../src/webgpu/water/stormSea';

describe('breakerFoam', () => {
  it('suppresses Langmuir streaks in calm or sheltered water and builds them in open storms', () => {
    expect(langmuirStreakWeight(0.1, 1.0)).toBe(0);
    expect(langmuirStreakWeight(1.0, 0.0)).toBe(0);
    expect(langmuirStreakWeight(1.0, 1.0)).toBeGreaterThan(0.85);
    expect(langmuirStreakWeight(1.0, 1.0)).toBeGreaterThan(langmuirStreakWeight(0.55, 1.0));
  });
});

describe('ShoreSprayEmitter', () => {
  it('throws as much spray on a mountain lake as at sea', () => {
    const thrown = (level: number): number => {
      const sea = new StormSea({ level }), spray = new ShoreSprayEmitter([{ x: 0, z: 0, nx: 1, nz: 0, height: level, width: 4 }]);
      sea.state = 0.5;
      spray.setWaveSampler((x, z, t) => sea.heightAt(x, z, t), level);
      let sum = 0;
      for (let t = 0; t < 20; t += 1 / 60) {
        spray.update(1 / 60, t, 0.5);
        sum += spray.active;
      }
      spray.dispose();
      sea.dispose();
      return sum;
    };
    const atSea = thrown(0);
    expect(atSea).toBeGreaterThan(500);
    for (const level of [12, -5]) expect(Math.abs(thrown(level) / atSea - 1)).toBeLessThan(0.02);
  });
});
