/**
 * Smooth lane changes for kinematic lane followers (6.6.2).
 *
 * A lane follower's sideways place on its road (`TrafficAgent.laneOffset`) used to chase its wanted offset
 * exponentially (3.8 / s): an overtake's 5 m pull-out started at 19 m/s sideways, was 95 % done in under a second
 * whatever the speed, and the car crabbed up to 60° off the way it was going (its nose is rate-limited, its place was
 * not). Original Curbside's lane drivers are physics cars steering for a point ahead (`laneDriver.ts`: the point eased
 * across over `PASS_EASE` 1.1 s, chased from 7 m + 0.45 s of travel ahead), so their lane changes are S-curves the
 * car drives through, nose first.
 *
 * Here the shift is planned as a minimum-jerk (quintic) S-curve: the offset, its sideways speed and acceleration
 * start from where the car is (so a change of mind mid-shift stays smooth) and end level in the new lane. A full lane
 * takes `laneShiftSeconds(speed)` (2 s at a crawl to 4 s at 20 m/s and up; a shorter shift a little less), but never
 * less road than `MIN_LENGTH_PER_M` per metre across, so the path's steepest slope (the most the nose turns into it)
 * stays under ~28°. Standing still a shift still creeps on at `CREEP_SPEED` (a car pulling over for a siren at
 * walking pace doesn't stop half-way).
 */

/** Seconds a lane change takes at `speed` m/s (for a full lane, `FULL_SHIFT` m across). */
export function laneShiftSeconds(speed: number): number {
  return Math.min(4, Math.max(2, 2 + 0.1 * Math.abs(speed)));
}

/** A full lane change (the overtake's pull-out), m across. */
export const FULL_SHIFT = 5;
/** The shortest shift, m of road per m across: the path's slope peaks at 1.875 / this (0.54 rad). */
export const MIN_LENGTH_PER_M = 3.5;
/** A shift progresses as if the car rolled at least this fast, m/s. */
export const CREEP_SPEED = 1.5;
/** A wanted offset this close to the planned one is the same plan, m. */
const REPLAN = 0.02;

/**
 * One car's lane shift: offset as a quintic in its progress u (0..1), x(u) = Σ cₖ uᵏ. Progress runs at 1 / `seconds`
 * per second, but never faster than the road covered allows (`MIN_LENGTH_PER_M` per m across, at least `CREEP_SPEED`).
 */
export interface LaneShift {
  c0: number;
  c1: number;
  c2: number;
  c3: number;
  c4: number;
  c5: number;
  /** Progress, 0..1 (1: done). */
  u: number;
  /** How long it takes at speed, s. */
  seconds: number;
  /** Metres across, for the shortest road it may take. */
  across: number;
  /** Where it ends, m. */
  target: number;
}

export function createLaneShift(offset = 0): LaneShift {
  const sh: LaneShift = { c0: 0, c1: 0, c2: 0, c3: 0, c4: 0, c5: 0, u: 1, seconds: 1, across: 0, target: 0 };
  settleLaneShift(sh, offset);
  return sh;
}

/** Hold still at `offset` (a car put on its lane, or a turn ended). */
export function settleLaneShift(sh: LaneShift, offset: number): void {
  sh.c0 = offset;
  sh.c1 = sh.c2 = sh.c3 = sh.c4 = sh.c5 = 0;
  sh.u = 1;
  sh.seconds = 1;
  sh.across = 0;
  sh.target = offset;
}

/** The planned offset now, m. */
export function laneShiftOffset(sh: LaneShift): number {
  if (sh.u >= 1) return sh.target;
  const u = sh.u;
  return sh.c0 + u * (sh.c1 + u * (sh.c2 + u * (sh.c3 + u * (sh.c4 + u * sh.c5))));
}

/** Its sideways speed at full pace, m/s (the rate dx/dt while progress isn't held back by the road covered). */
export function laneShiftRate(sh: LaneShift): number {
  if (sh.u >= 1) return 0;
  const u = sh.u;
  return (sh.c1 + u * (2 * sh.c2 + u * (3 * sh.c3 + u * (4 * sh.c4 + u * 5 * sh.c5)))) / sh.seconds;
}

/** Its sideways acceleration at full pace, m/s². */
function laneShiftAccel(sh: LaneShift): number {
  if (sh.u >= 1) return 0;
  const u = sh.u;
  return (2 * sh.c2 + u * (6 * sh.c3 + u * (12 * sh.c4 + u * 20 * sh.c5))) / (sh.seconds * sh.seconds);
}

/** Is a shift under way? */
export function laneShifting(sh: LaneShift): boolean {
  return sh.u < 1;
}

/**
 * Aim for `want` (re-planned from the current offset, sideways speed and acceleration if it changed), then advance
 * `dt` s at `speed` m/s forward. Returns the new offset.
 */
export function stepLaneShift(sh: LaneShift, want: number, speed: number, dt: number): number {
  if (Math.abs(want - sh.target) > REPLAN) {
    const x0 = laneShiftOffset(sh);
    const v0 = laneShiftRate(sh);
    const a0 = laneShiftAccel(sh);
    const across = Math.abs(want - x0);
    const T = laneShiftSeconds(speed) * Math.min(1.15, Math.max(0.6, Math.sqrt(across / FULL_SHIFT)));
    // In progress units (u per T): x'(0) = v0·T, x''(0) = a0·T²; minimum jerk to x(1) = want, x'(1) = x''(1) = 0.
    const D = want - x0;
    const v = v0 * T;
    const a = a0 * T * T;
    sh.c0 = x0;
    sh.c1 = v;
    sh.c2 = a / 2;
    sh.c3 = (20 * D - 12 * v - 3 * a) / 2;
    sh.c4 = (-30 * D + 16 * v + 3 * a) / 2;
    sh.c5 = (12 * D - 6 * v - a) / 2;
    sh.u = 0;
    sh.seconds = T;
    sh.across = Math.max(across, 0.1);
    sh.target = want;
  }
  if (sh.u < 1) {
    const byRoad = (Math.max(Math.abs(speed), CREEP_SPEED) * dt) / (MIN_LENGTH_PER_M * sh.across);
    sh.u = Math.min(1, sh.u + Math.min(dt / sh.seconds, byRoad));
  }
  return laneShiftOffset(sh);
}

/** Copy a shift's state (to undo a step that was blocked). */
export function copyLaneShift(dst: LaneShift, src: LaneShift): void {
  dst.c0 = src.c0;
  dst.c1 = src.c1;
  dst.c2 = src.c2;
  dst.c3 = src.c3;
  dst.c4 = src.c4;
  dst.c5 = src.c5;
  dst.u = src.u;
  dst.seconds = src.seconds;
  dst.across = src.across;
  dst.target = src.target;
}
