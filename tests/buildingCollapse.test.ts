import { describe, expect, it } from 'vitest';
import { design } from '../src/experimental/buildings/parcel';
import { collapseFrame } from '../src/experimental/buildings/collapse';
import { garagePost } from '../src/experimental/buildings/garage';

describe.each(['brick', 'garage'] as const)('%s structural spans', (kind) => {
  const r = design({ kind, floors: 5, bays: 5, width: kind === 'brick' ? 15 : 35 });
  it('has redundancy, then loses a stack, with intact neighbours', () => {
    const f = collapseFrame(r);
    expect(f.cut('post:0:0:1').map((x) => x.id)).toEqual(['post:0:0:1']);
    expect(f.cut('post:0:0:1')).toEqual([]);
    const fallen = f.cut('post:0:0:-1');
    expect(fallen.filter((p) => p.kind === 'bay').map((p) => p.floor)).toEqual(
      kind === 'brick' ? [0, 1, 2, 3, 4] : [0, 1, 2, 3],
    );
    expect(f.standing('bay:0:1')).toBe(true);
    expect(f.standing('post:1:1:1')).toBe(true);
    expect(f.standing('post:1:0:1')).toBe(false);
    expect(() => f.cut('bay:0:1')).toThrow();
  });
  it('can lose every support and replay identically', () => {
    const f = collapseFrame(r);
    const run = () => f.posts.flatMap((p) => f.cut(p.id));
    const a = run();
    expect(a.length).toBe(f.members.size);
    expect(new Set(a.map((p) => p.id)).size).toBe(a.length);
    f.reset();
    expect(run()).toEqual(a);
  });
  if (kind === 'garage')
    it('keeps the entrance clear', () => {
      const f = collapseFrame(r);
      expect(garagePost(r, 2, 1)).toBeUndefined();
      expect(f.posts.some((p) => p.id === 'post:0:2:1')).toBe(false);
    });
});

import { fallAt, rubbleFor } from '../src/experimental/buildings/rubble';

it('delays each floor and breaks it into the same pieces for the same seed', () => {
  const f = collapseFrame(design({ kind: 'brick', floors: 4 }));
  const top = f.members.get('bay:3:0')!,
    low = f.members.get('bay:0:0')!;
  expect(fallAt(low, 0.2).broken).toBe(true);
  expect(fallAt(top, 0.2).age).toBe(0);
  expect(fallAt(top, 1).distance).toBeGreaterThan(0);
  expect(fallAt(top, 3).broken).toBe(true);
  const a = rubbleFor(17, true)(top);
  expect(a.length).toBeGreaterThan(12);
  expect(a).toEqual(rubbleFor(17, true)(top));
  expect(a[0].center).not.toEqual(rubbleFor(18, true)(top)[0].center);
  for (const shard of a) {
    expect(shard.points.length % 9).toBe(0);
    for (let k = 1; k < shard.points.length; k += 3) expect(shard.points[k]).toBeGreaterThanOrEqual(0);
  }
});
