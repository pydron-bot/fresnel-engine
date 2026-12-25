/**
 * Turns triangles into the floor of one navigation tile: columns of cells, each with the levels somebody can stand on.
 * What is too steep, too low or too close to a wall or a drop is left out. A tile is plain data, so it can be built in a
 * worker or ahead of time and stored.
 */
import { colliderMaxY, colliderMinY, type Collider } from '../../physics/collision';

export interface NavSettings {
  /** Width of a cell, m (default 0.2). Smaller finds tighter ways and costs more. */
  cell?: number;
  /** Cells along each side of a tile (default 80: tiles of 16 m). */
  cells?: number;
  /** Of the widest agent, m (default 0.3): the floor ends this far from walls and drops. */
  radius?: number;
  /** Of the tallest agent, m (default 1.8). */
  height?: number;
  /** The highest step, m (default 0.4). */
  climb?: number;
  /** The steepest ground, degrees (default 45). */
  slope?: number;
}
export type NavRules = Required<NavSettings>;

/** Triangles to walk on or to be stopped by: counter-clockwise seen from above is floor. */
export interface NavGeometry {
  vertices: ArrayLike<number>;
  indices: ArrayLike<number>;
}

/** One built tile. Plain data. */
export interface NavMeshTile {
  format: 1;
  rules: NavRules;
  x: number;
  z: number;
  /** The levels of column `i` (`row * cells + column`) are `first[i]` to `first[i + 1]`, lowest first. */
  first: Uint32Array;
  /** Height of each level at the middle of its cell, and the lowest thing above it (Infinity under the sky). */
  floor: Float32Array;
  roof: Float32Array;
}

const range = (v: number, lo: number, hi: number, what: string): number => {
  if (!(v >= lo && v <= hi)) throw new RangeError(`Navigation ${what} must be ${lo} to ${hi}`);
  return v;
};

export function navRules(s: NavSettings = {}): NavRules {
  const cells = range(s.cells ?? 80, 8, 256, 'tile cells');
  if (!Number.isInteger(cells)) throw new RangeError('Navigation tile cells must be whole');
  return {
    cells, cell: range(s.cell ?? 0.2, 0.02, 10, 'cell size'), radius: range(s.radius ?? 0.3, 0, 20, 'agent radius'), height: range(s.height ?? 1.8, 0.1, 100, 'agent height'),
    climb: range(s.climb ?? 0.4, 0, 10, 'step height'), slope: range(s.slope ?? 45, 0, 85, 'slope'),
  };
}

/** A height field (`heights[row * columns + column]`, centred on `position`) as triangles. */
export function navHeightfield(columns: number, rows: number, heights: ArrayLike<number>, size: readonly [number, number], position: readonly [number, number, number] = [0, 0, 0]): NavGeometry {
  if (!Number.isInteger(columns) || !Number.isInteger(rows) || columns < 2 || rows < 2 || heights.length !== columns * rows) throw new RangeError('A height field needs columns × rows heights, at least 2 × 2');
  const vertices = new Float64Array(columns * rows * 3), indices = new Uint32Array((columns - 1) * (rows - 1) * 6);
  for (let i = 0; i < columns * rows; i++) {
    vertices[i * 3] = position[0] + ((i % columns) / (columns - 1) - 0.5) * size[0];
    vertices[i * 3 + 1] = position[1] + heights[i];
    vertices[i * 3 + 2] = position[2] + (Math.floor(i / columns) / (rows - 1) - 0.5) * size[1];
  }
  let k = 0;
  for (let i = 0; i < columns * (rows - 1); i++) if ((i + 1) % columns) for (const v of [i, i + columns, i + 1, i + 1, i + columns, i + columns + 1]) indices[k++] = v;
  return { vertices, indices };
}

/** The colliders of a `CollisionWorld` as solid blocks: walls to go round, and roofs to stand on where one can get up. */
export function navColliders(colliders: Iterable<Collider>): NavGeometry {
  const vertices: number[] = [], indices: number[] = [];
  for (const c of colliders) {
    const lo = colliderMinY(c), hi = colliderMaxY(c), at = vertices.length / 3;
    // Counter-clockwise seen from above.
    let ring: [number, number][];
    if (c.kind === 'box') ring = [[c.minX, c.minZ], [c.minX, c.maxZ], [c.maxX, c.maxZ], [c.maxX, c.minZ]];
    else if (c.kind === 'obb') ring = [[-c.halfW, -c.halfD], [-c.halfW, c.halfD], [c.halfW, c.halfD], [c.halfW, -c.halfD]].map(([x, z]) => [c.cx + x * c.cos + z * c.sin, c.cz - x * c.sin + z * c.cos]);
    else ring = ROUND.map(([x, z]) => [c.x + x * c.radius, c.z + z * c.radius]);
    const n = ring.length;
    for (const y of [lo, hi]) for (const [x, z] of ring) vertices.push(x, y, z);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      indices.push(at + i, at + j, at + n + i, at + n + i, at + j, at + n + j);
      if (i > 1) indices.push(at + n, at + n + i - 1, at + n + i, at, at + i, at + i - 1);
    }
  }
  return { vertices, indices };
}
/** Twelve corners round a circle, just outside it so that nobody cuts through. */
const ROUND: readonly (readonly [number, number])[] = (() => {
  const s = Math.sqrt(3) / 2, k = 1 / Math.sqrt((2 + Math.sqrt(3)) / 4);
  const quarter = [[1, 0], [s, 0.5], [0.5, s]], out: [number, number][] = [];
  for (let q = 0; q < 4; q++) for (const [x, z] of quarter) out.push(([[x, -z], [-z, -x], [-x, z], [z, x]] as [number, number][])[q].map((v) => v * k) as [number, number]);
  return out;
})();

/** How far beyond its own edge a tile looks, m: give `buildNavTile` geometry this far out, or its border won't fit its neighbour's. */
export function navMargin(settings: NavSettings = {}): number {
  const r = navRules(settings);
  return (Math.ceil(r.radius / r.cell) + 2) * r.cell;
}

const EPS = 1e-9;

/** Solid stretches of one column, lowest first: bottom, top, height at the middle, walkable. */
type Column = number[];

class Raster {
  readonly columns: (Column | undefined)[];
  private poly: number[] = [];
  private strip: number[] = [];
  private piece: number[] = [];

  constructor(readonly x0: number, readonly z0: number, readonly cell: number, readonly n: number, private readonly join: number) {
    this.columns = new Array<Column | undefined>(n * n);
  }

  add(g: NavGeometry, steep: number): void {
    const { vertices: v, indices, } = g, { x0, z0, cell, n } = this;
    if (indices.length % 3 || v.length % 3) throw new RangeError('Navigation geometry needs whole triangles');
    for (let t = 0; t < indices.length; t += 3) {
      const a = indices[t] * 3, b = indices[t + 1] * 3, c = indices[t + 2] * 3;
      const ax = v[a], ay = v[a + 1], az = v[a + 2], bx = v[b], by = v[b + 1], bz = v[b + 2], cx = v[c], cy = v[c + 1], cz = v[c + 2];
      if (!Number.isFinite(ax + ay + az + bx + by + bz + cx + cy + cz)) throw new RangeError('Navigation geometry has a corner that is no number');
      const c0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) - x0) / cell + EPS)), c1 = Math.min(n - 1, Math.ceil((Math.max(ax, bx, cx) - x0) / cell - EPS) - 1);
      const r0 = Math.max(0, Math.floor((Math.min(az, bz, cz) - z0) / cell + EPS)), r1 = Math.min(n - 1, Math.ceil((Math.max(az, bz, cz) - z0) / cell - EPS) - 1);
      if (c0 > c1 || r0 > r1) {
        this.along(ax, ay, az, bx, by, bz, cx, cy, cz);
        continue;
      }
      const ux = bx - ax, uy = by - ay, uz = bz - az, wx = cx - ax, wy = cy - ay, wz = cz - az;
      const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx, l = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (!(l > 0)) continue;
      const walk = ny >= steep * l;
      this.poly.length = 0;
      this.poly.push(ax, ay, az, bx, by, bz, cx, cy, cz);
      for (let r = r0; r <= r1; r++) {
        cut(this.poly, 2, z0 + r * cell, z0 + (r + 1) * cell, this.strip);
        if (this.strip.length < 9) continue;
        for (let k = c0; k <= c1; k++) {
          cut(this.strip, 0, x0 + k * cell, x0 + (k + 1) * cell, this.piece);
          const p = this.piece;
          if (p.length < 9) continue;
          let lo = Infinity, hi = -Infinity;
          for (let i = 1; i < p.length; i += 3) {
            if (p[i] < lo) lo = p[i];
            if (p[i] > hi) hi = p[i];
          }
          const x = x0 + (k + 0.5) * cell, z = z0 + (r + 0.5) * cell;
          const mid = ny > EPS * l || ny < -EPS * l ? Math.min(hi, Math.max(lo, ay - (nx * (x - ax) + nz * (z - az)) / ny)) : hi;
          this.fill(r * n + k, lo, hi, mid, walk);
        }
      }
    }
  }

  /** A wall that runs exactly along the edge between cells takes the ones behind it, where its solid is. */
  private along(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number): void {
    const { x0, z0, cell, n } = this, lo = Math.min(ay, by, cy), hi = Math.max(ay, by, cy);
    const nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay), nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    const at = (v: number): number => Math.floor(v / cell + EPS), end = (v: number): number => Math.ceil(v / cell - EPS) - 1;
    let c0 = at(Math.min(ax, bx, cx) - x0), c1 = end(Math.max(ax, bx, cx) - x0), r0 = at(Math.min(az, bz, cz) - z0), r1 = end(Math.max(az, bz, cz) - z0);
    if (c0 > c1) c0 = c1 = nx > 0 ? c1 : c0;
    if (r0 > r1) r0 = r1 = nz > 0 ? r1 : r0;
    for (let r = Math.max(0, r0); r <= Math.min(n - 1, r1); r++) for (let c = Math.max(0, c0); c <= Math.min(n - 1, c1); c++) this.fill(r * n + c, lo, hi, hi, false);
  }

  /** Add a solid stretch, joined with those it touches. Of two tops as good as level the walkable one counts. */
  private fill(i: number, lo: number, hi: number, mid: number, walk: boolean): void {
    const s = (this.columns[i] ??= []);
    let w = walk ? 1 : 0, k = 0;
    while (k < s.length && s[k + 1] < lo - EPS) k += 4;
    let last = k;
    while (last < s.length && s[last] <= hi + EPS) {
      if (s[last + 1] > hi + this.join || (s[last + 1] > hi && w <= s[last + 3])) {
        mid = s[last + 2];
        w = s[last + 3];
      } else if (s[last + 1] >= hi - this.join && s[last + 3] > w) {
        mid = s[last + 2];
        w = 1;
      }
      lo = Math.min(lo, s[last]);
      hi = Math.max(hi, s[last + 1]);
      last += 4;
    }
    s.splice(k, last - k, lo, hi, mid, w);
  }
}

/** The part of a polygon between two planes across an axis. */
function cut(p: readonly number[], axis: 0 | 2, lo: number, hi: number, out: number[]): void {
  half(p, axis, lo, 1, HALF);
  half(HALF, axis, hi, -1, out);
}
const HALF: number[] = [];
function half(p: readonly number[], axis: 0 | 2, at: number, side: 1 | -1, out: number[]): void {
  out.length = 0;
  for (let i = 0; i < p.length; i += 3) {
    const j = i + 3 < p.length ? i + 3 : 0, a = side * (p[i + axis] - at), b = side * (p[j + axis] - at);
    if (a >= 0) out.push(p[i], p[i + 1], p[i + 2]);
    if ((a > 0 && b < 0) || (a < 0 && b > 0)) {
      const t = a / (a - b);
      out.push(p[i] + t * (p[j] - p[i]), p[i + 1] + t * (p[j + 1] - p[i + 1]), p[i + 2] + t * (p[j + 2] - p[i + 2]));
    }
  }
}

/** The four ways out of a cell: +x, +z, −x, −z. Way `d` leads back by `d ^ 2`. */
export const WAY_X = [1, 0, -1, 0] as const;
export const WAY_Z = [0, 1, 0, -1] as const;

/** Can one step from a level to the one beside it? */
export function steps(rules: NavRules, floorA: number, roofA: number, floorB: number, roofB: number): boolean {
  const d = floorB - floorA;
  return d <= rules.climb && d >= -rules.climb && Math.min(roofA, roofB) - Math.max(floorA, floorB) >= rules.height;
}

/**
 * Build tile (x, z), which covers `x × size` to `(x + 1) × size` metres. Pass every piece of geometry that reaches into it
 * or comes within {@link navMargin} of it; more does no harm.
 */
export function buildNavTile(settings: NavSettings, x: number, z: number, geometry: readonly NavGeometry[]): NavMeshTile {
  const rules = navRules(settings), { cell, cells, height } = rules;
  if (!Number.isInteger(x) || !Number.isInteger(z)) throw new RangeError('Navigation tiles have whole coordinates');
  const pad = Math.ceil(rules.radius / cell) + 2, n = cells + pad * 2, size = cell * cells;
  const raster = new Raster(x * size - pad * cell, z * size - pad * cell, cell, n, Math.min(rules.climb, 0.1));
  const steep = Math.cos((rules.slope * Math.PI) / 180) - 1e-6;
  for (const g of geometry) raster.add(g, steep);
  // Levels: what is walkable and has room above it.
  const start = new Uint32Array(n * n + 1), floors: number[] = [], roofs: number[] = [];
  for (let i = 0; i < n * n; i++) {
    const s = raster.columns[i];
    if (s)
      for (let k = 0; k < s.length; k += 4) {
        const roof = k + 4 < s.length ? s[k + 4] : Infinity;
        if (!s[k + 3] || roof - s[k + 1] < height) continue;
        floors.push(s[k + 2]);
        roofs.push(roof);
      }
    start[i + 1] = floors.length;
  }
  const count = floors.length, next = new Int32Array(count * 4).fill(-1);
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++)
      for (let a = start[r * n + c]; a < start[r * n + c + 1]; a++)
        for (let d = 0; d < 4; d++) {
          const u = c + WAY_X[d], w = r + WAY_Z[d];
          if (u < 0 || w < 0 || u >= n || w >= n) continue;
          for (let b = start[w * n + u]; b < start[w * n + u + 1]; b++) if (steps(rules, floors[a], roofs[a], floors[b], roofs[b])) next[a * 4 + d] = b;
        }
  const off = wallDistance(next, count), least = rules.radius / cell;
  const first = new Uint32Array(cells * cells + 1), floor: number[] = [], roof: number[] = [];
  for (let r = 0; r < cells; r++)
    for (let c = 0; c < cells; c++) {
      const i = (r + pad) * n + c + pad;
      for (let a = start[i]; a < start[i + 1]; a++) {
        if (off[a] < least - 1e-6) continue;
        floor.push(floors[a]);
        roof.push(roofs[a]);
      }
      first[r * cells + c + 1] = floor.length;
    }
  return { format: 1, rules, x, z, first, floor: Float32Array.from(floor), roof: Float32Array.from(roof) };
}

/** How far the middle of each level is from the nearest wall or drop, in cells, walking straight or diagonally. */
function wallDistance(next: Int32Array, count: number): Float32Array {
  const d = new Float32Array(count).fill(Infinity), queue = new Int32Array(count * 2);
  for (let a = 0; a < count; a++) {
    if (next[a * 4] < 0 || next[a * 4 + 1] < 0 || next[a * 4 + 2] < 0 || next[a * 4 + 3] < 0) d[a] = 0.5;
    // Only a corner is missing.
    else for (let k = 0; k < 4; k++) if (next[next[a * 4 + k] * 4 + ((k + 1) & 3)] < 0) d[a] = Math.SQRT1_2;
  }
  // Two sweeps don't do across levels, so distances spread until nothing changes; rings are few.
  let from = 0, to = 0;
  const queued = new Uint8Array(count);
  const push = (a: number): void => {
    if (queued[a]) return;
    queued[a] = 1;
    queue[to] = a;
    to = (to + 1) % queue.length;
  };
  for (let a = 0; a < count; a++) if (d[a] < Infinity) push(a);
  while (from !== to) {
    const a = queue[from];
    from = (from + 1) % queue.length;
    queued[a] = 0;
    for (let k = 0; k < 4; k++) {
      const b = next[a * 4 + k];
      if (b < 0) continue;
      if (d[a] + 1 < d[b]) {
        d[b] = d[a] + 1;
        push(b);
      }
      const c = next[b * 4 + ((k + 1) & 3)];
      if (c >= 0 && d[a] + Math.SQRT2 < d[c] - 1e-6) {
        d[c] = d[a] + Math.SQRT2;
        push(c);
      }
    }
  }
  return d;
}
