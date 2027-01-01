import { expect, it } from 'vitest';
import { startReport, type BootRecord } from '../examples/curbside-city/bootTimings';

const first: BootRecord = {
  map: 'city', how: 'first', total: 23_400, notes: {},
  steps: [{ step: 'prewarm', ms: 12_000, at: 20_000 }, { step: 'world', ms: 3000, at: 8000 }, { step: 'asset: cars', ms: 4000, at: 5000, parallel: true }],
};

it('says in the report how long the start took, on what, and whether the shader book was of use', () => {
  const roadShaders = { loading: 176, idle: 12, fits: 0.97, near: 3, left: 40 };
  const line = startReport({ curbsideBootTimings: [first], curbsidePage: { roadShaders } });
  expect(line).toContain('city ready after 23.4 s');
  expect(line).toContain('longest steps: prewarm 12.0 s, world 3.0 s');
  expect(line).toContain('beside them: asset: cars 4.0 s');
  expect(line).toContain('shader book: fits 97 %, 176 while loading, 12 at rest, 3 left for the towns next door, 40 in all');
  expect(startReport({})).toBe('not over');
});
