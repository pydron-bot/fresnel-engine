/** Poses and recipes (`src/physics/dmsRecipe.ts`): reactions as data. */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  ARTICULATED_BODY as B,
  ARTICULATED_JOINT as J,
  ArticulatedHumanoid,
  BUILTIN_DMS_POSES,
  BUILTIN_DMS_RECIPES,
  captureDmsPose,
  DmsSupervisor,
  driveDmsPose,
  mirrorDmsPose,
  validateDmsRecipe,
  type DmsPose,
  type DmsRecipe,
} from '../src/kits/characters/index';

const DT = 1 / 60;

function standing() {
  const rig = new ArticulatedHumanoid();
  rig.resetStanding(0, 0, 0, 0);
  const dms = new DmsSupervisor(rig);
  for (let f = 0; f < 30; f++) dms.step(DT);
  return { rig, dms };
}

const shoulderPitch = (rig: ArticulatedHumanoid, side: 'L' | 'R') => {
  const j = rig.joints[side === 'L' ? J.SHOULDER_L : J.SHOULDER_R];
  const q = rig.bodies[j.parent].quat.clone().invert().multiply(rig.bodies[j.child].quat);
  return new THREE.Euler().setFromQuaternion(q, 'YXZ').x;
};

describe('DMS poses', () => {
  it('drives the rig into a pose and captures it back', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    const pelvis = rig.bodies[B.PELVIS];
    const guard = BUILTIN_DMS_POSES.find((p) => p.name === 'guard')!;
    for (let f = 0; f < 120; f++) {
      pelvis.kinematic = true; // hold the body up so only the pose acts
      driveDmsPose(rig, guard, 1);
      rig.step(DT);
    }
    const cap = captureDmsPose(rig, 'captured');
    expect(Object.keys(cap.joints)).toHaveLength(J.COUNT);
    expect(cap.joints.ELBOW_L![0]).toBeLessThan(-1.2); // bent toward −1.9
    expect(cap.joints.SHOULDER_R![0]).toBeLessThan(-0.6); // raised toward −1.2
  });

  it('mirrors left and right', () => {
    const p: DmsPose = { name: 'p', joints: { SHOULDER_L: [-1, 0.2, 0.5], SPINE: [0.3, 0.1, 0.05] } };
    const m = mirrorDmsPose(p);
    expect(m.joints.SHOULDER_R).toEqual([-1, -0.2, -0.5]);
    expect(m.joints.SHOULDER_L).toBeUndefined();
    expect(m.joints.SPINE).toEqual([0.3, -0.1, -0.05]);
    expect(mirrorDmsPose(m).joints).toEqual(p.joints);
    const fl = BUILTIN_DMS_POSES.find((x) => x.name === 'flinchLeft')!;
    expect(mirrorDmsPose(BUILTIN_DMS_POSES.find((x) => x.name === 'flinchRight')!).joints).toEqual(fl.joints);
  });
});

describe('DMS recipes', () => {
  it('validates and refuses a recipe with unknown poses', () => {
    const bad: DmsRecipe = { name: 'bad', region: 'upper', phases: [{ pose: 'nope', duration: 0.5 }] };
    expect(validateDmsRecipe(bad)).toEqual(['phase 1: unknown pose "nope"']);
    for (const r of BUILTIN_DMS_RECIPES) expect(validateDmsRecipe(r)).toEqual([]);
    const { dms } = standing();
    expect(dms.send('playRecipe', { recipe: bad })).toBe(false);
    expect(dms.lastRecipeProblems).toHaveLength(1);
    expect(dms.isActive('recipe')).toBe(false);
  });

  it('plays phases in order over balance and ends', () => {
    const { rig, dms } = standing();
    const custom: DmsPose = { name: 'bothUp', joints: { SHOULDER_L: [-1.5, 0, 0.1], SHOULDER_R: [-1.5, 0, -0.1] } };
    const recipe: DmsRecipe = {
      name: 'raise and drop',
      region: 'arms',
      phases: [
        { pose: 'bothUp', duration: 0.8, tone: 1, blend: 0.2 },
        { pose: 'rest', duration: 0.6, tone: 0.6, blend: 0.3 },
      ],
    };
    expect(dms.send('playRecipe', { recipe, poses: [custom] })).toBe(true);
    const phases: number[] = [];
    let raised = 0;
    for (let f = 0; f < 120; f++) {
      dms.step(DT);
      const p = dms.recipeProgress;
      if (p) phases.push(p.phase);
      if (p?.phase === 0) raised = Math.min(raised, shoulderPitch(rig, 'L'));
    }
    expect(phases[0]).toBe(0);
    expect(phases).toContain(1);
    expect(raised).toBeLessThan(-0.8); // the arm went up
    expect(dms.isActive('recipe')).toBe(false);
    expect(dms.isActive('balance')).toBe(true); // legs stayed with balance
    const ev = dms.events.all();
    expect(ev.some((e) => e.kind === 'start' && e.behavior === 'recipe' && e.reason === 'recipe "raise and drop"')).toBe(true);
    expect(ev.some((e) => e.kind === 'end' && e.behavior === 'recipe' && e.reason.includes('finished'))).toBe(true);
  });

  it('applies the start impulse in the character frame and waits for "settled"', () => {
    const { rig, dms } = standing();
    const z0 = rig.bodies[B.PELVIS].pos.z;
    const stagger = BUILTIN_DMS_RECIPES.find((r) => r.name === 'stagger back')!;
    dms.send('playRecipe', { recipe: stagger });
    let minZ = z0;
    let sawSettlePhase = false;
    for (let f = 0; f < 240; f++) {
      dms.step(DT);
      minZ = Math.min(minZ, rig.bodies[B.PELVIS].pos.z);
      if (dms.recipeProgress?.phase === 1) sawSettlePhase = true;
    }
    expect(minZ).toBeLessThan(z0 - 0.05); // pushed backward (−z for a character facing +z)
    expect(sawSettlePhase).toBe(true);
    expect(dms.isActive('recipe')).toBe(false);
  });

  it('stopRecipe ends it', () => {
    const { dms } = standing();
    dms.send('playRecipe', { recipe: BUILTIN_DMS_RECIPES[0] });
    dms.step(DT);
    expect(dms.isActive('recipe')).toBe(true);
    dms.send('stopRecipe');
    expect(dms.isActive('recipe')).toBe(false);
  });

  it('driveDmsPose accepts an optional clamped damping override', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    const pose: DmsPose = { name: 'one', joints: { SHOULDER_L: [-0.8, 0, 0] } };
    driveDmsPose(rig, pose, 0.9);
    expect(rig.motors[J.SHOULDER_L].damping).toBeCloseTo(0.35, 6);
    driveDmsPose(rig, pose, 0.9, undefined, 0.7);
    expect(rig.motors[J.SHOULDER_L].damping).toBeCloseTo(0.7, 6);
    driveDmsPose(rig, pose, 0.9, undefined, 2.5);
    expect(rig.motors[J.SHOULDER_L].damping).toBe(1);
    driveDmsPose(rig, pose, 0.9, undefined, -0.5);
    expect(rig.motors[J.SHOULDER_L].damping).toBe(0);
  });
});
