import { envelope } from './city';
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
export function landmark(input: Design) {
  return parcel(measured(input), (m, p) => {
    const { width: w, depth: d, floors, storey, bays } = p.recipe;
    envelope(m, p, { x: 0, z: 0, w, d, h: storey * floors, bays, finish: 'landmark' });
    gallery(m, p);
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
  const base = ivory;
  rect(base, 0, 0, w, h);
  for (let y = 0; y < h; y += 0.23) rect(tone(base, 0.84), 0, y, w, 0.016);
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
      for (const l of [x, x + a * 0.76]) rect(dark && rand > 0.38 ? 0xffecaf : 0xb6bfbb, l, t, a * 0.24, b);
      rect(ivory, x + a * 0.5 - 0.025, t, 0.05, b);
      rect(trim, x - 0.12, t + b + 0.04, a + 0.24, 0.07);
    }
  }
}
