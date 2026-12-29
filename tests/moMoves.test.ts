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

it('keeps the curl above the floor and puts the resting cheek close to it', () => {
  const model = createMoGirl();
  const body = model.group.getObjectByName('Dream') as T.SkinnedMesh;
  const pos = body.geometry.attributes.position;
  const p = new T.Vector3();
  let end = 0;
  for (let i = 0; i <= 60; i++) {
    model.move('beaten', i / 60);
    model.group.updateMatrixWorld(true);
    let low = Infinity;
    for (let k = 0; k < pos.count; k++)
      low = Math.min(low, body.applyBoneTransform(k, p.fromBufferAttribute(pos, k)).y);
    expect(low, 'phase ' + i + '/60').toBeGreaterThan(-0.01);
    end = low;
  }
  expect(end).toBeLessThan(0.01);
  expect(model.rig.bones.head.getWorldPosition(p).y).toBeLessThan(0.26);
  expect(model.group.getObjectByName('eyes')!.scale.y).toBeLessThan(0.1);
  model.dress(false);
  expect(model.group.getObjectByName('eyes')!.scale.y).toBe(1);
  model.dispose();
});
