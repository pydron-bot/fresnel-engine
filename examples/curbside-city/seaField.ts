/**
 * The sea as everything that floats, swims or steers in it knows it (`SeaField`): how high the water stands, how deep
 * it is and how sheltered. Boats, swimmers and effects ask this and never the picture's own module, so the water can
 * be drawn by something else without any of them noticing.
 *
 * `coastalSea` answers from the map's coast and today's waves (`DEFAULT_OCEAN_CASCADES`, the place's chop). Its depth
 * is the one the ground's shader draws (`island/islandGround.ts`). Lengths in metres, times in seconds. No randomness:
 * the same place at the same time gives the same water, in whatever order it is asked.
 */
import { DEFAULT_OCEAN_CASCADES, type OceanWaveCascade } from '../../src/webgpu/water/ocean';
import type { FoamField } from '../../src/webgpu/water/foamField';
import type { SeaSample } from '../../src/webgpu/water/stormSea';

export interface SeaField {
  /** Mean level, m. */
  readonly level: number;
  /** The water's height now, m; the same surface the picture shows. */
  heightAt(x: number, z: number): number;
  /** Depth of the bottom, m, negative on land. */
  depthAt(x: number, z: number): number;
  /** 1 open sea ... 0 a harbour or lake. */
  shelterAt(x: number, z: number): number;
  sample(x: number, z: number, out: SeaSample): SeaSample;
  /** Foam left on the water by a hull, a wheel, a body. */
  foam: FoamField | null;
}

export interface CoastalSeaOptions {
  /** Signed distance to the coast, m: + on land, − at sea (`shoreAt` of `curbsideWorld.ts`). */
  shoreAt: (x: number, z: number) => number;
  /** Signed distance into a beach's sand, m: + on it (`sandAt`). Needed only where `quay` is set. */
  sandAt?: ((x: number, z: number) => number) | null;
  /** The shore drops off steeply wherever there is no beach (a map with `terrain.sea`). */
  quay?: boolean;
  /** Seconds on the clock the waves run on, read at every question. */
  time: () => number;
  /** Scale on the waves' height (`place.ground.sea.chop`; default 1). */
  chop?: number;
  /** Mean level, m (default 0: where Curbside draws its sea). */
  level?: number;
  waves?: readonly OceanWaveCascade[];
  foam?: FoamField | null;
}

/** Waves have their full height from this depth on, m. */
const FULL_WAVES = 5;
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

const smoothstep = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function coastalSea(opts: CoastalSeaOptions): SeaField {
  const { shoreAt, time } = opts;
  const level = opts.level ?? 0;
  const sandAt = opts.quay ? (opts.sandAt ?? null) : null;
  const waves = (opts.waves ?? DEFAULT_OCEAN_CASCADES).map((c) => {
    const l = Math.hypot(c.dirX, c.dirZ) || 1;
    const k = (Math.PI * 2) / Math.max(0.25, c.wavelength);
    return { k, height: c.amplitude * (opts.chop ?? 1), pinch: c.steepness, speed: c.speed, dx: c.dirX / l, dz: c.dirZ / l };
  });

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

  /** How much of the waves' height is left here: a harbour keeps a ripple, the shallows none. */
  const reach = (x: number, z: number): number => {
    const depth = depthAt(x, z);
    return depth <= 0 ? 0 : (0.12 + 0.88 * shelterAt(x, z)) * smoothstep(0, FULL_WAVES, depth);
  };

  return {
    level,
    foam: opts.foam ?? null,
    depthAt,
    shelterAt,
    heightAt(x, z) {
      const left = reach(x, z);
      if (left === 0) return level;
      const t = time();
      let y = 0;
      for (const w of waves) y += w.height * Math.sin(w.k * (w.dx * x + w.dz * z) - w.speed * t);
      return level + y * left;
    },
    sample(x, z, out) {
      const left = reach(x, z), t = time();
      let y = 0, slopeX = 0, slopeZ = 0, crest = 0;
      for (const w of waves) {
        const phase = w.k * (w.dx * x + w.dz * z) - w.speed * t;
        const height = w.height * left, sin = Math.sin(phase), slope = w.k * height * Math.cos(phase);
        y += height * sin;
        slopeX += w.dx * slope;
        slopeZ += w.dz * slope;
        crest += w.pinch * w.k * height * sin;
      }
      out.height = level + y;
      out.normal.set(-slopeX, 1, -slopeZ).normalize();
      out.foam = Math.min(1, Math.max(0, crest));
      return out;
    },
  };
}
