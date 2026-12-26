import { describe, expect, it } from 'vitest';
import { emitLampHalos, lampHaloAmount } from '../src/vfx/lampHalos';

describe('lampHalos', () => {
  it('stays off in clear air or full daylight and rises in mist/rain at night', () => {
    expect(lampHaloAmount(0, 1, 1)).toBe(0);
    expect(lampHaloAmount(1, 0, 0)).toBe(0);
    expect(lampHaloAmount(1, 0.8, 0)).toBeGreaterThan(0.7);
    expect(lampHaloAmount(1, 0, 0.8)).toBeGreaterThan(0.65);
  });

  it('caps to nearest lit lamps and emits compact single sprite on phone', () => {
    const calls: number[][] = [];
    const glows = {
      addFacing: (x: number, y: number, z: number, _h: number, w: number) => {
        calls.push([x, y, z, w]);
      },
    };
    // 4 lamps along +x: 10, 20, 30, 200 (last beyond reach; 20 unlit)
    const heads = [10, 0, 20, 0, 30, 0, 200, 0];
    const nCompact = emitLampHalos(glows, heads, { x: 0, y: 2, z: 0 }, () => 0, (x) => x !== 20, {
      air: 0.8,
      strength: 0.9,
      reach: 100,
      maxHalos: 2,
      compact: true,
    });
    expect(nCompact).toBe(2);
    expect(calls.length).toBe(2);
    expect(calls.map((c) => c[0])).toEqual([10, 30]);

    calls.length = 0;
    const nFull = emitLampHalos(glows, heads, { x: 0, y: 2, z: 0 }, () => 0, () => true, {
      air: 0.8,
      strength: 0.9,
      reach: 100,
      maxHalos: 2,
      compact: false,
    });
    expect(nFull).toBe(2);
    expect(calls.length).toBe(4);
    expect(calls.map((c) => c[0])).toEqual([10, 10, 20, 20]);
  });
});
