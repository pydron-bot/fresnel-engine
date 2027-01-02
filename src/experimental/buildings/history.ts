import type { Point } from './layout';
import type { Paint } from './surface';

/** Missing history is deliberate. Old plans keep exactly their authored colours and geometry. */
export interface History {
  built: number;
  viewed: number;
  wealth: number;
  upkeep: number;
}
export interface Historic {
  history?: History;
}
export const dates = { built: 'Year built', viewed: 'Year viewed', wealth: 'Wealth', upkeep: 'Upkeep' };
export const clocks: History = { built: 1900, viewed: 2000, wealth: 50, upkeep: 55 };
export function validateHistory(h: History) {
  if (!h || typeof h !== 'object') throw Error('Invalid building history');
  for (const key of Object.keys(dates) as (keyof History)[]) {
    const date = key === 'built' || key === 'viewed',
      v = h[key];
    if (!Number.isInteger(v) || v < (date ? 1500 : 0) || v > (date ? 2100 : 100))
      throw Error('Invalid ' + key);
  }
  if (h.viewed < h.built) throw Error('A building cannot predate its construction');
}
export function changeHistory(old: History | undefined, key: keyof History, v: number): History {
  const h = { ...(old ?? clocks), [key]: v };
  if (key === 'built') h.viewed = Math.max(v, h.viewed);
  if (key === 'viewed') h.built = Math.min(v, h.built);
  validateHistory(h);
  return h;
}

export function ageing(h: History) {
  validateHistory(h);
  const years = h.viewed - h.built;
  const period = h.built < 1800 ? 0 : h.built < 1950 ? 1 : h.built < 2050 ? 2 : 3;
  const wear = (1 - Math.exp(-years / 80)) * (1 - h.upkeep * 0.009);
  return { years, period, wear, shade: (0.78 + h.wealth * 0.0035) * (1 - wear * 0.28) };
}

type FaceWriter = (p: Point[], paint: Paint, tone: number, color: number) => void;
export const finishes = [0x995532, 0xa44832, 0x437278, 0x53b4bf];
/** Attach details to measured surfaces. No new material, texture, instance, timer or draw call. */
export function details(
  h: History,
  seed: number,
  level: number,
  budget: number,
  surfaces: Point[][],
  emit: FaceWriter,
  surfacePaints?: Paint[],
) {
  const { years, period, wear } = ageing(h);
  let state = (seed + 7) >>> 0;
  const rand = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
  const add: FaceWriter = (p, paint, tone, color) => {
    if (budget < p.length - 2) return;
    budget -= p.length - 2;
    emit(p, paint, tone, color);
  };
  const base = finishes[period];
  // A broad upward plane is a real roof slope, including the pitch of thatch.
  let roof: Point[] | undefined,
    roofPaint: Paint | undefined,
    score = 0,
    front = -Infinity,
    left = Infinity,
    right = -Infinity,
    bottom = Infinity,
    top = -Infinity;
  for (let fi = 0; fi < surfaces.length; fi++) {
    const face = surfaces[fi];
    const [a, b, c, d] = face;
    if (!d) continue;
    const area = Math.abs((b[0] - a[0]) * (d[2] - a[2]) - (b[2] - a[2]) * (d[0] - a[0]));
    const y = Math.min(a[1], b[1], c[1], d[1]);
    if (y > 2 && area > 0.6 && area * y > score) {
      score = area * y;
      roof = face;
      roofPaint = surfacePaints?.[fi];
    }
    if (face.every((q) => Math.abs(q[2] - a[2]) < 0.001)) {
      const l = Math.min(...face.map((q) => q[0])),
        r = Math.max(...face.map((q) => q[0])),
        t = Math.max(...face.map((q) => q[1]));
      if (t - y < 1.6 || r - l < 0.55 || y > 1.3) continue;
      if (a[2] > front + 0.2) {
        front = a[2];
        left = l;
        right = r;
        bottom = y;
        top = t;
      } else if (Math.abs(a[2] - front) < 0.21) {
        left = Math.min(left, l);
        right = Math.max(right, r);
        top = Math.max(top, t);
        bottom = Math.min(bottom, y);
      }
    }
  }
  if (roof && years > 12 && level < 2) {
    const [a, b, c, d] = roof;
    const at = (u: number, v: number) =>
      a.map(
        (_, k) =>
          (1 - v) * (a[k] * (1 - u) + b[k] * u) + v * (d[k] * (1 - u) + c[k] * u) + (k === 1 ? 0.047 : 0),
      ) as Point;
    for (let i = 0; i < Math.min(8, 1 + Math.floor(years / 35)); i++) {
      const u = 0.08 + rand() * 0.66,
        v = 0.06 + rand() * 0.69;
      const strawRoof = roofPaint === 'reed' || (roofPaint === undefined && period === 0);
      const tone = strawRoof
        ? Math.min(1.08, 0.85 + h.upkeep * 0.004 + (i % 2) * 0.06)
        : 0.69 + h.upkeep * 0.006;
      add(
        [at(u, v), at(u + 0.15, v), at(u + 0.15, v + 0.18), at(u, v + 0.18)],
        strawRoof ? 'reed' : 'iron',
        tone,
        strawRoof ? (i % 2 ? 0xc2ab84 : 0xd4be92) : (i % 2 ? 0x78645a : 0xa08e74),
      );
    }
  }
  if (!Number.isFinite(front)) return;
  const z = front + 0.095,
    peak = Math.min(top, 3.25),
    w = right - left;
  const rect = (
    x: number,
    y: number,
    l: number,
    t: number,
    depth: number,
    paint: Paint,
    tone: number,
    color: number,
  ) =>
    add(
      [
        [x, y, depth],
        [x + l, y, depth],
        [x + l, y + t, depth],
        [x, y + t, depth],
      ],
      paint,
      tone,
      color,
    );
  // Period-specific trim: pegged lintel, cornice, continuous lintel, projecting solar fins.
  for (let j = 0; j < period + 1; j++) {
    rect(
      left,
      peak - 0.12 - j * 0.076,
      w,
      period === 0 ? 0.14 : 0.055,
      z + j * 0.015,
      period < 2 ? 'oak' : 'iron',
      0.69 + period * 0.25,
      base,
    );
  }
  if (level === 2) return;
  // A shallow glazed side bay added by a later owner. It stays outside the central entrance.
  if (years >= 45 && w > 3.6 && budget >= 26) {
    const x = left + w * 0.09,
      span = Math.min(w * 0.24, 1.15 + h.wealth * 0.004),
      depth = 0.32 + h.wealth * 0.002;
    const a = z + depth,
      y = bottom + 0.47,
      t = Math.min(peak - 0.43, y + 1.43);
    rect(x, y, span, t - y, a, 'glass', 0.78, 0x345261);
    for (const b of [x, x + span])
      add(
        [
          [b, y, z - 0.25],
          [b, y, a],
          [b, t, a],
          [b, t, z - 0.25],
        ],
        'oak',
        0.86,
        base,
      );
    for (const b of [t, y])
      add(
        [
          [x, b, z - 0.25],
          [x, b, a],
          [x + span, b, a],
          [x + span, b, z - 0.25],
        ],
        'oak',
        0.94,
        base,
      );
    for (const b of [y, t - 0.1]) rect(x - 0.04, b, span + 0.08, 0.105, a + 0.015, 'oak', 1.2, base);
    const panes = 2 + Math.floor(h.wealth / 32);
    for (let j = 0; j <= panes; j++)
      rect(x + (j * (span - 0.046)) / panes, y, 0.046, t - y, a + 0.023, 'oak', 1.24, base);
  }
  if (wear < 0.06) return;
  const vines = 1 + Math.floor(wear * 4),
    count = Math.ceil((level ? 10 : 23) * wear);
  for (let j = 0; j < vines; j++) {
    let x = right - 0.13 - j * 0.19,
      y = Math.max(0, bottom),
      d = z + 0.08 + j * 0.013;
    for (let i = 0; i < count; i++) {
      const tx = x + (rand() - 0.55) * 0.21,
        ty = y + Math.min(0.21, (peak - 0.25) / count);
      add(
        [
          [x - 0.02, y, d],
          [x + 0.02, y, d],
          [tx + 0.02, ty, d],
          [tx - 0.02, ty, d],
        ],
        'oak',
        0.56,
        0x4e5831,
      );
      const r = (0.095 + rand() * 0.11) * (level ? 1.65 : 1),
        dx = i % 2 ? r : -r;
      add(
        [
          [x, y, d + 0.01],
          [x + dx * 0.74, y + r * 0.6, d + 0.04],
          [x + dx * 1.42, y - r * 0.51, d + 0.08],
          [x + dx * 0.51, y - r * 0.39, d + 0.035],
        ],
        'leaf',
        0.75 + rand() * 0.7,
        i % 3 ? 0x506d38 : 0x809552,
      );
      x = tx;
      y = ty;
    }
  }
}
