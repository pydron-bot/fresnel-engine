import { describe, expect, it } from 'vitest';
import {
  ArticulatedHumanoid,
  DmsLearnedBalanceController,
  DmsLearnedGetUpController,
  GETUP_POLICY_ACT_DIM,
  GETUP_POLICY_OBS_DIM,
  buildGetUpTrainingSuite,
  countPolicyParams,
  createDefaultGetUpPolicy,
  createGetUpPolicyTemplate,
  runGetUpEpisode,
} from '../src/kits/characters/index';

describe('Zero-assist learned get-up policy (R3.2)', () => {
  it('has compact deterministic weights and runs with strictly zero external assist', () => {
    const template = createGetUpPolicyTemplate();
    expect(template.obsDim).toBe(GETUP_POLICY_OBS_DIM);
    expect(template.actionDim).toBe(GETUP_POLICY_ACT_DIM);
    expect(countPolicyParams(template)).toBeGreaterThan(0);

    const policy = createDefaultGetUpPolicy();
    expect(policy.weightBytes).toBeLessThan(20_000);

    const rig = new ArticulatedHumanoid();
    const getUp = new DmsLearnedGetUpController(policy);
    const bal = new DmsLearnedBalanceController();
    const res = runGetUpEpisode(rig, getUp, bal, { seed: 1001, pose: 'squat', seconds: 4.5 });
    expect(res.assistWork).toBe(0);
    expect(Number.isFinite(res.reward)).toBe(true);
    expect(res.maxPelvisY).toBeGreaterThan(0.5);
  });

  it('default trained policy rises from squat poses on unseen seeds at strictly assist=0', () => {
    const rig = new ArticulatedHumanoid();
    const getUp = new DmsLearnedGetUpController(createDefaultGetUpPolicy());
    const bal = new DmsLearnedBalanceController();

    const suite = buildGetUpTrainingSuite(1001, 0, 6, 0);
    let stood = 0;
    let totalAssist = 0;
    for (const ep of suite) {
      const res = runGetUpEpisode(rig, getUp, bal, ep);
      if (res.stoodUp) stood++;
      totalAssist += res.assistWork;
    }
    expect(totalAssist).toBe(0);
    expect(stood).toBeGreaterThanOrEqual(5);
  });

  it('stays finite with zero external assist across prone, supine, and side fallen poses', () => {
    const rig = new ArticulatedHumanoid();
    const getUp = new DmsLearnedGetUpController(createDefaultGetUpPolicy());
    const bal = new DmsLearnedBalanceController();
    const suite = buildGetUpTrainingSuite(1001, 3, 4, 0);
    for (const ep of suite) {
      const res = runGetUpEpisode(rig, getUp, bal, ep);
      expect(res.assistWork).toBe(0);
      expect(Number.isFinite(res.reward)).toBe(true);
      expect(Number.isFinite(res.maxPelvisY)).toBe(true);
    }
  });
});
