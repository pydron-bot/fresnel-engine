import { describe, expect, it } from 'vitest';
import {
  ArticulatedHumanoid,
  DmsLearnedBalanceController,
  DmsLearnedGetUpController,
  DmsSupervisor,
  GETUP_POLICY_ACT_DIM,
  GETUP_POLICY_OBS_DIM,
  buildGetUpTrainingSuite,
  countPolicyParams,
  createDefaultGetUpPolicy,
  createGetUpPolicyTemplate,
  resetToGetUpPose,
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

describe('DmsSupervisor learned get-up integration (R3.2 / R3.3)', () => {
  it('stands up from a squat into learned balance with strictly zero external assist', () => {
    const rig = new ArticulatedHumanoid();
    const dms = new DmsSupervisor(rig, {
      useLearnedBalance: true,
      useLearnedGetUp: true,
      getUpAssist: 0,
      motorBlend: 0,
    });
    resetToGetUpPose(rig, 'squat', 1001);
    rig.resetAssistStats();
    dms.send('getUp');

    expect(dms.useLearnedGetUp).toBe(true);
    expect(dms.getTelemetry().learnedGetUp).toBe(true);

    let handedToBalance = false;
    let peakHeight = 0;
    for (let i = 0; i < 180; i++) {
      dms.step(1 / 60, { heightAt: () => 0, groundFriction: 0.88 });
      peakHeight = Math.max(peakHeight, dms.sensorsView.pelvisHeight);
      if (dms.isActive('balance')) {
        handedToBalance = true;
      }
    }

    expect(handedToBalance).toBe(true);
    expect(rig.assistStats.work).toBe(0);
    expect(peakHeight).toBeGreaterThan(0.75);
  });

  it('toggles learned get-up cleanly at runtime', () => {
    const rig = new ArticulatedHumanoid();
    const dms = new DmsSupervisor(rig);
    expect(dms.useLearnedGetUp).toBe(false);
    dms.setLearnedGetUp(true);
    expect(dms.useLearnedGetUp).toBe(true);
    expect(dms.getTelemetry().learnedGetUp).toBe(true);
    dms.setLearnedGetUp(false);
    expect(dms.useLearnedGetUp).toBe(false);
  });
});
