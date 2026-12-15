/**
 * People's crossings on a road graph (Low Key): a zebra over each arm of
 * every junction, just outside its disc, with the arm's stop line moved back
 * behind it. One table for the walkers (systems/crowd.ts), the drivers
 * (systems/laneDriver.ts, where to stop) and the paving (where to paint), so
 * all three agree. Pure.
 *
 * Walkers cross on the parallel traffic's green: an arm's crossing is safe
 * while the arms across it have the green and its own lanes the red.
 */
import { ruralRoad, type Pose, type RoadGraph } from './roadGraph';
import { armOf } from './junctionShape';

/** The crossing's middle line, this far out from the junction disc, m; its stripes this far either side of it, m. */
export const CROSSWALK_OUT = 2;
export const CROSSWALK_HALF = 1.6;
/** City streets (RoadGraph.cityStreets): the stripes start this far past the junction's box, m, and reach this far either side of the middle (the grid City's 8.8–11.3 m off a 16 m road's centre). */
const CITY_CROSSWALK_IN = 0.8;
export const CITY_CROSSWALK_HALF = 1.25;
/** The stop line is this far behind its crossing's stripes, m; just short of the disc without one. */
const STOP_LINE_GAP = 0.6;
const STOP_LINE_PLAIN = 0.6;
/** An arm needs this much road between the two junction discs for a crossing at each end, m; this much for one, at its busier end. */
const MIN_CLEAR = 20;
const MIN_CLEAR_ONE = 10;
/** People wait this far in from the kerb, m; on a median, this far in from its edge. */
export const KERB_IN = 0.6;
const REFUGE_IN = 0.7;
/** A car's middle within this of the crossing line is on it, m. */
const ON_CROSSING = 3.2;
/** A car within this of the junction disc's edge, heading out this way, may be turning onto the crossing, m. */
const NEAR_JUNCTION = 2;
/** Look for traffic this far up and down the road from a crossing, m. */
const LOOK = 40;
/** A car indicating to turn in over a crossing is coming on above this, m/s (slower: it's giving way). */
const SIGNAL_MOVING = 1.5;

export interface Crossing {
  node: number;
  edge: number;
  /** The line's middle, on the centreline. */
  x: number;
  z: number;
  /** Unit across the road, toward the edge's side +1 (the right of a→b), and along it away from the junction. */
  ax: number;
  az: number;
  ox: number;
  oz: number;
  /** Half the road's width and its median's, m. */
  half: number;
  median: number;
  /** The lane arriving at the junction on this arm (its light is the arm's), and the junction disc's radius, m. */
  lane: number;
  radius: number;
  /** How far the stripes reach either side of the middle line, m. */
  band: number;
  /** The middle line's distance out from the node, m. */
  out: number;
}

export interface Crosswalks {
  list: Crossing[];
  /** Per lane (edge * 2 + back): the crossing at its far end, or -1. */
  atLaneEnd: Int32Array;
}

/**
 * Is there a crossing over edge `e` where it meets node `n`? A junction of
 * two roads or more (a bend gets one, over its first arm; never a dead
 * end), not on a causeway or a country road, with
 * room for it: on an arm too short for one at each end, only at the end
 * with more roads (the a end if they're level).
 */
export function hasCrosswalk(g: RoadGraph, e: number, n: number): boolean {
  const E = g.edges[e];
  const N = g.nodes[n];
  // (None out in the country: crossings are only in town.)
  if (E.kind === 'causeway' || ruralRoad(E.kind) || E.deck || N.edges.length < 2) return false;
  // A bend: one crossing (over its first arm), not one each side of it.
  if (N.edges.length === 2 && e !== N.edges[0]) return false;
  const clear = E.length - g.nodes[E.a].radius - g.nodes[E.b].radius;
  if (clear >= MIN_CLEAR) return true;
  if (clear < MIN_CLEAR_ONE) return false;
  const da = g.nodes[E.a].edges.length, db = g.nodes[E.b].edges.length;
  return n === (db > da ? E.b : E.a);
}

/** Half the width of a crossing's stripes on graph `g`, m. */
export const crosswalkHalf = (g: RoadGraph): number => (g.cityStreets ? CITY_CROSSWALK_HALF : CROSSWALK_HALF);

/** How far the middle of a crossing over edge `e` at node `n` is from the node, m (whether or not there is one). */
function crossingOut(g: RoadGraph, e: number, n: number): number {
  const arm = g.cityStreets ? armOf(g, e, n) : null;
  return arm ? arm.reach + CITY_CROSSWALK_IN + CITY_CROSSWALK_HALF : g.nodes[n].radius + CROSSWALK_OUT;
}

/** Distance along edge `e` (a→b) of the crossing's middle line at node `n`'s end, or -1 for none. */
export function crosswalkS(g: RoadGraph, e: number, n: number): number {
  if (!hasCrosswalk(g, e, n)) return -1;
  const E = g.edges[e];
  const d = crossingOut(g, e, n);
  return E.a === n ? d : E.length - d;
}

/** How far back from the junction disc the stop line is at the end of `lane`, m. */
export function stopLineBack(g: RoadGraph, lane: number): number {
  const e = lane >> 1;
  const n = g.laneTo(lane);
  if (!hasCrosswalk(g, e, n)) return STOP_LINE_PLAIN;
  return Math.max(STOP_LINE_PLAIN, crossingOut(g, e, n) + crosswalkHalf(g) + STOP_LINE_GAP - g.nodes[n].radius);
}

/** How far the near edge of the crossing over `e` at `n` is past the junction disc, m (negative: it starts inside the disc). */
export function crossingNearBack(g: RoadGraph, e: number, n: number): number {
  return crossingOut(g, e, n) - crosswalkHalf(g) - g.nodes[n].radius;
}

/**
 * Is anyone on foot on the crossing over edge `e` at node `n` (within the
 * stripes, kerb to kerb), on the side `side` of a median (+1 the edge's
 * right of a→b, −1 its left, 0 either)? For drivers (systems/laneDriver.ts):
 * `people` are obstacles with no car (`owner`). Allocates nothing.
 */
export function crossingBusy(g: RoadGraph, e: number, n: number, side: number, people: ArrayLike<{ x: number; z: number; owner?: unknown }>): boolean {
  const s = crosswalkS(g, e, n);
  if (s < 0) return false;
  const E = g.edges[e];
  g.centre(e, s, Q);
  const half = E.width / 2 + 0.3;
  const band = crosswalkHalf(g);
  const lo = side !== 0 && E.median > 1.5 ? -1 : -half;
  for (let i = 0; i < people.length; i++) {
    const o = people[i];
    if (o.owner) continue;
    const rx = o.x - Q.x;
    const rz = o.z - Q.z;
    const along = rx * Q.tx + rz * Q.tz;
    if (along > band + 0.5 || along < -band - 0.5) continue;
    const lat = (rz * Q.tx - rx * Q.tz) * (side < 0 ? -1 : 1);
    if (lat > lo && lat < half) return true;
  }
  return false;
}
const Q: Pose = { x: 0, z: 0, tx: 0, tz: 1 };

export function buildCrosswalks(g: RoadGraph): Crosswalks {
  const list: Crossing[] = [];
  const atLaneEnd = new Int32Array(g.edges.length * 2).fill(-1);
  const P: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
  for (let n = 0; n < g.nodes.length; n++) {
    for (const e of g.nodes[n].edges) {
      const s = crosswalkS(g, e, n);
      if (s < 0) continue;
      const E = g.edges[e];
      g.centre(e, s, P);
      const out = E.a === n ? 1 : -1;
      const lane = E.b === n ? e * 2 : e * 2 + 1;
      atLaneEnd[lane] = list.length;
      list.push({ node: n, edge: e, x: P.x, z: P.z, ax: -P.tz, az: P.tx, ox: P.tx * out, oz: P.tz * out, half: E.width / 2, median: E.median, lane, radius: g.nodes[n].radius, band: crosswalkHalf(g), out: crossingOut(g, e, n) });
    }
  }
  return { list, atLaneEnd };
}

/**
 * Where someone on side `side` (±1, the crossing's `a` axis) of crossing `c`
 * stands or makes for, `q` m out along it (their own line over): at the kerb
 * (`refuge` false), or on the median's edge their side of it.
 */
export function crossingPoint(c: Crossing, side: number, q: number, refuge: boolean, out: { x: number; z: number }): { x: number; z: number } {
  const lat = refuge ? Math.max(0, c.median / 2 - REFUGE_IN) : c.half + KERB_IN;
  out.x = c.x + c.ax * lat * side + c.ox * q;
  out.z = c.z + c.az * lat * side + c.oz * q;
  return out;
}

/** Does crossing `c` go in two goes, stopping on the median? */
export const hasRefuge = (c: Crossing): boolean => c.median > 1.5;

/**
 * Is the road clear to step out over? `half` ±1: only that side of the
 * median (a refuge's leg), 0: the whole road. Clear when nothing is on the
 * crossing and nothing is coming that would be on it within `need` s
 * (a car indicating to turn in over it counts, from wherever it is).
 */
export function crossingClear(
  c: Crossing,
  vehicles: ArrayLike<{ x: number; z: number; vx: number; vz: number; signalEdge?: number; signalNode?: number }>,
  half: number,
  need: number,
): boolean {
  const reach = c.half + 1.5;
  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    const rx = v.x - c.x;
    const rz = v.z - c.z;
    // Indicating to turn in over this crossing, and coming on (not stopped to give way): read it as on its way.
    if (v.signalEdge === c.edge && v.signalNode === c.node) {
      const sp = Math.sqrt(v.vx * v.vx + v.vz * v.vz);
      const d = Math.sqrt(rx * rx + rz * rz);
      if (sp > SIGNAL_MOVING && d < LOOK && d - ON_CROSSING < sp * need) return false;
    }
    const lat = rx * c.ax + rz * c.az;
    const along = rx * c.ox + rz * c.oz;
    if (along > LOOK || along < -LOOK) continue;
    // In the junction and already swinging out this way: a turner (closing at its full speed).
    const nx = rx + c.ox * c.out;
    const nz = rz + c.oz * c.out;
    const inJunction = along < 0 && nx * nx + nz * nz < (c.radius + NEAR_JUNCTION) ** 2 && v.vx * c.ox + v.vz * c.oz > 0.5;
    // Across the road from the median's middle, on our half (a car can poke a little over it).
    const mine = half === 0 ? Math.abs(lat) : lat * half;
    if (!inJunction && (mine > reach || (half !== 0 && mine < -1.5))) continue;
    if (!inJunction && along < ON_CROSSING && along > -ON_CROSSING) return false;
    const vel = v.vx * c.ox + v.vz * c.oz;
    const closing = inJunction ? Math.sqrt(v.vx * v.vx + v.vz * v.vz) : along * vel < 0 ? Math.abs(vel) : 0;
    // How long until it's on the crossing?
    if (closing > 0.5 && Math.abs(along) - ON_CROSSING < closing * need) return false;
  }
  return true;
}
