/**
 * `src/core/math2d.ts` — Core 2D math & shared vehicle-input interfaces.
 * Re-exported from `src/physics/arcadeVehicle.ts` and `src/input/pointSteering.ts` so core
 * input modules never need to import `kit:vehicles`.
 */

/** Euclidean 2D length (inlines and allocates nothing, matching `arcadeVehicle.ts`). */
export function len2(x: number, z: number): number {
  return Math.sqrt(x * x + z * z);
}

/**
 * `Math.hypot(x, y)` to the last bit, several times as fast and with nothing left for the garbage collector: the
 * built-in is a call V8 does not inline, on boxed numbers. `Math.sqrt(x * x + y * y)` ({@link len2}) rounds
 * differently about four times in ten, which is enough to send a long simulation somewhere else, so code whose
 * results are pinned uses this.
 */
export function hypot2(x: number, y: number): number {
  const a = Math.abs(x);
  const b = Math.abs(y);
  const m = b > a ? b : a;
  if (!(m > 0) || m === Infinity) return m === Infinity || b === Infinity ? Infinity : a + b;
  const p = a / m;
  const q = b / m;
  return Math.sqrt(p * p + q * q) * m;
}

/** `Math.hypot(x, y, z)` to the last bit (a compensated sum over the largest, as V8 does it); see {@link hypot2}. */
export function hypot3(x: number, y: number, z: number): number {
  const a = Math.abs(x);
  const b = Math.abs(y);
  const c = Math.abs(z);
  let m = b > a ? b : a;
  if (c > m) m = c;
  if (!(m > 0) || m === Infinity) return m === Infinity || b === Infinity || c === Infinity ? Infinity : a + b + c;
  const p = a / m;
  const q = b / m;
  const r = c / m;
  const p2 = p * p;
  const q2 = q * q;
  const two = p2 + q2;
  return Math.sqrt(two + (r * r - (two - p2 - q2))) * m;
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
