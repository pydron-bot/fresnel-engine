import { describe, expect, it } from 'vitest';
import { breakerEnergy, shoalGain, swashRunup, wetSandFactor } from '../src/webgpu/water/shorePhysics';

describe('shorePhysics', () => {
  it('shoals wave height smoothly in shallow water before dropping to zero on dry land', () => {
    expect(shoalGain(-0.5, 0.8)).toBe(0);
    expect(shoalGain(20, 0.8)).toBeCloseTo(1, 5);
    expect(shoalGain(2.2, 0.8)).toBeGreaterThan(1.3);
    expect(shoalGain(2.2, 0.8)).toBeGreaterThan(shoalGain(2.2, 0.1));
  });

  it('concentrates breaking roller energy along shallow crests and strengthens in storms', () => {
    expect(breakerEnergy(14, 0.72, 1.0)).toBe(0);
    const lipCalm = breakerEnergy(1.4, 0.75, 0.1);
    const lipStorm = breakerEnergy(1.4, 0.75, 1.0);
    const trough = breakerEnergy(1.4, 0.05, 1.0);
    expect(lipStorm).toBeGreaterThan(lipCalm);
    expect(lipStorm).toBeGreaterThan(trough * 4);
  });

  it('retains a slowly drying wet-sand band above the receding swash edge', () => {
    const surge = swashRunup(1.4, 0.7);
    const ebb = swashRunup(4.2, 0.7);
    expect(surge.runup).toBeGreaterThan(ebb.runup);
    expect(ebb.wetEnvelope).toBeGreaterThan(ebb.runup / (0.28 + 0.54 * 0.7));
    expect(wetSandFactor(0.15, 4.2, 0.7)).toBeGreaterThan(wetSandFactor(1.8, 4.2, 0.7));
  });
});
