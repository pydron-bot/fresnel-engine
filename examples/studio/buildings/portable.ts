import * as T from 'three/webgpu';
import { sample, type Point } from '../../../src/experimental/buildings/layout';
import type { Parcel, Face } from '../../../src/experimental/buildings/parcel';
import { closeFaces } from './details';
import { elevation } from './elevations';

type Rect = [number, number, number, number];
const span = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// Project the real canopy, returns, balconies and plant onto two receivers.
// Composite once per plane so overlapping supports cast one consistent shadow.
function cast(
  c: CanvasRenderingContext2D,
  faces: Face[],
  rect: Rect,
  plane: number,
  roof: boolean,
  w: number,
  h: number,
  left = -w / 2,
) {
  const [x, y, a, b] = rect;
  const mask = document.createElement('canvas');
  mask.width = Math.ceil(a);
  mask.height = Math.ceil(b);
  const ink = mask.getContext('2d')!;
  ink.fillStyle = '#0d1c28';
  for (const f of faces) {
    if (f.tile !== undefined) continue;
    const depth = roof ? 1 : 2;
    if (!f.p.some((v) => v[depth] > plane + 0.012)) continue;
    if (f.p.some((v) => v[depth] < plane - 0.21)) continue;
    ink.beginPath();
    for (const v of f.p) {
      const d = Math.max(0, v[depth] - plane);
      const u = v[0] + (roof ? 0.47 : 0.62) * d;
      const t = roof ? v[2] + h / 2 - 0.76 * d : h - v[1] + 1.31 * d;
      ink.lineTo(((u - left) * a) / w, (t * b) / h);
    }
    ink.fill();
  }
  c.save();
  c.globalAlpha = 0.36;
  c.drawImage(mask, x, y, a, b);
  c.restore();
}

// Use the same 1536 × 922 texture allocation as the old cropped district tile.
// Reuse the lower strip for surfacing otherwise untextured faces.
export function portable(site: Parcel, withDistance = false) {
  const canvas = document.createElement('canvas');
  const width = (canvas.width = 1536),
    height = (canvas.height = 922);
  const c = canvas.getContext('2d')!;
  const r = site.recipe,
    tower = r.kind === 'tower',
    mill = r.kind === 'factory';
  const cols = tower ? 4 : mill ? 3 : site.facades.length === 4 ? 2 : 3;
  const rows = Math.ceil(site.facades.length / cols);
  const base = 712;
  const faces = closeFaces(site);
  const walls = site.facades.map((wall, i): Rect => {
    const w = width / cols,
      h = base / rows,
      x = (i % cols) * w,
      y = Math.floor(i / cols) * h;
    c.save();
    c.translate(x, y);
    c.scale(w / wall.width, h / wall.height);
    c.beginPath();
    c.rect(0, 0, wall.width, wall.height);
    c.clip();
    elevation(c, site, wall, i);
    c.restore();
    return [x + 1, y + 1, w - 2, h - 2];
  });
  function tile(index: number, fill: string) {
    const x = index * 384;
    c.fillStyle = fill;
    c.fillRect(x, base, 384, 210);
    return [x + 2, base + 2, 380, 206] as Rect;
  }
  const felt = tile(0, '#d8d6d2'),
    ribs = tile(1, '#d4d5d2'),
    rail = tile(2, '#e0e4ea'),
    plain = tile(3, '#ffffff');
  for (let i = 0; i < 384; i += 32) {
    c.fillStyle = '#151d2c49';
    c.fillRect(i, base, 2, 210);
    c.fillStyle = '#ffffffaa';
    c.fillRect(i + 2, base, 1, 210);
    c.fillStyle = '#161c27b0';
    c.fillRect(i + 384, base, 6, 210);
    c.fillStyle = '#ffffff';
    c.fillRect(i + 391, base, 4, 210);
  }
  for (let i = 0; i < 210; i += 42) {
    c.fillStyle = '#3c3f485a';
    c.fillRect(0, base + i, 384, 1);
  }
  for (const x of [0, 384, 768]) {
    const shade = c.createLinearGradient(0, base, 0, height);
    shade.addColorStop(0, '#1d293689');
    shade.addColorStop(0.12, '#1d293604');
    shade.addColorStop(0.69, x === 768 ? '#21344249' : '#21344200');
    shade.addColorStop(1, '#11152277');
    c.fillStyle = shade;
    c.fillRect(x, base, 384, 210);
  }
  const front = site.facades[0];
  cast(c, faces, walls[0], r.depth / 2 + (mill ? r.hall : 0), false, front.width, front.height, -r.width / 2);
  const roof: Rect = [1154, base + 2, 340, 206];
  const top = r.storey * r.floors + (r.kind === 'apartments' ? 0.4 : 0);
  // The flats have a 16.5 cm projecting roof slab. Tower terraces narrow at each setback.
  const cut = tower ? 2 * (1.4 + 1.5 * r.setbacks) : r.kind === 'apartments' ? -0.33 : 0;
  const rw = r.width - cut,
    rd = r.depth - cut;
  if (!mill) {
    c.drawImage(canvas, ...felt, ...roof);
    cast(c, faces, roof, top, true, rw, rd);
  }
  // One deterministic grain pass over painted areas. Leave the white chip clean.
  const pixels = c.getImageData(0, 0, width, height);
  for (let i = 0; i < width * height; i++) {
    if (i >= base * width && i % width >= 1496) continue;
    const slot = Math.floor(i / (width * 3)) * 512 + Math.floor((i % width) / 3);
    const a = (sample(r.seed, slot) - 0.5) * (i < base * width ? 7 + 14 * r.wear : 26);
    for (let k = 0; k < 3; k++) pixels.data[i * 4 + k] += a;
  }
  c.putImageData(pixels, 0, 0);
  plain[0] = 1504;
  plain[2] = 16;
  function surface(f: Face) {
    if (f.tile !== undefined) return walls[f.tile];
    const [a, b, d] = f.p;
    if (f.p.length !== 4 || span(a, b) < 0.59 || span(b, d) < 0.59) return plain;
    if (mill) {
      if (f.color === 0x526876) return ribs;
      if (f.color === 0x96c6ce) return rail;
      if (Math.abs(span(b, d) - 2.4) < 0.01) return ribs;
    }
    if (f.color === 0x537785 || f.color === 0x506674) return rail;
    if (a[1] === b[1] && a[1] === d[1] && a[1] > 0.1) return felt;
    return plain;
  }
  function bake(level: Face[]) {
    const positions: number[] = [],
      colors: number[] = [],
      uv: number[] = [],
      indices: number[] = [];
    const ink = new T.Color();
    for (const f of level) {
      const start = positions.length / 3;
      const deck =
        !mill &&
        f.tile === undefined &&
        f.p.every(
          (v) =>
            Math.abs(v[1] - top) < 0.005 && Math.abs(v[0]) <= rw / 2 + 0.001 && Math.abs(v[2]) <= rd / 2 + 0.001,
        ) &&
        span(f.p[0], f.p[1]) > 1;
      const [x, y, w, h] = deck ? roof : surface(f);
      const [l, b, right, t] = f.uv ?? [0, 0, 1, 1];
      ink.setHex(f.color);
      for (const [j, v] of f.p.entries()) {
        const sun = f.pane ? (j < 2 ? 0.76 : 1) : f.tile === undefined && v[1] <= 0.22 ? 0.64 : 1;
        positions.push(...v);
        colors.push(ink.r * sun, ink.g * sun, ink.b * sun);
        if (deck) uv.push((x + (0.5 + v[0] / rw) * w) / width, (y + (0.5 + v[2] / rd) * h) / height);
        else uv.push((x + (j === 0 || j === 3 ? l : right) * w) / width, (y + (1 - (j < 2 ? b : t)) * h) / height);
        if (j >= 2) indices.push(start, start + j - 1, start + j);
      }
    }
    const geometry = new T.BufferGeometry();
    geometry.setIndex(indices);
    geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
    geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    return geometry;
  }
  return { geometry: bake(faces), canvas, distant: withDistance ? bake(site.levels[2]) : undefined };
}
