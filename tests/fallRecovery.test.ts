import { it, expect } from 'vitest';
import { createFallRecovery } from '../src/kits/characters/fallRecovery';

it.each([true, false])('requires actual support after a physical knockdown with rise assist %s', (lift) => {
  const demo = createFallRecovery(lift);
  const phases = new Set<string>();
  for (let i = 0; i < 480; i++) {
    demo.update(1 / 60);
    const r = demo.report();
    phases.add(r.phase);
    if (!lift || !r.attempted) expect(r.assistJ).toBe(0);
    if (r.recovered) expect(r.y).toBeGreaterThan(0.8);
  }
  for (const phase of ['Step', 'Stumble', 'Fall', 'Down', 'Push up', 'Rise']) expect(phases.has(phase)).toBe(true);
  expect(demo.report()).toMatchObject({ elapsed: 8, down: true, landed: true, attempted: true, recovered: lift });
  if (lift) expect(demo.report().assistJ).toBeGreaterThan(0);
});

it('bounds stall catch-up and keeps recovery independent of frame grouping', () => {
  const a = createFallRecovery();
  const b = createFallRecovery();
  for (const dt of [NaN, 0, Infinity, -1]) a.update(dt);
  a.update(9);
  for (let i = 0; i < 4; i++) b.update(1 / 60);
  expect(a.report()).toEqual(b.report());
  for (let i = 0; i < 240; i++) {
    a.update(1 / 30);
    for (let j = 0; j < 4; j++) b.update(1 / 120);
  }
  expect(a.report()).toEqual(b.report());
});
