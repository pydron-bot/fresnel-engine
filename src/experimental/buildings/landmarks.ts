import { envelope, type RoomFront } from './city';
import { sample } from './layout';
import { countFor, measured, paneWidth } from './metric';
import { parcel, tone, type Design, type Parts, type Parcel, type Wall } from './parcel';

const ivory = 0xffefd3,
  steel = 0x263842,
  zinc = 0x88979c;
const schemes = [
  [0x167b80, 0xef724e],
  [0xba4338, 0x57b5ad],
  [0x295065, 0xf3ad41],
  [0x335f50, 0xeda565],
  [0x75435a, 0xe28c65],
  [0x375e8c, 0xd85545],
];
const ink = (c: number) => '#' + c.toString(16).padStart(6, '0');

// The sign occupies one extra atlas cell. It remains readable on the medium mesh and billboard.
function sign(m: Parts, p: Parcel, x: number, y: number, z: number, w: number, h: number) {
  const c = schemes[p.recipe.palette][0];
  m.block(c, x, y, z, w + 0.18, h + 0.18, 0.2);
  if (!m.level)
    p.facades.push({ width: w, height: h, front: true, bays: countFor(p.recipe, w), party: true, finish: 'sign' });
  m.panel(0xffffff, x - w / 2, y - h / 2, x + w / 2, y + h / 2, z + 0.11, 4);
}
function gallery(m: Parts, p: Parcel) {
  const r = p.recipe,
    { width: w, depth: d, storey: s, floors: n, porch: a, bays } = r;
  const z = d / 2,
    h = s * n,
    [paint, accent] = schemes[r.palette];
  m.block(steel, 0, h + 0.13, a / 2, w + 0.64, 0.29, d + a + 0.55);
  m.block(accent, 0, h + 0.25, z + a + 0.29, w + 0.64, 0.12, 0.1);
  sign(m, p, -w / 2 + 4, h + 1.15, z + a, 6.4, 1.35);
  for (let f = 0; f < n; f++) {
    const y = f * s;
    m.block(ivory, 0, y - 0.1, z + a / 2, w + 0.4, 0.2, a + 0.25);
    if (f) m.block(paint, 0, y + 1, z + a, w, 0.09, 0.09);
    if (m.level === 2) continue;
    if (f)
      for (let i = 0; i <= w / 0.24; i++) {
        const x = i * 0.24 - w / 2;
        m.panel(paint, x, y, x + 0.046, y + 1, z + a);
      }
    for (let j = 0; j < bays; j++) {
      if (!f && j === Math.floor(bays / 2)) continue;
      const x = ((j + 0.5) * w) / bays - w / 2 - 1.43;
      m.panel(steel, x - 0.54, y, x + 0.54, y + 2.33, z + 0.02);
      m.panel(paint, x - 0.46, y, x + 0.46, y + 2.22, z + 0.03);
      m.panel(0xffdd9a, x + 0.28, y + 1, x + 0.39, y + 1.15, z + 0.05);
      if (!m.level) {
        m.block(steel, x + 1.46, y + 0.43, z + 0.13, 0.86, 0.46, 0.28);
        for (let k = 0; k < 5; k++)
          m.panel(zinc, x + 1.1, y + 0.27 + k * 0.07, x + 1.82, y + 0.3 + k * 0.07, z + 0.28);
        m.block(0xffdfab, x, y + 2.56, z + 0.1, 0.33, 0.14, 0.2);
      }
    }
  }
  for (let i = 0; i <= bays; i++) {
    const x = (i / bays - 0.5) * w;
    if (m.level === 2) m.panel(paint, x - 0.07, 0, x + 0.07, h, z + a);
    else m.block(paint, x, h / 2, z + a, 0.14, h, 0.14);
  }
  if (n < 2) return;
  for (const side of w > 30 ? [-1, 1] : [1]) {
    const x = side * (w / 2 + 0.88);
    for (let f = 1; f < n; f++) {
      const y = s * f;
      if (f > 1) m.block(ivory, x - side * 0.68, y - s - 0.1, z - 2.9, 0.9, 0.2, 5.8);
      m.block(ivory, x, y - 0.1, z + 0.58, 1.8, 0.2, 1.5);
      const t = Math.ceil(s / 0.19);
      const sx = x + side * 0.36;
      if (!m.level)
        for (let i = 0; i < t; i++)
          m.block(zinc, sx, y - s + (i * s) / t, z - 0.26 - (t - i) * 0.27, 1.06, 0.09, 0.29);
      for (const offset of [-0.5, 0.5]) {
        const edge = sx + offset,
          back = z - 0.24 - t * 0.27;
        for (const lift of m.level ? [0] : [0, 1])
          m.face(paint, [
            [edge, y - s + lift, back],
            [edge, y + lift, z - 0.17],
            [edge, y + lift - 0.17, z - 0.17],
            [edge, y - s + lift - 0.17, back],
          ]);
        if (!m.level)
          for (let i = 0; i <= t; i += 3)
            m.block(steel, edge, y - s + (i * s) / t + 0.46, back + i * 0.27, 0.05, 1.08, 0.05);
      }
    }
  }
}
export function landmark(input: Design, room?: RoomFront) {
  return parcel(measured(input), (m, p) => {
    const { width: w, depth: d, floors, storey, bays } = p.recipe;
    envelope(m, p, { x: 0, z: 0, w, d, h: storey * floors, bays, finish: 'landmark', room });
    if (p.recipe.kind === 'fuel') station(m, p);
    else if (p.recipe.kind === 'diner') diner(m, p, room);
    else if (p.recipe.kind === 'hotel') hotel(m, p);
    else if (p.recipe.kind === 'row') rowHouse(m, p);
    else if (p.recipe.kind === 'church') church(m, p);
    else if (p.recipe.kind === 'cabin') cabin(m, p, room);
    else gallery(m, p);
  });
}

export function landmarkFront(c: CanvasRenderingContext2D, p: Parcel, wall: Wall, hour: number) {
  const r = p.recipe,
    { width: w, height: h, bays: n } = wall,
    [accent, trim] = schemes[r.palette],
    dark = hour < 7 || hour >= 18;
  const rect = (col: number, x: number, y: number, width: number, height: number) => {
    c.fillStyle = ink(col);
    c.fillRect(x, y, width, height);
  };
  if (wall.finish === 'sign') {
    rect(accent, 0, 0, w, h);
    rect(trim, 0, 0, w, h * 0.07);
    rect(trim, 0, h * 0.93, w, h * 0.07);
    c.fillStyle = dark ? '#ffdf87' : '#fff7d9';
    c.font = 'bold 80px sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.translate(w / 2, h / 2);
    c.scale(h * 0.009, h * 0.009);
    c.fillText(r.sign, 0, 0, (w - 0.3) / (h * 0.009));
    return;
  }
  const commercial = r.kind === 'fuel';
  const base =
    r.kind === 'cabin'
      ? 0xb37b55
      : r.kind === 'row'
        ? 0xb05e46
        : r.kind === 'diner'
          ? 0xd9e4e5
          : commercial
            ? 0xcad3d3
            : ivory;
  rect(base, 0, 0, w, h);
  for (let y = 0; y < h; y += 0.23) rect(tone(base, 0.84), 0, y, w, 0.016);
  if (r.kind === 'row')
    for (let k = 0; k < h / 0.23; k++)
      for (let i = 0; i < w / 0.51; i++) rect(0x965442, i * 0.51 + (k % 2) * 0.25, k * 0.23, 0.02, 0.23);
  if (wall.party) return;
  for (let i = 0; i < w * 6; i++) {
    const rand = sample(r.seed, i);
    rect(tone(base, 1 - r.wear * rand * 0.24), sample(r.seed, i + 317) * w, 0, rand * 0.11, h * rand);
  }
  for (let f = 0; f < r.floors; f++) {
    const y = h - f * r.storey;
    rect(accent, 0, y - 0.23, w, 0.23);
    rect(tone(base, 0.7), 0, y - r.storey, w, 0.14);
    for (let j = 0; j < n; j++) {
      if (!f && wall.front && j === Math.floor(n / 2)) continue;
      const a = paneWidth(r, !f),
        b = r.storey - 1.36,
        x = ((j + 0.5) * w) / n - a / 2,
        t = y - 0.84 - b;
      const rand = sample(r.seed, j + f * 117 + Math.floor(hour / 2) * 41);
      rect(steel, x - 0.08, t - 0.08, a + 0.16, b + 0.16);
      rect(dark ? (rand > 0.38 ? 0xffcd80 : 0x213043) : 0x5387a4, x, t, a, b);
      rect(dark ? (rand > 0.38 ? 0xd48247 : steel) : 0x30415a, x, t + b * 0.51, a, b * 0.49);
      if (r.kind === 'church') {
        for (let k = 0; k < 5; k++) {
          rect([accent, trim, 0x669abc, 0xae5371, trim][k], x + (a * k) / 5, t, a / 5 - 0.03, b);
        }
        rect(steel, x, t + b * 0.32, a, 0.05);
        rect(steel, x, t + b * 0.68, a, 0.05);
      } else if (r.kind === 'diner') {
        rect(trim, x + 0.05, t + b * 0.72, a - 0.1, b * 0.28);
        rect(ivory, x + 0.12, t + b * 0.73, a - 0.24, 0.04);
        rect(steel, x + a * 0.5, t, 0.03, 0.34);
        rect(0xffca72, x + a * 0.5 - 0.15, t + 0.32, 0.33, 0.15);
      } else if (commercial) {
        for (let k = 1; k < 4; k++) {
          rect(zinc, x, t + (b * k) / 4, a, 0.045);
          for (let i = 0; i < 6; i++)
            rect([ivory, accent, trim][(i + k) % 3], x + i * 0.16 + 0.04, t + (b * k) / 4 - 0.18, 0.12, 0.17);
        }
      } else for (const l of [x, x + a * 0.76]) rect(dark && rand > 0.38 ? 0xffecaf : 0xb6bfbb, l, t, a * 0.24, b);
      rect(ivory, x + a * 0.5 - 0.025, t, 0.05, b);
      rect(trim, x - 0.12, t + b + 0.04, a + 0.24, 0.07);
    }
  }
}

function station(m: Parts, p: Parcel) {
  const { width: w, depth: d, storey: h, palette } = p.recipe,
    z = d / 2,
    f = z + 8.7;
  const [band, stripe] = schemes[palette];
  m.block(band, 0, h + 0.18, 0, w + 0.46, 0.6, d + 0.44);
  m.block(stripe, 0, h - 0.14, z + 0.14, w + 0.52, 0.12, 0.21);
  sign(m, p, 0, 5.27, f + 3.64, 7, 0.94);
  // A full lane between the shop and islands. Each additional island gets a clear 4.6 m lane.
  const stations = Math.max(1, Math.floor(w / 6.2));
  m.block(ivory, 0, 4.89, f, w + 0.4, 0.3, 7);
  m.block(band, 0, 5.18, f, w + 0.5, 0.42, 7.1);
  m.block(stripe, 0, 4.98, f, w + 0.54, 0.12, 7.14);
  for (let i = 0; i < stations; i++) {
    const x = w * ((i + 0.5) / stations - 0.5);
    m.block(zinc, x, 0.09, f, 1.6, 0.18, 4.5);
    m.block(ivory, x, 2.42, f, 0.5, 4.84, 0.6);
    if (m.level === 2) {
      m.panel(band, x - 0.57, 0.15, x + 0.57, 1.86, f + 1.15);
      continue;
    }
    m.block(stripe, x, 4.69, f, 2.25, 0.12, 3.85);
    for (const dir of [-1, 1]) {
      m.block(ivory, x, 0.92, f + dir * 1.2, 1.18, 1.56, 0.66);
      m.block(band, x, 0.52, f + dir * 1.2, 1.2, 0.63, 0.69);
      m.block(stripe, x, 1.79, f + dir * 1.2, 1.28, 0.23, 0.81);
      if (m.level) continue;
      for (const side of [-1, 1]) {
        const a = x + side * 0.59;
        m.block(steel, a + side * 0.08, 1, f + dir * 1.2, 0.07, 1.14, 0.07);
        for (const y of [0.44, 1.54]) m.block(steel, a, y, f + dir * 1.2, 0.2, 0.07, 0.07);
        m.block(stripe, x + side * 0.56, 0.62, f + dir * 2, 0.1, 0.95, 0.1);
      }
      m.panel(steel, x - 0.4, 1.03, x + 0.4, 1.52, f + dir * 1.2 + 0.34);
      m.panel(0x99ede7, x - 0.32, 1.26, x + 0.32, 1.43, f + dir * 1.2 + 0.35);
      for (let k = 0; k < 3; k++)
        m.panel(
          [0xddd636, 0x4d9861, 0xcb413d][k],
          x - 0.32 + k * 0.22,
          1.08,
          x - 0.15 + k * 0.22,
          1.2,
          f + dir * 1.2 + 0.35,
        );
    }
  }
}

function diner(m: Parts, p: Parcel, room?: RoomFront) {
  const r = p.recipe,
    { width: w, depth: d, storey: h } = r,
    z = d / 2;
  const [stripe, neon] = schemes[r.palette];
  const door = room?.door ?? ((Math.floor(r.bays / 2) + 0.5) * w) / r.bays - w / 2;
  m.block(stripe, 0, h + 0.08, 0, w + 0.95, 0.42, d + 0.95);
  m.block(ivory, 0, h + 0.31, 0, w + 1, 0.12, d + 1);
  m.block(neon, 0, h + 0.03, 0, w + 1.04, 0.09, d + 1.04);
  // Barrel roof with raised standing seams, inset into a polished rim.
  const sections = [16, 8, 4][m.level],
    arc = (i: number, x: number): [number, number, number] => [
      x,
      h + 0.37 + Math.sin((i * Math.PI) / sections) * 1.24,
      (d / 2 - 0.22) * Math.cos((i * Math.PI) / sections),
    ];
  for (let k = 0; k < sections; k++) {
    const l = -w / 2 + 0.25,
      b = -l;
    m.face(tone(0xacbec5, 1 - 0.23 * Math.cos((k * Math.PI) / sections)), [
      arc(k, l),
      arc(k, b),
      arc(k + 1, b),
      arc(k + 1, l),
    ]);
    for (const x of [l, b]) m.face(stripe, [arc(k, x), arc(k + 1, x), [x, h + 0.37, 0]]);
    if (!m.level)
      for (let i = 1; i < w / 2; i++) {
        const x = -w / 2 + i * 2;
        if (x > b - 0.1) break;
        const edge = (j: number, dx: number): [number, number, number] => {
          const [a, y, z] = arc(j, x + dx);
          return [a, y + 0.017, z];
        };
        m.face(steel, [edge(k, 0), edge(k, 0.038), edge(k + 1, 0.038), edge(k + 1, 0)]);
      }
  }
  sign(m, p, door, h + 0.97, z + 0.29, 5.4, 1.34);
  m.block(neon, door, 2.68, z + r.awning / 2, 3.05, 0.19, r.awning);
  if (m.level === 2) return;
  for (const side of [-1, 1]) {
    const x = door + side * 1.32;
    m.block(zinc, x, 1.33, z + r.awning - 0.09, 0.095, 2.66, 0.095);
    m.block(stripe, x, 0.49, z + r.awning - 0.09, 0.2, 0.98, 0.2);
    for (let i = 0; i < 5; i++)
      m.block(i === 4 ? stripe : zinc, side * (w / 2 + 0.035), 0.31 + i * 0.09, 0, 0.095, 0.055, d + 0.1);
  }
  for (const [l, b] of [
    [-w / 2, door - 0.78],
    [door + 0.78, w / 2],
  ])
    for (let i = 0; i < 5; i++)
      m.block(i === 4 ? stripe : zinc, (l + b) / 2, 0.31 + i * 0.09, z + 0.04, b - l, 0.055, 0.095);
  for (const side of [-1, 1])
    for (let i = 0; i < 3; i++)
      m.block(neon, door + side * (2.8 + i * 0.28), h + 0.71, z + 0.27, 0.14, 1.43 - i * 0.31, 0.26);
}

function hotel(m: Parts, p: Parcel) {
  const { width: w, depth: d, floors: n, storey: s, bays, palette } = p.recipe;
  const h = n * s,
    z = d / 2,
    x = ((Math.floor(bays / 2) + 0.5) * w) / bays - w / 2;
  const [paint, metal] = schemes[palette];
  m.block(paint, 0, h + 0.25, 0, w + 0.5, 0.54, d + 0.5);
  m.block(ivory, 0, h + 0.51, 0, w + 0.74, 0.18, d + 0.74);
  for (let i = 0; i < 3; i++)
    m.block(i === 1 ? paint : ivory, x, h + 0.81 + i * 0.42, z - 1.53, 7 - i * 1.7, 0.48, 3.6 - i * 0.25);
  m.block(paint, x, 2.77, z + 1.32, 6.7, 0.34, 3.4);
  sign(m, p, x, 2.89, z + 3.09, 4.68, 0.82);
  for (const a of [-1, 1]) {
    m.block(metal, x + a * 2.57, 1.31, z + 2.46, 0.23, 2.62, 0.23);
    m.block(paint, x + a * 2.57, 0.4, z + 2.46, 0.47, 0.8, 0.47);
    m.block(metal, a * (w / 2 - 0.18), h / 2, z + 0.03, 0.25, h, 0.21);
  }
  if (m.level === 2) return;
  for (let i = 1; i < n; i++) m.block(metal, 0, i * s, 0, w + 0.27, 0.18, d + 0.27);
  for (let j = 0; j < bays; j++) {
    const q = ((j + 0.5) * w) / bays - w / 2;
    if (j) m.block(ivory, q - (0.5 * w) / bays, h / 2, z + 0.06, 0.24, h, 0.23);
    for (let f = 1; f < n; f++) {
      const y = f * s + 0.69;
      m.panel(paint, q - 1, y - 0.26, q + 1, y - 0.04, z + 0.03);
      if (j % 2) continue;
      if (m.level) m.panel(metal, q - 1, y, q + 1, y + 0.12, z + 0.05);
      else {
        m.block(ivory, q, y, z + 0.29, 2.04, 0.15, 0.68);
        m.block(paint, q, y + 0.65, z + 0.57, 1.98, 0.07, 0.07);
        for (let k = -5; k <= 5; k++) m.block(paint, q + k * 0.19, y + 0.35, z + 0.57, 0.035, 0.68, 0.035);
      }
    }
  }
  if (!m.level)
    for (let i = 0; i < Math.floor(w / 6); i++) {
      const q = (i + 0.5) * 6 - w / 2;
      m.block(zinc, q, h + 0.99, -d * 0.24, 1.74, 1, 1.56);
      for (let k = 0; k < 4; k++)
        m.panel(steel, q - 0.67, h + 0.72 + k * 0.18, q + 0.67, h + 0.81 + k * 0.18, -d * 0.24 + 0.79);
    }
}

function rowHouse(m: Parts, p: Parcel) {
  const { width: w, depth: d, floors: n, storey: s, bays, palette } = p.recipe;
  const z = d / 2,
    h = n * s,
    x = ((Math.floor(bays / 2) + 0.5) * w) / bays - w / 2;
  const [paint, metal] = schemes[palette];
  m.block(steel, 0, h + 0.08, 0, w, 0.34, d);
  m.block(ivory, 0, h + 0.19, z + 0.15, w, 0.32, 0.54);
  m.block(paint, 0, h - 0.17, z + 0.09, w, 0.33, 0.26);
  m.block(0x864338, -w / 2 + 0.46, h + 0.63, -z + 0.78, 0.81, 1.32, 0.8);
  for (let k = 0; k < 2; k++) m.block(steel, -w / 2 + 0.25 + 0.4 * k, h + 1.53, -z + 0.78, 0.23, 0.57, 0.28);
  m.block(ivory, x, 2.54, z + 0.28, 1.95, 0.26, 0.73);
  for (const side of [-1, 1]) m.block(ivory, x + side * 0.79, 1.24, z + 0.17, 0.22, 2.47, 0.38);
  if (m.level === 2) return;
  for (let i = 0; i < w / 0.32; i++) m.block(ivory, -w / 2 + 0.12 + i * 0.32, h - 0.1, z + 0.25, 0.1, 0.31, 0.26);
  for (let j = 0; j < bays; j++) {
    const q = ((j + 0.5) * w) / bays - w / 2;
    for (let f = 0; f < n; f++) {
      if (!f && j === Math.floor(bays / 2)) continue;
      m.block(ivory, q, f * s + 0.76, z + 0.08, 1.53, 0.13, 0.26);
      m.block(ivory, q, (f + 1) * s - 0.43, z + 0.06, 1.41, 0.14, 0.16);
      if (!m.level) {
        m.block(metal, q, (f + 1) * s - 0.39, z + 0.14, 0.22, 0.23, 0.09);
        for (const a of [-1, 1]) m.block(paint, q + a * 0.79, f * s + s / 2 + 0.15, z + 0.05, 0.26, s - 1.4, 0.14);
        if (!f) {
          m.block(paint, q, 0.62, z + 0.23, 1.4, 0.33, 0.42);
          for (let k = -2; k <= 2; k++)
            m.block(
              k % 2 ? 0x576841 : 0x759551,
              q + k * 0.24,
              0.83,
              z + 0.26,
              0.28,
              0.16 + 0.1 * sample(j, k),
              0.34,
            );
        }
      }
    }
  }
}

function gable(m: Parts, p: Parcel, snow: boolean) {
  const r = p.recipe,
    { width: w, depth: d } = r;
  const h = r.floors * r.storey,
    rise = r.pitch + w * 0.17,
    ridge = h + rise;
  const edge = w / 2 + 0.54,
    end = d / 2 + 0.55;
  const [paint, metal] = schemes[r.palette];
  for (const side of [-1, 1]) {
    const x = edge * side,
      z = (end - 0.54) * side;
    m.face(snow ? 0x976241 : ivory, [
      [-w / 2, h, z],
      [w / 2, h, z],
      [0, ridge, z],
    ]);
    m.face(snow ? 0xe4f5ff : paint, [
      [x, h - 0.18, -end],
      [x, h - 0.18, end],
      [0, ridge, end],
      [0, ridge, -end],
    ]);
    for (const a of [-end, end])
      m.face(snow ? 0x543a2d : metal, [
        [x, h - 0.18, a],
        [x, h - 0.41, a],
        [0, ridge - 0.23, a],
        [0, ridge, a],
      ]);
    if (m.level === 2) continue;
    m.block(paint, x, h - 0.28, 0, 0.12, 0.23, d + 1.12);
    const count = Math.floor(d / (snow ? 1.25 : 0.62));
    for (let i = 0; i <= count; i++) {
      const a = (i / count - 0.5) * d;
      if (!m.level)
        m.face(snow ? 0xc6dce8 : steel, [
          [x, h - 0.15, a],
          [x, h - 0.15, a + 0.05],
          [0, ridge + 0.03, a + 0.05],
          [0, ridge + 0.03, a],
        ]);
    }
  }
  return ridge;
}
function church(m: Parts, p: Parcel) {
  const { width: w, depth: d, storey: h, palette } = p.recipe,
    z = d / 2;
  const [paint, trim] = schemes[palette];
  const ridge = gable(m, p, false);
  const b = z - 1.95,
    cap = ridge + 2.3;
  m.block(ivory, 0, ridge, b, 2.68, 4.6, 2.68);
  for (const y of [ridge + 0.14, cap]) m.block(paint, 0, y, b, 2.98, 0.23, 2.98);
  for (const i of [-1, 1]) {
    m.face(paint, [
      [i * 1.48, cap, -1.48 + b],
      [i * 1.48, cap, 1.48 + b],
      [0, cap + 4.67, b],
    ]);
    m.face(i === 1 ? steel : paint, [
      [-1.48, cap, i * 1.48 + b],
      [1.48, cap, i * 1.48 + b],
      [0, cap + 4.67, b],
    ]);
  }
  m.block(steel, 0, cap + 4.94, b, 0.1, 1.37, 0.1);
  m.block(steel, 0, cap + 5.18, b, 0.8, 0.1, 0.1);
  if (m.level === 2) return;
  for (const i of [-1, 1]) {
    m.block(steel, i * 1.34, ridge + 1.13, b, 0.08, 1.26, 1.23);
    m.block(steel, 0, ridge + 1.13, b + i * 1.34, 1.23, 1.26, 0.08);
    for (let j = 0; j < 6; j++) {
      m.block(trim, i * 1.4, ridge + 0.57 + j * 0.22, b, 0.1, 0.06, 1.29);
      m.block(trim, 0, ridge + 0.57 + j * 0.22, b + i * 1.4, 1.29, 0.06, 0.1);
    }
    const n = countFor(p.recipe, d);
    for (let j = 0; j <= n; j++) {
      const a = (j / n - 0.5) * d;
      m.block(0xafa899, i * (w / 2 + 0.17), h * 0.41, a, 0.35, h * 0.82, 0.36);
      m.block(ivory, i * (w / 2 + 0.19), 0.42, a, 0.44, 0.84, 0.48);
    }
  }
  const rose = (a: number, rad: number): [number, number, number] => [
    rad * Math.sin(a),
    h + 0.66 + rad * Math.cos(a),
    z + 0.065,
  ];
  for (let k = 0; k < 16; k++) {
    const a = (k * Math.PI) / 8;
    m.face(k % 2 ? trim : paint, [rose(0, 0), rose(a, 0.89), rose(a + Math.PI / 8, 0.89)]);
    m.face(steel, [rose(a, 0.89), rose(a, 1), rose(a + Math.PI / 8, 1), rose(a + Math.PI / 8, 0.89)]);
  }
}

function cabin(m: Parts, p: Parcel, room?: RoomFront) {
  const { width: w, depth: d, floors: n, storey: s, bays, porch: a, palette } = p.recipe;
  const z = d / 2,
    h = n * s,
    x = room?.door ?? (((Math.floor(bays / 2) + 0.5) * w) / bays - w / 2);
  const [paint] = schemes[palette],
    shingle = 0x3b3834,
    cap = 0x4c4640,
    sill = 0x766c62,
    oak = 0x543526;
  const peak = gable(m, p, false);
  m.panel(oak, -0.74, h + 0.22, 0.74, h + 1.58, z + 0.05);
  m.panel(0x72969e, -0.56, h + 0.36, 0.56, h + 1.45, z + 0.07);
  m.block(ivory, 0, h + 0.91, z + 0.09, 0.06, 1.12, 0.06);
  m.block(ivory, 0, h + 0.9, z + 0.09, 1.15, 0.06, 0.06);
  const base = room ? h : 0;
  m.block(0x786e66, w * 0.24, (peak + base) * 0.5, -d * 0.21, 1.05, peak - base, 1.05);
  m.block(cap, w * 0.24, peak, -d * 0.21, 1.27, 0.23, 1.27);
  m.block(steel, w * 0.24, peak + 0.3, -d * 0.21, 0.47, 0.63, 0.47);
  m.block(oak, 0, -0.12, z + a / 2, w + 0.62, 0.24, a + 0.12);
  m.block(oak, 0, 2.64, z + a / 2, w + 0.64, 0.29, a + 0.44);
  m.block(shingle, 0, 2.82, z + a / 2, w + 0.69, 0.16, a + 0.48);
  for (const i of [-1, 1]) {
    m.block(oak, (w / 2) * i, h - 0.12, 0, 0.29, 0.24, d + 0.45);
    for (const u of [-1, 1]) m.block(oak, (w / 2) * i, h / 2, u * z, 0.37, h, 0.37);
    m.block(0x5c3624, (w / 2) * i, 1.27, z + a, 0.22, 2.54, 0.22);
    m.block(paint, i * 0.68, h + 1, z + 0.11, 0.15, 2, 0.14);
  }
  if (m.level === 2) return;
  for (let j = 1; j < bays; j++) {
    const post = w * (j / bays - 0.5);
    if (!room || Math.abs(post - x) > 0.86) m.block(oak, post, 1.32, z + a, 0.17, 2.6, 0.17);
  }
  for (const [l, r] of [
    [-w / 2, x - 0.86],
    [x + 0.86, w / 2],
  ]) {
    m.block(oak, (l + r) / 2, 1, z + a, r - l, 0.11, 0.18);
    m.block(shingle, (l + r) / 2, 1.09, z + a, r - l, 0.08, 0.2);
    const span = Math.ceil((r - l) / 0.23);
    for (let k = 0; k <= span; k++) m.block(paint, l + ((r - l) * k) / span, 0.5, z + a, 0.08, 1, 0.09);
  }
  if (m.level) return;
  for (let k = 0; k < Math.floor(h / 0.24); k++) {
    for (const i of [-1, 1])
      for (const j of [-1, 1])
        m.block(
          k % 2 ? 0x986246 : 0x67402b,
          (i * w) / 2,
          k * 0.24 + 0.12,
          j * z,
          k % 2 ? 0.67 : 0.31,
          0.21,
          k % 2 ? 0.31 : 0.67,
        );
  }
  for (let f = 1; f < n; f++)
    for (let j = 0; j < bays; j++) {
      const u = ((j + 0.5) * w) / bays - w / 2;
      m.block(sill, u, s * f + 0.76, z + 0.09, 1.65, 0.13, 0.21);
      for (const i of [-1, 1]) m.block(paint, u + i * 0.86, s * f + s * 0.5 + 0.17, z + 0.08, 0.26, s - 1.37, 0.1);
    }
}
