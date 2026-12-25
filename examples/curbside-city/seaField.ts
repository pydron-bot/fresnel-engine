/**
 * The sea as everything that floats, swims or steers in it knows it (`SeaField`): how high the water stands, how deep
 * it is and how sheltered. Boats, swimmers and effects ask this and never the picture's own module, so the water can
 * be drawn by something else without any of them noticing.
 *
 * `coastalSea` answers from the map's coast and today's waves (`DEFAULT_OCEAN_CASCADES`, the place's chop). Its depth
 * is the one the ground's shader draws (`island/islandGround.ts`). Lengths in metres, times in seconds. No randomness:
 * the same place at the same time gives the same water, in whatever order it is asked.
 */
import { coastDepth, smoothstep, type CoastOptions } from './seaDepth';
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

export interface CoastalSeaOptions extends CoastOptions {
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

export function coastalSea(opts: CoastalSeaOptions): SeaField {
  const { time } = opts;
  const level = opts.level ?? 0;
  const waves = (opts.waves ?? DEFAULT_OCEAN_CASCADES).map((c) => {
    const l = Math.hypot(c.dirX, c.dirZ) || 1;
    const k = (Math.PI * 2) / Math.max(0.25, c.wavelength);
    return { k, height: c.amplitude * (opts.chop ?? 1), pinch: c.steepness, speed: c.speed, dx: c.dirX / l, dz: c.dirZ / l };
  });

  const { depthAt, shelterAt } = coastDepth(opts);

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
