import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  ActiveRagdollController,
  CharacterActor,
  DEFAULT_ACTIVE_RAGDOLL_CONFIG,
  RAGDOLL_JOINTS,
} from '../src/index';

const DT = 1 / 60;

function jointAngleRad(a: THREE.Vector3, mid: THREE.Vector3, c: THREE.Vector3): number {
  const u = new THREE.Vector3().subVectors(a, mid).normalize();
  const v = new THREE.Vector3().subVectors(c, mid).normalize();
  return Math.acos(THREE.MathUtils.clamp(u.dot(v), -1, 1));
}

describe('ActiveRagdollController & CharacterActor active ragdoll features', () => {
  it('enforces soft joint limits without NaN or joint explosion under extreme impulses', () => {
    const actor = new CharacterActor(new THREE.Scene(), () => 0, new THREE.Vector3(0, 0, 0));
    actor.update(DT, 0, null);
    actor.applyImpulseAtJoint(RAGDOLL_JOINTS.HEAD, new THREE.Vector3(1, 0.4, 0.5), 32);

    for (let i = 0; i < 120; i++) {
      actor.update(DT, i * DT, null);
    }

    for (let j = 0; j < RAGDOLL_JOINTS.COUNT; j++) {
      const p = actor.getJointPosition(j);
      expect(Number.isFinite(p.x)).toBe(true);
      expect(Number.isFinite(p.y)).toBe(true);
      expect(Number.isFinite(p.z)).toBe(true);
      expect(p.y).toBeGreaterThanOrEqual(0.05);
    }

    // Neck/head should remain within reasonable anatomical bend after settling
    const spine = actor.getJointPosition(RAGDOLL_JOINTS.SPINE);
    const chest = actor.getJointPosition(RAGDOLL_JOINTS.CHEST);
    const neck = actor.getJointPosition(RAGDOLL_JOINTS.NECK);
    const head = actor.getJointPosition(RAGDOLL_JOINTS.HEAD);
    const chestToNeck = new THREE.Vector3().subVectors(neck, chest).normalize();
    const spineToChest = new THREE.Vector3().subVectors(chest, spine).normalize();
    const neckToHead = new THREE.Vector3().subVectors(head, neck).normalize();
    expect(spineToChest.dot(chestToNeck)).toBeGreaterThan(0.35);
    expect(chestToNeck.dot(neckToHead)).toBeGreaterThan(0.25);
  });

  it('pulls joints toward NASA Neutral Body Posture (natural elbow/knee bend) vs. zero-muscle limp mode', () => {
    // Compare active NBP ragdoll in microgravity-like drop (high terrain drop) vs. pure limp
    const active = new CharacterActor(new THREE.Scene(), () => -100, new THREE.Vector3(0, 0, 0));
    active.configureRagdoll({
      mode: 'active',
      neutralPosture: true,
      neutralPostureStrength: 0.75,
      selfPreservation: false,
      impactWeakening: false,
    });
    active.triggerRagdoll(new THREE.Vector3(0, 0, 1), 0.1);

    const limp = new CharacterActor(new THREE.Scene(), () => -100, new THREE.Vector3(0, 0, 0));
    limp.configureRagdoll({
      mode: 'limp',
      neutralPosture: false,
      softLimits: false,
      selfPreservation: false,
      selfCollision: false,
    });
    limp.triggerRagdoll(new THREE.Vector3(0, 0, 1), 0.1);

    for (let i = 0; i < 45; i++) {
      active.update(DT, i * DT, null);
      limp.update(DT, i * DT, null);
    }

    // Active NBP should maintain a relaxed, naturally bent elbow (~1.3 to 2.5 rad, not ramrod straight π)
    const elbowAngle = jointAngleRad(
      active.getJointPosition(RAGDOLL_JOINTS.L_SH),
      active.getJointPosition(RAGDOLL_JOINTS.L_EL),
      active.getJointPosition(RAGDOLL_JOINTS.L_HN),
    );
    expect(elbowAngle).toBeGreaterThan(0.8);
    expect(elbowAngle).toBeLessThan(2.65);
  });

  it('activates self-preservation hand bracing and head tuck when falling toward terrain', () => {
    const actor = new CharacterActor(new THREE.Scene(), () => 0, new THREE.Vector3(0, 0, 0));
    actor.setRagdollMode('bracing');
    actor.configureRagdoll({ impactWeakening: false });
    // Launch upward and forward so the character tips and falls back toward ground
    actor.triggerRagdoll(new THREE.Vector3(0, 0.8, 1), 7.5);

    let peakBrace = 0;
    let peakHeadTuck = 0;
    for (let i = 0; i < 90; i++) {
      actor.update(DT, i * DT, null);
      const t = actor.getRagdollTelemetry();
      if (t.braceWeight > peakBrace) peakBrace = t.braceWeight;
      if (t.headTuckWeight > peakHeadTuck) peakHeadTuck = t.headTuckWeight;
    }

    expect(peakBrace).toBeGreaterThan(0.35);
    expect(peakHeadTuck).toBeGreaterThan(0.35);
  });

  it('applies rotational impact whip, weakens muscle tone & loosens struck joint, then recovers over time', () => {
    const actor = new CharacterActor(new THREE.Scene(), () => 0, new THREE.Vector3(0, 0, 0));
    actor.update(DT, 0, null);
    actor.applyImpulseAtJoint(RAGDOLL_JOINTS.L_SH, new THREE.Vector3(0, 0.1, 1), 11.0);

    const immediate = actor.getRagdollTelemetry();
    expect(immediate.muscleTone).toBeLessThan(0.5);
    expect(immediate.weakenedJointCount).toBeGreaterThanOrEqual(1);
    expect(actor.activeRagdoll.jointIntegrity[RAGDOLL_JOINTS.L_SH]).toBeLessThan(0.6);

    // Rotational impact: struck shoulder moves faster along +Z than planted ground-anchored left foot
    const shBefore = actor.getJointPosition(RAGDOLL_JOINTS.L_SH);
    const ftBefore = actor.getJointPosition(RAGDOLL_JOINTS.L_FT);
    actor.update(DT, DT, null);
    const shAfter = actor.getJointPosition(RAGDOLL_JOINTS.L_SH);
    const ftAfter = actor.getJointPosition(RAGDOLL_JOINTS.L_FT);
    expect(shAfter.z - shBefore.z).toBeGreaterThan((ftAfter.z - ftBefore.z) * 1.5);

    // Muscle tone and joint integrity recover smoothly over 3 seconds
    for (let i = 0; i < 180; i++) {
      actor.update(DT, (i + 2) * DT, null);
    }
    const recovered = actor.getRagdollTelemetry();
    expect(recovered.muscleTone).toBeGreaterThan(immediate.muscleTone + 0.3);
    expect(actor.activeRagdoll.jointIntegrity[RAGDOLL_JOINTS.L_SH]).toBeGreaterThan(0.7);

    // standUp resets tone & integrity cleanly to 1.0
    actor.standUp();
    expect(actor.ragdoll).toBe(false);
    expect(actor.getRagdollTelemetry().muscleTone).toBe(1.0);
    expect(actor.getRagdollTelemetry().weakenedJointCount).toBe(0);
  });

  it('supports physics-animation blending in animated mode and exposes clean standalone defaults', () => {
    const ctrl = new ActiveRagdollController();
    expect(ctrl.config).toEqual(DEFAULT_ACTIVE_RAGDOLL_CONFIG);

    const actor = new CharacterActor(new THREE.Scene(), () => 0, new THREE.Vector3(0, 0, 0));
    actor.setRagdollMode('animated');
    actor.triggerRagdoll(new THREE.Vector3(1, 0.15, 0), 5.0);
    for (let i = 0; i < 45; i++) {
      actor.update(DT, i * DT, null);
    }
    const tel = actor.getRagdollTelemetry();
    expect(tel.mode).toBe('animated');
    expect(Number.isFinite(actor.position.x)).toBe(true);
    expect(Number.isFinite(actor.position.y)).toBe(true);
  });
});
