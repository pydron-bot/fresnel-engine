import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  ARTICULATED_BODY,
  ArticulatedHumanoid,
  DmsSupervisor,
  type BoxCollider3D,
} from '../src/kits/characters/index';

describe('DmsSupervisor (Phase 2 Composable Behavior Supervisor & Reflexes)', () => {
  it('composes upper-body shot wound-reach simultaneously with lower-body balance stepping', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    const dms = new DmsSupervisor(rig);

    // Fire a shoulder shot: upper body reacts (`shot`) while lower body keeps balancing (`balance`)
    dms.send('shot', {
      bodyIndex: ARTICULATED_BODY.UPPER_ARM_L,
      dir: new THREE.Vector3(-0.6, 0.05, -0.8),
      impulse: 28,
      reachForWound: true,
      duration: 1.0,
    });

    let sawComposed = false;
    for (let i = 0; i < 90; i++) {
      dms.step(1 / 60);
      const tel = dms.getTelemetry();
      if (tel.activeBehaviors.includes('shot') && tel.activeBehaviors.includes('balance')) {
        sawComposed = true;
      }
    }

    expect(sawComposed).toBe(true);
    // After 1.5 s shot reaction finishes and character remains upright in balance
    const endTel = dms.getTelemetry();
    expect(endTel.activeBehaviors).not.toContain('shot');
    expect(endTel.activeBehaviors).toContain('balance');
    expect(endTel.balanceState).not.toBe('fallen');
  });

  it('executes the full Faloutsos chain: balance -> heavy knock -> catchFall -> settle -> physical getUp -> balance', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    const dms = new DmsSupervisor(rig, { autoGetUp: true, autoGrab: false });

    const seen = new Set<string>();
    // Massive knockdown blast
    rig.applyImpulseAtBody(ARTICULATED_BODY.CHEST, new THREE.Vector3(0, 12, -160));
    dms.send('catchFall');

    for (let i = 0; i < 360; i++) {
      dms.step(1 / 60);
      const tel = dms.getTelemetry();
      for (const b of tel.activeBehaviors) seen.add(b);
      if (seen.has('getUp') && tel.activeBehaviors.includes('balance') && !tel.activeBehaviors.includes('getUp')) {
        break;
      }
    }

    expect(seen.has('catchFall')).toBe(true);
    expect(seen.has('getUp')).toBe(true);
    const finalTel = dms.getTelemetry();
    expect(finalTel.activeBehaviors).toContain('balance');
    expect(rig.bodies[ARTICULATED_BODY.PELVIS].pos.y).toBeGreaterThan(0.72);
  });

  it('latches force-limited hand pin constraints on ledge grab and breaks cleanly when overloaded', () => {
    const rig = new ArticulatedHumanoid();
    const ledge: BoxCollider3D = { cx: 0, cy: 1.1, cz: 0.45, hx: 1.0, hy: 1.1, hz: 0.25 };
    const env = { heightAt: () => 0, boxes: [ledge] };

    // Position character hanging next to the 2.2 m ledge top edge
    rig.resetStanding(0, 0.9, 0.05, 0);
    const dms = new DmsSupervisor(rig, { autoGetUp: false });
    const ok = dms.send('grab', { targetPoint: new THREE.Vector3(0, 2.2, 0.2), maxForce: 1400, duration: 1.5 }, env);
    expect(ok).toBe(true);

    let latched = false;
    for (let i = 0; i < 40; i++) {
      dms.step(1 / 60, env);
      if (dms.getTelemetry().grabbing) latched = true;
    }
    expect(latched).toBe(true);

    // Lower grip cap and yank character downward → pins must break cleanly (`yanked`)
    rig.pins[0].maxForce = 120;
    rig.pins[1].maxForce = 120;
    rig.applyWholeBodyImpulse(new THREE.Vector3(0, -1, -0.5), 9.0);
    for (let i = 0; i < 15; i++) dms.step(1 / 60, env);
    expect(dms.getTelemetry().grabbing).toBe(false);
  });

  it('runs electrocute (taser), onFire, and writhe status behaviors cleanly with zero NaNs', () => {
    const rig = new ArticulatedHumanoid();
    const dms = new DmsSupervisor(rig, { autoGetUp: false });

    for (const status of ['electrocute', 'onFire', 'writhe'] as const) {
      rig.resetStanding(0, 0, 0, 0);
      dms.reset(0);
      dms.send(status, { duration: 0.6, intensity: 1.0 });
      for (let i = 0; i < 45; i++) dms.step(1 / 60);
      for (const b of rig.bodies) {
        expect(Number.isFinite(b.pos.x)).toBe(true);
        expect(Number.isFinite(b.pos.y)).toBe(true);
        expect(Number.isFinite(b.quat.w)).toBe(true);
      }
    }
  });

  it('stays under the 0.35 ms/frame CPU budget for full DmsSupervisor + ArticulatedHumanoid', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    const dms = new DmsSupervisor(rig);
    dms.send('shot', { bodyIndex: ARTICULATED_BODY.CHEST, dir: new THREE.Vector3(0, 0, -1), impulse: 25 });

    for (let i = 0; i < 60; i++) dms.step(1 / 60);

    const N = 300;
    const t0 = performance.now();
    for (let i = 0; i < N; i++) dms.step(1 / 60);
    const msPerFrame = (performance.now() - t0) / N;
    expect(msPerFrame).toBeLessThan(0.35);
  });
});
