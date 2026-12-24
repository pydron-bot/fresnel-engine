/**
 * Fresnel Engine — room for a floating stick (`src/input/clearance.ts`): where to draw one so that it doesn't lie
 * under the buttons near the thumb. Pure: rectangles in, a point out.
 */
import type { Vec2 } from './stick';

export interface Box {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

const inside = (b: Box, x: number, y: number): boolean => x > b.minX && x < b.maxX && y > b.minY && y < b.maxY;
const clamp = (v: number, lo: number, hi: number): number => (hi < lo ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));

/** Move `p` to the nearest point of `area` outside every box. False, and `p` only kept in `area`, when there is none. */
export function nearestClear(p: Vec2, area: Box, boxes: readonly Box[]): boolean {
  const x = (p.x = clamp(p.x, area.minX, area.maxX));
  const y = (p.y = clamp(p.y, area.minY, area.maxY));
  // The nearest point out of a pile of upright rectangles is level with where one is, or on a corner of their edges.
  const xs = [x], ys = [y];
  for (const b of boxes) {
    for (const v of [b.minX, b.maxX]) if (v >= area.minX && v <= area.maxX) xs.push(v);
    for (const v of [b.minY, b.maxY]) if (v >= area.minY && v <= area.maxY) ys.push(v);
  }
  let best = Infinity;
  for (const cx of xs) {
    for (const cy of ys) {
      const d = (cx - x) ** 2 + (cy - y) ** 2;
      if (d >= best || boxes.some((b) => inside(b, cx, cy))) continue;
      best = d;
      p.x = cx;
      p.y = cy;
    }
  }
  return best < Infinity;
}

/**
 * Slide `p` toward (x, y) without entering a box: it follows along an edge and stops where that doesn't lead on, so
 * a stick drawn this way never jumps across a button. `p` must be clear to begin with ({@link nearestClear}).
 */
export function slideClear(p: Vec2, x: number, y: number, area: Box, boxes: readonly Box[]): void {
  for (let turn = 0; turn < 2; turn++) {
    p.x = run(p.x, clamp(x, area.minX, area.maxX), boxes, (b) => p.y > b.minY && p.y < b.maxY, 'minX', 'maxX');
    p.y = run(p.y, clamp(y, area.minY, area.maxY), boxes, (b) => p.x > b.minX && p.x < b.maxX, 'minY', 'maxY');
  }
}

/** One axis: from `from` toward `to`, up to the first box in the way. */
function run(from: number, to: number, boxes: readonly Box[], inWay: (b: Box) => boolean, min: 'minX' | 'minY', max: 'maxX' | 'maxY'): number {
  for (const b of boxes) {
    if (!inWay(b)) continue;
    if (from <= b[min] && to > b[min]) to = b[min];
    else if (from >= b[max] && to < b[max]) to = b[max];
  }
  return to;
}
