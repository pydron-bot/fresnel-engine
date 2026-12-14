/**
 * Fresnel Engine — `ramps` (`src/physics/ramps.ts`): 1:1 port of Original Curbside's stunt ramps and kickers
 * (`curbside/src/world/ramps.ts`). Pure data and maths, no three.js.
 *
 * A ramp is a wedge on a road's centreline facing along it. Riding: a car whose centre comes on from the low
 * front edge climbs the slope (its height follows the surface); over the lip it flies, kicked up in proportion
 * to its speed (a real launch above `LAUNCH_SPEED`, a mere drop off the end at a crawl). Coming at it from the
 * sides or the back the wedge is solid (`rampSolids` / `addRampSolids`, for the ordinary wall collision) unless
 * the car is lined up on its front (`enteringRamp`).
 *
 * Where ramps go is a game's content (Curbside: `examples/curbside-city/ramps.ts`).
 */
import { launch, GRAVITY, type VehicleState } from './arcadeVehicle';
import type { CollisionWorld } from './collision';

export type RampKind = 'ramp' | 'kicker';

export interface Ramp {
  /** Its id, where the map names it (`'pier-ramp'`). */
  id?: string;
  kind: RampKind;
  /** Centre of the footprint. */
  x: number;
  z: number;
  /** Vehicle heading of travel up the slope (`+Z` at 0, `(sin h, cos h)`). */
  heading: number;
  /** Footprint along the road and across it, and the lip's height, m. */
  length: number;
  width: number;
  height: number;
  /** Vertical speed of a launch per m/s over the lip. */
  kick: number;
}

/**
 * The two models (props.glb `ramp` / `kicker`): the stunt ramp is 6 m long, 3.2 m wide with a 1.6 m lip; the
 * kicker 2.5 m, 2.2 m and 0.6 m, a hop rather than a flight (it kicks two thirds as hard).
 */
export const RAMP_SIZES: Readonly<Record<RampKind, Pick<Ramp, 'length' | 'width' | 'height' | 'kick'>>> = {
  ramp: { length: 6, width: 3.2, height: 1.6, kick: 0.36 },
  kicker: { length: 2.5, width: 2.2, height: 0.6, kick: 0.24 },
};

/** The stunt ramp's footprint along the road (m), across it (m), and the lip's height (m). */
export const RAMP_LENGTH = RAMP_SIZES.ramp.length;
export const RAMP_WIDTH = RAMP_SIZES.ramp.width;
export const RAMP_HEIGHT = RAMP_SIZES.ramp.height;
/** Over the lip faster than this (m/s along the ramp) it's a full launch. */
export const LAUNCH_SPEED = 14;
/** Vertical speed of a stunt ramp's launch per m/s over the lip. */
export const KICK = RAMP_SIZES.ramp.kick;
/** The first stretch of the slope is low enough to drive onto from the front, m (a kicker's, less). */
const ENTRY = 2;
/** Nose-up pitch of a car on a ramp's slope, rad (the original's `fxDriving` `RAMP_PITCH`; negative x lifts the nose). */
export const RAMP_PITCH = -Math.atan2(RAMP_HEIGHT, RAMP_LENGTH);

/** The way up the slope, unit (any heading: not every road runs on an axis). */
function up(r: Ramp): { x: number; z: number } {
  UP.x = Math.sin(r.heading);
  UP.z = Math.cos(r.heading);
  return UP;
}
const UP = { x: 0, z: 1 };

/** Where the ramp starts (the low edge's centre). */
function start(r: Ramp, out: { x: number; z: number }): { x: number; z: number } {
  const v = up(r);
  out.x = r.x - v.x * (r.length / 2);
  out.z = r.z - v.z * (r.length / 2);
  return out;
}

/** The low stretch of a ramp's slope that can be driven onto from the front, m. */
function entryOf(r: Ramp): number {
  return Math.min(ENTRY, r.length * 0.4);
}

/** A ramp's solid part as an axis-aligned rect, with its rotated box (`obb`, rot = the ramp's heading) when at an angle. */
export interface RampRect {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
  /** Half sizes across (`hx`) and along (`hz`) the ramp, about (`cx`, `cz`), turned by `rot`. */
  obb?: { cx: number; cz: number; hx: number; hz: number; rot: number };
}

/**
 * The parts of each ramp a car can't drive through (all but the low entry at the front): a plain box for one
 * on an axis, a rotated one (`obb`) inside its bounds for one at an angle.
 */
export function rampSolids(ramps: readonly Ramp[]): RampRect[] {
  const s = { x: 0, z: 0 };
  return ramps.map((r) => {
    start(r, s);
    const v = up(r);
    const ax = s.x + v.x * entryOf(r);
    const az = s.z + v.z * entryOf(r);
    const bx = s.x + v.x * r.length;
    const bz = s.z + v.z * r.length;
    const hw = r.width / 2;
    if (Math.abs(v.x) < 1e-6 || Math.abs(v.z) < 1e-6) {
      return {
        minX: Math.min(ax, bx) - (Math.abs(v.x) < 1e-6 ? hw : 0),
        maxX: Math.max(ax, bx) + (Math.abs(v.x) < 1e-6 ? hw : 0),
        minZ: Math.min(az, bz) - (Math.abs(v.z) < 1e-6 ? hw : 0),
        maxZ: Math.max(az, bz) + (Math.abs(v.z) < 1e-6 ? hw : 0),
      };
    }
    // At an angle: the box from the entry to the lip, its bounds round all four corners.
    const hz = (r.length - entryOf(r)) / 2;
    const cx = (ax + bx) / 2, cz = (az + bz) / 2;
    const ex = Math.abs(v.x) * hz + Math.abs(v.z) * hw;
    const ez = Math.abs(v.z) * hz + Math.abs(v.x) * hw;
    return { minX: cx - ex, maxX: cx + ex, minZ: cz - ez, maxZ: cz + ez, obb: { cx, cz, hx: hw, hz, rot: r.heading } };
  });
}

/**
 * Register each ramp's solid part (`rampSolids`) in `world` (one for the ramps alone, like the original's
 * `rampGrid`: a car only collides with it when it isn't `enteringRamp`). Ids are `${prefix}-${i}`.
 */
export function addRampSolids(world: CollisionWorld, ramps: readonly Ramp[], tag = 'ramp', prefix = 'ramp'): void {
  rampSolids(ramps).forEach((rect, i) => {
    const r = ramps[i];
    const b = rect.obb;
    // The OBB's local x is across the ramp (cos, -sin) and its z along it (sin, cos): CollisionWorld's yaw convention.
    if (b) world.addOrientedBox(`${prefix}-${i}`, b.cx, b.cz, b.hx * 2, b.hz * 2, b.rot, tag, r.height, 0);
    else world.addBox(`${prefix}-${i}`, rect.minX, rect.minZ, rect.maxX, rect.maxZ, tag, r.height, 0);
  });
}

const scratch = { x: 0, z: 0 };

/**
 * Is this car lined up to drive onto a ramp from the front (moving up the slope, square to it, between its
 * edges, about to reach or on the low end)? Such a car skips the ramp's solid parts: its nose is over the slope
 * well before its centre (where it starts to ride) is.
 */
export function enteringRamp(s: VehicleState, ramps: readonly Ramp[]): boolean {
  for (const r of ramps) {
    if (Math.abs(s.x - r.x) > r.length + 6 || Math.abs(s.z - r.z) > r.length + 6) continue;
    const v = up(r);
    start(r, scratch);
    const along = (s.x - scratch.x) * v.x + (s.z - scratch.z) * v.z;
    const across = Math.abs((s.x - r.x) * -v.z + (s.z - r.z) * v.x);
    const forward = s.vx * v.x + s.vz * v.z;
    const square = Math.sin(s.heading) * v.x + Math.cos(s.heading) * v.z;
    if (along > -5 && along < entryOf(r) + 1 && across < r.width / 2 + 0.4 && forward > 0.5 && square > 0.7) return true;
  }
  return false;
}

/** Height of the slope `along` m up the ramp (the stunt ramp unless another is given). */
export function rampHeight(along: number, r: Pick<Ramp, 'length' | 'height'> = RAMP_SIZES.ramp): number {
  return r.height * Math.min(1, Math.max(0, along / r.length));
}

/** What happened to a car on the ramps this step. */
export type RampEvent = 'none' | 'riding' | 'launch' | 'drop';

/**
 * Ramps for one grounded car, after it moved this step: climbing sets its height; over the lip (or off a side)
 * it takes off. Returns what happened. A car is "on" a ramp while it's grounded with a height above 0.
 */
export function rideRamps(s: VehicleState, ramps: readonly Ramp[]): RampEvent {
  if (s.airborne) return 'none';
  const riding = s.y > 0;
  for (const r of ramps) {
    if (Math.abs(s.x - r.x) > r.length + 2 || Math.abs(s.z - r.z) > r.length + 2) continue;
    const v = up(r);
    start(r, scratch);
    const along = (s.x - scratch.x) * v.x + (s.z - scratch.z) * v.z;
    const across = Math.abs((s.x - r.x) * -v.z + (s.z - r.z) * v.x);
    // Once on, a little slack at the edges (a wheel over the side doesn't drop it).
    const onSlope = across <= r.width / 2 + (riding ? 0.5 : 0) && along >= 0 && along <= r.length;
    if (onSlope) {
      // Only from the front: the low edge, moving up the slope (or already on it).
      const forward = s.vx * v.x + s.vz * v.z;
      if (!riding && !(along < entryOf(r) + 1 && forward > 0)) continue;
      s.y = rampHeight(along, r);
      return 'riding';
    }
    if (!riding) continue;
    // Was on this ramp's slope and isn't now.
    if (across > r.width / 2 + 0.5 || along < -0.5) {
      if (along < 0) {
        s.y = 0; // rolled back off the front
        return 'none';
      }
      launch(s, 0); // off the side: a drop
      return 'drop';
    }
    if (along > r.length) {
      const speedUp = s.vx * v.x + s.vz * v.z;
      const k = Math.min(1, Math.max(0, (speedUp - LAUNCH_SPEED * 0.55) / (LAUNCH_SPEED * 0.45)));
      s.y = r.height;
      launch(s, r.kick * Math.max(0, speedUp) * k);
      return k > 0.5 ? 'launch' : 'drop';
    }
    if (along < 0) {
      s.y = 0;
      return 'none';
    }
  }
  // Somehow on no ramp at all (shoved off sideways by a collision): drop.
  if (riding) {
    if (s.y < 0.15) s.y = 0;
    else {
      launch(s, 0);
      return 'drop';
    }
  }
  return 'none';
}

/**
 * Seconds a car just launched off a lip (at its height `s.y`, vertical speed `s.vy`) will be in the air (the
 * original's `carJumped`: the 'jump' event's expected airtime).
 */
export function jumpAirtime(s: Pick<VehicleState, 'y' | 'vy'>): number {
  return (s.vy + Math.sqrt(s.vy * s.vy + 2 * GRAVITY * Math.max(0, s.y))) / GRAVITY;
}

/**
 * The body pitch a car's model adds for ramps (the original's `fxDriving`): up a slope the nose lifts
 * (`RAMP_PITCH`); in the air it follows the arc (nose up rising, down falling). 0 on the ground. Radians about
 * the car's x axis (negative lifts the nose).
 */
export function rampBodyPitch(s: Pick<VehicleState, 'y' | 'vy' | 'airborne'>): number {
  if (!(s.y > 0)) return 0;
  return s.airborne ? Math.max(-0.35, Math.min(0.3, -s.vy * 0.03)) : RAMP_PITCH;
}

/**
 * Height of the ramps' surfaces at (x, z), 0 off them (for drawing things that stand on the ground: the slope
 * from the low edge to the lip, inside the footprint). Not used by the car physics, which rides `s.y`.
 */
export function rampSurfaceHeight(x: number, z: number, ramps: readonly Ramp[]): number {
  let h = 0;
  for (const r of ramps) {
    if (Math.abs(x - r.x) > r.length || Math.abs(z - r.z) > r.length) continue;
    const v = up(r);
    start(r, scratch);
    const along = (x - scratch.x) * v.x + (z - scratch.z) * v.z;
    const across = Math.abs((x - r.x) * -v.z + (z - r.z) * v.x);
    if (across <= r.width / 2 && along >= 0 && along <= r.length) h = Math.max(h, rampHeight(along, r));
  }
  return h;
}
