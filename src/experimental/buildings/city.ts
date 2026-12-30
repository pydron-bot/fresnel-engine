import { balconyGroups, countFor, paneWidth } from './metric';
import { frame, sample, type Elevation, type Point } from './layout';
import { type Parcel, Parts, box, xyz, type Wall, parcel, design, type Design } from './parcel';
import type { Brush } from './fronts';

const steel = 0x25303b,
  concrete = 0xd5c9b4;
/** A fitted interior supplies this part of the street wall, including its glass and door. */
export type RoomFront = { left: number; width: number; height: number; door: number };
export type Volume = {
  room?: RoomFront;
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  finish: Required<Wall>['finish'];
  bays: number;
};
// Each wing owns its own walls and walkable surface, in the plot's frame.
export function envelope(m: Parts, p: Parcel, { x, z, w, d, h, finish, bays: frontBays, room }: Volume, first = 0) {
  if (!m.level) p.floors.push(box([x - w / 2, -0.15, z - d / 2], [x + w / 2, 0, z + d / 2]));
  m.at = xyz;
  m.face(0x8c8278, [
    [x - w / 2, 0, z - d / 2],
    [x + w / 2, 0, z - d / 2],
    [x + w / 2, 0, z + d / 2],
    [x - w / 2, 0, z + d / 2],
  ]);
  if (finish !== 'works')
    m.face(0x696561, [
      [x - w / 2, h, z - d / 2],
      [x + w / 2, h, z - d / 2],
      [x + w / 2, h, z + d / 2],
      [x - w / 2, h, z + d / 2],
    ]);
  for (const side of [0, 1, 2, 3] as Elevation[]) {
    const f = frame(w, d, side),
      a = (side % 2 ? d : w) / 2;
    const at = (m.at = (l: number, y: number, out: number): Point => {
      const [u, , v] = f(l, y, out);
      return [x + u, y, z + v];
    });
    const bays =
      p.recipe.spacing && finish !== 'shed' && (side % 2 || (finish === 'works' && side))
        ? countFor(p.recipe, 2 * a)
        : frontBays;
    const pitch = (2 * a) / bays,
      mid = side ? 0 : finish === 'works' ? -a + pitch / 2 : -a + (Math.floor(bays / 2) + 0.5) * pitch;
    if (!m.level) {
      p.facades.push({ width: 2 * a, height: h, bays, front: !side, party: p.recipe.kind === 'row' && !!(side % 2), finish });
    }
    if (!side && room) {
      const { left, width, height } = room;
      const right = left + width;
      for (const [l, b, r] of [[-a, 0, left], [right, 0, a], [left, height, right]]) {
        if (r - l < 1e-5) continue;
        if (!m.level) p.walls.push(box(at(l, b, -0.16), at(r, h, 0)));
        m.panel(0xffffff, l, b, r, h, 0, first, [l / w + 0.5, b / h, r / w + 0.5, 1]);
      }
      continue;
    }
    if (!m.level) {
      for (const [l, b, r] of side
        ? [[-a, 0, a]]
        : [
            [-a, 0, mid - 0.65],
            [mid + 0.65, 0, a],
            [mid - 0.65, 2.36, mid + 0.65],
          ])
        p.walls.push(box(at(l, b, -0.16), at(r, h, 0)));
    }
    const piece = (l: number, b: number, r: number) =>
      m.panel([0xffffff, 0xece3d9, 0xb4bec5, 0xc6cfdb][side], l, b, r, h, 0, first + side, [
        l / (2 * a) + 0.5,
        b / h,
        r / (2 * a) + 0.5,
        1,
      ]);
    if (side || m.level === 2) piece(-a, 0, a);
    else {
      piece(-a, 0, mid - 0.65);
      piece(mid + 0.65, 0, a);
      piece(mid - 0.65, 2.36, mid + 0.65);
      m.block(steel, mid, 2.43, 0.1, 1.53, 0.16, 0.31);
      for (const sign of [-1, 1]) m.block(steel, mid + 0.7 * sign, 1.18, 0.05, 0.1, 2.36, 0.24);
    }
  }
  m.at = xyz;
}

export function apartment(input: Partial<Design>) {
  return parcel(design(input), (m, p) => {
    const r = p.recipe,
      { width: w, depth: d, storey: s, floors: n, bays } = r,
      brick = r.kind === 'brick',
      h = n * s,
      z = d / 2;
    envelope(m, p, { x: 0, z: 0, w, d, h, bays, finish: brick ? 'brick' : 'apartments' });
    m.block(steel, 0, h + 0.18, 0, w + 0.33, 0.44, d + 0.33);
    m.block(concrete, 0, h - 0.14, 0, w + 0.47, 0.21, d + 0.47);
    const pitch = w / bays,
      mid = -w / 2 + (Math.floor(bays / 2) + 0.5) * pitch;
    m.block(brick ? 0x3d625b : steel, mid, 2.65, z + 0.73, 2.84, 0.19, 1.7);
    if (brick) {
      // The escape alternates direction at each landing, clear of the entrance.
      const span = r.spacing ? 4.1 : pitch * 1.79;
      for (const x of r.spacing ? (w >= 22 ? [-w / 2 + 2.5, w / 2 - 2.5] : [-w / 2 + 2.32]) : [-w / 2 + pitch]) {
        const back = !!r.spacing && Math.abs(mid - x) < span / 2 + 1.42;
        if (back) m.at = (u, v, t) => [u, v, -t];
        for (let i = 1; i < n; i++) {
          const y = i * s;
          m.block(steel, x, y, z + 0.76, span, 0.15, 1.5);
          m.block(steel, x, y + 0.98, z + 1.49, span, 0.087, 0.075);
          if (m.level === 2) continue;
          for (let j = 0; j <= 18; j++)
            m.panel(
              steel,
              x + (r.spacing ? span - 0.035 : pitch * 1.78) * (j / 18 - 0.5) - 0.019,
              y,
              x + (r.spacing ? span - 0.035 : pitch * 1.78) * (j / 18 - 0.5) + 0.019,
              y + 1,
              z + 1.49,
            );
          const sign = i % 2 ? 1 : -1,
            half = r.spacing ? 1.51 : Math.min(1.51, pitch * 0.65);
          for (const edge of [0.22, 1.19])
            for (const lift of [0, 0.9])
              m.face(steel, [
                [x - sign * half, y - s + lift, z + edge],
                [x + sign * half, y + lift, z + edge],
                [x + sign * half, y + 0.073 + lift, z + edge],
                [x - sign * half, y - s + 0.073 + lift, z + edge],
              ]);
          if (m.level === 1)
            for (let j = 0; j < 12; j++) {
              const u = x + sign * half * (j / 6 - 1),
                v = y - s + (j * s) / 12;
              m.panel(steel, u - 0.15, v, u + 0.15, v + 0.064, z + 1.16);
            }
          if (!m.level)
            for (let j = 0; j < 15; j++) {
              const u = x + sign * half * ((2 * j) / 15 - 1),
                v = y - s + (j * s) / 15;
              m.block(steel, u, v, z + 0.71, (2 * half) / 15 + 0.03, 0.067, 1);
              if (j % 3 === 0) m.block(steel, u, v + 0.45, z + 1.18, 0.045, 0.9, 0.046);
            }
        }
        m.at = xyz;
      }
      if (!m.level)
        for (let i = 0; i < n; i++)
          for (let j = 0; j < bays; j++)
            if (i || j !== Math.floor(bays / 2)) {
              const u = -w / 2 + (j + 0.5) * pitch;
              for (const v of [0.73, s - 0.39])
                m.block(concrete, u, i * s + v, z + 0.068, r.spacing ? 1.6 : pitch * 0.59, 0.16, 0.19);
            }
    } else {
      // A stair core and two vertical groups of cantilevered balconies.
      m.block(0x9e8870, 0, h * 0.5 + 0.9, -z - 0.76, 4, h + 1.8, 1.7);
      if (r.spacing && w >= 32) m.block(0x9e8870, -w * 0.31, h * 0.5 + 0.9, -z - 0.76, 4, h + 1.8, 1.7);
      const groups = r.spacing ? balconyGroups(w) : 2;
      for (let k = 0; k < groups; k++) {
        const x = r.spacing ? ((k + 0.5) * w) / groups - w / 2 : (k ? 1 : -1) * w * 0.31,
          b = r.spacing ? 5.1 : w * 0.29;
        if (m.level === 2) {
          if (r.spacing && k > 0 && k < groups - 1) continue;
          for (let i = 1; i < n; i++) {
            const y = i * s;
            m.panel(concrete, x - b / 2, y, x + b / 2, y + 0.17, z + 1.42);
            m.panel(0x537785, x - b / 2, y + 0.17, x + b / 2, y + 0.93, z + 1.42);
          }
          continue;
        }
        for (let i = 1; i < n; i++) {
          const y = i * s;
          m.block(concrete, x, y, z + 0.69, b, 0.16, 1.44);
          m.block(0x537785, x, y + 0.48, z + 1.36, b, 0.91, 0.067);
          m.block(steel, x, y + 0.96, z + 1.36, b, 0.07, 0.11);
          if (!m.level)
            for (let j = 0; j <= 6; j++)
              if (r.spacing)
                m.panel(steel, x + b * (j / 6 - 0.5) - 0.03, y, x + b * (j / 6 - 0.5) + 0.03, y + 1, z + 1.42);
              else m.block(steel, x + b * (j / 6 - 0.5), y + 0.5, z + 1.42, 0.06, 1, 0.07);
        }
      }
    }
    if (m.level < 2)
      for (let j = 0; j < r.machines; j++) {
        const u = (j - (r.machines - 1) / 2) * 2.28;
        m.block(0x868582, u, h + 1, -1, 1.95, 1.6, 2.36);
        if (!m.level) for (let k = 0; k < 7; k++) m.block(steel, u, h + 0.68 + k * 0.14, 0.19, 1.66, 0.069, 0.08);
      }
  });
}
export function cityFront(c: Brush, p: Parcel, w: Wall, hour: number) {
  const r = p.recipe,
    brick = w.finish === 'brick',
    s = r.storey,
    pitch = w.width / w.bays,
    night = hour >= 18 || hour < 7;
  const rect = (color: string, x: number, y: number, a: number, h: number) => {
    c.fillStyle = color;
    c.fillRect(x, y, a, h);
  };
  rect(
    brick
      ? ['#944d33', '#ab614a', '#9b563c', '#ab7247', '#774739', '#b96948'][r.palette]
      : ['#ded4bb', '#c8b9a3', '#e3ddcb', '#c3b7ad', '#bbb19b', '#d0bd93'][r.palette],
    0,
    0,
    w.width,
    w.height,
  );
  for (let i = 0; i < r.floors; i++) {
    const y = i * s;
    rect('#352e303d', 0, y, w.width, 0.21);
    if (!brick) rect('#74858a', 0, y + 0.41, w.width, s - 1.12);
    for (let j = 0; j < w.bays; j++) {
      const x = (j + 0.5) * pitch,
        a = r.spacing ? paneWidth(r, false) : (brick ? 0.495 : 0.78) * pitch;
      if (w.front && i === r.floors - 1 && j === Math.floor(w.bays / 2)) {
        rect('#272833', x - 0.65, w.height - 2.36, 1.3, 2.36);
        continue;
      }
      const lit = night && sample(r.seed, i * w.bays + j) > 0.49;
      rect(brick ? '#532f26' : '#e7dfcf', x - a / 2 - 0.084, y + 0.41, a + 0.168, s - 1.12);
      rect(lit ? '#f8b865' : night ? '#21233c' : '#385368', x - a / 2, y + 0.52, a, s - 1.36);
      rect('#140e1f45', x - a / 2, y + 0.52, a, 0.27);
      rect('#fff1d44a', x - a / 2, y + 0.6, a * sample(r.seed + i, j) * 0.7, s - 1.62);
      rect('#ece6d8', x - 0.025, y + 0.51, 0.05, s - 1.31);
      rect('#d7ded9', x - a / 2, y + 1.4, a, 0.056);
    }
  }
  if (night) rect('#11193874', 0, 0, w.width, w.height);
}
