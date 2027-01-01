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

import { FEATURES } from '../examples/features/catalog';
import { shots, levels, offSwitch } from '../examples/features/compare/data';
it('has one reproducible photograph and cue for every catalog entry', () => {
  expect(Object.keys(shots).sort()).toEqual(FEATURES.map((f) => f.slug).sort());
  for (const { slug } of FEATURES) {
    const [, step, cue] = shots[slug];
    expect(Number.isInteger(step) && step > 0).toBe(true);
    expect(cue.length).toBeGreaterThan(10);
    for (const level of levels) {
      const photo = runQuery(slug, level, false, 'photo');
      expect(photo.get('tier')).toBe(level);
      expect(photo.get('seed')).toBe('17');
      photo.set('qualityRun', 'test');
      expect(photo.toString()).toBe(runQuery(slug, level, false, 'test').toString());
      if (offSwitch[slug]) {
        const baseline = runQuery(slug, level, true, 'test');
        expect(baseline.toString()).not.toBe(photo.toString());
        expect(baseline.get('tier')).toBe(level);
        expect(baseline.get('seed')).toBe('17');
      }
    }
  }
});

import { columns, hasPictures, similarSteps } from '../examples/features/compare/data';
it('keeps an image-only gallery free of empty metrics', () => {
  const photos = {
    phone: { on: { software: true, picture: 'a.webp' } },
    high: { on: { software: true, picture: 'b.webp' } },
  };
  expect(hasPictures({})).toBe(false);
  expect(hasPictures(photos)).toBe(true);
  expect(columns(photos, 'whole page')).toEqual([]);
  const measured = { high: { on: { cpu: 0, gpu: 8 }, off: { gpu: 3 } } };
  expect(columns(measured, 'feature share')).toEqual(['gpu']);
  expect(columns(measured, 'whole page')).toEqual(['gpu', 'cpu']);
  expect(columns(measured, 'off baseline')).toEqual(['gpu']);
});

it('collapses only complete chains of similar images', () => {
  const rows = Object.fromEntries(
    levels.map((t, i) => [t, { on: { picture: t + '.webp', same: levels[i - 1] } }]),
  );
  expect(similarSteps(rows)).toBe(true);
  expect(similarSteps({ ...rows, high: undefined })).toBe(false);
  expect(similarSteps({ ...rows, high: { on: { picture: 'detail.webp' } } })).toBe(false);
});

import { detailRect, rightTier } from '../examples/features/compare/data';
it('shows and compares the same part of the full photograph at either resolution', () => {
  for (const name of ['liquids', 'water-interaction', 'dream-passage']) {
    const a = detailRect(name, 1, 1)!;
    const b = detailRect(name, 960, 540)!;
    expect(b.x).toBeCloseTo(a.x * 960, 9);
    expect(b.y).toBeCloseTo(a.y * 540, 9);
    expect([b.w, b.h]).toEqual([240, 135]);
    expect(a.x).toBeGreaterThanOrEqual(0);
    expect(a.x + a.w).toBeLessThanOrEqual(1);
    expect(a.y).toBeGreaterThanOrEqual(0);
    expect(a.y + a.h).toBeLessThanOrEqual(1);
  }
  expect(detailRect('rooms', 1, 1)).toBeUndefined();
});
it('starts with Ultra only when the first visible change is there', () => {
  const same = Object.fromEntries(levels.map((t, i) => [t, { on: { same: levels[i - 1], picture: t } }]));
  expect(rightTier(same)).toBe('high');
  expect(rightTier({ ...same, ultra: { on: { picture: 'u' } } })).toBe('ultra');
  expect(rightTier({ ...same, high: { on: { picture: 'h' } } })).toBe('high');
});

import { frameCounts } from '../examples/features/compare/data';
it('shows work in a software frame without ranking it as device performance', () => {
  const sample = {
    software: true,
    draws: 3,
    triangles: 140,
    memory: 16,
    shaders: 2,
    resolution: '480 × 270',
    backend: 'WebGPU',
    compile: 99,
  };
  const frame = frameCounts(sample);
  expect(frame).toEqual({
    draws: 3,
    triangles: 140,
    memory: 16,
    shaders: 2,
    resolution: '480 × 270',
    backend: 'WebGPU',
  });
  expect(columns({ phone: { on: { software: true, frame } } }, 'whole page')).toEqual([]);
  for (const invalid of [
    { cpu: 0 },
    { gpu: 1 },
    { frames: 3 },
    { software: false },
    { draws: 1.1 },
    { memory: NaN },
    { resolution: '?' },
  ])
    expect(frameCounts({ ...sample, ...invalid })).toBeUndefined();
  expect(frameCounts({ software: true, backend: 'Canvas 2D', resolution: '320 × 160' })).toMatchObject({
    resolution: '320 × 160',
  });
});
