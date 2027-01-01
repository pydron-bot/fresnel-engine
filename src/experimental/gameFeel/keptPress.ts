export interface KeptPressOptions {
  /** A press with nothing to do yet waits this long for its chance, seconds. Default 0.3. */
  keep?: number;
}

/**
 * Remembers a press that came a moment too soon: the door button a step before the car, a lever before the lift has
 * stopped. It is used once, as soon as it can do something, and forgotten if that takes too long.
 *
 * ```ts
 * if (doorPressed && !door.inReach) early.press();
 * if (early.update(dt, door.inReach)) door.open();
 * ```
 */
export class KeptPress {
  private readonly keep: number;
  private age = Infinity;

  constructor({ keep = 0.3 }: KeptPressOptions = {}) {
    this.keep = keep;
  }

  /** Whether a press is waiting. Ask this first where finding out if it can act costs something. */
  get waiting(): boolean {
    return this.age <= this.keep;
  }

  /** A press that could not act. A second one starts the time again, they don't add up. */
  press(): void {
    this.age = 0;
  }

  /** Once a step. `ready`: a press would do something now. True: do it, this once. */
  update(dt: number, ready: boolean): boolean {
    if (!this.waiting) return false;
    if (ready) {
      this.drop();
      return true;
    }
    this.age += dt;
    return false;
  }

  /** Forget it, as after a fall or when the player lost control. */
  drop(): void {
    this.age = Infinity;
  }
}
