/**
 * Fresnel Engine — `stinger` (`src/physics/stinger.ts`): 1:1 port of Original Curbside's stinger
 * (`curbside/src/systems/stinger.ts`), the folding spike strip thrown like a grenade on foot or dropped out of the
 * back of a car. Pure logic, no three.js.
 *
 * - **Laying it:** on a straight road it squares itself across the road and stays on the tarmac (`STINGER_LENGTH`
 *   covers one carriageway); in a junction or off the road it lies square to the way it was thrown or driven.
 *   `MAX_STINGERS` down at once (the oldest is pulled up), each for `STINGER_LIFE` s or `STINGER_BITES` cars.
 * - **Crossing it:** a car whose wheels pass over the strip on the ground (one in the air over it is spared) gets its
 *   tyres burst for good: a slew (a yaw kick and the rear let loose, harder the faster it was going), then life on
 *   the rims (`stepVehicle`'s `tyres`, `FLAT_*`: half the top speed, less grip and brakes, a pull to one side).
 *   Traffic brakes hard and sits `STUNG_STALL` s; police in a chase limp on.
 */
import { len2, type CarBody, type Tyres, type VehicleState } from './arcadeVehicle';

/** The original's road width (kerb to kerb), m: a strip covers one carriageway of it. */
export const STINGER_ROAD_WIDTH = 16;
/** The strip's length, m: one carriageway of a road. */
export const STINGER_LENGTH = STINGER_ROAD_WIDTH / 2;
/** How close (m) to the strip's line a wheel has to come: the spikes' width and a tyre's. */
export const STINGER_REACH = 0.35;
/** It stays down this long, s, or until this many cars have run over it (chewed up). */
export const STINGER_LIFE = 40;
export const STINGER_BITES = 6;
/** Most strips down at once. */
export const MAX_STINGERS = 3;
/** It unrolls this fast after landing, s (the look; it bites from the first moment). */
export const STINGER_UNROLL = 0.3;
/** Dropped out of a car, it lands this far behind the back bumper, m. */
export const DROP_BEHIND = 1.2;
/** At this speed and up (m/s) a burst is the full slew: this yaw kick (rad/s) and the rear this loose (0..1). */
export const SLEW_SPEED = 20;
export const SLEW_YAW = 1.4;
export const SLEW_SLIDE = 0.85;
/** How hard the flats pull: between these (either way). */
export const PULL: readonly [number, number] = [0.45, 1];
/** Traffic that runs over it brakes and sits this long, s, then carries on on its rims. */
export const STUNG_STALL: readonly [number, number] = [1.5, 3];
/** Burst tyres shed streaks of shredded rubber this long, s, then the rims grind (original `fxDriving` `RIM_*`). */
export const RIM_STREAK = 3;
/** The shredded rubber's mark strength, and rim sparks per second above RIM_SPARK_SPEED m/s. */
export const RIM_MARK = 0.4;
export const RIM_SPARKS = 3;
export const RIM_SPARK_SPEED = 6;

export interface Stinger {
  alive: boolean;
  /** Its middle, m. */
  x: number;
  z: number;
  /** Unit vector along the strip. */
  ax: number;
  az: number;
  /** Seconds since it landed. */
  age: number;
  /** Cars it has burst. */
  bites: number;
  byPlayer: boolean;
}

/** Where and which way a strip lies (stingerAcross writes it). */
export interface StingerPlace {
  x: number;
  z: number;
  ax: number;
  az: number;
}

/** The road nearest a point (the original `RoadHit`; `physics`' `SurfaceRoadHit` fits). */
export interface StingerRoadHit {
  edge: number;
  s: number;
  lateral: number;
  dist: number;
  node: number;
}

/** A road's pose `s` m along it (the original `Pose`: point and unit tangent). */
export interface StingerPose {
  x: number;
  z: number;
  tx: number;
  tz: number;
}

/** What laying a strip reads of the roads (the original `RoadGraph`; `SurfaceRoads` fits). */
export interface StingerRoads {
  readonly edges: ArrayLike<{ readonly width: number }>;
  nearest(x: number, z: number, maxDist: number, out: StingerRoadHit): StingerRoadHit | null;
  centre(edge: number, s: number, out: StingerPose): StingerPose;
}

const HIT: StingerRoadHit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };
const POSE: StingerPose = { x: 0, z: 0, tx: 0, tz: 1 };

/**
 * Where a strip landing at (x, z), thrown or driven along (dirX, dirZ), lies: square across the road it lands on,
 * kept on its tarmac; in a junction or off the road (or with no roads), square to (dirX, dirZ). Writes into `out`.
 */
export function stingerAcross(x: number, z: number, dirX: number, dirZ: number, out: StingerPlace, g: StingerRoads | null): StingerPlace {
  const hit = g ? g.nearest(x, z, 12, HIT) : null;
  const E = hit && hit.node < 0 ? g!.edges[hit.edge] : null;
  if (hit && E && Math.abs(hit.lateral) < E.width / 2) {
    const p = g!.centre(hit.edge, hit.s, POSE);
    // Across the road (its normal), the middle no nearer a kerb than half a strip.
    const span = Math.max(0, (E.width - STINGER_LENGTH) / 2);
    const off = Math.max(-span, Math.min(span, hit.lateral));
    out.ax = -p.tz;
    out.az = p.tx;
    out.x = p.x + out.ax * off;
    out.z = p.z + out.az * off;
    return out;
  }
  const d = len2(dirX, dirZ);
  out.x = x;
  out.z = z;
  out.ax = d > 1e-6 ? -dirZ / d : 1;
  out.az = d > 1e-6 ? dirX / d : 0;
  return out;
}

/**
 * Are the wheels of a car at `s` with footprint `body` over the strip? The line between its axles (the body's first
 * and last circles) has to cross the strip's line within STINGER_REACH, inside the strip's ends (plus the track).
 * Not while it's in the air.
 */
export function stingerTouches(st: Stinger, s: VehicleState, body: CarBody): boolean {
  if (s.y > 0.3) return false;
  const lim = STINGER_LENGTH / 2 + body.reach;
  if (Math.abs(s.x - st.x) > lim || Math.abs(s.z - st.z) > lim) return false;
  const fx = Math.sin(s.heading);
  const fz = Math.cos(s.heading);
  const offs = body.offsets;
  const front = offs[offs.length - 1];
  const rear = offs[0];
  // Each axle in the strip's frame: u along it, w across it.
  const rx = s.x - st.x;
  const rz = s.z - st.z;
  const uf = (rx + fx * front) * st.ax + (rz + fz * front) * st.az;
  const wf = -(rx + fx * front) * st.az + (rz + fz * front) * st.ax;
  const ur = (rx + fx * rear) * st.ax + (rz + fz * rear) * st.az;
  const wr = -(rx + fx * rear) * st.az + (rz + fz * rear) * st.ax;
  if (Math.min(wf, wr) > STINGER_REACH || Math.max(wf, wr) < -STINGER_REACH) return false;
  // Where along the strip the car crosses it (lying along it: its middle).
  const t = Math.abs(wf - wr) > 1e-3 ? Math.max(0, Math.min(1, wf / (wf - wr))) : 0.5;
  const u = uf + (ur - uf) * t;
  return Math.abs(u) <= STINGER_LENGTH / 2 + body.halfWidth * 0.8;
}

/**
 * Burst a car's tyres: they go flat (`tyres`, its damage state) with a pull one way, and it slews, a yaw kick and
 * the rear let loose, as hard as it was going fast.
 */
export function burstTyres(s: VehicleState, tyres: Tyres, rand: () => number): void {
  tyres.flat = 1;
  tyres.pull = (rand() < 0.5 ? -1 : 1) * (PULL[0] + rand() * (PULL[1] - PULL[0]));
  const k = Math.min(1, len2(s.vx, s.vz) / SLEW_SPEED);
  s.yawRate += tyres.pull * SLEW_YAW * k;
  s.slide = Math.max(s.slide, SLEW_SLIDE * k);
}

/** How long a driver who's just run over one stamps on the brake and sits, s (original `stungDriver`). */
export function stungStall(rand: () => number): number {
  return STUNG_STALL[0] + rand() * (STUNG_STALL[1] - STUNG_STALL[0]);
}

/** The strips down on the road, in a fixed pool. */
export class Stingers {
  readonly list: Stinger[] = [];

  constructor() {
    for (let i = 0; i < MAX_STINGERS; i++) this.list.push({ alive: false, x: 0, z: 0, ax: 1, az: 0, age: 0, bites: 0, byPlayer: false });
  }

  /** Lay one where `at` says (the oldest is pulled up if they're all down). */
  lay(at: StingerPlace, byPlayer: boolean): Stinger {
    let st = this.list[0];
    for (const q of this.list) {
      if (!q.alive) {
        st = q;
        break;
      }
      if (q.age > st.age) st = q;
    }
    st.alive = true;
    st.x = at.x;
    st.z = at.z;
    st.ax = at.ax;
    st.az = at.az;
    st.age = 0;
    st.bites = 0;
    st.byPlayer = byPlayer;
    return st;
  }

  /** It burst a car's tyres: one bite nearer chewed up. */
  bite(st: Stinger): void {
    if (++st.bites >= STINGER_BITES) st.alive = false;
  }

  /** Any strip down? */
  get active(): boolean {
    for (const st of this.list) if (st.alive) return true;
    return false;
  }

  step(dt: number): void {
    for (const st of this.list) {
      if (!st.alive) continue;
      if ((st.age += dt) >= STINGER_LIFE) st.alive = false;
    }
  }

  /** The first live strip a car at `s` (footprint `body`) is crossing, or null. */
  touching(s: VehicleState, body: CarBody): Stinger | null {
    for (let j = 0; j < this.list.length; j++) {
      const st = this.list[j];
      if (st.alive && stingerTouches(st, s, body)) return st;
    }
    return null;
  }

  clear(): void {
    for (const st of this.list) st.alive = false;
  }
}

/** A car's burst-tyre look (original `fxDriving` `rec.rim`): -1 until they burst, then RIM_STREAK s counting down. */
export interface RimState {
  rim: number;
}

/**
 * One frame of burst tyres' look (original `fxDriving`): RIM_STREAK s of shredded-rubber streaks (while faster than
 * 3 m/s), then the rims grind. Returns 'streak' (lay a RIM_MARK-strong rubber mark), 'grind' (rims on the road:
 * sparks at RIM_SPARKS per second above RIM_SPARK_SPEED) or 'none' (tyres whole).
 */
export function stepRim(st: RimState, flat: number, speed: number, dt: number): 'none' | 'streak' | 'grind' {
  if (flat <= 0) {
    st.rim = -1;
    return 'none';
  }
  if (st.rim < 0) st.rim = RIM_STREAK;
  const streak = st.rim > 0 && speed > 3;
  if (st.rim > 0) st.rim = Math.max(0, st.rim - dt);
  return streak ? 'streak' : 'grind';
}
