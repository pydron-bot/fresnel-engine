/** How deep the sea is off a coast and how sheltered: from the coast alone, without three.js (`town/plain.ts`). */

export interface CoastOptions {
  /** Signed distance to the coast, m: + on land, − at sea (`shoreAt` of `curbsideWorld.ts`). */
  shoreAt: (x: number, z: number) => number;
  /** Signed distance into a beach's sand, m: + on it (`sandAt`). Needed only where `quay` is set. */
  sandAt?: ((x: number, z: number) => number) | null;
  /** The shore drops off steeply wherever there is no beach (a map with `terrain.sea`). */
  quay?: boolean;
}

/** Depth on land, m per m inland, and its limit. */
const LAND_SLOPE = 0.18;
const HIGHEST_LAND = -8;
/** How far the shelter looks for land across the water, m, in how many directions, and the grid it is kept on, m. */
const FETCH = 260;
const DIRECTIONS = 16;
const SHELTER_CELL = 16;
/** The shortest step along a line of sight, m. */
const NEAR = 3;
/** Share of open directions below which no wave comes in, and from which the sea is open (a straight coast has half). */
const CLOSED = 0.08;
const OPEN = 0.42;

export const smoothstep = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function coastDepth(opts: CoastOptions): { depthAt(x: number, z: number): number; shelterAt(x: number, z: number): number } {
  const { shoreAt } = opts, sandAt = opts.quay ? (opts.sandAt ?? null) : null;
  const depthAt = (x: number, z: number): number => {
    const off = -shoreAt(x, z);
    if (off <= 0) return Math.max(HIGHEST_LAND, off * LAND_SLOPE);
    const depth = off * LAND_SLOPE + smoothstep(30, 65, off) * 14;
    return opts.quay ? depth + smoothstep(8, 20, -(sandAt?.(x, z) ?? -100)) * smoothstep(0, 2, off) * 6 : depth;
  };

  /** Share of the directions from (x, z) with no land within FETCH: worked out once per grid point, when first asked. */
  const known = new Map<number, number>();
  const openness = (i: number, j: number): number => {
    const key = (i + 32768) * 65536 + (j + 32768);
    const have = known.get(key);
    if (have !== undefined) return have;
    const x = i * SHELTER_CELL, z = j * SHELTER_CELL;
    let open = 0;
    if (shoreAt(x, z) < 0) {
      for (let d = 0; d < DIRECTIONS; d++) {
        const a = (d / DIRECTIONS) * Math.PI * 2, sx = Math.sin(a), sz = Math.cos(a);
        let r = 0;
        while (r < FETCH) {
          const off = -shoreAt(x + sx * r, z + sz * r);
          if (off <= 0) break;
          r += Math.max(NEAR, off);
        }
        if (r >= FETCH) open++;
      }
    }
    const share = smoothstep(CLOSED, OPEN, open / DIRECTIONS);
    known.set(key, share);
    return share;
  };
  const shelterAt = (x: number, z: number): number => {
    const u = x / SHELTER_CELL, v = z / SHELTER_CELL;
    const i = Math.floor(u), j = Math.floor(v), fx = u - i, fz = v - j;
    const a = openness(i, j) * (1 - fx) + openness(i + 1, j) * fx;
    const b = openness(i, j + 1) * (1 - fx) + openness(i + 1, j + 1) * fx;
    return a * (1 - fz) + b * fz;
  };
  return { depthAt, shelterAt };
}
