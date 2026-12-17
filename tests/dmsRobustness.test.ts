import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import {
  ARTICULATED_BODY,
  ArticulatedHumanoid,
  BalanceController,
  DmsLearnedTracker,
  DmsSupervisor,
  getDefaultResidualPolicy,
  type BoxCollider3D,
} from '../src/kits/characters/index';

describe('DMS robustness fixes', () => {
  it('latches both hands on a ledge grab, and a broken grip never re-latches', () => {
    const rig = new ArticulatedHumanoid();
    const ledge: BoxCollider3D = { cx: 0, cy: 1.1, cz: 0.45, hx: 1.0, hy: 1.1, hz: 0.25 };
    const env = { heightAt: () => 0, boxes: [ledge] };
    rig.resetStanding(0, 0.9, 0.05, 0);
    const dms = new DmsSupervisor(rig, { autoGetUp: false });
    expect(dms.send('grab', { targetPoint: new THREE.Vector3(0, 2.2, 0.2), maxForce: 1400, duration: 2 }, env)).toBe(true);

    let bothHeld = false;
    for (let i = 0; i < 60; i++) {
      dms.step(1 / 60, env);
      if (rig.pins[0].active && rig.pins[1].active) bothHeld = true;
    }
    expect(bothHeld).toBe(true);

    // Left hand (slot 0) sits to the character's left (+X when facing +Z), right hand to the right.
    expect(rig.pins[0].worldTarget.x).toBeGreaterThan(rig.pins[1].worldTarget.x);

    // Break only the left grip: it must stay released while the right hand keeps holding.
    rig.clearPin(0);
    for (let i = 0; i < 20; i++) {
      dms.step(1 / 60, env);
      expect(rig.pins[0].active).toBe(false);
    }
    expect(rig.pins[1].active).toBe(true);
  });

  it('spreads explicit grab targets along the character’s own left/right axis, whatever its facing', () => {
    const rig = new ArticulatedHumanoid();
    // Facing +X (yaw = π/2): the hands should spread along Z, not X.
    rig.resetStanding(0.05, 0.9, 0, Math.PI / 2);
    const ledge: BoxCollider3D = { cx: 0.45, cy: 1.1, cz: 0, hx: 0.25, hy: 1.1, hz: 1.0 };
    const env = { heightAt: () => 0, boxes: [ledge] };
    const dms = new DmsSupervisor(rig, { autoGetUp: false });
    dms.send('grab', { targetPoint: new THREE.Vector3(0.2, 2.2, 0), maxForce: 1400, duration: 2 }, env);
    for (let i = 0; i < 60; i++) dms.step(1 / 60, env);

    const l = rig.pins[0].worldTarget;
    const r = rig.pins[1].worldTarget;
    expect(rig.pins[0].active).toBe(true);
    expect(rig.pins[1].active).toBe(true);
    expect(Math.abs(l.x - r.x)).toBeLessThan(1e-4);
    // Facing +X, the character's left is -Z: the left hand sits at z = -0.16, the right at +0.16.
    expect(l.z).toBeCloseTo(-0.16, 4);
    expect(r.z).toBeCloseTo(0.16, 4);
  });

  it('reports failed get-up attempts and gives up after maxGetUpAttempts instead of looping forever', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    // No external lift: getting up cannot succeed, so every attempt must time out as a failure.
    const dms = new DmsSupervisor(rig, { maxGetUpAttempts: 2, getUpAssist: 0, autoGrab: false });
    dms.send('catchFall');

    let maxAttempts = 0;
    for (let i = 0; i < 60 * 20 && !dms.getTelemetry().gaveUpGettingUp; i++) {
      dms.step(1 / 60);
      maxAttempts = Math.max(maxAttempts, dms.getTelemetry().getUpAttempts);
    }
    const tel = dms.getTelemetry();
    expect(tel.gaveUpGettingUp).toBe(true);
    expect(maxAttempts).toBe(2);
    expect(tel.balanceState).toBe('fallen');

    // After giving up the character stays down: no further get-up attempts start on their own.
    for (let i = 0; i < 60 * 5; i++) {
      dms.step(1 / 60);
      expect(dms.getTelemetry().activeBehaviors).not.toContain('getUp');
    }
    expect(dms.getTelemetry().activeBehaviors).toContain('catchFall');

    // An explicit request starts a fresh attempt.
    dms.send('getUp');
    const after = dms.getTelemetry();
    expect(after.gaveUpGettingUp).toBe(false);
    expect(after.getUpAttempts).toBe(0);
    expect(after.activeBehaviors).toContain('getUp');
  });

  it('still gets up with the default assist after a forced fall', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    const dms = new DmsSupervisor(rig, { autoGrab: false });
    dms.send('catchFall');
    let stood = false;
    for (let i = 0; i < 60 * 12 && !stood; i++) {
      dms.step(1 / 60);
      const tel = dms.getTelemetry();
      stood = tel.activeBehaviors.includes('balance') && tel.balanceState !== 'fallen';
    }
    expect(stood).toBe(true);
    expect(dms.getTelemetry().getUpAttempts).toBe(0);
    expect(rig.bodies[ARTICULATED_BODY.PELVIS].pos.y).toBeGreaterThan(0.72);
  });

  it('BalanceConfig.assist = 0 applies no external pelvis forces; the default does', () => {
    const run = (assist: number | undefined) => {
      const rig = new ArticulatedHumanoid();
      rig.resetStanding(0, 0, 0, 0);
      const spy = vi.spyOn(rig, 'applyGroundedBalanceAssist');
      const ctrl = new BalanceController(rig, assist === undefined ? {} : { assist });
      for (let i = 0; i < 30; i++) {
        ctrl.update(rig, 1 / 60);
        rig.step(1 / 60);
      }
      return spy.mock.calls.length;
    };
    expect(run(undefined)).toBeGreaterThan(0);
    expect(run(0)).toBe(0);
  });

  it('shares one cached default residual policy across learned trackers', () => {
    const a = new DmsLearnedTracker();
    const b = new DmsLearnedTracker();
    expect(a.policy).toBe(b.policy);
    expect(a.policy).toBe(getDefaultResidualPolicy());
  });
});
