import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  ARTICULATED_BODY,
  ARTICULATED_JOINT,
  ArticulatedHumanoid,
  buildHumanoidRig,
  dmsGroundHeightAt,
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
  it('builds a 21-body anthropometric skeleton (~75 kg) with finite inertias', () => {
    const rig = new ArticulatedHumanoid();
    expect(rig.bodies.length).toBe(ARTICULATED_BODY.COUNT);
    expect(rig.joints.length).toBe(ARTICULATED_JOINT.COUNT);
    expect(rig.motors.length).toBe(ARTICULATED_JOINT.COUNT);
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

    // 21-body / 20-joint articulated character at 240 Hz internal: < 0.35 ms isolated,
    // allow up to 0.85 ms wall-clock under parallel Vitest contention on shared CI runners.
    expect(msPerFrame).toBeLessThan(0.85);
  });
});

/** Private solver internals the regression tests below reach into. */
type RigInternals = {
  anchorStamp: Float64Array;
  groundAssist: { active: boolean };
  solveJointLimits(j: unknown, h: number): void;
  applyJointVelocityDamping(h: number): void;
  muscleCapScale(j: unknown, parentQuat: THREE.Quaternion, corr: THREE.Vector3, wRel: THREE.Vector3): number;
};
const internals = (rig: ArticulatedHumanoid) => rig as unknown as RigInternals;

/** Swing & twist angles of `qRel` about twist `axis` (exact decomposition qRel = qSwing * qTwist). */
function swingTwist(qRel: THREE.Quaternion, axis: THREE.Vector3): { swing: number; twist: number } {
  const q = qRel.clone();
  if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
  const dot = q.x * axis.x + q.y * axis.y + q.z * axis.z;
  const twist = 2 * Math.atan2(dot, q.w);
  const qTwist = new THREE.Quaternion().setFromAxisAngle(axis, twist);
  const qSwing = q.clone().multiply(qTwist.invert());
  return { swing: 2 * Math.acos(Math.min(1, Math.abs(qSwing.w))), twist };
}

function spinMomentum(rig: ArticulatedHumanoid): THREE.Vector3 {
  const L = new THREE.Vector3();
  for (const b of rig.bodies) {
    const qInv = b.quat.clone().invert();
    const w = b.angVel.clone().applyQuaternion(qInv);
    w.set(w.x * b.inertiaLocal.x, w.y * b.inertiaLocal.y, w.z * b.inertiaLocal.z).applyQuaternion(b.quat);
    L.add(w);
  }
  return L;
}

const feetMinY = (rig: ArticulatedHumanoid) =>
  Math.min(rig.bodies[ARTICULATED_BODY.FOOT_L].pos.y, rig.bodies[ARTICULATED_BODY.FOOT_R].pos.y);

describe('ArticulatedHumanoid — Phase 1 solver regressions', () => {
  // A long, thin platform yawed +45°: in Three.js its local +X runs along world (cos, 0, -sin) = (1, 0, -1)/√2.
  const plank: BoxCollider3D = { cx: 0, cy: 0.25, cz: 0, hx: 2.2, hy: 0.25, hz: 0.35, yaw: Math.PI / 4 };

  it('rotated box colliders follow the Three.js +yaw convention', () => {
    // Along the plank's long axis the character stands on it...
    const on = new ArticulatedHumanoid();
    on.resetStanding(1.2, 0.5, -1.2, 0);
    for (let i = 0; i < 60; i++) on.step(1 / 60, { boxes: [plank] });
    expect(feetMinY(on)).toBeGreaterThan(0.5);

    // ...while the mirrored point (where a -yaw box would be) is open floor.
    const off = new ArticulatedHumanoid();
    off.resetStanding(1.2, 0.5, 1.2, 0);
    for (let i = 0; i < 60; i++) off.step(1 / 60, { boxes: [plank] });
    expect(feetMinY(off)).toBeLessThan(0.2);
  });

  it('dmsGroundHeightAt samples yawed boxes in their rotated footprint', () => {
    const env = { boxes: [plank] };
    expect(dmsGroundHeightAt(env, 1.2, -1.2)).toBeCloseTo(0.5, 6);
    expect(dmsGroundHeightAt(env, 1.2, 1.2)).toBe(0);
    // An unrotated box still uses its plain footprint.
    expect(dmsGroundHeightAt({ boxes: [{ ...plank, yaw: 0 }] }, 2.0, 0.3)).toBeCloseTo(0.5, 6);
    // maxY still excludes tops overhead.
    expect(dmsGroundHeightAt(env, 1.2, -1.2, 0.3)).toBe(0);
  });

  it('swing-twist limit measures and corrects twist correctly at 90° swing', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    const jIdx = ARTICULATED_JOINT.SHOULDER_L;
    const j = rig.joints[jIdx];
    // Widen the cone past 90° so only the twist limit is in play.
    rig.setJointConstants(jIdx, { limitCompliance: 1e-6, swingMax: 1.8 });
    const a = rig.bodies[j.parent];
    const b = rig.bodies[j.child];
    a.kinematic = true;

    // qRel = swing(90° about local Z) * twist(1.3 rad about the twist axis): inside the cone, but past the
    // 1.1 rad twist limit. (The old estimate read ~0.99 rad here and left it uncorrected.)
    const swing = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
    const twist = new THREE.Quaternion().setFromAxisAngle(j.axis, 1.3);
    b.quat.copy(a.quat).multiply(swing).multiply(twist);

    for (let i = 0; i < 4; i++) internals(rig).solveJointLimits(j, 1 / 240);

    const qRel = a.quat.clone().invert().multiply(b.quat);
    const st = swingTwist(qRel, j.axis);
    expect(st.twist).toBeLessThan(j.maxAngle + 0.03);
    expect(st.twist).toBeGreaterThan(j.maxAngle - 0.1);
    // Correcting the twist about the child's own axis leaves the swing alone.
    expect(Math.abs(st.swing - Math.PI / 2)).toBeLessThan(0.03);
  });

  it('finite cylinders resolve a landing on their top cap upward, not radially', () => {
    const rig = new ArticulatedHumanoid();
    const pillar = { x: 0, z: 0, radius: 0.45, minY: 0, maxY: 0.6 };
    rig.resetStanding(0, 0.6, 0, 0);
    const foot = rig.bodies[ARTICULATED_BODY.FOOT_L].pos;
    for (let i = 0; i < 20; i++) rig.step(1 / 60, { cylinders: [pillar] });
    expect(feetMinY(rig)).toBeGreaterThan(0.5);
    expect(Math.hypot(foot.x, foot.z)).toBeLessThan(pillar.radius);
  });

  it('a probe exactly on a cylinder centerline is still pushed out', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    const foot = rig.bodies[ARTICULATED_BODY.FOOT_L];
    const [lx, ly, lz] = foot.probes[0];
    const probe = () => new THREE.Vector3(lx, ly, lz).applyQuaternion(foot.quat).add(foot.pos);
    // A pole thin enough that only this probe touches it, centred exactly on the probe; ground far below.
    const p0 = probe();
    const pole = { x: p0.x, z: p0.z, radius: 0.002 };
    (rig as unknown as { solveBodyContacts(...args: unknown[]): void }).solveBodyContacts(foot, () => -10, undefined, [pole], 0);
    const p1 = probe();
    expect(Math.hypot(p1.x - pole.x, p1.z - pole.z)).toBeGreaterThan(1e-3);
  });

  it('never moves kinematic bodies (impulses, pins, assist, self-collision, damping)', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    for (let i = 0; i < 10; i++) rig.step(1 / 60);
    const pelvis = rig.bodies[ARTICULATED_BODY.PELVIS];
    const chest = rig.bodies[ARTICULATED_BODY.CHEST];
    pelvis.kinematic = true;
    chest.kinematic = true;
    pelvis.vel.set(0, 0, 0);
    pelvis.angVel.set(0, 0, 0);
    chest.vel.set(0, 0, 0);
    chest.angVel.set(0, 0, 0);
    const snap = [pelvis, chest].map((b) => ({ pos: b.pos.clone(), quat: b.quat.clone() }));

    rig.applyImpulseAtBody(ARTICULATED_BODY.CHEST, new THREE.Vector3(40, 0, 0), chest.pos.clone().add(new THREE.Vector3(0, 0.2, 0)));
    rig.applyImpulseAtBody(ARTICULATED_BODY.PELVIS, new THREE.Vector3(0, 0, 40));
    rig.applyWholeBodyImpulse(new THREE.Vector3(1, 0, 0), 3);
    expect(chest.vel.lengthSq() + chest.angVel.lengthSq() + pelvis.vel.lengthSq()).toBe(0);

    rig.setPin(2, ARTICULATED_BODY.CHEST, new THREE.Vector3(), chest.pos.clone().add(new THREE.Vector3(0.5, 0, 0)), 5000, 1e-6, false);
    for (let i = 0; i < 30; i++) {
      rig.applyGroundedBalanceAssist(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.6), 1 / 60, 1600, 44, 1.5);
      rig.setGroundedHorizontalAssist(2, 2, 240, 65, 180);
      rig.step(1 / 60);
    }
    [pelvis, chest].forEach((b, i) => {
      expect(b.pos.distanceTo(snap[i].pos)).toBe(0);
      expect(b.quat.equals(snap[i].quat)).toBe(true);
      expect(b.vel.lengthSq() + b.angVel.lengthSq()).toBe(0);
    });
  });

  it('joint velocity damping conserves spin angular momentum', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0.4);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
    for (const b of rig.bodies) b.angVel.set(rnd() * 6, rnd() * 6, rnd() * 6);
    const before = spinMomentum(rig);
    // The head joint is the last one touching the neck and head, so their relative spin must drop.
    const relBefore = rig.bodies[ARTICULATED_BODY.HEAD].angVel.clone().sub(rig.bodies[ARTICULATED_BODY.NECK].angVel).length();
    internals(rig).applyJointVelocityDamping(1 / 240);
    const after = spinMomentum(rig);
    const relAfter = rig.bodies[ARTICULATED_BODY.HEAD].angVel.clone().sub(rig.bodies[ARTICULATED_BODY.NECK].angVel).length();
    expect(after.distanceTo(before)).toBeLessThan(1e-9 * Math.max(1, before.length()));
    // ...and still damps relative spin.
    expect(relAfter).toBeLessThan(relBefore);
  });

  it('resetStanding clears static-friction anchors, pending assist and submersion', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    const water = { level: 0.5 };
    for (let i = 0; i < 20; i++) rig.step(1 / 60, { water });
    expect(internals(rig).anchorStamp.some((v) => v > 0)).toBe(true);
    expect(rig.submersion).toBeGreaterThan(0);
    rig.applyGroundedBalanceAssist(new THREE.Quaternion(), 1 / 60);
    expect(internals(rig).groundAssist.active).toBe(true);

    rig.resetStanding(3, 0, 3, 1);
    expect(internals(rig).anchorStamp.every((v) => v === 0)).toBe(true);
    expect(internals(rig).groundAssist.active).toBe(false);
    expect(rig.submersion).toBe(0);
  });

  it('PD motor damping settles large joint step jumps without prolonged ringing', () => {
    const runHipStep = (dampingScale: number) => {
      const rig = new ArticulatedHumanoid(undefined, { dampingScale, muscleModel: false });
      rig.resetStanding(0, 0, 0, 0);
      rig.bodies[ARTICULATED_BODY.PELVIS].kinematic = true;
      const e = new THREE.Euler(0, 0, 0, 'YXZ');
      const drive = (hipPitch: number) => {
        for (let i = 0; i < ARTICULATED_JOINT.COUNT; i++) {
          const m = rig.motors[i];
          m.worldSpace = false;
          m.driveParentWorld = false;
          m.targetQuat.setFromEuler(e.set(i === ARTICULATED_JOINT.HIP_L ? hipPitch : 0, 0, 0, 'YXZ'));
          m.strength = 1.0;
          m.damping = 0.35;
        }
      };
      for (let f = 0; f < 30; f++) {
        drive(0);
        rig.step(1 / 60, { heightAt: () => 0 });
      }
      let peakEndKe = 0;
      for (let f = 0; f < 120; f++) {
        drive(-1.2);
        rig.step(1 / 60, { heightAt: () => 0 });
        if (f >= 105) {
          const ke = rig.bodies.reduce((s, b) => s + 0.5 * b.mass * b.vel.lengthSq(), 0);
          if (ke > peakEndKe) peakEndKe = ke;
        }
      }
      return peakEndKe;
    };

    const dampedKe = runHipStep(1.0);
    const undampedKe = runHipStep(0);
    // Undamped (pure P-spring) keeps ringing with > 1 J after 2 s; implicit PD motor damping settles near 0.
    expect(dampedKe).toBeLessThan(0.15);
    expect(dampedKe).toBeLessThan(undampedKe * 0.1);
  });

  it('PD motor damping stays bounded and quiet on light bodies during rapid target scrubbing', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    rig.bodies[ARTICULATED_BODY.PELVIS].kinematic = true;
    const e = new THREE.Euler(0, 0, 0, 'YXZ');
    let neckPeakAv = 0;
    let postReleaseKe = 0;
    for (let f = 0; f < 180; f++) {
      const shPitch = f < 30 ? -0.2 + 1.0 * Math.sin(f * (1 / 60) * 2.0 * 2 * Math.PI) : -0.2;
      for (let i = 0; i < ARTICULATED_JOINT.COUNT; i++) {
        const m = rig.motors[i];
        m.worldSpace = false;
        m.driveParentWorld = false;
        m.targetQuat.setFromEuler(e.set(i === ARTICULATED_JOINT.SHOULDER_L ? shPitch : 0, 0, 0, 'YXZ'));
        m.strength = 1.0;
        m.damping = 0.35;
      }
      rig.step(1 / 60, { heightAt: () => 0 });
      neckPeakAv = Math.max(neckPeakAv, rig.bodies[ARTICULATED_BODY.NECK].angVel.length());
      if (f >= 150) {
        postReleaseKe = Math.max(postReleaseKe, rig.bodies.reduce((s, b) => s + 0.5 * b.mass * b.vel.lengthSq(), 0));
      }
    }
    // Light bodies (neck) must not buzz against limits, and post-scrub ringing must die out quickly.
    expect(neckPeakAv).toBeLessThan(15);
    expect(postReleaseKe).toBeLessThan(0.6);
  });

  it('R2 muscle model: directional ankle asymmetry (plantarflexion > dorsiflexion)', () => {
    const rig = new ArticulatedHumanoid();
    const ankle = rig.joints[ARTICULATED_JOINT.ANKLE_L];
    const parentQ = new THREE.Quaternion();
    const wZero = new THREE.Vector3();
    const posCorr = new THREE.Vector3(0.5, 0, 0); // +X = plantarflexion
    const negCorr = new THREE.Vector3(-0.5, 0, 0); // -X = dorsiflexion
    const plantar = internals(rig).muscleCapScale(ankle, parentQ, posCorr, wZero);
    const dorsi = internals(rig).muscleCapScale(ankle, parentQ, negCorr, wZero);
    expect(plantar).toBeCloseTo(1.0, 5);
    expect(dorsi).toBeLessThan(0.35);
    expect(dorsi).toBeGreaterThan(0.2);

    // Disabled muscleModel returns 1.0 in both directions.
    rig.config.muscleModel = false;
    expect(internals(rig).muscleCapScale(ankle, parentQ, negCorr, wZero)).toBe(1);
  });

  it('R2 muscle model: Hill-type torque-velocity scaling (eccentric > isometric > concentric)', () => {
    const rig = new ArticulatedHumanoid();
    const spine = rig.joints[ARTICULATED_JOINT.SPINE];
    const parentQ = new THREE.Quaternion();
    // Use pure Z torque so directional X asymmetry is neutral (1.0).
    const corr = new THREE.Vector3(0, 0, 0.5);
    const iso = internals(rig).muscleCapScale(spine, parentQ, corr, new THREE.Vector3(0, 0, 0));
    const concentric = internals(rig).muscleCapScale(spine, parentQ, corr, new THREE.Vector3(0, 0, 10));
    const eccentric = internals(rig).muscleCapScale(spine, parentQ, corr, new THREE.Vector3(0, 0, -10));
    expect(iso).toBeCloseTo(1.0, 5);
    expect(concentric).toBeLessThan(0.75);
    expect(eccentric).toBeGreaterThan(1.2);
    expect(eccentric).toBeLessThanOrEqual(1.35 + 1e-6);
  });

  it('R2 muscle model: co-contraction increases joint stiffness against external load', () => {
    const runWith = (coContraction: number) => {
      const rig = new ArticulatedHumanoid();
      rig.resetStanding(0, 0, 0, 0);
      rig.bodies[ARTICULATED_BODY.CHEST].kinematic = true;
      rig.bodies[ARTICULATED_BODY.CLAVICLE_L].kinematic = true;
      for (const m of rig.motors) {
        m.strength = 0.1;
        m.damping = 0.25;
        m.coContraction = coContraction;
      }
      for (let f = 0; f < 30; f++) rig.step(1 / 60, { heightAt: () => -10 });
      const ua = rig.bodies[ARTICULATED_BODY.UPPER_ARM_L];
      const chest = rig.bodies[ARTICULATED_BODY.CHEST];
      return chest.quat.angleTo(ua.quat);
    };
    const relaxed = runWith(0);
    const braced = runWith(0.8);
    expect(braced).toBeLessThan(relaxed * 0.5);
  });

  it('R2 muscle model: asymmetric hip swing limits allow deep flexion and block hyperextension', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    const j = rig.joints[ARTICULATED_JOINT.HIP_L];
    const pelvis = rig.bodies[j.parent];
    const thigh = rig.bodies[j.child];
    pelvis.kinematic = true;

    // Flexion (-X, ~1.5 rad): allowed inside 2.10 rad limit.
    thigh.quat.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -1.5);
    for (let i = 0; i < 6; i++) internals(rig).solveJointLimits(j, 1 / 240);
    expect(pelvis.quat.angleTo(thigh.quat)).toBeGreaterThan(1.4);

    // Extension (+X, ~1.2 rad): clamped back near 0.35 rad (with soft tendon compliance lowered to verify the exact bound).
    rig.setJointConstants(ARTICULATED_JOINT.HIP_L, { limitCompliance: 1e-5 });
    thigh.quat.setFromAxisAngle(new THREE.Vector3(1, 0, 0), 1.2);
    for (let i = 0; i < 8; i++) internals(rig).solveJointLimits(j, 1 / 240);
    expect(pelvis.quat.angleTo(thigh.quat)).toBeLessThan(0.4);
  });

  it('R4 rig fidelity: hands pose handL/handR bones, toes register heel-off contact, clavicles shrug cleanly', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    rig.bodies[ARTICULATED_BODY.PELVIS].kinematic = true;
    rig.bodies[ARTICULATED_BODY.CHEST].kinematic = true;
    const e = new THREE.Euler(0, 0, 0, 'YXZ');

    for (let f = 0; f < 45; f++) {
      rig.motors[ARTICULATED_JOINT.WRIST_L].targetQuat.setFromEuler(e.set(0.7, 0, 0, 'YXZ'));
      rig.motors[ARTICULATED_JOINT.WRIST_L].strength = 0.9;
      rig.motors[ARTICULATED_JOINT.CLAVICLE_L].targetQuat.setFromEuler(e.set(0, 0, 0.25, 'YXZ'));
      rig.motors[ARTICULATED_JOINT.CLAVICLE_L].strength = 0.9;
      rig.step(1 / 60, { heightAt: () => -10 });
    }

    const humanRig = buildHumanoidRig(rig.dims);
    rig.poseHumanoidRig(humanRig.bones);
    expect(humanRig.bones.handL.quaternion.angleTo(new THREE.Quaternion())).toBeGreaterThan(0.25);
    expect(rig.bodies[ARTICULATED_BODY.CLAVICLE_L].quat.angleTo(rig.bodies[ARTICULATED_BODY.CHEST].quat)).toBeGreaterThan(0.1);

    rig.bodies[ARTICULATED_BODY.FOOT_L].inContact = false;
    rig.bodies[ARTICULATED_BODY.TOE_L].inContact = true;
    expect(rig.computeSensors().leftFootContact).toBe(true);
  });

  it('solvePairCollisions separates overlapping rigs bilaterally and fast-rejects distant rigs', () => {
    const a = new ArticulatedHumanoid();
    const b = new ArticulatedHumanoid();
    a.resetStanding(0, 0, 0, 0);
    b.resetStanding(5, 0, 0, 0);
    expect(ArticulatedHumanoid.solvePairCollisions(a, b)).toBe(0);

    b.resetStanding(0.15, 0, 0, 0);
    const beforeDist = b.bodies[ARTICULATED_BODY.PELVIS].pos.x - a.bodies[ARTICULATED_BODY.PELVIS].pos.x;
    const contacts = ArticulatedHumanoid.solvePairCollisions(a, b);
    const afterDist = b.bodies[ARTICULATED_BODY.PELVIS].pos.x - a.bodies[ARTICULATED_BODY.PELVIS].pos.x;
    expect(contacts).toBeGreaterThan(0);
    expect(afterDist).toBeGreaterThan(beforeDist);
    expect(Number.isFinite(afterDist)).toBe(true);
  });
});
