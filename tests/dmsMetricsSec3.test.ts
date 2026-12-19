/** Follow-up Section 3: verify Wilson CI bounds and per-shape clearance detection. */
import { describe, expect, it } from 'vitest';
import { ARTICULATED_BODY as B, ArticulatedHumanoid } from '../src/kits/characters/index';
import { minAllBodyProbeClearance, wilsonInterval } from '../scripts/dms-eval-m4';

describe('Section 3: physical metrics helpers', () => {
  it('computes proper Wilson 95% confidence bounds inside [0, 1]', () => {
    const [loFull, hiFull] = wilsonInterval(24, 24);
    expect(loFull).toBeCloseTo(0.862, 2);
    expect(hiFull).toBeCloseTo(1.0, 5);

    const [loZero, hiZero] = wilsonInterval(0, 24);
    expect(loZero).toBeCloseTo(0.0, 5);
    expect(hiZero).toBeCloseTo(0.138, 2);

    for (let k = 0; k <= 24; k++) {
      const [lo, hi] = wilsonInterval(k, 24);
      expect(lo).toBeGreaterThanOrEqual(0);
      expect(hi).toBeLessThanOrEqual(1);
      expect(lo).toBeLessThanOrEqual(k / 24 + 1e-9);
      expect(hi).toBeGreaterThanOrEqual(k / 24 - 1e-9);
    }
  });

  it('detects floor penetration on a non-pelvis body even when pelvis stays high', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    expect(minAllBodyProbeClearance(rig)).toBeGreaterThan(-0.05);
    // Intentionally push HEAD below ground while keeping PELVIS upright at ~0.95 m
    rig.bodies[B.HEAD].pos.y = -0.3;
    expect(rig.bodies[B.PELVIS].pos.y).toBeGreaterThan(0.8);
    expect(minAllBodyProbeClearance(rig)).toBeLessThan(-0.2);
  });
});
