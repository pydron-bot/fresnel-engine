/** The coast as a {@link StormSea} reads it, worked out without three.js: in a worker too. */
import { toHalfFloat } from '../../core/halfFloat';
import type { Steps } from '../../core/steps';

/** Deeper than this looks and moves the same, m. */
export const MAX_DEPTH = 24;

export interface SeaCoastOptions {
  /** Metres along each side of the square, about the origin, and cells along it. */
  size: number;
  resolution: number;
  /** As in `StormSeaOptions`. */
  depthAt?: (x: number, z: number) => number;
  shelterAt?: (x: number, z: number) => number;
  collarAt?: (x: number, z: number) => number;
  deckMaskAt?: (x: number, z: number) => number;
}
export interface SeaCoast {
  size: number;
  resolution: number;
  /** Depth and shelter of each cell. */
  cells: Float32Array;
  /** Depth, shelter, collar and deck mask as half floats. */
  texels: Uint16Array;
  /** Something flattens the waves under it somewhere (`deckMaskAt` was given). */
  decks: boolean;
}
const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));

/** Rests after every eighth row, and every `sliceMs` ms or so. */
export function* seaCoastSteps(o: SeaCoastOptions, sliceMs = 4): Steps<SeaCoast> {
  const now = () => (typeof performance !== 'undefined' ? performance.now() : 0);
  const n = o.resolution, cells = new Float32Array(n * n * 2), texels = new Uint16Array(n * n * 4), cell = o.size / n;
  let since = now();
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5) * cell - o.size / 2, z = (j + 0.5) * cell - o.size / 2, at = j * n + i;
      const depth = o.depthAt ? clamp(o.depthAt(x, z), -8, MAX_DEPTH) : MAX_DEPTH;
      const shelter = o.shelterAt ? clamp(o.shelterAt(x, z), 0, 1) : 1;
      cells[at * 2] = depth;
      cells[at * 2 + 1] = shelter;
      texels[at * 4] = toHalfFloat(depth);
      texels[at * 4 + 1] = toHalfFloat(shelter);
      texels[at * 4 + 2] = toHalfFloat(o.collarAt ? clamp(o.collarAt(x, z), 0, 1) : 0);
      texels[at * 4 + 3] = toHalfFloat(o.deckMaskAt ? clamp(o.deckMaskAt(x, z), 0, 1) : 1);
      if (((i & 31) === 31 || i === n - 1) && now() - since >= sliceMs) {
        yield 'the sea: its coast';
        since = now();
      }
    }
    if (j % 8 === 7) yield 'the sea: its coast';
  }
  return { size: o.size, resolution: n, cells, texels, decks: !!o.deckMaskAt };
}
