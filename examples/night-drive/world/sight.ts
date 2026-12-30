/**
 * How far the scenery beside the road is seen, and how much room its pools need for that. The room is counted from
 * the real road, never guessed: a pool that is too small is filled from behind us first and leaves out what lies ahead.
 */
export interface Sight {
  /** Meters along the road, ahead and behind. */
  readonly reach: number;
  /** Nearer than this, something else shows it. */
  readonly from: number;
}

/**
 * Trees, in meters: the detailed model up to `near` (0: never), the light one up to `reach`.
 * On a phone the light one is enough from the start, as before.
 */
export const TREE_SIGHT = {
  phone: { near: 0, reach: 900 },
  high: { near: 300, reach: 1600 },
} as const;
/** Over so many meters one model of a tree dissolves into the other. */
export const TREE_CHANGE = 45;
/** Trees stand beside the road, and the road bends: the way along it and the straight line differ by up to this much. */
export const TREE_SIDE = 60;

/** Index of the first record at station `s` or later. `records` are sorted by station. */
export function firstFrom(records: readonly { s: number }[], s: number): number {
  let lo = 0, hi = records.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (records[mid].s < s) lo = mid + 1; else hi = mid;
  }
  return lo;
}

/** The most records that are ever in sight at once, wherever one stands. */
export function mostInSight(records: readonly { s: number }[], sight: Sight): number {
  let most = 0;
  let first = 0;
  for (let i = 0; i < records.length; i++) {
    while (records[i].s - records[first].s > sight.reach * 2) first++;
    if (i - first + 1 > most) most = i - first + 1;
  }
  return most;
}
