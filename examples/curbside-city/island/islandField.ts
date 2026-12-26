/**
 * Ported 1:1 from the original's `world/islandField.ts`.
 *
 * A graph map's land and sand as signed-distance fields on a 2 m grid, baked
 * once at boot from its ground shapes, in order (scanline fill,
 * then an exact Euclidean distance transform each way). The ground shader
 * reads them from a texture (render/island/islandGround.ts); the sim reads
 * `landAt`/`coastDistance` to know who's in the water. Pure data.
 */
import { allAtOnce, type Steps } from '../../../src/core/steps';

/** (The original's `world/lowKey.ts` and `world/mapFile.ts` pieces this needs.) */
export type SurfaceKind = string;
export interface GroundShape { kind: SurfaceKind; poly: ArrayLike<number>; depth?: number }
export const landKind = (k: SurfaceKind): boolean => k !== 'sand' && k !== 'water';
const URBAN_GROUNDS = ['paved', 'park', 'plaza', 'carpark', 'waste'];
export const RURAL_GROUNDS = ['woods', 'meadow', 'gravel', 'dirt'];
export const RELIEFS = ['mountain', 'gorge'];
export const isRuralKind = (k: SurfaceKind): boolean => RURAL_GROUNDS.includes(k) || RELIEFS.includes(k);
export const isUrbanKind = (k: SurfaceKind): boolean => URBAN_GROUNDS.includes(k);

/**
 * The country's ground per cell (`IslandField.rural`): forest floor (the
 * base land), then RURAL_GROUNDS in order, lawn (round the homes, stamped
 * at load: world/islandWorld.ts), and the reliefs under the skirt.
 */
export const RURAL = { forest: 0, woods: 1, meadow: 2, gravel: 3, dirt: 4, lawn: 5, mountain: 6, gorge: 7 } as const;
/** A rural ground's (or relief's) number in the field. */
export function ruralCode(k: SurfaceKind): number {
  const g = (RURAL_GROUNDS as readonly string[]).indexOf(k);
  if (g >= 0) return g + 1;
  const r = (RELIEFS as readonly string[]).indexOf(k);
  return r >= 0 ? RURAL.mountain + r : RURAL.forest;
}
/** A map with country grounds bakes its field at this cell size (2 km across), m. */
export const RURAL_CELL = 4;

export interface IslandField {
  minX: number;
  minZ: number;
  cell: number;
  cols: number;
  rows: number;
  /** Signed distance to the coast, m: + on land, − at sea. */
  coast: Float32Array;
  /** Signed distance to the beach's edge, m: + on the sand (one value for all cells on a map with none). */
  sand: Float32Array;
  /** Per cell, the city ground on top there (index into the shapes + 1; 0 for grass, sand or water), or null with none. */
  urban: Uint8Array | null;
  /** Per cell, the country's ground (RURAL), or null on a map with none. */
  rural: Uint8Array | null;
}

const INF = 1e20;
/** The sand field of a map with no sand (a one-value field), m. */
const NO_SAND = -1000;

export function bakeIslandField(shapes: readonly GroundShape[], bounds: { minX: number; minZ: number; maxX: number; maxZ: number }, cell = 2): IslandField {
  return allAtOnce(islandFieldSteps(shapes, bounds, cell));
}

/** {@link bakeIslandField} in small steps. */
export function* islandFieldSteps(shapes: readonly GroundShape[], bounds: { minX: number; minZ: number; maxX: number; maxZ: number }, cell = 2): Steps<IslandField> {
  const cols = Math.ceil((bounds.maxX - bounds.minX) / cell);
  const rows = Math.ceil((bounds.maxZ - bounds.minZ) / cell);
  const land = new Uint8Array(cols * rows);
  const sandMask = new Uint8Array(cols * rows);
  const urban = shapes.some((s) => isUrbanKind(s.kind)) ? new Uint8Array(cols * rows) : null;
  const rural = shapes.some((s) => isRuralKind(s.kind)) ? new Uint8Array(cols * rows) : null;
  // Painted in order: land raises ground (grass over any sand; a city ground over grass), sand covers the land under it, water clears all.
  const now = () => (typeof performance !== 'undefined' ? performance.now() : 0);
  let since = now();
  let painted = 0;
  for (const [k, s] of shapes.entries()) {
    const code = ruralCode(s.kind), isLand = landKind(s.kind), under = isUrbanKind(s.kind) ? Math.min(255, k + 1) : 0;
    const runs = eachRunSteps(s.poly, bounds.minX, bounds.minZ, cell, cols, rows, (from, to) => {
      painted += to - from;
      if (isLand) {
        land.fill(1, from, to);
        sandMask.fill(0, from, to);
        urban?.fill(under, from, to);
        rural?.fill(code, from, to);
      } else if (s.kind === 'sand') {
        for (let i = from; i < to; i++) {
          sandMask[i] = land[i];
          if (urban && land[i]) urban[i] = 0;
        }
      } else {
        land.fill(0, from, to);
        sandMask.fill(0, from, to);
        urban?.fill(0, from, to);
      }
    }, 3);
    for (let r = runs.next(); !r.done; r = runs.next()) {
      painted = 0;
      yield r.value;
      since = now();
    }
    if ((painted += 2000) > 200_000 || now() - since >= 3) {
      painted = 0;
      yield 'the ground field: shapes';
      since = now();
    }
  }
  if (urban) yield* claimRectEdgesSteps(shapes, urban, bounds.minX, bounds.minZ, cell, cols, rows);
  yield 'the ground field: shapes';
  // No sand anywhere (a city): one value for every cell, not a field of them.
  const sand = sandMask.includes(1) ? yield* distanceSteps(sandMask, cols, rows, cell) : new Float32Array([NO_SAND]);
  return { minX: bounds.minX, minZ: bounds.minZ, cell, cols, rows, coast: yield* distanceSteps(land, cols, rows, cell), sand, urban, rural };
}

/** Bilinear sample of a field at world (x, z); far outside the grid reads `outside`. */
function sample(f: IslandField, data: Float32Array, x: number, z: number, outside: number): number {
  const gx = (x - f.minX) / f.cell - 0.5;
  const gz = (z - f.minZ) / f.cell - 0.5;
  if (gx < 0 || gz < 0 || gx >= f.cols - 1 || gz >= f.rows - 1) return outside;
  if (data.length === 1) return data[0];
  const x0 = Math.floor(gx), z0 = Math.floor(gz);
  const tx = gx - x0, tz = gz - z0;
  const i = z0 * f.cols + x0;
  const a = data[i] + (data[i + 1] - data[i]) * tx;
  const b = data[i + f.cols] + (data[i + f.cols + 1] - data[i + f.cols]) * tx;
  return a + (b - a) * tz;
}

/** The country's ground at (x, z) (RURAL), or −1 off the field or on a map with none. */
export function ruralAt(f: IslandField, x: number, z: number): number {
  const u = f.rural;
  if (!u) return -1;
  const c = Math.floor((x - f.minX) / f.cell);
  const r = Math.floor((z - f.minZ) / f.cell);
  return c >= 0 && r >= 0 && c < f.cols && r < f.rows ? u[r * f.cols + c] : -1;
}

/** Signed distance to the coast at (x, z), m: + on land, − in the sea (open sea far out). */
export function coastDistance(f: IslandField, x: number, z: number): number {
  return sample(f, f.coast, x, z, -100);
}

/** Is (x, z) dry land? */
export function landAt(f: IslandField, x: number, z: number): boolean {
  return coastDistance(f, x, z) > 0;
}

/** Signed distance into the beach's sand at (x, z), m. */
export function sandDistance(f: IslandField, x: number, z: number): number {
  return sample(f, f.sand, x, z, -100);
}

/**
 * A city ground that's a rectangle along x and z (a park, a plaza) also
 * takes the paved cells its edge runs through: the ground shader cuts it at
 * the exact edge (render/island/islandGround.ts), and a cell whose centre
 * fell just outside would otherwise leave a strip of yard along that side.
 */
function* claimRectEdgesSteps(shapes: readonly GroundShape[], urban: Uint8Array, minX: number, minZ: number, cell: number, cols: number, rows: number): Steps<void> {
  const now = () => (typeof performance !== 'undefined' ? performance.now() : 0);
  let since = now();
  for (let k = 0; k < shapes.length; k++) {
    const s = shapes[k];
    if (s.kind === 'paved' || !isUrbanKind(s.kind) || s.poly.length !== 8) continue;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < 8; i += 2) {
      x0 = Math.min(x0, s.poly[i]);
      x1 = Math.max(x1, s.poly[i]);
      z0 = Math.min(z0, s.poly[i + 1]);
      z1 = Math.max(z1, s.poly[i + 1]);
    }
    let aligned = true;
    for (let i = 0; i < 8; i += 2) {
      if ((s.poly[i] !== x0 && s.poly[i] !== x1) || (s.poly[i + 1] !== z0 && s.poly[i + 1] !== z1)) { aligned = false; break; }
    }
    if (!aligned) continue;
    const c0 = Math.max(0, Math.floor((x0 - minX) / cell));
    const c1 = Math.min(cols - 1, Math.ceil((x1 - minX) / cell) - 1);
    const r0 = Math.max(0, Math.floor((z0 - minZ) / cell));
    const r1 = Math.min(rows - 1, Math.ceil((z1 - minZ) / cell) - 1);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const i = r * cols + c;
        if (urban[i] > 0 && shapes[urban[i] - 1].kind === 'paved') urban[i] = k + 1;
      }
      if ((r & 15) === 15 && now() - since >= 3) { yield 'the ground field: shapes'; since = now(); }
    }
    if (now() - since >= 3) { yield 'the ground field: shapes'; since = now(); }
  }
}

/** Each run of cells (from, to) whose centres are inside the polygon (even-odd scanline fill), row by row. */
export function eachRun(poly: ArrayLike<number>, minX: number, minZ: number, cell: number, cols: number, rows: number, run: (from: number, to: number) => void): void {
  allAtOnce(eachRunSteps(poly, minX, minZ, cell, cols, rows, run, Infinity));
}

function* eachRunSteps(poly: ArrayLike<number>, minX: number, minZ: number, cell: number, cols: number, rows: number, run: (from: number, to: number) => void, sliceMs: number): Steps<void> {
  const now = () => (typeof performance !== 'undefined' ? performance.now() : 0);
  let since = now();
  const n = poly.length / 2;
  let low = Infinity, high = -Infinity;
  for (let i = 0; i < n; i++) {
    low = Math.min(low, poly[i * 2 + 1]);
    high = Math.max(high, poly[i * 2 + 1]);
  }
  const xs: number[] = [];
  const last = Math.min(rows - 1, Math.ceil((high - minZ) / cell));
  for (let r = Math.max(0, Math.floor((low - minZ) / cell) - 1); r <= last; r++) {
    const z = minZ + (r + 0.5) * cell;
    xs.length = 0;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const zi = poly[i * 2 + 1], zj = poly[j * 2 + 1];
      if (zi > z !== zj > z) {
        const xi = poly[i * 2], xj = poly[j * 2];
        xs.push(xi + ((z - zi) * (xj - xi)) / (zj - zi));
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const c0 = Math.max(0, Math.ceil((xs[k] - minX) / cell - 0.5));
      const c1 = Math.min(cols - 1, Math.floor((xs[k + 1] - minX) / cell - 0.5));
      if (c1 >= c0) run(r * cols + c0, r * cols + c1 + 1);
    }
    if ((r & 15) === 15 && now() - since >= sliceMs) {
      yield 'the ground field: shapes';
      since = now();
    }
  }
}

/** Signed distance (m) from a mask: + inside (to the nearest outside cell), − outside. */
export const signedDistance = (mask: Uint8Array, cols: number, rows: number, cell: number): Float32Array => allAtOnce(distanceSteps(mask, cols, rows, cell));

/** Signed distance (m) from a mask, in small steps: + inside (to the nearest outside cell), − outside. */
export function* distanceSteps(mask: Uint8Array, cols: number, rows: number, cell: number): Steps<Float32Array> {
  const now = () => (typeof performance !== 'undefined' ? performance.now() : 0);
  const toOut = yield* edt(mask, cols, rows, 0);
  const toIn = yield* edt(mask, cols, rows, 1);
  const out = new Float32Array(cols * rows);
  let since = now();
  for (let i = 0; i < out.length; i++) {
    out[i] = mask[i] ? (Math.sqrt(toOut[i]) - 0.5) * cell : -(Math.sqrt(toIn[i]) - 0.5) * cell;
    if ((i & 16383) === 16383 && now() - since >= 4) { yield 'the ground field: distances'; since = now(); }
  }
  yield 'the ground field: distances';
  return out;
}

/** Squared distance (in cells) from every cell to the nearest cell whose mask is `target` (Felzenszwalb & Huttenlocher). */
function* edt(mask: Uint8Array, cols: number, rows: number, target: number): Steps<Float64Array> {
  const now = () => (typeof performance !== 'undefined' ? performance.now() : 0);
  let since = now();
  const g = new Float64Array(cols * rows);
  for (let i = 0; i < g.length; i++) {
    g[i] = mask[i] === target ? 0 : INF;
    if ((i & 32767) === 32767 && now() - since >= 4) { yield 'the ground field: distances'; since = now(); }
  }
  const n = Math.max(cols, rows);
  const f = new Float64Array(n);
  const d = new Float64Array(n);
  const v = new Int32Array(n);
  const zz = new Float64Array(n + 1);
  for (let c = 0; c < cols; c++) {
    if (now() - since >= 4) { yield 'the ground field: distances'; since = now(); }
    for (let r = 0; r < rows; r++) f[r] = g[r * cols + c];
    edt1(f, rows, d, v, zz);
    for (let r = 0; r < rows; r++) g[r * cols + c] = d[r];
  }
  for (let r = 0; r < rows; r++) {
    if (now() - since >= 4) { yield 'the ground field: distances'; since = now(); }
    for (let c = 0; c < cols; c++) f[c] = g[r * cols + c];
    edt1(f, cols, d, v, zz);
    for (let c = 0; c < cols; c++) g[r * cols + c] = d[c];
  }
  return g;
}

function edt1(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array): void {
  let k = 0;
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    d[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
  }
}
