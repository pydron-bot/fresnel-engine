import { describe, expect, it } from 'vitest';
import { beerLambertTransmittance, evalCausticBrightness } from '../src/webgpu/water/waterOptics';

describe('waterOptics', () => {
  it('attenuates red far faster than green and blue under Beer-Lambert law', () => {
    const t0 = beerLambertTransmittance(0);
    expect(t0).toEqual([1, 1, 1]);
    const t4 = beerLambertTransmittance(4);
    expect(t4[2]).toBeGreaterThan(t4[1]);
    expect(t4[1]).toBeGreaterThan(t4[0]);
    expect(t4[0]).toBeLessThan(0.2);
  });

  it('produces animated non-negative bounded caustics over time', () => {
    const a = evalCausticBrightness(2.3, 4.1, 0.0);
    const b = evalCausticBrightness(2.3, 4.1, 1.5);
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThanOrEqual(2.2);
    expect(b).toBeGreaterThanOrEqual(0);
    expect(Math.abs(a - b)).toBeGreaterThan(0.01);
  });
});
