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
  it('rejects the leaning 8.4 pose and reproduces the stock fall at different frame rates', () => {
    const damped = run('learned', 60);
    expect(damped.status).toBe('unstable');
    expect(damped.balanceState).toBe('stumbling');
    expect(damped.leanDegrees).toBeGreaterThan(20);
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
      expect(run(mode, 60, 0).status).toBe('unstable');
      expect(run(mode, 60, 25, -Math.PI / 2).status).toBe('unstable');
      expect(run(mode, 60, 25, 0).status).toBe('fell');
      expect(run(mode, 60, 25, Math.PI).status).toBe('unstable');
    }
  });
  it('returns to double support from either side and can still fall outside its range', () => {
    for (const angle of [Math.PI / 2, -Math.PI / 2]) {
      const r = run('planted', 60, 25, angle);
      expect(r).toMatchObject({
        status: 'held',
        balanceState: 'standing',
        stability: { bothFeet: 30, standing: 30 },
      });
      expect(r.leanDegrees).toBeLessThan(5);
      expect(r.supportTransitions).toBeLessThanOrEqual(6);
      expect(r.rollReversals).toBeLessThanOrEqual(4);
      expect(run('planted', 30, 25, angle)).toEqual(r);
      expect(run('planted', 144, 25, angle)).toEqual(r);
    }
    expect(run('planted', 60, 50).status).toBe('fell');
    for (const angle of [0, Math.PI]) {
      expect(run('planted', 60, 18, angle).status).toBe('held');
      expect(run('planted', 60, 25, angle).status).toBe('fell');
    }
  });

  it.each([0, 25, -25])(
    'maintains upright stance over a minute for a %i N·s lateral impulse',
    (push) => {
      const trial = createBalanceTrial('planted', Math.abs(push), (Math.sign(push) * Math.PI) / 2, 60);
      let maxLean = 0,
        unsettled = 0;
      for (let i = 1; i <= 3600; i++) {
        trial.update(1 / 60);
        if (push !== 0 && i < 180) continue;
        const r = trial.report();
        maxLean = Math.max(maxLean, r.leanDegrees);
        if (r.balanceState !== 'standing') unsettled++;
      }
      expect(maxLean).toBeLessThan(5);
      expect(unsettled).toBe(0);
      expect(trial.report()).toMatchObject({
        status: 'held',
        elapsed: 60,
        assistJ: 0,
        assistLinearNs: 0,
        assistAngularNms: 0,
      });
    },
    20000,
  );

  it('keeps simulating the actual recovery past the score without changing the result', () => {
    const t = createBalanceTrial();
    for (let i = 0; i < 180; i++) t.update(1 / 60, true);
    const score = t.report();
    expect(t.done).toBe(true);
    expect(t.simulatedSeconds).toBe(3);
    t.report().stability!.standing = 0;
    for (let i = 0; i < 120; i++) t.update(1 / 60, true);
    expect(t.simulatedSeconds).toBe(5);
    expect(t.report()).toEqual(score);
    expect(score.stability!.standing).toBe(30);
  });
  it('replays motion and physical trials on one actor, keeping the new pose live until exit', () => {
    const scene = new Scene();
    const p = createPeople(scene, true);
    p.playMovement();
    for (let i = 0; i < 120; i++) p.update(1 / 20, 0, 0);
    expect(p.movement()?.phase).toBe('Jog');
    const actor = scene.getObjectByName('bay-balance-trial')!;
    const head = actor.getObjectByName('head')!;
    p.trial();
    expect(p.movement()).toBeNull();
    expect(actor.rotation.y).toBe(0);
    for (let i = 0; i < 60; i++) p.update(1 / 20, 0, 0);
    const atScore = head.getWorldPosition(new Vector3());
    for (let i = 0; i < 40; i++) p.update(1 / 20, 0, 0);
    expect(p.trialSeconds).toBe(5);
    expect(atScore.distanceTo(head.getWorldPosition(new Vector3()))).toBeGreaterThan(0.00001);
    expect(p.report()?.elapsed).toBe(3);
    p.playMovement();
    expect(scene.getObjectByName('bay-balance-trial')).toBe(actor);
    expect(p.movement()?.distance).toBe(0);
    expect(p.report()).toBeNull();
    p.stopTrial();
    expect(actor.parent).toBeNull();
    p.dispose();
  });
  it('keeps visible soles out of the pier and pavement while changing motions', () => {
    const scene = new Scene();
    const people = createPeople(scene, true);
    people.trial();
    const group = scene.getObjectByName('bay-balance-trial')!;
    const shoes = ['L', 'R'].map(
      (side) => group.getObjectByName('BayAthlete_foot' + side) as import('three/webgpu').Mesh,
    );
    const point = new Vector3();
    let bottom = Infinity;
    for (const t of [3, 10.5]) {
      if (t === 10.5) people.playMovement();
      for (let i = 0; i < t * 60; i++) {
        people.update(1 / 60, 0, 0);
        group.updateMatrixWorld(true);
        for (const shoe of shoes) {
          const v = shoe.geometry.getAttribute('position');
          for (let j = 0; j < v.count; j++) {
            bottom = Math.min(
              bottom,
              point.fromBufferAttribute(v, j).applyMatrix4(shoe.matrixWorld).y - group.position.y,
            );
          }
        }
      }
    }
    expect(bottom).toBeGreaterThan(-0.0001);
    expect(bottom).toBeLessThan(0.001);
    people.dispose();
  });

  it('bounds stall catch-up and rejects invalid pushes', () => {
    expect(() => createBalanceTrial('baseline', NaN)).toThrow();
    expect(() => createBalanceTrial('baseline', -1)).toThrow();
    expect(() => createBalanceTrial('learned', 25, Infinity)).toThrow();
    for (const time of [2, 60.5, Infinity, NaN]) {
      expect(() => createBalanceTrial('planted', 0, 0, time)).toThrow();
    }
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
    expect(people.report()).toMatchObject({ status: 'held', mode: 'planted' });
    expect(group.getObjectByName('BayPedestrian_coat')).toBeUndefined();
    expect(group.getObjectByName('BayAthlete_handL')).toBeDefined();
    expect(hips.getWorldPosition(new Vector3()).y).toBeGreaterThan(0.7);
    people.shove();
    expect(group.parent).toBeNull();
    expect(people.report()).toBeNull();
    expect(people.reacting).toBe(1);
    people.dispose();
  });
});
