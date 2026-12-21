import { it, expect } from 'vitest';
import { example } from '../examples/studio/director/sample';
import { DirectorRun, readDirector } from '../src/experimental/director';
import {
  directorProgressKey,
  unlocked,
  recordDirectorProgress,
  readDirectorProgress,
  type DirectorProgress,
} from '../src/experimental/directorCampaign';
it('saves each completed objective, unlocks dependent missions once and preserves earlier checkpoints on failure', () => {
  const p = example();
  let progress: DirectorProgress = { completed: [] };
  expect(p.missions.map((m) => unlocked(m, progress))).toEqual([true, false, false]);
  for (const m of p.missions) {
    const run = new DirectorRun(m);
    expect(unlocked(m, progress)).toBe(true);
    for (const g of m.goals) {
      run.step(g.hold || 0.1, { ...g, dead: false, wrecked: false, driving: true, speed: 0, stars: 0 });
      const raw = recordDirectorProgress(progress, run);
      progress = readDirectorProgress(p, JSON.stringify(raw));
      expect(progress).toEqual(raw);
      if (!run.complete) expect(progress.checkpoint?.index).toBe(run.index);
    }
    expect(run.complete).toBe(true);
    expect(recordDirectorProgress(progress, run)).toBe(progress);
  }
  expect(progress).toEqual({ completed: ['deck', 'diner', 'signal'] });
});
it('blocks missing IDs and dependency cycles', () => {
  const p = example();
  for (const id of ['deck', 'diner', 'missing']) {
    p.missions[0].requires = [id];
    expect(() => readDirector(JSON.stringify(p))).toThrow(/dependency/);
  }
});
it('ignores damaged saves, stale locks and out-of-bounds resume points', () => {
  const p = example();
  for (const s of [
    '{',
    '{"completed":["signal"]}',
    '{"completed":["deck","deck"]}',
    '{"completed":[],"checkpoint":{"id":"deck","index":9,"elapsed":0}}',
  ])
    expect(readDirectorProgress(p, s)).toEqual({ completed: [] });
  const run = new DirectorRun(p.missions[0]);
  run.step(121, { x: 0, z: 6, dead: false, wrecked: false, driving: true, speed: 0, stars: 0 });
  expect(recordDirectorProgress({ completed: [] }, run)).toEqual({ completed: [] });
});
it('isolates progress by project revision and world', () => {
  const p = example(),
    key = directorProgressKey(p, 'testlake');
  expect(directorProgressKey(p, 'city')).not.toBe(key);
  p.missions[0].reward++;
  expect(directorProgressKey(p, 'testlake')).not.toBe(key);
});
