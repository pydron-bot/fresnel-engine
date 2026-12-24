/**
 * Ported 1:1 from the original's `world/relief.ts`.
 *
 * Raised and sunken ground nobody goes on (Northridge: docs/systems/northridge.md):
 * the mountains round a valley and the gorge under a bridge. Baked once at
 * load from the map's `mountain` and `gorge` grounds into a grid of samples
 * (RELIEF_CELL apart, out to MOUNTAIN_REACH past the map): the signed
 * distance into the relief (exact near its edge, so the edge follows the
 * outlines rather than the grid) and the height there. The skirt's mesh
 * (render/island/reliefMesh.ts) and the walls along every edge (the
 * mountains' feet, the gorges' rims: in the collision grid, so they stop
 * cars, people and shots) are both cut from the same iso-line, so what you
 * see is where you stop. Pure data.
 */
import { allAtOnce, type Steps } from '../../../src/core/steps';
import { distanceSteps, eachRun, type GroundShape } from './islandField';

/** (The original's `world/city.ts`, `world/lowKey.ts` and `world/mapFile.ts` pieces this needs.) */
type Rect = { minX: number; minZ: number; maxX: number; maxZ: number };
const GORGE_DEPTH = 14;
function obbRect(b: { cx: number; cz: number; hx: number; hz: number; rot: number }): Rect {
  const s = Math.sin(b.rot), c = Math.cos(b.rot);
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const x = b.cx + c * b.hx * u + s * b.hz * v, z = b.cz - s * b.hx * u + c * b.hz * v;
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
  }
  return { minX, minZ, maxX, maxZ };
}

/** The samples' spacing, m. */
export const RELIEF_CELL = 8;
/** A wall's thickness, m: into the relief from its edge. */
export const WALL_DEPTH = 4;
export { GORGE_DEPTH };
/** Within this of an edge the distance is measured to the outline itself, m. */
const BAND = 14;

export interface Relief {
  /** The first sample's position (a cell's middle), m. */
  minX: number;
  minZ: number;
  cell: number;
  cols: number;
  rows: number;
  /** Per sample, how far into the relief, m (+ inside a mountain or gorge, − outside). */
  inside: Float32Array;
  /** Per sample, the ground's height, m (0 off the relief, − in a gorge). */
  height: Float32Array;
  /** Per sample, 1 where it's a gorge (0 a mountain or neither). */
  gorge: Uint8Array;
  /** Boxes along every edge, WALL_DEPTH into the relief (not across an open road: `open`). */
  walls: Rect[];
}

/** A mountain's height `d` m in from its foot: a bank, a slope you'd never climb, peaks far back. */
const PROFILE = [0, 0, 3, 2.2, 20, 5, 40, 10, 80, 21, 120, 35, 180, 50, 250, 68, 400, 86];

export function mountainHeight(d: number, x: number, z: number): number {
  if (d <= 0) return 0;
  let h = PROFILE[PROFILE.length - 1];
  for (let i = 2; i < PROFILE.length; i += 2) {
    if (d <= PROFILE[i]) {
      const t = (d - PROFILE[i - 2]) / (PROFILE[i] - PROFILE[i - 2]);
      h = PROFILE[i - 1] + (PROFILE[i + 1] - PROFILE[i - 1]) * t;
      break;
    }
  }
  // Ridges and saddles further in; the foot stays as it is.
  const far = Math.min(1, d / 90);
  return Math.min(96, h * (1 + far * (0.32 * noise(x / 210, z / 210) + 0.12 * noise(x / 60 + 7.3, z / 60 - 2.1))));
}

/** A gorge's floor `d` m in from its rim: sheer walls, then the creek bed (`depth` down; a shallow one's banks as steep). */
export function gorgeHeight(d: number, depth = GORGE_DEPTH): number {
  if (d <= 0) return 0;
  const t = Math.min(1, d / (7 * Math.max(0.35, depth / GORGE_DEPTH)));
  return -depth * t * t * (3 - 2 * t);
}

/**
 * The relief of a map's grounds, or null with none. `open(x, z)`: an open
 * road crosses here (a bridge over a gorge): no wall.
 */
export const bakeRelief = (shapes: readonly GroundShape[], open?: (x: number, z: number) => boolean): Relief | null => allAtOnce(reliefSteps(shapes, open));

/** {@link bakeRelief} in small steps. */
export function* reliefSteps(shapes: readonly GroundShape[], open: (x: number, z: number) => boolean = () => false): Steps<Relief | null> {
  const mountains = shapes.filter((s) => s.kind === 'mountain');
  const gorges = shapes.filter((s) => s.kind === 'gorge');
  if (!mountains.length && !gorges.length) return null;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const s of [...mountains, ...gorges]) {
    for (let i = 0; i < s.poly.length; i += 2) {
      x0 = Math.min(x0, s.poly[i]);
      x1 = Math.max(x1, s.poly[i]);
      z0 = Math.min(z0, s.poly[i + 1]);
      z1 = Math.max(z1, s.poly[i + 1]);
    }
  }
  const cell = RELIEF_CELL;
  const gx = x0 - cell, gz = z0 - cell;
  const cols = Math.ceil((x1 - x0) / cell) + 2;
  const rows = Math.ceil((z1 - z0) / cell) + 2;
  const bounds = { x0: gx, z0: gz, x1: gx + cols * cell, z1: gz + rows * cell };
  const dm = yield* distanceTo(mountains, gx, gz, cell, cols, rows, bounds);
  // Each depth of gorge on its own (the ravine, a dry creek); where they meet the deeper wins.
  const depths = [...new Set(gorges.map((s) => s.depth ?? GORGE_DEPTH))];
  const dgs: Float32Array[] = [];
  for (const dd of depths) dgs.push((yield* distanceTo(gorges.filter((s) => (s.depth ?? GORGE_DEPTH) === dd), gx, gz, cell, cols, rows, bounds))!);
  const n = cols * rows;
  const inside = new Float32Array(n);
  const height = new Float32Array(n);
  const gorge = new Uint8Array(n);
  for (let r = 0; r < rows; r++) {
    if (r % 32 === 0) yield 'mountains: heights';
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const m = dm ? dm[i] : -1e6;
      let g = -1e6, low = 0;
      for (let k = 0; k < dgs.length; k++) {
        g = Math.max(g, dgs[k][i]);
        if (dgs[k][i] > 0) low = Math.min(low, gorgeHeight(dgs[k][i], depths[k]));
      }
      inside[i] = Math.max(m, g);
      // A mountain over a gorge's end wins.
      if (m > 0) height[i] = mountainHeight(m, gx + (c + 0.5) * cell, gz + (r + 0.5) * cell);
      else if (g > 0) {
        height[i] = low;
        gorge[i] = 1;
      }
    }
  }
  const relief: Relief = { minX: gx + cell / 2, minZ: gz + cell / 2, cell, cols, rows, inside, height, gorge, walls: [] };
  yield 'mountains: heights';
  const segs = reliefEdges(relief);
  for (let k = 0; k < segs.length; k += 6) {
    if (k % 1536 === 0) yield 'mountains: walls';
    const ax = segs[k], az = segs[k + 1], bx = segs[k + 2], bz = segs[k + 3];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 0.05) continue;
    const mx = (ax + bx) / 2, mz = (az + bz) / 2;
    if (open(mx, mz)) continue;
    // In along the field's rise (segs[k+4..5]): the box's inner face on the edge.
    const nx = segs[k + 4], nz = segs[k + 5];
    relief.walls.push(
      obbRect({ cx: mx + nx * (WALL_DEPTH / 2), cz: mz + nz * (WALL_DEPTH / 2), hx: WALL_DEPTH / 2, hz: len / 2 + 0.6, rot: Math.atan2(bx - ax, bz - az) }),
    );
  }
  return relief;
}

/** Every edge of the relief as segments: ax, az, bx, bz and the inward normal nx, nz (6 numbers each). */
export function reliefEdges(rl: Relief): number[] {
  const segs: number[] = [];
  for (let r = 0; r + 1 < rl.rows; r++) for (let c = 0; c + 1 < rl.cols; c++) isoSegments(rl, c, r, segs);
  return segs;
}

/** The relief's height at (x, z), m (bilinear; 0 off it). */
export function reliefHeight(r: Relief, x: number, z: number): number {
  const fx = (x - r.minX) / r.cell, fz = (z - r.minZ) / r.cell;
  const c = Math.floor(fx), w = Math.floor(fz);
  if (c < 0 || w < 0 || c + 1 >= r.cols || w + 1 >= r.rows) return 0;
  const tx = fx - c, tz = fz - w;
  const i = w * r.cols + c;
  const a = r.height[i] + (r.height[i + 1] - r.height[i]) * tx;
  const b = r.height[i + r.cols] + (r.height[i + r.cols + 1] - r.height[i + r.cols]) * tx;
  return a + (b - a) * tz;
}

/** How far into the relief (x, z) is, m (bilinear; − outside). */
export function reliefInside(r: Relief, x: number, z: number): number {
  const fx = (x - r.minX) / r.cell, fz = (z - r.minZ) / r.cell;
  const c = Math.floor(fx), w = Math.floor(fz);
  if (c < 0 || w < 0 || c + 1 >= r.cols || w + 1 >= r.rows) return -1e6;
  const tx = fx - c, tz = fz - w;
  const i = w * r.cols + c;
  const a = r.inside[i] + (r.inside[i + 1] - r.inside[i]) * tx;
  const b = r.inside[i + r.cols] + (r.inside[i + r.cols + 1] - r.inside[i + r.cols]) * tx;
  return a + (b - a) * tz;
}

/**
 * The square from sample (c, r) to (c+1, r+1): the part inside the relief as
 * a polygon (corners and edge crossings in order round it; the saddle's
 * middle taken as inside), into `out` as x, z, sample-weighted height
 * triples. Returns the point count (0: all outside).
 */
export function isoPolygon(rl: Relief, c: number, r: number, out: number[]): number {
  out.length = 0;
  const { cols, cell, inside: f, height: h } = rl;
  const idx = [r * cols + c, r * cols + c + 1, (r + 1) * cols + c + 1, (r + 1) * cols + c];
  const px = [c, c + 1, c + 1, c];
  const pz = [r, r, r + 1, r + 1];
  for (let k = 0; k < 4; k++) {
    const i = idx[k], j = idx[(k + 1) % 4];
    if (f[i] > 0) out.push(rl.minX + px[k] * cell, rl.minZ + pz[k] * cell, h[i]);
    if (f[i] > 0 !== f[j] > 0) {
      const t = f[i] / (f[i] - f[j]);
      out.push(rl.minX + (px[k] + (px[(k + 1) % 4] - px[k]) * t) * cell, rl.minZ + (pz[k] + (pz[(k + 1) % 4] - pz[k]) * t) * cell, 0);
    }
  }
  return out.length / 3;
}

/** The square's iso-line segments into `out`: ax, az, bx, bz, and the unit normal in (toward the relief). */
function isoSegments(rl: Relief, c: number, r: number, out: number[]): void {
  const { cols, cell, inside: f } = rl;
  const a = f[r * cols + c], b = f[r * cols + c + 1], cc = f[(r + 1) * cols + c + 1], d = f[(r + 1) * cols + c];
  if (a > 0 === b > 0 && b > 0 === cc > 0 && cc > 0 === d > 0) return;
  const ins = [a > 0, b > 0, cc > 0, d > 0];
  const v = [a, b, cc, d];
  const px = [0, 1, 1, 0];
  const pz = [0, 0, 1, 1];
  // The crossing on edge k (corner k to k+1), in world metres.
  const cross = (k: number): [number, number] => {
    const j = (k + 1) % 4;
    const t = v[k] / (v[k] - v[j]);
    return [rl.minX + (c + px[k] + (px[j] - px[k]) * t) * cell, rl.minZ + (r + pz[k] + (pz[j] - pz[k]) * t) * cell];
  };
  const edgesCrossed: number[] = [];
  for (let k = 0; k < 4; k++) if (ins[k] !== ins[(k + 1) % 4]) edgesCrossed.push(k);
  let pairs: Array<[number, number]>;
  if (edgesCrossed.length === 2) pairs = [[edgesCrossed[0], edgesCrossed[1]]];
  else {
    // A saddle: the middle decides which corners join.
    const mid = (a + b + cc + d) / 4 > 0;
    const acIn = ins[0];
    pairs = mid === acIn ? [[0, 1], [2, 3]] : [[3, 0], [1, 2]];
  }
  // Inward: up the field's slope across the square.
  let gx = (b - a + (cc - d)) / 2;
  let gz = (d - a + (cc - b)) / 2;
  const gl = Math.hypot(gx, gz) || 1;
  gx /= gl;
  gz /= gl;
  for (const [e0, e1] of pairs) {
    const p = cross(e0), q = cross(e1);
    out.push(p[0], p[1], q[0], q[1], gx, gz);
  }
}

/**
 * Signed distance into the union of `polys` at every sample, m: from the
 * mask's distance transform, measured to the outlines themselves within
 * BAND of them (not their shared sides, nor the grid's own edge), so the
 * iso-line is the outline, not the grid's steps. Null with no polygons.
 */
function* distanceTo(polys: readonly GroundShape[], gx: number, gz: number, cell: number, cols: number, rows: number, bounds: { x0: number; z0: number; x1: number; z1: number }): Steps<Float32Array | null> {
  if (!polys.length) return null;
  const mask = new Uint8Array(cols * rows);
  for (const s of polys) eachRun(s.poly, gx, gz, cell, cols, rows, (from, to) => mask.fill(1, from, to));
  const sd = yield* distanceSteps(mask, cols, rows, cell);
  const exact = new Float32Array(cols * rows).fill(Infinity);
  const inAny = (x: number, z: number) => polys.some((s) => pointIn(s.poly, x, z));
  const onBox = (x: number, z: number) => x < bounds.x0 + cell * 1.5 || x > bounds.x1 - cell * 1.5 || z < bounds.z0 + cell * 1.5 || z > bounds.z1 - cell * 1.5;
  for (const s of polys) {
    yield 'mountains: outlines';
    const p = s.poly;
    const n = p.length / 2;
    for (let i = 0; i < n; i++) {
      const ax = p[i * 2], az = p[i * 2 + 1];
      const bx = p[((i + 1) % n) * 2], bz = p[((i + 1) % n) * 2 + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 1e-6 || (onBox(ax, az) && onBox(bx, bz))) continue;
      // A side shared with another outline (a sector's spoke) is inside on both sides: no edge.
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      const nx = -(bz - az) / len, nz = (bx - ax) / len;
      if (inAny(mx + nx * 0.75, mz + nz * 0.75) && inAny(mx - nx * 0.75, mz - nz * 0.75)) continue;
      const c0 = Math.max(0, Math.floor((Math.min(ax, bx) - BAND - gx) / cell));
      const c1 = Math.min(cols - 1, Math.ceil((Math.max(ax, bx) + BAND - gx) / cell));
      const r0 = Math.max(0, Math.floor((Math.min(az, bz) - BAND - gz) / cell));
      const r1 = Math.min(rows - 1, Math.ceil((Math.max(az, bz) + BAND - gz) / cell));
      for (let r = r0; r <= r1; r++) {
        const z = gz + (r + 0.5) * cell;
        for (let c = c0; c <= c1; c++) {
          const x = gx + (c + 0.5) * cell;
          const d = segDist(x, z, ax, az, bx, bz);
          const k = r * cols + c;
          if (d < exact[k]) exact[k] = d;
        }
      }
    }
  }
  for (let k = 0; k < sd.length; k++) if (exact[k] < BAND) sd[k] = mask[k] ? exact[k] : -exact[k];
  return sd;
}

function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
  return Math.hypot(px - ax - dx * t, pz - az - dz * t);
}

function pointIn(poly: ArrayLike<number>, x: number, z: number): boolean {
  let inside = false;
  const n = poly.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const zi = poly[i * 2 + 1], zj = poly[j * 2 + 1];
    if (zi > z !== zj > z && x < ((poly[j * 2] - poly[i * 2]) * (z - zi)) / (zj - zi) + poly[i * 2]) inside = !inside;
  }
  return inside;
}

/** Smooth value noise, −1..1 (seed-free: the mountains are the map's, the same every load). */
function noise(x: number, z: number): number {
  const xi = Math.floor(x), zi = Math.floor(z);
  const tx = x - xi, tz = z - zi;
  const sx = tx * tx * (3 - 2 * tx), sz = tz * tz * (3 - 2 * tz);
  const a = hash(xi, zi), b = hash(xi + 1, zi), c = hash(xi, zi + 1), d = hash(xi + 1, zi + 1);
  return (a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz) * 2 - 1;
}

function hash(x: number, z: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(z, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
