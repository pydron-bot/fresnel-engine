/** Which stretches of a buffer are free: take one, give it back. Neighbours given back grow together again. */
export class FreeRanges {
  /** Start and length by turns, by where they start. */
  private readonly free: number[] = [];

  constructor(private readonly size: number) {
    this.clear();
  }

  /** All of it is free. */
  clear(): void {
    this.free.length = 0;
    if (this.size > 0) this.free.push(0, this.size);
  }

  /** Where `length` in a row are taken from now on; -1 when there are nowhere that many. */
  take(length: number): number {
    const { free } = this;
    for (let i = 0; i < free.length; i += 2) {
      if (free[i + 1] < length) continue;
      const at = free[i];
      free[i] += length;
      free[i + 1] -= length;
      if (free[i + 1] === 0) free.splice(i, 2);
      return at;
    }
    return -1;
  }

  give(start: number, length: number): void {
    const { free } = this;
    let i = 0;
    while (i < free.length && free[i] < start) i += 2;
    const before = i > 0 && free[i - 2] + free[i - 1] === start, after = i < free.length && start + length === free[i];
    if (before && after) {
      free[i - 1] += length + free[i + 1];
      free.splice(i, 2);
    } else if (before) free[i - 1] += length;
    else if (after) {
      free[i] = start;
      free[i + 1] += length;
    } else free.splice(i, 0, start, length);
  }
}
