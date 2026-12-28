import { span, segments, stride } from './landscape';
import type { StudioTile } from './worldTiles';

export const landTools = [
  'hill',
  'ridge',
  'valley',
  'terrace',
  'river',
  'coast',
  'ramp',
  'noise',
  'erode',
  'paint',
  'erase',
] as const;
export type LandTool = (typeof landTools)[number];
export type LandPoint = { x: number; z: number };
export interface LandShape {
  id: string;
  tool: LandTool;
  points: LandPoint[];
  radius: number;
  /** Rise, cut depth, target height or brush strength, depending on tool. */
  amount: number;
  /** Finish height of a ramp. */
  end: number;
  colour: number;
  seed: number;
}
export interface LandRule {
  low: number;
  high: number;
  gentle: number;
  steep: number;
  colour: number;
}
export interface TownLand {
  shapes: LandShape[];
  rules: LandRule[];
}
export function newLandShape(id: string, tool: LandTool): LandShape {
  return {
    id,
    tool,
    points: [],
    radius: tool === 'hill' ? 14 : tool === 'river' ? 5 : 8,
    amount:
      tool === 'noise'
        ? 0.65
        : tool === 'erode'
          ? 1
          : tool === 'ramp'
            ? 0
            : tool === 'coast' || tool === 'river'
              ? 3
              : 4,
    end: 5,
    colour: 0x8aaf57,
    seed: 23,
  };
}
const bounded = (v: number, lo: number, hi: number) => Number.isFinite(v) && v >= lo && v <= hi;
const colour = (c: number) => Number.isInteger(c) && bounded(c, 0, 0xffffff);
const len = (a: LandPoint, b: LandPoint) => Math.hypot(a.x - b.x, a.z - b.z);
function validate(land: TownLand) {
  if (
    !Array.isArray(land.rules) ||
    land.rules.length > 16 ||
    !Array.isArray(land.shapes) ||
    land.shapes.length > 128
  )
    throw Error('Use up to 16 rules and 128 shapes.');
  for (const r of land.rules)
    if (
      !bounded(r.low, -12, r.high) ||
      !bounded(r.high, r.low, 12) ||
      !bounded(r.gentle, 0, r.steep) ||
      !bounded(r.steep, r.gentle, 90) ||
      !colour(r.colour)
    )
      throw Error('Check rule heights, angles and colour.');
  const ids = new Set<string>();
  let total = 0;
  for (const s of land.shapes) {
    if (
      typeof s.id !== 'string' ||
      !s.id ||
      ids.has(s.id) ||
      !landTools.includes(s.tool) ||
      !bounded(s.radius, 1, 60) ||
      !bounded(s.amount, -12, 12) ||
      !bounded(s.end, -12, 12) ||
      !colour(s.colour) ||
      !Number.isInteger(s.seed) ||
      !bounded(s.seed, 0, 0xffffffff) ||
      !Array.isArray(s.points) ||
      !bounded(s.points.length, 1, 128) ||
      s.points.some((p) => !bounded(p.x, -60, 60) || !bounded(p.z, -60, 60))
    )
      throw Error('Check the land shape, size and points.');
    if (
      ['coast', 'ridge', 'valley', 'river', 'ramp'].includes(s.tool) &&
      !s.points.some((p) => len(s.points[0], p) >= 0.5)
    )
      throw Error('Draw a line at least half a metre long.');
    if ((total += s.points.length) > 2048) throw Error('Use at most 2,048 land points.');
    ids.add(s.id);
  }
}
const step = span / segments,
  size = segments * 3 + 1,
  half = span * 1.5,
  count = size * size;
const clamp = (x: number) => Math.max(-12, Math.min(12, x));
const ease = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

// Work on one shared grid. The two or four copies of a seam are only
// materialised on output, including for slope samples and erosion fluxes.
function grid(tiles: StudioTile[]) {
  const height = new Float64Array(count);
  const start = (t: StudioTile) => ((t.z + 1) * size + t.x + 1) * segments;
  if (
    tiles.length !== 9 ||
    new Set(tiles.map(start)).size !== 9 ||
    tiles.some((t) => ![t.x, t.z].every((v) => Number.isInteger(v) && Math.abs(v) <= 1))
  )
    throw Error('Land shapes need the nine town tiles.');
  for (const t of tiles)
    for (let z = 0; z < stride; z++)
      height.set(t.terrain.heights.slice(z * stride, (z + 1) * stride), start(t) + z * size);
  function output(paint?: Int32Array) {
    return tiles.map((t) => {
      const terrain = { heights: [...t.terrain.heights], paint: [...t.terrain.paint] };
      for (let z = 0; z < stride; z++)
        for (let x = 0; x < stride; x++) {
          const i = start(t) + z * size + x,
            k = z * stride + x;
          terrain.heights[k] = height[i];
          if (paint && paint[i] >= 0) terrain.paint[k] = paint[i];
        }
      return { ...t, terrain };
    });
  }
  return { height, output };
}
function noise(x: number, z: number, seed: number) {
  const hash = (i: number, j: number) => {
    let v = Math.imul(i, 0x21f0aaad) ^ Math.imul(j, 0x735a2d97) ^ seed;
    v = Math.imul(v ^ (v >>> 16), 0x7feb352d);
    v = Math.imul(v ^ (v >>> 15), 0x846ca68b);
    return ((v ^ (v >>> 16)) >>> 0) / 2147483648 - 1;
  };
  const i = Math.floor(x),
    j = Math.floor(z),
    a = ease(x - i),
    b = ease(z - j);
  const row = (q: number) => hash(i, q) * (1 - a) + hash(i + 1, q) * a;
  return row(j) * (1 - b) + row(j + 1) * b;
}
// Nearest point on the stroke, with cumulative station and oriented bank.
function visit(s: LandShape, fn: (i: number, d: number, station: number, right: boolean) => void) {
  const p = s.points,
    xs = p.map((v) => v.x),
    zs = p.map((v) => v.z),
    r = s.radius;
  const lo = (v: number[]) =>
    s.tool === 'coast' ? 0 : Math.max(0, Math.ceil((Math.min(...v) + half - r) / step));
  const hi = (v: number[]) =>
    s.tool === 'coast' ? size - 1 : Math.min(size - 1, Math.floor((Math.max(...v) + half + r) / step));
  const left = lo(xs),
    right = hi(xs),
    top = lo(zs),
    bottom = hi(zs);
  let total = 0;
  const line = p
    .slice(1)
    .map((b, i) => {
      const a = p[i],
        l = len(a, b),
        base = total;
      total += l;
      return { a, dx: b.x - a.x, dz: b.z - a.z, l, base };
    })
    .filter((v) => v.l > 0);
  for (let z = top; z <= bottom; z++)
    for (let x = left; x <= right; x++) {
      const u = x * step - half,
        v = z * step - half;
      let best = line.length ? Infinity : (u - p[0].x) ** 2 + (v - p[0].z) ** 2,
        along = 0,
        bank = false;
      for (const { a, dx, dz, l, base } of line) {
        const ax = u - a.x,
          az = v - a.z;
        const t = Math.min(1, Math.max(0, (ax * dx + az * dz) / (l * l)));
        const d = (ax - t * dx) ** 2 + (az - t * dz) ** 2;
        if (d < best) {
          best = d;
          along = (base + l * t) / total;
          bank = dx * az - dz * ax > 0;
        }
      }
      if (best <= r * r || s.tool === 'coast') fn(z * size + x, Math.sqrt(best) / r, along, bank);
    }
}
// Thermal erosion. Each pair exchanges material once per pass, only above
// the angle of repose. Accumulate before applying so stroke direction is immaterial.
function erode(h: Float64Array, mask: Float64Array, amount: number) {
  const change = new Float64Array(count);
  for (let pass = 0; pass < Math.ceil(amount * 4); pass++) {
    change.fill(0);
    const move = (a: number, b: number) => {
      const slope = h[a] - h[b];
      const q =
        Math.sign(slope) *
        Math.max(0, Math.abs(slope) - step * 0.35) *
        0.2 *
        Math.min(mask[a], mask[b]) *
        Math.min(1, amount * 4 - pass);
      change[a] -= q;
      change[b] += q;
    };
    for (let i = 0; i < count; i++)
      if (mask[i]) {
        if (i % size < size - 1) move(i, i + 1);
        if (i < count - size) move(i, i + size);
      }
    for (let i = 0; i < count; i++) h[i] = clamp(h[i] + change[i]);
  }
}
export function shapeTownLand(source: StudioTile[], land: TownLand, water: number | null) {
  validate(land);
  const { height: h, output } = grid(source);
  const sea = water ?? -1;
  for (const s of land.shapes) {
    const a = s.amount;
    if (s.tool === 'paint' || s.tool === 'erase') continue;
    if (s.tool === 'erode') {
      const mask = new Float64Array(count);
      visit(s, (i, d) => {
        mask[i] = ease(1 - d);
      });
      erode(h, mask, Math.abs(a));
      continue;
    }
    visit(s, (i, d, t, bank) => {
      const w = ease(1 - d),
        old = h[i],
        blend = (target: number, f = w) => old + (target - old) * f;
      switch (s.tool) {
        case 'hill':
        case 'ridge':
          h[i] = old + Math.abs(a) * w;
          break;
        case 'valley':
          h[i] = old - Math.abs(a) * w;
          break;
        case 'terrace':
          h[i] = blend(a, ease((1 - d) * 3));
          break;
        case 'ramp':
          h[i] = blend(a + (s.end - a) * t, ease((1 - d) * 2));
          break;
        case 'river':
          h[i] = Math.min(old, blend(sea - Math.abs(a), ease((1 - d) * 1.6)));
          break;
        case 'coast': {
          const depth = Math.max(0.25, Math.abs(a));
          h[i] = bank ? Math.min(old, sea - depth * ease(d)) : blend(Math.max(old, sea + 0.25), w);
          break;
        }
        case 'noise': {
          const x = i % size,
            z = Math.floor(i / size);
          h[i] = old + w * a * (0.7 * noise(x / 7, z / 7, s.seed) + 0.3 * noise(x / 2, z / 2, s.seed + 1));
          break;
        }
      }
      h[i] = clamp(h[i]);
    });
  }
  return output();
}
/** Paint against the final graded elevations. The last matching rule wins,
 * then hand colour wins regardless of where the stroke sits in the history. */
export function paintTownLand(tiles: StudioTile[], land: TownLand) {
  validate(land);
  const { height: h, output } = grid(tiles);
  const colours = new Int32Array(count).fill(-1);
  for (let i = 0; i < count; i++) {
    const x = i % size,
      z = Math.floor(i / size);
    const dx = (h[x < size - 1 ? i + 1 : i] - h[x ? i - 1 : i]) / (step * (x && x < size - 1 ? 2 : 1));
    const dz = (h[z < size - 1 ? i + size : i] - h[z ? i - size : i]) / (step * (z && z < size - 1 ? 2 : 1));
    const slope = (Math.atan(Math.hypot(dx, dz)) * 180) / Math.PI;
    for (const r of land.rules)
      if (h[i] >= r.low && h[i] <= r.high && slope >= r.gentle && slope <= r.steep) colours[i] = r.colour;
  }
  const base = colours.slice();
  for (const s of land.shapes)
    if (s.tool === 'paint' || s.tool === 'erase')
      visit(s, (i) => {
        colours[i] = s.tool === 'paint' ? s.colour : base[i];
      });
  return output(colours);
}
