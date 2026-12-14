/**
 * Driving-input shaping (6.6.2): how a digital key or an analogue stick becomes a steer value, before the vehicle
 * sees it. Generic: a game opts in (`ActionInputOptions.steerShaping`) and maps its own settings onto it.
 *
 * Why: Original Curbside (and a 1:1 port of it) hands a key's −1 / 0 / +1 straight to the physics. Its yaw rate then
 * chases full lock at `steerResponse` (10 / s for a saloon), so any key press at all, however short, asks for the
 * most the tyres give: at 20 m/s a 100 ms tap turns a saloon 4.9°, and at speed every press is the full 2 g corner.
 * A pad's stick, linear after its deadzone, has the same problem near the centre. Shaping keeps what a held key or a
 * full stick does and makes the small inputs small:
 *  - a held key ramps the wheel in over `keyRampSeconds` and lets go over `keyReturnSeconds` (turning the other way
 *    first comes back through the centre at the return rate);
 *  - at speed the keys' full lock is eased off (`keySpeedFalloff`): halved by `steerFullSpeed + keySpeedFalloff`, so
 *    a held key at speed asks for about what the tyres can give instead of far more (the understeer scrub of the
 *    1:1 car), and the ramp's first instants are gentler;
 *  - a stick's deflection goes through `|x|^padCurve`: fine control round the centre, full lock still at the edge.
 *
 * `RAW_STEER` is the 1:1 mapping (no shaping at all).
 */

export interface SteerShaping {
  /** Seconds for a held key to take the wheel from centre to full lock; 0: at once (1:1). */
  keyRampSeconds: number;
  /** Seconds for a released key's wheel to come back from full lock to the centre; 0: at once (1:1). */
  keyReturnSeconds: number;
  /**
   * Keys' full lock at speed: 1 up to `keyFullLockSpeed` m/s, then 1 / (1 + (v − keyFullLockSpeed) / falloff), so it
   * halves `keySpeedFalloff` m/s further on. 0: no falloff (1:1).
   */
  keySpeedFalloff: number;
  /** Below this speed (m/s) a key always gives full lock. */
  keyFullLockSpeed: number;
  /** Stick response exponent after the deadzone: 1 is linear (1:1), higher is finer round the centre. */
  padCurve: number;
}

/** The 1:1 mapping: keys are −1 / 0 / +1 at once, the stick is linear after its deadzone. */
export const RAW_STEER: Readonly<SteerShaping> = Object.freeze({
  keyRampSeconds: 0,
  keyReturnSeconds: 0,
  keySpeedFalloff: 0,
  keyFullLockSpeed: 8,
  padCurve: 1,
});

/** The keys' full lock at `speed` m/s (1: unlimited). */
export function keySteerLimit(speed: number, shaping: Readonly<SteerShaping>): number {
  if (!(shaping.keySpeedFalloff > 0)) return 1;
  return 1 / (1 + Math.max(0, Math.abs(speed) - shaping.keyFullLockSpeed) / shaping.keySpeedFalloff);
}

/** A stick's steer through the response curve (sign kept, |x| ≤ 1). */
export function padSteerCurve(x: number, curve: number): number {
  if (curve === 1 || x === 0) return x;
  const m = Math.min(1, Math.abs(x));
  return Math.sign(x) * Math.pow(m, curve);
}

/**
 * A key-driven wheel: `step` moves it toward the keys' raw −1 / 0 / +1 at the shaping's rates (in sim time, so the
 * same at any frame rate) and returns the steer to use, `value` × the speed limit.
 */
export class KeySteer {
  /** Where the wheel is, −1..1 (before the speed limit). */
  value = 0;

  reset(): void {
    this.value = 0;
  }

  /**
   * Advance `dt` s toward `raw` (−1..1) and return the shaped steer for `speed` m/s. `dt` 0 just reads it. `loose`
   * (0..1: the handbrake held, or a drift's loose rear) lifts the speed limit: a slide is steered on full lock.
   */
  step(raw: number, dt: number, speed: number, shaping: Readonly<SteerShaping>, loose = 0): number {
    const cap = keySteerLimit(speed, shaping);
    const limit = cap + (1 - cap) * Math.min(1, Math.max(0, loose));
    if (dt > 0) this.value = approach(this.value, raw, dt, shaping);
    else if (shaping.keyRampSeconds <= 0 && shaping.keyReturnSeconds <= 0) this.value = raw;
    return this.value * limit;
  }
}

function approach(v: number, raw: number, dt: number, s: Readonly<SteerShaping>): number {
  const inRate = s.keyRampSeconds > 0 ? 1 / s.keyRampSeconds : Infinity;
  const outRate = s.keyReturnSeconds > 0 ? 1 / s.keyReturnSeconds : Infinity;
  // Heading for the other side, or back to the centre: through the centre at the return rate first.
  if (v !== 0 && (raw === 0 || Math.sign(raw) !== Math.sign(v))) {
    const back = outRate * dt;
    if (Math.abs(v) > back) return v - Math.sign(v) * back;
    if (raw === 0) return 0;
    // Past the centre with time to spare: the rest of the step ramps in.
    const spare = dt - Math.abs(v) / outRate;
    return Math.sign(raw) * Math.min(Math.abs(raw), spare > 0 ? inRate * spare : 0);
  }
  // Ramping in (or easing down from more lock to less on the same side, at the return rate).
  if (Math.abs(raw) >= Math.abs(v)) return Math.sign(raw) * Math.min(Math.abs(raw), Math.abs(v) + inRate * dt);
  return Math.sign(v) * Math.max(Math.abs(raw), Math.abs(v) - outRate * dt);
}
