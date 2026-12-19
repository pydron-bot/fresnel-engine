import { expect, it } from 'vitest';
import { Range } from '../examples/features/roadmap/range';
import { importProject, exportProject } from '../src/experimental/project';
import { authorAndPlay, synchronize, drive } from './docs/roadmap';

it('reopens the test range and catches up after a dropped structural edit', () => {
  const range = new Range();
  expect(range.sync(false)).toMatchObject({ kind: 'baseline', count: 15 });
  expect(range.inspect().ray.hit?.id).toBe('support');
  expect(range.inspect().route.blockedReason).not.toBe('none');
  range.hit();
  expect(range.inspect().ray.hit).toBeNull();
  expect(range.inspect().route.blockedReason).toBe('none');
  expect(range.sync(true)).toMatchObject({ kind: 'delta', count: 15 });
  expect(range.sync(false).count).toBe(12);
  expect(range.client.read()).toEqual(range.document());
  const text = JSON.stringify(range.document());
  expect(exportProject(importProject(text))).toBe(text);
  range.reset();
  expect(range.sync(false).count).toBe(15);
  expect(range.debris.active()).toHaveLength(0);
});

it('runs the published developer examples through package imports', () => {
  const run = authorAndPlay();
  expect(run.ticks).toBe(60);
  expect(run.z).toBeLessThan(5);
  expect(synchronize()).toEqual(JSON.parse(run.text));
  expect(drive(30).trace).toEqual(drive(120).trace);
});
