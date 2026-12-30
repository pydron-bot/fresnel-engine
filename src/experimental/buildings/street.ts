import { countFor, paneWidth } from './metric';
import { landmark } from './landmarks';
import { garage } from './garage';
import { factory } from './works';
import { apartment } from './city';
import { buildTower } from './tower';
import { type Point, sample } from './layout';
import { box, design, outline, parcel, Parts, tone, xyz, type Design, type Parcel } from './parcel';

const white = 0xfff4d5;
export const paints = [
  [0x73c8bd, 0x18615f, 0xcd5640],
  [0xeaa794, 0x315267, 0x25716e],
  [0xf5ce80, 0x3b6c65, 0xbc4532],
  [0x92b6d4, 0x244460, 0xc15130],
  [0xd4adba, 0x673c40, 0x386255],
  [0xcbdc93, 0x3b5e49, 0x3a777e],
];
function veranda(m: Parts, r: Design, w: number, n: number) {
  const d = r.porch,
    h = r.storey,
    a = w / 2 - 0.09;
  const [wall, trim] = paints[r.palette];
  for (let i = 1; i <= 2; i++) {
    const y = h * i;
    m.block(i === 2 ? trim : white, 0, y - 0.11, d / 2, w, 0.22, d);
    if (m.level === 2) continue;
    m.block(white, 0, y - 0.06, d, w, 0.09, 0.09);
    for (let k = 0; k <= n; k++) {
      const x = ((2 * k) / n - 1) * a;
      m.block(white, x, y - h / 2 - 0.1, d - 0.14, 0.15, h - 0.2, 0.15);
      if (!m.level) {
        for (const offset of [0.32, h - 0.39]) m.block(white, x, y - offset, d - 0.14, 0.25, 0.14, 0.25);
        for (const dir of [-1, 1])
          if (!((k === 0 && dir < 0) || (k === n && dir > 0)))
            m.face(white, [
              [x, y - 0.26, d - 0.14],
              [x + dir * 0.43, y - 0.26, d - 0.14],
              [x, y - 0.73, d - 0.14],
            ]);
      }
    }
    for (let k = 0; k < n; k++) {
      if (i === 1 && k === Math.floor(n / 2)) continue;
      const l = -a + (2 * a * k) / n,
        span = (2 * a) / n;
      for (const off of [0.18, 0.97])
        m.block(off > 0.5 ? trim : white, l + span / 2, y - h + off, d - 0.14, span, 0.08, 0.1);
      if (!m.level)
        for (let j = 1; j < Math.ceil(span / 0.18); j++)
          m.block(white, l + (span * j) / Math.ceil(span / 0.18), y - h + 0.56, d - 0.14, 0.047, 0.77, 0.047);
    }
    if (!m.level)
      for (const side of [-1, 1]) {
        m.block(trim, side * a, y - h + 0.97, d / 2, 0.085, 0.09, d);
        for (let j = 0.12; j < d - 0.18; j += 0.18) m.block(white, side * a, y - h + 0.46, j, 0.047, 0.92, 0.047);
      }
  }
  if (!m.level)
    for (const sign of [-1, 1]) {
      const x = sign * (a - 0.33);
      m.block(trim, x, 0.22, d - 0.55, 0.46, 0.44, 0.46);
      for (let j = 0; j < 22; j++) {
        const angle = j * 2.4,
          b = 0.33 * Math.cos(angle),
          z = d - 0.55;
        m.face(tone(j % 3 ? 0x458342 : wall, 0.8 + 0.4 * sample(r.seed, j)), [
          [x - 0.08, 0.41, z],
          [x + 0.08, 0.41, z],
          [x + b, 0.59 + sample(j, 49) * 0.61, z + Math.sin(angle) * 0.35],
        ]);
      }
    }
}
function canopy(m: Parts, r: Design, w: number) {
  const d = r.awning,
    h = r.storey - 0.75,
    stripes = m.level === 2 ? 1 : r.spacing ? Math.ceil(w / 0.52 - 1e-8) : Math.ceil(w * 1.8) | 1;
  for (let j = 0; j < stripes; j++) {
    const l = r.spacing && m.level < 2 ? j * 0.52 - w / 2 : w * (j / stripes - 0.5),
      t = r.spacing && m.level < 2 ? Math.min(w / 2, l + 0.52) : l + w / stripes,
      c = j % 2 ? white : paints[r.palette][2];
    m.face(c, [
      [l, h, 0],
      [t, h, 0],
      [t, h - 0.38, d],
      [l, h - 0.38, d],
    ]);
    m.panel(tone(c, 0.83), l, h - 0.56, t, h - 0.38, d);
  }
}
function street(m: Parts, site: Parcel) {
  const r = site.recipe,
    h = r.storey * r.floors,
    keys = r.kind === 'keys';
  const { path, floor } = outline(r);
  const [wall, trim, accent] = paints[r.palette];
  const apex: Point = [0, h + r.pitch, r.depth * 0.065];
  if (!m.level) site.floors = floor;
  for (const {
    min: [x, , z],
    max: [u, , v],
  } of floor) {
    m.face(0x9c785b, [
      [x, 0, z],
      [u, 0, z],
      [u, 0, v],
      [x, 0, v],
    ]);
    if (keys && r.footprint === 'U') {
      const ridge = (v + z) / 2;
      for (const side of [v,z]) m.face(tone(accent,side===v?1:.8), [
        [x,h,side],[u,h,side],[u,h+r.pitch*.5,ridge],[x,h+r.pitch*.5,ridge],
      ]);
      for(const side of [x,u]) m.face(wall,[[side,h,z],[side,h+r.pitch*.5,ridge],[side,h,v]]);
    }
    if (!keys)
      m.face(0x786f65, [
        [x, h, z],
        [u, h, z],
        [u, h, v],
        [x, h, v],
      ]);
  }
  for (const [i, [x, z]] of path.entries()) {
    const [u, v] = path[(i + 1) % path.length],
      length = Math.hypot(u - x, v - z),
      dx = (u - x) / length,
      dz = (v - z) / length;
    const front = i === 0,
      // Freestanding designs expose the ends. Joined shop rows keep their party walls.
      party = !r.spacing && !keys && dz !== 0 && Math.abs(x) === r.width / 2;
    const n = r.spacing
      ? countFor(r, length)
      : front
        ? Math.min(r.bays, Math.floor(length / 1.56))
        : Math.max(1, Math.round(length / (r.width / r.bays)));
    const left = -length / 2,
      right = length / 2,
      pitch = length / n,
      door = left + (Math.floor(n / 2) + 0.5) * pitch;
    const at = (a: number, b: number, c: number): Point => [
      (x + u) / 2 + dx * a - dz * c,
      b,
      (z + v) / 2 + dz * a + dx * c,
    ];
    if (!m.level) {
      site.facades.push({ width: length, height: h, bays: n, party, front });
      for (const [l, b, t] of front
        ? [
            [left, 0, door - 0.55],
            [door + 0.55, 0, right],
            [door - 0.55, 2.23, door + 0.55],
          ]
        : [[left, 0, right]])
        site.walls.push(box(at(l, b, -0.13), at(t, h, 0)));
    }
    m.at = at;
    const side = dx > 0 ? 0xffffff : dz > 0 ? 0xe7ded6 : 0xbfc7d3;
    const piece = (l: number, b: number, t: number, top: number) =>
      m.panel(side, l, b, t, top, 0, i, [l / length + 0.5, b / h, t / length + 0.5, top / h]);
    if (front && m.level < 2) {
      piece(left, 0, door - 0.55, h);
      piece(door + 0.55, 0, right, h);
      piece(door - 0.55, 2.23, door + 0.55, h);
      for (const s of [-1, 1]) m.block(trim, door + s * 0.603, 1.14, 0, 0.105, 2.28, 0.25);
      m.block(trim, door, 2.28, 0, 1.31, 0.1, 0.25);
      m.block(trim, door - 0.5, 1.09, -0.65, 0.06, 2.18, 1.05);
    } else piece(left, 0, right, h);
    if (!party && m.level !== 2) {
      for (let k = 0; k < n; k++) {
        const mid = left + (k + 0.5) * pitch;
        for (let j = (front || r.spacing) && !keys ? 1 : 0; j < r.floors; j++) {
          if (front && !j && k === Math.floor(n / 2)) continue;
          const w = r.spacing ? paneWidth(r, false) : pitch * 0.49,
            y = j * r.storey + 0.84;
          m.block(white, mid, y - 0.04, 0.07, w + 0.14, 0.08, 0.16);
          if (!m.level && keys)
            for (const s of [-1, 1]) {
              m.block(
                trim,
                mid + s * (r.spacing ? 0.91 : 0.348 * pitch),
                y + 0.75,
                0.047,
                r.spacing ? 0.43 : pitch * 0.17,
                1.55,
                0.085,
              );
              for (let l = 1; l < 10; l++)
                m.panel(
                  tone(trim, 1.35),
                  mid + s * (r.spacing ? 0.91 : 0.348 * pitch) - (r.spacing ? 0.18 : pitch * 0.072),
                  y + l * 0.15,
                  mid + s * (r.spacing ? 0.91 : 0.348 * pitch) + (r.spacing ? 0.18 : pitch * 0.072),
                  y + l * 0.15 + 0.032,
                  0.094,
                );
            }
        }
      }
    }
    if (front) keys ? veranda(m, r, length, n) : canopy(m, r, length);
    if (!keys && i === 1 && r.footprint === 'corner') canopy(m, r, length);
    if (!party) m.block(keys ? white : trim, 0, h - 0.07, 0, length, 0.15, 0.22);
    if (!keys) m.block(tone(wall, 0.74), 0, h + 0.18, -0.09, length, 0.36, 0.17);
    m.at = xyz;
    if (keys && r.footprint!=='U') {
      const e: Point = [x, h, z],
        f: Point = [u, h, v];
      m.face(tone(accent, dx > 0 ? 1.1 : dz > 0 ? 0.91 : 0.72), [e, f, apex]);
      if (!m.level)
        for (let j = 1; j < length * 2; j++) {
          const s = j / Math.ceil(length * 2);
          m.face(tone(accent, 0.76), [
            [x + (u - x) * s, h + 0.01, z + (v - z) * s],
            [x + (u - x) * s + 0.028 * dx, h + 0.01, z + (v - z) * s + 0.028 * dz],
            apex,
          ]);
        }
    }
  }
}
export function buildStreetHouse(input: Partial<Design> = {}) {
  if (input.kind === 'motel') return landmark(design(input));
  if (input.kind === 'fuel') return landmark(design(input));
  if (input.kind === 'diner') return landmark(design(input));
  if (input.kind === 'hotel') return landmark(design(input));
  if (input.kind === 'row') return landmark(design(input));
  if (input.kind === 'church') return landmark(design(input));
  if (input.kind === 'cabin') return landmark(design(input));
  if (input.kind === 'garage') return garage(input);
  if (input.kind === 'factory') return factory(input);
  if (input.kind === 'brick' || input.kind === 'apartments') return apartment(input);
  if (input.kind === 'tower' || input.kind === 'stone') return buildTower(input);
  return parcel(design(input), street);
}
