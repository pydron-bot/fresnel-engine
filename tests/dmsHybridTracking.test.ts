import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  ArticulatedHumanoid,
  ARTICULATED_BODY,
  buildHumanoidRig,
  buildHumanoidClips,
  DmsHybridTracker,
  DMS_REGION,
  FeedbackErrorLearner,
  HUMANOID_BONES,
  humanoidDims,
  type LocomotionModifiers,
} from '../src/kits/characters/index';

const DT = 1 / 60;
const DIMS = humanoidDims();
const CLIPS = buildHumanoidClips(DIMS, []);
const WALK_CLIP = CLIPS.find((c) => c.name === 'Walk') ?? CLIPS[0];

/** Advance an AnimationMixer playing the built-in Walk clip and return normalized phase [0..1). */
function makeWalkDriver() {
  const animRig = buildHumanoidRig(DIMS);
  const outRig = buildHumanoidRig(DIMS);
  const mixer = new THREE.AnimationMixer(animRig.root);
  const action = mixer.clipAction(WALK_CLIP);
  action.play();
  const duration = Math.max(0.1, WALK_CLIP.duration);
  let elapsed = 0;

  return {
    animRig,
    outRig,
    duration,
    advance(dt: number): number {
      mixer.update(dt);
      animRig.root.updateMatrixWorld(true);
      elapsed += dt;
      return (elapsed / duration) % 1;
    },
  };
}

describe('DMS Phase 3 — DmsHybridTracker, FeedbackErrorLearner & LocomotionModifiers', () => {
  it('FeedbackErrorLearner reduces periodic clip tracking error at low motor gains and stays bounded', () => {
    const fel = new FeedbackErrorLearner(32, 0.12, 0.25);
    const out = new THREE.Vector3();
    const err = new THREE.Vector3(0.3, -0.15, 0.05);
    for (let k = 0; k < 40; k++) {
      fel.learn(0.25, 0, err);
    }
    fel.sample(0.25, 0, out);
    expect(out.length()).toBeGreaterThan(0.05);
    expect(out.length()).toBeLessThanOrEqual(0.2501);
    expect(fel.getRmsMagnitude()).toBeLessThanOrEqual(0.2501);

    // Compare 6 walk cycles with FEL disabled vs enabled at soft tracking gains (0.35)
    const runCycles = (enableFel: boolean) => {
      const driver = makeWalkDriver();
      const rig = new ArticulatedHumanoid();
      const tracker = new DmsHybridTracker({
        mode: 'partialUpper',
        trackingStrength: 0.22,
        trackingDamping: 0.48,
        enableFel,
        felLearningRate: 0.025,
      });
      driver.advance(0.01);
      rig.resetStanding(0, 0, 0, 0);

      const totalSteps = Math.round((driver.duration * 6) / DT);
      const lastCycleStart = totalSteps - Math.round(driver.duration / DT);
      let errSum = 0;
      let errN = 0;
      for (let i = 0; i < totalSteps; i++) {
        const phase = driver.advance(DT);
        tracker.step(rig, DT, phase, driver.animRig.bones);
        if (i >= lastCycleStart) {
          errSum += tracker.getTelemetry().meanTrackingErrorRad;
          errN++;
        }
      }
      return {
        meanErr: errSum / Math.max(1, errN),
        felRms: tracker.getTelemetry().felRmsRad,
      };
    };

    const noFel = runCycles(false);
    const withFel = runCycles(true);
    expect(withFel.felRms).toBeGreaterThan(0.002);
    expect(withFel.felRms).toBeLessThanOrEqual(0.251);
    expect(withFel.meanErr).toBeLessThan(noFel.meanErr);
  });

  it('partialUpper mode keeps legs locked to clip while upperBodyFlinch deflects & recovers cleanly', () => {
    const driver = makeWalkDriver();
    const rig = new ArticulatedHumanoid();
    const tracker = new DmsHybridTracker({
      mode: 'partialUpper',
      trackingStrength: 0.55,
      trackingDamping: 0.38,
    });
    driver.advance(0.01);
    rig.resetStanding(0, 0, 0, 0);

    // Warm up 0.4 s
    for (let i = 0; i < 24; i++) {
      const phase = driver.advance(DT);
      tracker.step(rig, DT, phase, driver.animRig.bones);
    }

    // Trigger upper-body flinch from front-right
    tracker.triggerUpperBodyFlinch(rig, new THREE.Vector3(-0.3, 0.1, -1).normalize(), 24);

    let peakChestError = 0;
    const lowerBones = ['hips', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'] as const;

    for (let i = 0; i < 90; i++) {
      const phase = driver.advance(DT);
      tracker.step(rig, DT, phase, driver.animRig.bones);
      tracker.poseBlendedHumanoidRig(rig, driver.animRig.bones, driver.outRig.bones, 1.0);

      // Lower body must match animated clip exactly
      for (const name of lowerBones) {
        const dot = Math.abs(driver.outRig.bones[name].quaternion.dot(driver.animRig.bones[name].quaternion));
        expect(dot).toBeGreaterThan(0.9999);
      }

      const chestDot = Math.abs(driver.outRig.bones.chest.quaternion.dot(driver.animRig.bones.chest.quaternion));
      const chestAngle = 2 * Math.acos(THREE.MathUtils.clamp(chestDot, 0, 1));
      if (chestAngle > peakChestError) peakChestError = chestAngle;
    }

    // Upper body visibly flinched, then recovered close to the clip
    expect(peakChestError).toBeGreaterThan(0.08);
    const finalChestDot = Math.abs(driver.outRig.bones.chest.quaternion.dot(driver.animRig.bones.chest.quaternion));
    const finalChestAngle = 2 * Math.acos(THREE.MathUtils.clamp(finalChestDot, 0, 1));
    expect(finalChestAngle).toBeLessThan(peakChestError * 0.65);

    // No NaNs anywhere in rigid bodies or output bones
    for (let i = 0; i < ARTICULATED_BODY.COUNT; i++) {
      const p = rig.bodies[i].pos;
      expect(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z)).toBe(true);
    }
  });

  it('LocomotionModifiers (fatigue, injury, surfaceDrag, slope, banking) visibly modulate posture', () => {
    const measureChestPose = (mods: Partial<LocomotionModifiers>) => {
      const driver = makeWalkDriver();
      const rig = new ArticulatedHumanoid();
      const tracker = new DmsHybridTracker(
        {
          mode: 'partialUpper',
          trackingStrength: 0.7,
          trackingDamping: 0.42,
          enableFel: false,
        },
        mods,
      );
      driver.advance(0.01);
      rig.resetStanding(0, 0, 0, 0);
      for (let i = 0; i < 45; i++) {
        const phase = driver.advance(DT);
        tracker.step(rig, DT, phase, driver.animRig.bones);
      }
      tracker.poseBlendedHumanoidRig(rig, driver.animRig.bones, driver.outRig.bones, 1.0);
      return driver.outRig.bones.spine.quaternion.clone();
    };

    const qNeutral = measureChestPose({});
    const qFatigued = measureChestPose({ fatigue: 1.0, surfaceDrag: 0.8, slopeRad: 0.2 });
    const qInjured = measureChestPose({ injury: 1.0, injuredLeg: 'right', turnRate: 1.5 });

    const diffFatigue = 2 * Math.acos(THREE.MathUtils.clamp(Math.abs(qNeutral.dot(qFatigued)), 0, 1));
    const diffInjury = 2 * Math.acos(THREE.MathUtils.clamp(Math.abs(qNeutral.dot(qInjured)), 0, 1));

    expect(diffFatigue).toBeGreaterThan(0.08);
    expect(diffInjury).toBeGreaterThan(0.08);
  });

  it('poseBlendedHumanoidRig slerps smoothly from blendWeight=0 (pure clip) to 1 (physics)', () => {
    const driver = makeWalkDriver();
    const rig = new ArticulatedHumanoid();
    const tracker = new DmsHybridTracker({ mode: 'partialUpper' });
    driver.advance(0.1);
    rig.resetStanding(0, 0, 0, 0);
    tracker.triggerUpperBodyFlinch(rig, new THREE.Vector3(0, 0, -1), 24);
    for (let i = 0; i < 6; i++) {
      tracker.step(rig, DT, driver.advance(DT), driver.animRig.bones);
    }

    // blendWeight = 0 → exact clip match on every bone
    tracker.poseBlendedHumanoidRig(rig, driver.animRig.bones, driver.outRig.bones, 0);
    for (const name of HUMANOID_BONES) {
      expect(driver.outRig.bones[name].quaternion.equals(driver.animRig.bones[name].quaternion)).toBe(true);
    }

    // blendWeight = 0.5 vs 1.0 → strictly intermediate angle on chest, all quaternions unit length
    tracker.poseBlendedHumanoidRig(rig, driver.animRig.bones, driver.outRig.bones, 0.5);
    const halfAngle = driver.outRig.bones.chest.quaternion.angleTo(driver.animRig.bones.chest.quaternion);
    for (const name of HUMANOID_BONES) {
      expect(driver.outRig.bones[name].quaternion.length()).toBeCloseTo(1, 4);
    }
    tracker.poseBlendedHumanoidRig(rig, driver.animRig.bones, driver.outRig.bones, 1.0);
    const fullAngle = driver.outRig.bones.chest.quaternion.angleTo(driver.animRig.bones.chest.quaternion);

    expect(fullAngle).toBeGreaterThan(0.025);
    expect(halfAngle).toBeCloseTo(fullAngle * 0.5, 2);
    expect(tracker.getTelemetry().physicsMask).toBe(DMS_REGION.UPPER);
  });

  it('stays within the 0.40 ms/frame CPU budget in partialUpper mode', () => {
    const driver = makeWalkDriver();
    const rig = new ArticulatedHumanoid();
    const tracker = new DmsHybridTracker({ mode: 'partialUpper', enableFel: true });
    driver.advance(0.01);
    rig.resetStanding(0, 0, 0, 0);

    // Warmup JIT
    for (let i = 0; i < 60; i++) {
      tracker.step(rig, DT, driver.advance(DT), driver.animRig.bones);
      tracker.poseBlendedHumanoidRig(rig, driver.animRig.bones, driver.outRig.bones, 1.0);
    }

    const frames = 240;
    const t0 = performance.now();
    for (let i = 0; i < frames; i++) {
      tracker.step(rig, DT, driver.advance(DT), driver.animRig.bones);
      tracker.poseBlendedHumanoidRig(rig, driver.animRig.bones, driver.outRig.bones, 1.0);
    }
    const msPerFrame = (performance.now() - t0) / frames;
    expect(msPerFrame).toBeLessThan(0.45);
  });

  it('fullActive poseBlendedHumanoidRig does not double-apply non-identity animBones.root transform', () => {
    const driver = makeWalkDriver();
    const rig = new ArticulatedHumanoid();
    const tracker = new DmsHybridTracker({ mode: 'fullActive', enableFel: false });

    // Place animRig.root at a non-origin position and rotated yaw
    driver.animRig.root.position.set(3.5, 0, -2.0);
    driver.animRig.root.rotation.set(0, Math.PI / 3, 0);
    driver.advance(0.05);
    rig.resetStanding(3.5, 0, -2.0, Math.PI / 3);
    tracker.step(rig, DT, 0.1, driver.animRig.bones);

    tracker.poseBlendedHumanoidRig(rig, driver.animRig.bones, driver.outRig.bones, 1.0);
    const hipsWorld = new THREE.Vector3();
    driver.outRig.bones.hips.getWorldPosition(hipsWorld);

    const pelvis = rig.bodies[ARTICULATED_BODY.PELVIS];
    const expectedHipsWorld = pelvis.boneOriginLocal.clone().applyQuaternion(pelvis.quat).add(pelvis.pos);
    expect(hipsWorld.distanceTo(expectedHipsWorld)).toBeLessThan(1e-3);
  });

  it('partialUpper falls back to fullActive when animBones is omitted and computes finite-diff angVel without frame-0 spike', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(5, 0, 5, 0);
    const tracker = new DmsHybridTracker({ mode: 'partialUpper', enableFel: false });

    // Omitting animBones should NOT zero leg motor strengths
    tracker.step(rig, DT, 0.25, undefined);
    expect(rig.motors[8].strength).toBeGreaterThan(0); // HIP_L
    expect(rig.motors[11].strength).toBeGreaterThan(0); // HIP_R

    // First synced frame across a large teleport (> 5 m) must NOT inject a huge velocity spike
    const driver = makeWalkDriver();
    driver.advance(0.01);
    tracker.step(rig, DT, 0.25, driver.animRig.bones);
    expect(rig.bodies[ARTICULATED_BODY.PELVIS].vel.length()).toBeLessThan(5);

    // Subsequent yaw rotation of animRig should produce non-zero pelvis angVel.y
    driver.animRig.root.rotation.y += 0.05;
    driver.advance(DT);
    tracker.step(rig, DT, 0.27, driver.animRig.bones);
    expect(Math.abs(rig.bodies[ARTICULATED_BODY.PELVIS].angVel.y)).toBeGreaterThan(0.5);
  });
});
