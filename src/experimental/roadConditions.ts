import { rainFill, rainShadow, rainSun } from '../world/weatherCycle';
import { limitGrip } from './motion';
import type { WeatherState } from './timeline';

/** Lighting and optional arcade ground adapter sampled at the same fixed tick. */
export function roadConditions({ rain, wetness, tick }: WeatherState, wetGrip = 1) {
  if (![rain, wetness, wetGrip].every((v) => Number.isFinite(v) && v >= 0 && v <= 1))
    throw RangeError('Invalid road conditions');
  return {
    tick,
    sun: rainSun(rain),
    fill: rainFill(rain),
    shadow: rainShadow(rain),
    ground: { grip: 1 - (1 - wetGrip) * wetness, top: 1 },
  };
}

/** Contact patch velocities in m/s in the wheel frame. Positive tread speed drives forward. */
export function slipForces(forward: number, lateral: number, tread: number, normal: number, mu: number) {
  if (![forward, lateral, tread, normal, mu].every(Number.isFinite)) throw RangeError('Invalid contact');
  const speed = Math.max(1, Math.abs(forward), Math.abs(tread));
  const slip = (tread - forward) / speed;
  const angle = Math.atan2(lateral, Math.max(1, Math.abs(forward)));
  return limitGrip(normal * 8 * slip, -normal * 6 * angle, normal, mu);
}

/** Geometry and mass properties for optional 4-wheel static + dynamic load transfer. */
export interface WheelLayout {
  /** Total vehicle mass, kg. */
  mass: number;
  /** Wheelbase (front axle to rear axle), m. */
  wheelbase: number;
  /** Track width (left wheel to right wheel), m. */
  track: number;
  /** Center-of-gravity height above ground, m. */
  cgHeight: number;
  /** Fraction of static weight on the front axle, in (0, 1). Default 0.52. */
  frontBias?: number;
  /** Fraction of lateral roll transfer reacted by the front axle, in [0, 1]. Default 0.55. */
  frontRollShare?: number;
  /** Gravitational acceleration, m/s². Default 9.81. */
  gravity?: number;
}

/** Default sedan-like geometry for opt-in wheel-load experiments. */
export const DEFAULT_WHEEL_LAYOUT: Readonly<Required<WheelLayout>> = {
  mass: 1400,
  wheelbase: 2.7,
  track: 1.56,
  cgHeight: 0.52,
  frontBias: 0.52,
  frontRollShare: 0.55,
  gravity: 9.81,
};

/** Normal loads in Newtons for each wheel: front-left, front-right, rear-left, rear-right. */
export interface WheelLoads {
  fl: number;
  fr: number;
  rl: number;
  rr: number;
  /** Number of wheels lifted off the ground (load clamped to 0). */
  lifted: number;
}

/**
 * Compute per-wheel normal loads (N) from longitudinal (+forward) and lateral (+left)
 * accelerations in m/s².
 *
 * Sign convention matches `src/physics/arcadeVehicle.ts`:
 * - Positive `longAccel` (accelerating forward) transfers load to the rear axle.
 * - Positive `latAccel` (accelerating toward local +left) transfers load to the right wheels.
 *
 * When a wheel reaches 0 N, it is clamped (liftoff). Total load across grounded wheels
 * is rescaled to equal total vehicle weight unless all wheels are airborne (`airborne = true`).
 */
export function computeWheelLoads(
  longAccel: number,
  latAccel: number,
  layout: WheelLayout = DEFAULT_WHEEL_LAYOUT,
  airborne = false,
): WheelLoads {
  if (![longAccel, latAccel].every(Number.isFinite)) throw RangeError('Invalid acceleration');
  const { mass, wheelbase, track, cgHeight } = layout;
  const frontBias = layout.frontBias ?? 0.52;
  const frontRollShare = layout.frontRollShare ?? 0.55;
  const gravity = layout.gravity ?? 9.81;
  if (
    ![mass, wheelbase, track, cgHeight, frontBias, frontRollShare, gravity].every(Number.isFinite) ||
    mass <= 0 ||
    wheelbase <= 0 ||
    track <= 0 ||
    cgHeight < 0 ||
    frontBias <= 0 ||
    frontBias >= 1 ||
    frontRollShare < 0 ||
    frontRollShare > 1 ||
    gravity <= 0
  ) {
    throw RangeError('Invalid wheel layout');
  }
  if (airborne) return { fl: 0, fr: 0, rl: 0, rr: 0, lifted: 4 };

  const totalWeight = mass * gravity;
  const frontStatic = totalWeight * frontBias;
  const rearStatic = totalWeight - frontStatic;

  // Longitudinal transfer: accelerating forward shifts weight rearward.
  const longTransfer = (mass * longAccel * cgHeight) / wheelbase;
  const frontAxle = frontStatic - longTransfer;
  const rearAxle = rearStatic + longTransfer;

  // Lateral transfer: accelerating toward +left shifts weight to right wheels.
  const latTransferTotal = (mass * latAccel * cgHeight) / track;
  const frontLat = latTransferTotal * frontRollShare;
  const rearLat = latTransferTotal * (1 - frontRollShare);

  const raw = [
    Math.max(0, frontAxle * 0.5 - frontLat),
    Math.max(0, frontAxle * 0.5 + frontLat),
    Math.max(0, rearAxle * 0.5 - rearLat),
    Math.max(0, rearAxle * 0.5 + rearLat),
  ];

  const sum = raw[0] + raw[1] + raw[2] + raw[3];
  const scale = sum > 0 ? totalWeight / sum : 0;
  const fl = raw[0] * scale;
  const fr = raw[1] * scale;
  const rl = raw[2] * scale;
  const rr = raw[3] * scale;
  const lifted = (fl === 0 ? 1 : 0) + (fr === 0 ? 1 : 0) + (rl === 0 ? 1 : 0) + (rr === 0 ? 1 : 0);
  return { fl, fr, rl, rr, lifted };
}

export type WheelKey = 'fl' | 'fr' | 'rl' | 'rr';

/** Per-wheel surface and contact inputs for mixed-surface friction evaluation. */
export interface WheelPatchInput {
  /** Longitudinal velocity of the wheel hub in the wheel frame, m/s. */
  forward: number;
  /** Lateral velocity of the wheel hub in the wheel frame, m/s. */
  lateral: number;
  /** Wheel tread speed, m/s (+ drives forward). */
  tread: number;
  /** Dry base friction coefficient (>= 0). */
  surfaceMu: number;
  /** Wet friction multiplier in [0, 1] when wetness = 1. */
  wetGrip: number;
  /** Local surface wetness in [0, 1]. */
  wetness: number;
  /** Optional contact flag; false treats wheel as airborne (0 N load and force). */
  grounded?: boolean;
}

export interface WheelPatchForce {
  longitudinal: number;
  lateral: number;
  normal: number;
  mu: number;
}

export interface FourWheelForces {
  fl: WheelPatchForce;
  fr: WheelPatchForce;
  rl: WheelPatchForce;
  rr: WheelPatchForce;
  /** Sum of longitudinal forces across all four wheels, N. */
  totalLongitudinal: number;
  /** Sum of lateral forces across all four wheels, N. */
  totalLateral: number;
  /** Approximate yaw moment about the CG, N·m (+ turns nose toward +left). */
  yawMoment: number;
}

/** Combine a dry surface friction coefficient with wetness and wet grip multiplier. */
export function resolveSurfaceGrip(surfaceMu: number, wetGrip: number, wetness: number): number {
  if (![surfaceMu, wetGrip, wetness].every(Number.isFinite)) throw RangeError('Invalid surface grip');
  if (surfaceMu < 0 || wetGrip < 0 || wetGrip > 1 || wetness < 0 || wetness > 1) {
    throw RangeError('Invalid surface grip');
  }
  return surfaceMu * (1 - (1 - wetGrip) * wetness);
}

/**
 * Evaluate per-wheel combined traction forces for a 4-wheel layout on mixed surfaces.
 * Useful for split-mu braking, puddle crossings, and asymmetric load transfer tests.
 */
export function solveFourWheelGrip(
  loads: WheelLoads,
  patches: Record<WheelKey, WheelPatchInput>,
  layout: Pick<WheelLayout, 'wheelbase' | 'track' | 'frontBias'> = DEFAULT_WHEEL_LAYOUT,
): FourWheelForces {
  const { wheelbase, track } = layout;
  const frontBias = layout.frontBias ?? 0.52;
  if (
    ![wheelbase, track, frontBias].every(Number.isFinite) ||
    wheelbase <= 0 ||
    track <= 0 ||
    frontBias <= 0 ||
    frontBias >= 1
  ) {
    throw RangeError('Invalid wheel layout');
  }

  const solveOne = (key: WheelKey): WheelPatchForce => {
    const p = patches[key];
    const normal = p.grounded === false ? 0 : Math.max(0, loads[key]);
    const mu = resolveSurfaceGrip(p.surfaceMu, p.wetGrip, p.wetness);
    const [longitudinal, lateral] = slipForces(p.forward, p.lateral, p.tread, normal, mu);
    return { longitudinal, lateral, normal, mu };
  };

  const fl = solveOne('fl');
  const fr = solveOne('fr');
  const rl = solveOne('rl');
  const rr = solveOne('rr');

  const halfTrack = track * 0.5;
  const frontArm = wheelbase * (1 - frontBias);
  const rearArm = -wheelbase * frontBias;

  // Yaw moment (+ turns nose left): right-side +Fx turns left; front +Fy turns left.
  const yawMoment =
    (fr.longitudinal - fl.longitudinal + rr.longitudinal - rl.longitudinal) * halfTrack +
    (fl.lateral + fr.lateral) * frontArm +
    (rl.lateral + rr.lateral) * rearArm;

  return {
    fl,
    fr,
    rl,
    rr,
    totalLongitudinal: fl.longitudinal + fr.longitudinal + rl.longitudinal + rr.longitudinal,
    totalLateral: fl.lateral + fr.lateral + rl.lateral + rr.lateral,
    yawMoment,
  };
}
