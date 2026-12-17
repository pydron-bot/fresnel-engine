/**
 * Engine APIs behind the active-ragdoll lab's Fine Motor Inspector: XPBD `setBodyMass` /
 * `setJointConstants` / `holdCurrentPose`, Verlet per-instance limits & muscle weights, the Verlet
 * joint pin used for dragging, and the environment-reaction fixes found in the inspector review.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  ActiveRagdollController,
  ARTICULATED_BODY,
  ArticulatedHumanoid,
  buildHumanoid,
  buildHumanoidRig,
  CharacterActor,
  EnvironmentReactionController,
  RAGDOLL_JOINTS,
  type BoxCollider3D,
  type CharacterControlInput,
} from '../src/kits/characters/index';
import {
  applyGizmoVisibility,
  INSPECTOR_PIN_SLOT,
  motorTargetLocalQuat,
  motorTargetWorldQuat,
  releaseControllerPins,
} from '../examples/features/active-ragdoll/fineMotorInspector';

const DT = 1 / 60;

describe('ArticulatedHumanoid inspector APIs', () => {
  it('setBodyMass updates mass, inverse mass, inertia and totalMass, clamped to 0.1..80 kg', () => {
    const rig = new ArticulatedHumanoid();
    const i = ARTICULATED_BODY.LOWER_ARM_L;
    const before = rig.totalMass;
    const oldMass = rig.bodies[i].mass;
    const oldInertia = rig.bodies[i].inertiaLocal.clone();
    rig.setBodyMass(i, oldMass * 2);
    expect(rig.bodies[i].mass).toBeCloseTo(oldMass * 2, 6);
    expect(rig.bodies[i].invMass).toBeCloseTo(1 / (oldMass * 2), 6);
    expect(rig.bodies[i].inertiaLocal.x).toBeCloseTo(oldInertia.x * 2, 6);
    expect(rig.bodies[i].invInertiaLocal.y).toBeCloseTo(1 / rig.bodies[i].inertiaLocal.y, 6);
    expect(rig.totalMass).toBeCloseTo(before + oldMass, 5);
    rig.setBodyMass(i, 0);
    expect(rig.bodies[i].mass).toBe(0.1);
    rig.setBodyMass(i, 500);
    expect(rig.bodies[i].mass).toBe(80);
    rig.setBodyMass(99, 5); // out of range: ignored
  });

  it('setJointConstants keeps min <= max and applies the torque cap to the live motor', () => {
    const rig = new ArticulatedHumanoid();
    const knee = rig.joints.findIndex((j) => j.name === 'kneeL');
    const j = rig.joints[knee];
    rig.setJointConstants(knee, { minAngle: 3 });
    expect(j.minAngle).toBe(3);
    expect(j.maxAngle).toBe(3); // max pushed up to meet min
    rig.setJointConstants(knee, { maxAngle: 1 });
    expect(j.maxAngle).toBe(1);
    expect(j.minAngle).toBe(1); // min pushed down to meet max
    rig.setJointConstants(knee, { minAngle: 2, maxAngle: 0.5 });
    expect(j.minAngle).toBe(0.5);
    expect(j.maxAngle).toBe(2); // both given reversed: swapped

    rig.setJointConstants(knee, { defaultMaxTorque: 123 });
    expect(j.defaultMaxTorque).toBe(123);
    expect(rig.motors[knee].maxTorque).toBe(123);

    rig.setJointConstants(knee, { swingMax: -1, limitCompliance: 0, motorCompliance: -5 });
    expect(j.swingMax).toBe(0);
    expect(j.limitCompliance).toBeGreaterThan(0);
    expect(j.motorCompliance).toBeGreaterThan(0);
  });

  it('impulses and the solver use the edited mass', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    const i = ARTICULATED_BODY.LOWER_ARM_L;
    rig.setBodyMass(i, 10);
    rig.applyImpulseAtBody(i, new THREE.Vector3(0, 0, 6));
    expect(rig.bodies[i].vel.z).toBeCloseTo(0.6, 5);
  });

  it('holdCurrentPose sets every motor target to the current relative pose', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0.4);
    rig.applyImpulseAtBody(ARTICULATED_BODY.UPPER_ARM_R, new THREE.Vector3(10, 30, 0));
    for (let s = 0; s < 10; s++) rig.step(DT, { heightAt: () => 0 });
    rig.motors[3].worldSpace = true;
    rig.holdCurrentPose(0.8, 0.4);
    const rel = new THREE.Quaternion();
    rig.joints.forEach((j, i) => {
      rel.copy(rig.bodies[j.parent].quat).invert().multiply(rig.bodies[j.child].quat);
      expect(Math.abs(rel.dot(rig.motors[i].targetQuat))).toBeGreaterThan(0.9999);
      expect(rig.motors[i].worldSpace).toBe(false);
      expect(rig.motors[i].strength).toBeCloseTo(0.8, 6);
      expect(rig.motors[i].damping).toBeCloseTo(0.4, 6);
    });
  });
});

describe('ActiveRagdollController per-instance tuning', () => {
  it('limits and muscle weights are per ragdoll, ordered, and resettable', () => {
    const a = new ActiveRagdollController();
    const b = new ActiveRagdollController();
    const kneeMax = a.hingeLimits[0].maxAngle;

    a.setMuscleWeight(RAGDOLL_JOINTS.L_HN, 1.9);
    a.setHingeLimit(0, { maxAngle: 1.2 });
    a.setConeLimit(2, { maxAngle: 0.3 });
    expect(a.muscleWeights[RAGDOLL_JOINTS.L_HN]).toBeCloseTo(1.9, 5);
    expect(a.hingeLimits[0].maxAngle).toBeCloseTo(1.2, 6);
    expect(a.coneLimits[2].maxAngle).toBeCloseTo(0.3, 6);
    expect(a.coneLimits[2].softMargin).toBeLessThan(0.3);
    // Other instances keep the defaults
    expect(b.hingeLimits[0].maxAngle).toBe(kneeMax);
    expect(b.muscleWeights[RAGDOLL_JOINTS.L_HN]).not.toBeCloseTo(1.9, 2);

    a.setHingeLimit(0, { minAngle: 2.5 }); // past max: max follows
    expect(a.hingeLimits[0].minAngle).toBeCloseTo(2.5, 6);
    expect(a.hingeLimits[0].maxAngle).toBeCloseTo(2.5, 6);
    expect(a.hingeLimits[0].softMargin).toBe(0);

    a.resetTuning();
    expect(a.hingeLimits[0].maxAngle).toBe(kneeMax);
    expect(a.muscleWeights[RAGDOLL_JOINTS.L_HN]).toBe(b.muscleWeights[RAGDOLL_JOINTS.L_HN]);
    expect(a.coneLimits[2].maxAngle).toBe(b.coneLimits[2].maxAngle);
  });
});

describe('CharacterActor.setJointPin (inspector limb drag)', () => {
  it('pulls the joint to the target without stunning the muscles, and settles without overshoot', () => {
    const actor = new CharacterActor(new THREE.Scene(), () => 0, new THREE.Vector3(0, 0, 0));
    actor.update(DT, 0, null);
    actor.triggerRagdoll(new THREE.Vector3(0, 0.05, 0.05), 0.5);
    const toneBefore = actor.getRagdollTelemetry().muscleTone;
    const hand = new THREE.Vector3();
    actor.getJointPosition(RAGDOLL_JOINTS.L_HN, hand);
    const target = hand.clone().add(new THREE.Vector3(0.3, 0.6, 0.2));
    actor.setJointPin(RAGDOLL_JOINTS.L_HN, target);
    expect(actor.pinnedJoint).toBe(RAGDOLL_JOINTS.L_HN);

    let maxDist = 0;
    for (let i = 0; i < 90; i++) {
      actor.update(DT, i * DT, null);
      if (i > 45) maxDist = Math.max(maxDist, actor.getJointPosition(RAGDOLL_JOINTS.L_HN, hand).distanceTo(target));
    }
    expect(maxDist).toBeLessThan(0.12);
    expect(actor.getRagdollTelemetry().muscleTone).toBeGreaterThanOrEqual(toneBefore - 1e-6);

    actor.setJointPin(0, null);
    expect(actor.pinnedJoint).toBe(-1);
    actor.setJointPin(RAGDOLL_JOINTS.HEAD, target);
    actor.resetPose();
    expect(actor.pinnedJoint).toBe(-1);
  });
});

describe('EnvironmentReactionController review fixes', () => {
  const HURDLE: BoxCollider3D = { cx: 0, cy: 0.28, cz: 0, hx: 0.85, hy: 0.28, hz: 0.16 };

  function heroWithReactions(env: { heightAt: (x: number, z: number) => number; boxes: BoxCollider3D[] }, start: THREE.Vector3) {
    const reactions = new EnvironmentReactionController();
    let ref: CharacterActor | null = null;
    const actor = new CharacterActor(new THREE.Scene(), (x, z) => (ref ? reactions.walkableHeightAt(x, z, ref, env) : env.heightAt(x, z)), start);
    ref = actor;
    const asset = buildHumanoid('fm_review', { palette: { skin: [220, 180, 150] } });
    const rig = buildHumanoidRig(asset.dims);
    const wrapper = new THREE.Group();
    wrapper.add(rig.root);
    actor.attachSkinnedModel(wrapper, asset.clips);
    return { actor, reactions };
  }

  it('a ragdolled hero does not snap onto a 0.56 m hurdle (reach is measured from the feet, not the pelvis)', () => {
    const env = { heightAt: () => 0, boxes: [HURDLE] };
    const { actor, reactions } = heroWithReactions(env, new THREE.Vector3(0, 0, -0.5));
    reactions.preUpdate(actor, null, env, DT);
    actor.update(DT, 0, null);
    actor.triggerRagdoll(new THREE.Vector3(0, 0, 1), 1);
    actor.update(DT, DT, null);
    // Pelvis ~0.9 m up: an upright query from the pelvis would reach 1.28 m and count the hurdle as ground.
    expect(actor.position.y).toBeGreaterThan(0.5);
    expect(reactions.walkableHeightAt(0, 0, actor, env)).toBe(0);
    reactions.preUpdate(actor, null, env, DT);
    expect(reactions.walkableHeightAt(0, 0, actor, env)).toBe(0);
  });

  it('still lets the upright hero step onto a low box', () => {
    const step: BoxCollider3D = { cx: 0, cy: 0.11, cz: 0, hx: 1, hy: 0.11, hz: 1 };
    const env = { heightAt: () => 0, boxes: [step] };
    const { actor, reactions } = heroWithReactions(env, new THREE.Vector3(0, 0, -2));
    expect(reactions.walkableHeightAt(0, 0, actor, env)).toBeCloseTo(0.22, 6);
  });

  it('refuses an automatic hop when the landing spot is inside a wall', () => {
    const wallBehind: BoxCollider3D = { cx: 0, cy: 1.1, cz: 1.0, hx: 2, hy: 1.1, hz: 0.5 };
    const run = (boxes: BoxCollider3D[]) => {
      const env = { heightAt: () => 0, boxes };
      const { actor, reactions } = heroWithReactions(env, new THREE.Vector3(0, 0, -1.6));
      const ctrl: CharacterControlInput = { moveX: 0, moveY: 1, sprint: false, jump: false, cameraYaw: Math.PI };
      let jumped = false;
      for (let i = 0; i < 40; i++) {
        ctrl.jump = false;
        reactions.preUpdate(actor, ctrl, env, DT);
        if (ctrl.jump) jumped = true;
        actor.update(DT, i * DT, ctrl);
      }
      return jumped;
    };
    expect(run([HURDLE])).toBe(true);
    expect(run([HURDLE, wallBehind])).toBe(false);
  });

  it('cushions forward input right before a wall', () => {
    const wall: BoxCollider3D = { cx: 0, cy: 1.1, cz: 0.75, hx: 2, hy: 1.1, hz: 0.15 };
    const env = { heightAt: () => 0, boxes: [wall] };
    const { actor, reactions } = heroWithReactions(env, new THREE.Vector3(0, 0, 0));
    const ctrl: CharacterControlInput = { moveX: 0, moveY: 1, sprint: true, jump: false, cameraYaw: Math.PI };
    // Get moving toward the wall
    for (let i = 0; i < 10; i++) {
      ctrl.moveY = 1;
      ctrl.sprint = true;
      reactions.preUpdate(actor, ctrl, env, DT);
      actor.update(DT, i * DT, ctrl);
    }
    ctrl.moveY = 1;
    ctrl.sprint = true;
    reactions.preUpdate(actor, ctrl, env, DT);
    expect(reactions.getTelemetry().wallDistance).toBeLessThan(0.45);
    expect(ctrl.moveY).toBeLessThan(1);
    expect(ctrl.sprint).toBe(false);
  });
});

describe('Fine Motor Inspector review fixes (Phase 4.3)', () => {
  it('taking over the rig releases the pins a DMS behavior left (grab / carried / cuffs), not the inspector slot', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    const target = new THREE.Vector3(0, 2, 0);
    // grab hands (0/1), cuffs (4/5), carried pelvis/chest (6/7), ankle cuffs (8/9) and the inspector's sticky pin
    for (const slot of [0, 1, 4, 5, 6, 7, 8, 9, INSPECTOR_PIN_SLOT]) {
      rig.setPin(slot, ARTICULATED_BODY.PELVIS, new THREE.Vector3(), target, 500);
    }
    releaseControllerPins(rig);
    rig.pins.forEach((p, i) => expect(p.active).toBe(i === INSPECTOR_PIN_SLOT));
  });

  it('hiding the rotate gizmo mid-drag hands the camera back', () => {
    const helper = { visible: true };
    const gizmo = { enabled: true, getHelper: () => helper };
    const controls = { enabled: false }; // disabled by the gizmo's dragging-changed: true
    const dragging = applyGizmoVisibility(gizmo, controls, false, true);
    expect(dragging).toBe(false);
    expect(controls.enabled).toBe(true);
    expect(gizmo.enabled).toBe(false);
    expect(helper.visible).toBe(false);

    // Showing it (or hiding it when not dragging) leaves the camera alone.
    const c2 = { enabled: false };
    expect(applyGizmoVisibility(gizmo, c2, true, true)).toBe(true);
    expect(c2.enabled).toBe(false);
    expect(gizmo.enabled).toBe(true);
    expect(helper.visible).toBe(true);
  });

  it('reads a world-space motor target directly, and as parent-relative for the sliders', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 1.1); // parent bodies yawed 1.1 rad
    const ji = 3;
    const m = rig.motors[ji];
    const parentQ = rig.bodies[rig.joints[ji].parent].quat;
    const world = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.4, -0.3, 0.2, 'YXZ'));

    m.worldSpace = true;
    m.targetQuat.copy(world);
    const outW = new THREE.Quaternion();
    expect(Math.abs(motorTargetWorldQuat(rig, ji, outW).dot(world))).toBeGreaterThan(0.99999);
    // Parent-relative readout composes back to the world target.
    const local = motorTargetLocalQuat(rig, ji, new THREE.Quaternion());
    const recomposed = parentQ.clone().multiply(local);
    expect(Math.abs(recomposed.dot(world))).toBeGreaterThan(0.99999);
    // …and is not the raw world quaternion (the old readout).
    expect(Math.abs(local.dot(world))).toBeLessThan(0.999);

    m.worldSpace = false;
    m.targetQuat.copy(world);
    expect(Math.abs(motorTargetLocalQuat(rig, ji, new THREE.Quaternion()).dot(world))).toBeGreaterThan(0.99999);
    const expectedW = parentQ.clone().multiply(world);
    expect(Math.abs(motorTargetWorldQuat(rig, ji, outW).dot(expectedW))).toBeGreaterThan(0.99999);
  });
});
