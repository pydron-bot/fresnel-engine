/** The numbers behind a {@link WorldLift}, worked out without three.js: in a worker too. */
import { toHalfFloat } from '../core/halfFloat';
import type { Steps } from '../core/steps';

/** Heights in metres on a grid: sample (c, r) stands at (minX + c * cell, minZ + r * cell). */
export interface LiftGrid {
  minX: number;
  minZ: number;
  cell: number;
  cols: number;
  rows: number;
  /** What things stand on. */
  heights: Float32Array;
  /** The bare ground, where it isn't what things stand on (below a bridge). Default: the same. */
  ground?: Float32Array;
}
/** A grid as the shaders read it, and the lowest and highest of each block, for culling. */
export interface LiftTexels {
  texels: Uint16Array;
  low: Float32Array;
  high: Float32Array;
  blockCols: number;
}

/** Samples along each side of the blocks whose lowest and highest are kept. */
export const LIFT_BLOCK = 16;

/** Rests every `sliceMs` ms or so. */
export function* liftTexelSteps(grid: LiftGrid, sliceMs = 4): Steps<LiftTexels> {
  const now = () => (typeof performance !== 'undefined' ? performance.now() : 0);
  let since = now();
  const { cols, rows, heights, ground = heights } = grid;
  // Two halves of each height, whole metres and the rest: a half float alone steps 6 cm at 100 m.
  const texels = new Uint16Array(cols * rows * 4);
  const put = (at: number, h: number) => {
    const whole = Math.round(h);
    texels[at] = toHalfFloat(whole);
    texels[at + 1] = toHalfFloat(h - whole);
  };
  for (let i = 0; i < heights.length; i++) {
    put(i * 4, heights[i]);
    put(i * 4 + 2, ground[i]);
    if ((i & 4095) === 4095 && now() - since >= sliceMs) { yield 'hills: lift'; since = now(); }
  }
  const blockCols = Math.ceil((cols - 1) / LIFT_BLOCK);
  const blockRows = Math.ceil((rows - 1) / LIFT_BLOCK);
  const low = new Float32Array(blockCols * blockRows).fill(Infinity);
  const high = new Float32Array(blockCols * blockRows).fill(-Infinity);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const h = heights[r * cols + c];
      // A sample on a block's edge belongs to both sides.
      for (const br of r % LIFT_BLOCK === 0 ? [r / LIFT_BLOCK - 1, r / LIFT_BLOCK] : [Math.floor(r / LIFT_BLOCK)]) {
        for (const bc of c % LIFT_BLOCK === 0 ? [c / LIFT_BLOCK - 1, c / LIFT_BLOCK] : [Math.floor(c / LIFT_BLOCK)]) {
          if (br < 0 || bc < 0 || br >= blockRows || bc >= blockCols) continue;
          const b = br * blockCols + bc;
          low[b] = Math.min(low[b], h, ground[r * cols + c]);
          high[b] = Math.max(high[b], h, ground[r * cols + c]);
        }
      }
    }
    if ((r & 15) === 15 && now() - since >= sliceMs) { yield 'hills: lift'; since = now(); }
  }
  return { texels, low, high, blockCols };
}

/** `heights` of a grid (its own, or its ground) at (x, z), m: between the samples in straight lines. */
export function gridHeight(grid: LiftGrid, heights: Float32Array, x: number, z: number): number {
  const { minX, minZ, cell, cols, rows } = grid;
  const fx = Math.min(cols - 1, Math.max(0, (x - minX) / cell)), fz = Math.min(rows - 1, Math.max(0, (z - minZ) / cell));
  const c = Math.min(cols - 2, Math.floor(fx)), r = Math.min(rows - 2, Math.floor(fz));
  const tx = fx - c, tz = fz - r, i = r * cols + c;
  const a = heights[i] + (heights[i + 1] - heights[i]) * tx;
  const b = heights[i + cols] + (heights[i + cols + 1] - heights[i + cols]) * tx;
  return a + (b - a) * tz;
}
