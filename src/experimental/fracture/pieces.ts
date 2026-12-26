/**
 * A closed mesh broken into pieces: the same pieces for the same seed. Each piece is what lies nearer to its own seed
 * point than to any other (a Voronoi cell), so pieces fit each other, and where the seeds stand close, by the point of
 * impact, they are small.
 *
 * After three-pinata (`solid.ts` has the notice). Different here: a cell is worked out first, from the seeds near enough
 * to reach it, and the mesh is then cut by it in one go (`cell.ts`). The pieces are the same, the time isn't.
 */
import { SeededRandom } from '../../core/random';
import type { Steps } from '../../core/steps';
import { boxCell, cutCell, inCell, reach, type Cell, type Planes } from './cell';
import { behind, partsOf, sizeOf, volumeOf, type Solid } from './solid';

export interface BreakOptions {
  /** Seed points: about as many pieces come out (a hollow shape can give more), 1 to 500. */
  pieces: number;
  seed?: number;
  /** Where it was hit: most pieces lie round it, within about `radius` (default: a third of the smallest side). Outside the mesh: at the nearest spot of its box. */
  impact?: readonly [number, number, number];
  radius?: number;
  /**
   * For a pane: the pattern lies across this axis (0 x, 1 y, 2 z) and goes straight through (2.5D). `'thin'`: across the
   * shortest side.
   */
  through?: 0 | 1 | 2 | 'thin';
  /** Whether what doesn't hang together within one piece becomes pieces of its own (default true). False for a model of many parts: a bench stays about `pieces` pieces. */
  apart?: boolean;
  /** How far across the inside one repeat of its texture is (default 1). */
  uvScale?: number;
}

/** Of the seeds, this part round the point of impact; the rest anywhere. */
const ROUND_IMPACT = 0.7;
/** How often a seed beside the thing or in the place of another is thrown again, before it goes anywhere. */
const THROWS = 40;
/** Two seeds are in one place where they are nearer than this part of its size. */
const ONE_PLACE = 1e-4;
/** Pieces with less than this part of the whole's volume are dust, and left out. */
const DUST = 1e-7;

function seedPoints(lo: readonly number[], hi: readonly number[], o: BreakOptions, flat: number): number[][] {
  const from = new SeededRandom(o.seed ?? 1), random = () => from.next(), side = hi.map((h, k) => h - lo[k]);
  const radius = o.radius ?? Math.min(...side.filter((_, k) => k !== flat)) / 3, near = Math.max(...side) * ONE_PLACE, seeds: number[][] = [];
  const impact = o.impact?.every(Number.isFinite) ? o.impact.map((v, k) => Math.max(lo[k], Math.min(hi[k], v))) : null;
  const fits = (p: number[]): boolean => p.every((v, k) => v >= lo[k] && v <= hi[k]) && !seeds.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < near);
  for (let i = 0; i < o.pieces; i++) {
    const p = [0, 1, 2].map((k) => lo[k] + side[k] * random());
    if (flat >= 0) p[flat] = (lo[flat] + hi[flat]) / 2;
    let seed = p;
    // (Two seeds in one place would make the same piece twice.)
    for (let n = impact && i < o.pieces * ROUND_IMPACT ? THROWS : 0; n > 0; n--) {
      // Evenly by distance: the nearer, the denser.
      const far = radius * random(), y = flat < 0 ? 2 * random() - 1 : 0, r = Math.sqrt(1 - y * y), a = 2 * Math.PI * random();
      const way = [Math.cos(a) * r, Math.sin(a) * r, y];
      const [u, v, w] = flat < 0 ? [0, 1, 2] : [(flat + 1) % 3, (flat + 2) % 3, flat];
      const at = p.slice();
      for (const [j, k] of [u, v, w].entries()) if (k !== flat) at[k] = impact![k] + way[j] * far;
      if (!fits(at)) continue;
      seed = at;
      break;
    }
    seeds.push(seed);
  }
  return seeds;
}

/** `whole` (closed: see `openEdges`) in pieces, one or more a step. Also breaks a piece of it again. */
export function* breakSolid(whole: Solid, o: BreakOptions): Steps<Solid[]> {
  if (!Number.isInteger(o.pieces) || o.pieces < 1 || o.pieces > 500) throw RangeError('pieces: 1 to 500');
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const [i, v] of whole.points.entries()) {
    lo[i % 3] = Math.min(lo[i % 3], v);
    hi[i % 3] = Math.max(hi[i % 3], v);
  }
  const side = hi.map((h, k) => h - lo[k]);
  const flat = o.through === undefined ? -1 : o.through === 'thin' ? side.indexOf(Math.min(...side)) : o.through;
  const seeds = seedPoints(lo, hi, o, flat), near = sizeOf(whole.points) * 1e-6, dust = volumeOf(whole) * DUST;
  yield 'seeds';
  const pieces: Solid[] = [], box = boxCell(lo, hi);
  for (const s of seeds) {
    const others = seeds.map((q) => ({ q, far: Math.hypot(q[0] - s[0], q[1] - s[1], q[2] - s[2]) })).filter((n) => n.far > near).sort((a, b) => a.far - b.far);
    let cell: Cell | null = box;
    const planes: Planes = [];
    for (const { q, far } of others) {
      // The nearest seeds first: once half the way to the next one is past all of the cell, none can cut it any more.
      if (!cell || far / 2 > reach(cell, s[0], s[1], s[2])) break;
      const n = q.map((v, k) => (v - s[k]) / far);
      planes.push(n[0], n[1], n[2], n.reduce((sum, v, k) => sum + (v * (q[k] + s[k])) / 2, 0));
      cell = cutCell(cell, planes, planes.length / 4 - 1);
    }
    if (!cell) continue;
    let piece = yield* inCell(whole, cell, planes, o.uvScale);
    if (!piece) {
      piece = whole;
      for (const { plane } of cell.faces) {
        if (plane < 0) continue;
        const [x, y, z, d] = planes.slice(plane * 4, plane * 4 + 4);
        piece = behind(piece, x, y, z, d, near, o.uvScale);
        yield 'a cut';
      }
    }
    if (piece.corners.length > 1000) yield 'cut';
    if (piece.corners.length) for (const part of partsOf(piece, o.apart)) if (volumeOf(part) > dust) pieces.push(part);
    yield 'a piece';
  }
  return pieces;
}
