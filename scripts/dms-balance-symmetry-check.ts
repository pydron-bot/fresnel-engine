/**
 * Follow-up Section 6 — Left/Right Symmetry Audit for `DmsLearnedBalanceController` and `squat` hold diagnostic.
 */
import * as THREE from 'three';
import {
  ARTICULATED_BODY as B,
  ArticulatedHumanoid,
  BALANCE_POLICY_ACT_DIM,
  BALANCE_POLICY_OBS_DIM,
  DmsLearnedBalanceController,
  DmsSupervisor,
  createBalancePolicyTemplate,
  createDefaultBalancePolicy,
  resetToGetUpPose,
} from '../src/kits/characters/index';

const DT = 1 / 60;
const FLAT = { heightAt: () => 0 };

function testPushSymmetry(name: string, policy: ReturnType<typeof createDefaultBalancePolicy>) {
  const results: Record<string, { survived: boolean; endY: number; endUp: number; endX: number; endZ: number }> = {};
  for (const [label, dir] of [['latL', -1], ['latR', 1]] as const) {
    const rig = new ArticulatedHumanoid();
    rig.config.muscleModel = true;
    rig.resetStanding(0, 0, 0, 0);
    const ctrl = new DmsLearnedBalanceController(policy);
    ctrl.reset();
    let fell = false;
    const up = new THREE.Vector3();
    for (let f = 0; f < 180; f++) {
      if (f >= 40 && f < 52) rig.applyImpulseAtBody(B.CHEST, new THREE.Vector3(dir * (50 / 12), 0, 0));
      ctrl.update(rig, 0);
      rig.step(DT, FLAT);
      if (rig.bodies[B.PELVIS].pos.y < 0.5) fell = true;
    }
    const p = rig.bodies[B.PELVIS];
    results[label] = {
      survived: !fell,
      endY: +p.pos.y.toFixed(4),
      endUp: +up.set(0, 1, 0).applyQuaternion(p.quat).y.toFixed(4),
      endX: +p.pos.x.toFixed(4),
      endZ: +p.pos.z.toFixed(4),
    };
  }
  console.log(`${name}:`, JSON.stringify(results));
}

// 1. Check zero-weight template (pure observation + action mapping + physics symmetry)
testPushSymmetry('zero_weights_50Ns', createBalancePolicyTemplate(0));
// 2. Check trained DEFAULT_BALANCE_POLICY_B64
testPushSymmetry('default_weights_50Ns', createDefaultBalancePolicy());

// 3. Check output bias of DEFAULT_BALANCE_POLICY_B64 at exact neutral standing
{
  const rig = new ArticulatedHumanoid();
  rig.config.muscleModel = true;
  rig.resetStanding(0, 0, 0, 0);
  const ctrl = new DmsLearnedBalanceController(createDefaultBalancePolicy());
  ctrl.update(rig, 0);
  const obs = Array.from(ctrl.obs).map((x) => +x.toFixed(3));
  const act = Array.from(ctrl.rawAction).map((x) => +x.toFixed(3));
  console.log('neutral_obs[0..13]:', obs.slice(0, 14));
  console.log('neutral_raw_action_bias:', {
    spinePitch: act[0], spineRoll: act[1], chestPitch: act[2], chestRoll: act[3],
    shL_x: act[4], shL_z: act[5], shR_x: act[6], shR_z: act[7],
    hipL_x: act[8], hipL_z: act[9], kneeL: act[10], ankL_x: act[11], ankL_z: act[12],
    hipR_x: act[13], hipR_z: act[14], kneeR: act[15], ankR_x: act[16], ankR_z: act[17],
  });
  // Verify neutral action difference between L and R weights
  console.log('neutral_roll_LR_diff:', {
    spineRoll: act[1],
    chestRoll: act[3],
    shZ_sum: +(act[5] + act[7]).toFixed(3), // symmetric = 0
    hipZ_sum: +(act[9] + act[14]).toFixed(3),
    ankZ_sum: +(act[12] + act[17]).toFixed(3),
    hipX_diff: +(act[8] - act[13]).toFixed(3),
    knee_diff: +(act[10] - act[15]).toFixed(3),
  });
  // Verify zero-weight bias sum check
  const p0 = createBalancePolicyTemplate(0);
  const out0 = new Float32Array(BALANCE_POLICY_ACT_DIM);
  p0.forward(new Float32Array(BALANCE_POLICY_OBS_DIM), out0);
  console.log('zero_template_max_abs_action:', Math.max(...out0.map(Math.abs)));
}

// 4. Inspect why `strict_learned squat` hit hOff1=24/24, fail=0, hold2s_1=0/24
{
  const rig = new ArticulatedHumanoid();
  resetToGetUpPose(rig, 'squat', 30001);
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(rig.bodies[B.PELVIS].quat);
  const yaw = Math.atan2(fwd.x, fwd.z);
  const dms = new DmsSupervisor(rig, { useLearnedBalance: true, useLearnedGetUp: true, getUpAssist: 0, autoGetUp: false });
  dms.tunables.load({ 'balance.assist': 0 });
  dms.reset(yaw);
  dms.send('getUp');
  const samples: string[] = [];
  for (let f = 0; f < 300; f++) {
    dms.step(DT, FLAT);
    if (f % 30 === 0 || (f > 0 && dms.isActive('balance') && samples.length < 15)) {
      if (f % 30 === 0) {
        samples.push(`f=${f} act=${dms.getTelemetry().activeBehaviors.join('+')} st=${dms.balance.state} h=${dms.sensorsView.pelvisHeight.toFixed(3)}`);
      }
    }
  }
  console.log('strict_learned squat seed 30001:', samples.join(' | '));
}
