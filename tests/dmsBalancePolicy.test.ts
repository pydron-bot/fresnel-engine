import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  ARTICULATED_BODY,
  ArticulatedHumanoid,
  BALANCE_POLICY_ACT_DIM,
  BALANCE_POLICY_OBS_DIM,
  DmsLearnedBalanceController,
  DmsSupervisor,
  buildBalanceTrainingSuite,
  computeBvhPoseReward,
  countPolicyParams,
  createBalancePolicyTemplate,
  createDefaultBalancePolicy,
  decodePolicyBase64,
  encodePolicyBase64,
  flattenPolicyParams,
  parseBvhClip,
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

describe('DmsSupervisor hybrid zero-assist learned balance (R3.3)', () => {
  it('stays standing and survives shoves with strictly zero external assist work', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    rig.resetAssistStats();
    const dms = new DmsSupervisor(rig, { useLearnedBalance: true, autoGetUp: false });
    dms.reset(0);

    expect(dms.useLearnedBalance).toBe(true);
    expect(dms.getTelemetry().learnedBalance).toBe(true);

    const dt = 1 / 60;
    for (let i = 0; i < 180; i++) {
      if (i === 40) {
        rig.applyImpulseAtBody(ARTICULATED_BODY.CHEST, new THREE.Vector3(22, 0, 0));
      }
      dms.step(dt);
    }

    const tel = dms.getTelemetry();
    expect(rig.assistStats.work).toBe(0);
    expect(tel.activeBehaviors).toContain('balance');
    expect(tel.balanceState).not.toBe('fallen');
    expect(dms.sensorsView.pelvisHeight).toBeGreaterThan(0.7);
  });

  it('composes procedural overlays (headLook + shot) on top of learned balance at assist=0', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    rig.resetAssistStats();
    const dms = new DmsSupervisor(rig, { useLearnedBalance: true, autoGetUp: false });
    dms.reset(0);

    dms.send('headLook', { target: new THREE.Vector3(2, 1.6, 2) });
    dms.send('shot', {
      bodyIndex: ARTICULATED_BODY.CHEST,
      dir: new THREE.Vector3(1, 0, 0),
      impulse: 12,
      reachForWound: true,
    });

    const dt = 1 / 60;
    let sawOverlayWithBalance = false;
    for (let i = 0; i < 120; i++) {
      dms.step(dt);
      const active = dms.getTelemetry().activeBehaviors;
      if (active.includes('balance') && active.includes('shot') && active.includes('headLook')) {
        sawOverlayWithBalance = true;
      }
    }

    expect(sawOverlayWithBalance).toBe(true);
    expect(rig.assistStats.work).toBe(0);
    expect(dms.getTelemetry().balanceState).not.toBe('fallen');
    expect(dms.sensorsView.pelvisHeight).toBeGreaterThan(0.5);
  });

  it('hands off cleanly to catchFall when knocked down under learned balance', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    const dms = new DmsSupervisor(rig, { useLearnedBalance: true, autoGetUp: false });
    dms.reset(0);

    rig.applyImpulseAtBody(ARTICULATED_BODY.CHEST, new THREE.Vector3(0, 0, 65));
    for (let i = 0; i < 120; i++) dms.step(1 / 60);

    const tel = dms.getTelemetry();
    expect(tel.balanceState).toBe('fallen');
    expect(tel.activeBehaviors).toContain('catchFall');
  });

  it('toggles cleanly between learned balance and procedural SIMBICON at runtime', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    const dms = new DmsSupervisor(rig);
    expect(dms.useLearnedBalance).toBe(false);

    dms.setLearnedBalance(true);
    expect(dms.useLearnedBalance).toBe(true);
    expect(dms.getTelemetry().learnedBalance).toBe(true);
    rig.resetAssistStats();
    for (let i = 0; i < 60; i++) dms.step(1 / 60);
    expect(rig.assistStats.work).toBe(0);

    dms.setLearnedBalance(false);
    expect(dms.useLearnedBalance).toBe(false);
    for (let i = 0; i < 60; i++) dms.step(1 / 60);
    expect(dms.getTelemetry().activeBehaviors).toContain('balance');
  });
});

const STANDING_BVH = `HIERARCHY
ROOT Hips
{
  OFFSET 0 0.93 0
  CHANNELS 6 Xposition Yposition Zposition Zrotation Xrotation Yrotation
  JOINT Spine
  {
    OFFSET 0 0.12 0
    CHANNELS 3 Zrotation Xrotation Yrotation
    JOINT Chest
    {
      OFFSET 0 0.22 0
      CHANNELS 3 Zrotation Xrotation Yrotation
      End Site
      {
        OFFSET 0 0.20 0
      }
    }
  }
}
MOTION
Frames: 2
Frame Time: 0.5
0 0.93 0 0 0 0 0 0 0 0 0 0
0 0.93 0 0 0 0 0 0 0 0 0 0
`;

describe('BVH mocap imitation/style rewards (Step 5 / R7)', () => {
  it('scores a matching standing pose higher than a tilted pose and integrates into runBalanceEpisode', () => {
    const clip = parseBvhClip(STANDING_BVH);
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);

    const exact = computeBvhPoseReward(rig, clip, 0);
    expect(exact.rms).toBeCloseTo(0, 4);
    expect(exact.reward).toBeCloseTo(1, 4);

    // Tilt the chest noticeably away from rest
    rig.bodies[ARTICULATED_BODY.CHEST].quat.setFromEuler(new THREE.Euler(0.9, 0, 0.4));
    const tilted = computeBvhPoseReward(rig, clip, 0);
    expect(tilted.rms).toBeGreaterThan(0.1);
    expect(tilted.reward).toBeLessThan(exact.reward);

    // Run a zero-assist episode with BVH style reward enabled
    const ctrl = new DmsLearnedBalanceController(createDefaultBalancePolicy());
    const baseRes = runBalanceEpisode(rig, ctrl, {
      seed: 1001,
      seconds: 2.0,
      pushImpulse: 0,
      pushAngle: 0,
      pushTime: 1.0,
    });
    const styleRes = runBalanceEpisode(
      rig,
      ctrl,
      {
        seed: 1001,
        seconds: 2.0,
        pushImpulse: 0,
        pushAngle: 0,
        pushTime: 1.0,
      },
      { clip, weight: 0.8 },
    );

    expect(styleRes.assistWork).toBe(0);
    expect(styleRes.survived).toBe(true);
    expect(styleRes.meanStyleRms).toBeDefined();
    expect(styleRes.meanStyleRms!).toBeGreaterThanOrEqual(0);
    expect(styleRes.meanStyleRms!).toBeLessThan(1.0);
    expect(styleRes.reward).toBeGreaterThan(baseRes.reward);
  });
});
