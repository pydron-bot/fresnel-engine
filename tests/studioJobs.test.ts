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

import { newAction, newFailure } from '../examples/studio/jobActions';
it('authors every action and failure with references the map importer can resolve', () => {
  const m = town(),
    j = m.content.jobs[0],
    s = j.steps[0];
  expect(() => newFailure(j, 0, 'lost')).toThrow('car');
  expect(() => newAction(j, 0, 'start', 'board')).toThrow('person');
  for (const kind of [
    'spawnCar',
    'spawnCar',
    'spawnPed',
    'spawnPed',
    'wanted',
    'give',
    'drive',
    'board',
    'tow',
    'say',
  ] as const) {
    (s.start ??= []).push(newAction(j, 0, 'start', kind, [5, 10]));
  }
  s.done = [newAction(j, 0, 'done', 'alight')];
  for (const key of ['down', 'damaged', 'wrecked', 'lost', 'reach'] as const)
    (s.fail ??= []).push(newFailure(j, 0, key));
  const imported = readMap(encodeMap(m)).content.jobs[0].steps[0];
  expect(imported).toMatchObject(s);
  expect(imported.fail![4]).toMatchObject({ reach: 'person1', by: ['person2'] });
  expect(imported.start![8]).toMatchObject({ tag: 'car1', truck: 'car2' });
});
