import { paneWidth } from './metric';
import { sample } from './layout';
import { paints } from './street';
import type { Parcel, Wall } from './parcel';

export type Brush = CanvasRenderingContext2D;
export const hex = (rgb: number) => '#' + rgb.toString(16).padStart(6, '0');
// Work in metres, measured down from the cornice. Each wall is painted
// once for the entire street, including the distant model and portrait.
export function streetFront(c: Brush, p: Parcel, w: Wall, hour: number) {
  const r = p.recipe,
    [board, trim, accent] = paints[r.palette],
    keys = r.kind === 'keys';
  const { width: a, height: h, bays: n, front } = w,
    s = r.storey,
    span = a / n;
  const dark = hour < 7 || hour >= 18;
  const rect = (color: string, x: number, y: number, b: number, d: number) => {
    c.fillStyle = color;
    c.fillRect(x, y, b, d);
  };
  rect(hex(board), 0, 0, a, h);
  for (let y = 0; y < h; y += keys ? 0.17 : 0.42) {
    rect(keys ? '#40231c41' : '#41210913', 0, y, a, keys ? 0.025 : 0.017);
    rect('#ffefdd55', 0, y + 0.028, a, 0.013);
  }
  for (let j = 0; j < 160; j++) {
    const x = sample(r.seed, 521 + j) * a,
      y = sample(r.seed, 812 + j) * h;
    // Rain runs down a wall: narrow streaks, not patches.
    rect(
      'rgba(84,54,29,' + r.wear * 0.13 + ')',
      x,
      y,
      0.02 + 0.07 * sample(j, 63) ** 2,
      0.25 + 1.5 * sample(j, 121) ** 2,
    );
  }
  const light = '#fff5df',
    ink = hex(trim);
  rect(ink, 0, h - 0.26, a, 0.26);
  for (let f = 0; f < r.floors; f++) {
    const y = h - (f + 1) * s;
    const shop = !keys && !f && front;
    rect('#39151540', 0, y, a, 0.18);
    rect(light, 0, y, a, 0.08);
    if (w.party) continue;
    for (let j = 0; j < n; j++) {
      const door = front && f === 0 && j === Math.floor(n / 2),
        b = (j + 0.5) * span;
      const width = door ? 1.1 : r.spacing ? paneWidth(r, !f) : shop ? span - 0.24 : span * 0.49;
      const x = b - width / 2,
        d = door ? 2.23 : shop ? 1.84 : 1.52,
        t = y + s - d - (door ? 0 : shop ? 0.36 : 0.84);
      const lit = dark && sample(r.seed + f, j + 233) < (shop ? 0.98 : 0.64);
      if (!shop && !door && keys)
        for (const sx of [-1, 1]) {
          const u = b + sx * (r.spacing ? 0.91 : span * 0.35) - (r.spacing ? 0.215 : span * 0.085);
          rect(ink, u, t, r.spacing ? 0.43 : span * 0.17, d);
          for (let i = 0; i < 10; i++) rect('#ffffff26', u, t + 0.15 * i, r.spacing ? 0.43 : span * 0.17, 0.03);
        }
      rect('#32281d50', x - 0.05, t - 0.02, width + 0.23, d + 0.24);
      rect(light, x - 0.08, t - 0.086, width + 0.16, d + 0.18);
      const sky = c.createLinearGradient(0, t, 0, t + d);
      sky.addColorStop(0, lit ? '#ffe8b0' : dark ? '#243043' : '#67959d');
      sky.addColorStop(1, lit ? '#df7b35' : '#172332');
      c.fillStyle = sky;
      c.fillRect(x, t, width, d);
      rect('#17243279', x, t, width, 0.14);
      if (shop && !door) {
        for (let l = 0; l < 4; l++) {
          const height = 0.25 + 0.42 * sample(r.seed + j, l * 31);
          rect(
            [ink, hex(accent), '#bc8a4e', '#dedbcb'][l],
            x + (width * (l + 0.1)) / 4,
            t + d - height,
            width * 0.21,
            height,
          );
        }
      } else if (!door) {
        rect(lit ? '#ab522080' : '#c7e3dd4f', x, t, width * (0.12 + 0.3 * sample(r.seed + j, f)), d);
        rect(light, b - 0.021, t, 0.042, d);
      }
      if (!door) rect(light, x, t + d * 0.41, width, 0.047);
    }
    if (shop) {
      rect(dark ? '#14171d' : ink, 0, y + 0.06, a, 0.82);
      for (const v of [0.1, 0.79]) rect('#efc28a', 0.05, y + v, a - 0.1, 0.03);
      c.save();
      c.translate(a / 2, y + 0.47);
      c.scale(0.01, 0.01);
      c.font = 'bold 54px sans-serif';
      c.fillStyle = dark ? '#ffe6a8' : '#fff2c5';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(r.sign, 0, 0, (a - 0.48) * 100);
      c.restore();
    }
  }
  for (const x of [0, a - 0.14]) rect(light, x, 0, 0.14, h);
  if (dark) rect('#10255550', 0, 0, a, h);
}
