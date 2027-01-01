import { readFileSync } from 'node:fs';
import { person } from '../examples/studio/motion/actor';
import { handCheck } from '../examples/studio/motion/handCheck';
import { expect, it } from 'vitest';
import { Vector3 } from 'three';
import { ANIM_STRIDE } from '../src/animation';
import { HUMANOID_BONES, HumanoidPoser, type HumanoidBone } from '../src/assets/humanoid';
import { readJoints } from '../examples/studio/motion/readJoints';
import { bakeTake, cutTake, whole, type Take } from '../examples/studio/motion/take';
import { dims, skeleton, checkMotion, walkingGraph } from '../examples/studio/motion/document';

const fixture = (file: string) => JSON.parse(readFileSync(file, 'utf8'));
const sedan = fixture('examples/curbside-city/people/boardFromVideo.json');
const hips = ANIM_STRIDE * skeleton.indexOf('hips');
function joint(take: Take, i: number, name: HumanoidBone) {
  const { rig } = new HumanoidPoser(dims);
  skeleton.write(take.poses[i], skeleton.bind(rig.root));
  return rig.bones[name].getWorldPosition(new Vector3());
}
function motion(data: Take) {
  const file = walkingGraph();
  file.clips.push(bakeTake(data, 'New take'));
  file.layers[0].states[file.layers[0].start].motion = 'New take';
  checkMotion(file);
  return file;
}
it('reads both seat heights, leaves the root path independent and preserves source poses', () => {
  const [normal, low] = readJoints(sedan);
  expect(normal.fps).toBe(24);
  expect(normal.poses.length).toBe(sedan.way.length);
  expect(joint(normal, 0, 'hips').toArray()).toEqual(sedan.way[0]);
  expect(joint(low, low.poses.length - 1, 'hips').y).toBe(sedan.low.hips.at(-1));
  const before = structuredClone(normal.poses);
  const cut = cutTake(normal, { first: 6, last: 30, speed: 2, fadeIn: 0.1, fadeOut: 0.1, pins: [] });
  expect(cut.duration).toBe(0.5);
  expect(cut.poses.length).toBe(25);
  expect(cut.poses[0][hips + 1]).toBeCloseTo(dims.hipY, 6);
  expect(cut.poses.at(-1)![hips + 1]).toBeCloseTo(dims.hipY, 6);
  expect(cut.poses[12]).toEqual(normal.poses[18]);
  expect(normal.poses).toEqual(before);
  const [saved] = readJoints(motion(cut));
  expect(joint(saved, 12, 'handL').distanceTo(joint(normal, 18, 'handL'))).toBeLessThan(0.0001);
});
it('reads the converted sit, stand, pickup and car files including their separate parts', () => {
  for (const [key, n] of [
    ['sit', 3],
    ['apple', 1],
    ['car', 2],
  ] as const) {
    const takes = readJoints(fixture('docs/proof/j336/' + key + '-video.motion.json'));
    expect(takes).toHaveLength(n);
    for (const t of takes) {
      expect(t.fps).toBeCloseTo(24, 2);
      expect(t.poses.every((p) => p.every(Number.isFinite))).toBe(true);
      motion(t);
    }
  }
});
it('pins the wrist and ankle independently in scene space even when the start is cut away', () => {
  const source = readJoints(sedan)[0];
  const pose = source.poses[17];
  const t = {
    name: 'Shift',
    fps: 24,
    poses: Array.from({ length: 10 }, (_, i) => {
      const p = pose.slice();
      p[hips + 1] -= 0.002 * i;
      return p;
    }),
  };
  const cut = cutTake(t, {
    ...whole(t),
    first: 2,
    pins: [
      { limb: 'armL', from: 0, to: 6 },
      { limb: 'legR', from: 1, to: 7 },
    ],
  });
  for (const [key, start, end] of [
    ['handL', 0, 6],
    ['footR', 1, 7],
  ] as const) {
    const origin = joint(t, start, key);
    for (let i = 2; i <= end; i++) expect(joint(cut, i - 2, key).distanceTo(origin)).toBeLessThan(0.002);
    expect(joint(cut, 7, key).distanceTo(origin)).toBeGreaterThan(0.01);
  }
  t.poses[9][hips] += 1;
  const miss = cutTake(t, { ...whole(t), pins: [{ limb: 'legL', from: 1, to: 9 }] });
  expect(miss.misses[9]).toBeGreaterThan(0.1);
  expect(joint(miss, 9, 'footL').distanceTo(joint(miss, 9, 'shinL'))).toBeCloseTo(dims.offsets.footL.length(), 6);
});
it('fits both debug joints and visible metre landmarks onto the standard proportions', () => {
  const rig = new HumanoidPoser(dims).rig;
  const frame = Object.fromEntries(
    HUMANOID_BONES.map((n) => [n, rig.bones[n].getWorldPosition(new Vector3()).toArray()]),
  );
  const [t] = readJoints({ frames: [frame, frame] });
  expect(joint(t, 0, 'hips').y).toBeCloseTo(dims.hipY);
  const meters = Array.from({ length: 33 }, () => [0, 0, 0, 1]);
  for (const [id, k] of Object.entries({
    11: 'upperArmL',
    12: 'upperArmR',
    13: 'lowerArmL',
    14: 'lowerArmR',
    15: 'handL',
    16: 'handR',
    23: 'thighL',
    24: 'thighR',
    25: 'shinL',
    26: 'shinR',
    27: 'footL',
    28: 'footR',
  })) {
    const [x, y, z] = frame[k];
    meters[Number(id)] = [x, -y, -z, 1];
  }
  const raw = { fps: 30, frames: Array.from({ length: 12 }, () => ({ meters: structuredClone(meters) })) };
  raw.frames[4].meters[15] = [50, 50, 50, 0];
  const [shot] = readJoints(raw);
  expect(joint(shot, 4, 'handL').distanceTo(joint(shot, 0, 'handL'))).toBeLessThan(0.001);
  expect(joint(shot, 0, 'footR').y).toBeCloseTo(dims.ankle, 2);
  motion(shot);
});
it('rejects bad input, degenerate cuts, overlapping contacts and impossible durations', () => {
  const t = readJoints(sedan)[0];
  for (const input of [
    {},
    { fps: 0, frames: [{}, {}] },
    { ...sedan, turns: {} },
    { frames: [{ meters: [] }, {}] },
    { frames: [{}, {}] },
  ])
    expect(() => readJoints(input)).toThrow();
  const pin = { limb: 'armL' as const, from: 0, to: 2 };
  for (const patch of [{ first: 3, last: 3 }, { speed: 0 }, { fadeIn: 100 }, { pins: [pin, pin] }])
    expect(() => cutTake(t, { ...whole(t), ...patch })).toThrow();
});

it('marks an embedded left hand on the skinned Studio jacket and clears it when moved away', () => {
  const actor = person(walkingGraph());
  try {
    const check = handCheck(actor.skin);
    skeleton.write(skeleton.rest, skeleton.bind(actor.model));
    actor.model.updateMatrixWorld(true);
    const hand = actor.model.getObjectByName('handL')!;
    hand.position.x += 1;
    actor.model.updateMatrixWorld(true);
    expect(check().some((h) => h.side === 'Left')).toBe(false);
    const chest = actor.model.getObjectByName('chest')!.getWorldPosition(new Vector3());
    chest.y += 0.12;
    hand.position.copy(hand.parent!.worldToLocal(chest));
    actor.model.updateMatrixWorld(true);
    expect(check().some((h) => h.side === 'Left')).toBe(true);
  } finally {
    actor.dispose();
  }
});
