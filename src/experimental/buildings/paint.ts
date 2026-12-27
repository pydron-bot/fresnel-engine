import { sample, type CottageRecipe, type Point } from './layout';
import type { BuiltHouse } from './cottage';
import type { Paint, Panel } from './surface';

export type Cottage = BuiltHouse<CottageRecipe>;
export const pigments = {
  lime: [238, 218, 175],
  oak: [97, 56, 38],
  reed: [209, 147, 70],
  ridge: [159, 96, 43],
  glass: [51, 62, 69],
  shutter: [61, 125, 122],
  stone: [144, 130, 113],
  iron: [47, 42, 46],
  brick: [149, 74, 54],
  lamp: [255, 218, 115],
  leaf: [70, 132, 49],
  petal: [244, 89, 78],
  floor: [129, 86, 53],
  dark: [43, 29, 30],
  rope: [248, 210, 138],
} satisfies Record<Exclude<Paint, 'facade' | 'portrait'>, Point>;
const tiles = Object.keys(pigments) as (keyof typeof pigments)[];
const clamp = (v: number) => Math.min(255, Math.max(0, Math.round(v)));
export const turns = 16;
export const atlasSide = 2048;
export interface Patch {
  x: number;
  y: number;
  size: number;
}
export function patch(key: Paint, house = 0, tile = 0, large = false): Patch {
  if (key === 'facade') {
    const slot = house * 4 + tile;
    return { x: (slot % 21) * 96, y: 512 + Math.floor(slot / 21) * 96, size: 96 };
  }
  if (key === 'portrait') {
    const slot = house * turns + tile,
      size = large ? 168 : 48,
      columns = Math.floor(atlasSide / size);
    return { x: (slot % columns) * size, y: (large ? 640 : 1280) + Math.floor(slot / columns) * size, size };
  }
  const slot = tiles.indexOf(key);
  return { x: (slot % 8) * 256, y: Math.floor(slot / 8) * 256, size: 256 };
}
export function materialPixels() {
  const out = new Uint8Array(atlasSide * atlasSide * 4);
  for (const key of tiles) {
    const p = patch(key);
    for (let y = 0; y < 256; y++)
      for (let x = 0; x < 256; x++) {
        const idx = (p.y + y) * atlasSide + p.x + x;
        const grain = sample(87, idx);
        let light = 0.945 + grain * 0.11;
        if (key === 'reed' || key === 'ridge') {
          const strand = Math.floor(x + 1.1 * Math.sin(y * 0.043 + x * 0.18));
          const fiber = sample(77, strand + Math.floor(y / 52) * 283);
          light *= 0.74 + 0.19 * sample(41, strand) + 0.26 * fiber + 0.09 * Math.sin(0.097 * x + 0.041 * y);
          const row = y + 6 * sample(150, strand) + 2 * Math.sin(x * 0.25) + 1.8 * Math.sin(x * 0.05);
          light *= row % 52 < 3 ? 0.82 : 0.88 + 0.18 * ((row % 52) / 52);
        } else if (key === 'stone' || key === 'brick') {
          const brick = key === 'brick',
            rows = brick ? 15 : 5,
            h = 256 / rows,
            j = Math.floor(y / h),
            w = brick ? 40 : 31;
          const a = x + (j % 2) * w * 0.5 + Math.sin(y * 0.24) * 0.95;
          const cell = Math.floor(a / w) + j * 47;
          light *= 0.76 + sample(697, cell) * 0.46 + grain * 0.09;
          if (a % w < 1.6 || y % h < 1.6) light *= 0.53;
          else if (y % h < 3 || a % w < 3) light *= 1.22;
        } else if (['shutter', 'oak', 'floor'].includes(key)) {
          const ring = x + 5 * Math.sin(y / 69) + Math.sin(x / 8 + y / 30) * 2;
          light *= 0.84 + 0.09 * Math.sin(ring * 0.33) + 0.17 * sample(137, Math.floor(ring / 3));
          if (key === 'shutter' && x % 85 < 5) light *= 0.48;
          if (key === 'floor' && x % 23 < 2) light *= 0.48;
        } else if (key === 'lime') {
          light *=
            0.96 +
            0.035 * Math.sin(x * 0.08 + Math.sin(y * 0.13)) +
            0.04 * sample(452, Math.floor(x / 6) + Math.floor(y / 6) * 89);
          light *= 1 - 0.21 * Math.exp(-Math.min(x, 255 - x, y, 255 - y) / 14);
        }
        for (let k = 0; k < 3; k++) out[idx * 4 + k] = clamp(pigments[key][k] * light);
        // The unused alpha of an opaque material holds a continuous weather mask.
        // Broad damp patches break up at the scale of individual reeds.
        let stain = 0;
        if (['reed', 'oak', 'shutter', 'lime', 'ridge'].includes(key)) {
          const eddy =
            Math.sin(0.036 * x + 1.4 * Math.sin(y * 0.041)) +
            0.64 * Math.cos(0.053 * y - 0.021 * x) +
            0.32 * Math.sin(x * 0.12 + y * 0.13) +
            0.68 * (grain - 0.5);
          stain = Math.min(1, Math.max(0, 0.55 * eddy + 0.47 - y / 490));
        }
        out[idx * 4 + 3] = Math.round(255 * (1 - stain));
      }
  }
  return out;
}

// The same pigments are used for geometry and for baked elevations.
const palettes = {
  reed: [
    [223, 173, 93],
    [186, 132, 76],
    [192, 155, 106],
    [176, 137, 87],
    [231, 189, 114],
    [166, 126, 74],
  ],
  lime: [
    [251, 231, 190],
    [243, 221, 183],
    [218, 214, 190],
    [251, 211, 170],
    [227, 223, 204],
  ],
  oak: [
    [85, 54, 36],
    [109, 70, 48],
    [70, 54, 47],
    [96, 62, 48],
  ],
  shutter: [
    [55, 108, 113],
    [148, 66, 49],
    [89, 117, 77],
    [62, 85, 117],
    [138, 103, 65],
    [87, 120, 111],
  ],
} as const;
const aged = { reed: [119, 115, 104], lime: [192, 178, 148], oak: [86, 77, 66], shutter: [117, 122, 109] };
type Finish = keyof typeof palettes;
const slot = { reed: 961, lime: 962, oak: 963, shutter: 964 };

/** Albedo multiplier inside a damp patch. North is world −Z even on a rotated lot. */
export function weather(r: CottageRecipe, p: Panel, turn = 0): Point {
  const k = p.paint,
    w = r.wear;
  if (k === 'reed') {
    const z = p.corners.reduce((sum, v) => sum + v[2], 0);
    const north = Math.max(0, -Math.sign(z) * Math.cos(turn));
    return [1 - w * (0.24 + 0.23 * north), 1 - w * (0.23 + 0.09 * north), 1 - w * (0.27 + 0.35 * north)];
  }
  if (k === 'lime') return [1 - 0.23 * w, 1 - 0.26 * w, 1 - 0.28 * w];
  if (k === 'oak' || k === 'shutter' || k === 'ridge') return [1 + 0.24 * w, 1 + 0.25 * w, 1 + 0.3 * w];
  return [1, 1, 1];
}
function palette(r: CottageRecipe, finish: Finish): Point {
  const options = palettes[finish],
    selected = options[Math.floor(sample(r.seed, slot[finish]) * options.length)];
  const amount = r.wear * (finish === 'reed' ? 1 : 0.68);
  return selected.map((v, i) => (v + (aged[finish][i] - v) * amount) / pigments[finish][i]) as Point;
}

export function tint(r: CottageRecipe, p: Panel, night: boolean, turn = 0): Point {
  const [a, b, c] = p.corners;
  const x = b[0] - a[0],
    y = b[1] - a[1],
    z = b[2] - a[2],
    u = c[0] - a[0],
    v = c[1] - a[1],
    w = c[2] - a[2];
  const nx = y * w - z * v,
    ny = z * u - x * w,
    nz = x * v - y * u;
  const n = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
  const cs = Math.cos(turn),
    sn = Math.sin(turn);
  const up = p.paint === 'reed' && ny < 0 ? -1 : 1;
  const face = Math.max(0, (up * (-0.54 * (nx * cs + nz * sn) + 0.76 * ny + 0.36 * (nz * cs - nx * sn))) / n);
  const k = p.paint;
  const base = sample(r.seed, 1);
  if (k === 'facade' || k === 'portrait') return [1, 1, 1];
  if (k === 'lamp') return [1.4, 1.3, 1.25];
  if (k === 'floor') return [0.48, 0.43, 0.4];
  if (k === 'glass') return night ? [4.45, 2.76, 1.4] : [1.84, 1.64, 1.47];
  const chroma: Point =
    k === 'reed' || k === 'oak' || k === 'lime' || k === 'shutter'
      ? palette(r, k)
      : k === 'petal' && base < 0.5
        ? [1, 2.2, 0.82]
        : [1, 1, 1];
  const light = (0.69 + face * 0.45) * Math.sqrt(p.tone);
  const warm = night && k === 'lime' && Math.abs(a[2] - r.depth / 2) < 0.01;
  const sun = night ? (warm ? [0.82, 0.61, 0.53] : [0.52, 0.56, 0.72]) : [1.04, 1, 0.97];
  return chroma.map((num, i) => num * light * sun[i]) as Point;
}
export function uvCorners(panel: Panel, r: CottageRecipe) {
  // The four pieces round the chimney share one uninterrupted slope.
  if (panel.paint === 'reed' && panel.corners.length === 4)
    return panel.corners.map(([x, , z]) => [
      0.5 + x / (r.width + 2 * r.overhang),
      1 - Math.abs(z) / (r.depth / 2 + r.overhang),
    ]);
  const [a, b, c] = panel.corners;
  const along = (u: Point, v: Point) => Math.abs(u[0] - v[0]) + Math.abs(u[1] - v[1]) + Math.abs(u[2] - v[2]);
  // Keep the grain along a rail rather than across it.
  return panel.paint === 'oak' && along(a, b) > along(b, c)
    ? [
        [0, 1],
        [0, 0],
        [1, 0],
        [1, 1],
      ]
    : [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ];
}
export function extent(h: Cottage) {
  return [
    Math.hypot(h.recipe.width + 2 * h.recipe.overhang, h.recipe.depth + 2 * h.recipe.overhang) * 1.02,
    h.plan.height + h.recipe.rise + 1.32,
  ];
}
// Average covered samples in light space. Blending encoded plaster with
// encoded timber darkens the edge of every narrow beam in the facade.
const linear = Float32Array.from({ length: 256 }, (_, i) => (i / 255) ** 2.2);
// Parallel projection of the middle mesh. Rasterise into the shared sheet,
// with a fresh depth buffer for each view. A two-pixel gutter separates neighbours.
export function bakeHouse(data: Uint8Array, h: Cottage, index: number, night: boolean, large: boolean, turn = 0) {
  const [width, height] = extent(h);
  const faces = h.levels[1].panels.map((f) => ({
    f,
    col: tint(h.recipe, f, night, turn),
    stain: weather(h.recipe, f, turn),
    uv: uvCorners(f, h.recipe),
    tile: patch(f.paint),
  }));
  for (let view = -4; view < turns; view++) {
    const wall = view < 0,
      i = wall ? view + 4 : view;
    const angle = (i * 2 * Math.PI) / (wall ? 4 : turns),
      sn = Math.sin(angle),
      cs = Math.cos(angle);
    const { x, y, size } = patch(wall ? 'facade' : 'portrait', index, i, large);
    // Resolve subpixel beams and muntins before mip generation.
    const side = size - 4,
      samples = wall || !large ? 2 : 1;
    const d = side * samples,
      pixels = new Uint8Array(d * d * 4),
      depth = new Float32Array(d * d).fill(-Infinity);
    const w = wall ? h.plan.sides[i].length : width,
      ht = wall ? h.plan.height : height;
    const minDepth = wall ? (i % 2 ? h.recipe.width : h.recipe.depth) / 2 - 0.12 : -Infinity;
    for (const { f, col, uv, tile, stain } of faces) {
      const pt = f.corners.map(([u, v, z], j) => [
        (0.5 + (cs * u - sn * z) / w) * d,
        ((v + (wall ? 0 : 0.22)) * d) / ht,
        sn * u + cs * z,
        ...uv[j],
      ]);
      if (wall && (pt.every((p) => p[2] < minDepth) || ['reed', 'ridge', 'rope'].includes(f.paint))) continue;
      for (let j = 1; j < pt.length - 1; j++) {
        const a = pt[0],
          b = pt[j],
          c = pt[j + 1],
          dx = b[0] - a[0],
          dy = b[1] - a[1],
          ex = c[0] - a[0],
          ey = c[1] - a[1],
          det = dx * ey - dy * ex;
        if (Math.abs(det) < 0.00001) continue;
        const l = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))),
          r = Math.min(d, Math.ceil(Math.max(a[0], b[0], c[0])));
        const lo = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))),
          hi = Math.min(d, Math.ceil(Math.max(a[1], b[1], c[1])));
        for (let row = lo; row < hi; row++)
          for (let k = l; k < r; k++) {
            const fx = k + 0.5 - a[0],
              fy = row + 0.5 - a[1],
              v = (fx * ey - fy * ex) / det,
              u = (fy * dx - fx * dy) / det,
              t = 1 - u - v;
            if (t < -1e-6 || u < -1e-6 || v < -1e-6) continue;
            const z = t * a[2] + v * b[2] + u * c[2],
              q = row * d + k;
            if (z < minDepth || z < depth[q]) continue;
            depth[q] = z;
            const tx = tile.x + Math.round((t * a[3] + v * b[3] + u * c[3]) * 255),
              ty = tile.y + Math.round((t * a[4] + v * b[4] + u * c[4]) * 255);
            const src = (ty * atlasSide + tx) * 4,
              dst = q * 4;
            for (let channel = 0; channel < 3; channel++)
              pixels[dst + channel] = clamp(
                data[src + channel] * col[channel] * (1 + (stain[channel] - 1) * (1 - data[src + 3] / 255)),
              );
            pixels[dst + 3] = 255;
          }
      }
    }
    for (let j = 0; j < side; j++)
      for (let k = 0; k < side; k++) {
        const dst = ((y + 2 + j) * atlasSide + x + 2 + k) * 4;
        for (let ch = 0; ch < 4; ch++) {
          let sum = 0;
          for (let b = 0; b < samples; b++)
            for (let a = 0; a < samples; a++) {
              const src = ((j * samples + b) * d + k * samples + a) * 4;
              const value = wall && !pixels[src + 3] ? [84, 66, 51, 255][ch] : pixels[src + ch];
              sum += ch === 3 || !wall ? value : linear[value];
            }
          const mean = sum / (samples * samples);
          data[dst + ch] = ch === 3 || !wall ? Math.round(mean) : clamp(255 * mean ** (1 / 2.2));
        }
      }
    // Restore some local contrast lost at thin mullions. Keep the alpha
    // silhouette untouched and never sample outside this atlas slot.
    if (wall || !large) {
      for (let j = 0; j < side; j++) {
        const row = ((y + 2 + j) * atlasSide + x + 2) * 4;
        pixels.set(data.subarray(row, row + side * 4), j * side * 4);
      }
      for (let j = 1; j < side - 1; j++)
        for (let k = 1; k < side - 1; k++) {
          const at = (j * side + k) * 4;
          if (pixels[at + 3] !== 255) continue;
          const dst = ((y + 2 + j) * atlasSide + x + 2 + k) * 4;
          for (let c = 0; c < 3; c++) {
            const n = at + c;
            const around = (pixels[n - 4] + pixels[n + 4] + pixels[n - side * 4] + pixels[n + side * 4]) / 4;
            data[dst + c] = clamp(pixels[n] + 0.42 * (pixels[n] - around));
          }
        }
    }
  }
}
