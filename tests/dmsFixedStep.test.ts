/**
 * Fixed-step DMS supervisor (`DmsSupervisorConfig.fixedStep`): the same reaction plays out identically at any
 * frame rate, a hitch can't spiral, and renderers can interpolate between steps.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  ARTICULATED_BODY as B,
  ArticulatedHumanoid,
  DmsHybridTracker,
  DmsLearnedTracker,
  DmsSupervisor,
} from '../src/kits/characters/index';
import { buildHumanoidRig } from '../src/assets/humanoid/rig';

const FLAT = { heightAt: () => 0 };
const STEPS = 180; // 3 s at the default 1/60 s step

/** Knock a standing character over with a shot, run `STEPS` fixed steps with frame times from `nextDt`. */
function runShot(nextDt: (frame: number) => number, fixedStep?: number): { pelvis: THREE.Vector3; steps: number } {
  const rig = new ArticulatedHumanoid();
  rig.resetStanding(0, 0, 0, 0);
  const dms = new DmsSupervisor(rig, fixedStep === undefined ? {} : { fixedStep });
  dms.send('shot', { bodyIndex: B.CHEST, dir: new THREE.Vector3(0.3, 0.1, -1), impulse: 40, duration: 1 });
  let steps = 0;
  if (fixedStep === 0) {
    // Variable step: simulate 3 s of frame time.
    let t = 0;
    for (let f = 0; t < 3 - 1e-9; f++) {
      const dt = Math.min(nextDt(f), 3 - t);
      dms.step(dt, FLAT);
      t += dt;
      steps++;
    }
  } else {
    for (let f = 0; steps < STEPS; f++) steps += dms.step(nextDt(f), FLAT);
  }
  return { pelvis: rig.bodies[B.PELVIS].pos.clone(), steps };
}

describe('DMS fixed-step supervisor', () => {
  it('plays a reaction out identically at 30, 60, 144 fps and with a jittery frame time', () => {
    const at60 = runShot(() => 1 / 60);
    expect(at60.steps).toBe(STEPS);
    // Deterministic jitter between ~40 and ~110 fps.
    let seed = 7;
    const jitter = () => {
      seed = (seed * 16807) % 2147483647;
      return 1 / 110 + (seed / 2147483647) * (1 / 40 - 1 / 110);
    };
    for (const dt of [() => 1 / 30, () => 1 / 144, jitter]) {
      const r = runShot(dt);
      expect(r.steps).toBe(STEPS);
      // Same fixed steps in the same order: bit-identical, not just close.
      expect(r.pelvis.toArray()).toEqual(at60.pelvis.toArray());
    }
  });

  it('without a fixed step (fixedStep: 0) the outcome depends on the frame rate', () => {
    const at60 = runShot(() => 1 / 60, 0);
    const at30 = runShot(() => 1 / 30, 0);
    expect(at30.pelvis.distanceTo(at60.pelvis)).toBeGreaterThan(0.01);
  });

  it('runs at most maxStepsPerFrame steps after a hitch and drops the backlog', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    const dms = new DmsSupervisor(rig, { maxStepsPerFrame: 3 });
    expect(dms.step(0.5, FLAT)).toBe(3);
    // The backlog is gone: the next normal frame runs one step, not the 27 left over.
    expect(dms.step(1 / 60, FLAT)).toBeLessThanOrEqual(2);
    expect(dms.step(1 / 60, FLAT)).toBe(1);
  });

  it('interpolates the rendered pose between fixed steps', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    const dms = new DmsSupervisor(rig);
    for (let i = 0; i < 30; i++) dms.step(1 / 60, FLAT);
    rig.applyImpulseAtBody(B.CHEST, new THREE.Vector3(0, 0, 40));
    dms.step(1 / 60, FLAT); // one full step: the pelvis moves
    // A quarter frame: no step yet, a quarter of the way to the next one.
    expect(dms.step(1 / 240, FLAT)).toBe(0);
    expect(dms.interpolationAlpha).toBeCloseTo(0.25, 6);

    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const start = new THREE.Vector3();
    rig.getInterpolatedTransform(B.PELVIS, 0, start, quat);
    const end = rig.bodies[B.PELVIS].pos.clone();
    expect(start.distanceTo(end)).toBeGreaterThan(1e-4);
    rig.getInterpolatedTransform(B.PELVIS, 0.25, pos, quat);
    expect(pos.distanceTo(start.clone().lerp(end, 0.25))).toBeLessThan(1e-9);

    // poseHumanoidRig follows the same interpolated pelvis.
    const visual = buildHumanoidRig(rig.dims);
    rig.poseHumanoidRig(visual.bones, 1);
    const hipsNow = visual.bones.hips.position.clone();
    rig.poseHumanoidRig(visual.bones, 0);
    const hipsStart = visual.bones.hips.position.clone();
    rig.poseHumanoidRig(visual.bones, 0.25);
    expect(visual.bones.hips.position.distanceTo(hipsStart.clone().lerp(hipsNow, 0.25))).toBeLessThan(1e-3);

    // A teleport leaves nothing to interpolate from.
    rig.resetStanding(5, 0, 5, 0);
    rig.getInterpolatedTransform(B.PELVIS, 0, pos, quat);
    expect(pos.distanceTo(rig.bodies[B.PELVIS].pos)).toBeLessThan(1e-9);
  });

  it('the learned and hybrid trackers are frame-rate independent too', () => {
    const learned = (dt: number) => {
      const rig = new ArticulatedHumanoid();
      rig.resetStanding(0, 0, 0, 0);
      const t = new DmsLearnedTracker();
      t.start(rig, 'diveRoll', 0);
      let frames = 0;
      while (!t.step(rig, dt) && frames < 1000) frames++;
      for (let i = 0; i < 30; i++) rig.step(1 / 60);
      return rig.bodies[B.PELVIS].pos.toArray();
    };
    const l60 = learned(1 / 60);
    expect(learned(1 / 30)).toEqual(l60);
    expect(learned(1 / 144)).toEqual(l60);

    const hybrid = (dt: number) => {
      const rig = new ArticulatedHumanoid();
      rig.resetStanding(0, 0, 0, 0);
      const t = new DmsHybridTracker();
      let steps = 0;
      while (steps < 120) steps += t.step(rig, dt, 0.25);
      return rig.bodies[B.PELVIS].pos.toArray();
    };
    const h60 = hybrid(1 / 60);
    expect(hybrid(1 / 30)).toEqual(h60);
    expect(hybrid(1 / 144)).toEqual(h60);
  });
});
