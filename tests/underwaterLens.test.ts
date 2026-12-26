import { describe, expect, it } from 'vitest';
import { LensDropsController, SNELL_CRITICAL_COS, snellWindowTransmission } from '../src/webgpu/water/underwaterLens';

describe('underwaterLens', () => {
  it('opens Snell window strictly inside the 48.6° critical angle', () => {
    expect(SNELL_CRITICAL_COS).toBeCloseTo(Math.cos(Math.asin(1 / 1.333)), 5);
    expect(snellWindowTransmission(0.95)).toBe(1);
    expect(snellWindowTransmission(0.3)).toBe(0);
    expect(snellWindowTransmission(SNELL_CRITICAL_COS)).toBeGreaterThan(0.3);
    expect(snellWindowTransmission(SNELL_CRITICAL_COS)).toBeLessThan(0.8);
  });

  it('triggers lens runoff drops upon surfacing and dries cleanly over ~3.8 s', () => {
    const d = new LensDropsController();
    expect(d.step(0.1, 2.0, 0.0)).toBe(0);
    expect(d.step(0.1, -1.0, 0.0)).toBe(0); // submerged: no air drops
    const surfaced = d.step(0.1, 0.6, 0.0);
    expect(surfaced).toBeGreaterThan(0.95);
    for (let i = 0; i < 18; i++) d.step(0.1, 0.6, 0.0);
    const mid = d.wetness;
    expect(mid).toBeLessThan(surfaced);
    expect(mid).toBeGreaterThan(0.2);
    for (let i = 0; i < 25; i++) d.step(0.1, 0.6, 0.0);
    expect(d.wetness).toBe(0);
  });
});
