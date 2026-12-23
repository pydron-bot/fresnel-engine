/**
 * Fresnel Engine — `vehicleContacts` (`src/physics/vehicleContacts.ts`): 1:1 port of Original Curbside's
 * vehicle collision response (`curbside/src/systems/physics.ts`) and PIT credit (`systems/pit.ts`),
 * adapted to Fresnel's `CollisionWorld` (spatial-hash statics) instead of Curbside's `StaticGrid`.
 *
 * Cars are circles along their length (`CarBody`: three for a standard car, five for a bus, two small
 * ones for a bike). Each function returns the impact speed (m/s along the contact normal) so damage and
 * sound can hook in; 0 means no hit. Hot paths reuse scratch objects instead of allocating.
 */
import { VEHICLE_SOLIDS, type CollisionWorld, type ResolveResult } from './collision';
import { CAR_BODY, len2, wrapAngle, type CarBody, type VehicleState } from './arcadeVehicle';

const WALL_RESTITUTION = 0.25;
/**
 * Wall friction scrubs the speed *along* the wall, growing with the square of how hard the car hit it:
 * a glancing touch keeps nearly all its pace and slides along, a head-on hit (|vn| ≥ WALL_HARD) loses
 * this share of it.
 */
const WALL_SCRUB = 0.45;
const WALL_HARD = 10;
/** Nose into the wall at less than this (sin of the angle, ~40°): swing it along the wall. */
const GLANCE_MAX = 0.64;
/** Yaw kick per radian of glancing angle, rad/s: the car turns parallel rather than grinding. */
const GLANCE_ALIGN = 7;
export const CAR_RESTITUTION = 0.35;
/**
 * Car-on-car hits turn the cars too: an impulse off a car's middle gives it this share of a rigid
 * body's yaw kick (the tyres soak up the rest), at most MAX_TWIST rad/s. A sideways shove behind
 * REAR_SHARE of a car's reach (its rear quarter: a PIT) also knocks its tyres loose (`spin`) in
 * proportion to the sideways speed it was given, full at SPIN_FULL_DV m/s, none under SPIN_MIN_DV;
 * shoves in a row add up. Only a shove mostly across the car counts (SIDE_SHARE of it sideways), and
 * only on a car rolling forward, in full from SPIN_FULL_SPEED.
 */
const TWIST = 0.5;
const MAX_TWIST = 6;
const REAR_SHARE = 0.35;
export const SPIN_FULL_DV = 2.4;
export const SPIN_MIN_DV = 1.2;
const SIDE_SHARE = 0.85;
const SPIN_MIN_SPEED = 4;
export const SPIN_FULL_SPEED = 9;
/** Cars this high above the road (ramps, jumps) pass over other cars, m. */
export const CLEARANCE = 1.1;

/**
 * Half-width of the thinnest static obstacle (a bollard), m. A step that moves a body more than
 * SWEEP_SHARE of this plus its radius is resolved in substeps, so a fast bike can't land past a post's
 * middle and be pushed out of its far side.
 */
const THIN_HALF = 0.14;
const SWEEP_SHARE = 0.75;
/** A longer move in one step is a respawn or teleport, not travel: no sweep. */
const SWEEP_MAX = 4;

export interface Point {
  x: number;
  z: number;
}

/**
 * Where two cars touched, plus what damage needs: the contact normal (from b toward a) and how much of
 * the closing speed each car brought (pre-impulse, m/s along the normal). `spinA` / `spinB`: how loose
 * this hit knocked each car's tyres (0..1, 0 if it didn't: a PIT shows as the victim's spin).
 */
export interface CarContact extends Point {
  nx: number;
  nz: number;
  closingA: number;
  closingB: number;
  spinA?: number;
  spinB?: number;
}

const scratchA: Point[] = [];
const scratchB: Point[] = [];
const pushed: ResolveResult = { x: 0.5, z: 0.5, hit: false, normalX: 0.5, normalZ: 0.5, penetration: 0.5, hitId: null, hitTag: null };
const sparePoints: Point[] = [];

/** A vehicle's collision shape (the standard car's unless it carries its own). */
export function bodyOf(s: Pick<VehicleState, 'body'>): CarBody {
  return s.body ?? CAR_BODY;
}

/** The car's collision-circle centres (bodyOf(s).radius each), into `out` (resized to fit). */
export function carCircles(s: VehicleState, out: Point[] = []): Point[] {
  const offsets = bodyOf(s).offsets;
  const n = offsets.length;
  while (out.length > n) sparePoints.push(out.pop()!);
  while (out.length < n) out.push(sparePoints.pop() ?? { x: 0, z: 0 });
  const fx = Math.sin(s.heading);
  const fz = Math.cos(s.heading);
  for (let i = 0; i < n; i++) {
    out[i].x = s.x + fx * offsets[i];
    out[i].z = s.z + fz * offsets[i];
  }
  return out;
}

/** Distance from (x, z) to the surface of the vehicle's body (0 inside), m. */
export function bodyDistance(s: VehicleState, x: number, z: number): number {
  const body = bodyOf(s);
  const fx = Math.sin(s.heading);
  const fz = Math.cos(s.heading);
  let best = Infinity;
  for (const o of body.offsets) {
    const d = len2(s.x + fx * o - x, s.z + fz * o - z);
    if (d < best) best = d;
  }
  return Math.max(0, best - body.radius);
}

/**
 * Push a car out of walls and bounce it. If `contact` is given and the car hit something, it receives
 * the point of impact (on the wall surface). With `from` (where it was at the start of the step) a fast
 * move is swept in substeps, so it can't skip through a thin post. `tags` filters the statics (default
 * `VEHICLE_SOLIDS`: everything but the people-only colliders of street furniture a car knocks flying).
 *
 * Only the part of the velocity into the wall is stopped (and bounced); the part along it is scrubbed
 * in proportion to how hard the hit was, and a glancing nose-in swings the car parallel.
 */
export function collideVehicleStatic(
  s: VehicleState,
  world: CollisionWorld,
  contact?: Point,
  from?: Point,
  tags: readonly string[] = VEHICLE_SOLIDS,
): number {
  if (from) {
    const dx = s.x - from.x;
    const dz = s.z - from.z;
    const travel = len2(dx, dz);
    const span = SWEEP_SHARE * (THIN_HALF + bodyOf(s).radius);
    if (travel > span && travel < SWEEP_MAX) {
      // Re-run the move in short hops, each from where the last was pushed to.
      const n = Math.ceil(travel / span);
      const hx = dx / n;
      const hz = dz / n;
      s.x = from.x;
      s.z = from.z;
      let impact = 0;
      for (let i = 0; i < n; i++) {
        s.x += hx;
        s.z += hz;
        impact = resolveStatic(s, world, contact, impact, tags);
      }
      return impact;
    }
  }
  return resolveStatic(s, world, contact, 0, tags);
}

/** One end-of-move resolve; returns the larger of `impact` and this hit's. */
function resolveStatic(s: VehicleState, world: CollisionWorld, contact: Point | undefined, impact: number, tags?: readonly string[]): number {
  const fx = Math.sin(s.heading);
  const fz = Math.cos(s.heading);
  const { offsets, radius } = bodyOf(s);
  for (let i = 0; i < offsets.length; i++) {
    const offset = offsets[i];
    const px = s.x + fx * offset;
    const pz = s.z + fz * offset;
    const c = world.resolveCircle(px, pz, radius, tags, pushed);
    if (!c.hit) continue;
    // Shift the whole car by however far this circle was pushed.
    s.x = c.x - fx * offset;
    s.z = c.z - fz * offset;
    const nx = c.normalX;
    const nz = c.normalZ;
    const vn = s.vx * nx + s.vz * nz;
    if (vn < 0) {
      const hard = Math.min(1, -vn / WALL_HARD);
      const keep = 1 - WALL_SCRUB * hard * hard;
      const tx = (s.vx - vn * nx) * keep;
      const tz = (s.vz - vn * nz) * keep;
      s.vx = tx - WALL_RESTITUTION * vn * nx;
      s.vz = tz - WALL_RESTITUTION * vn * nz;
      // Nose-in at a shallow angle: turn along the wall (+yaw swings the nose toward the car's left).
      const noseIn = -(fx * nx + fz * nz);
      if (noseIn > 0 && noseIn < GLANCE_MAX) {
        const left = Math.cos(s.heading) * nx - Math.sin(s.heading) * nz;
        s.yawRate = s.yawRate * (1 - 0.5 * hard) + Math.sign(left) * Math.asin(noseIn) * GLANCE_ALIGN;
      } else {
        s.yawRate *= 1 - 0.4 * hard;
      }
      if (-vn > impact) {
        impact = -vn;
        if (contact) {
          contact.x = c.x - nx * radius;
          contact.z = c.z - nz * radius;
        }
      }
    }
  }
  return impact;
}

/** Someone on foot for `collidePedVehicle`: where they are and (optionally) how they're moving. */
export interface PedBody {
  x: number;
  z: number;
  vx?: number;
  vz?: number;
}

/** The original's `PED_RADIUS`, m. */
export const PED_RADIUS = 0.35;

/**
 * 1:1 original `collidePedVehicle` (`systems/physics.ts`): people can't walk through cars. Pushes `p` out of every
 * circle of the vehicle's body (the car isn't affected: it's far heavier) and takes the part of their velocity into
 * it away. Returns how deep they were (0: not touching); `normal`, if given, gets the last push's direction (from
 * the car toward them). `radius` defaults to the original's PED_RADIUS.
 */
export function collidePedVehicle(p: PedBody, v: Pick<VehicleState, 'x' | 'z' | 'heading' | 'body'>, radius = PED_RADIUS, normal?: Point): number {
  const body = bodyOf(v);
  const reach = body.reach + radius;
  if (Math.abs(p.x - v.x) > reach || Math.abs(p.z - v.z) > reach) return 0;
  const fx = Math.sin(v.heading);
  const fz = Math.cos(v.heading);
  let depth = 0;
  for (let i = 0; i < body.offsets.length; i++) {
    let dx = p.x - (v.x + fx * body.offsets[i]);
    let dz = p.z - (v.z + fz * body.offsets[i]);
    const d = len2(dx, dz);
    const overlap = body.radius + radius - d;
    if (overlap <= 0) continue;
    if (d > 1e-6) {
      dx /= d;
      dz /= d;
    } else {
      dx = 1;
      dz = 0;
    }
    p.x += dx * overlap;
    p.z += dz * overlap;
    if (p.vx !== undefined && p.vz !== undefined) {
      const vn = p.vx * dx + p.vz * dz;
      if (vn < 0) {
        p.vx -= vn * dx;
        p.vz -= vn * dz;
      }
    }
    if (normal) {
      normal.x = dx;
      normal.z = dz;
    }
    depth = Math.max(depth, overlap);
  }
  return depth;
}

/** Cheap reject for collideVehicles: false if the two bodies can't be touching. */
export function bodiesMayTouch(a: VehicleState, b: VehicleState): boolean {
  const reach = bodyOf(a).reach + bodyOf(b).reach;
  if (Math.abs(a.x - b.x) > reach || Math.abs(a.z - b.z) > reach) return false;
  // Heights over the ground: a car on a deck (floor) is over the ones under it.
  return Math.abs(a.y + (a.floor ?? 0) - b.y - (b.floor ?? 0)) <= CLEARANCE;
}

/**
 * Separate two overlapping cars and exchange momentum, the heavier car (`massA`, `massB`: relative
 * masses) moving less. If `contact` is given and they hit, it receives where they touched, the normal
 * and each car's share of the closing speed. Cars more than CLEARANCE apart in height don't touch.
 */
export function collideVehicles(a: VehicleState, b: VehicleState, contact?: Point | CarContact, massA = 1, massB = 1): number {
  if (!bodiesMayTouch(a, b)) return 0;
  const bodyA = bodyOf(a);
  const bodyB = bodyOf(b);

  let impact = 0;
  const touch = bodyA.radius + bodyB.radius;
  const ca = carCircles(a, scratchA);
  const cb = carCircles(b, scratchB);
  const ia = 1 / massA;
  const ib = 1 / massB;
  const shareA = ia / (ia + ib);
  const shareB = 1 - shareA;
  for (const p of ca) {
    for (const q of cb) {
      let dx = p.x - q.x;
      let dz = p.z - q.z;
      const d = len2(dx, dz);
      const overlap = touch - d;
      if (overlap <= 0) continue;
      if (d > 1e-6) {
        dx /= d;
        dz /= d;
      } else {
        dx = 1;
        dz = 0;
      }
      // Separate (the lighter car gives way more), then exchange momentum along the normal.
      a.x += dx * overlap * shareA;
      a.z += dz * overlap * shareA;
      b.x -= dx * overlap * shareB;
      b.z -= dz * overlap * shareB;
      const closingA = -(a.vx * dx + a.vz * dz);
      const closingB = b.vx * dx + b.vz * dz;
      const vrel = -(closingA + closingB);
      const cx = (p.x + q.x) / 2;
      const cz = (p.z + q.z) / 2;
      let spinA = 0;
      let spinB = 0;
      if (vrel < 0) {
        const j = (-(1 + CAR_RESTITUTION) * vrel) / (ia + ib);
        a.vx += j * ia * dx;
        a.vz += j * ia * dz;
        b.vx -= j * ib * dx;
        b.vz -= j * ib * dz;
        // Contact friction steadies a car that's gripping; one already knocked loose keeps its spin.
        if (a.spin === 0) a.yawRate *= 0.7;
        if (b.spin === 0) b.yawRate *= 0.7;
        spinA = twist(a, bodyA, cx, cz, j * ia * dx, j * ia * dz);
        spinB = twist(b, bodyB, cx, cz, -j * ib * dx, -j * ib * dz);
        impact = Math.max(impact, -vrel);
      }
      if (contact) {
        contact.x = cx;
        contact.z = cz;
        if ('nx' in contact) {
          contact.nx = dx;
          contact.nz = dz;
          contact.closingA = closingA;
          contact.closingB = closingB;
          contact.spinA = spinA;
          contact.spinB = spinB;
        }
      }
      return impact; // one contact pair per step is enough to separate
    }
  }
  return impact;
}

/**
 * 6.6.1: `collideVehicles`, then up to `passes` more separations while the bodies still overlap. The original (and
 * `collideVehicles`) parts one pair of circles a step, which leaves two long bodies (a bus and a fire truck, five
 * circles each) visibly inside each other for several steps after a deep hit; the extra passes only push apart (the
 * bodies are already separating, so they exchange no more momentum). Returns the first pass's impact.
 */
export function collideVehiclesFully(a: VehicleState, b: VehicleState, contact?: Point | CarContact, massA = 1, massB = 1, passes = 3): number {
  if (!bodiesMayTouch(a, b)) return 0;
  const impact = collideVehicles(a, b, contact, massA, massB);
  for (let i = 0; i < passes; i++) {
    const x = a.x;
    const z = a.z;
    collideVehicles(a, b, undefined, massA, massB);
    if (x === a.x && z === a.z) break;
  }
  return impact;
}

/**
 * Turn car `s` for a velocity change (dvx, dvz) it took at (cx, cz): the moment of the shove about its
 * middle (a rod as long as its body), and a sideways shove on its rear quarter knocks the tyres loose.
 * Returns the spin it was given (0 if none).
 */
function twist(s: VehicleState, body: CarBody, cx: number, cz: number, dvx: number, dvz: number): number {
  const rx = cx - s.x;
  const rz = cz - s.z;
  // A +yaw step moves a point at r along (r.z, -r.x) (the nose swings left).
  const k2 = (body.reach * body.reach) / 3;
  const kick = (TWIST * (dvx * rz - dvz * rx)) / k2;
  s.yawRate = Math.max(-MAX_TWIST, Math.min(MAX_TWIST, s.yawRate + kick));
  const fx = Math.sin(s.heading);
  const fz = Math.cos(s.heading);
  if (rx * fx + rz * fz > -REAR_SHARE * body.reach) return 0;
  const side = Math.abs(dvx * fz - dvz * fx);
  if (side < SPIN_MIN_DV || side < SIDE_SHARE * len2(dvx, dvz)) return 0;
  const rolling = (s.vx * fx + s.vz * fz - SPIN_MIN_SPEED) / (SPIN_FULL_SPEED - SPIN_MIN_SPEED);
  if (rolling <= 0) return 0;
  // A PIT is a push held on the quarter, not one tap: each shove adds to the spin.
  s.spin = Math.max(s.spin, Math.min(1, s.spin + side / SPIN_FULL_DV, rolling));
  return s.spin;
}

// --- PIT credit (`curbside/src/systems/pit.ts`) ---------------------------------------------------

/** The hit knocked the victim at least this loose (VehicleState.spin)... */
export const PIT_MIN_SPIN = 0.5;
/** ...while it was rolling forward at least this fast, m/s (a parked car shunted round is a SMASH, not a PIT)... */
export const PIT_MIN_SPEED = 8;
/** ...and the player's own car this fast, m/s... */
export const PIT_MIN_OWN_SPEED = 8;
/** ...and it turned at least this far (rad, ~70°) while spun out. */
export const PIT_TURN = 1.2;
/** One PIT per car this often, s. */
export const PIT_REPEAT = 4;
/** Extra points for spinning out a police car. */
export const PIT_COP_BONUS = 250;
/** At most this many spins watched at once (a pile-up's extra ones go unpaid). */
const MAX_WATCHED = 4;

/** What PitCredit needs of a car: where it points and how loose its tyres are. */
export interface Spinnable {
  heading: number;
  spin: number;
}

interface Watch<T> {
  car: T;
  turned: number;
  last: number;
}

/**
 * PIT credit: the player's car shoved another car's rear quarter hard enough to knock its tyres loose,
 * at speed, and the car then really slewed round (PIT_TURN off the way it was pointing) before its
 * tyres bit again. Pays once a car per PIT_REPEAT s.
 */
export class PitCredit<T extends object> {
  private readonly paid = new WeakMap<T, number>();
  private readonly watching: Watch<T>[] = [];

  /** A hit by the player's car knocked `victim` loose by `spin`: start watching it if it's a PIT in the making. */
  hit(victim: T, sim: Spinnable, spin: number, victimSpeed: number, ownSpeed: number, time: number): void {
    if (spin < PIT_MIN_SPIN || victimSpeed < PIT_MIN_SPEED || ownSpeed < PIT_MIN_OWN_SPEED) return;
    if (time - (this.paid.get(victim) ?? -Infinity) < PIT_REPEAT) return;
    if (this.watching.length >= MAX_WATCHED) return;
    for (const w of this.watching) if (w.car === victim) return;
    this.watching.push({ car: victim, turned: 0, last: sim.heading });
  }

  /** Once a step: the cars that have now spun round far enough (each paid once, written to `out`). */
  step(simOf: (car: T) => Spinnable, time: number, out: T[]): T[] {
    out.length = 0;
    for (let i = this.watching.length - 1; i >= 0; i--) {
      const w = this.watching[i];
      const s = simOf(w.car);
      w.turned += wrapAngle(s.heading - w.last);
      w.last = s.heading;
      if (Math.abs(w.turned) >= PIT_TURN) {
        this.paid.set(w.car, time);
        out.push(w.car);
      } else if (s.spin > 0) continue;
      this.watching.splice(i, 1);
    }
    return out;
  }

  /** How many spins are being watched. */
  get watchedCount(): number {
    return this.watching.length;
  }
}
