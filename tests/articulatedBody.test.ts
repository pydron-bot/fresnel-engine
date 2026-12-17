import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  ARTICULATED_BODY,
  ArticulatedHumanoid,
  buildHumanoidRig,
  type BoxCollider3D,
} from '../src/kits/characters/index';

function buildTestStairs(steps = 8): BoxCollider3D[] {
  const boxes: BoxCollider3D[] = [];
  for (let i = 0; i < steps; i++) {
    const h = (steps - i) * 0.22;
    boxes.push({
      cx: 0,
      cy: h * 0.5,
      cz: -2.0 + i * 0.34,
      hx: 1.5,
      hy: h * 0.5,
      hz: 0.17,
    });
  }
  return boxes;
}

describe('ArticulatedHumanoid (Phase 0 XPBD Rigid-Body Solver)', () => {
  it('builds a 15-body anthropometric skeleton (~75 kg) with finite inertias', () => {
    const rig = new ArticulatedHumanoid();
    expect(rig.bodies.length).toBe(ARTICULATED_BODY.COUNT);
    expect(rig.joints.length).toBe(14);
    expect(rig.motors.length).toBe(14);
    expect(rig.totalMass).toBeGreaterThan(60);
    expect(rig.totalMass).toBeLessThan(90);

    for (const b of rig.bodies) {
      expect(b.mass).toBeGreaterThan(0);
      expect(b.inertiaLocal.x).toBeGreaterThan(0);
      expect(b.inertiaLocal.y).toBeGreaterThan(0);
      expect(b.inertiaLocal.z).toBeGreaterThan(0);
    }
  });

  it('produces physical spin from off-center impulse and tracks whole-body momentum sensors', () => {
    const rig = new ArticulatedHumanoid(undefined, { gravity: 0, selfCollision: false });
    rig.resetStanding(0, 5, 0, 0);
    rig.setAllMotorStrength(0.2, 0.05);

    const chest = rig.bodies[ARTICULATED_BODY.CHEST];
    const hitPoint = chest.pos.clone().add(new THREE.Vector3(0.18, 0.05, 0));
    rig.applyImpulseAtBody(ARTICULATED_BODY.CHEST, new THREE.Vector3(0, 0, -45), hitPoint);

    const s0 = rig.computeSensors();
    expect(s0.angularMomentum.length()).toBeGreaterThan(0.5);
    expect(Math.abs(s0.comVel.z)).toBeGreaterThan(0.3);

    // Step in zero-G flight: COM moves linearly and angular momentum remains finite & nonzero
    for (let i = 0; i < 60; i++) rig.step(1 / 60, { gravity: 0 });
    const s1 = rig.computeSensors();
    expect(Number.isFinite(s1.com.z)).toBe(true);
    expect(s1.com.z).toBeLessThan(s0.com.z - 0.3);
    expect(s1.angularMomentum.length()).toBeGreaterThan(0.2);
  });

  it('force-limited motors resist collapse compared to a limp ragdoll', () => {
    const stiff = new ArticulatedHumanoid();
    stiff.resetStanding(0, 0, 0, 0);
    stiff.setAllMotorStrength(1.0, 0.45);

    const limp = new ArticulatedHumanoid();
    limp.resetStanding(0, 0, 0, 0);
    limp.setAllMotorStrength(0.0, 0.05);

    for (let i = 0; i < 45; i++) {
      stiff.step(1 / 60);
      limp.step(1 / 60);
    }

    const stiffPelvisY = stiff.bodies[ARTICULATED_BODY.PELVIS].pos.y;
    const limpPelvisY = limp.bodies[ARTICULATED_BODY.PELVIS].pos.y;
    expect(stiffPelvisY).toBeGreaterThan(limpPelvisY + 0.15);
  });

  it('stays stable (zero NaNs, watertight joints, no floor tunneling) across a 3D staircase tumble and 10,000 substeps', () => {
    const rig = new ArticulatedHumanoid(undefined, { substeps: 4 });
    const stairs = buildTestStairs(8);
    const env = { heightAt: () => 0, boxes: stairs };

    // Drop near top of staircase with forward tumble impulse
    rig.resetStanding(0, 1.85, -2.05, 0);
    rig.setAllMotorStrength(0.35, 0.3);
    rig.applyImpulseAtBody(
      ARTICULATED_BODY.CHEST,
      new THREE.Vector3(6, -4, 55),
      rig.bodies[ARTICULATED_BODY.CHEST].pos.clone().add(new THREE.Vector3(0.08, 0.1, 0)),
    );

    // 2500 frames * 4 substeps = 10,000 substeps
    for (let f = 0; f < 2500; f++) {
      if (f === 300 || f === 900 || f === 1600) {
        rig.applyImpulseAtBody(ARTICULATED_BODY.PELVIS, new THREE.Vector3((f % 2 ? 1 : -1) * 35, 25, 30));
      }
      rig.step(1 / 60, env);
    }

    // Verify zero NaNs, above floor, and watertight joint anchors
    for (const b of rig.bodies) {
      expect(Number.isFinite(b.pos.x)).toBe(true);
      expect(Number.isFinite(b.pos.y)).toBe(true);
      expect(Number.isFinite(b.pos.z)).toBe(true);
      expect(Number.isFinite(b.quat.w)).toBe(true);
      expect(b.pos.y).toBeGreaterThan(-0.08);
    }

    for (const j of rig.joints) {
      const a = rig.bodies[j.parent];
      const b = rig.bodies[j.child];
      const pA = j.localAnchorA.clone().applyQuaternion(a.quat).add(a.pos);
      const pB = j.localAnchorB.clone().applyQuaternion(b.quat).add(b.pos);
      expect(pA.distanceTo(pB)).toBeLessThan(0.06);
    }
  });

  it('poses an 18-bone HumanoidRig cleanly and meets the Phase 0 CPU performance budget', () => {
    const rig = new ArticulatedHumanoid();
    const hRig = buildHumanoidRig(rig.dims);
    const stairs = buildTestStairs(6);
    const env = { heightAt: () => 0, boxes: stairs };

    rig.resetStanding(0, 1.4, -1.9, 0.2);
    rig.applyWholeBodyImpulse(new THREE.Vector3(0.2, 0.1, 1), 3.5);

    // Warm up JIT
    for (let i = 0; i < 60; i++) {
      rig.step(1 / 60, env);
      rig.poseHumanoidRig(hRig.bones);
    }

    const N = 300;
    const t0 = performance.now();
    for (let i = 0; i < N; i++) {
      rig.step(1 / 60, env);
      rig.poseHumanoidRig(hRig.bones);
    }
    const msPerFrame = (performance.now() - t0) / N;

    // Verify all 18 bones have valid unit quaternions
    for (const bone of Object.values(hRig.bones)) {
      expect(Math.abs(bone.quaternion.length() - 1)).toBeLessThan(1e-3);
    }

    // Phase 0 exit gate: < 0.5 ms per active 15-body articulated character (at 240 Hz internal)
    expect(msPerFrame).toBeLessThan(0.5);
  });
});
