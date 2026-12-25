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

/** The next place starts getting ready when the player is this near the way to it, m, and coming its way... */
export const PREPARE_WITHIN = 700;
/** ...or this near, unless they are driving off. */
export const PREPARE_NEAR = 260;
/** Given up again this far off, m. */
export const FORGET_BEYOND = 950;
/** Coming its way: this much of their way is toward it (the cosine); driving off: that much away from it. */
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

/** How much a place on the way is needed: some time, soon (the player is near the way out), or now (they wait for it). */
export type Need = 'ahead' | 'soon' | 'now';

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

/** Should the place past the cut at (cx, cz) be got ready for a player at (x, z) going (vx, vz)? */
export function worthPreparing(x: number, z: number, vx: number, vz: number, cx: number, cz: number): boolean {
  const dx = cx - x, dz = cz - z;
  const d = Math.hypot(dx, dz);
  if (d > PREPARE_WITHIN) return false;
  const v = Math.hypot(vx, vz);
  const toward = v > 4 ? (dx * vx + dz * vz) / (d * v) : 0;
  return toward > (d < PREPARE_NEAR ? -TOWARD : TOWARD);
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
