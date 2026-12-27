import { expect, it } from 'vitest';
import { newCurbsideTown } from '../examples/studio/curbsideMaker';
import { actors, destinations, switchKind } from '../examples/studio/jobFields';
import { addActivity, jobStep, stepTypes } from '../examples/studio/curbsideTasks';
import { encodeMap, readMap } from '../examples/curbside-city/workshop/roads';
function town() {
  const m = newCurbsideTown('Beach', () => false);
  addActivity(m, 'jobs', [20, 5]);
  return m;
}
it('creates every objective through the same change used by the picker, with valid unique targets', () => {
  const m = town(),
    job = m.content.jobs[0];
  job.steps = stepTypes.map(() => jobStep('goto', [0, 0]));
  stepTypes.forEach((kind, k) => switchKind(job, k, kind, [k, 5]));
  const c = readMap(encodeMap(m)).content,
    copy = c.jobs[0];
  expect(copy.steps.map((s) => s.kind)).toEqual(stepTypes);
  expect(copy.steps).toHaveLength(12);
  const tags = actors(copy).map((a) => a.tag);
  expect(new Set(tags).size).toBe(4);
  copy.steps.forEach((s, k) => {
    if (s.tag || s.tags || Array.isArray(s.points) || s.near) expect(destinations(c, copy, k)).toEqual([[k, 5]]);
  });
});
it('preserves the cast, cues, deadline and path across objective edits', () => {
  const m = town(),
    j = m.content.jobs[0];
  switchKind(j, 0, 'pickup', [5, 6]);
  j.steps[0].timer = 20;
  j.steps[0].done = [{ do: 'board', tag: 'person1' }];
  j.steps.push({ kind: 'pickup', text: 'Find the passenger', tag: 'person1' });
  switchKind(j, 0, 'collect', [1, 2]);
  j.steps[0].points = [
    [1, 2],
    [3, 4],
  ];
  switchKind(j, 0, 'race', [0, 0]);
  const c = readMap(encodeMap(m)).content;
  expect(c.jobs[0].steps[0]).toMatchObject({
    timer: 20,
    points: [
      [1, 2],
      [3, 4],
    ],
    done: [{ do: 'board', tag: 'person1' }],
  });
  expect(destinations(c, c.jobs[0], 1)).toEqual([[5, 6]]);
});
