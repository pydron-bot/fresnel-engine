/** Numbers from places: the same every time, so the baked garden is too. */
export type V3 = [number, number, number];
export const mixN = (a: number, b: number, t: number): number => a + (b - a) * t;
export const clampN = (v: number, lo = 0, hi = 1): number => (v < lo ? lo : v > hi ? hi : v);
export const step = (a: number, b: number, v: number): number => {
  const t = clampN((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const mix3 = (a: V3, b: V3, t: number): V3 => [mixN(a[0], b[0], t), mixN(a[1], b[1], t), mixN(a[2], b[2], t)];
export const times = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot3 = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross3 = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = (a: V3): V3 => {
  const n = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / n, a[1] / n, a[2] / n];
};
/** Some direction square to it. */
export const beside = (n: V3): V3 => unit(Math.abs(n[1]) < 0.9 ? cross3([0, 1, 0], n) : cross3([1, 0, 0], n));

export function dice(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hash(x: number, y = 0, z = 0): number {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(z | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** Smooth noise, 0 to 1. */
export function noise(x: number, y: number, z = 0): number {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), f = x - i, g = y - j, h = z - k, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g), w = h * h * (3 - 2 * h);
  const layer = (c: number): number => mixN(mixN(hash(i, j, c), hash(i + 1, j, c), u), mixN(hash(i, j + 1, c), hash(i + 1, j + 1, c), u), v);
  return mixN(layer(k), layer(k + 1), w);
}
export function fbm(x: number, y: number, z = 0, octaves = 4): number {
  let sum = 0, a = 0.5, all = 0;
  for (let o = 0; o < octaves; o++) {
    sum += a * noise(x, y, z + o * 7.3);
    all += a;
    a *= 0.5;
    x = x * 2.03 + 3.1;
    y = y * 2.03 + 1.7;
    z *= 2.03;
  }
  return sum / all;
}
/** Irregular cells: which one, and how far to the edge of it in cells. */
export function cells(x: number, y: number, seed = 0): { id: number; edge: number; dx: number; dy: number } {
  const i = Math.floor(x), j = Math.floor(y);
  let d1 = 9, d2 = 9, id = 0, dx = 0, dy = 0;
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
    const ci = i + a, cj = j + b, px = ci + 0.15 + 0.7 * hash(ci, cj, seed), py = cj + 0.15 + 0.7 * hash(ci, cj, seed + 91), d = Math.max(Math.hypot(px - x, py - y), Math.max(Math.abs(px - x), Math.abs(py - y)) * 1.08);
    if (d < d1) {
      d2 = d1;
      d1 = d;
      id = Math.floor(hash(ci, cj, seed + 17) * 1e6);
      dx = x - px;
      dy = y - py;
    } else if (d < d2) d2 = d;
  }
  return { id, edge: d2 - d1, dx, dy };
}
