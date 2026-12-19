import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ARTICULATED_BODY, ArticulatedHumanoid } from '../src/physics/articulatedBody';
import { parseBvhClip } from '../src/physics/bvhRetarget';
import { bakeBvhDriverCycle, DmsBvhDriver } from '../src/physics/dmsBvhDriver';
import { DmsSupervisor } from '../src/physics/dmsSupervisor';

const rootDir = resolve(__dirname, '..');
const FLAT = { heightAt: () => 0 };
const B = ARTICULATED_BODY;

function loadCycle(file: string, name: string, startSec?: number, endSec?: number) {
  const clip = parseBvhClip(readFileSync(resolve(rootDir, file), 'utf8'), {
    facingYaw: 0,
    restHipsY: new ArticulatedHumanoid().dims.hipY,
  });
  return bakeBvhDriverCycle({ name, clip, startSec, endSec, loop: true });
}

describe('DmsBvhDriver (game-ready active-ragdoll BVH driver)', () => {
  it('walks smoothly for 10+ seconds with zero falls and tight pose tracking', () => {
    const walk = loadCycle('docs/dms/references/cmu/cmu-02_01-walk.bvh', 'walk', 0.3, 1.4);
    const rig = new ArticulatedHumanoid();
    const dms = new DmsSupervisor(rig);
    const driver = new DmsBvhDriver(walk);
    driver.resetRigToStart(rig, 0, 0, 0, 0, 0);

    const up = new THREE.Vector3();
    for (let f = 0; f < 600; f++) {
      driver.step(rig, dms, 1 / 60, 0, FLAT);
      const pel = rig.bodies[B.PELVIS];
      expect(Number.isFinite(pel.pos.y)).toBe(true);
      up.set(0, 1, 0).applyQuaternion(pel.quat);
      expect(up.y).toBeGreaterThan(0.75);
      expect(pel.pos.y).toBeGreaterThan(0.7);
    }
    expect(driver.state).toBe('tracking');
    expect(rig.bodies[B.PELVIS].pos.z).toBeGreaterThan(8.5);
    expect(driver.lastPoseRms).toBeLessThan(0.25); // < ~14 deg
  });

  it('cross-fades cleanly between walk and run clips', () => {
    const walk = loadCycle('docs/dms/references/cmu/cmu-02_01-walk.bvh', 'walk', 0.3, 1.4);
    const run = loadCycle('docs/dms/references/cmu/cmu-02_03-run.bvh', 'run');
    const rig = new ArticulatedHumanoid();
    const dms = new DmsSupervisor(rig);
    const driver = new DmsBvhDriver(walk);
    driver.resetRigToStart(rig, 0, 0, 0, 0, 0);

    for (let f = 0; f < 90; f++) driver.step(rig, dms, 1 / 60, 0, FLAT);
    driver.setClip(run, 0.3);
    for (let f = 0; f < 120; f++) driver.step(rig, dms, 1 / 60, 0, FLAT);
    expect(driver.activeCycle.name).toBe('run');
    expect(Number.isFinite(rig.bodies[B.PELVIS].pos.z)).toBe(true);
    expect(rig.bodies[B.PELVIS].pos.y).toBeGreaterThan(0.65);
  });

  it('stumbles on a light shove and recovers straight back into tracking', () => {
    const walk = loadCycle('docs/dms/references/cmu/cmu-02_01-walk.bvh', 'walk', 0.3, 1.4);
    const rig = new ArticulatedHumanoid();
    const dms = new DmsSupervisor(rig);
    const driver = new DmsBvhDriver(walk);
    driver.resetRigToStart(rig, 0, 0, 0, 0, 0);

    for (let f = 0; f < 60; f++) driver.step(rig, dms, 1 / 60, 0, FLAT);
    const res = driver.applyImpact(rig, dms, B.CHEST, new THREE.Vector3(22, 0, -8));
    expect(res).toBe('stumble');
    expect(driver.state).toBe('stumble');
    expect(driver.stumbleCount).toBe(1);

    for (let f = 0; f < 120; f++) driver.step(rig, dms, 1 / 60, 0, FLAT);
    expect(driver.state).toBe('tracking');
    expect(rig.bodies[B.PELVIS].pos.y).toBeGreaterThan(0.7);
  });

  it('hands off heavy knockdown to DmsSupervisor ragdoll, gets back up, and resumes walking', () => {
    const walk = loadCycle('docs/dms/references/cmu/cmu-02_01-walk.bvh', 'walk', 0.3, 1.4);
    const rig = new ArticulatedHumanoid();
    const dms = new DmsSupervisor(rig);
    const driver = new DmsBvhDriver(walk);
    driver.resetRigToStart(rig, 0, 0, 0, 0, 0);

    for (let f = 0; f < 60; f++) driver.step(rig, dms, 1 / 60, 0, FLAT);
    const res = driver.applyImpact(rig, dms, B.CHEST, new THREE.Vector3(0, 0, -55));
    expect(res).toBe('ragdoll');
    expect(driver.state).toBe('ragdoll');
    expect(driver.ragdollCount).toBe(1);

    // Run up to 14 s: must fall, recover via DmsSupervisor getUp, and auto-resume tracking!
    let sawLow = false;
    let resumedAt = -1;
    for (let f = 0; f < 840; f++) {
      driver.step(rig, dms, 1 / 60, 0, FLAT);
      if (rig.bodies[B.PELVIS].pos.y < 0.55) sawLow = true;
      if (resumedAt < 0 && driver.state === 'tracking' && f > 60) resumedAt = (f + 1) / 60;
    }
    expect(sawLow).toBe(true);
    expect(resumedAt).toBeGreaterThan(0);
    expect(driver.state).toBe('tracking');
    expect(rig.bodies[B.PELVIS].pos.y).toBeGreaterThan(0.72);
  });
});
