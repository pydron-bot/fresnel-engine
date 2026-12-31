import { it, expect } from 'vitest';
import { cost, burden, flags, runQuery, sortCost, type Pair } from '../examples/features/compare/data';

it('compares like with like without manufacturing GPU readings', () => {
  const pair: Pair = {
    on: { backend: 'WebGPU', cpu: 4.5, gpu: 0, triangles: 51 },
    off: { backend: 'WebGPU', cpu: 1, triangles: 65 },
  };
  expect(cost(pair, 'cpu', true)).toBe(3.5);
  expect(cost(pair, 'triangles', true)).toBe(-14);
  expect(cost(pair, 'gpu', true)).toBeUndefined();
  expect(cost(pair, 'gpu', false)).toBe(0);
  expect(burden(pair)).toBe('Medium (CPU)');
  expect(burden({ on: { cpu: 20 } })).toBe('');
  pair.off!.resolution = '320 × 200';
  expect(cost(pair, 'cpu', true)).toBeUndefined();
  pair.on!.resolution = pair.off!.resolution;
  pair.off!.backend = 'WebGL 2';
  expect(cost(pair, 'cpu', true)).toBeUndefined();
});
it('keeps missing values last either way and reports sustained slowdowns and interruptions', () => {
  for (const asc of [true, false]) expect(sortCost(undefined, 23, asc)).toBe(1);
  expect(flags([4, 4, 5, 10, 8, 6, 6, 7, 9], true)).toHaveLength(2);
  expect(flags([4, 4, 5, 10, 8, 6, 4, 4, 99], false)).toEqual([]);
});
it('does not change seed or tier for an off pass', () => {
  for (const [slug, key, v] of [
    ['fur', 'coatOn', '0'],
    ['open-water', 'water', 'plain'],
    ['grass', 'grass', '0'],
    ['fire-volume', 'auto', 'none'],
    ['clustered-lighting', 'lightsOn', '0'],
  ]) {
    const on = runQuery(slug, 'low', false, 'photo'),
      off = runQuery(slug, 'low', true, 'photo');
    expect(off.get(key)).toBe(v);
    off.delete(key);
    expect(off.toString()).toEqual(on.toString());
  }
});
