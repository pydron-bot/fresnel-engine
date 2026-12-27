/**
 * Fresnel Engine — `lampHalos` (`src/vfx/lampHalos.ts`): soft atmospheric Mie halos around street lamps in mist
 * and rain, emitted straight into an existing {@link GlowSprites} batch (0 extra draw calls, 0 extra texture reads,
 * 0 shader compiles in play, naturally depth-occluded by buildings and trees).
 */
import { GLOW, type GlowSprites } from './glowSprites';

/** Atmospheric halo strength from lighting and weather (`0` clear or full day, up to `1` dark & thick). */
export function lampHaloAmount(night: number, rain: number, mist: number): number {
  const dark = Math.max(0, Math.min(1, (night - 0.06) / 0.34));
  const air = Math.max(0, Math.min(1, Math.max(rain * 0.95, mist * 0.9)));
  return dark * air;
}

export interface LampHaloOptions {
  /** Lamp head height above ground, m (default 6.2). */
  lampHeight?: number;
  /** Maximum draw distance from the camera, m (default 115). */
  reach?: number;
  /** Cap on emitted lamps per frame so `GlowSprites` capacity stays safe (default 64). */
  maxHalos?: number;
  /** Emit only the wide outer Mie halo (for phone / draw-fill-constrained tiers). */
  compact?: boolean;
  /** Linear lamp RGB tint (default warm sodium-LED `[1, 0.78, 0.48]`). */
  color?: readonly [number, number, number];
  /** Current weather air thickness `0..1` (scales halo radius). */
  air: number;
  /** Effective halo strength `0..1` (typically from {@link lampHaloAmount}). */
  strength: number;
}

/** The nearest lamps so far, near to far: which one, and how far away squared. Kept between frames: nothing is made in one. */
let nearest = new Int32Array(65);
let nearestD2 = new Float64Array(65);
const WARM = [1, 0.78, 0.48] as const;

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Emit atmospheric halos for the nearest lit lamps inside `opts.reach` into `glows`.
 * Returns the number of lamps emitted.
 */
export function emitLampHalos(
  glows: Pick<GlowSprites, 'addFacing'>,
  heads: ArrayLike<number>,
  eye: { x: number; y: number; z: number },
  groundAt: (x: number, z: number) => number,
  lit: (x: number, z: number) => boolean,
  opts: LampHaloOptions,
): number {
  const strength = opts.strength;
  if (strength < 0.025 || heads.length < 2) return 0;
  const reach = opts.reach ?? 115;
  const reach2 = reach * reach;
  const maxHalos = opts.maxHalos ?? 64;
  const lampH = opts.lampHeight ?? 6.2;
  const tint = opts.color ?? WARM;
  const cr = tint[0], cg = tint[1], cb = tint[2];
  const air = Math.max(0, Math.min(1, opts.air));

  // One lamp more than are drawn: the halos fade out towards the first one left out, so none comes or goes at once.
  const keep = maxHalos + 1;
  if (nearest.length < keep) {
    nearest = new Int32Array(keep);
    nearestD2 = new Float64Array(keep);
  }
  let found = 0;
  for (let i = 0; i + 1 < heads.length; i += 2) {
    const dx = heads[i] - eye.x;
    const dz = heads[i + 1] - eye.z;
    const d2 = dx * dx + dz * dz;
    if (d2 > reach2 || (found === keep && d2 >= nearestD2[keep - 1]) || !lit(heads[i], heads[i + 1])) continue;
    let at = found < keep ? found++ : keep - 1;
    for (; at > 0 && nearestD2[at - 1] > d2; at--) {
      nearest[at] = nearest[at - 1];
      nearestD2[at] = nearestD2[at - 1];
    }
    nearest[at] = i;
    nearestD2[at] = d2;
  }
  const drawn = Math.min(found, maxHalos);
  const end = found > maxHalos ? Math.sqrt(nearestD2[maxHalos]) : reach;

  // Keep Mie halos localized round each lamp head so overlapping lamps in rain never wash out street darks.
  const outerSize = 4.2 + 2.6 * air;
  const innerSize = 1.9 + 0.9 * air;
  const outerGain = 0.13 * strength;
  const innerGain = 0.30 * strength;
  for (let k = 0; k < drawn; k++) {
    const i = nearest[k];
    const x = heads[i];
    const z = heads[i + 1];
    const dist = Math.sqrt(nearestD2[k]);
    const fade = 1 - smooth(end * 0.45, end, dist);
    const y = groundAt(x, z) + lampH;
    const og = outerGain * fade;
    glows.addFacing(x, y, z, 0, outerSize, outerSize, cr * og, cg * og, cb * og, GLOW.disc, 'both');
    if (!opts.compact) {
      const ig = innerGain * fade;
      glows.addFacing(x, y, z, 0, innerSize, innerSize, cr * ig * 1.05, cg * ig * 1.02, cb * ig * 0.96, GLOW.disc, 'both');
    }
  }
  return drawn;
}
