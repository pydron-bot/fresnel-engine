import {
  frame,
  sample,
  thickness,
  type CottageRecipe,
  type HouseLayout,
  type Opening,
  type Point,
} from './layout';
import { Surfaces, type Paint, type Transform } from './surface';
const timber = 0.064;

function opening(m: Surfaces, f: Transform, r: CottageRecipe, o: Opening, close: boolean) {
  const { left: l, right: x, bottom: b, top: t, door } = o;
  const depth = door ? -thickness : close ? -0.095 : 0;
  const board = (
    p: Paint,
    left: number,
    base: number,
    right: number,
    top: number,
    z: number,
    out: number,
    gain = 1,
  ) => {
    if (close) m.box(f, p, left, base, right, top, z, out, gain);
    else m.plane(f, p, left, base, right, top, out, gain);
  };
  // The reveals run up to the glass, or all the way through the door.
  if (depth) {
    for (const u of [l, x]) m.face('oak', [f(u, b, depth), f(u, b, 0), f(u, t, 0), f(u, t, depth)], 0.81);
    for (const y of door ? [t] : [b, t])
      m.face('oak', [f(l, y, 0), f(x, y, 0), f(x, y, depth), f(l, y, depth)], 0.75);
  }
  const a = door ? 0.05 : 0.062;
  board('oak', l - a, b, l, t, 0, 0.064);
  board('oak', x, b, x + a, t, 0, 0.064);
  board('oak', l - a, t, x + a, t + a, 0, 0.075);
  const u = (l + x) / 2;
  if (door) {
    if (close) {
      // The open leaf is folded back along the inside wall at the left jamb.
      m.box(f, 'shutter', l - 0.055, 0.012, l - 0.006, t - 0.012, -thickness - (x - l), -thickness, 1, true);
      for (const y of [0.21, t - 0.2]) m.box(f, 'iron', l - a + 0.01, y, l - 0.005, y + 0.065, 0.064, 0.073);
    }
    return;
  }
  const w = x - l;
  m.plane(f, 'glass', l, b, x, t, depth, 1, o.floor * 31 + o.bay + o.side * 7);
  board('oak', l - a, b - 0.075, x + a, b, 0, 0.126, 1.22);
  const z = close ? depth + 0.036 : 0.018;
  board('oak', u - 0.026, b, u + 0.026, t, depth, z, 1.23);
  const rail = b + (t - b) * 0.61;
  for (const [i, j] of [
    [l, u - 0.026],
    [u + 0.026, x],
  ])
    board('oak', i, rail - 0.023, j, rail + 0.023, depth, z, 1.16);
  const sw = Math.min((w - 0.1) * 0.42, 0.32);
  for (const s of [-1, 1]) {
    const edge = s < 0 ? l - a : x + a;
    const end = edge + s * sw;
    const lo = Math.min(edge, end),
      hi = Math.max(edge, end);
    board('shutter', lo, b + 0.03, hi, t - 0.03, 0, 0.043);
    if (close) {
      for (const y of [b + 0.16, t - 0.21]) board('iron', lo, y, hi, y + 0.042, 0.043, 0.057);
      for (let i = 1; i < 3; i++)
        m.plane(f, 'dark', lo + (sw * i) / 3, b + 0.031, lo + (sw * i) / 3 + 0.009, t - 0.031, 0.044);
    }
  }
  if (o.side === 0 && !o.floor) {
    board('oak', l, b - 0.26, x, b - 0.08, 0, 0.235, 1.3);
    // Little sprays of greenery and five-petalled flecks are part of the same batch.
    const n = close ? 24 : 5;
    for (let j = 0; j < n; j++) {
      const seed = o.bay * 93 + j;
      const px = l + w * (0.05 + 0.9 * sample(r.seed, seed));
      const y = b - 0.09 + 0.14 * sample(r.seed, seed + 47);
      const z = 0.136 + 0.09 * sample(r.seed, seed + 38);
      const span = close ? 0.067 : 0.115;
      m.face(
        'leaf',
        [f(px - span, y, z), f(px, y - 0.088, z + 0.03), f(px + span, y, z), f(px - 0.02, y + 0.094, z - 0.01)],
        0.65 + sample(r.seed, seed + 92) * 0.68,
      );
      if (j % 2 === 0) {
        const dy = y + 0.03;
        m.face(
          'petal',
          [
            f(px - 0.047, dy, z + 0.038),
            f(px, dy - 0.047, z + 0.04),
            f(px + 0.047, dy, z + 0.038),
            f(px, dy + 0.047, z + 0.04),
          ],
          0.8 + 0.6 * sample(r.seed, j),
        );
      }
    }
  }
}

export function* elevations(m: Surfaces, r: CottageRecipe, p: HouseLayout, close: boolean) {
  for (const { side, length, bays, pitch } of p.sides) {
    const f = frame(r.width, r.depth, side),
      start = -length / 2;
    const member = (l: number, b: number, x: number, t: number) => {
      if (close) m.box(f, 'oak', l, b, x, t, 0, 0.076);
      else m.plane(f, 'oak', l, b, x, t, 0.03);
    };
    for (const o of p.openings.filter((o) => o.side === side)) {
      const a = start + pitch * o.bay,
        x = a + pitch;
      const y = o.floor * r.floorHeight,
        t = y + r.floorHeight;
      const plaster = (l: number, b: number, end: number, top: number) => {
        if (top > b) m.plane(f, 'lime', l, b, end, top, 0, 1 - 0.13 * r.wear - 0.04 * sample(r.seed, o.bay));
      };
      // Disjoint strips leave a real rectangular aperture, including on the back face.
      plaster(a, y, o.left, t);
      plaster(o.right, y, x, t);
      plaster(o.left, y, o.right, o.bottom);
      plaster(o.left, o.top, o.right, t);
      opening(m, f, r, o, close);
      const left = o.bay === 0 ? a : a - timber;
      member(left, y, a + timber, t);
      if (o.bay === bays - 1) member(x - timber, y, x, t);
      member(a + timber, t - 0.155, x - timber, t);
      if (!o.floor) {
        for (const [l, h] of o.door
          ? [
              [a + timber, o.left - 0.05],
              [o.right + 0.05, x - timber],
            ]
          : [[a + timber, x - timber]]) {
          if (close) m.box(f, 'stone', l, 0, h, 0.43, 0, 0.099);
          else m.plane(f, 'stone', l, 0, h, 0.43, 0.02);
          member(l, 0.43, h, 0.51);
        }
      }
      if (r.pattern !== 'plain') {
        // Braces stop before the jamb or the shutter sweep even in the tightest bay.
        const margin = o.door ? 0.055 : 0.07 + Math.min(0.32, (o.right - o.left - 0.1) * 0.42);
        for (const sign of [-1, 1]) {
          const u = sign < 0 ? a + timber : x - timber,
            end = sign < 0 ? o.left - margin : o.right + margin;
          if (Math.abs(end - u) < 0.185) continue;
          const low = y + (o.floor ? 0.04 : 0.52),
            high = t - 0.16;
          const brace = (z: number): Point[] => [
            f(u, high - 0.34, z),
            f(end, low, z),
            f(end, low + 0.34, z),
            f(u, high, z),
          ];
          if (close) m.prism('oak', brace(0.066), brace(0), 0.92, false);
          else m.face('oak', brace(0.03), 0.92);
        }
        if (!o.door && r.pattern === 'cross') {
          const v = o.bottom - 0.09,
            base = y + (o.floor ? 0.02 : 0.52);
          for (const sign of [-1, 1]) {
            const mid = (a + x) / 2,
              u = mid + sign * pitch * 0.34;
            m.face('oak', [
              f(mid, base, 0.022),
              f(u, v - 0.08, 0.022),
              f(u, v, 0.022),
              f(mid, base + 0.08, 0.022),
            ]);
          }
        }
      }
      if (o.door) {
        const c = (o.right + o.left) / 2;
        // A lit transom lamp and forged cap above the opening.
        for (const [lo, hi, half, paint] of [
          [0, 0.032, 0.106, 'iron'],
          [0.032, 0.18, 0.076, 'lamp'],
          [0.18, 0.22, 0.102, 'iron'],
        ] as const) {
          if (close) m.box(f, paint, c - half, o.top + 0.055 + lo, c + half, o.top + 0.055 + hi, 0, 0.173);
          else m.plane(f, paint, c - half, o.top + 0.055 + lo, c + half, o.top + 0.055 + hi, 0.05);
        }
      }
    }
    yield 'joinery';
  }
}
