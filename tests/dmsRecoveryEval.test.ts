/** Section 1: verify whole-body recovery pose validator rejects malformed fixtures and accepts valid ones. */
import { describe, expect, it } from 'vitest';
import {
  ARTICULATED_BODY as B,
  ArticulatedHumanoid,
  resetToGetUpPose,
  type GetUpStartPose,
} from '../src/kits/characters/index';
import {
  maxJointAnchorResidual,
  setupMalformedLegacyPose,
  validateStartPose,
} from '../scripts/dms-recovery-eval';

describe('Section 1: recovery start-pose validation', () => {
  it('rejects every legacy malformed upright pose (headY=1.64, broken anchors)', () => {
    for (const pose of ['squat', 'kneel', 'sideL', 'prone', 'supine'] as const) {
      const rig = new ArticulatedHumanoid();
      setupMalformedLegacyPose(rig, pose, 0);
      const v = validateStartPose(rig, pose);
      expect(v.ok, `${pose} should fail validator`).toBe(false);
      expect(v.reasons.length).toBeGreaterThan(0);
      if (pose === 'prone' || pose === 'supine' || pose === 'sideL') {
        expect(rig.bodies[B.HEAD].pos.y).toBeCloseTo(1.64, 2);
        expect(maxJointAnchorResidual(rig)).toBeGreaterThan(0.5);
      }
    }
  });

  it('accepts valid whole-body resetToGetUpPose fixtures across all 6 poses', () => {
    const poses: GetUpStartPose[] = ['squat', 'kneel', 'sideL', 'sideR', 'prone', 'supine'];
    for (const pose of poses) {
      const rig = new ArticulatedHumanoid();
      resetToGetUpPose(rig, pose, 30001);
      const v = validateStartPose(rig, pose);
      expect(v.ok, `${pose} failed: ${v.reasons.join('; ')}`).toBe(true);
      expect(v.finite).toBe(true);
      expect(v.maxAnchorResidual).toBeLessThan(0.06);
      expect(v.contacts).toBeGreaterThan(0);
      if (pose === 'prone' || pose === 'supine' || pose === 'sideL' || pose === 'sideR') {
        expect(v.headY).toBeLessThan(0.5);
      }
    }
  });
});
