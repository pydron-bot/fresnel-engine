/**
 * `src/core/math2d.ts` — Core 2D math & shared vehicle-input interfaces.
 * Re-exported from `src/physics/arcadeVehicle.ts` and `src/input/pointSteering.ts` so core
 * input modules never need to import `kit:vehicles`.
 */

/** Euclidean 2D length (inlines and allocates nothing, matching `arcadeVehicle.ts`). */
export function len2(x: number, z: number): number {
  return Math.sqrt(x * x + z * z);
}

/** Wrap an angle in radians into `(-PI, PI]`. */
export function wrapAngle(a: number): number {
  const TAU = Math.PI * 2;
  a %= TAU;
  if (a > Math.PI) a -= TAU;
  else if (a <= -Math.PI) a += TAU;
  return a;
}

/** Screen-space stick `(x = right, y = up)` to world heading (`0` = +Z, `+PI/2` = +X). */
export function screenHeading(x: number, y: number): number {
  return Math.atan2(x, -y);
}

/** Shared throttle / steer / handbrake / boost vehicle control struct. */
export interface VehicleControls {
  /** -1 (brake/reverse) .. 1 (full throttle) */
  throttle: number;
  /** -1 (left) .. 1 (right), screen-relative when driving up the screen */
  steer: number;
  handbrake: boolean;
  /** Nitro: more power and a higher top speed while held (the caller meters the tank). */
  boost?: boolean;
}

/** Minimal kinematic vehicle pose read by directional steering / input actions. */
export interface VehicleKinematics {
  readonly x: number;
  readonly z: number;
  readonly vx: number;
  readonly vz: number;
  readonly heading: number;
  readonly slide: number;
}
