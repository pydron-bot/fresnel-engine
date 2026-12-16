/**
 * `examples/curbside-city/story/coldOpenPlan.ts` — 1:1 port of Curbside's cold-open
 * geometry (`src/game/opening.ts`): bus stop pick, bus pull-in, staged getaway start & crash.
 */

export const OPENING_STAND_AHEAD = 7;
export const OPENING_CRASH_AHEAD = 11;
export const OPENING_CRASH_ACROSS = 5;
export const OPENING_GETAWAY_AHEAD = 62;
export const OPENING_BUS_BACK = 22;
export const OPENING_ROOM_AHEAD = OPENING_CRASH_AHEAD + 12;

export interface OpeningPose {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
}

export interface OpeningBusStop {
  readonly waitX: number;
  readonly waitZ: number;
  readonly stopX: number;
  readonly stopZ: number;
  readonly heading: number;
  readonly stopHeading: number;
  readonly roomAhead?: number;
  readonly laneOffset?: number;
}

export interface OpeningPlan {
  readonly stop: OpeningBusStop;
  /** Where the player stands, facing the road. */
  readonly stand: OpeningPose;
  /** Where the bus starts pulling in (`OPENING_BUS_BACK` m behind the stop). */
  readonly busStart: OpeningPose;
  /** Where the bus stops beside the shelter. */
  readonly busStop: OpeningPose;
  /** Where the getaway ends up, nose-in at the kerb. */
  readonly crash: OpeningPose;
  /** Where the getaway starts on the far lane, heading back toward the stop. */
  readonly getaway: OpeningPose;
}

/** True when the shelter sits on the south side of its road (building blocks the camera). */
export function isSouthSideStop(s: OpeningBusStop): boolean {
  const ax = s.waitX - s.stopX;
  const az = s.waitZ - s.stopZ;
  return az > 0.5 * Math.hypot(ax, az);
}

/** Pick the nearest visible bus shelter to `(x, z)` with room ahead for the crash (null if none). */
export function pickOpeningStop(stops: readonly OpeningBusStop[], x: number, z: number): OpeningBusStop | null {
  let best: OpeningBusStop | null = null;
  let bestD = Infinity;
  for (const s of stops) {
    if ((s.roomAhead ?? OPENING_ROOM_AHEAD) < OPENING_ROOM_AHEAD || isSouthSideStop(s)) continue;
    const d = Math.hypot(s.waitX - x, s.waitZ - z);
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}

/** Compute the 1:1 cold-open positions around shelter `s`. */
export function buildOpeningPlan(s: OpeningBusStop): OpeningPlan {
  const h = s.stopHeading;
  const fx = Math.sin(h);
  const fz = Math.cos(h);
  let ax = s.waitX - s.stopX;
  let az = s.waitZ - s.stopZ;
  const al = Math.hypot(ax, az) || 1;
  ax /= al;
  az /= al;
  const laneOff = s.laneOffset ?? 3.6;
  const cx = s.stopX - ax * laneOff;
  const cz = s.stopZ - az * laneOff;
  const crashHeading = Math.atan2(-fx + ax * 0.6, -fz + az * 0.6);
  return {
    stop: s,
    stand: { x: s.waitX + fx * OPENING_STAND_AHEAD, z: s.waitZ + fz * OPENING_STAND_AHEAD, heading: s.heading },
    busStart: { x: s.stopX - fx * OPENING_BUS_BACK, z: s.stopZ - fz * OPENING_BUS_BACK, heading: h },
    busStop: { x: s.stopX, z: s.stopZ, heading: h },
    crash: { x: cx + ax * OPENING_CRASH_ACROSS + fx * OPENING_CRASH_AHEAD, z: cz + az * OPENING_CRASH_ACROSS + fz * OPENING_CRASH_AHEAD, heading: crashHeading },
    getaway: { x: cx - ax * laneOff + fx * OPENING_GETAWAY_AHEAD, z: cz - az * laneOff + fz * OPENING_GETAWAY_AHEAD, heading: Math.atan2(-fx, -fz) },
  };
}
