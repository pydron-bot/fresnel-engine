/**
 * Transition invariants for the DMS supervisor: every ordered pair of behavior-starting messages, sent from
 * quiet standing a few frames apart, must leave the supervisor in a consistent state on every frame.
 *
 *  - exactly one base behavior (balance, a falling reaction, getUp, fallOverWall, carried, underwater,
 *    electrocute, writhe) runs after each step;
 *  - balance modifiers (teeter, balancerCollisionsReaction) only run while balance does;
 *  - a supervisor pin slot is only held while the behavior / restraint that owns it is active;
 *  - no motor keeps a world-space target unless balance (the only world-space writer) is running;
 *  - the rig stays finite.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  ARTICULATED_BODY,
  ArticulatedHumanoid,
  DmsSupervisor,
  BUILTIN_DMS_RECIPES,
  DMS_BEHAVIOR_RULES,
  type ArticulatedEnvironment,
  type DmsBehaviorName,
} from '../src/kits/characters/index';

const B = ARTICULATED_BODY;
const DT = 1 / 60;

/** A waist-high wall in front (the rig faces +Z): something to grab and to tip over. */
const ENV: ArticulatedEnvironment = {
  boxes: [{ cx: 0, cy: 0.5, cz: 0.62, hx: 1.2, hy: 0.5, hz: 0.1 }],
};
const WATER = { level: 1.4, density: 1000 };

type Msg = { label: string; send: (dms: DmsSupervisor) => void };

const MESSAGES: Msg[] = [
  { label: 'shot', send: (d) => d.send('shot', { bodyIndex: B.CHEST, dir: new THREE.Vector3(0, 0, -1), impulse: 30 }) },
  { label: 'shotLeg', send: (d) => d.send('shot', { bodyIndex: B.THIGH_L, dir: new THREE.Vector3(0.3, 0, -1), impulse: 25 }) },
  { label: 'grab', send: (d) => d.send('grab', { targetPoint: new THREE.Vector3(0, 1.0, 0.55) }, ENV) },
  { label: 'electrocute', send: (d) => d.send('electrocute', { duration: 0.6 }) },
  { label: 'writhe', send: (d) => d.send('writhe', { duration: 0.6 }) },
  { label: 'onFire', send: (d) => d.send('onFire', { duration: 0.6 }) },
  { label: 'catchFall', send: (d) => d.send('catchFall') },
  { label: 'getUp', send: (d) => d.send('getUp') },
  { label: 'smartFall', send: (d) => d.send('smartFall') },
  { label: 'bodyRollUp', send: (d) => d.send('bodyRollUp', { duration: 0.6 }) },
  { label: 'bodyRelax', send: (d) => d.send('bodyRelax', { duration: 0.6 }) },
  { label: 'fallOverWall', send: (d) => d.send('fallOverWall') },
  { label: 'carried', send: (d) => d.send('carried', { pelvis: new THREE.Vector3(0, 1.3, -0.4), duration: 0.6 }) },
  { label: 'underwater', send: (d) => d.send('setCharacterUnderwater', { underwater: true, water: WATER }) },
  { label: 'pointArm', send: (d) => d.send('pointArm', { right: new THREE.Vector3(2, 1.5, 2), duration: 0.6 }) },
  { label: 'headLook', send: (d) => d.send('headLook', { target: new THREE.Vector3(-2, 1.6, 2), duration: 0.6 }) },
  {
    label: 'pointGun',
    send: (d) => {
      d.send('registerWeapon', { id: 'pistol', mass: 1, recoil: 2 });
      d.send('setWeaponMode', { mode: 'pistol', weaponId: 'pistol' });
      d.send('pointGun', { target: new THREE.Vector3(0, 1.5, 4), duration: 0.6 });
    },
  },
  { label: 'lean', send: (d) => d.send('leanInDirection', { dir: new THREE.Vector3(1, 0, 0), duration: 0.6 }) },
  { label: 'windmill', send: (d) => d.send('armsWindmillAdaptive', { duration: 0.6 }) },
  { label: 'lowHealth', send: (d) => d.send('setCharacterHealth', { health: 0.2 }) },
  { label: 'shotRelax', send: (d) => d.send('shotRelax', { relaxPeriodUpper: 0.5, relaxPeriodLower: 0.4 }) },
  { label: 'handcuffs', send: (d) => d.send('configureConstraints', { handCuffs: true, handCuffsBehindBack: true }) },
  { label: 'recipe', send: (d) => d.send('playRecipe', { recipe: BUILTIN_DMS_RECIPES[1] }) },
  { label: 'balance', send: (d) => d.send('balance') },
  { label: 'stopAll', send: (d) => d.send('stopAll') },
];

const BASES = (Object.keys(DMS_BEHAVIOR_RULES) as DmsBehaviorName[]).filter((n) => DMS_BEHAVIOR_RULES[n].role === 'base');
const NEEDS_BALANCE = (Object.keys(DMS_BEHAVIOR_RULES) as DmsBehaviorName[]).filter(
  (n) => DMS_BEHAVIOR_RULES[n].role === 'balanceModifier',
);

/** First broken invariant this frame, or null. */
function violation(dms: DmsSupervisor, rig: ArticulatedHumanoid): string | null {
  const active = dms.getTelemetry().activeBehaviors;
  const bases = active.filter((n) => BASES.includes(n));
  if (bases.length !== 1) return `expected one base behavior, got [${bases.join(', ')}] (active: ${active.join(', ')})`;
  for (const n of NEEDS_BALANCE) {
    if (active.includes(n) && !active.includes('balance')) return `${n} running without balance (active: ${active.join(', ')})`;
  }
  const c = dms.constraints;
  const owners: [number, boolean][] = [
    [0, active.includes('grab')],
    [1, active.includes('grab')],
    [4, c.handCuffs || c.handsToPoint !== null],
    [5, c.handCuffs || c.handsToPoint !== null],
    [6, active.includes('carried')],
    [7, active.includes('carried')],
    [8, c.legCuffs],
    [9, c.legCuffs],
  ];
  for (const [slot, owned] of owners) {
    if (rig.pins[slot].active && !owned) return `pin slot ${slot} held with no owner (active: ${active.join(', ')})`;
  }
  if (!active.includes('balance')) {
    for (let i = 0; i < rig.motors.length; i++) {
      if (rig.motors[i].worldSpace) return `motor ${i} left world-space without balance (active: ${active.join(', ')})`;
    }
  }
  for (const b of rig.bodies) {
    if (!Number.isFinite(b.pos.x + b.pos.y + b.pos.z + b.quat.x + b.quat.y + b.quat.z + b.quat.w)) return 'non-finite body';
  }
  return null;
}

describe('DMS transition invariants', () => {
  it('every ordered pair of messages keeps one base behavior, owned pins and balance-only modifiers', () => {
    const failures: string[] = [];
    for (const first of MESSAGES) {
      for (const second of MESSAGES) {
        const rig = new ArticulatedHumanoid();
        rig.resetStanding(0, 0, 0, 0);
        const dms = new DmsSupervisor(rig);
        for (let i = 0; i < 10; i++) dms.step(DT, ENV);
        let failed: string | null = null;
        const run = (frames: number, phase: string) => {
          for (let i = 0; i < frames && !failed; i++) {
            dms.step(DT, ENV);
            const v = violation(dms, rig);
            if (v) failed = `${first.label} → ${second.label}: ${phase} frame ${i}: ${v}`;
          }
        };
        first.send(dms);
        run(12, 'after first');
        if (!failed) {
          second.send(dms);
          run(60, 'after second');
        }
        if (failed) failures.push(failed);
      }
    }
    expect(failures, failures.slice(0, 25).join('\n')).toEqual([]);
  }, 120_000);
});
