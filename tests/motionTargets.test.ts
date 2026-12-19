import { describe, expect, test } from 'vitest';
import { AnimationClip, NumberKeyframeTrack, Object3D, Quaternion, Vector3 } from 'three';
import { LimbLock, locomotion } from '../src/experimental/locomotion';
import {
  constrainOrientation,
  smoothBlendWeights,
  solveTwoBoneConstrained,
  stabilizePole,
} from '../src/experimental/motion';

const makeClip = (name: string, duration: number, endX: number) =>
  new AnimationClip(name, duration, [
    new NumberKeyframeTrack('.position[x]', [0, duration], [0, endX]),
  ]);

describe('authored contact markers and smooth blend transitions', () => {
  test('emits authored normalized contact markers identically across 30, 60 and 120 Hz', () => {
    const markers = [
      [
        { phase: 0.25, event: 'walk-left' },
        { phase: 0.75, event: 'walk-right' },
      ],
      [
        { phase: 0.2, event: 'run-left' },
        { phase: 0.6, event: 'run-right' },
        { phase: 1.0, event: 'run-push' },
      ],
    ];
    for (const hz of [30, 60, 120]) {
      const root = new Object3D();
      const ctrl = locomotion(root, [makeClip('walk', 1, 2), makeClip('run', 0.5, 4)], [1, 3], {
        markers,
        markerPolicy: 'dominant',
      });
      const events: string[] = [];
      for (let i = 0; i < hz * 2; i++) {
        events.push(...ctrl.step(1.2, 1 / hz));
      }
      expect(events).toEqual(['walk-left', 'walk-right', 'walk-left', 'walk-right']);
      expect(ctrl.phase()).toBeGreaterThanOrEqual(0);
      expect(ctrl.phase()).toBeLessThan(1);
      ctrl.dispose();
    }
  });

  test('validates authored markers and blend options', () => {
    const root = new Object3D();
    const clip = makeClip('walk', 1, 1);
    expect(() => locomotion(root, [clip], [1], { markers: [] })).toThrow(RangeError);
    expect(() =>
      locomotion(root, [clip], [1], { markers: [[{ phase: 0, event: 'left' }]] }),
    ).toThrow(RangeError);
    expect(() =>
      locomotion(root, [clip], [1], { markers: [[{ phase: 1.1, event: 'left' }]] }),
    ).toThrow(RangeError);
    expect(() =>
      locomotion(root, [clip], [1], { markers: [[{ phase: 0.5, event: '' }]] }),
    ).toThrow(RangeError);
    expect(() => locomotion(root, [clip], [1], { blendDuration: -0.1 })).toThrow(RangeError);
  });

  test('smoothBlendWeights is frame-rate independent and always sums to 1', () => {
    const run = (hz: number) => {
      let w = [1, 0];
      const steps = hz;
      for (let i = 0; i < steps; i++) {
        w = smoothBlendWeights(w, [0, 1], 1 / hz, 0.25);
        expect(w[0] + w[1]).toBeCloseTo(1, 12);
        expect(w[0]).toBeGreaterThanOrEqual(0);
        expect(w[1]).toBeGreaterThanOrEqual(0);
      }
      return w;
    };
    const w30 = run(30);
    const w60 = run(60);
    const w120 = run(120);
    expect(w30[1]).toBeCloseTo(w60[1], 10);
    expect(w60[1]).toBeCloseTo(w120[1], 10);
    expect(smoothBlendWeights([1, 0], [0, 2], 0, 0)).toEqual([0, 1]);
  });

  test('locomotion smoothly transitions weights and switches dominant markers on interrupted speed change', () => {
    const root = new Object3D();
    const ctrl = locomotion(root, [makeClip('walk', 1, 2), makeClip('run', 0.5, 4)], [1, 3], {
      blendDuration: 0.2,
      markers: [
        [{ phase: 0.5, event: 'walk-step' }],
        [{ phase: 0.5, event: 'run-step' }],
      ],
      markerPolicy: 'dominant',
    });
    // First step initializes immediately at walk
    expect(ctrl.step(1, 0)).toEqual([ ]);
    expect(ctrl.weights()).toEqual([1, 0]);

    // Jump target to run; weights should transition smoothly without snapping
    ctrl.step(3, 1 / 60);
    const mid = ctrl.weights();
    expect(mid[0]).toBeGreaterThan(0.8);
    expect(mid[1]).toBeGreaterThan(0);
    expect(mid[0] + mid[1]).toBeCloseTo(1, 12);

    // Interrupt back to walk before reaching full run
    for (let i = 0; i < 60; i++) ctrl.step(1, 1 / 60);
    expect(ctrl.weights()[0]).toBeGreaterThan(0.99);

    // Now blend all the way toward run and verify dominant marker switches
    const events: string[] = [];
    for (let i = 0; i < 120; i++) events.push(...ctrl.step(3, 1 / 60));
    expect(events).toContain('run-step');
    ctrl.dispose();
  });

  test('markerPolicy "all" emits markers from every weighted clip', () => {
    const root = new Object3D();
    const ctrl = locomotion(root, [makeClip('a', 1, 1), makeClip('b', 1, 2)], [0, 2], {
      markers: [
        [{ phase: 0.5, event: 'a-contact' }],
        [{ phase: 0.5, event: 'b-contact' }],
      ],
      markerPolicy: 'all',
    });
    const events = ctrl.step(1, 0.6);
    expect(events).toEqual(['a-contact', 'b-contact']);
    ctrl.dispose();
  });
});

describe('stable pole, constrained orientation and LimbLock handoff', () => {
  test('stabilizePole avoids NaNs and hemisphere flips across collinear singularities', () => {
    const root = new Vector3(0, 1, 0);
    const target = new Vector3(0, 0, 0);
    const initial = stabilizePole(root, target, new Vector3(0, 0.5, 1));
    expect(initial.length()).toBeCloseTo(1, 12);

    // Collinear pole keeps previous bend direction
    const collinear = stabilizePole(root, target, new Vector3(0, 0.5, 0), initial);
    expect(collinear.dot(initial)).toBeGreaterThan(0.999);

    // Flipped pole across the axis is stabilized back to the previous hemisphere
    const flipped = stabilizePole(root, target, new Vector3(0, 0.5, -1), initial);
    expect(flipped.dot(initial)).toBeGreaterThan(0.999);

    // Zero-length target returns a finite unit vector
    const zero = stabilizePole(root, root.clone(), root.clone());
    expect(Number.isFinite(zero.x)).toBe(true);
    expect(zero.length()).toBeCloseTo(1, 12);
  });

  test('constrainOrientation enforces shortest-arc cone limit without mutating inputs', () => {
    const rest = new Quaternion();
    const target = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI * 0.75);
    const targetCopy = target.clone();
    const clamped = constrainOrientation(target, rest, Math.PI / 4);
    expect(target.equals(targetCopy)).toBe(true);
    expect(clamped.angleTo(rest)).toBeCloseTo(Math.PI / 4, 6);

    // Equivalent negated quaternion (double cover) produces the same bounded angle
    const negated = new Quaternion(-target.x, -target.y, -target.z, -target.w);
    const clampedNeg = constrainOrientation(negated, rest, Math.PI / 4);
    expect(clampedNeg.angleTo(rest)).toBeCloseTo(Math.PI / 4, 6);
    expect(clampedNeg.angleTo(clamped)).toBeLessThan(1e-6);

    // Zero limit returns exact rest orientation
    expect(constrainOrientation(target, rest, 0).angleTo(rest)).toBeLessThan(1e-9);
    expect(() => constrainOrientation(new Quaternion(0, 0, 0, 0), rest, 1)).toThrow(RangeError);
  });

  test('solveTwoBoneConstrained preserves lengths and reports reach clamping', () => {
    const root = new Vector3(0, 1, 0);
    const far = new Vector3(5, 1, 0);
    const res = solveTwoBoneConstrained(root, far, new Vector3(0, 2, 0), 1.2, 0.8);
    expect(res.clamped).toBe(true);
    expect(res.reachRatio).toBeCloseTo(2.5, 6);
    expect(res.joint.distanceTo(root)).toBeCloseTo(1.2, 6);
    expect(res.end.distanceTo(res.joint)).toBeCloseTo(0.8, 6);

    // Over-folded target with unequal bone lengths clamps to |a - b|
    const close = new Vector3(0.1, 1, 0);
    const folded = solveTwoBoneConstrained(root, close, new Vector3(0, 2, 0), 1.2, 0.8);
    expect(folded.clamped).toBe(true);
    expect(folded.end.distanceTo(root)).toBeCloseTo(0.4, 6);
    expect(folded.joint.distanceTo(root)).toBeCloseTo(1.2, 6);
    expect(folded.end.distanceTo(folded.joint)).toBeCloseTo(0.8, 6);
  });

  test('LimbLock supports moving hand targets with constrained orientation and clean physics handoff', () => {
    const lock = new LimbLock();
    const shoulder = new Vector3(0, 1.5, 0);
    const rest = new Quaternion();
    const overRotated = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2);

    const first = lock.sample(
      'animation',
      true,
      shoulder,
      new Vector3(0.8, 1.5, 0.4),
      new Vector3(0, 1.0, -1),
      0.6,
      0.6,
      {
        followTarget: true,
        targetOrientation: overRotated,
        restOrientation: rest,
        maxAngleRad: Math.PI / 6,
      },
    )!;
    expect(first.orientation!.angleTo(rest)).toBeCloseTo(Math.PI / 6, 6);
    expect(first.end.distanceTo(new Vector3(0.8, 1.5, 0.4))).toBeLessThan(1e-9);

    // Follow moving hand target through a pole flip
    const second = lock.sample(
      'animation',
      true,
      shoulder,
      new Vector3(0.6, 1.4, 0.6),
      new Vector3(0, 1.0, 1),
      0.6,
      0.6,
      { followTarget: true },
    )!;
    expect(second.end.distanceTo(new Vector3(0.6, 1.4, 0.6))).toBeLessThan(1e-9);
    expect(second.bend.dot(first.bend)).toBeGreaterThan(0);

    // Handoff to physics immediately clears ownership and cached anchor/bend state
    expect(
      lock.sample('physics', true, shoulder, new Vector3(0, 0, 0), new Vector3(0, 0, 1), 0.6, 0.6),
    ).toBeNull();

    // Returning to animation with followTarget: false anchors to the new foot target
    const footAnchor = new Vector3(0.2, 0, 0.1);
    const reacquired = lock.sample(
      'animation',
      true,
      new Vector3(0, 1, 0),
      footAnchor,
      new Vector3(0, 0.5, 1),
      0.7,
      0.7,
    )!;
    const drifted = lock.sample(
      'animation',
      true,
      new Vector3(0.1, 1, 0),
      new Vector3(9, 9, 9),
      new Vector3(0, 0.5, -1),
      0.7,
      0.7,
    )!;
    expect(reacquired.end.distanceTo(footAnchor)).toBeLessThan(1e-9);
    expect(drifted.end.distanceTo(footAnchor)).toBeLessThan(1e-9);
  });
});
