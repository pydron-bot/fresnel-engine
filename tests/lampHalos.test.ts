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

  it('has no halo come or go at once where more lamps stand in reach than are drawn', () => {
    // Lamps every 7 m on both sides of a street: about 37 within 65 m, 12 are drawn.
    const heads: number[] = [];
    for (let x = -200; x <= 400; x += 7) heads.push(x, -6, x + 3, 6);
    const seen = new Map<string, number>(), now = new Map<string, number>();
    const glows = { addFacing: (x: number, _y: number, z: number, _h: number, _w: number, _l: number, r: number) => { now.set(`${x},${z}`, r); } };
    let jump = 0, full = 0;
    for (let f = 0; f < 600; f++) {
      now.clear();
      const n = emitLampHalos(glows, heads, { x: f * 0.3, y: 2, z: 0 }, () => 0, () => true, { air: 1, strength: 1, reach: 65, maxHalos: 12, compact: true });
      expect(n).toBe(12);
      if (f) for (const k of new Set([...seen.keys(), ...now.keys()])) jump = Math.max(jump, Math.abs((now.get(k) ?? 0) - (seen.get(k) ?? 0)));
      seen.clear();
      for (const [k, v] of now) { seen.set(k, v); full = Math.max(full, v); }
    }
    expect(jump).toBeLessThan(full * 0.1);
  });
});
