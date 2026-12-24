/**
 * A list filled afresh every frame with records that are kept from one frame to the next, so the ones the sims are
 * handed each step (the vehicles the crowd minds, the sirens, the cars the police steer round) leave no garbage.
 * What takes the list reads it in the step it is given it, and keeps neither it nor its records.
 */
export class Refilled<T> {
  private readonly filled: T[] = [];
  private readonly kept: T[] = [];
  private count = 0;

  constructor(private readonly make: () => T) {}

  /** What has been filled in since `clear`. (Cut to length only here: a list emptied gives its memory back.) */
  get list(): T[] {
    if (this.filled.length !== this.count) this.filled.length = this.count;
    return this.filled;
  }

  clear(): void {
    this.count = 0;
  }

  /** The next record, to be written all over: it still says what it said last frame. */
  next(): T {
    const n = this.count++;
    return (this.filled[n] = this.kept[n] ??= this.make());
  }
}
