/**
 * Counts the midnights that pass. The clock moves with each picture and the game looks at it in its next step, so a
 * place may be left between the two: whoever hands the save over has to ask here first, or that day is lost.
 */
export class Midnight {
  constructor(private last: number) {}

  /** Has midnight passed since the last look? True once for each. */
  passed(hour: number): boolean {
    const passed = this.last > 23 && hour < 1;
    this.last = hour;
    return passed;
  }

  /** The clock was set to this hour, by hand or on arrival: no day has gone by. */
  set(hour: number): void {
    this.last = hour;
  }
}
