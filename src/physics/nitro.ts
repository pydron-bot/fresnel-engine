/**
 * Fresnel Engine — `nitro` (`src/physics/nitro.ts`): 1:1 port of Original Curbside's style-only nitro tank
 * (`curbside/src/game/nitro.ts`). Pure logic.
 *
 * A tank that fills only by driving with style (drifting, near misses, stunts: there is no passive recharge)
 * and empties while you boost (more power, a higher top speed: `BOOST_ACCEL` / `BOOST_TOP_SPEED` in
 * `arcadeVehicle`). Lighting it needs a little in the tank (`NITRO_MIN`); once lit it burns to empty or until
 * you let go. Start and stop go out through `onBoost` (the original's 'boost' events) for effects and sound.
 */

/** A full tank lasts this long, s. */
export const NITRO_SECONDS = 3.2;
/** It takes this much in the tank to light it. */
export const NITRO_MIN = 0.12;
/** Every run (and a respawn) starts with this much. */
export const NITRO_START = 0.5;
/** Refills: per second of drifting, per near miss, per stunt. */
export const NITRO_DRIFT = 0.14;
export const NITRO_NEAR_MISS = 0.15;
export const NITRO_STUNT = 0.3;
/** Drifting fills the tank while the car slides sideways faster than this (m/s) at more than `NITRO_DRIFT_SPEED`. */
export const NITRO_DRIFT_SLIP = 3.5;
export const NITRO_DRIFT_SPEED = 8;

export class Nitro {
  /** 0..1 */
  charge = NITRO_START;
  boosting = false;
  /** Gains are multiplied by this (the NITRO JUNKIE perk). */
  fill = 1;

  /** `onBoost(on, x, z)`: the burn lit (`on`) or went out, where the car was. */
  constructor(private readonly onBoost?: (on: boolean, x: number, z: number) => void) {}

  /** Lit now, or could be lit (enough in the tank): the boost button's "ready" state. */
  get ready(): boolean {
    return this.boosting || this.charge >= NITRO_MIN;
  }

  add(amount: number): void {
    this.charge = Math.min(1, this.charge + Math.max(0, amount) * this.fill);
  }

  /**
   * One sim step: `want` is the boost held, `car` where the player drives (null on foot). Returns true while
   * boosting (pass it to `stepVehicle` as `controls.boost`).
   */
  step(dt: number, want: boolean, car: { x: number; z: number } | null): boolean {
    const can = car !== null && want && (this.boosting ? this.charge > 0 : this.charge >= NITRO_MIN);
    if (can) this.charge = Math.max(0, this.charge - dt / NITRO_SECONDS);
    if (can !== this.boosting) {
      this.boosting = can;
      this.onBoost?.(can, car?.x ?? 0, car?.z ?? 0);
    }
    return can;
  }

  /** A fresh run: the starting tank, nothing burning. */
  reset(): void {
    if (this.boosting) this.onBoost?.(false, 0, 0);
    this.boosting = false;
    this.charge = NITRO_START;
  }
}

/**
 * The drift refill for one step (the original's main loop): sideways slip `slip` (m/s, absolute; 0 while
 * spun out by a hit) at ground speed `speed` (the caller skips it in the air, wrecked or on foot). Returns the
 * amount to `add`.
 */
export function nitroDriftFill(slip: number, speed: number, dt: number): number {
  return slip > NITRO_DRIFT_SLIP && speed > NITRO_DRIFT_SPEED ? NITRO_DRIFT * dt : 0;
}
