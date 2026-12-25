/**
 * The stretch of road between two places, belonging to neither: what lies past a linked road's cut (`crossing.ts`:
 * LINK_RUN_ON m of it, out of sight from the town). Both maps have the same one: the same straight road, running the
 * same way, in the same fog or the same tunnel. So a player on one is as well on the other, and somewhere along it,
 * between two frames, they are ({@link COME_IN_AT}).
 *
 * Should the next place not be ready yet, the road simply goes on: near its end everything on it is moved back a
 * step ({@link stepBack}), which looks like nothing at all on a road that repeats itself. After {@link LONGEST_ROAD}
 * of that the old way goes (the mist closes, and the far map loads under it).
 *
 * Pure: distances are metres from the cut, negative out on the stretch.
 */

import { REPEAT } from '../causewayPlan';
import { onRoad, type CrossingRoad } from '../crossing';

/**
 * The next place starts getting ready when the player is on the road to it, or this near its mouth, m, and making
 * straight for it. Not when they are only near: the City's seafront lies between two bridges, and whoever drove along
 * it had one town after the other built behind them, and thrown away.
 */
export const PREPARE_WITHIN = 320;
/** Straight for it: past the middle of its mouth this far at most, m, and going much as the road does there (the cosine). */
const MOUTH = 16;
const ALONG = 0.86;
/** This near the cut somebody standing still, or turning, still counts as on the way out, m. */
export const PREPARE_NEAR = 260;
/** Given up again this far from every road out, m. */
export const FORGET_BEYOND = 620;
/** On the road: this much of their way is out along it (the cosine); driving off: that much the other way. */
const TOWARD = 0.35;

/** The fog starts this far in from the cut, m... */
export const FOG_FROM = 140;
/** ...and is as thick as it gets from here on out, m. */
export const FOG_FULL = -8;

/** The far map can take over once the player is past this, m: nothing but the stretch in view. */
export const HAND_OVER_FROM = -14;
/** With the next place not ready: this far out, everything goes back a step, m... */
export const STEP_BACK_AT = -112;
/** ...of this much, m: the buoys down a causeway come round again (one a side every 48 m, `islandBuoys.ts`). */
export const STEP = 96;
/** Where the player comes in on the far side, m from its cut: its town as far behind the fog as this one's. */
export const COME_IN_AT = -60;
/** This long out on the stretch and the far side not ready, s: from here on it comes before the frame rate. */
export const NOW_AFTER = 12;
/**
 * How long the road goes on for a place that isn't ready, s. Longer than giving up would take: the old way starts from
 * nothing, behind a card.
 */
export const LONGEST_ROAD = 100;

/**
 * How much a place on the way is needed: perhaps (the player is still in the street that leads to its road, and may well
 * turn off), some time, soon (they are near the way out), or now (they wait for it).
 */
export type Need = 'street' | 'ahead' | 'soon' | 'now';

/** How thick the fog is at `d` m from the cut, 0..1. */
export function fogAt(d: number): number {
  if (d >= FOG_FROM) return 0;
  if (d <= FOG_FULL) return 1;
  const t = (FOG_FROM - d) / (FOG_FROM - FOG_FULL);
  return t * t * (3 - 2 * t);
}

/**
 * Where the player comes in on the far side, m from its cut, from `d` out on this one: whatever stands along the road
 * every {@link REPEAT} m from the cut (lamps, joints, feet: `causewayPlan.ts`) is as far ahead of them as it was.
 */
export function comeInAt(d: number): number {
  // Ahead of them by h: at d - h here, at y + h there; the lamps are a quarter of a repeat out from each cut.
  const y = REPEAT / 2 - d, k = Math.round((COME_IN_AT - y) / REPEAT);
  return y + k * REPEAT;
}

/**
 * The air on the stretch in place of the town's own, for the 3D view: `level` (0..1) of it, `near` and `far` in m.
 * `toEnd`: how far ahead the road stops in the water, m. The view is always shut before it.
 */
export function stretchAir(fog: { near: number; far: number }, level: number, toEnd = Infinity): void {
  const shut = Math.max(AIR_FAR, toEnd * 0.94) / fog.far;
  if (shut < 1) {
    fog.near *= shut;
    fog.far *= shut;
  }
  const l = level * level;
  fog.near += (Math.min(fog.near, AIR_NEAR) - fog.near) * l;
  fog.far += (Math.min(fog.far, AIR_FAR) - fog.far) * l;
}
/** At its thickest: the car and the road before it are clear, and nothing past a few lengths, m. */
const AIR_NEAR = 16;
const AIR_FAR = 116;

/** What {@link wayOut} says: how far the player is from the road's cut by it, m, and whether they are going there. */
export interface WayOut {
  left: number;
  /** ...and from the road itself (0 on it). */
  off: number;
  coming: boolean;
}

/** Is a player at (x, z) going (vx, vz) on their way out by `road`? Allocation-free with `out`. */
export function wayOut(road: CrossingRoad, x: number, z: number, vx: number, vz: number, out: WayOut = { left: 0, off: 0, coming: false }): WayOut {
  const { xs, zs, ds } = road;
  const last = xs.length - 1, v = Math.hypot(vx, vz);
  const s = onRoad(road, x, z, spot, ds[last]);
  if (s) {
    const toward = v > 4 ? (s.ox * vx + s.oz * vz) / v : 0;
    out.left = Math.max(0, s.d);
    out.off = 0;
    out.coming = toward > (s.d < PREPARE_NEAR ? -TOWARD : TOWARD);
    return out;
  }
  const mx = xs[last] - x, mz = zs[last] - z, len = Math.hypot(xs[last - 1] - xs[last], zs[last - 1] - zs[last]) || 1;
  const ox = (xs[last - 1] - xs[last]) / len, oz = (zs[last - 1] - zs[last]) / len;
  out.off = Math.hypot(mx, mz);
  out.left = out.off + ds[last];
  // Ahead of them, the way the road leaves, and in the line of their driving.
  out.coming = v > 4 && out.off < PREPARE_WITHIN && mx * vx + mz * vz > 0 && (ox * vx + oz * vz) / v > ALONG && Math.abs(mx * vz - mz * vx) / v < MOUTH;
  return out;
}

/** How far back everything goes, m, for a player `d` out on a stretch whose far side isn't ready (0: not yet). */
export function stepBack(d: number): number {
  return d <= STEP_BACK_AT ? STEP : 0;
}

const spot = { d: 0, lateral: 0, ox: 0, oz: 0 };
/**
 * Is (x, z) on a road out, less than `within` m in from its cut or past it? Animals keep off it there and no event
 * starts: nobody brakes in time for an elk in the fog.
 */
export function onWayOut(roads: readonly CrossingRoad[], x: number, z: number, within = FOG_FROM + 20): boolean {
  return roads.some((r) => onRoad(r, x, z, spot, within) !== null && spot.d <= within);
}
