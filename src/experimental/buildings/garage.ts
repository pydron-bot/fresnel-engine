import { countFor } from './metric';
import { box, design, parcel, type Design, type Parts } from './parcel';
import { sample, type Point } from './layout';

// Every slab has the same open slot. The return aisle and both landing
// turns are flat. Cars travelling on different levels can share x,z.
const lane = -4,
  half = 2.75;
const run = (r: Design) => r.depth - 16;
export function garageTrack(r: Design, s: number) {
  if (r.kind !== 'garage' || !Number.isFinite(s)) throw Error('Choose a parking garage and distance');
  const straight = run(r),
    turn = 4 * Math.PI,
    lap = 2 * (straight + turn);
  const total = (r.floors - 1) * lap;
  s = Math.max(0, Math.min(s, total));
  const floor = Math.floor(s / lap);
  let t = s - floor * lap;
  const h = floor * r.storey,
    a = straight / 2;
  if (t < straight && floor < r.floors - 1)
    return {
      x: lane,
      y: h + (r.storey * t) / straight,
      z: a - t,
      heading: Math.PI,
      pitch: Math.atan(r.storey / straight),
      total,
    };
  if (floor === r.floors - 1) return { x: lane, y: h, z: a, heading: Math.PI, pitch: 0, total };
  t -= straight;
  const y = h + r.storey;
  if (t < turn)
    return { x: -4 * Math.cos(t / 4), y, z: -a - 4 * Math.sin(t / 4), heading: Math.PI - t / 4, pitch: 0, total };
  t -= turn;
  if (t < straight) return { x: 4, y, z: t - a, heading: 0, pitch: 0, total };
  const u = (t - straight) / 4;
  return { x: 4 * Math.cos(u), y, z: a + 4 * Math.sin(u), heading: -u, pitch: 0, total };
}
/** Return a drivable surface only at this level. The roof slot stays open. */
export function parkingHeight(r: Design, floor: number, x: number, z: number) {
  if (
    !Number.isInteger(floor) ||
    floor < 0 ||
    floor >= r.floors ||
    Math.abs(x) > r.width / 2 ||
    Math.abs(z) > r.depth / 2
  )
    return;
  const a = run(r) / 2;
  if (Math.abs(x - lane) < half && Math.abs(z) < a) {
    if (floor === r.floors - 1) return;
    return r.storey * (floor + (a - z) / (2 * a));
  }
  return floor * r.storey;
}
function ramp(m: Parts, y: number, a: number, h: number) {
  const strip = (l: number, r: number, lo: number, hi: number, color: number) => {
    const edge = (x: number, z: number, d: number): Point => [x, y + ((a - z) * h) / (2 * a) + d, z];
    m.face(color, [edge(l, a, lo), edge(r, a, hi), edge(r, -a, hi), edge(l, -a, lo)]);
  };
  strip(lane - half, lane + half, 0, 0, 0x84888a);
  for (const sign of [-1, 1]) {
    const x = lane + sign * half;
    strip(x, x, -0.23, 0.69, 0x939899);
    strip(x, x + sign * 0.14, 0.69, 0.69, 0xffbb39);
    strip(x - sign * 0.55, x - sign * 0.45, 0.02, 0.02, 0xffefd0);
  }
}
/** The drive aisle has no post in front of it. */
export function garagePost(r: Design, j: number, sign: number): Point | undefined {
  const x = ((2 * j) / r.bays - 1) * (r.width / 2 - 0.32);
  if (sign === 1 && Math.abs(x - lane) < 3) return;
  return [x, 0, sign * (r.depth / 2 - 0.38)];
}
export function garage(input: Partial<Design>, separatePosts = false) {
  return parcel(design({ ...input, kind: 'garage' }), (m, site) => {
    const r = site.recipe,
      w = r.width / 2,
      d = r.depth / 2,
      a = run(r) / 2,
      h = r.storey;
    const concrete = 0xbebcb3,
      dark = 0x475157,
      amber = 0xffb529;
    for (let i = 0; i < r.floors; i++) {
      const y = i * h;
      const slab = (x1: number, z1: number, x2: number, z2: number) => {
        if (!m.level) site.floors.push(box([x1, y - 0.26, z1], [x2, y, z2]));
        if (m.level === 2)
          m.face(0x858884, [
            [x1, y, z1],
            [x2, y, z1],
            [x2, y, z2],
            [x1, y, z2],
          ]);
        else m.block(0x8a8b86, (x1 + x2) / 2, y - 0.13, (z1 + z2) / 2, x2 - x1, 0.26, z2 - z1);
      };
      slab(-w, -d, w, -a);
      slab(-w, a, w, d);
      slab(-w, -a, lane - half, a);
      slab(lane + half, -a, w, a);
      if (i + 1 < r.floors) ramp(m, y, a, h);
      for (const sign of [-1, 1]) {
        const x = sign * w,
          z = sign * d;
        const band = i % 2 ? 0x26706c : concrete;
        const edges =
          sign === 1 && !i
            ? [
                [-w, lane - 3],
                [lane + 3, w],
              ]
            : [[-w, w]];
        for (const [from, to] of edges) {
          m.panel(band, from, y - 0.26, to, y + 0.92, z);
          if (!m.level) m.block(dark, (from + to) / 2, y + 0.94, z, to - from, 0.08, 0.14);
        }
        m.face(band, [
          [x, y - 0.26, -d],
          [x, y - 0.26, d],
          [x, y + 0.92, d],
          [x, y + 0.92, -d],
        ]);
        if (!separatePosts && i === 0) {
          for (let j = 0; j <= r.bays; j++) {
            const post = garagePost(r, j, sign);
            if (!post) continue;
            const [u] = post;
            if (m.level === 2) m.panel(concrete, u - 0.27, 0, u + 0.27, (r.floors - 1) * h, z);
            else m.block(concrete, u, ((r.floors - 1) * h) / 2, z - sign * 0.38, 0.54, (r.floors - 1) * h, 0.64);
          }
        }
        if (!separatePosts && !i && r.spacing && m.level !== 2) {
          const n = countFor(r, 2 * d);
          for (let j = 1; j < n; j++)
            m.block(
              concrete,
              x - sign * 0.38,
              ((r.floors - 1) * h) / 2,
              d * ((2 * j) / n - 1),
              0.64,
              (r.floors - 1) * h,
              0.54,
            );
        }
        if (m.level === 2) continue;
        for (let j = -Math.floor(a / 2.8); j <= Math.floor(a / 2.8); j++) {
          const z0 = j * 2.8;
          if (r.spacing)
            m.face(0xf4e8c3, [
              [sign * (w - 6.3), y + 0.013, z0],
              [sign * (w - 0.9), y + 0.013, z0],
              [sign * (w - 0.9), y + 0.013, z0 + 0.09],
              [sign * (w - 6.3), y + 0.013, z0 + 0.09],
            ]);
          else m.block(0xf4e8c3, sign * (w - 3.6), y + 0.013, z0, 5.4, 0.023, 0.09);
          if (!m.level && sample(r.seed + i, j + 52 + sign * 170) > 0.42) {
            const c = [0xdd6b37, 0x233e5f, 0xc6d4d8, 0x9e3d32][Math.floor(sample(r.seed, j + 31) * 4)];
            m.block(dark, sign * (w - 3.6), y + 0.27, z0 + 1.39, 3.87, 0.52, 1.61);
            m.block(c, sign * (w - 3.6), y + 0.66, z0 + 1.39, 4.08, 0.58, 1.76);
            m.block(0x263745, sign * (w - 3.6), y + 1.16, z0 + 1.39, 2.1, 0.47, 1.55);
          }
        }
        if (r.spacing && !m.level) {
          // Extra banks face a clear circulation lane beside the ramp.
          for (let center = w - 15; center >= 12; center -= 12)
            for (let j = -Math.floor(a / 2.8); j <= Math.floor(a / 2.8); j++) {
              const z0 = j * 2.8,
                u = sign * center;
              m.face(0xf4e8c3, [
                [u - 2.7, y + 0.013, z0],
                [u + 2.7, y + 0.013, z0],
                [u + 2.7, y + 0.013, z0 + 0.09],
                [u - 2.7, y + 0.013, z0 + 0.09],
              ]);
            }
        }
        for (let j = -1; j <= 1; j++) m.block(amber, sign * (w - 0.48), y + 0.51, j * a, 0.48, 1.02, 0.54);
      }
      if (m.level < 2 && i > 0) m.block(0xffe2ad, 0, y - 0.3, d - 3, 8, 0.08, 0.23);
    }
    if (m.level < 2) {
      m.block(0x1a535b, lane, h - 0.28, d + 0.33, 6.4, 0.83, 0.77);
      for (const u of [-1, 1]) m.block(amber, lane + u * 2.94, 1.31, d + 0.16, 0.25, 2.62, 0.36);
    }
  });
}
