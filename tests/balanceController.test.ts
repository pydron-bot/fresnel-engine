import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  ARTICULATED_BODY,
  ARTICULATED_JOINT,
  ArticulatedHumanoid,
  BalanceController,
  DEFAULT_BALANCE_SENSE,
} from '../src/kits/characters/index';

describe('BalanceController (Phase 1 SIMBICON + Capture-Point)', () => {
  it('holds quiet 3D standing balance under gravity for 3 seconds without falling', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    const bal = new BalanceController(rig);

    for (let i = 0; i < 180; i++) {
      bal.update(rig, 1 / 60);
      rig.step(1 / 60);
    }

    const tel = bal.getTelemetry();
    expect(tel.state).not.toBe('fallen');
    expect(tel.pelvisHeight).toBeGreaterThan(0.72);
    expect(tel.uprightDot).toBeGreaterThan(0.8);
  });

  it('triggers protective stepping on a medium forward/diagonal shove and remains upright', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    const bal = new BalanceController(rig);

    // Settle for 0.25s
    for (let i = 0; i < 15; i++) {
      bal.update(rig, 1 / 60);
      rig.step(1 / 60);
    }

    // Apply a 220 N shove over 0.2 s (44 N·s impulse) diagonally to the chest
    const pushPerStep = new THREE.Vector3(110 / 60, 0, 190 / 60);
    let tookStep = false;
    for (let i = 0; i < 150; i++) {
      if (i < 12) {
        rig.applyImpulseAtBody(ARTICULATED_BODY.CHEST, pushPerStep);
      }
      const st = bal.update(rig, 1 / 60);
      if (st === 'stepping' || st === 'stumbling') tookStep = true;
      rig.step(1 / 60);
    }

    const tel = bal.getTelemetry();
    expect(tookStep).toBe(true);
    expect(tel.state).not.toBe('fallen');
    expect(tel.pelvisHeight).toBeGreaterThan(0.65);
    expect(tel.uprightDot).toBeGreaterThan(0.6);
  });

  it('absorbs pushes across 4 cardinal directions (front, back, left, right) without collapsing', () => {
    const dirs: [number, number][] = [
      [0, 1],
      [0, -1],
      [1, 0],
      [-1, 0],
    ];
    for (const [dx, dz] of dirs) {
      const rig = new ArticulatedHumanoid();
      rig.resetStanding(0, 0, 0, 0);
      const bal = new BalanceController(rig);

      for (let i = 0; i < 10; i++) {
        bal.update(rig, 1 / 60);
        rig.step(1 / 60);
      }

      // 180 N × 0.2 s (36 N·s) chest push
      const push = new THREE.Vector3((dx * 180) / 60, 0, (dz * 180) / 60);
      for (let i = 0; i < 120; i++) {
        if (i < 12) rig.applyImpulseAtBody(ARTICULATED_BODY.CHEST, push);
        bal.update(rig, 1 / 60);
        rig.step(1 / 60);
      }

      const tel = bal.getTelemetry();
      expect(tel.state).not.toBe('fallen');
      expect(tel.pelvisHeight).toBeGreaterThan(0.62);
    }
  });

  it('detects expectedPerformance failure on an unrecoverable heavy blast and relaxes cleanly', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    const bal = new BalanceController(rig);

    // Massive 700 N × 0.25 s blast to upper chest
    const blast = new THREE.Vector3(0, 10 / 60, 700 / 60);
    for (let i = 0; i < 150; i++) {
      if (i < 15) rig.applyImpulseAtBody(ARTICULATED_BODY.CHEST, blast);
      bal.update(rig, 1 / 60);
      rig.step(1 / 60);
    }

    const tel = bal.getTelemetry();
    expect(tel.state).toBe('fallen');
    expect(tel.performance).toBe('failed');
    for (const b of rig.bodies) {
      expect(Number.isFinite(b.pos.x)).toBe(true);
      expect(Number.isFinite(b.pos.y)).toBe(true);
      expect(Number.isFinite(b.quat.w)).toBe(true);
    }
  });

  it('stays well under the 0.35 ms/frame CPU budget combined with ArticulatedHumanoid', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    const bal = new BalanceController(rig);

    for (let i = 0; i < 60; i++) {
      bal.update(rig, 1 / 60);
      rig.step(1 / 60);
    }

    const N = 300;
    const t0 = performance.now();
    for (let i = 0; i < N; i++) {
      if (i === 20) rig.applyImpulseAtBody(ARTICULATED_BODY.CHEST, new THREE.Vector3(10, 0, 28));
      bal.update(rig, 1 / 60);
      rig.step(1 / 60);
    }
    const msPerFrame = (performance.now() - t0) / N;
    // R4 21-body rig target: <= 1.4x the original 0.35 ms/frame budget (0.49 ms)
    expect(msPerFrame).toBeLessThan(0.49);
  });
});

/** Private controller state the regression tests below read and seed. */
type BalanceInternals = Record<string, number | string>;
const internals = (bal: BalanceController) => bal as unknown as BalanceInternals;
const MODIFIER_FIELDS = [
  'hipsX', 'hipsZ', 'blockX', 'blockZ', 'extraPitch', 'extraRoll',
  'reqHipsX', 'reqHipsZ', 'reqBlockX', 'reqBlockZ', 'reqLeanPitch', 'reqLeanRoll',
] as const;

function settled(frames = 90): { rig: ArticulatedHumanoid; bal: BalanceController } {
  const rig = new ArticulatedHumanoid();
  rig.resetStanding(0, 0, 0, 0);
  const bal = new BalanceController(rig);
  for (let i = 0; i < frames; i++) {
    bal.update(rig, 1 / 60);
    rig.step(1 / 60);
  }
  return { rig, bal };
}

describe('BalanceController — Phase 1 state hygiene regressions', () => {
  it('plant-phase recovery inside [0.85, 1) × recoverDist settles instead of stalling', () => {
    const { rig, bal } = settled();
    // Exact, instant sensing: this checks the recovery arithmetic on a frozen capture point (noise would move it).
    Object.assign(bal.sense, { stepDelay: 0, voluntaryDelay: 0, noise: 0 });
    bal.update(rig, 1 / 60);
    const icp = bal.getTelemetry().icpOffset;
    expect(icp).toBeGreaterThan(1e-5);
    // Put the (frozen) capture-point offset inside the band the second recovery check rejects.
    bal.config.recoverDist = icp / 0.92;
    bal.config.stepTriggerDist = Math.max(bal.config.stepTriggerDist, icp * 4);
    const st = internals(bal);
    st.state = 'stepping';
    st.gaitPhase = 1;
    st.phaseTime = 0.1;
    st.stableTime = 0;
    st.quietTime = 0;

    bal.update(rig, 1 / 60);
    expect(st.stableTime).toBeCloseTo(1 / 60, 9);
    // Without a rig step the sensors stay the same; the plant-phase hold (0.12 s) completes.
    for (let i = 0; i < 8 && bal.state !== 'standing'; i++) bal.update(rig, 1 / 60);
    expect(bal.state).toBe('standing');
    expect(bal.performance).toBe('succeeded');
  });

  it('reset() clears quiet time and every lean / hips / step-block modifier and request', () => {
    const { rig, bal } = settled(10);
    bal.addLean(0.2, -0.1);
    bal.addHipsOffset(0.05, 0.03);
    bal.blockStepsToward(1, 0);
    bal.update(rig, 1 / 60); // moves the requests into effect
    bal.addLean(0.1, 0.1);
    bal.addHipsOffset(0.02, -0.02);
    bal.blockStepsToward(0, 1);
    const st = internals(bal);
    st.quietTime = 0.2;
    expect(MODIFIER_FIELDS.some((f) => st[f] !== 0)).toBe(true);

    bal.reset();
    expect(st.quietTime).toBe(0);
    for (const f of MODIFIER_FIELDS) expect(st[f], f).toBe(0);
    expect(bal.hipsOffsetX).toBe(0);
    expect(bal.hipsOffsetZ).toBe(0);
  });

  it('restores shoulder and elbow torque caps another behavior left changed', () => {
    const { rig, bal } = settled(10);
    const arms = [ARTICULATED_JOINT.SHOULDER_L, ARTICULATED_JOINT.SHOULDER_R, ARTICULATED_JOINT.ELBOW_L, ARTICULATED_JOINT.ELBOW_R];
    for (const j of arms) rig.motors[j].maxTorque = 3;
    bal.update(rig, 1 / 60);
    for (const j of arms) expect(rig.motors[j].maxTorque).toBe(rig.joints[j].defaultMaxTorque);
  });

  it('a newly commanded yaw is not eased straight back to the planted feet', () => {
    const { rig, bal } = settled();
    expect(bal.state).toBe('standing');
    bal.config.desiredYaw = 0.8;
    for (let i = 0; i < 12; i++) bal.update(rig, 1 / 60);
    expect(bal.currentFacingYaw).toBeCloseTo(0.8, 9);

    // Once the hold runs out with the feet still pointing the old way, standing follows the feet again.
    for (let i = 0; i < 150; i++) bal.update(rig, 1 / 60);
    expect(Math.abs(bal.currentFacingYaw)).toBeLessThan(0.4);
  });
});

describe('BalanceController — sensorimotor delay (realism plan Phase 1)', () => {
  it('a push is not acted on until the step delay has passed', () => {
    const frames = (stepDelay: number) => {
      const rig = new ArticulatedHumanoid();
      rig.resetStanding(0, 0, 0, 0);
      const bal = new BalanceController(rig, { apaDuration: 0 }, { stepDelay, voluntaryDelay: 0, noise: 0 });
      for (let i = 0; i < 90; i++) {
        bal.update(rig, 1 / 60);
        rig.step(1 / 60, { heightAt: () => 0 });
      }
      for (let i = 0; i < 8; i++) rig.applyImpulseAtBody(ARTICULATED_BODY.CHEST, new THREE.Vector3(0, 0, 10));
      for (let f = 1; f <= 60; f++) {
        bal.update(rig, 1 / 60);
        if (bal.state !== 'standing') return f;
        rig.step(1 / 60, { heightAt: () => 0 });
      }
      return Infinity;
    };
    const instant = frames(0);
    const delayed = frames(0.15);
    expect(instant).toBeLessThan(10);
    expect(delayed - instant).toBeGreaterThanOrEqual(8);
  });

  it('defaults are delayed and noisy; zero restores instant sensing', () => {
    expect(DEFAULT_BALANCE_SENSE.stepDelay).toBeGreaterThan(0);
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    const bal = new BalanceController(rig, {}, { stepDelay: 0, voluntaryDelay: 0, noise: 0, sway: 0 });
    expect(bal.sense).toEqual({ stepDelay: 0, voluntaryDelay: 0, noise: 0, sway: 0, swayTime: DEFAULT_BALANCE_SENSE.swayTime });
  });

  it('holds quiet standing across 4 facings with zero external pelvis wrench (assist = 0, driveParentWorld)', () => {
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const rig = new ArticulatedHumanoid();
      rig.resetStanding(0, 0, 0, yaw);
      const bal = new BalanceController(rig, { desiredYaw: yaw, assist: 0 });
      for (let f = 0; f < 300; f++) {
        bal.update(rig, 1 / 60);
        rig.step(1 / 60, { heightAt: () => 0 });
      }
      expect(bal.state).toBe('standing');
      expect(rig.assistStats.work).toBe(0);
      expect(bal.icpOffset).toBeLessThan(0.12);
    }
  });
});
