/**
 * Turning round in the road (`planRoadTurn`): where a road is shut or ends, a driver pulls over to his side, swings
 * round on full lock and, where the road is too narrow for that, backs up and goes on, as often as it takes. The
 * vehicle rolls about its rear axle all the way, so it never slides sideways or spins on the spot. Planned once in
 * full before it starts, in the road's own frame: `x` metres to the driving side of its middle, `z` metres along it,
 * `turn` radians round to the left (0 along the road, PI back the way it came).
 */

/** A spot on the way round: where the vehicle's middle is, how far it has turned, and the lock that got it there (1/m, + left). */
export interface TurnSpot {
  x: number;
  z: number;
  turn: number;
  lock: number;
  /** Metres driven by then, and whether they were driven backwards. */
  at: number;
  back: boolean;
}

export interface RoadTurn {
  readonly spots: readonly TurnSpot[];
  /** Metres driven in all, and how often it changes gear. */
  readonly length: number;
  readonly shunts: number;
  /** How far on along the road any part of the vehicle gets, and how far back, m. */
  readonly ahead: number;
  readonly behind: number;
}

export interface RoadTurnInput {
  /** The road, kerb to kerb, m. */
  roadWidth: number;
  /** The vehicle: half its length and half its width, and how far its rear axle is behind its middle, m. */
  reach: number;
  halfWidth: number;
  axle: number;
  /** Where in the road it starts, how far its nose is off the road's line, and the lane it leaves in (metres off the middle). */
  from?: number;
  turned?: number;
  lane?: number;
  /** Back up this far before the turn, m (it had driven too far). */
  backUp?: number;
  /** Swing round from the lane it is in, without pulling over first (something stands at the side). */
  noPullOver?: boolean;
}

const STEP = 0.2;
/** Wheels on full lock: the tangent of their angle, and the tightest and widest circle that leaves any vehicle, m. */
const FULL_LOCK = 0.65;
const TIGHTEST = 3;
const WIDEST = 7.5;
/** What it leaves to the kerb, m. */
const KERB = 0.3;

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** The way round for this vehicle on this road. */
export function planRoadTurn(o: RoadTurnInput): RoadTurn {
  const { reach, halfWidth, axle } = o;
  const lane = o.lane ?? 2.6;
  const lockMax = Math.max(1 / WIDEST, Math.min(1 / TIGHTEST, FULL_LOCK / (2 * axle)));
  // Stood square across the road it must fit; a long one on a narrow road uses some of the verge, more if it has to.
  let edge = Math.max(o.roadWidth / 2 - KERB, reach + 0.6);
  const spots: TurnSpot[] = [];
  // The rear axle.
  let phi = o.turned ?? 0;
  let qx = (o.from ?? lane) + axle * Math.sin(phi);
  let qz = -axle * Math.cos(phi);
  let at = 0;
  let shunts = 0;
  let ahead = -Infinity, behind = Infinity;

  /** The furthest any corner is to either side with the axle at (x, z). */
  const outside = (x: number, p: number): number => {
    const mid = x - axle * Math.sin(p);
    return Math.abs(mid) + reach * Math.abs(Math.sin(p)) + halfWidth * Math.abs(Math.cos(p));
  };
  /** How far its nose gets to the left, and its tail to the right (which swing out as it goes forward, and back). */
  const nose = (x: number, p: number): number => x - (axle + reach) * Math.sin(p) - halfWidth * Math.abs(Math.cos(p));
  const tail = (x: number, p: number): number => x + (reach - axle) * Math.sin(p) + halfWidth * Math.abs(Math.cos(p));
  const note = (lock: number, back: boolean): void => {
    const x = qx - axle * Math.sin(phi), z = qz + axle * Math.cos(phi);
    const long = reach * Math.abs(Math.cos(phi)) + halfWidth * Math.abs(Math.sin(phi));
    ahead = Math.max(ahead, z + long);
    behind = Math.min(behind, z - long);
    spots.push({ x, z, turn: phi, lock, at, back });
  };
  const roll = (lock: number, back: boolean): void => {
    const d = back ? -STEP : STEP;
    phi += d * lock * 0.5;
    qx -= d * Math.sin(phi);
    qz += d * Math.cos(phi);
    phi += d * lock * 0.5;
    at += STEP;
    note(lock, back);
  };
  /** The lock that brings the axle onto the line `x`, driven along `way` (0 on, PI back). */
  const toLine = (px: number, p: number, x: number, way: number): number => {
    const look = Math.max(2.6, 1.1 / lockMax);
    const off = way === 0 ? px - x : x - px;
    // Seen from the line's own heading: off to its right is +, and left of it is to be turned to.
    const want = Math.asin(Math.max(-0.7, Math.min(0.7, off / look)));
    return Math.max(-lockMax, Math.min(lockMax, (2 * Math.sin(wrap(way + want - p))) / look));
  };
  /** Can it go forward into its lane from here without a corner past the road's edge? How far, in steps (0: no). */
  const wayOut = (): number => {
    let x = qx, p = phi;
    for (let n = 1; n < 220; n++) {
      const lock = toLine(x, p, -lane, Math.PI);
      p += STEP * lock * 0.5;
      x -= STEP * Math.sin(p);
      p += STEP * lock * 0.5;
      if (outside(x, p) > edge + 0.02) return 0;
      if (Math.abs(x + lane) < 0.06 && Math.abs(p - Math.PI) < 0.02) return n;
    }
    return 0;
  };

  note(0, false);
  if (o.backUp) {
    for (let k = Math.ceil(o.backUp / STEP); k > 0; k--) roll(Math.sin(phi) * 0.3, true);
    shunts++;
  }
  // Over to the driving side first, for room (its nose swings a little further than it ends up).
  const aside = o.noPullOver ? qx : Math.max(lane, Math.min(edge, o.roadWidth / 2 - KERB) - halfWidth - 0.1 - 0.2 * reach);
  for (let k = 0; k < 110 && (qx < aside - 0.15 || Math.abs(phi) > 0.08); k++) roll(toLine(qx, phi, aside, 0) * 0.7, false);
  for (let leg = 0; leg < 40; leg++) {
    const back = leg % 2 === 1;
    let out = 0;
    for (let k = 0; k < 200; k++) {
      if (phi > 0.8 && (out = wayOut()) > 0) break;
      // As good as round, and no clean way into the lane: along the road, and over to it on the way.
      if (!back && phi > 2.9) {
        out = 1;
        while (out < 150 && (Math.abs(qx + lane) > 0.06 || Math.abs(phi - Math.PI) > 0.02)) {
          roll(toLine(qx, phi, -lane, Math.PI), false);
          out++;
        }
        return { spots, length: at, shunts, ahead, behind };
      }
      // Full lock until the corner that swings out is at the edge.
      if (k > 0 && (back ? tail(qx, phi) > edge || phi > 2.7 : nose(qx, phi) < -edge)) break;
      roll(back ? -lockMax : lockMax, back);
    }
    if (out > 0) {
      if (back) shunts++;
      for (; out > 0; out--) roll(toLine(qx, phi, -lane, Math.PI), false);
      break;
    }
    shunts++;
    if (leg >= 3) edge += 0.25;
  }
  return { spots, length: at, shunts, ahead, behind };
}

/** Where it is after `s` metres of `turn` (past its end: straight on along the lane it came out in), written to `out`. */
export function onRoadTurn(turn: RoadTurn, s: number, out: TurnSpot): TurnSpot {
  const { spots } = turn;
  const i = Math.max(0, Math.min(spots.length - 2, Math.floor(s / STEP)));
  const a = spots[i], b = spots[i + 1];
  const f = Math.max(0, Math.min(1, (s - a.at) / (b.at - a.at)));
  out.x = a.x + (b.x - a.x) * f;
  out.z = a.z + (b.z - a.z) * f;
  out.turn = a.turn + (b.turn - a.turn) * f;
  out.lock = b.lock;
  out.at = s;
  out.back = b.back;
  if (s > turn.length) {
    out.z -= s - turn.length;
    out.turn = Math.PI;
    out.lock = 0;
  }
  return out;
}

/** Metres from `s` to the next change of gear, or to the end. */
export function toNextGear(turn: RoadTurn, s: number): number {
  const { spots } = turn;
  let i = Math.max(1, Math.min(spots.length - 1, Math.floor(s / STEP) + 1));
  const { back } = spots[i];
  while (i + 1 < spots.length && spots[i + 1].back === back) i++;
  return Math.max(0, spots[i].at - s);
}
