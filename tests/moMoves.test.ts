import { expect, it } from 'vitest';
import { createMoGirl } from '../examples/mo-person/model';
import { seconds, type Move } from '../examples/mo-person/moves';
import * as T from 'three/webgpu';

it('poses directly from simulation progress, with immediate dash cancels, even out of order', () => {
  const model = createMoGirl();
  function pose(move: Move, t: number) {
    model.move(move, t);
    model.group.updateMatrixWorld(true);
    const matrices: number[] = [];
    model.group.traverse((o) => {
      if ((o as T.Bone).isBone) matrices.push(...o.matrixWorld.elements);
    });
    return matrices;
  }
  const dash = pose('dash', 0);
  expect(seconds.dash).toBe(0.22);
  expect(seconds.spin).toBe(0.23 * 1.25);
  expect(seconds.offer).toBe(2.5);
  for (const move of Object.keys(seconds) as Move[]) {
    const expected = pose(move, 0.5);
    expect(expected.every(Number.isFinite)).toBe(true);
    expect(pose(move, 0)).not.toEqual(expected);
    for (const t of [0, 0.23, 0.7, 1]) {
      pose(move, t);
      expect(pose('dash', 0)).toEqual(dash);
      expect(pose(move, 0.5)).toEqual(expected);
    }
  }
  expect(pose('left', 0.92)).toEqual(pose('right', 0));
  expect(pose('right', 0.92)).toEqual(pose('spin', 0));
  expect(model.group.getObjectByName('leaf')!.scale.x).toBe(1);
  model.move('throw', 0);
  expect(model.group.getObjectByName('leaf')!.scale.x).toBe(0);
  model.move('dash', 0, true);
  expect(model.group.getObjectByName('leaf')!.scale.x).toBe(0);
  model.move('catch', 0);
  expect(model.group.getObjectByName('leaf')!.scale.x).toBe(1);
  model.dispose();
});
