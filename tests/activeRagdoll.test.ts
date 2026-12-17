import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  ActiveRagdollController,
  CharacterActor,
  DEFAULT_ACTIVE_RAGDOLL_CONFIG,
  RAGDOLL_ACTIVE_LIMIT,
  RAGDOLL_JOINTS,
  RAGDOLL_REST_HEIGHT,
  RagdollBudgetPool,
} from '../src/kits/characters/index';
import { buildHumanoidRig, humanoidDims } from '../src/assets/humanoid/rig';
import { PlayerKnockdown, KNOCK_WATCHDOG } from '../examples/curbside-city/knockdown';

const DT = 1 / 60;

function jointAngleRad(a: THREE.Vector3, mid: THREE.Vector3, c: THREE.Vector3): number {
  const u = new THREE.Vector3().subVectors(a, mid).normalize();
  const v = new THREE.Vector3().subVectors(c, mid).normalize();
  return Math.acos(THREE.MathUtils.clamp(u.dot(v), -1, 1));
}

function attachHumanoid(actor: CharacterActor) {
  const rig = buildHumanoidRig(humanoidDims());
  actor.attachSkinnedModel(rig.root, []);
  return rig;
}

describe('ActiveRagdollController & 18-bone Humanoid integration', () => {
  it('enforces soft joint limits without NaN and keeps every particle above RAGDOLL_REST_HEIGHT', () => {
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
      // Must respect 6.6.1/6.7.0 RAGDOLL_REST_HEIGHT so nothing sinks into the road
      expect(p.y).toBeGreaterThanOrEqual(RAGDOLL_REST_HEIGHT[j] - 0.005);
    }
  });

  it('pulls joints toward NASA Neutral Body Posture (relaxed elbow/knee bend)', () => {
    const active = new CharacterActor(new THREE.Scene(), () => -100, new THREE.Vector3(0, 0, 0));
    active.configureRagdoll({
      mode: 'active',
      neutralPosture: true,
      neutralPostureStrength: 0.75,
      selfPreservation: false,
      impactWeakening: false,
    });
    active.triggerRagdoll(new THREE.Vector3(0, 0, 1), 0.1);

    for (let i = 0; i < 45; i++) {
      active.update(DT, i * DT, null);
    }

    const elbowAngle = jointAngleRad(
      active.getJointPosition(RAGDOLL_JOINTS.L_SH),
      active.getJointPosition(RAGDOLL_JOINTS.L_EL),
      active.getJointPosition(RAGDOLL_JOINTS.L_HN),
    );
    expect(elbowAngle).toBeGreaterThan(0.8);
    expect(elbowAngle).toBeLessThan(2.65);
  });

  it('activates self-preservation hand bracing and head tuck on fall from height', () => {
    const actor = new CharacterActor(new THREE.Scene(), () => 0, new THREE.Vector3(0, 0, 0));
    actor.setRagdollMode('bracing');
    actor.configureRagdoll({ impactWeakening: false });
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

  it('applies rotational whip, weakening & recovery on shoulder shot and drives twist on head, hands & feet of the 18-bone humanoid', () => {
    const actor = new CharacterActor(new THREE.Scene(), () => 0, new THREE.Vector3(0, 0, 0));
    const rig = attachHumanoid(actor);
    actor.update(DT, 0, null);
    actor.applyImpulseAtJoint(RAGDOLL_JOINTS.L_SH, new THREE.Vector3(0.25, 0.15, 1), 11.0);

    const immediate = actor.getRagdollTelemetry();
    expect(immediate.muscleTone).toBeLessThan(0.5);
    expect(immediate.weakenedJointCount).toBeGreaterThanOrEqual(1);
    expect(actor.activeRagdoll.jointIntegrity[RAGDOLL_JOINTS.L_SH]).toBeLessThan(0.6);

    // Rotational whip: struck shoulder accelerates faster along +Z than ground-anchored left foot
    const shBefore = actor.getJointPosition(RAGDOLL_JOINTS.L_SH);
    const ftBefore = actor.getJointPosition(RAGDOLL_JOINTS.L_FT);
    actor.update(DT, DT, null);
    const shAfter = actor.getJointPosition(RAGDOLL_JOINTS.L_SH);
    const ftAfter = actor.getJointPosition(RAGDOLL_JOINTS.L_FT);
    expect(shAfter.z - shBefore.z).toBeGreaterThan((ftAfter.z - ftBefore.z) * 1.5);

    // Run 30 frames (0.5 s) and verify non-identity twist/orientation on head, hands, and feet!
    for (let i = 0; i < 30; i++) actor.update(DT, (i + 2) * DT, null);

    const angleFromIdentity = (q: THREE.Quaternion) => 2 * Math.acos(THREE.MathUtils.clamp(Math.abs(q.w), 0, 1));
    expect(angleFromIdentity(rig.bones.head.quaternion)).toBeGreaterThan(0.05);
    expect(angleFromIdentity(rig.bones.handL.quaternion)).toBeGreaterThan(0.05);
    expect(angleFromIdentity(rig.bones.handR.quaternion)).toBeGreaterThan(0.05);
    expect(angleFromIdentity(rig.bones.footL.quaternion)).toBeGreaterThan(0.05);
    expect(angleFromIdentity(rig.bones.footR.quaternion)).toBeGreaterThan(0.05);

    // Every anatomical humanoid bone (all 17 body joints, excluding virtual root pivot) stays above the road (y >= 0)
    const wp = new THREE.Vector3();
    for (const [name, bone] of Object.entries(rig.bones)) {
      if (name === 'root') continue;
      bone.getWorldPosition(wp);
      expect(wp.y).toBeGreaterThanOrEqual(-0.01);
    }

    // Recovery over 3 s
    for (let i = 0; i < 180; i++) actor.update(DT, (i + 32) * DT, null);
    const recovered = actor.getRagdollTelemetry();
    expect(recovered.muscleTone).toBeGreaterThan(immediate.muscleTone + 0.3);
    expect(actor.activeRagdoll.jointIntegrity[RAGDOLL_JOINTS.L_SH]).toBeGreaterThan(0.7);

    // Stand up resets tone & integrity cleanly
    actor.standUp();
    expect(actor.ragdoll).toBe(false);
    expect(actor.getRagdollTelemetry().muscleTone).toBe(1.0);
    expect(actor.getRagdollTelemetry().weakenedJointCount).toBe(0);
  });

  it('preserves Curbside knockdown timing & 4s watchdog alongside active ragdoll', () => {
    const actor = new CharacterActor(new THREE.Scene(), () => 0, new THREE.Vector3(0, 0, 0));
    attachHumanoid(actor);
    const kd = new PlayerKnockdown();
    actor.triggerRagdoll(new THREE.Vector3(0, 0.5, 1), 12); // explosion knockdown
    kd.knock(2.0);

    let stoodAt = -1;
    for (let i = 0; i < 300; i++) {
      actor.update(DT, i * DT, null);
      if (kd.step(DT, actor.ragdoll)) {
        actor.standUp();
        stoodAt = (i + 1) * DT;
        break;
      }
    }
    expect(stoodAt).toBeGreaterThanOrEqual(1.98);
    expect(stoodAt).toBeLessThanOrEqual(KNOCK_WATCHDOG);
    expect(actor.ragdoll).toBe(false);
  });

  it('enforces phone-tier active ragdoll cap via RagdollBudgetPool and stays fast per step', () => {
    const ctrl = new ActiveRagdollController();
    expect(ctrl.config).toEqual(DEFAULT_ACTIVE_RAGDOLL_CONFIG);

    const pool = new RagdollBudgetPool('phone');
    expect(pool.maxActive).toBe(RAGDOLL_ACTIVE_LIMIT.phone);

    const scene = new THREE.Scene();
    const actors = Array.from({ length: 6 }, (_, i) => new CharacterActor(scene, () => 0, new THREE.Vector3(i * 2, 0, 0)));
    // Player (index 0) gets highest priority
    pool.acquire(actors[0], actors[0].activeRagdoll, 100);
    for (let i = 1; i < actors.length; i++) {
      pool.acquire(actors[i], actors[i].activeRagdoll, 0);
    }

    expect(pool.activeCount).toBe(RAGDOLL_ACTIVE_LIMIT.phone);
    expect(actors[0].activeRagdoll.config.mode).toBe('active');
    const simpleCount = actors.filter((a) => a.activeRagdoll.config.mode === 'simple').length;
    expect(simpleCount).toBe(actors.length - RAGDOLL_ACTIVE_LIMIT.phone);

    // Releasing player promotes a waiting crowd actor
    pool.release(actors[0]);
    expect(pool.activeCount).toBe(RAGDOLL_ACTIVE_LIMIT.phone);

    // Micro-benchmark active ragdoll step cost (600 steps of 1 active ragdoll)
    const benchActor = actors[0];
    benchActor.setRagdollMode('active');
    benchActor.triggerRagdoll(new THREE.Vector3(1, 0.4, 0.3), 10);
    const t0 = performance.now();
    const steps = 600;
    for (let i = 0; i < steps; i++) benchActor.update(DT, i * DT, null);
    const msPerStep = (performance.now() - t0) / steps;
    expect(msPerStep).toBeLessThan(0.5);
  });
});
