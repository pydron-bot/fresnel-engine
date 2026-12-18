/** DMS tuning registry (`src/physics/dmsTune.ts`, `DmsSupervisor.tune` / `.tunables`). */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  ARTICULATED_BODY as B,
  ARTICULATED_JOINT as J,
  ArticulatedHumanoid,
  DEFAULT_DMS_TUNE,
  DMS_TUNE_SPECS,
  DmsSupervisor,
} from '../src/kits/characters/index';

const DT = 1 / 60;

function standing(): { rig: ArticulatedHumanoid; dms: DmsSupervisor } {
  const rig = new ArticulatedHumanoid();
  rig.resetStanding(0, 0, 0, 0);
  const dms = new DmsSupervisor(rig);
  for (let f = 0; f < 30; f++) dms.step(DT);
  return { rig, dms };
}

describe('DMS tunables', () => {
  it('every built-in setting has a spec whose range contains its default', () => {
    for (const [group, fields] of Object.entries(DEFAULT_DMS_TUNE)) {
      for (const [field, value] of Object.entries(fields)) {
        const spec = (DMS_TUNE_SPECS as Record<string, Record<string, { min: number; max: number; description: string }>>)[group][field];
        expect(spec, `${group}.${field}`).toBeDefined();
        expect(value, `${group}.${field}`).toBeGreaterThanOrEqual(spec.min);
        expect(value, `${group}.${field}`).toBeLessThanOrEqual(spec.max);
        expect(spec.description.length).toBeGreaterThan(10);
      }
    }
  });

  it('registers the behavior settings plus balance, bullets, shot arms and blend times', () => {
    const { dms } = standing();
    const t = dms.tunables;
    for (const key of ['getUp.timeout', 'shot.torsoCurl', 'balance.stepTriggerDist', 'balance.assistMaxTorque', 'bullets.impulseScale', 'supervisor.motorBlend', 'blend.shot.in', 'blend.balance.in', 'blend.constraints.time']) {
      expect(t.has(key), key).toBe(true);
    }
    expect(t.keys().length).toBeGreaterThan(150);
    expect(t.groups()).toContain('getUp');
    for (const key of t.keys()) {
      const sp = t.spec(key);
      expect(t.get(key), key).toBeGreaterThanOrEqual(sp.min);
      expect(t.get(key), key).toBeLessThanOrEqual(sp.max);
    }
  });

  it('applies changes live, clamps to range, and resets', () => {
    const { rig, dms } = standing();
    const t = dms.tunables;
    // A deeper torso curl shows up in the spine target on the next step of a running shot reaction.
    dms.send('shot', { bodyIndex: B.CHEST, dir: new THREE.Vector3(0, 0, -1), impulse: 4, duration: 2 });
    dms.step(DT);
    const pitch = () => new THREE.Euler().setFromQuaternion(rig.motors[J.SPINE].targetQuat, 'YXZ').x;
    const before = pitch();
    expect(t.set('shot.torsoCurl', 0.9)).toBe(0.9);
    dms.step(DT);
    expect(pitch()).toBeGreaterThan(before + 0.3);

    expect(t.set('getUp.timeout', 999)).toBe(t.spec('getUp.timeout').max);
    expect(t.changed().sort()).toEqual(['getUp.timeout', 'shot.torsoCurl']);
    t.reset('shot');
    expect(dms.tune.shot.torsoCurl).toBe(DEFAULT_DMS_TUNE.shot.torsoCurl);
    t.reset();
    expect(t.changed()).toEqual([]);
    expect(dms.tune.getUp.timeout).toBe(DEFAULT_DMS_TUNE.getUp.timeout);
  });

  it('round-trips through JSON, reports unknown keys, and survives resetCharacterState', () => {
    const { dms } = standing();
    dms.tunables.set('bullets.impulseScale', 2);
    dms.tunables.set('balance.stepTriggerDist', 0.2);
    const json = dms.tunables.toJSON();
    expect(json).toEqual({ 'bullets.impulseScale': 2, 'balance.stepTriggerDist': 0.2 });

    // resetCharacterState restores message-set config (bullets) to defaults, then re-applies tuned values.
    dms.resetCharacterState();
    expect(dms.tunables.get('bullets.impulseScale')).toBe(2);

    const other = standing().dms;
    const r = other.tunables.load({ ...json, 'nope.missing': 1 });
    expect(r).toEqual({ applied: 2, unknown: ['nope.missing'] });
    expect(other.tunables.get('balance.stepTriggerDist')).toBe(0.2);
  });

  it('each character has its own settings', () => {
    const a = standing().dms;
    const b = standing().dms;
    a.tunables.set('catchFall.armTone', 0.1);
    expect(b.tune.catchFall.armTone).toBe(DEFAULT_DMS_TUNE.catchFall.armTone);
    expect(DEFAULT_DMS_TUNE.catchFall.armTone).toBe(0.58);
  });

  it('notifies listeners', () => {
    const { dms } = standing();
    const seen: string[] = [];
    const off = dms.tunables.onChange((c) => seen.push(`${c.key}=${c.value}`));
    dms.tunables.set('lean.easeIn', 0.5);
    off();
    dms.tunables.set('lean.easeIn', 0.6);
    expect(seen).toEqual(['lean.easeIn=0.5']);
  });
});
