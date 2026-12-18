import { describe, expect, it } from 'vitest';
import {
  ArticulatedHumanoid,
  BALANCE_POLICY_ACT_DIM,
  BALANCE_POLICY_OBS_DIM,
  DmsLearnedBalanceController,
  buildBalanceTrainingSuite,
  countPolicyParams,
  createBalancePolicyTemplate,
  createDefaultBalancePolicy,
  decodePolicyBase64,
  encodePolicyBase64,
  flattenPolicyParams,
  runBalanceEpisode,
  unflattenPolicyParams,
} from '../src/kits/characters/index';

describe('Zero-assist learned balance policy (R3.1)', () => {
  it('flattens, unflattens, and base64-roundtrips policy weights deterministically', () => {
    const policy = createBalancePolicyTemplate(16);
    const n = countPolicyParams(policy);
    expect(n).toBe(BALANCE_POLICY_OBS_DIM * 16 + 16 + 16 * BALANCE_POLICY_ACT_DIM + BALANCE_POLICY_ACT_DIM);

    const flat = new Float32Array(n);
    for (let i = 0; i < n; i++) flat[i] = Math.sin(i * 0.13) * 0.25;
    unflattenPolicyParams(policy, flat);

    const roundFlat = flattenPolicyParams(policy);
    expect(roundFlat.length).toBe(n);
    for (let i = 0; i < n; i++) {
      expect(roundFlat[i]).toBeCloseTo(flat[i], 6);
    }

    const b64 = encodePolicyBase64(policy);
    const decoded = decodePolicyBase64(b64);
    expect(decoded.obsDim).toBe(BALANCE_POLICY_OBS_DIM);
    expect(decoded.actionDim).toBe(BALANCE_POLICY_ACT_DIM);
    expect(decoded.weightBytes).toBeLessThan(100_000);

    const obs = new Float32Array(BALANCE_POLICY_OBS_DIM).fill(0.2);
    const outA = new Float32Array(BALANCE_POLICY_ACT_DIM);
    const outB = new Float32Array(BALANCE_POLICY_ACT_DIM);
    policy.forward(obs, outA);
    decoded.forward(obs, outB);
    for (let i = 0; i < BALANCE_POLICY_ACT_DIM; i++) {
      expect(outB[i]).toBeCloseTo(outA[i], 6);
    }
  });

  it('runs with strictly zero external assist work and stays finite', () => {
    const rig = new ArticulatedHumanoid();
    const policy = createDefaultBalancePolicy();
    const ctrl = new DmsLearnedBalanceController(policy);
    const res = runBalanceEpisode(rig, ctrl, {
      seed: 1001,
      seconds: 3.5,
      pushImpulse: 0,
      pushAngle: 0,
      pushTime: 1.0,
    });
    expect(res.assistWork).toBe(0);
    expect(Number.isFinite(res.reward)).toBe(true);
    expect(Number.isFinite(res.finalPelvisY)).toBe(true);
  });

  it('default trained policy survives quiet standing and multi-directional pushes on unseen seeds at assist=0', () => {
    const rig = new ArticulatedHumanoid();
    const policy = createDefaultBalancePolicy();
    expect(policy.weightBytes).toBeLessThan(20_000);

    const ctrl = new DmsLearnedBalanceController(policy);
    const suite = buildBalanceTrainingSuite(1001, 16, 40);
    let survived = 0;
    let totalAssist = 0;
    for (let i = 0; i < suite.length; i++) {
      const res = runBalanceEpisode(rig, ctrl, suite[i]);
      if (i === 0) expect(res.survived).toBe(true); // quiet standing must survive
      if (res.survived) survived++;
      totalAssist += res.assistWork;
    }
    expect(totalAssist).toBe(0);
    expect(survived).toBeGreaterThanOrEqual(11);
  });
});
