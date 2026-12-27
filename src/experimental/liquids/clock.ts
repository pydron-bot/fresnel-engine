/** Real seconds one tick of the tank stands for. Both versions of the liquid move by whole ticks. */
export const LIQUID_TICK = 1 / 60;

/**
 * Turns the time between two frames into whole ticks, so that the liquid runs equally fast on a 60 Hz and a 120 Hz screen.
 * A device that cannot keep up gets at most `most` ticks a frame. The rest is dropped and `speed` falls below 1.
 */
export class LiquidClock {
  /** 1 when the liquid keeps its pace, less when ticks had to be dropped. */
  speed = 1;
  /** Real seconds the liquid has lived since `restart()`, in whole ticks. */
  elapsed = 0;
  private due = 0;
  private fresh = true;

  constructor(readonly most = 2) {}

  /** A new liquid: the next frame moves it at once, whatever the time since the last frame. */
  restart(): void {
    this.due = 0;
    this.elapsed = 0;
    this.fresh = true;
  }

  /** How many ticks to run for a frame that comes `seconds` after the last one. */
  advance(seconds: number): number {
    this.due += seconds > 0 ? Math.min(seconds, 0.25) : 0;
    // A tenth of a tick early is on time: screens do not keep exactly 60 Hz.
    const owed = Math.max(this.fresh ? 1 : 0, Math.floor(this.due / LIQUID_TICK + 0.1));
    const ticks = Math.min(owed, this.most);
    this.fresh = false;
    this.due = owed > ticks ? 0 : this.due - ticks * LIQUID_TICK;
    this.speed += ((owed > ticks ? ticks / owed : 1) - this.speed) * 0.1;
    this.elapsed += ticks * LIQUID_TICK;
    return ticks;
  }
}
