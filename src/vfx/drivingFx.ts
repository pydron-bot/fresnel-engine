/**
 * Driving effects' decision logic (1:1 original Curbside `render/fxDriving.ts`): how hard a car's rear tyres skid,
 * the drift smoke's colour as a drift's points pile up (pale grey → gold past 150 → hot pink past 600), the stitched
 * tyre ribbon each rear wheel lays (`SkidTrail`: a new segment every 0.4 m continuing exactly from the last one's
 * edges, a fresh ribbon after a > 5 m jump), the dust colours of loose ground, and the emission rates of tyre smoke,
 * dust, wet-road spray, rim sparks and speed streaks. Pure (no three.js); a game owns the per-car records and feeds
 * the ribbons to {@link GroundRibbons} and the puffs to its particles.
 */
import { RIBBON, type RibbonKind, type RibbonSink } from './groundRibbons';

/** Skid ribbon width, m. */
export const TYRE_WIDTH = 0.3;
/** Skid marks fade out over this long, s. */
export const SKID_LIFE = 22;
/** A ribbon segment is laid every this far, m. */
export const SKID_SEGMENT = 0.4;
/** A wheel moving further than this between frames teleported (or was thrown by a blast): a new ribbon, m. */
export const SKID_BREAK = 5;
/** Effects only run for cars this close to the action, m. */
export const FX_RANGE = 110;
/** Most burning cars that get a fire glow in one frame. */
export const MAX_FIRE_GLOWS = 12;
/** Burst tyres: shredded-rubber streaks this dark (a skid amount). */
export const RIM_MARK = 0.4;
/** Dust particles a car throws up per second on dry loose ground, at most... */
export const DUST_PER_CAR = 16;
/** ...and all the cars together, per frame (a convoy on a gravel road stays a plume, not a fog). */
export const DUST_PER_FRAME = 4;
/** Dry enough to raise dust below this wetness (and not raining or snowing harder than this). */
export const DUST_DRY = 0.3;
/** Wet enough to throw spray off the tyres above this wetness, over 6 m/s. */
export const SPRAY_WET = 0.15;

/** What makes a skid. */
export interface SkidInput {
  /** Sideways slip speed, m/s (absolute). */
  slip: number;
  /** Ground speed, m/s. */
  speed: number;
  /** Forward speed, m/s (negative reversing). */
  forward: number;
  /** Smoothed acceleration along the car, m/s² (negative = braking). */
  accel: number;
  /** Handbrake held (player only). */
  handbrake: boolean;
  /** Throttle -1..1 (player only; 0 for AI). */
  throttle: number;
}

/**
 * How hard the rear tyres are skidding, 0..1: sliding sideways past ~3 m/s, the handbrake at speed, braking harder
 * than ~15 m/s², a launch with the throttle floored (wheelspin), or a burnout (handbrake and throttle at a standstill).
 */
export function skidAmount(s: SkidInput): number {
  let a = 0;
  if (s.speed > 3) a = Math.max(a, (s.slip - 2.8) / 7);
  if (s.handbrake && s.speed > 4.5) a = Math.max(a, 0.55 + Math.min(0.45, s.slip / 12));
  if (s.speed > 5 && s.accel < -15) a = Math.max(a, (-s.accel - 15) / 12);
  if (s.throttle > 0.75 && s.forward > -0.5 && s.forward < 7 && s.accel > 9) a = Math.max(a, 0.5);
  if (s.handbrake && s.throttle > 0.5 && s.speed < 3) a = Math.max(a, 0.9);
  return a < 0 ? 0 : a > 1 ? 1 : a;
}

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** Tyre-smoke colour for a drift worth `points`: pale grey, warming to gold past ~150, then hot pink past ~600 (linear). */
export function driftTint(points: number, out: Rgb): Rgb {
  const grey = 0.78;
  if (points < 150) {
    out.r = out.g = out.b = grey;
    return out;
  }
  if (points < 600) {
    const k = Math.min(1, (points - 150) / 300);
    out.r = grey + (1.0 - grey) * k;
    out.g = grey + (0.74 - grey) * k;
    out.b = grey + (0.36 - grey) * k;
    return out;
  }
  const k = Math.min(1, (points - 600) / 500);
  out.r = 1.0;
  out.g = 0.74 + (0.38 - 0.74) * k;
  out.b = 0.36 + (0.78 - 0.36) * k;
  return out;
}

/** Loose-ground surfaces (`SURFACE` of `world/looseGround.ts`): gravel 1, dirt 2, forest floor 3, meadow 4. */
const GRAVEL_DUST = [0.56, 0.52, 0.44] as const;
const DIRT_DUST = [0.5, 0.39, 0.26] as const;
const FOREST_DUST = [0.36, 0.28, 0.2] as const;
const MEADOW_DUST = [0.46, 0.42, 0.3] as const;
/** Dust off a park lawn (dry grass and soil). */
export const LAWN_DUST: readonly [number, number, number] = [0.47, 0.39, 0.27];
/** Spray off a wet road. */
export const SPRAY_TINT: readonly [number, number, number] = [0.62, 0.67, 0.74];

/** Dust off gravel (grey-tan), dirt (brown), the forest floor (dark earth) or a meadow (dry grass and soil). */
export function dustTint(surface: number, out: Rgb): Rgb {
  const c = surface === 1 ? GRAVEL_DUST : surface === 2 ? DIRT_DUST : surface === 3 ? FOREST_DUST : MEADOW_DUST;
  out.r = c[0];
  out.g = c[1];
  out.b = c[2];
  return out;
}

/** Tyre smoke per second from one car skidding `amount` (> 0.3), its drift `heat` 0..1 (player only), before the fx scale. */
export function tyreSmokeRate(amount: number, heat: number): number {
  return 10 + 22 * amount + 14 * heat;
}

/** Wet-road spray per second off a car at `speed` m/s on a road `wetness` wet (0 under {@link SPRAY_WET} or 6 m/s). */
export function sprayRate(speed: number, wetness: number): number {
  return wetness > SPRAY_WET && speed > 6 ? Math.min(26, (speed - 6) * 1.1) * wetness : 0;
}

/** Dust per second off dry loose ground at `speed` m/s (over 4 m/s), at most {@link DUST_PER_CAR}. */
export function dustRate(speed: number): number {
  return speed > 4 ? Math.min(DUST_PER_CAR, speed * 0.8) : 0;
}

/** Dust per second off a park lawn at `speed` m/s (over 4 m/s). */
export function lawnDustRate(speed: number): number {
  return speed > 4 ? Math.min(30, speed * 1.2) : 0;
}

/** Wind streaks per second beside the player's car: from 62% of its top speed, full at 100% (× max(0.5, fx scale)). */
export function streakRate(speed: number, topSpeed: number): number {
  const over = (speed / topSpeed - 0.62) / 0.38;
  return over <= 0 ? 0 : 55 * Math.min(1, over);
}

/** One rear wheel's ribbon: continues from where the last segment ended so joints don't overlap. */
export class SkidTrail {
  private active = false;
  private hasEdges = false;
  private lx = 0;
  private lz = 0;
  private ax = 0;
  private az = 0;
  private bx = 0;
  private bz = 0;
  private along = 0;

  /** Feed the wheel's position and skid amount (≤ 0.02 ends the ribbon); `kind`: rubber, or a rut on loose ground. */
  step(x: number, z: number, amount: number, sink: RibbonSink, kind: RibbonKind = RIBBON.skid): void {
    if (amount <= 0.02) {
      this.active = false;
      return;
    }
    if (!this.active) {
      this.active = true;
      this.hasEdges = false;
      this.lx = x;
      this.lz = z;
      return;
    }
    const dx = x - this.lx;
    const dz = z - this.lz;
    const d = Math.sqrt(dx * dx + dz * dz);
    if (d < SKID_SEGMENT) return;
    if (d > SKID_BREAK) {
      this.active = false;
      return;
    }
    const px = (-dz / d) * TYRE_WIDTH * 0.5;
    const pz = (dx / d) * TYRE_WIDTH * 0.5;
    if (!this.hasEdges) {
      this.ax = this.lx + px;
      this.az = this.lz + pz;
      this.bx = this.lx - px;
      this.bz = this.lz - pz;
      this.hasEdges = true;
    }
    const cx = x - px;
    const cz = z - pz;
    const ex = x + px;
    const ez = z + pz;
    sink.segment(this.ax, this.az, this.bx, this.bz, cx, cz, ex, ez, this.along, this.along + d, 0.25 + amount * 0.55, SKID_LIFE, kind);
    this.ax = ex;
    this.az = ez;
    this.bx = cx;
    this.bz = cz;
    this.lx = x;
    this.lz = z;
    this.along += d;
  }

  reset(): void {
    this.active = false;
  }
}

/**
 * A crash scrape on the road at (x, z) of `impact` m/s (over 4): a pale scratch at a random angle `angle` (0..π),
 * 0.6 + min(2.2, 0.08·impact) m each way, 0.12 m wide, opacity 0.55 for 14 s.
 */
export function crashScuff(sink: RibbonSink, x: number, z: number, impact: number, angle: number): void {
  if (impact <= 4) return;
  const len = 0.6 + Math.min(2.2, impact * 0.08);
  const dx = Math.cos(angle) * len;
  const dz = Math.sin(angle) * len;
  const px = -Math.sin(angle) * 0.06;
  const pz = Math.cos(angle) * 0.06;
  sink.segment(x - dx + px, z - dz + pz, x - dx - px, z - dz - pz, x + dx - px, z + dz - pz, x + dx + px, z + dz + pz, 0, len * 2, 0.55, 14, RIBBON.scuff);
}

/** Drift points per (m/s of slip × s) (the original `systems/score.ts` `DRIFT_RATE`). */
export const DRIFT_RATE = 12;
/** A drift ends this long after the slide stops, s. */
export const DRIFT_GRACE = 0.35;

/**
 * The points of the drift in progress (the original `Score.drift`'s counter, without the banking): slip past 3.5 m/s
 * at over 8 m/s piles up `slip × 12` a second; 0.35 s out of the slide it ends. Colours the drift smoke
 * ({@link driftTint}).
 */
export class DriftMeter {
  points = 0;
  private idle = 0;

  step(slip: number, speed: number, dt: number): void {
    if (slip > 3.5 && speed > 8) {
      this.points += slip * DRIFT_RATE * dt;
      this.idle = 0;
      return;
    }
    if (this.points <= 0) return;
    this.idle += dt;
    if (this.idle >= DRIFT_GRACE) this.points = 0;
  }

  reset(): void {
    this.points = 0;
    this.idle = 0;
  }
}
