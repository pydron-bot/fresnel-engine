import { describe, expect, it } from 'vitest';
import { nearestClear, slideClear, type Box } from '../src/input/clearance';

const AREA: Box = { minX: 30, maxX: 400, minY: 30, maxY: 340 };
const inside = (b: Box, p: { x: number; y: number }) => p.x > b.minX && p.x < b.maxX && p.y > b.minY && p.y < b.maxY;
const box = (minX: number, minY: number, w: number, h: number): Box => ({ minX, minY, maxX: minX + w, maxY: minY + h });

describe('a clear spot for a stick', () => {
  it('leaves a spot alone that is clear already', () => {
    const p = { x: 120, y: 300 };
    expect(nearestClear(p, AREA, [box(100, 0, 100, 200)])).toBe(true);
    expect(p).toEqual({ x: 120, y: 300 });
  });

  it('takes the shortest way out, and none that leaves the area or lands in the next box', () => {
    const p = { x: 180, y: 180 };
    nearestClear(p, AREA, [box(100, 0, 100, 200)]);
    expect(p).toEqual({ x: 180, y: 200 });
    const q = { x: 180, y: 180 };
    nearestClear(q, AREA, [box(100, 0, 100, 200), box(150, 100, 200, 160)]);
    expect(q).toEqual({ x: 150, y: 200 });
    expect(nearestClear({ x: 180, y: 180 }, AREA, [box(0, 0, 500, 500)])).toBe(false);
  });

  it('is never beaten by a spot found by looking everywhere, and sliding never enters a box', () => {
    let s = 7;
    const r = () => ((s = (s * 48271) % 2147483647) / 2147483647);
    for (let n = 0; n < 60; n++) {
      const boxes = Array.from({ length: 1 + Math.floor(r() * 5) }, () => box(r() * 350, r() * 280, 20 + r() * 150, 20 + r() * 150));
      const from = { x: 30 + r() * 370, y: 30 + r() * 310 };
      const p = { ...from };
      const found = nearestClear(p, AREA, boxes);
      let best = Infinity;
      for (let x = AREA.minX; x <= AREA.maxX; x += 5) for (let y = AREA.minY; y <= AREA.maxY; y += 5) if (!boxes.some((b) => inside(b, { x, y }))) best = Math.min(best, Math.hypot(x - from.x, y - from.y));
      if (!found) {
        expect(best).toBe(Infinity);
        continue;
      }
      expect(boxes.some((b) => inside(b, p))).toBe(false);
      expect(Math.hypot(p.x - from.x, p.y - from.y)).toBeLessThanOrEqual(best + 1e-9);
      for (let i = 0; i < 50; i++) {
        slideClear(p, r() * 450, r() * 400, AREA, boxes);
        expect(boxes.some((b) => inside(b, p))).toBe(false);
        expect(inside({ minX: AREA.minX - 1, maxX: AREA.maxX + 1, minY: AREA.minY - 1, maxY: AREA.maxY + 1 }, p)).toBe(true);
      }
    }
  });

  it('follows the thumb along the edge of a button and past it', () => {
    const p = { x: 150, y: 200 };
    const b = [box(100, 0, 100, 200)];
    slideClear(p, 150, 90, AREA, b);
    expect(p).toEqual({ x: 150, y: 200 });
    slideClear(p, 190, 90, AREA, b);
    expect(p).toEqual({ x: 190, y: 200 });
    slideClear(p, 210, 90, AREA, b);
    expect(p).toEqual({ x: 210, y: 90 });
  });
});
