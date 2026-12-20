import { describe, expect, it } from 'vitest';
import { TouchState, type TouchAction } from '../../examples/tethered/src/client/touchState.ts';
import { Dodge, idleInput } from '../../examples/tethered/src/sim/world.ts';
import { W } from '../../examples/tethered/src/sim/weapons.ts';

function read(t: TouchState) {
  const input = idleInput();
  let cycle = 0;
  t.sample(input, (direction) => {
    cycle = direction;
  });
  return { ...input, cycle };
}
function tap(t: TouchState, key: TouchAction, id = 10) {
  expect(t.begin(id, key, 0, 0)).toBe(true);
  t.end(id);
}
describe('TETHER multitouch input', () => {
  it('lets two sticks run independently while aiming and firing', () => {
    const t = new TouchState();
    expect(t.begin(0, 'stick', 63, 92, 42)).toBe(true);
    t.drag(0, 63, 90);
    expect(read(t).mz).toBe(0);
    t.drag(0, 63, 38);
    expect(t.begin(1, 'fire', 380, 78)).toBe(true);
    t.drag(1, 430, 78);
    const delta = t.turn(1 / 60);
    expect(delta.x).toBeCloseTo(3.4 / 60);
    expect(delta.y).toBe(0);
    tap(t, 'ads');
    tap(t, 'jump');
    expect(read(t)).toMatchObject({ mx: 0, mz: 1, fire: true, jump: true, ads: true });
    expect(read(t)).toMatchObject({ mz: 1, fire: true, jump: false, ads: true });
    t.end(0);
    expect(read(t)).toMatchObject({ mz: 0, fire: true, ads: true });
    expect(t.turn(1 / 30).x).toBeCloseTo(2 * delta.x);
    t.end(1);
    expect(t.turn(1 / 30).x).toBe(0);
    tap(t, 'ads');
    expect(read(t)).toMatchObject({ fire: false, ads: false });
  });
  it('locks each initial action to a unique pointer ID and cancels without a late shot', () => {
    const t = new TouchState();
    t.begin(7, 'fire', 0, 0);
    expect(t.begin(8, 'fire', 0, 0)).toBe(false);
    expect(t.begin(7, 'stick', 0, 0)).toBe(false);
    t.end(8);
    expect(t.count).toBe(1);
    t.end(7, true);
    expect(read(t).fire).toBe(false);
    t.begin(7, 'look', 11, 9);
    expect(t.drag(7, 23, 11)).toEqual({ x: 12, y: 2 });
    expect(t.drag(7, 22, 1)).toEqual({ x: -1, y: -10 });
    t.clear();
    expect(t.drag(7, 28, 21)).toBeUndefined();
    expect(t.count).toBe(0);
  });
  it('samples short taps once and holds charges until released', () => {
    const t = new TouchState();
    for (const key of [
      'fire',
      'alt',
      'jump',
      'reload',
      'throw',
      'throwAlt',
      'crouch',
      'ability',
      'use',
    ] as const) {
      tap(t, key);
      expect(read(t)[key]).toBe(true);
      expect(read(t)[key]).toBeFalsy();
    }
    for (const key of ['throw', 'throwAlt', 'fire', 'alt', 'crouch'] as const) {
      t.begin(9, key, 0, 0);
      for (let i = 0; i < 32; i++) expect(read(t)[key]).toBe(true);
      t.end(9);
      expect(read(t)[key]).toBe(false);
    }
  });
  it('allows combined triggers for Hydra volleys and keeps the remaining trigger live', () => {
    const t = new TouchState();
    t.begin(1, 'alt', 20, 40);
    t.drag(1, 20, 0);
    t.begin(2, 'fire', 0, 0);
    t.drag(2, 42, 0);
    expect(read(t)).toMatchObject({ fire: true, alt: true });
    t.end(2);
    expect(read(t)).toMatchObject({ fire: false, alt: true });
    expect(t.turn(1 / 60).y).toBeLessThan(0);
  });
  it('normalizes movement and dodges in the stick direction', () => {
    const t = new TouchState();
    t.begin(5, 'stick', 0, 0, 44);
    for (const [x, y, expected] of [
      [70, 10, Dodge.Right],
      [-90, 65, Dodge.Left],
      [22, 105, Dodge.Back],
      [12, -80, Dodge.Forward],
    ]) {
      t.drag(5, x, y);
      tap(t, 'dodge');
      const input = read(t);
      expect(Math.hypot(input.mx, input.mz)).toBeCloseTo(1);
      expect(input.dodge).toBe(expected);
      expect(read(t).dodge).toBe(0);
    }
  });
  it('cycles weapons on tap or swipe and selects a class while down', () => {
    const t = new TouchState();
    tap(t, 'swap');
    expect(read(t).cycle).toBe(1);
    t.begin(3, 'swap', 0, 0);
    t.drag(3, 60, 10);
    t.end(3);
    expect(read(t).cycle).toBe(-1);
    t.begin(3, 'swap', 0, 0);
    t.drag(3, 22, -69);
    t.end(3);
    expect(read(t).weapon).toBe(W.Blade);
    for (const [i, role] of (['role0', 'role1', 'role2', 'role3'] as const).entries()) {
      tap(t, role);
      expect(read(t).weapon).toBe(i);
      expect(read(t).weapon).toBe(-1);
    }
  });
  it('drops toggles, scores, queued actions, movement and held inputs on interruption', () => {
    const t = new TouchState();
    tap(t, 'ads');
    tap(t, 'ability');
    t.begin(10, 'board', 1, 1);
    t.begin(11, 'stick', 0, 0);
    t.drag(11, 52, 0);
    t.begin(12, 'fire', 22, 0);
    t.drag(12, 72, 0);
    expect(t.board).toBe(true);
    t.clear();
    expect(t.board).toBe(false);
    expect(read(t)).toMatchObject({ mx: 0, ads: false, fire: false, dodge: 0, ability: false });
    expect(t.turn(1 / 60)).toEqual({ x: 0, y: 0 });
  });
});
