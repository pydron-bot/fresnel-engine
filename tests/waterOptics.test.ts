import { describe, expect, it } from 'vitest';
import { beerLambertTransmittance, evalCausticBrightness, evalCausticFocus } from '../src/webgpu/water/waterOptics';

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

  it('focuses caustics sharpest around 1.9 m depth and blurs/fades shallow and deep', () => {
    const shallow = evalCausticFocus(0.2);
    const focus = evalCausticFocus(1.9);
    const deep = evalCausticFocus(7.0);
    expect(focus.sharpness).toBeGreaterThan(shallow.sharpness + 1.5);
    expect(focus.sharpness).toBeGreaterThan(deep.sharpness + 3.0);
    expect(focus.attenuation).toBeGreaterThan(shallow.attenuation * 4);
    expect(focus.attenuation).toBeGreaterThan(deep.attenuation * 3);
  });
});
