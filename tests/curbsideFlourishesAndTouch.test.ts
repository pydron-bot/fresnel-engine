import { describe, expect, it } from 'vitest';
import {
  brakePoolParams,
  stepLitterParticles,
  stepShellCasings,
  type LitterPieceState,
  type ShellCasingState,
} from '../examples/curbside-city/curbsideFlourishes';
import {
  ORBIT_EASE_AFTER,
  stepChaseOrbit,
  touchLookCurve,
  type LookState,
} from '../examples/curbside-city/firstPersonLook';

describe('Curbside flourishes & third-person touch overhaul', () => {
  it('brakePoolParams computes rear-aligned glow pools scaling with wetness and night', () => {
    expect(brakePoolParams(0, 0, 0, 0.05, 0, 0)).toBeNull();
    const dryDay = brakePoolParams(10, 20, 0, 1, 0, 0)!;
    const wetNight = brakePoolParams(10, 20, 0, 1, 1, 1)!;
    expect(dryDay.backX).toBeCloseTo(10, 4);
    expect(dryDay.backZ).toBeLessThan(20);
    expect(wetNight.r).toBeGreaterThan(dryDay.r * 3);
    expect(wetNight.length).toBeGreaterThan(dryDay.length);
  });

  it('stepShellCasings simulates gravity, ground bounce, and expiration', () => {
    const list: ShellCasingState[] = [{
      active: true, x: 0, y: 1.2, z: 0, vx: 2, vy: 1, vz: 0, rx: 0, ry: 0, rz: 0,
      vrx: 10, vry: 5, age: 0, life: 1.0, scale: 1, bounced: false,
    }];
    let bounced = false;
    for (let i = 0; i < 45; i++) {
      stepShellCasings(list, 1 / 60, () => 0);
      if (list[0].bounced) bounced = true;
    }
    expect(bounced).toBe(true);
    expect(list[0].x).toBeGreaterThan(0.5);
    expect(list[0].y).toBeGreaterThanOrEqual(0.02);

    // Expire past lifetime
    for (let i = 0; i < 30; i++) stepShellCasings(list, 1 / 60, () => 0);
    expect(list[0].active).toBe(false);
  });

  it('stepLitterParticles wraps within focus box and kicks up in car wake', () => {
    const list: LitterPieceState[] = [{
      x: 2, y: 0.2, z: 2, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, phase: 0, scale: 1, kind: 0,
    }];
    stepLitterParticles(list, 0.05, 1.0, 0, 0, 1, 0, 0, 0, 18, 20);
    expect(list[0].vy).toBeGreaterThan(0);

    // Push past wrap boundary
    list[0].x = 45;
    stepLitterParticles(list, 0.016, 1.0, 0, 0, 0, 0, 100, 100, 0, 20);
    expect(Math.abs(list[0].x)).toBeLessThanOrEqual(20);
  });

  it('touchLookCurve provides gentle precision for small drags and accelerates brisk flicks', () => {
    expect(touchLookCurve(0)).toBe(0);
    expect(Math.abs(touchLookCurve(1))).toBeLessThan(1); // precision mode
    expect(touchLookCurve(25)).toBeGreaterThan(25 * 1.5); // brisk flick acceleration
    expect(touchLookCurve(-12)).toBeCloseTo(-touchLookCurve(12), 6); // odd symmetry
  });

  it('stepChaseOrbit respects raised ORBIT_EASE_AFTER and holdRecenter during combat', () => {
    expect(ORBIT_EASE_AFTER).toBeGreaterThanOrEqual(3.0);
    const s: LookState = { yaw: 1.4, pitch: 0.4, idle: 0 };
    stepChaseOrbit(s, 0, 0, 0.1, 0, true, false);
    for (let i = 0; i < 60; i++) stepChaseOrbit(s, 0, 0, 1 / 60, 0, true, true);
    // While holdRecenter is true, camera must stay exactly where the player aimed
    expect(s.yaw).toBeCloseTo(1.4, 5);
    expect(s.pitch).toBeCloseTo(0.4, 5);

    // Once released and idle > ORBIT_EASE_AFTER while moving, it eases back behind
    s.idle = ORBIT_EASE_AFTER + 0.1;
    for (let i = 0; i < 60; i++) stepChaseOrbit(s, 0, 0, 1 / 60, 0, true, false);
    expect(Math.abs(s.yaw)).toBeLessThan(0.5);
  });
});
