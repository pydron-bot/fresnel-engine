import { describe, it, expect } from 'vitest';
import { DirectorRun, readDirector, type DirectorGoal } from '../src/experimental/director';
import { example } from '../examples/studio/director/sample';
const frame = { x: 0, z: 6, driving: true, speed: 3, stars: 0, wrecked: false, dead: false };
describe('Director objectives', () => {
  it('round trips authored projects and fails closed on bad inputs', () => {
    const p = example();
    expect(readDirector(JSON.stringify(p))).toEqual(p);
    for (const patch of [
      { seconds: -1 },
      { goals: [] },
      { reward: 1.2 },
      { id: '<html>' },
      { failOnWreck: 'true' },
    ])
      expect(() => readDirector(JSON.stringify({ ...p, missions: [{ ...p.missions[0], ...patch }] }))).toThrow();
    expect(() => readDirector(JSON.stringify({ ...p, missions: p.missions.concat(p.missions) }))).toThrow();
  });
  it('requires continuous parking and finishes once', () => {
    const run = new DirectorRun(example().missions[0]);
    run.step(0.1, frame);
    expect(run.index).toBe(1);
    const parked = { ...frame, x: 75, speed: 0 };
    run.step(1, parked);
    run.step(0.1, { ...parked, speed: -3 });
    run.step(1, parked);
    expect(run.reward).toBe(0);
    run.step(1, parked);
    run.step(200, frame);
    expect(run.reward).toBe(250);
    expect(run.failure).toBe('');
  });
  it.each([
    ['drive', { driving: false }],
    ['walk', { driving: true }],
    ['escape', { stars: 1 }],
    ['reach', { x: 50 }],
    ['stop', { speed: -4 }],
  ] as const)('gates %s', (kind, bad) => {
    const m = example().missions[0];
    m.goals = [{ ...m.goals[0], kind } as DirectorGoal];
    const run = new DirectorRun(m);
    run.step(1, { ...frame, ...bad });
    expect(run.complete).toBe(false);
    run.step(1, { ...frame, driving: kind !== 'walk', speed: 0 });
    expect(run.complete).toBe(true);
  });
  it('prevents rewards after death, timeout or wreck', () => {
    for (const bad of [{ dead: true }, { wrecked: true }, {}]) {
      const run = new DirectorRun(example().missions[0]);
      run.step(Object.keys(bad).length ? 1 : 120, { ...frame, ...bad });
      expect(run.failure).toBeTruthy();
      expect(run.reward).toBe(0);
    }
  });
});

import { validateStory, unusedLines } from '../src/experimental/directorStory';
describe('Director dialogue', () => {
  it('detects unused lines and rejects an inescapable branch', () => {
    const lines = example().missions[0].story!;
    expect(unusedLines(lines)).toEqual([]);
    lines[0].choices.pop();
    expect(unusedLines(lines)).toEqual([2]);
    lines[1].choices[0].next = 0;
    expect(() => validateStory(lines, 2)).toThrow(/path/);
    lines[1].choices.push({ next: null, text: 'Go' });
    validateStory(lines, 2);
  });
  it('checks destination indices and selected objective', () => {
    const lines = example().missions[0].story!;
    expect(() => validateStory(lines, 1)).toThrow(/objective/);
    lines[0].choices[0].next = 99;
    expect(() => validateStory(lines, 2)).toThrow(/destination/);
  });
});
