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
import { onRoad, type CrossingRoad, type WorldId } from '../crossing';

/**
 * The next place starts getting ready when the player is on the road to it, or this near its mouth, m, and making
 * straight for it. Not when they are only near: the City's seafront lies between two bridges, and whoever drove along
 * it had one town after the other built behind them, and thrown away.
 */
export const PREPARE_WITHIN = 320;
/** Straight for it: past the middle of its mouth this far at most, m, and going much as the road does there (the cosine). */
const MOUTH = 16;
const ALONG = 0.86;
/**
 * A road out with no other's mouth within `LONE` m of its own (Northridge's two, Northpass's one) has nothing beside it
 * to be mistaken for: there it is enough to drive toward the mouth (the cosine), from this far off, m.
 */
const LONE = 900;
const LONE_WITHIN = 500;
const LONE_TOWARD = 0.8;
/** ...and from this far off they are as good as on it, m. */
const LONE_SURE = 200;
/** The first of a road out is the crossroads at its mouth, m: whoever only turns the corner there is still in the street. */
const CROSSROADS = 16;
/** A mouth still counts as somewhere ahead of them this far off their way (the cosine). */
const STILL_AHEAD = 0.5;
/** Two mouths this near each other are reached by the same streets, m (Low Key's to the City and to Palmera). */
const BESIDE = 120;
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
export const NOW_AFTER = 4;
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
  /**
   * They are past the street: on the road and off the crossroads at its mouth, or, where no other road out is near,
   * just before it.
   */
  sure: boolean;
  /** Not on it, and it may still be where they are going: its mouth is ahead, if not straight ahead. */
  maybe: boolean;
  /** How much of their way is the way the road leaves its mouth (the cosine, in the street before it). */
  along: number;
}

const noWay = (): WayOut => ({ left: 0, off: 0, coming: false, sure: false, maybe: false, along: 0 });

/** Is a player at (x, z) going (vx, vz) on their way out by `road`? Allocation-free with `out`. */
export function wayOut(road: CrossingRoad, x: number, z: number, vx: number, vz: number, out: WayOut = noWay(), alone = false): WayOut {
  const { xs, zs, ds } = road;
  const last = xs.length - 1, v = Math.hypot(vx, vz);
  const s = onRoad(road, x, z, spot, ds[last]);
  if (s) {
    const toward = v > 4 ? (s.ox * vx + s.oz * vz) / v : 0;
    out.left = Math.max(0, s.d);
    out.off = 0;
    out.maybe = false;
    out.sure = s.d < ds[last] - CROSSROADS;
    out.along = toward;
    out.coming = toward > (s.d < PREPARE_NEAR ? -TOWARD : TOWARD);
    return out;
  }
  const mx = xs[last] - x, mz = zs[last] - z, len = Math.hypot(xs[last - 1] - xs[last], zs[last - 1] - zs[last]) || 1;
  const ox = (xs[last - 1] - xs[last]) / len, oz = (zs[last - 1] - zs[last]) / len;
  out.off = Math.hypot(mx, mz);
  out.left = out.off + ds[last];
  const ahead = v > 4 ? (mx * vx + mz * vz) / v / (out.off || 1) : 0;
  out.along = v > 4 ? (ox * vx + oz * vz) / v : 0;
  out.maybe = out.off < PREPARE_WITHIN && ahead > STILL_AHEAD;
  // Ahead of them, the way the road leaves, and in the line of their driving.
  out.coming = out.off < PREPARE_WITHIN && ahead > 0 && out.along > ALONG && Math.abs(mx * vz - mz * vx) / v < MOUTH;
  if (alone && out.off < LONE_WITHIN && ahead > LONE_TOWARD) out.coming = out.maybe = true;
  out.sure = alone && out.coming && out.off < LONE_SURE;
  return out;
}

/** What {@link roadAhead} says. */
export interface Ahead {
  /** The road out they are making for, or none. */
  road: CrossingRoad | null;
  /** They are still in the street that leads to it. */
  street: boolean;
  /** ...and past where they'd turn off ({@link WayOut.sure}). */
  sure: boolean;
  /** How far they are from its cut by it, and from the nearest road out (0: on one), m. */
  left: number;
  nearest: number;
}

const mouths = (a: CrossingRoad, b: CrossingRoad): number => Math.hypot(a.xs[a.xs.length - 1] - b.xs[b.xs.length - 1], a.zs[a.zs.length - 1] - b.zs[b.zs.length - 1]);

/**
 * Which of a map's roads out a player at (x, z) going (vx, vz) is making for. On one of them it is that one. In the
 * street it is a guess: of two mouths side by side the one that lies straight on, and where the other is still ahead of
 * them and its place is already `begun`, that one: half a place thrown away costs more than the wrong half kept.
 * `not`: the road they have just come in by. Allocation-free with `out`.
 */
export function roadAhead(roads: readonly CrossingRoad[], x: number, z: number, vx: number, vz: number, begun: WorldId | null, not: WorldId | null, out: Ahead = { road: null, street: false, sure: false, left: 0, nearest: 0 }): Ahead {
  out.road = null;
  out.street = out.sure = false;
  out.left = out.nearest = Infinity;
  let kept: CrossingRoad | null = null, keptLeft = 0;
  for (const r of roads) {
    const w = wayOut(r, x, z, vx, vz, way, roads.every((q) => q === r || mouths(q, r) > LONE));
    out.nearest = Math.min(out.nearest, w.off);
    if (r.to === not) continue;
    const { left, along, maybe, sure } = w, street = w.off > 0;
    if (street && maybe && r.to === begun) {
      kept = r;
      keptLeft = left;
    }
    // The road itself before any street; then the nearest.
    if (!w.coming || (out.road && (street !== out.street ? street : left >= out.left))) continue;
    if (street && roads.some((q) => q !== r && q.to !== not && mouths(q, r) < BESIDE && wayOut(q, x, z, vx, vz, way).along > along)) continue;
    out.road = r;
    out.street = street;
    out.sure = sure;
    out.left = left;
  }
  if (kept && out.street) {
    out.road = kept;
    out.sure = false;
    out.left = keptLeft;
  }
  return out;
}
const way = noWay();

/** How far back everything goes, m, for a player `d` out on a stretch whose far side isn't ready (0: not yet). */
export function stepBack(d: number): number {
  return d <= STEP_BACK_AT ? STEP : 0;
}

/**
 * The step back is taken a frame after it was called for, at `from`. Whoever has been put elsewhere since (a place picked
 * on the map, a job, a respawn) is no longer out there, and stays where they were put.
 */
export function stillOut(from: { x: number; z: number }, now: { x: number; z: number }): boolean {
  return Math.hypot(now.x - from.x, now.z - from.z) < STEP / 2;
}

const spot = { d: 0, lateral: 0, ox: 0, oz: 0 };
/**
 * Is (x, z) on a road out, less than `within` m in from its cut or past it? Animals keep off it there and no event
 * starts: nobody brakes in time for an elk in the fog.
 */
export function onWayOut(roads: readonly CrossingRoad[], x: number, z: number, within = FOG_FROM + 20): boolean {
  return roads.some((r) => onRoad(r, x, z, spot, within) !== null && spot.d <= within);
}
