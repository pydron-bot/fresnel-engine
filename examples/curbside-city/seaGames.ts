/**
 * Something to do at sea: a race round buoys against the clock (`BuoyRace`), and people in the water who have to be
 * brought ashore in time (`ManOverboard`). Rules only. Each begins by sailing to its starting buoy and ends by
 * itself, whether it is won, lost or simply left.
 */
import type { Harbour } from './harbour';

export interface Spot { x: number; z: number }
/** The boat the player has, or null while they have none. */
export interface Sailor extends Spot { speed: number }
export type SeaGameEnd = 'won' | 'late' | 'left';
export interface SeaGameNews { started?: true; gate?: number; picked?: number; end?: { how: SeaGameEnd; seconds: number; reward: number } }

/** How near counts as there, m, and how long somebody may be off their boat before it is over, s. */
const THERE = 11;
const OFF_BOAT = 12;
const PICK_UP = 6;
const GENTLE = 4;
/** Nobody races who comes no nearer to the next buoy for so long, s. */
const IDLE = 25;

const far = (a: Spot, b: Spot): number => Math.hypot(a.x - b.x, a.z - b.z);

abstract class SeaGame {
  running = false;
  seconds = 0;
  private off = 0;
  private armed = true;
  constructor(readonly start: Spot) {}
  /** What to head for next, or the starting buoy. */
  abstract get goals(): readonly Spot[];
  protected abstract begin(): void;
  protected abstract play(who: Sailor): SeaGameNews;
  protected abstract readonly limit: number;

  step(dt: number, who: Sailor | null): SeaGameNews {
    if (!this.running) {
      // Not again on the spot: first away from the buoy, then back.
      if (!who || far(who, this.start) > THERE * 2) this.armed = true;
      if (!who || !this.armed || far(who, this.start) > THERE) return {};
      this.running = true;
      this.seconds = this.off = 0;
      this.begin();
      return { started: true };
    }
    this.seconds += dt;
    this.off = who ? 0 : this.off + dt;
    if (this.off > OFF_BOAT) return this.end('left');
    if (this.seconds > this.limit) return this.end('late');
    return who ? this.play(who) : {};
  }
  /** Over, for example because the player was arrested. */
  end(how: SeaGameEnd, reward = 0): SeaGameNews {
    if (!this.running) return {};
    this.running = this.armed = false;
    return { end: { how, seconds: this.seconds, reward } };
  }
}

export class BuoyRace extends SeaGame {
  private at = 0;
  /** How near they have come to the next buoy, m, and when (`seconds`). */
  private nearest = Infinity;
  private since = 0;
  protected readonly limit = 240;
  constructor(readonly gates: readonly Spot[], private readonly best: () => number | undefined) {
    super(gates[0]);
  }
  get goals(): readonly Spot[] {
    return this.running ? [this.gates[this.at % this.gates.length]] : [this.start];
  }
  protected begin(): void {
    this.at = 1;
    this.nearest = Infinity;
    this.since = 0;
  }
  protected play(who: Sailor): SeaGameNews {
    const d = far(who, this.gates[this.at % this.gates.length]);
    if (d < this.nearest - 3) {
      this.nearest = d;
      this.since = this.seconds;
    }
    // They only sailed past the buoy, on their way to something else.
    if (this.seconds - this.since > IDLE) return this.end('left');
    if (d > THERE) return {};
    this.at++;
    this.nearest = Infinity;
    this.since = this.seconds;
    // Round, and through the first one again.
    if (this.at <= this.gates.length) return { gate: this.at - 1 };
    const best = this.best();
    return this.end('won', best === undefined ? 600 : this.seconds * 1000 < best ? 300 : 100);
  }
}

export class ManOverboard extends SeaGame {
  aboard = 0;
  waiting: Spot[] = [];
  protected readonly limit = 210;
  /** `home`: where they have to be brought. */
  constructor(start: Spot, private readonly people: readonly Spot[], readonly home: Spot, private readonly done: () => boolean) { super(start); }
  get goals(): readonly Spot[] {
    return !this.running ? [this.start] : this.waiting.length ? this.waiting : [this.home];
  }
  protected begin(): void {
    this.aboard = 0;
    this.waiting = this.people.map((p) => ({ ...p }));
  }
  protected play(who: Sailor): SeaGameNews {
    if (who.speed <= GENTLE) {
      const i = this.waiting.findIndex((p) => far(p, who) < PICK_UP);
      if (i >= 0) {
        this.waiting.splice(i, 1);
        return { picked: ++this.aboard };
      }
      if (!this.waiting.length && far(who, this.home) < THERE * 1.5) return this.end('won', this.done() ? 250 : 1200);
    }
    return {};
  }
}

/** Where both are played on a map; null where the water is too small. */
export interface SeaGamesPlan { gates: Spot[]; start: Spot; people: Spot[]; home: Spot }
export function planSeaGames(harbour: Harbour): SeaGamesPlan | null {
  for (const m of harbour.moorings) {
    const plan = planFrom(harbour, m);
    if (plan) return plan;
  }
  return null;
}
function planFrom(harbour: Harbour, first: Spot): SeaGamesPlan | null {
  const home = harbour.openNear(first.x, first.z);
  if (home < 0) return null;
  const base = harbour.middle(home), near: { cell: number; d: number; a: number }[] = [];
  for (let i = 0; i < harbour.water.length; i++) {
    if (harbour.water[i] !== harbour.water[home]) continue;
    const m = harbour.middle(i), d = far(m, base);
    if (d >= 60 && d <= 260) near.push({ cell: i, d, a: Math.atan2(m.x - base.x, m.z - base.z) });
  }
  if (near.length < 12) return null;
  near.sort((p, q) => p.a - q.a || p.d - q.d);
  // Gates spread over the angles the water is open to, now near, now far, so that it goes round and not to and fro.
  const pick = (count: number, from: number, wants: (k: number) => number): Spot[] => {
    const out: Spot[] = [];
    for (let k = 0; k < count; k++) {
      const lo = Math.floor(((k + from) / (count + from)) * near.length), part = near.slice(lo, Math.max(lo + 1, Math.floor(((k + from + 1) / (count + from)) * near.length)));
      const want = wants(k), best = part.reduce((a, b) => (Math.abs(b.d - want) < Math.abs(a.d - want) ? b : a)), at = harbour.middle(best.cell);
      if (out.every((o) => far(o, at) > 40)) out.push(at);
    }
    return out;
  };
  const gates = [base, ...pick(6, 0, (k) => (k % 2 ? 110 : 200))], people = pick(3, 0.4, (k) => 130 + 45 * k);
  if (gates.length < 4 || people.length < 2) return null;
  const reach = harbour.openNear(base.x + 34, base.z + 34), other = harbour.middle(reach < 0 ? home : reach);
  // The two starts apart, so that one buoy doesn't begin both.
  const start = far(other, base) > THERE * 2 ? other : harbour.middle(near.reduce((a, b) => (b.d < a.d ? b : a)).cell);
  return { gates, start, people, home: base };
}
