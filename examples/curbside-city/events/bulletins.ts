/** The news on the car radio: only what has happened, and each thing once. */

interface Item { lines: readonly string[]; area: string; at: number }

/** Two bulletins are at least this far apart, s; news older than this is history. */
const APART = 95;
const STALE = 700;
/** People need a moment to ring the station, s. */
const FIRST_HEARD = 22;

export class Bulletins {
  private readonly items: Item[] = [];
  private last = -Infinity;

  /** `areaAt` names the place; `read` says it on the air. */
  constructor(private readonly areaAt: (x: number, z: number) => string, private readonly read: (text: string) => void) {}

  /** Something happened. `lines` are what the town says of it, {area} and {when} left open. */
  add(lines: readonly string[], x: number, z: number, now: number): void {
    if (lines.length === 0) return;
    this.items.push({ lines, area: this.areaAt(x, z), at: now });
    if (this.items.length > 6) this.items.shift();
  }

  /** `listening`: in a car with the radio on, and nothing louder going on. */
  step(now: number, hour: number, listening: boolean): void {
    if (!listening || now - this.last < APART) return;
    while (this.items.length > 0 && now - this.items[0].at > STALE) this.items.shift();
    const i = this.items.findIndex((it) => now - it.at > FIRST_HEARD);
    if (i < 0) return;
    const [it] = this.items.splice(i, 1);
    this.last = now;
    const ago = now - it.at;
    const when = ago < 90 ? 'a moment ago' : ago < 300 ? 'a few minutes ago' : 'earlier';
    this.read(`${opening(hour)} ${it.lines[0].replace(/\{area\}/g, it.area).replace(/\{when\}/g, when)}`);
  }
}

const opening = (hour: number): string => (hour >= 5 && hour < 11 ? 'Morning news.' : hour >= 11 && hour < 17 ? 'News.' : hour >= 17 && hour < 23 ? 'Evening news.' : 'Late news.');
