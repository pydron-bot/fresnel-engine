export interface JumpHelpOptions {
  /** A jump still counts this long after running off a ledge, seconds. Default 0.1. */
  coyote?: number;
  /** A press this long before landing is kept and used on touching down, seconds. Default 0.12. */
  buffer?: number;
}

/**
 * Jumps when the player meant to: a little after the ledge ("coyote time") and a little before the ground (a kept press).
 *
 * ```ts
 * if (jump.update(dt, onGround, jumpPressedNow)) velocity.y = 7;
 * ```
 */
export class JumpHelp {
  private readonly coyote: number;
  private readonly buffer: number;
  private sinceGround = Infinity;
  private sincePress = Infinity;

  constructor({ coyote = 0.1, buffer = 0.12 }: JumpHelpOptions = {}) {
    this.coyote = coyote;
    this.buffer = buffer;
  }

  /** Once a step. `pressed`: the button went down in this step, not that it is held. True: jump now. */
  update(dt: number, grounded: boolean, pressed: boolean): boolean {
    this.sinceGround = grounded ? 0 : this.sinceGround + dt;
    this.sincePress = pressed ? 0 : this.sincePress + dt;
    if (this.sinceGround > this.coyote || this.sincePress > this.buffer) return false;
    // One press, one jump: neither the ledge nor the press may be used again.
    this.reset();
    return true;
  }

  /** Forget both, as after a teleport or a launch by something else. */
  reset(): void {
    this.sinceGround = this.sincePress = Infinity;
  }
}
