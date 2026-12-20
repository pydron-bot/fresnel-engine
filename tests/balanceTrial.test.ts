import { describe, expect, it } from 'vitest';
import { Scene, Vector3 } from 'three/webgpu';
import { createBalanceTrial, type BalanceTrialMode } from '../src/kits/characters/balanceTrial';
import { createPeople } from '../examples/bay/people';

function run(mode: BalanceTrialMode, hz: number, push = 25, angle = Math.PI / 2) {
  const trial = createBalanceTrial(mode, push, angle);
  for (let n = 0; n < hz * 3; n++) trial.update(1 / hz);
  const result = trial.report();
  expect(result).toMatchObject({ elapsed: 3, assistJ: 0, assistLinearNs: 0, assistAngularNms: 0 });
  return result;
}

describe('unassisted DMS standing trials', () => {
  it('holds the lateral fixture with damping and reproduces the stock fall at different frame rates', () => {
    const damped = run('learned', 60);
    expect(damped.status).toBe('held');
    expect(damped.stability).toMatchObject({ samples: 30, supported: 30 });
    expect(damped.stability!.maxOffset).toBeLessThan(0.15);
    expect(damped.minHeight).toBeGreaterThan(0.8);
    expect(run('learned', 30)).toEqual(damped);
    expect(run('learned', 144)).toEqual(damped);
    const stock = run('baseline', 60);
    expect(stock.status).toBe('fell');
    expect(stock.minHeight).toBeLessThan(0.5);
    expect(run('baseline', 30)).toEqual(stock);
  });
  it('exposes directional limits and a quiet control', () => {
    for (const mode of ['learned', 'baseline'] as const) {
      expect(run(mode, 60, 0).status).toBe('held');
      expect(run(mode, 60, 25, -Math.PI / 2).status).toBe('held');
      expect(run(mode, 60, 25, 0).status).toBe('fell');
      expect(run(mode, 60, 25, Math.PI).status).toBe('unstable');
    }
  });
  it('bounds stall catch-up and rejects invalid pushes', () => {
    expect(() => createBalanceTrial('baseline', NaN)).toThrow();
    expect(() => createBalanceTrial('baseline', -1)).toThrow();
    expect(() => createBalanceTrial('learned', 25, Infinity)).toThrow();
    const trial = createBalanceTrial();
    for (const dt of [0, -1, NaN, Infinity]) trial.update(dt);
    expect(trial.report().elapsed).toBe(0);
    trial.update(5);
    expect(trial.report().elapsed).toBe(4 / 60);
  });
  it('poses a local actor, freezes the actual fall, replays in place and keeps the assisted demo separate', () => {
    const scene = new Scene();
    const people = createPeople(scene, true);
    expect(people.report()).toBeNull();
    const anchor = people.trial('baseline');
    const group = scene.children.find((o) => o.position.x === anchor.x && o.position.z === anchor.z)!;
    const hips = group.getObjectByName('hips')!;
    expect(people.reacting).toBe(1);
    for (let i = 0; i < 200; i++) people.update(0.05, 0, 0);
    expect(people.reacting).toBe(0);
    expect(people.report()?.status).toBe('fell');
    expect(hips.getWorldPosition(new Vector3()).y).toBeLessThan(0.5);
    expect(people.trial()).toEqual(anchor);
    for (let i = 0; i < 60; i++) people.update(0.05, anchor.x, anchor.z);
    expect(people.report()?.status).toBe('held');
    expect(hips.getWorldPosition(new Vector3()).y).toBeGreaterThan(0.7);
    people.shove();
    expect(people.report()).toBeNull();
    expect(people.reacting).toBe(1);
    people.dispose();
  });
});
