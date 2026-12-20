import { expect, it } from 'vitest';
import { moonDirection } from '../src/experimental/moonlight';
import { coastLighting } from '../examples/bay/coast';
it('shares a continuous moon through midnight with dry, cloudy and daytime light levels', () => {
  const a = coastLighting();
  for (let i = -24; i <= 24; i++) {
    expect(moonDirection(i).length()).toBeCloseTo(1);
    expect(moonDirection(i).distanceTo(moonDirection(i + 24))).toBeLessThan(1e-8);
  }
  a.update(12, 0);
  expect(a.moonPower).toBe(0);
  a.update(22.6, 0);
  expect(a.moonPower).toBeCloseTo(1);
  expect(a.moonDir).toEqual(moonDirection(22.6));
  a.update(22.6, 1);
  expect(a.moonPower).toBeLessThan(0.2);
  expect(() => moonDirection(NaN)).toThrow();
});
