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

  it('composes procedural overlays (headLook + pointArm) on top of learned balance at assist=0', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    rig.resetAssistStats();
    const dms = new DmsSupervisor(rig, { useLearnedBalance: true, autoGetUp: false });
    dms.reset(0);

    dms.send('headLook', { target: new THREE.Vector3(2, 1.6, 2) });
    dms.send('pointArm', { right: new THREE.Vector3(1.5, 1.4, 2.5) });

    const dt = 1 / 60;
    let sawOverlayWithBalance = false;
    for (let i = 0; i < 120; i++) {
      dms.step(dt);
      const active = dms.getTelemetry().activeBehaviors;
      if (active.includes('balance') && active.includes('pointArm') && active.includes('headLook')) {
        sawOverlayWithBalance = true;
      }
    }

    expect(sawOverlayWithBalance).toBe(true);
    expect(rig.assistStats.work).toBe(0);
    expect(dms.getTelemetry().balanceState).not.toBe('fallen');
    expect(dms.sensorsView.pelvisHeight).toBeGreaterThan(0.7);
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

  it('M1b: keeps live icpOffset telemetry, prevents stumble chatter via hysteresis/dwell, preserves real lean labels, and matches across 30/60/120 Hz', () => {
    // 1. Live telemetry and real sustained lean (current policy settles at pelvisUp ~0.898 < 0.90) without chatter
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    const dms = new DmsSupervisor(rig, { useLearnedBalance: true, autoGetUp: false });
    dms.reset(0);
    let transitions = 0;
    let prev = dms.balance.state;
    let sawNonZeroIcp = false;
    for (let i = 0; i < 480; i++) {
      dms.step(1 / 60);
      if (Number.isFinite(dms.balance.icpOffset) && dms.balance.icpOffset > 1e-4) sawNonZeroIcp = true;
      if (dms.balance.state !== prev) {
        transitions++;
        prev = dms.balance.state;
      }
    }
    expect(sawNonZeroIcp).toBe(true);
    // Hysteresis eliminates the 13 chatter flips observed before M1b while honestly preserving the sustained lean label.
    expect(transitions).toBeLessThanOrEqual(2);
    expect(dms.balance.state).toBe('stumbling');
    expect(dms.sensorsView.pelvisHeight).toBeGreaterThan(0.85);

    // 2. Real fall is immediate, and reset after a fall clears label history
    rig.applyImpulseAtBody(ARTICULATED_BODY.CHEST, new THREE.Vector3(0, 0, 70));
    let fell = false;
    for (let i = 0; i < 120; i++) {
      dms.step(1 / 60);
      if (dms.balance.state === 'fallen') {
        fell = true;
        break;
      }
    }
    expect(fell).toBe(true);
    rig.resetStanding(0, 0, 0, 0);
    dms.reset(0);
    expect(dms.balance.state).toBe('standing');
    expect(dms.getTelemetry().activeBehaviors).toContain('balance');

    // 3. Equal simulated time at 30, 60 and 120 Hz yields identical fixed-step event order within one tick
    const traceAt = (hz: number) => {
      const r = new ArticulatedHumanoid();
      r.resetStanding(0, 0, 0, 0);
      const s = new DmsSupervisor(r, { useLearnedBalance: true, autoGetUp: false });
      s.reset(0);
      const events: Array<{ step: number; transition: string }> = [];
      let last = s.balance.state;
      const frameDt = 1 / hz;
      const totalFrames = Math.round(4 * hz);
      for (let f = 0; f < totalFrames; f++) {
        s.step(frameDt);
        if (s.balance.state !== last) {
          events.push({ step: s.steps, transition: `${last}->${s.balance.state}` });
          last = s.balance.state;
        }
      }
      return { steps: s.steps, events, final: s.balance.state };
    };
    const t60 = traceAt(60);
    const t30 = traceAt(30);
    const t120 = traceAt(120);
    expect(t30.steps).toBe(t60.steps);
    expect(t120.steps).toBe(t60.steps);
    expect(t30.final).toBe(t60.final);
    expect(t120.final).toBe(t60.final);
    expect(t30.events.map((e) => e.transition)).toEqual(t60.events.map((e) => e.transition));
    expect(t120.events.map((e) => e.transition)).toEqual(t60.events.map((e) => e.transition));
    for (let i = 0; i < t60.events.length; i++) {
      // 30 Hz runs 2 fixed steps per call, so post-call observation is within 1 fixed tick.
      expect(Math.abs(t30.events[i].step - t60.events[i].step)).toBeLessThanOrEqual(1);
      expect(Math.abs(t120.events[i].step - t60.events[i].step)).toBeLessThanOrEqual(1);
    }

    // 4. Moving upright triggers stumbling; sustained upright recovery clears stumbling only after dwell
    const moveRig = new ArticulatedHumanoid();
    moveRig.resetStanding(0, 0, 0, 0);
    const moveDms = new DmsSupervisor(moveRig, { useLearnedBalance: true, autoGetUp: false });
    moveDms.reset(0);
    // Keep pelvis upright and move fast along X: velocity threshold alone enters stumbling.
    moveRig.bodies[ARTICULATED_BODY.PELVIS].frameVel.set(0.8, 0, 0);
    moveDms.step(1 / 60);
    expect(moveDms.balance.state).toBe('stumbling');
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
