import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  ARTICULATED_BODY,
  ARTICULATED_JOINT,
  ArticulatedHumanoid,
  DmsSupervisor,
  MAX_THREATS,
  type ArticulatedEnvironment,
} from '../src/kits/characters/index';

const B = ARTICULATED_BODY;
const J = ARTICULATED_JOINT;
const DT = 1 / 60;
const FLAT: ArticulatedEnvironment = { heightAt: () => 0 };
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** A standing character facing +Z, settled for a second. */
function stand(): { rig: ArticulatedHumanoid; dms: DmsSupervisor } {
  const rig = new ArticulatedHumanoid();
  rig.resetStanding();
  const dms = new DmsSupervisor(rig);
  for (let i = 0; i < 60; i++) dms.step(DT, FLAT);
  return { rig, dms };
}

const coMax = (rig: ArticulatedHumanoid) =>
  Math.max(...[J.SPINE, J.CHEST, J.NECK, J.HEAD, J.HIP_L, J.KNEE_R, J.ANKLE_L].map((j) => rig.motors[j].coContraction));

interface Trace {
  tti: number[];
  level: number[];
  co: number[];
  shield: number[];
  hips: number[];
  handY: number[];
}

/** Send a threat once and run `seconds`, recording what the character does each step. */
function run(
  dms: DmsSupervisor,
  rig: ArticulatedHumanoid,
  msg: Parameters<DmsSupervisor['send']>[1] & object,
  seconds: number,
): Trace {
  const tr: Trace = { tti: [], level: [], co: [], shield: [], hips: [], handY: [] };
  dms.send('threat', msg as never);
  for (let i = 0; i < seconds * 60; i++) {
    dms.step(DT, FLAT);
    const a = dms.anticipation;
    tr.tti.push(a.tti);
    tr.level.push(a.level);
    tr.shield.push(a.shield);
    tr.co.push(coMax(rig));
    tr.hips.push(Math.hypot(dms.balance.hipsOffsetX, dms.balance.hipsOffsetZ));
    tr.handY.push(Math.max(rig.bodies[B.HAND_L].pos.y, rig.bodies[B.HAND_R].pos.y));
  }
  return tr;
}

const FRONT = { pos: V(0, 1.2, 6.5), vel: V(0, 0, -6), kind: 'projectile' as const };
const BEHIND = { pos: V(0, 1.2, -6.5), vel: V(0, 0, 6), kind: 'projectile' as const };

describe('anticipation: seen threats', () => {
  it('ramps bracing up smoothly as time-to-impact falls', () => {
    const { rig, dms } = stand();
    const handY0 = Math.max(rig.bodies[B.HAND_L].pos.y, rig.bodies[B.HAND_R].pos.y);
    const tr = run(dms, rig, FRONT, 1.05);
    // TTI is finite, falls monotonically and reaches ~0
    const finite = tr.tti.filter(Number.isFinite);
    expect(finite.length).toBeGreaterThan(30);
    for (let i = 1; i < finite.length; i++) expect(finite[i]).toBeLessThanOrEqual(finite[i - 1] + 1e-9);
    expect(finite[0]).toBeGreaterThan(0.8);
    expect(finite[finite.length - 1]).toBeLessThan(0.1);
    // intensity grows monotonically while the TTI falls, from ~0 to ~1, with no jumps
    const upTo = tr.level.indexOf(Math.max(...tr.level));
    for (let i = 1; i <= upTo; i++) {
      expect(tr.level[i]).toBeGreaterThanOrEqual(tr.level[i - 1] - 1e-9);
      expect(tr.level[i] - tr.level[i - 1]).toBeLessThan(0.1);
    }
    expect(tr.level[0]).toBeLessThan(0.1);
    expect(Math.max(...tr.level)).toBeGreaterThan(0.85);
    // co-contraction on torso / neck / legs follows it, and the lean / hips shift (away from +Z) is requested
    expect(tr.co[0]).toBeLessThan(0.1);
    expect(Math.max(...tr.co)).toBeGreaterThan(0.4);
    expect(Math.max(...tr.hips)).toBeGreaterThan(0.02);
    // the arms come up to shield the head only late (TTI < 0.45 s)
    const early = tr.shield[tr.tti.findIndex((t) => t < 0.9)];
    expect(early).toBe(0);
    expect(Math.max(...tr.shield)).toBeGreaterThan(0.8);
    expect(Math.max(...tr.handY)).toBeGreaterThan(handY0 + 0.25);
  });

  it('shields the head only for impact / projectile / vehicle, not for a blast', () => {
    const a = stand();
    const trProjectile = run(a.dms, a.rig, FRONT, 1.0);
    const b = stand();
    const trBlast = run(b.dms, b.rig, { ...FRONT, kind: 'blast' as const }, 1.0);
    expect(Math.max(...trProjectile.shield)).toBeGreaterThan(0.8);
    expect(Math.max(...trBlast.shield)).toBe(0);
    expect(Math.max(...trBlast.co)).toBeGreaterThan(0.4); // but it still braces
    for (const kind of ['impact', 'vehicle'] as const) {
      const c = stand();
      expect(Math.max(...run(c.dms, c.rig, { ...FRONT, kind }, 1.0).shield)).toBeGreaterThan(0.8);
    }
  });

  it('claims the arms only while guarding, and lets higher-priority arm owners keep theirs', () => {
    const { rig, dms } = stand();
    const tr = run(dms, rig, FRONT, 1.0);
    expect(Math.max(...tr.shield)).toBeGreaterThan(0.8);
    const { rig: rig2, dms: dms2 } = stand();
    dms2.send('pointArm', { right: V(2, 1.5, 4) });
    for (let i = 0; i < 20; i++) dms2.step(DT, FLAT);
    run(dms2, rig2, FRONT, 1.0);
    expect(dms2.isActive('pointArm')).toBe(true);
    for (const j of [J.SHOULDER_R, J.ELBOW_R]) expect(rig2.motors[j].strength).toBeGreaterThan(0);
  });
});

describe('anticipation: unseen threats', () => {
  it('an identical threat from behind produces no bracing at all', () => {
    const { rig, dms } = stand();
    const tr = run(dms, rig, BEHIND, 1.05);
    expect(Math.max(...tr.level)).toBe(0);
    expect(Math.max(...tr.shield)).toBe(0);
    expect(Math.max(...tr.co)).toBe(0);
    expect(Math.max(...tr.hips)).toBe(0);
    expect(tr.tti.every((t) => !Number.isFinite(t))).toBe(true); // nothing seen, nothing timed
  });

  it('`seen` overrides the hemisphere test in both directions', () => {
    const a = stand();
    expect(Math.max(...run(a.dms, a.rig, { ...BEHIND, seen: true }, 1.05).co)).toBeGreaterThan(0.4);
    const b = stand();
    expect(Math.max(...run(b.dms, b.rig, { ...FRONT, seen: false }, 1.05).co)).toBe(0);
  });

  it('a threat that comes into view (the character turns) starts bracing', () => {
    const { rig, dms } = stand();
    dms.send('threat', { ...BEHIND, pos: V(0, 1.2, -9), vel: V(0, 0, 3) });
    for (let i = 0; i < 30; i++) dms.step(DT, FLAT);
    expect(coMax(rig)).toBe(0);
    dms.send('threat', { ...BEHIND, seen: true, pos: V(0, 1.2, -2), vel: V(0, 0, 3) });
    for (let i = 0; i < 20; i++) dms.step(DT, FLAT);
    expect(coMax(rig)).toBeGreaterThan(0);
  });
});

describe('anticipation: ending cleanly', () => {
  const settled = (dms: DmsSupervisor, rig: ArticulatedHumanoid) => {
    expect(dms.isActive('anticipate')).toBe(false);
    expect(dms.anticipation.threatCount).toBe(0);
    expect(dms.anticipation.level).toBe(0);
    expect(dms.anticipation.shield).toBe(0);
    expect(coMax(rig)).toBe(0);
    for (const m of rig.motors) expect(m.coContraction).toBe(0);
  };

  it('stop ends it and releases the co-contraction', () => {
    const { rig, dms } = stand();
    dms.send('threat', FRONT);
    for (let i = 0; i < 40; i++) dms.step(DT, FLAT);
    expect(dms.isActive('anticipate')).toBe(true);
    expect(coMax(rig)).toBeGreaterThan(0);
    expect(dms.balance.crouchDepth).toBeGreaterThan(0.02);
    dms.send('threat', { stop: true });
    for (let i = 0; i < 90; i++) dms.step(DT, FLAT);
    expect(dms.balance.crouchDepth).toBe(0);
    settled(dms, rig);
  });

  it('a threat that passes by (misses) never braces and is forgotten', () => {
    const { rig, dms } = stand();
    const tr = run(dms, rig, { pos: V(4, 1.2, 6.5), vel: V(0, 0, -6), kind: 'vehicle' as const, seen: true }, 2.5);
    expect(Math.max(...tr.level)).toBe(0);
    expect(Math.max(...tr.co)).toBe(0);
    settled(dms, rig);
  });

  it('a hit lands, the brace relaxes and the behavior ends by itself', () => {
    const { rig, dms } = stand();
    const tr = run(dms, rig, FRONT, 3.5);
    expect(Math.max(...tr.co)).toBeGreaterThan(0.4);
    settled(dms, rig);
  });

  it('stopAll, a stopped id and a timeout all clear it; slots are reused', () => {
    const { rig, dms } = stand();
    dms.send('threat', FRONT);
    for (let i = 0; i < 40; i++) dms.step(DT, FLAT);
    dms.stopAll();
    settled(dms, rig);
    // distinct ids coexist up to MAX_THREATS; stopping one id leaves the others
    for (let k = 0; k < MAX_THREATS + 2; k++) {
      dms.send('threat', { id: `t${k}`, pos: V(0, 1.2, 12), vel: V(0, 0, -1), kind: 'impact' });
    }
    expect(dms.anticipation.threatCount).toBe(MAX_THREATS);
    dms.send('threat', { id: 't5', stop: true });
    expect(dms.anticipation.threatCount).toBe(MAX_THREATS - 1);
    dms.send('threat', { stop: true });
    expect(dms.anticipation.threatCount).toBe(0);
    // a static threat expires after ttl
    dms.send('threat', { pos: V(0, 1.2, 3), ttl: 0.5 });
    for (let i = 0; i < 60; i++) dms.step(DT, FLAT);
    settled(dms, rig);
  });

  it('a message without a position is rejected, and resetCharacterState clears everything', () => {
    const { rig, dms } = stand();
    expect(dms.send('threat', {})).toBe(false);
    dms.send('threat', FRONT);
    for (let i = 0; i < 40; i++) dms.step(DT, FLAT);
    dms.resetCharacterState();
    dms.step(DT, FLAT);
    settled(dms, rig);
  });

  it('a fallen character does not brace', () => {
    const { rig, dms } = stand();
    dms.send('catchFall');
    for (let i = 0; i < 90; i++) dms.step(DT, FLAT);
    dms.send('threat', { ...FRONT, pos: V(0, 0.4, 2) });
    for (let i = 0; i < 30; i++) dms.step(DT, FLAT);
    expect(dms.anticipation.level).toBe(0);
    expect(coMax(rig)).toBe(0);
  });
});

describe('anticipation: unused', () => {
  it('is inactive by default and leaves the character untouched', () => {
    const a = stand();
    const b = stand();
    b.dms.send('threat', { stop: true });
    for (let i = 0; i < 120; i++) {
      a.dms.step(DT, FLAT);
      b.dms.step(DT, FLAT);
    }
    expect(a.dms.isActive('anticipate')).toBe(false);
    for (let i = 0; i < a.rig.bodies.length; i++) {
      expect(b.rig.bodies[i].pos.distanceTo(a.rig.bodies[i].pos)).toBe(0);
    }
  });

  it('registers anticipation.* tunables for the live DMS Tuner and dms:optimize', () => {
    const { dms } = stand();
    expect(dms.tunables.keys()).toContain('anticipation.rampTime');
    expect(dms.tunables.keys()).toContain('anticipation.crouch');
    dms.tunables.set('anticipation.crouch', 0.16);
    expect(dms.anticipation.config.crouch).toBeCloseTo(0.16);
  });
});
