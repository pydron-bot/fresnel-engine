import { describe, expect, it } from 'vitest';
import {
  floorPlan,
  approach,
  overlaps,
  walkable,
  walkerWidth,
  type FloorPlan,
  type Point,
} from '../src/experimental/buildings/rooms';

// Independent of the walker's collision loop. Expand every rectangle by half the
// body and fill the remaining 10 cm cells from the exterior. Four neighbours only.
function missing(p: FloorPlan) {
  const pitch = 10;
  const cols = Math.ceil(p.width * pitch) + 1,
    rows = Math.ceil((p.depth + 1.2) * pitch);
  const cell = (a: Point) => Math.round(a.x * pitch) + Math.round((a.z + 1.2) * pitch) * cols;
  const mark = new Uint8Array(rows * cols);
  for (const b of [...p.items, ...p.walls]) {
    const dx = (b.w + walkerWidth) / 2,
      dz = (b.d + walkerWidth) / 2;
    const left = Math.max(0, Math.floor((b.x - dx) * pitch + 1e-6) + 1);
    const right = Math.min(cols, Math.ceil((b.x + dx) * pitch - 1e-6));
    for (
      let j = Math.max(0, Math.floor((b.z + 1.2 - dz) * pitch + 1e-6) + 1);
      j < rows && j < (b.z + 1.2 + dz) * pitch - 1e-6;
      j++
    )
      mark.fill(1, j * cols + left, j * cols + right);
  }
  const queue = new Int32Array(mark.length);
  let read = 0,
    end = 0;
  function add(i: number) {
    if (mark[i] === 0) {
      queue[end++] = i;
      mark[i] = 2;
    }
  }
  add(cell(p.entry));
  while (read < end) {
    const i = queue[read++];
    if (i % cols) add(i - 1);
    if (i % cols !== cols - 1) add(i + 1);
    add(i - cols);
    add(i + cols);
  }
  return [...p.doors, ...p.rooms, ...p.items.map(approach)].filter((a) => mark[cell(a)] !== 2);
}
describe('one floor, a clear 80 cm route', () => {
  for (const kind of ['motel', 'diner'] as const)
    it('walks from the street to every ' + kind + ' room and furnishing in 200 plans', () => {
      const variety = new Set<string>();
      for (let seed = 0; seed < 200; seed++) {
        const p = floorPlan(kind, seed);
        variety.add(JSON.stringify(p.items));
        for (const a of p.rooms) {
          if (
            Math.abs(a.x - a.bounds.x) + 0.4 > a.bounds.w / 2 ||
            Math.abs(a.z - a.bounds.z) + 0.4 > a.bounds.d / 2
          )
            throw Error('Room target out of bounds');
        }
        const failed = missing(p);
        if (failed.length) throw Error(kind + ' ' + seed + ' blocked ' + JSON.stringify(failed));
        for (const a of p.items) {
          for (const b of [...p.items, ...p.walls])
            if (a !== b && (overlaps(a, b) || overlaps(approach(a), b)))
              throw Error(kind + ' ' + seed + ' overlap ' + JSON.stringify([a, b]));
        }
        for (const w of p.windows)
          if (
            p.walls.filter((b) => Math.abs(b.z - w.z) < 0.001 && Math.abs(b.x - w.x) + w.width / 2 < b.w / 2)
              .length !== 1
          )
            throw Error('window crosses an opening');
        if (!p.doors.every((d) => walkable(p, d.x, d.z))) throw Error('blocked door');
      }
      expect(variety.size).toBe(200);
    });
  it('seats the front row at windows on both sides of the entrance', () => {
    const p = floorPlan('diner', 17);
    const booths = p.items.filter((a) => a.kind === 'booth');
    expect(booths.length).toBeGreaterThanOrEqual(7);
    for (const booth of booths) {
      expect(booth.access).toBe('z');
      expect(p.windows.some((w) => w.z === 0 && w.x === booth.x)).toBe(true);
    }
    expect(booths.some((b) => b.x < p.entry.x)).toBe(true);
    expect(booths.some((b) => b.x > p.entry.x)).toBe(true);
  });
  it('rebuilds the identical plan and refuses an impossible shell', () => {
    expect(floorPlan('diner', 92)).toEqual(floorPlan('diner', 92));
    expect(() => floorPlan('diner', 3, { width: 4, depth: 7 })).toThrow();
  });
  it('detects a blocked entry even with a connected room graph', () => {
    const p = floorPlan('motel', 16);
    p.walls.push({ ...p.doors[0], w: 1.5, d: 0.2 });
    expect(missing(p).length).toBeGreaterThan(0);
    expect(walkable(p, p.entry.x, 0)).toBe(false);
  });
  it('fits the smallest and largest supported footprints', () => {
    for (const [kind, width, depth] of [
      ['diner', 15, 8],
      ['diner', 24, 12],
      ['motel', 4.6, 7.8],
      ['motel', 6, 10],
    ] as const) {
      for (let seed = 0; seed < 16; seed++) expect(missing(floorPlan(kind, seed, { width, depth }))).toEqual([]);
    }
  });
});
