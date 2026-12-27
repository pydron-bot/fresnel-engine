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

interface Candidate {
  idx: number;
  d2: number;
}

const SCRATCH: Candidate[] = [];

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
  const [cr, cg, cb] = opts.color ?? [1, 0.78, 0.48];
  const air = Math.max(0, Math.min(1, opts.air));

  SCRATCH.length = 0;
  for (let i = 0; i < heads.length; i += 2) {
    const x = heads[i];
    const z = heads[i + 1];
    const dx = x - eye.x;
    const dz = z - eye.z;
    const d2 = dx * dx + dz * dz;
    if (d2 > reach2 || !lit(x, z)) continue;
    SCRATCH.push({ idx: i, d2 });
  }
  if (SCRATCH.length > maxHalos) {
    SCRATCH.sort((a, b) => a.d2 - b.d2);
    SCRATCH.length = maxHalos;
  }

  // Keep Mie halos localized round each lamp head so overlapping lamps in rain never wash out street darks.
  const outerSize = 4.2 + 2.6 * air;
  const innerSize = 1.9 + 0.9 * air;
  const outerGain = 0.13 * strength;
  const innerGain = 0.30 * strength;
  for (let k = 0; k < SCRATCH.length; k++) {
    const c = SCRATCH[k];
    const i = c.idx;
    const x = heads[i];
    const z = heads[i + 1];
    const dist = Math.sqrt(c.d2);
    const fade = 1 - smooth(reach * 0.45, reach, dist);
    const y = groundAt(x, z) + lampH;
    const og = outerGain * fade;
    glows.addFacing(x, y, z, 0, outerSize, outerSize, cr * og, cg * og, cb * og, GLOW.disc, 'both');
    if (!opts.compact) {
      const ig = innerGain * fade;
      glows.addFacing(x, y, z, 0, innerSize, innerSize, cr * ig * 1.05, cg * ig * 1.02, cb * ig * 0.96, GLOW.disc, 'both');
    }
  }
  return SCRATCH.length;
}
