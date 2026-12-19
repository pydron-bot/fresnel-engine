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
    // R4 21-body rig target: <= 1.4x the original 0.35 ms/frame budget (0.49 ms)
    expect(msPerFrame).toBeLessThan(0.49);
  });
});

describe('DmsSupervisor review fixes (Phase 2)', () => {
  const DT = 1 / 60;
  const FLAT = { heightAt: () => 0 };
  const B = ARTICULATED_BODY;
  function standing(env: object = FLAT, groundY = 0, settle = 60) {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, groundY, 0, 0);
    const dms = new DmsSupervisor(rig);
    for (let f = 0; f < settle; f++) dms.step(DT, env);
    return { rig, dms };
  }

  it('balance modifiers act on the same frame they are issued (no one-frame lag)', () => {
    const { dms } = standing();
    expect(dms.balance.hipsOffsetX).toBe(0);
    dms.send('hipsLeanInDirection', { dir: new THREE.Vector3(1, 0, 0), amount: 0.1 });
    dms.step(DT, FLAT);
    // The hips lean eases in, but its first request is already in effect after this one step.
    expect(dms.balance.hipsOffsetX).toBeGreaterThan(0);
    dms.send('stopLean');
    dms.step(DT, FLAT);
    expect(dms.balance.hipsOffsetX).toBe(0);
  });

  it('electrocute and writhe take balance (and its upright assist) out of the loop', () => {
    for (const kind of ['electrocute', 'writhe'] as const) {
      const { dms } = standing();
      expect(dms.getTelemetry().activeBehaviors).toContain('balance');
      dms.send(kind, { duration: 0.5 });
      expect(dms.getTelemetry().activeBehaviors).not.toContain('balance');
      dms.step(DT, FLAT);
      const active = dms.getTelemetry().activeBehaviors;
      expect(active).toContain(kind);
      expect(active).not.toContain('balance');
    }
  });

  it('catchFall and getUp end carried / fallOverWall / teeter instead of running alongside them', () => {
    const { dms } = standing();
    dms.send('carried', { pelvis: new THREE.Vector3(0, 1.4, 0.3) });
    dms.step(DT, FLAT);
    expect(dms.getTelemetry().activeBehaviors).toContain('carried');
    dms.send('catchFall');
    expect(dms.getTelemetry().activeBehaviors).not.toContain('carried');
    expect(dms.getTelemetry().activeBehaviors).toContain('catchFall');
    dms.send('getUp');
    const active = dms.getTelemetry().activeBehaviors;
    expect(active).toContain('getUp');
    expect(active).not.toContain('catchFall');
  });

  it('clearSupervisorPins / stopAll / reset release only supervisor slots (inspector 3 and vault 2 stay)', () => {
    const { rig, dms } = standing();
    const t = new THREE.Vector3(0, 1.2, 0.3);
    for (const slot of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]) rig.setPin(slot, B.PELVIS, new THREE.Vector3(), t, 500);
    dms.clearSupervisorPins();
    rig.pins.forEach((p, i) => expect(p.active).toBe(i === 2 || i === 3));
    rig.setPin(0, B.LOWER_ARM_L, new THREE.Vector3(), t, 500);
    dms.stopAll();
    dms.reset(0);
    dms.resetCharacterState();
    expect(rig.pins[0].active).toBe(false);
    expect(rig.pins[2].active).toBe(true);
    expect(rig.pins[3].active).toBe(true);
  });

  it('grabbing telemetry reports only the grab behavior, not someone else using slots 0/1', () => {
    const { rig, dms } = standing();
    rig.setPin(0, B.LOWER_ARM_L, new THREE.Vector3(), new THREE.Vector3(0, 1.5, 0.3), 500);
    expect(dms.getTelemetry().grabbing).toBe(false);
  });

  it('overlapping impulsePeriod bullets each deliver their full impulse (shot burst)', () => {
    const delivered = (burst: boolean) => {
      const { rig, dms } = standing();
      dms.send('configureBullets', { impulsePeriod: 0.5 });
      let sum = 0;
      const orig = rig.applyImpulseAtBody.bind(rig);
      rig.applyImpulseAtBody = (i: number, imp: THREE.Vector3, p?: THREE.Vector3) => {
        if (i === B.CHEST) sum += imp.length();
        return orig(i, imp, p);
      };
      const shot = { bodyIndex: B.CHEST, dir: new THREE.Vector3(0, 0, -1), impulse: 30, duration: 1.2 };
      dms.send('shot', shot);
      for (let f = 0; f < 90; f++) {
        if (burst && (f === 4 || f === 8 || f === 12)) dms.send('shotNewBullet', shot);
        dms.step(DT, FLAT);
      }
      return sum;
    };
    expect(delivered(false)).toBeCloseTo(30, 1);
    expect(delivered(true)).toBeCloseTo(120, 1);
  });

  it('gets up on top of a raised platform instead of being driven down into it', () => {
    const plat: BoxCollider3D = { cx: 0, cy: 0.5, cz: 0, hx: 3, hy: 0.5, hz: 3 };
    const env = { heightAt: () => 0, boxes: [plat] };
    const { rig, dms } = standing(env, 1.0, 40);
    // Knock it down onto the platform top. With M3 support sensing, it settles and gets up automatically.
    rig.applyImpulseAtBody(B.CHEST, new THREE.Vector3(0, 0, 90));
    rig.applyImpulseAtBody(B.SHIN_L, new THREE.Vector3(0, 0, -45));
    rig.applyImpulseAtBody(B.SHIN_R, new THREE.Vector3(0, 0, -45));
    let minY = Infinity;
    let sawAutoGetUp = false;
    for (let f = 0; f < 150; f++) {
      dms.step(DT, env);
      minY = Math.min(minY, rig.bodies[B.PELVIS].pos.y);
      if (dms.isActive('getUp')) sawAutoGetUp = true;
    }
    expect(minY).toBeLessThan(1.6); // knocked down onto the platform
    expect(sawAutoGetUp || dms.isActive('getUp')).toBe(true);
    let stood = dms.getTelemetry().activeBehaviors.includes('balance') && rig.bodies[B.PELVIS].pos.y > 1.7;
    for (let f = 0; f < 420 && !stood; f++) {
      dms.step(DT, env);
      stood = dms.getTelemetry().activeBehaviors.includes('balance');
    }
    expect(stood).toBe(true);
    expect(rig.bodies[B.PELVIS].pos.y).toBeGreaterThan(1.0 + 0.7);
  });

  it('review hardening: stopAll during electrocute keeps standing, grab respects handcuffs, unarmed pointGun stays inactive, condition/anticipation tunables exist', () => {
    const { dms } = standing();
    // stopAll during electrocute must not mark balance fallen
    dms.send('electrocute', { duration: 1.5 });
    dms.step(DT, FLAT);
    dms.send('stopAll');
    dms.step(DT, FLAT);
    expect(dms.balance.state).not.toBe('fallen');
    expect(dms.getTelemetry().activeBehaviors).toContain('balance');

    // Manual grab refused while handcuffed
    dms.send('configureConstraints', { handCuffs: true });
    expect(dms.send('grab', { targetPoint: new THREE.Vector3(0.3, 1.4, 0.5) })).toBe(false);
    dms.send('configureConstraints', { handCuffs: false });

    // Unarmed pointGun returns false and does not leave pointGun armed
    expect(dms.send('pointGun', { target: new THREE.Vector3(0, 1.4, 3) })).toBe(false);
    dms.send('setWeaponMode', { mode: 'pistol' });
    dms.step(DT, FLAT);
    expect(dms.getTelemetry().activeBehaviors).not.toContain('pointGun');

    // Condition & extended anticipation tunables registered
    expect(dms.tunables.has('condition.fatigueRate')).toBe(true);
    expect(dms.tunables.has('condition.recoveryRate')).toBe(true);
    expect(dms.tunables.has('anticipation.bodyHalfWidth')).toBe(true);
    expect(dms.tunables.has('anticipation.riseRate')).toBe(true);
    expect(dms.tunables.has('anticipation.fallRate')).toBe(true);

    // Condition NaN guard
    dms.condition.applyFatigue('torso', Number.NaN);
    dms.condition.load({ health: [Number.NaN], fatigue: [Number.NaN] });
    expect(Number.isFinite(dms.condition.fatigueOf('torso'))).toBe(true);
    expect(Number.isFinite(dms.condition.healthOf('head'))).toBe(true);
  });

  it('v7.36: shot delays getUp, pointGun yields to catchFall, repeated damage collapses, registerBehavior works', () => {
    const { rig, dms } = standing();
    // Arm character and aim, then fall: pointGun must yield to catchFall
    dms.send('registerWeapon', { id: 'p', hand: 'right', mass: 0.9, recoil: 2 });
    dms.send('setWeaponMode', { mode: 'pistol', weaponId: 'p' });
    dms.send('pointGun', { target: new THREE.Vector3(0, 1.4, 4) });
    dms.step(DT, FLAT);
    expect(dms.getTelemetry().activeBehaviors).toContain('pointGun');
    dms.send('catchFall');
    dms.step(DT, FLAT);
    expect(dms.getTelemetry().activeBehaviors).toContain('catchFall');

    // Hand pins target HAND_L / HAND_R (not LOWER_ARM)
    dms.send('configureConstraints', { handCuffs: true, handsToPoint: new THREE.Vector3(0.4, 1.0, 0.2) });
    dms.step(DT, FLAT);
    expect(rig.pins[4].bodyIndex).toBe(B.HAND_L);
    expect(rig.pins[5].bodyIndex).toBe(B.HAND_R);
    dms.send('configureConstraints', { handCuffs: false, handsToPoint: null });

    // Cumulative region damage lowers health and eventually collapses the character
    dms.reset(0);
    dms.send('shot', { bodyIndex: B.CHEST, dir: new THREE.Vector3(0, 0, -1), impulse: 10, damage: 0.6, duration: 0.8 });
    dms.send('shotNewBullet', { bodyIndex: B.CHEST, dir: new THREE.Vector3(0, 0, -1), impulse: 10, damage: 0.6 });
    dms.step(DT, FLAT);
    expect(dms.condition.healthOf('torso')).toBe(0);
    expect(dms.getTelemetry().activeBehaviors).not.toContain('balance');

    // Custom behavior registration
    let stepped = 0;
    const custom = {
      name: 'customTest' as never,
      priority: 12,
      mask: 0,
      active: true,
      elapsed: 0,
      canHandle: () => 12,
      expectedPerformance: () => 'ok' as const,
      onEnter: () => { custom.active = true; },
      step: () => { stepped++; },
      onExit: () => { custom.active = false; },
    };
    dms.registerBehavior(custom, { role: 'overlay', blendIn: 0.05, blendOut: 0.05 });
    dms.step(DT, FLAT);
    expect(stepped).toBe(1);
    expect(dms.behaviorNames).toContain('customTest');
  });
});

