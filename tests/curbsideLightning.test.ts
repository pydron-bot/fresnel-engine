import { describe, expect, it } from 'vitest';
import { GRADED_LIGHTNING_SCALE, lightningFlashForTier } from '../examples/curbside-city/island/sky';
import { PassingStorm } from '../examples/curbside-city/passingStorm';
import { WeatherCycle } from '../src/index';

describe('Curbside lightning safety & tier scaling (Job 58)', () => {
  it('leaves phone, low, and medium unchanged and scales high/ultra down cleanly', () => {
    expect(lightningFlashForTier(0.95, 'phone', false)).toBe(0.95);
    expect(lightningFlashForTier(0.95, 'low', false)).toBe(0.95);
    expect(lightningFlashForTier(0.95, 'medium', false)).toBe(0.95);
    expect(lightningFlashForTier(0.95, 'high', false)).toBeCloseTo(0.95 * GRADED_LIGHTNING_SCALE, 6);
    expect(lightningFlashForTier(0.95, 'ultra', false)).toBeCloseTo(0.95 * GRADED_LIGHTNING_SCALE, 6);
    expect(lightningFlashForTier(0.95, 'high', false)).toBeLessThan(0.3);
  });

  it('suppresses flashes when reduceMotion is on', () => {
    expect(lightningFlashForTier(1, 'phone', true)).toBe(0);
    expect(lightningFlashForTier(1, 'high', true)).toBe(0);
    expect(lightningFlashForTier(1, 'ultra', true)).toBe(0);
  });

  it('caps lightning strikes to at most 3 within any 1-second window even if strikeIn is reset', () => {
    const storm = new PassingStorm(() => 0);
    const cycle = { isRaining: true, isSnowing: false, rain: 1, snow: 0, wetness: 1, cover: 0 } as unknown as WeatherCycle;
    let strikes = 0;
    let lastStruckAt = -Infinity;
    for (let i = 0; i < 20; i++) {
      (storm as unknown as { strikeIn: number }).strikeIn = 0;
      storm.step(0.04, cycle, 'storm', 0, 0);
      const struckAt = (storm as unknown as { struckAt: number }).struckAt;
      if (struckAt !== lastStruckAt) {
        strikes++;
        lastStruckAt = struckAt;
      }
    }
    expect(strikes).toBeLessThanOrEqual(3);
  });
});
