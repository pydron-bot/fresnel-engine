/**
 * Who calls when (`src/audio/living/place.ts`): a place with animals in it that wake, sing, answer each other, and fall silent when
 * somebody runs past. Numbers only: it makes no sound, needs no browser, and the same seed and steps give the same night.
 */
import { CALLS, chance, type CreatureKind } from './calls';

export interface Creature { readonly kind: CreatureKind; readonly x: number; readonly y: number; readonly z: number }

/** What it is like outside now. */
export interface LivingState {
  /** 0 to 24, and when the sun comes up and goes down. */
  hour: number;
  sunrise: number;
  sunset: number;
  /** °C. */
  warmth: number;
  /** m/s. */
  wind: number;
  /** 0 to 1. */
  rain: number;
}

/** Somebody has begun to call: which of its calls, how loud (0 to 1), and how much faster or higher than it was made. */
export interface Calling { creature: number; which: number; gain: number; rate: number }

interface Ways {
  /** Minutes from sunrise at which the first of them wake: before it if negative. */
  wakes?: number;
  /** Seconds from one call to the next, when it is fully awake. */
  every: number;
  /** How long a call is, s: about so long the others of its kind wait. */
  long: number;
  /** From so far off it falls silent before a runner, m. */
  shy: number;
}
const WAYS: Readonly<Record<CreatureKind, Ways>> = {
  blackbird: { wakes: -48, every: 7, long: 2, shy: 14 }, robin: { wakes: -42, every: 6, long: 2, shy: 9 }, wren: { wakes: -26, every: 8, long: 2.6, shy: 10 }, dove: { wakes: -16, every: 11, long: 2.4, shy: 16 },
  tit: { wakes: -8, every: 7, long: 2, shy: 10 }, warbler: { wakes: 2, every: 9, long: 3, shy: 10 }, sparrow: { wakes: 14, every: 2.4, long: 0.5, shy: 7 },
  owl: { every: 26, long: 4, shy: 30 }, cricket: { every: 0.4, long: 0.12, shy: 6 }, treeFrog: { every: 3.2, long: 0.9, shy: 11 }, pondFrog: { every: 4.5, long: 0.8, shy: 9 },
};

const ramp = (x: number, a: number, b: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Chirps a minute of a tree cricket: Dolbear's law, 1897, with the numbers for the snowy one. */
export const chirpsAMinute = (celsius: number): number => Math.max(0, 92 + 4.7 * (celsius * 1.8 + 32 - 50));

/** How awake a kind is, 0 to 1. */
export function awake(kind: CreatureKind, s: LivingState): number {
  // Hours after sunrise and after sunset, the short way round the clock.
  const round = (h: number): number => ((((h + 12) % 24) + 24) % 24) - 12, up = round(s.hour - s.sunrise), down = round(s.hour - s.sunset), day = Math.min(ramp(up, -0.1, 0.4), 1 - ramp(down, -0.4, 0.2)), light = s.hour > s.sunrise && s.hour < s.sunset ? day : 0;
  const { wakes } = WAYS[kind];
  if (wakes !== undefined) {
    // All of it in the hour about sunrise, less over noon, and the late ones once more at dusk.
    const w = wakes / 60, dawn = ramp(up, w, w + 0.25) * (1 - ramp(up, 1.2, 3)), dusk = kind === 'blackbird' || kind === 'robin' ? 0.7 * ramp(down, -1.5, -0.5) * (1 - ramp(down, 0.2, 0.7)) : 0;
    return Math.max(dawn, dusk, light * (kind === 'sparrow' ? 0.7 : 0.2)) * (1 - 0.85 * ramp(s.rain, 0.15, 0.7)) * (1 - 0.8 * ramp(s.wind, 7, 14));
  }
  // From dusk on, and less and less after midnight.
  const night = ramp(down, -0.3, 0.7) * (down > 0 || light === 0 ? 1 : 0) * (1 - ramp(up, -0.9, -0.2) * (up > -6 && up < 6 ? 1 : 0)), late = down > 0 ? 1 - 0.55 * ramp(down, 3, 8) : 0.45;
  if (kind === 'owl') return night * (1 - ramp(s.rain, 0.1, 0.5)) * (1 - ramp(s.wind, 6, 11));
  if (kind === 'cricket') return night * late * ramp(s.warmth, 9, 13) * (1 - ramp(s.rain, 0.05, 0.35)) * (1 - 0.6 * ramp(s.wind, 6, 12));
  // Frogs like it wet, also by day.
  return Math.max(night * late, 0.35 * ramp(s.rain, 0.1, 0.4)) * ramp(s.warmth, 6, 11) * (0.75 + 0.25 * ramp(s.rain, 0, 0.3)) * (1 - 0.7 * ramp(s.rain, 0.7, 1));
}

export class LivingPlace {
  readonly creatures: Creature[] = [];
  /** Per creature: when it calls next, until when it keeps still, and what it was made with: its own voice and pace. */
  private readonly next: number[] = [];
  private readonly still: number[] = [];
  private readonly own: { pitch: number; pace: number; bold: number }[] = [];
  private readonly calls: Calling[] = [];
  private readonly rand: () => number;
  private clock = 0;

  constructor(readonly seed = 1) { this.rand = chance(seed); }

  add(kind: CreatureKind, x: number, y: number, z: number): number {
    if (![x, y, z].every(Number.isFinite)) throw new RangeError('LivingPlace: a creature is nowhere');
    const r = this.rand, id = this.creatures.push({ kind, x, y, z }) - 1;
    this.own.push({ pitch: 0.94 + r() * 0.12, pace: 0.85 + r() * 0.4, bold: 0.7 + r() * 0.7 });
    this.next.push(this.clock + r() * WAYS[kind].every);
    this.still.push(-1);
    return id;
  }

  /** Is it keeping still because of somebody? */
  hushed(id: number): boolean { return this.still[id] > this.clock; }

  /** A noise or a fright: who is within `reach` m falls silent, those close by for longest. */
  disturb(x: number, z: number, reach: number): void {
    this.creatures.forEach((c, i) => {
      const far = Math.hypot(c.x - x, c.z - z) / reach;
      if (far < 1) this.still[i] = Math.max(this.still[i], this.clock + (5 + 22 * (1 - far)) * (0.7 + 0.6 * this.own[i].bold));
    });
  }

  /** Somebody goes by: at a walk only those at their feet mind, a runner is noticed from afar. */
  passing(x: number, z: number, speed: number): void {
    if (speed < 0.4) return;
    const fast = ramp(speed, 1.5, 5);
    this.creatures.forEach((c, i) => {
      const reach = WAYS[c.kind].shy * (0.18 + 0.82 * fast) * this.own[i].bold, far = Math.hypot(c.x - x, c.z - z) / reach;
      if (far < 1) this.still[i] = Math.max(this.still[i], this.clock + (4 + 10 * fast) * (1.5 - far) * (0.7 + 0.6 * this.own[i].bold));
    });
  }

  /** On by `dt` seconds: who begins to call. The list is the same one each time. */
  step(dt: number, s: LivingState): readonly Calling[] {
    const { calls, next, still, creatures, own, rand } = this;
    calls.length = 0;
    this.clock += Math.max(0, Math.min(0.25, dt));
    const now = this.clock;
    for (let i = 0; i < creatures.length; i++) {
      if (next[i] > now) continue;
      const { kind } = creatures[i], ways = WAYS[kind], much = awake(kind, s), o = own[i];
      // Asleep, or not to be heard: ask again soon, and not all of them at once.
      if (still[i] > now || much < 0.02 || (much < 0.35 && kind !== 'cricket' && rand() > much * 2)) { next[i] = Math.max(still[i], now) + 0.5 + rand() * 2; continue; }
      // The colder the slower, and a little lower.
      const chirps = kind === 'cricket' ? chirpsAMinute(s.warmth) / 60 : 0;
      if (kind === 'cricket' && chirps < 0.2) { next[i] = now + 3; continue; }
      calls.push({ creature: i, which: Math.floor(rand() * CALLS[kind]), gain: (0.55 + 0.45 * much) * (0.8 + 0.2 * rand()), rate: o.pitch * (kind === 'cricket' ? 1 + (s.warmth - 20) * 0.012 : 0.985 + rand() * 0.03) });
      next[i] = now + (kind === 'cricket' ? (o.pace * (0.97 + rand() * 0.06)) / chirps : ways.long + (ways.every * o.pace * (0.6 + 0.8 * rand())) / (0.35 + 0.65 * much));
      if (kind === 'cricket') continue;
      // The next of its kind lets it finish and then answers: frogs at once, birds after a breath.
      let near = -1, best = 60;
      for (let k = 0; k < creatures.length; k++) {
        if (k === i || creatures[k].kind !== kind) continue;
        const far = Math.hypot(creatures[k].x - creatures[i].x, creatures[k].z - creatures[i].z);
        if (next[k] < now + ways.long) next[k] = now + ways.long * (1 + 0.3 * rand());
        if (far < best) { best = far; near = k; }
      }
      const frog = kind === 'treeFrog' || kind === 'pondFrog';
      if (near >= 0 && rand() < (frog ? 0.75 : 0.45) * much) next[near] = Math.min(next[near], now + ways.long * (frog ? 1.05 : 1.3) + rand() * (frog ? 0.25 : 1.2));
    }
    return calls;
  }
}
