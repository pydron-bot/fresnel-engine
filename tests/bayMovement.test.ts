import { Group, Quaternion, Vector3 } from 'three';
import { afterAll, describe, expect, it } from 'vitest';
import { buildHumanoid, buildHumanoidRig } from '../src/kits/characters/index';
import { createMovement } from '../examples/bay/movement';

const actor = buildHumanoid('Walker', { palette: {} });
afterAll(() => actor.parts.forEach((p) => p.geometry.dispose()));

function play(yaw = 0) {
  const group = new Group();
  group.rotation.y = yaw;
  const rig = buildHumanoidRig(actor.dims);
  group.add(rig.root);
  // The showcase reuses the rig previously posed by an articulated body.
  rig.bones.hips.position.set(0.3, 0.1, 0.5);
  const run = createMovement(rig, actor);
  function advance(dt: number) {
    run.update(dt);
    const state = run.report();
    group.position.set(0, 0, state.distance).applyQuaternion(group.quaternion);
    group.updateMatrixWorld(true);
    return state;
  }
  return { advance, run, rig };
}

describe('Bay walking and jogging on flat ground', () => {
  it('accelerates and brakes over a fixed distance, then keeps both feet still', () => {
    const { run, advance, rig } = play();
    expect(run.report()).toMatchObject({ elapsed: 0, phase: 'Ready', distance: 0, speed: 0 });
    expect(rig.bones.hips.position.toArray()).toEqual(actor.dims.offsets.hips.toArray());
    expect(advance(2)).toMatchObject({ phase: 'Walk', speed: 1.2 });
    expect(advance(4)).toMatchObject({ phase: 'Jog', speed: 2.6 });
    expect(advance(2)).toMatchObject({ phase: 'Slow down', speed: 1.9 });
    expect(advance(1)).toMatchObject({ phase: 'Stop', speed: 0.6 });
    expect(advance(0.5)).toMatchObject({ phase: 'Standing', speed: 0, done: false });
    const left = rig.bones.footL.getWorldPosition(new Vector3());
    const right = rig.bones.footR.getWorldPosition(new Vector3());
    expect(advance(4)).toMatchObject({ done: true, distance: 15.2, elapsed: 10.5 });
    expect(rig.bones.footL.getWorldPosition(new Vector3()).distanceTo(left)).toBeLessThan(1e-5);
    expect(rig.bones.footR.getWorldPosition(new Vector3()).distanceTo(right)).toBeLessThan(1e-5);
    run.dispose();
  });

  it('keeps the planted shoe still even on a rotated route and under irregular updates', () => {
    const { run, advance, rig } = play(1.2);
    advance(2.12);
    const planted = rig.bones.footL.getWorldPosition(new Vector3());
    const swinging = rig.bones.footR.getWorldPosition(new Vector3());
    for (const step of [0.03, 0.04, 0.01, 0.08, 0.03]) {
      advance(step);
      expect(rig.bones.footL.getWorldPosition(new Vector3()).distanceTo(planted)).toBeLessThan(1e-5);
    }
    expect(rig.bones.footR.getWorldPosition(new Vector3()).distanceTo(swinging)).toBeGreaterThan(0.2);
    run.dispose();
  });

  it('keeps shoe meshes above the ground without locking the knees at landing', () => {
    const { run, advance, rig } = play();
    const soles = actor.ground.filter(({ bone }) => bone === 'footL' || bone === 'footR');
    const v = new Vector3();
    let lowest = Infinity,
      maxRotation = 0;
    const previous = [new Quaternion(), new Quaternion()];
    const knees = [rig.bones.shinL, rig.bones.shinR];
    for (let tick = 0; tick <= 10.5 * 120; tick++) {
      advance(tick ? 1 / 120 : 0);
      for (const { bone, p } of soles)
        lowest = Math.min(lowest, v.copy(p).applyMatrix4(rig.bones[bone].matrixWorld).y);
      knees.forEach((knee, i) => {
        if (tick > 0) maxRotation = Math.max(maxRotation, previous[i].angleTo(knee.quaternion));
        previous[i].copy(knee.quaternion);
      });
    }
    expect(lowest).toBeGreaterThanOrEqual(0);
    expect(lowest).toBeLessThan(0.003);
    expect(maxRotation).toBeLessThan(0.12);
    run.dispose();
  });

  it('matches poses across frame rates, ignores invalid input and releases the mixer', () => {
    const a = play(),
      b = play();
    for (const dt of [0, -1, NaN, Infinity]) a.advance(dt);
    expect(a.run.report().elapsed).toBe(0);
    for (let frame = 0; frame < 30 * 6; frame++) a.advance(1 / 30);
    for (let frame = 0; frame < 144 * 6; frame++) b.advance(1 / 144);
    expect(a.run.report().distance).toBeCloseTo(b.run.report().distance, 7);
    for (const name of ['head', 'handL', 'footR', 'footL'] as const) {
      const point = a.rig.bones[name].getWorldPosition(new Vector3());
      expect(b.rig.bones[name].getWorldPosition(new Vector3()).distanceTo(point)).toBeLessThan(1e-5);
    }
    const state = a.run.report();
    a.run.dispose();
    a.run.dispose();
    expect(a.advance(2)).toEqual(state);
    b.run.dispose();
  });
});
