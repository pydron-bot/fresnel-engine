/**
 * Fresnel Engine — `stunts` (`src/physics/stunts.ts`): 1:1 port of Original Curbside's stunt scoring
 * (`curbside/src/systems/stunts.ts`), hard-landing damage (`systems/damage.ts` `landingDamage`) and near-miss
 * detection (`main.ts`'s near-miss loop). Pure logic.
 *
 * `StuntTracker`: from take-off to landing it times the airtime, measures the distance flown and adds up the
 * spin, then scores the jump. Short hops (under `MIN_AIRTIME`) don't count.
 */
import { len2, wrapAngle, type VehicleState } from './arcadeVehicle';

/** Jumps shorter than this (s in the air) aren't stunts. */
export const MIN_AIRTIME = 0.45;
/** Points per second in the air, per metre flown, per half-turn of spin. */
export const STUNT_PER_SECOND = 1000;
export const STUNT_PER_METRE = 20;
export const STUNT_PER_HALF_TURN = 500;
/** Ratings by points: GREAT STUNT from this many, INSANE STUNT from this many. */
export const STUNT_GREAT = 2000;
export const STUNT_INSANE = 3500;

export interface StuntResult {
  airtime: number;
  /** Ground distance from take-off to landing, m. */
  distance: number;
  /** Total rotation in the air, degrees (absolute). */
  spin: number;
  /** Highest point, m. */
  height: number;
  points: number;
  /** "STUNT", "GREAT STUNT", "INSANE STUNT", with "360" / "180" for spins. */
  label: string;
}

/** Points for a jump. */
export function stuntPoints(airtime: number, distance: number, spinDeg: number): number {
  const halfTurns = Math.floor((Math.abs(spinDeg) + 30) / 180);
  return Math.round(airtime * STUNT_PER_SECOND + distance * STUNT_PER_METRE + halfTurns * STUNT_PER_HALF_TURN);
}

/** The feed label for a jump worth `points` with `spinDeg` of spin. */
export function stuntLabel(points: number, spinDeg: number): string {
  const rating = points >= STUNT_INSANE ? 'INSANE STUNT' : points >= STUNT_GREAT ? 'GREAT STUNT' : 'STUNT';
  const turns = Math.floor((Math.abs(spinDeg) + 30) / 180);
  return turns >= 2 ? `${turns * 180} ${rating}` : turns === 1 ? `180 ${rating}` : rating;
}

export class StuntTracker {
  private flying = false;
  private airtime = 0;
  private spin = 0;
  private height = 0;
  private lastHeading = 0;
  private x0 = 0;
  private z0 = 0;
  private readonly result: StuntResult = { airtime: 0, distance: 0, spin: 0, height: 0, points: 0, label: '' };

  /** In the air right now (since a take-off this tracker saw). */
  get airborne(): boolean {
    return this.flying;
  }

  /**
   * One sim step for the player's car (after it moved). Returns the stunt on the step it lands (a reused
   * object), else null.
   */
  step(s: VehicleState, dt: number): StuntResult | null {
    if (s.airborne) {
      if (!this.flying) {
        this.flying = true;
        this.airtime = 0;
        this.spin = 0;
        this.height = s.y;
        this.x0 = s.x;
        this.z0 = s.z;
        this.lastHeading = s.heading;
      }
      this.airtime += dt;
      this.spin += wrapAngle(s.heading - this.lastHeading);
      this.lastHeading = s.heading;
      this.height = Math.max(this.height, s.y);
      return null;
    }
    if (!this.flying) return null;
    this.flying = false;
    if (this.airtime < MIN_AIRTIME) return null;
    const r = this.result;
    r.airtime = this.airtime;
    r.distance = len2(s.x - this.x0, s.z - this.z0);
    r.spin = Math.abs(this.spin) * (180 / Math.PI);
    r.height = this.height;
    r.points = stuntPoints(r.airtime, r.distance, r.spin);
    r.label = stuntLabel(r.points, r.spin);
    return r;
  }

  /** Forget a jump in progress (got out mid-air, the car blew up, a fresh run). */
  cancel(): void {
    this.flying = false;
  }
}

/** Landings harder than this (m/s down) hurt the car, `LANDING_PER_MS` health per m/s over it. */
export const LANDING_THRESHOLD = 10;
export const LANDING_PER_MS = 3;

/** Damage from landing a jump with vertical speed `vy` (m/s, positive: `stepVehicle`'s return value). */
export function landingDamage(vy: number): number {
  return Math.max(0, vy - LANDING_THRESHOLD) * LANDING_PER_MS;
}

/** A near miss: the player's car this close to another (m) but not touching (`NEAR_MISS_MIN_GAP`)... */
export const NEAR_MISS_DIST = 3.4;
export const NEAR_MISS_MIN_GAP = 2.05;
/** ...driving faster than this, passing it at least this fast (m/s)... */
export const NEAR_MISS_SPEED = 10;
/** ...and not the same car again within this long, s. */
export const NEAR_MISS_REPEAT = 2.5;

type Moving = Pick<VehicleState, 'x' | 'z' | 'vx' | 'vz'>;

/**
 * Near misses for the player's car (the original's main-loop check): each other car counts at most once per
 * `NEAR_MISS_REPEAT` s. Call `fast(car)` once a step (false: skip the other cars), then `check` per other car.
 */
export class NearMissTracker<K extends object> {
  private readonly at = new WeakMap<K, number>();

  /** Is the player's car going fast enough for near misses at all? */
  fast(car: Moving): boolean {
    return len2(car.vx, car.vz) > NEAR_MISS_SPEED;
  }

  /** Did `car` just near-miss `other` (keyed by `key`) at sim time `now`? Records it if so. */
  check(car: Moving, key: K, other: Moving, now: number): boolean {
    const dx = other.x - car.x;
    const dz = other.z - car.z;
    const d2 = dx * dx + dz * dz;
    if (d2 > NEAR_MISS_DIST * NEAR_MISS_DIST || d2 < NEAR_MISS_MIN_GAP * NEAR_MISS_MIN_GAP) return false;
    if (len2(other.vx - car.vx, other.vz - car.vz) < NEAR_MISS_SPEED) return false;
    if (now - (this.at.get(key) ?? -99) < NEAR_MISS_REPEAT) return false;
    this.at.set(key, now);
    return true;
  }
}
