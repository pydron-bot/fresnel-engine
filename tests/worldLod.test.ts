import { expect, test } from 'vitest';
import { WorldLod, type WorldTile, type WorldLevel } from '../src/experimental/worldLod';
import { costs, limits, terrain, size } from '../examples/stream-lab/terrain';

test('aligned vertex and index allocations exactly match each level budget and edges meet', () => {
  const geometry = ([0, 1, 2] as const).map((level) => {
    const mesh = terrain({ id: '', x: -1, z: -25600, level });
    const p = mesh.getAttribute('position'),
      c = mesh.getAttribute('color'),
      index = mesh.getIndex()!;
    expect(index.count / 3).toBe(costs[level].triangles);
    expect(p.array.byteLength + c.array.byteLength + index.array.byteLength).toBe(costs[level].bytes);
    expect([
      p.itemSize * p.array.BYTES_PER_ELEMENT,
      c.itemSize * c.array.BYTES_PER_ELEMENT,
      index.array.BYTES_PER_ELEMENT,
    ]).toEqual([12, 4, 4]);
    expect(p.array.every(Number.isFinite)).toBe(true);
    expect(index.array.every((n) => n < p.count)).toBe(true);
    return mesh;
  });
  const right = terrain({ id: '', x: 0, z: -25600, level: 2 }).getAttribute('position');
  for (const [level, n] of [48, 24, 12].entries()) {
    const p = geometry[level].getAttribute('position');
    for (let row = 0; row <= n; row++) {
      const t = (row / n) * 12,
        i = Math.floor(t);
      const a = right.getY(i * 13),
        b = right.getY(Math.min(12, i + 1) * 13);
      expect(p.getY(row * (n + 1) + n)).toBeCloseTo(a + (b - a) * (t - i), 4);
    }
  }
});

test.each(['phone', 'low', 'medium', 'high', 'ultra'] as const)(
  '%s stays within geometry and scheduling ceilings during teleports',
  (tier) => {
    const budget = limits(tier),
      active = new Set<string>();
    let current = 0,
      total = 0;
    const stream = new WorldLod(
      {
        costs,
        build(tile) {
          expect(active.has(tile.id)).toBe(false);
          active.add(tile.id);
          current += costs[tile.level].bytes;
          total += costs[tile.level].triangles;
          if (current > budget.bytes || total > budget.triangles || active.size > budget.tiles)
            throw Error('Transient overrun');
          return tile.id;
        },
        release(resource, tile) {
          expect(active.delete(resource)).toBe(true);
          current -= costs[tile.level].bytes;
          total -= costs[tile.level].triangles;
        },
      },
      budget,
    );
    for (const [x, z, frames] of [
      [0, 0, 32],
      [-1, -1, 2],
      [-320, 80, 1],
      [0, -4096000, 36],
      [15, -4096001, 34],
      [0, 0, 36],
    ]) {
      for (let i = 0; i < frames; i++) {
        const s = stream.tick(x, z);
        expect(s.bytes).toBe(current);
        expect(s.triangles).toBe(total);
        expect(s.builds).toBeLessThanOrEqual(budget.builds);
        expect(s.releases).toBeLessThanOrEqual(budget.releases);
        stream.visit((_, tile, tx, tz, visible) => {
          if (tile.x * size !== tx + s.originX || tile.z * size !== tz + s.originZ) throw Error('Grid drift');
          if (visible && Math.max(Math.abs(tx), Math.abs(tz)) > budget.radius * size) throw Error('Stale mesh');
        });
      }
      if (frames > 30) {
        const s = stream.stats;
        expect(s.resident).toBe(budget.tiles);
        expect(s.levels.every((n) => n > 0)).toBe(true);
        expect(s.builds + s.releases).toBe(0);
        expect(active.has(Math.floor(x / size) + ',' + Math.floor(z / size))).toBe(true);
      }
    }
    stream.dispose();
    stream.dispose();
    expect([active.size, current, total]).toEqual([0, 0, 0]);
    expect(() => stream.tick(0, 0)).toThrow(/disposed/);
  },
);

test('pressure degrades levels and one failed build retries after a delay', () => {
  const budget = { ...limits('phone'), tiles: 4, bytes: 4 * costs[2].bytes };
  const errors: string[] = [];
  let fail = true;
  const source = {
    costs,
    build(tile: WorldTile) {
      if (fail) {
        fail = false;
        throw Error('sample');
      }
      return tile.level;
    },
    release(_level: WorldLevel) {},
    onError(_error: unknown, tile: WorldTile) {
      errors.push(tile.id);
    },
  };
  const stream = new WorldLod(source, budget);
  expect(stream.tick(-1, 1).failed).toBe(1);
  for (let i = 0; i < 29; i++) stream.tick(-1, 1);
  expect(stream.stats.resident).toBe(3);
  expect(stream.tick(-1, 1).levels).toEqual([0, 0, 4]);
  expect(errors).toEqual(['-1,0']);
  expect(() => stream.tick(NaN, 0)).toThrow();
  expect(() => new WorldLod(source, { ...budget, bytes: 1 })).toThrow();
  expect(() => new WorldLod(source, { ...budget, builds: 0 })).toThrow();
  expect(() => new WorldLod({ ...source, costs: [costs[2], costs[1], costs[0]] }, budget)).toThrow();
  stream.dispose();
});
