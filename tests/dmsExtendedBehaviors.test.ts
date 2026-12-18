import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  ARTICULATED_BODY as B,
  ARTICULATED_JOINT as J,
  ArticulatedHumanoid,
  DmsSupervisor,
  type BoxCollider3D,
  type DmsSupervisorConfig,
  getDmsScenario,
  seededRandom,
} from '../src/kits/characters/index';
import { BalanceController } from '../src/physics/balanceController';
import { FallOverWallBehavior } from '../src/physics/dmsExtendedBehaviors';
import { createDmsTune } from '../src/physics/dmsTune';

const DT = 1 / 60;
const FLAT = { heightAt: () => 0 };

function standing(cfg: Partial<DmsSupervisorConfig> = {}, settle = 60, z = 0, groundY = 0, env: object = FLAT) {
  const rig = new ArticulatedHumanoid();
  rig.resetStanding(0, groundY, z, 0);
  const dms = new DmsSupervisor(rig, cfg);
  for (let f = 0; f < settle; f++) dms.step(DT, env);
  return { rig, dms };
}
function run(dms: DmsSupervisor, frames: number, env: object = FLAT, each?: (f: number) => void): Set<string> {
  const seen = new Set<string>();
  for (let f = 0; f < frames; f++) {
    each?.(f);
    dms.step(DT, env);
    for (const b of dms.getTelemetry().activeBehaviors) seen.add(b);
  }
  return seen;
}
const hand = (rig: ArticulatedHumanoid, side: 0 | 1) => {
  const b = rig.bodies[side === 0 ? B.LOWER_ARM_L : B.LOWER_ARM_R];
  return new THREE.Vector3(0, -rig.dims.lowerArm * 0.55, 0).applyQuaternion(b.quat).add(b.pos);
};
/** Angle (deg) between the shoulder→hand line and the shoulder→target line. */
function armError(rig: ArticulatedHumanoid, side: 0 | 1, target: THREE.Vector3): number {
  const sh = rig.joints[side === 0 ? J.SHOULDER_L : J.SHOULDER_R].localAnchorA.clone()
    .applyQuaternion(rig.bodies[B.CHEST].quat).add(rig.bodies[B.CHEST].pos);
  return THREE.MathUtils.radToDeg(hand(rig, side).sub(sh).angleTo(target.clone().sub(sh)));
}
const feetCentre = (rig: ArticulatedHumanoid) =>
  rig.bodies[B.FOOT_L].pos.clone().add(rig.bodies[B.FOOT_R].pos).multiplyScalar(0.5);

describe('DMS extended behaviors — leaning & looking', () => {
  it('leans the torso toward a direction, position or moving object while standing in place', () => {
    for (const [type, params, dir] of [
      ['leanInDirection', { dir: new THREE.Vector3(1, 0, 0), amount: 0.3 }, new THREE.Vector3(1, 0, 0)],
      ['leanInDirection', { dir: new THREE.Vector3(0, 0, 1), amount: 0.3 }, new THREE.Vector3(0, 0, 1)],
      ['leanToPosition', { target: new THREE.Vector3(-2, 0, -2), amount: 0.3 }, new THREE.Vector3(-1, 0, -1).normalize()],
    ] as const) {
      const { rig, dms } = standing();
      const head0 = rig.bodies[B.HEAD].pos.clone();
      const feet0 = feetCentre(rig);
      expect(dms.send(type, params)).toBe(true);
      run(dms, 180);
      const moved = rig.bodies[B.HEAD].pos.clone().sub(head0);
      expect(moved.dot(dir)).toBeGreaterThan(0.12); // head leans that way…
      expect(feetCentre(rig).distanceTo(feet0)).toBeLessThan(0.03); // …with the feet planted
      expect(dms.balance.state).toBe('standing');
    }
    // A moving object is followed.
    const { rig, dms } = standing();
    const obj = new THREE.Object3D();
    obj.position.set(3, 1, 0);
    dms.send('leanTowardsObject', { target: obj, amount: 0.3 });
    run(dms, 120);
    expect(rig.bodies[B.HEAD].pos.x).toBeGreaterThan(0.1);
    obj.position.set(-3, 1, 0);
    run(dms, 180);
    expect(rig.bodies[B.HEAD].pos.x).toBeLessThan(-0.1);
    dms.send('stopLean');
    expect(dms.getTelemetry().activeBehaviors).not.toContain('lean');
  });

  it('hipsLean shifts the pelvis, leanRandom wanders, and forceLean pushes the character into staggering', () => {
    const a = standing();
    const p0 = a.rig.bodies[B.PELVIS].pos.clone();
    a.dms.send('hipsLeanInDirection', { dir: new THREE.Vector3(1, 0, 0), amount: 0.1 });
    run(a.dms, 180);
    expect(a.rig.bodies[B.PELVIS].pos.x - p0.x).toBeGreaterThan(0.03);
    expect(a.dms.balance.state).toBe('standing');

    const b = standing();
    b.dms.send('leanRandom', { amount: 0.3 });
    run(b.dms, 600);
    expect(b.dms.balance.state).toBe('standing');

    const c = standing();
    c.dms.send('forceLeanInDirection', { dir: new THREE.Vector3(0, 0, 1), amount: 60 });
    run(c.dms, 180);
    expect(c.rig.bodies[B.PELVIS].pos.z).toBeGreaterThan(0.5);
  });

  it('headLook turns the head onto a target within the neck range', () => {
    const { rig, dms } = standing();
    const target = new THREE.Vector3(3, 1.6, 3);
    dms.send('headLook', { target });
    run(dms, 120);
    const facing = new THREE.Vector3(0, 0, 1).applyQuaternion(rig.bodies[B.HEAD].quat);
    const want = target.clone().sub(rig.bodies[B.HEAD].pos);
    expect(THREE.MathUtils.radToDeg(facing.angleTo(want))).toBeLessThan(10);
    expect(dms.send('headLook', undefined as never)).toBe(false);
  });
});

describe('DMS extended behaviors — aiming & weapons', () => {
  it('pointArm points a straight arm at targets in front and to the side, staying balanced', () => {
    for (const target of [new THREE.Vector3(0, 1.4, 3), new THREE.Vector3(2, 1.4, 2), new THREE.Vector3(-1, 1.0, 3)]) {
      const { rig, dms } = standing();
      dms.send('pointArm', { right: target });
      run(dms, 90);
      expect(armError(rig, 1, target)).toBeLessThan(12);
      expect(dms.balance.state).toBe('standing');
    }
  });

  it('pointGun aims per weapon mode, adds weapon mass, recoils on fireWeapon, and stays standing', () => {
    const target = new THREE.Vector3(0.5, 1.4, 4);
    for (const mode of ['pistol', 'dual', 'rifle'] as const) {
      const { rig, dms } = standing();
      const m0 = rig.totalMass;
      expect(dms.send('pointGun', { target })).toBe(false); // nothing to aim with yet
      dms.send('registerWeapon', { id: 'p', hand: 'right', mass: 1.2, recoil: 6 });
      dms.send('registerWeapon', { id: 'q', hand: 'left', mass: 1.0 });
      expect(dms.send('setWeaponMode', { mode })).toBe(true);
      expect(rig.totalMass).toBeGreaterThan(m0);
      expect(dms.send('pointGun', { target })).toBe(true);
      run(dms, 120);
      const tel = dms.getTelemetry();
      expect(tel.aiming).toBe(true);
      expect(tel.balanceState).toBe('standing');
      if (mode === 'dual') {
        expect(armError(rig, 0, target)).toBeLessThan(15);
        expect(armError(rig, 1, target)).toBeLessThan(15);
      }
      if (mode === 'pistol') {
        expect(armError(rig, 1, target)).toBeLessThan(15);
        expect(hand(rig, 0).distanceTo(hand(rig, 1))).toBeLessThan(0.25); // support hand cups the gun hand
      }
      const v0 = rig.bodies[B.LOWER_ARM_R].vel.clone();
      expect(dms.send('fireWeapon')).toBe(true);
      expect(rig.bodies[B.LOWER_ARM_R].vel.distanceTo(v0)).toBeGreaterThan(0.5);
      // Hold the aim for 5 s more: arms held out used to grow a chest-twist oscillation after ~3.5 s.
      run(dms, 300);
      expect(dms.getTelemetry().shotsFired).toBeGreaterThan(0);
      expect(dms.balance.state).toBe('standing');
      dms.send('setWeaponMode', { mode: 'none' });
      expect(rig.totalMass).toBeCloseTo(m0, 5);
    }
    // Out of the aiming arc (behind): not on target.
    const { dms } = standing();
    dms.send('registerWeapon', { id: 'p' });
    dms.send('setWeaponMode', { mode: 'pistol' });
    dms.send('pointGun', { target: new THREE.Vector3(0, 1.4, -3) });
    run(dms, 60);
    expect(dms.getTelemetry().aiming).toBe(false);
  });
});

describe('DMS extended behaviors — shot configuration', () => {
  const chestShot = (impulse = 30, body: number = B.CHEST) => ({
    bodyIndex: body,
    dir: new THREE.Vector3(0, 0, -1),
    impulse,
    duration: 1.2,
  });

  it('configureBullets / configureBulletsExtra scale, delay, spread and cap the impulse', () => {
    const kick = (cfg: object, extra: object = {}) => {
      const { rig, dms } = standing();
      dms.send('configureBullets', cfg);
      dms.send('configureBulletsExtra', extra);
      const v0 = rig.bodies[B.CHEST].vel.z;
      dms.send('shot', chestShot());
      return rig.bodies[B.CHEST].vel.z - v0;
    };
    const base = kick({});
    expect(base).toBeLessThan(-1);
    expect(kick({ impulseScale: 2 })).toBeCloseTo(base * 2, 3);
    expect(kick({ spreadToParent: 0.5 })).toBeCloseTo(base * 0.5, 3);
    expect(kick({ impulsePeriod: 0.3 })).toBeCloseTo(0, 5); // delivered over the next frames instead
    const capped = kick({}, { torsoMultiplier: 3, maxImpulse: 50 });
    const { rig } = standing();
    expect(capped).toBeCloseTo(-50 / rig.bodies[B.CHEST].mass, 3);
  });

  it('shotNewBullet prolongs a reaction, a hit arm goes limp, and shotConfigureArms delays the reach', () => {
    const a = standing();
    a.dms.send('shot', chestShot());
    run(a.dms, 50);
    a.dms.send('shotNewBullet', chestShot(20, B.SPINE));
    run(a.dms, 40); // past the first bullet's 1.2 s
    expect(a.dms.getTelemetry().activeBehaviors).toContain('shot');

    const b = standing();
    b.dms.send('shot', chestShot(20, B.UPPER_ARM_R));
    run(b.dms, 20);
    expect(b.rig.motors[J.SHOULDER_R].strength).toBeLessThan(0.15);
    const c = standing();
    c.dms.send('configureShotInjuredArm', { enabled: false });
    c.dms.send('shot', chestShot(20, B.UPPER_ARM_R));
    run(c.dms, 20);
    expect(c.rig.motors[J.SHOULDER_R].strength).toBeGreaterThan(0.3);

    const d = standing();
    d.dms.send('shotConfigureArms', { reachDelay: 0.5, woundArm: 'left' });
    d.dms.send('shot', chestShot(20));
    run(d.dms, 1);
    const early = d.rig.motors[J.ELBOW_L].strength;
    run(d.dms, 40);
    expect(d.rig.motors[J.ELBOW_L].strength).toBeGreaterThan(early);
  });

  it('shotRelax collapses the character and keeps it down until reset', () => {
    const { rig, dms } = standing();
    dms.send('shot', chestShot(25));
    dms.send('shotRelax', { relaxPeriodUpper: 1.5, relaxPeriodLower: 0.8 });
    const seen = run(dms, 600);
    expect(rig.bodies[B.PELVIS].pos.y).toBeLessThan(0.4);
    expect(seen.has('getUp')).toBe(false);
    expect(dms.getTelemetry().relax).toBe(1);
    dms.send('balance');
    expect(dms.getTelemetry().relax).toBe(0);
  });
});

describe('DMS extended behaviors — falls & surroundings', () => {
  it('teeter keeps the character on a ledge for pushes that otherwise send it over', () => {
    const plat: BoxCollider3D = { cx: 0, cy: 0.5, cz: -2, hx: 2, hy: 0.5, hz: 2.25 }; // edge at z = 0.25
    const env = { heightAt: () => 0, boxes: [plat] };
    const stayed = (autoTeeter: boolean) => {
      let n = 0;
      // Pushes that send it over without teeter (since 7.14's balance settings, 8–14 N·s no longer do).
      for (const push of [14, 17, 20, 23]) {
        for (const z0 of [-0.05, 0, 0.05]) {
          const { rig, dms } = standing({ autoTeeter, autoGrab: false }, 40, z0, 1.0, env);
          run(dms, 300, env, (f) => {
            if (f < 8) rig.applyImpulseAtBody(B.CHEST, new THREE.Vector3(0, 0, push / 8));
          });
          if (rig.bodies[B.PELVIS].pos.y > 1.5) n++;
        }
      }
      return n;
    };
    const withTeeter = stayed(true);
    const without = stayed(false);
    expect(withTeeter).toBeGreaterThanOrEqual(without + 3);
  });

  it('falls over a waist-high wall when driven into it, landing on the far side', () => {
    const wall: BoxCollider3D = { cx: 0, cy: 0.5, cz: 0.75, hx: 1.5, hy: 0.5, hz: 0.12 };
    const env = { heightAt: () => 0, boxes: [wall] };
    const { rig, dms } = standing({}, 30, 0, 0, env);
    const seen = run(dms, 300, env, (f) => {
      if (f < 14) rig.applyImpulseAtBody(B.CHEST, new THREE.Vector3(0, 0, 6));
    });
    expect(seen.has('fallOverWall')).toBe(true);
    expect(rig.bodies[B.PELVIS].pos.z).toBeGreaterThan(wall.cz + wall.hz + 0.2);
  });

  it('every falling reaction takes over a knock-down and the character gets back up', () => {
    for (const reaction of ['catchFall', 'smartFall', 'rollUp', 'relax'] as const) {
      const { rig, dms } = standing({ fallingReaction: reaction }, 30);
      rig.applyImpulseAtBody(B.CHEST, new THREE.Vector3(0, 0, 90));
      rig.applyImpulseAtBody(B.SHIN_L, new THREE.Vector3(0, 0, -45));
      rig.applyImpulseAtBody(B.SHIN_R, new THREE.Vector3(0, 0, -45));
      const seen = run(dms, 600);
      const name = reaction === 'rollUp' ? 'bodyRollUp' : reaction === 'relax' ? 'bodyRelax' : reaction;
      expect(seen.has(name)).toBe(true);
      expect(seen.has('getUp')).toBe(true);
      expect(dms.getTelemetry().activeBehaviors).toContain('balance');
    }
  });

  it('armsWindmillAdaptive on a standing character does not knock it over', () => {
    const { dms } = standing({}, 30);
    dms.send('armsWindmillAdaptive', { duration: 2 });
    const seen = run(dms, 240);
    expect(seen.has('catchFall')).toBe(false);
    expect(dms.balance.state).toBe('standing');
  });

  it('bumping a pillar triggers balancerCollisionsReaction and the character stays up', () => {
    const env = { heightAt: () => 0, cylinders: [{ x: 0.5, z: 0, radius: 0.2, minY: 0, maxY: 2.5 }] };
    const { rig, dms } = standing({}, 30, 0, 0, env);
    const seen = run(dms, 360, env, (f) => {
      if (f < 10) rig.applyImpulseAtBody(B.CHEST, new THREE.Vector3(3, 0, 0));
    });
    expect(seen.has('balancerCollisionsReaction')).toBe(true);
    expect(dms.balance.state).toBe('standing');
  });
});

describe('DMS extended behaviors — character state', () => {
  it('setCharacterHealth(0) collapses the character for good', () => {
    const { rig, dms } = standing();
    dms.send('setCharacterHealth', { health: 0 });
    const seen = run(dms, 600);
    expect(rig.bodies[B.PELVIS].pos.y).toBeLessThan(0.4);
    expect(seen.has('getUp')).toBe(false);
    expect(dms.getTelemetry().health).toBe(0);
  });

  it('treads water with the head at the surface, then gets up once out of the water', () => {
    const { rig, dms } = standing();
    dms.send('setCharacterUnderwater', { underwater: true, water: { level: 2.2 } });
    const seen = run(dms, 600);
    expect(seen.has('underwater')).toBe(true);
    expect(rig.bodies[B.HEAD].pos.y).toBeGreaterThan(1.9);
    dms.send('setCharacterUnderwater', { underwater: false });
    dms.send('buoyancy', { enabled: false });
    const after = run(dms, 900);
    expect(after.has('getUp')).toBe(true);
    expect(dms.getTelemetry().activeBehaviors).toContain('balance');
  });

  it('wading in shallow water does not disturb standing', () => {
    const { rig, dms } = standing();
    dms.send('buoyancy', { level: 0.5 });
    run(dms, 300);
    expect(dms.balance.state).toBe('standing');
    expect(dms.getTelemetry().submersion).toBeGreaterThan(0.05);
    expect(Math.hypot(rig.bodies[B.PELVIS].pos.x, rig.bodies[B.PELVIS].pos.z)).toBeLessThan(0.1);
  });

  it('carried follows the carrier, and being dropped leads to a fall and get-up', () => {
    const { rig, dms } = standing();
    const carrier = new THREE.Vector3(0, 1.6, 0.3);
    expect(dms.send('carried', { pelvis: () => carrier })).toBe(true);
    run(dms, 240, FLAT, () => {
      carrier.x += 1.2 / 60;
    });
    expect(rig.bodies[B.PELVIS].pos.distanceTo(carrier)).toBeLessThan(0.25);
    dms.send('carried', { pelvis: carrier, stop: true });
    const seen = run(dms, 600);
    expect(seen.has('getUp')).toBe(true);
  });

  it('defineAttachedObject adds mass that balance carries; clear removes it', () => {
    const { rig, dms } = standing();
    const m0 = rig.totalMass;
    dms.send('defineAttachedObject', { bodyIndex: B.CHEST, mass: 15, offset: new THREE.Vector3(0, 0, -0.2) });
    expect(rig.totalMass).toBeCloseTo(m0 + 15, 5);
    run(dms, 300);
    expect(dms.balance.state).toBe('standing');
    dms.send('defineAttachedObject', { clear: true });
    expect(rig.totalMass).toBeCloseTo(m0, 5);
  });

  it('leaves custom pin slots alone (e.g. the Fine Motor Inspector drag tether in slot 3)', () => {
    const { rig, dms } = standing();
    rig.setPin(3, B.LOWER_ARM_L, new THREE.Vector3(), new THREE.Vector3(0.6, 1.2, 0.2), 1400, 0.0005, false);
    run(dms, 30);
    expect(rig.pins[3].active).toBe(true);
    dms.send('configureConstraints', { handCuffs: true });
    run(dms, 30);
    dms.send('configureConstraints', { handCuffs: false });
    run(dms, 30);
    expect(rig.pins[3].active).toBe(true);
  });

  it('configureConstraints cuffs hands (behind the back), ankles, or ties hands to a point', () => {
    const a = standing();
    a.dms.send('configureConstraints', { handCuffs: true, handCuffsBehindBack: true });
    run(a.dms, 240);
    expect(hand(a.rig, 0).distanceTo(hand(a.rig, 1))).toBeLessThan(0.25);
    expect((hand(a.rig, 0).z + hand(a.rig, 1).z) / 2).toBeLessThan(a.rig.bodies[B.PELVIS].pos.z);
    expect(a.dms.getTelemetry().restrained).toBe(true);
    expect(a.dms.balance.state).toBe('standing');

    const b = standing();
    const post = new THREE.Vector3(0, 1.1, 0.45);
    b.dms.send('configureConstraints', { handsToPoint: post });
    run(b.dms, 240);
    expect(hand(b.rig, 0).distanceTo(post)).toBeLessThan(0.2);
    expect(hand(b.rig, 1).distanceTo(post)).toBeLessThan(0.2);
  });
});

describe('DMS extended behaviors — review fixes (Phase 2)', () => {
  const headAimError = (rig: ArticulatedHumanoid, target: THREE.Vector3) => {
    const f = new THREE.Vector3(0, 0, 1).applyQuaternion(rig.bodies[B.HEAD].quat);
    return THREE.MathUtils.radToDeg(f.angleTo(target.clone().sub(rig.bodies[B.HEAD].pos)));
  };
  const armed = (mode: 'pistol' | 'dual' | 'rifle') => {
    const a = standing();
    a.dms.send('registerWeapon', { id: 'p', hand: 'right', mass: 1.0 });
    a.dms.send('registerWeapon', { id: 'q', hand: 'left', mass: 1.0 });
    a.dms.send('setWeaponMode', { mode });
    return a;
  };

  it('pointGun looks down the aim (lookAtTarget), and not when that is switched off', () => {
    const target = new THREE.Vector3(1.6, 1.0, 3);
    const look = armed('pistol');
    look.dms.send('pointGun', { target });
    run(look.dms, 120);
    const noLook = armed('pistol');
    noLook.dms.send('pointGunExtra', { lookAtTarget: false });
    noLook.dms.send('pointGun', { target });
    run(noLook.dms, 120);
    expect(headAimError(look.rig, target)).toBeLessThan(12);
    expect(headAimError(noLook.rig, target)).toBeGreaterThan(headAimError(look.rig, target) + 8);
  });

  it('pointGun yields the arms it is not using: off target, and the off hand without supportHand', () => {
    const point = new THREE.Vector3(-2, 1.4, 2);
    // Pistol without the support hand: the free left arm is left to pointArm.
    const a = armed('pistol');
    a.dms.send('pointGunExtra', { supportHand: false });
    a.dms.send('pointGun', { target: new THREE.Vector3(0.5, 1.4, 4) });
    a.dms.send('pointArm', { left: point });
    run(a.dms, 90);
    expect(a.dms.getTelemetry().aiming).toBe(true);
    expect(armError(a.rig, 0, point)).toBeLessThan(12);
    // Target behind (off the aiming arc): both arms are free for pointArm.
    const b = armed('dual');
    b.dms.send('pointGun', { target: new THREE.Vector3(0, 1.4, -3) });
    b.dms.send('pointArm', { right: new THREE.Vector3(2, 1.4, 2) });
    run(b.dms, 90);
    expect(b.dms.getTelemetry().aiming).toBe(false);
    expect(armError(b.rig, 1, new THREE.Vector3(2, 1.4, 2))).toBeLessThan(12);
  });

  it('smartFall settles (and gets up) when the fall comes to rest without the pelvis touching down', () => {
    const { rig, dms } = standing({ fallingReaction: 'smartFall' }, 30);
    // Hold the pelvis off the floor (as if hung up on an obstacle) while the limbs reach the ground.
    const pel = rig.bodies[B.PELVIS];
    pel.pos.y = 0.45;
    pel.vel.set(0, 0, 0);
    pel.kinematic = true;
    dms.send('smartFall');
    const seen = run(dms, 240);
    expect(pel.inContact).toBe(false);
    expect(seen.has('smartFall')).toBe(true);
    // It reached `settle` and handed over instead of bracing forever.
    expect(dms.getTelemetry().activeBehaviors).not.toContain('smartFall');
    expect(seen.has('getUp')).toBe(true);
  });

  it('fallOverWall picks the face the pelvis is actually outside of (off the end of a thin wall)', () => {
    // Long thin wall along X; the pelvis is 0.35 m past its +X end and only 0.05 m out from its long face.
    const wall: BoxCollider3D = { cx: 0, cy: 0.5, cz: 0, hx: 1.5, hy: 0.5, hz: 0.12 };
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(1.85, 0, 0.17, -Math.PI / 2);
    const ctx = {
      rig,
      env: { heightAt: () => 0, boxes: [wall] },
      sensors: rig.computeSensors(),
      balance: new BalanceController(rig),
      tune: createDmsTune(),
      time: 0,
      claimedRegions: 0,
    };
    const fow = new FallOverWallBehavior();
    expect(fow.findWall(ctx, -1, 0)).toBe(true);
    // The end face (across −X), not the long face: dividing by the half extents picked the long face.
    expect(fow.across.x).toBeCloseTo(-1, 6);
    expect(fow.across.z).toBeCloseTo(0, 6);
  });

  it('a pointing arm corrects for sagging under gravity (aim correction)', () => {
    const aimError = (correction: number) => {
      const { rig, dms } = standing({}, 30);
      // With R2's full 2.55 rad shoulder flexion limit the arm lifts cleanly on its own (~2° sag);
      // lower motorScale so gravity creates clear sag for AimCorrector to cancel.
      rig.config.motorScale = 0.35;
      dms.tunables.set('arms.aimCorrection', correction);
      const target = new THREE.Vector3(-0.4, 1.4, 2);
      dms.send('pointArm', { right: target });
      run(dms, 240);
      const chest = rig.bodies[B.CHEST];
      const sh = rig.joints[J.SHOULDER_R].localAnchorA.clone().applyQuaternion(chest.quat).add(chest.pos);
      return target.clone().sub(sh).angleTo(hand(rig, 1).sub(sh));
    };
    const without = aimError(0);
    const withCorrection = aimError(4);
    expect(without).toBeGreaterThan(0.08);
    expect(withCorrection).toBeLessThan(without * 0.5);
  });

  it('lets go of a ledge it grabbed while falling once it starts getting up', () => {
    // Over a long thin wall: catchFall auto-grabs the wall top, then the get-up used to start with both hands
    // still pinned to it.
    const wall: BoxCollider3D = { cx: 0, cy: 0.48, cz: 0.7, hx: 4, hy: 0.48, hz: 0.06 };
    const env = { heightAt: () => 0, boxes: [wall] };
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(2.5, 0, 0, 0);
    const dms = new DmsSupervisor(rig);
    for (let f = 0; f < 30; f++) dms.step(DT, env);
    let sawAutoGrab = false;
    let sawGetUp = false;
    for (let f = 0; f < 400; f++) {
      if (f < 14) rig.applyImpulseAtBody(B.CHEST, new THREE.Vector3(0, 0, 6));
      dms.step(DT, env);
      if (dms.isActive('grab')) sawAutoGrab = true;
      if (dms.isActive('getUp')) {
        sawGetUp = true;
        expect(dms.isActive('grab')).toBe(false);
        expect(rig.pins[0].active || rig.pins[1].active).toBe(false);
      }
    }
    expect(sawAutoGrab).toBe(true);
    expect(sawGetUp).toBe(true);
    expect(dms.events.all().some((e) => e.kind === 'end' && e.behavior === 'grab' && e.reason.startsWith('fall over'))).toBe(true);
  });

  it('does not take a ledge it slipped off for a waist-high wall and climb back over it', () => {
    // Ledge scenario run 1080: the character went off the 1 m platform, landed with the pelvis low and slid back
    // against the platform face; the face (1 m above the floor) passed as a waist-high wall and it rolled up onto it.
    const sc = getDmsScenario('ledge');
    const env = sc.env!();
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(0, 0, 0, 0);
    const dms = new DmsSupervisor(rig, sc.config);
    const each = sc.setup({ rig, dms, env, rand: seededRandom(1080 * 2654435761) });
    for (let f = 0; f < 360; f++) {
      each?.(f);
      dms.step(DT, env);
      expect(dms.isActive('fallOverWall')).toBe(false);
    }
  });

  it('falls over a long thin wall when driven into it off-centre', () => {
    const wall: BoxCollider3D = { cx: 0, cy: 0.48, cz: 0.7, hx: 4, hy: 0.48, hz: 0.06 };
    const env = { heightAt: () => 0, boxes: [wall] };
    const rig = new ArticulatedHumanoid();
    rig.resetStanding(2.5, 0, 0, 0);
    const dms = new DmsSupervisor(rig);
    for (let f = 0; f < 30; f++) dms.step(DT, env);
    // Sideways drift while going over and landing (fallOverWall → catchFall), not while getting up after.
    let overDrift = 0;
    const seen = run(dms, 300, env, (f) => {
      if (f < 14) rig.applyImpulseAtBody(B.CHEST, new THREE.Vector3(0, 0, 6));
      const a = dms.getTelemetry().activeBehaviors;
      if (a.includes('fallOverWall') || a.includes('catchFall')) {
        overDrift = Math.max(overDrift, Math.abs(rig.bodies[B.PELVIS].pos.x - 2.5));
      }
    });
    expect(seen.has('fallOverWall')).toBe(true);
    expect(rig.bodies[B.PELVIS].pos.z).toBeGreaterThan(wall.cz + wall.hz + 0.2);
    expect(overDrift).toBeLessThan(0.5); // went straight over, not along it
  });

  it('cuffed hands behind the back yield to a full-body status reaction', () => {
    const { rig, dms } = standing();
    dms.send('configureConstraints', { handCuffs: true, handCuffsBehindBack: true });
    run(dms, 30);
    dms.send('electrocute', { duration: 1 });
    run(dms, 2);
    // The taser's arm spasm (shoulders forward, -0.65 rad pitch) owns the arms, not the behind-the-back pose (+0.55).
    const q = rig.motors[J.SHOULDER_L].targetQuat;
    const e = new THREE.Euler().setFromQuaternion(q, 'YXZ');
    expect(e.x).toBeLessThan(0);
  });
});

