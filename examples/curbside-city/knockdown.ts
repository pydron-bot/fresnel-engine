/**
 * v6.6.1: the player's knockdowns (an interim fix until the new skeleton and active ragdolls): the original's
 * `Player.stunned` (`game/player.ts` `knockDown` / `ownCarExploded`: a stun never shortened by a shorter one, worn
 * off on foot) over Fresnel's Verlet ragdoll, plus a watchdog so the player always gets back up.
 *
 * Every way of going down feeds `knock(seconds)`: a blast 2 s, the player's own car blowing up under them 2.5 s, a
 * bike throw-off 1.6 s. A ragdoll nobody gave a time to (hit by a car, the debug key) stays down
 * {@link KNOCK_DEFAULT} s; and whatever happens, nobody lies there longer than {@link KNOCK_WATCHDOG} s after the
 * last thing that knocked them (a stun lost, a ragdoll left on by a code path that never stands it up).
 */

/** Down this long when no stun was given (a car hit, the X key), s. */
export const KNOCK_DEFAULT = 2;
/** Never down longer than this after the last knock, whatever the timers say, s. */
export const KNOCK_WATCHDOG = 4;

export class PlayerKnockdown {
  /** Seconds of stun left (0: none given). */
  stunned = 0;
  /** Seconds since the last knock (or since the ragdoll started, if nothing called `knock`). */
  sinceKnock = 0;
  /** Seconds lying there. */
  downFor = 0;
  /** How many times the watchdog had to stand them up (diagnostics, tests). */
  watchdogTrips = 0;

  /** Knocked down for `seconds` (never shortening a stun already running). */
  knock(seconds: number): void {
    this.stunned = Math.max(this.stunned, seconds);
    this.sinceKnock = 0;
  }

  /** Back on their feet (stood up, got in a car, respawned): nothing pending. */
  clear(): void {
    this.stunned = 0;
    this.sinceKnock = 0;
    this.downFor = 0;
  }

  /**
   * One sim step. `down`: the ragdoll is on (on foot). True when it's time to get up: the stun ran out, an untimed
   * knockdown has lasted {@link KNOCK_DEFAULT} s, or the watchdog's {@link KNOCK_WATCHDOG} s are up.
   */
  step(dt: number, down: boolean): boolean {
    if (!down) {
      this.clear();
      return false;
    }
    const timed = this.stunned > 0;
    this.downFor += dt;
    this.sinceKnock += dt;
    if (timed) {
      this.stunned = Math.max(0, this.stunned - dt);
      if (this.stunned === 0) return this.up();
    } else if (this.downFor >= KNOCK_DEFAULT) return this.up();
    if (this.sinceKnock >= KNOCK_WATCHDOG) {
      this.watchdogTrips++;
      return this.up();
    }
    return false;
  }

  private up(): boolean {
    this.clear();
    return true;
  }
}
