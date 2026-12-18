import { describe, expect, it } from 'vitest';
import { ARTICULATED_JOINT, ArticulatedHumanoid } from '../src/physics/articulatedBody';
import {
  CONDITION_JOINT_REGION,
  CONDITION_REGIONS,
  DmsCondition,
  type ConditionRegion,
} from '../src/physics/dmsCondition';
import { DEFAULT_LOCOMOTION_MODIFIERS, DmsHybridTracker } from '../src/physics/dmsHybridTracking';
import { DmsSupervisor } from '../src/physics/dmsSupervisor';

const NJ = ARTICULATED_JOINT.COUNT;
const fakeRig = (loads: Record<number, number> = {}) => {
  const motorLoad = new Float32Array(NJ);
  for (const [j, v] of Object.entries(loads)) motorLoad[+j] = v;
  return { motorLoad };
};
const J = ARTICULATED_JOINT;

describe('DmsCondition', () => {
  it('starts intact and fresh', () => {
    const c = new DmsCondition();
    expect(CONDITION_REGIONS).toHaveLength(6);
    expect(c.pristine).toBe(true);
    for (const r of CONDITION_REGIONS) {
      expect(c.healthOf(r)).toBe(1);
      expect(c.fatigueOf(r)).toBe(0);
    }
    for (let j = 0; j < NJ; j++) expect(c.torqueScaleForJoint(j)).toBe(1);
  });

  it('damage lowers one region only and persists through stepping, rest and many frames', () => {
    const c = new DmsCondition();
    c.applyDamage('leftLeg', 0.4);
    expect(c.healthOf('leftLeg')).toBeCloseTo(0.6);
    expect(c.healthOf('rightLeg')).toBe(1);
    const rig = fakeRig();
    for (let i = 0; i < 6000; i++) c.step(rig, 1 / 60); // 100 s of rest
    expect(c.healthOf('leftLeg')).toBeCloseTo(0.6);
    c.applyDamage('leftLeg', 5);
    expect(c.healthOf('leftLeg')).toBe(0); // clamped
    c.applyDamage('leftLeg', -1);
    c.applyDamage('torso', NaN);
    expect(c.healthOf('leftLeg')).toBe(0);
    expect(c.healthOf('torso')).toBe(1);
    c.heal(0.5, 'leftLeg');
    expect(c.healthOf('leftLeg')).toBeCloseTo(0.5);
    c.reset();
    expect(c.pristine).toBe(true);
  });

  it('accumulates fatigue under saturated motorLoad and not below the threshold', () => {
    const c = new DmsCondition();
    const hot = fakeRig({ [J.KNEE_L]: 1, [J.KNEE_R]: 0.69 });
    for (let i = 0; i < 600; i++) c.step(hot, 1 / 60);
    expect(c.fatigueOf('leftLeg')).toBeCloseTo(0.5, 2); // 10 s at 0.05/s
    expect(c.fatigueOf('rightLeg')).toBe(0); // 0.69 is under the 0.7 threshold
    expect(c.fatigueOf('torso')).toBe(0);
    // partial saturation tires proportionally less
    const d = new DmsCondition();
    const half = fakeRig({ [J.ELBOW_R]: 0.85 });
    for (let i = 0; i < 600; i++) d.step(half, 1 / 60);
    expect(d.fatigueOf('rightArm')).toBeCloseTo(0.25, 2);
    // clamps at 1
    for (let i = 0; i < 60 * 60; i++) c.step(hot, 1 / 60);
    expect(c.fatigueOf('leftLeg')).toBe(1);
  });

  it('recovers gradually at rest, and only when the whole region is below the threshold', () => {
    const c = new DmsCondition();
    c.applyFatigue('leftLeg', 0.6);
    // one hot joint (hip) keeps the region from recovering; the other joints being calm is not enough
    const mixed = fakeRig({ [J.HIP_L]: 0.75, [J.KNEE_L]: 0.1 });
    const before = c.fatigueOf('leftLeg');
    c.step(mixed, 1);
    expect(c.fatigueOf('leftLeg')).toBeGreaterThan(before);
    const rest = fakeRig();
    const start = c.fatigueOf('leftLeg');
    for (let i = 0; i < 600; i++) c.step(rest, 1 / 60);
    expect(c.fatigueOf('leftLeg')).toBeCloseTo(start - 0.2, 2); // 10 s at 0.02/s
    expect(c.fatigueOf('leftLeg')).toBeGreaterThan(0);
    for (let i = 0; i < 60 * 120; i++) c.step(rest, 1 / 60);
    expect(c.fatigueOf('leftLeg')).toBe(0);
  });

  it('assigns every one of the 20 joints to a region and scales torque per joint', () => {
    expect(CONDITION_JOINT_REGION).toHaveLength(20);
    const expected: Record<string, ConditionRegion> = {
      SPINE: 'torso', CHEST: 'torso', NECK: 'head', HEAD: 'head',
      SHOULDER_L: 'leftArm', ELBOW_L: 'leftArm', WRIST_L: 'leftArm', CLAVICLE_L: 'leftArm',
      SHOULDER_R: 'rightArm', ELBOW_R: 'rightArm', WRIST_R: 'rightArm', CLAVICLE_R: 'rightArm',
      HIP_L: 'leftLeg', KNEE_L: 'leftLeg', ANKLE_L: 'leftLeg', TOE_L: 'leftLeg',
      HIP_R: 'rightLeg', KNEE_R: 'rightLeg', ANKLE_R: 'rightLeg', TOE_R: 'rightLeg',
    };
    expect(Object.keys(expected)).toHaveLength(20);
    for (const [name, region] of Object.entries(expected)) {
      const j = (ARTICULATED_JOINT as Record<string, number>)[name];
      expect(CONDITION_JOINT_REGION[j], name).toBe(region);
      // damaging only that joint's region changes exactly the joints of that region
      const c = new DmsCondition();
      c.applyDamage(region, 0.5);
      for (let k = 0; k < NJ; k++) {
        if (CONDITION_JOINT_REGION[k] === region) expect(c.torqueScaleForJoint(k), `${name}/${k}`).toBeCloseTo(0.625); // 0.25 + 0.75·0.5
        else expect(c.torqueScaleForJoint(k)).toBe(1);
      }
    }
  });

  it('combines health and fatigue into a multiplier bounded to [0.25, 1]', () => {
    const c = new DmsCondition();
    c.applyFatigue('torso', 1);
    expect(c.torqueScaleForJoint(J.SPINE)).toBeCloseTo(0.6); // 1 · (1 − 0.4)
    c.applyDamage('torso', 0.5);
    expect(c.torqueScaleForJoint(J.CHEST)).toBeCloseTo(0.625 * 0.6);
    c.applyDamage('torso', 1);
    expect(c.torqueScaleForJoint(J.CHEST)).toBe(0.25);
    expect(c.torqueScaleForJoint(99)).toBe(1);
    // monotone: more damage never raises torque
    let prev = 2;
    for (let d = 0; d <= 1.0001; d += 0.1) {
      const x = new DmsCondition();
      x.applyDamage('head', d);
      const s = x.torqueScaleForJoint(J.HEAD);
      expect(s).toBeLessThanOrEqual(prev);
      expect(s).toBeGreaterThanOrEqual(0.25);
      prev = s;
    }
  });

  it('maps leg damage and overall fatigue onto LocomotionModifiers', () => {
    const c = new DmsCondition();
    expect(c.toLocomotionModifiers()).toEqual({ injury: 0, injuredLeg: 'right', fatigue: 0 });
    c.applyDamage('leftLeg', 0.3);
    let m = c.toLocomotionModifiers();
    expect(m.injury).toBeCloseTo(0.3);
    expect(m.injuredLeg).toBe('left');
    c.applyDamage('rightLeg', 0.6);
    m = c.toLocomotionModifiers();
    expect(m.injury).toBeCloseTo(0.6);
    expect(m.injuredLeg).toBe('right');
    c.applyDamage('leftArm', 1); // arm damage is not a limp
    expect(c.toLocomotionModifiers().injury).toBeCloseTo(0.6);
    for (const r of CONDITION_REGIONS) c.applyFatigue(r, 1);
    expect(c.toLocomotionModifiers().fatigue).toBeCloseTo(1);
    const c2 = new DmsCondition();
    c2.applyFatigue('leftLeg', 1);
    c2.applyFatigue('rightLeg', 1);
    expect(c2.toLocomotionModifiers().fatigue).toBeCloseTo(0.4);
    // writes into a LocomotionModifiers object without touching its other fields
    const target = { ...DEFAULT_LOCOMOTION_MODIFIERS, surfaceDrag: 0.5 };
    c.toLocomotionModifiers(target);
    expect(target.surfaceDrag).toBe(0.5);
    expect(target.injury).toBeCloseTo(0.6);
  });

  it('round-trips through JSON', () => {
    const c = new DmsCondition();
    c.applyDamage('head', 0.2);
    c.applyFatigue('rightArm', 0.7);
    const d = new DmsCondition();
    d.load(JSON.parse(JSON.stringify(c.toJSON())));
    expect(d.healthOf('head')).toBeCloseTo(0.8);
    expect(d.fatigueOf('rightArm')).toBeCloseTo(0.7);
  });
});

describe('DmsSupervisor condition wiring', () => {
  it('weakens damaged joints: motor strength drops for the hurt leg only, and resetCharacterState heals', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding();
    const dms = new DmsSupervisor(rig);
    const flat = { heightAt: () => 0 };
    for (let i = 0; i < 30; i++) dms.step(1 / 60, flat);
    const base = rig.motors[J.KNEE_L].strength;
    dms.condition.applyDamage('leftLeg', 1);
    dms.step(1 / 60, flat);
    // strength is rewritten by behaviors each step then scaled; a dead leg is clearly weaker than a healthy one
    expect(rig.motors[J.KNEE_L].strength).toBeLessThan(rig.motors[J.KNEE_R].strength * 0.6 + 1e-9);
    expect(base).toBeGreaterThan(0);
    dms.resetCharacterState();
    expect(dms.condition.pristine).toBe(true);
  });

  it('shot messages with optional damage apply persistent damage to the struck body region', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding();
    const dms = new DmsSupervisor(rig);
    dms.send('shot', {
      bodyIndex: 10, // SHIN_L -> leftLeg
      dir: new (rig.bodies[0].pos.constructor as typeof import('three').Vector3)(0, 0, -1),
      impulse: 15,
      damage: 0.55,
    });
    expect(dms.condition.healthOf('leftLeg')).toBeCloseTo(0.45);
    expect(dms.condition.healthOf('rightLeg')).toBe(1);
    expect(dms.condition.toLocomotionModifiers().injuredLeg).toBe('left');
    expect(dms.condition.toLocomotionModifiers().injury).toBeCloseTo(0.55);

    // Hybrid tracker syncCondition copies injury/fatigue without touching surfaceDrag
    const hybrid = new DmsHybridTracker();
    hybrid.modifiers.surfaceDrag = 0.6;
    hybrid.syncCondition(dms.condition);
    expect(hybrid.modifiers.injury).toBeCloseTo(0.55);
    expect(hybrid.modifiers.injuredLeg).toBe('left');
    expect(hybrid.modifiers.surfaceDrag).toBe(0.6);
  });

  it('biases knee flexion on an injured leg while standing', () => {
    const rig = new ArticulatedHumanoid();
    rig.resetStanding();
    const dms = new DmsSupervisor(rig);
    const flat = { heightAt: () => 0 };
    dms.condition.applyDamage('leftLeg', 0.9);
    for (let i = 0; i < 15; i++) dms.step(1 / 60, flat);
    // Injured left knee target should have more flexion than healthy right knee
    expect(rig.motors[J.KNEE_L].targetQuat.x).toBeGreaterThan(rig.motors[J.KNEE_R].targetQuat.x + 0.04);
  });
});
