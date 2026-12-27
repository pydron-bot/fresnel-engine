import { describe, expect, it } from 'vitest';
import { langmuirStreakWeight } from '../src/webgpu/water/breakerFoam';

describe('breakerFoam', () => {
  it('suppresses Langmuir streaks in calm or sheltered water and builds them in open storms', () => {
    expect(langmuirStreakWeight(0.1, 1.0)).toBe(0);
    expect(langmuirStreakWeight(1.0, 0.0)).toBe(0);
    expect(langmuirStreakWeight(1.0, 1.0)).toBeGreaterThan(0.85);
    expect(langmuirStreakWeight(1.0, 1.0)).toBeGreaterThan(langmuirStreakWeight(0.55, 1.0));
  });
});
