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
