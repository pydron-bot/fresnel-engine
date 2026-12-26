import { describe, expect, it } from 'vitest';
import { RainbowChance, rainbowSunFactor } from '../src/webgpu/sky/rainbow';

describe('rainbow', () => {
  it('favours low sun in daytime and vanishes at night or high noon', () => {
    expect(rainbowSunFactor(0.22, 0)).toBeGreaterThan(0.95);
    expect(rainbowSunFactor(0.75, 0)).toBe(0);
    expect(rainbowSunFactor(-0.05, 0)).toBe(0);
    expect(rainbowSunFactor(0.22, 0.8)).toBe(0);
  });

  it('triggers seldom when rain clears under a low sun and fades smoothly', () => {
    const won = new RainbowChance({ chance: 0.35, duration: 60, rand: () => 0.1 });
    expect(won.step(1, { rain: 0.7, wetness: 0.8, sunDirY: 0.22, night: 0 })).toBe(0);
    const vStart = won.step(4, { rain: 0.2, wetness: 0.6, sunDirY: 0.22, night: 0 });
    expect(won.isActive).toBe(true);
    expect(vStart).toBeGreaterThan(0);
    const vMid = won.step(15, { rain: 0.1, wetness: 0.5, sunDirY: 0.22, night: 0 });
    expect(vMid).toBeGreaterThan(vStart);
    const vEnd = won.step(45, { rain: 0.1, wetness: 0.2, sunDirY: 0.22, night: 0 });
    expect(vEnd).toBe(0);
    expect(won.isActive).toBe(false);

    const skipped = new RainbowChance({ chance: 0.35, rand: () => 0.9 });
    skipped.step(1, { rain: 0.7, wetness: 0.8, sunDirY: 0.22, night: 0 });
    expect(skipped.step(1, { rain: 0.2, wetness: 0.6, sunDirY: 0.22, night: 0 })).toBe(0);
    expect(skipped.isActive).toBe(false);
  });

  it('cancels early if heavy rain returns', () => {
    const r = new RainbowChance({ chance: 1, rand: () => 0 });
    r.step(1, { rain: 0.7, wetness: 0.8, sunDirY: 0.2, night: 0 });
    expect(r.step(6, { rain: 0.1, wetness: 0.6, sunDirY: 0.2, night: 0 })).toBeGreaterThan(0);
    expect(r.step(1, { rain: 0.85, wetness: 0.9, sunDirY: 0.2, night: 0 })).toBe(0);
    expect(r.isActive).toBe(false);
  });
});
