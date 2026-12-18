/**
 * Joint hand-over blending (`DmsSupervisorConfig.motorBlend`, `src/physics/dmsMotorBlend.ts`): when another
 * behavior starts driving a joint, the joint's target eases over instead of jumping in one frame.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  ARTICULATED_BODY as B,
  ARTICULATED_JOINT as J,
  ArticulatedHumanoid,
  DmsSupervisor,
} from '../src/kits/characters/index';

const DT = 1 / 60;
const FLAT = { heightAt: () => 0 };

describe('DMS joint hand-over blending', () => {
  /** Largest frame-to-frame change (rad) of the shoulders' parent-relative targets in frames [from, to). */
  const shoulderJump = (motorBlend: number, from: number, to: number) => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    const dms = new DmsSupervisor(rig, { motorBlend });
    for (let f = 0; f < 60; f++) dms.step(DT, FLAT);
    // Arms thrown up to flail (shoulders pitched ~-1.6 rad) for 0.5 s, then handed back to balance.
    dms.send('onFire', { duration: 0.5 });
    const joints = [J.SHOULDER_L, J.SHOULDER_R];
    const prev = joints.map((i) => rig.motors[i].targetQuat.clone());
    let worst = 0;
    for (let f = 0; f < to; f++) {
      dms.step(DT, FLAT);
      joints.forEach((i, k) => {
        if (f >= from) worst = Math.max(worst, prev[k].angleTo(rig.motors[i].targetQuat));
        prev[k].copy(rig.motors[i].targetQuat);
      });
    }
    return worst;
  };

  it('eases the arms into a reaction instead of snapping them there in one frame', () => {
    const snapped = shoulderJump(0, 0, 3);
    const blended = shoulderJump(1, 0, 3);
    expect(snapped).toBeGreaterThan(1);
    expect(blended).toBeLessThan(snapped * 0.5);
  });

  it('eases the arms back to balance when the reaction ends', () => {
    // onFire ends at 0.5 s (frame 30); look at frames 28–40.
    const snapped = shoulderJump(0, 28, 40);
    const blended = shoulderJump(1, 28, 40);
    expect(snapped).toBeGreaterThan(1);
    expect(blended).toBeLessThan(snapped * 0.6);
  });

  it('blends across target frames (balance world-space hips → catchFall parent-relative) without NaNs', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    const dms = new DmsSupervisor(rig);
    for (let f = 0; f < 30; f++) dms.step(DT, FLAT);
    // Push into a stepping recovery so balance drives the swing hip in world space.
    let sawWorld = false;
    for (let f = 0; f < 40 && !sawWorld; f++) {
      if (f < 6) rig.applyImpulseAtBody(B.CHEST, new THREE.Vector3(0, 0, 4));
      dms.step(DT, FLAT);
      sawWorld = rig.motors.some((m) => m.worldSpace);
    }
    expect(sawWorld).toBe(true);
    dms.send('catchFall');
    let sawBlend = false;
    for (let f = 0; f < 30; f++) {
      dms.step(DT, FLAT);
      if (dms.getTelemetry().blendingJoints > 0) sawBlend = true;
      for (const m of rig.motors) {
        const q = m.targetQuat;
        expect(Number.isFinite(q.x + q.y + q.z + q.w)).toBe(true);
        expect(Math.abs(q.length() - 1)).toBeLessThan(1e-6);
      }
    }
    expect(sawBlend).toBe(true);
    expect(dms.getTelemetry().blendingJoints).toBe(0);
  });

  it('motorBlend 0 never blends, and reset() drops blends in progress', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    const off = new DmsSupervisor(rig, { motorBlend: 0 });
    for (let f = 0; f < 30; f++) off.step(DT, FLAT);
    off.send('pointArm', { right: new THREE.Vector3(1.5, 2.2, 1.5), duration: 1 });
    for (let f = 0; f < 30; f++) {
      off.step(DT, FLAT);
      expect(off.getTelemetry().blendingJoints).toBe(0);
    }

    const rig2 = new ArticulatedHumanoid();
    rig2.resetStanding(0, 0, 0, 0);
    const on = new DmsSupervisor(rig2);
    for (let f = 0; f < 30; f++) on.step(DT, FLAT);
    on.send('pointArm', { right: new THREE.Vector3(1.5, 2.2, 1.5), duration: 1 });
    on.step(DT, FLAT);
    expect(on.getTelemetry().blendingJoints).toBeGreaterThan(0);
    on.reset(0);
    expect(on.getTelemetry().blendingJoints).toBe(0);
  });
});
