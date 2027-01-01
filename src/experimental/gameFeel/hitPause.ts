export interface HitPauseOptions {
  /** How long the lightest and the heaviest blow hold the game, seconds. Default 0.03 and 0.08. */
  shortest?: number;
  longest?: number;
  /** At least this much play between two holds, seconds, or quick fire would stutter. Default 0.12. */
  apart?: number;
}

/**
 * The game stands still for a blink when a heavy blow lands ("hitstop"). It takes the real time of a frame and gives back
 * how much of it the game may play, so a hold is as long at 30 frames a second as at 120.
 *
 * ```ts
 * pause.hit(damage / 100);           // where the blow lands; shake the camera there too
 * world.step(pause.take(dt));        // picture, sound and menus keep the real dt
 * ```
 */
export class HitPause {
  /** Off for players who turned such effects off: `hit` does nothing. */
  enabled = true;
  private readonly shortest: number;
  private readonly longest: number;
  private readonly apart: number;
  private left = 0;
  /** How long the hold has lasted. */
  private held = 0;
  private played = Infinity;

  constructor({ shortest = 0.03, longest = 0.08, apart = 0.12 }: HitPauseOptions = {}) {
    this.shortest = shortest;
    this.longest = longest;
    this.apart = apart;
  }

  get holding(): boolean {
    return this.left > 0;
  }

  /** A blow landed. `weight` 0 to 1; 0 or less is none. In a hold only a heavier blow makes it longer; holds don't add up. */
  hit(weight: number): void {
    if (!this.enabled || !(weight > 0)) return;
    if (!this.holding) {
      if (this.played < this.apart) return;
      this.held = 0;
    }
    this.left = Math.max(this.left, this.shortest + (this.longest - this.shortest) * Math.min(1, weight) - this.held);
    this.played = 0;
  }

  /** The part of `dt` the game may play. */
  take(dt: number): number {
    const held = Math.min(this.left, dt), play = dt - held;
    this.left -= held;
    this.held += held;
    this.played += play;
    return play;
  }
}
