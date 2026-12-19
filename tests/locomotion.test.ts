import { expect, test } from 'vitest';
import { Object3D, AnimationClip, NumberKeyframeTrack, Vector3 } from 'three';
import { FootLock, locomotion } from '../src/experimental/locomotion';

test('dedicated mixer synchronizes different durations with one contact per half cycle', () => {
  const clip = (duration: number, x: number) =>
    new AnimationClip(String(x), duration, [new NumberKeyframeTrack('.position[x]', [0, duration], [0, x])]);
  for (const hz of [30, 60, 120]) {
    const root = new Object3D();
    const mixer = locomotion(root, [clip(1, 2), clip(0.5, 4)], [1, 3]);
    const events = [];
    for (let i = 0; i < hz * 2; i++) {
      events.push(...mixer.step(2, 1 / hz));
      if (i === hz / 2 - 1) expect(root.position.x).toBeCloseTo(2.25);
    }
    expect(events).toEqual(['left', 'right', 'left', 'right', 'left', 'right']);
    mixer.dispose();
    expect(root.position.x).toBe(0);
  }
  expect(() => locomotion(new Object3D(), [new AnimationClip('bad', 0, [])], [1])).toThrow();
});
test('stance follows a fixed point through pole crossing and resets on ownership change', () => {
  const lock = new FootLock();
  for (let i = -10; i <= 10; i++) {
    const hip = new Vector3(i / 100, 1, 0);
    const pose = lock.sample(
      'animation',
      true,
      hip,
      new Vector3(i / 10, 0, 0),
      new Vector3(hip.x, 1, -i / 10),
      1,
      1,
    )!;
    expect(pose.end.distanceTo(new Vector3(-1, 0, 0))).toBeLessThan(1e-9);
    expect(pose.joint.z).toBeGreaterThan(0);
    expect(pose.joint.distanceTo(hip)).toBeCloseTo(1);
  }
  const v = new Vector3();
  expect(lock.sample('physics', true, v, v, v, 1, 1)).toBeNull();
  expect(lock.sample('animation', true, v, v, v, 1, 1)?.end).toEqual(v);
});
