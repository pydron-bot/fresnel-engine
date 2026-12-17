import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  ARTICULATED_BODY,
  ArticulatedHumanoid,
  BalanceController,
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
    expect(msPerFrame).toBeLessThan(0.35);
  });
});
