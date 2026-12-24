/**
 * When a HUD element has something to say. It wakes when its value changes or while something holds it awake, and
 * leaves `hold` seconds after the last reason. Pure, so the rules can be tested without a page.
 */
export type HudMode = 'smart' | 'always' | 'minimal';

export class Attention {
  private left: number;
  private last: number | string | null = null;

  constructor(
    /** s it stays after its last reason. */
    private readonly hold = 4,
    /** s it shows when play starts, so the player sees it exists. */
    first = 4,
  ) {
    this.left = first;
  }

  /** Something happened: show for a full hold. */
  poke(seconds = this.hold): void {
    this.left = Math.max(this.left, seconds);
  }

  /** `value` is what the element shows; `held` keeps it up. Returns whether it shows. */
  step(dt: number, value: number | string, held = false): boolean {
    if (this.last !== null && value !== this.last) this.poke();
    this.last = value;
    if (held) this.left = this.hold;
    else this.left = Math.max(0, this.left - dt);
    return held || this.left > 0;
  }
}
