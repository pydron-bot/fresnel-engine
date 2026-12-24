/**
 * Paces the unexpected (9.0): which surprise comes next, when, and what is running now. No three.js and no game in it:
 * a game registers events, each with a weight for how well it suits this moment and a `start` that stages it.
 *
 * - **Tracks.** A game sets how many events of a sort may run at once and how long the quiet between them is: one big
 *   thing at a time, and small ones more often.
 * - **Pacing.** The gap to the next event is drawn when the last one ends. {@link EventDirector.excite} says how busy
 *   the player is; a busy player gets no big surprise on top. {@link EventDirector.held} stops the clocks (a mission).
 * - **Memory.** An event keeps off for its `cooldown`, then comes back slowly; its `group` is unlikely straight after
 *   itself; one never seen is favoured. {@link EventDirector.save} carries that over to the next map or visit.
 * - **Repeatable.** Every choice comes from one seeded generator, so the same seed and the same moments give the same
 *   evening.
 * - **Cheap.** Weights are asked for only when an event is due, and at most one event is staged per step.
 */

export interface EventRun<C> {
  /** One step. False when it is over. */
  step(dt: number, ctx: C): boolean;
  /** It is over, or was cut short: put everything back. Called exactly once. */
  end?(ctx: C, why: EventEnd): void;
  /** How much is going on, 0..1 (for music). Default 0.5. */
  readonly intensity?: number;
}

/** `over`: it ran its course. `cut`: the game stopped it. `replaced`: another was started in its place. */
export type EventEnd = 'over' | 'cut' | 'replaced';

export interface EventSpec<C> {
  readonly id: string;
  /** Which track it runs on (default: the first). */
  readonly track?: string;
  /** Events alike: one is unlikely straight after another of its group. */
  readonly group?: string;
  /** At least this long before it comes again, s (default 900). */
  readonly cooldown?: number;
  /** How well it suits this moment; 0 or less, it can't happen. 1 is ordinary. */
  weight(ctx: C): number;
  /** Stage it. Null when there is nowhere for it just now: another is tried. */
  start(ctx: C, rand: () => number): EventRun<C> | null;
}

export interface EventTrack {
  readonly name: string;
  /** Seconds of quiet between two, least and most. */
  readonly gap: readonly [number, number];
  /** How many may run at once (default 1). */
  readonly max?: number;
  /** It keeps coming however busy the player is (default false). */
  readonly always?: boolean;
}

export interface EventDirectorOptions {
  readonly seed?: number;
  readonly tracks?: readonly EventTrack[];
  /** Seconds before the first event of a track, as a share of its gap (default 0.4). */
  readonly first?: number;
  /** How long until a player left alone has calmed down, s (default 40). */
  readonly calmDown?: number;
}

export interface EventNotice {
  readonly kind: 'started' | 'ended';
  readonly id: string;
  readonly why?: EventEnd;
}

export interface LiveEvent<C> {
  readonly id: string;
  readonly track: string;
  readonly run: EventRun<C>;
  /** Seconds since it started. */
  age: number;
}

export interface EventMemory {
  clock: number;
  rng: number;
  last: string | null;
  seen: Record<string, { at: number; times: number }>;
}

const DEFAULT_TRACKS: readonly EventTrack[] = [{ name: 'main', gap: [80, 170] }];
/** Busier than this, and only an `always` track starts anything. */
const TOO_BUSY = 0.5;
/** Nothing suited: ask again after this, s. */
const ASK_AGAIN = 5;

export class EventDirector<C> {
  readonly specs = new Map<string, EventSpec<C>>();
  readonly live: LiveEvent<C>[] = [];
  /** Seconds the clocks have run. */
  clock = 0;
  /** The clocks stand still and nothing starts; what is running goes on. */
  held = false;
  private busy = 0;
  private rng: number;
  private last: string | null = null;
  private seen: EventMemory['seen'] = {};
  private readonly tracks: readonly EventTrack[];
  private readonly due: number[];
  private readonly calmDown: number;
  private readonly listeners = new Set<(n: EventNotice) => void>();

  constructor(options: EventDirectorOptions = {}) {
    this.tracks = options.tracks ?? DEFAULT_TRACKS;
    if (this.tracks.length === 0) throw Error('An EventDirector needs a track.');
    this.rng = (options.seed ?? 1) >>> 0;
    this.calmDown = options.calmDown ?? 40;
    this.due = this.tracks.map((t) => this.gapOf(t) * (options.first ?? 0.4));
  }

  readonly rand = (): number => {
    this.rng = (Math.imul(this.rng, 1664525) + 1013904223) >>> 0;
    return this.rng / 4294967296;
  };

  /** Add events. A second one of the same id is a mistake. */
  register(...specs: readonly EventSpec<C>[]): this {
    for (const s of specs) {
      if (this.specs.has(s.id)) throw Error(`There is already an event "${s.id}".`);
      if (s.track !== undefined && !this.tracks.some((t) => t.name === s.track)) throw Error(`Event "${s.id}" is on a track "${s.track}" that this director doesn't have.`);
      this.specs.set(s.id, s);
    }
    return this;
  }

  /** Hear of every start and end. Returns how to stop. */
  listen(fn: (n: EventNotice) => void): () => void {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  /** The player has their hands full, 0..1 (a police chase, a fight). It wears off by itself. */
  excite(amount: number): void {
    this.busy = Math.max(this.busy, Math.min(1, amount));
  }

  /** How busy the player is, 0..1. */
  get excitement(): number {
    return this.busy;
  }

  /** How much is going on in the liveliest event running, 0..1. */
  get intensity(): number {
    let most = 0;
    for (const l of this.live) most = Math.max(most, l.run.intensity ?? 0.5);
    return most;
  }

  isLive(id: string): boolean {
    return this.live.some((l) => l.id === id);
  }

  /** Its weight now with what happened lately counted in; 0 when it can't come. */
  weightOf(id: string, ctx: C): number {
    const spec = this.specs.get(id);
    if (!spec || this.isLive(id)) return 0;
    const was = this.seen[id];
    const cooldown = spec.cooldown ?? 900;
    let memory = 1.6;
    if (was) {
      const since = this.clock - was.at;
      if (since < cooldown) return 0;
      memory = Math.min(1, 0.25 + (0.75 * (since - cooldown)) / cooldown);
    }
    const base = spec.weight(ctx);
    if (!(base > 0)) return 0;
    const before = this.last === null ? undefined : this.specs.get(this.last)?.group;
    return base * memory * (spec.group !== undefined && spec.group === before ? 0.35 : 1);
  }

  step(dt: number, ctx: C): void {
    this.busy = Math.max(0, this.busy - dt / this.calmDown);
    for (let i = this.live.length - 1; i >= 0; i--) {
      const l = this.live[i];
      l.age += dt;
      if (!l.run.step(dt, ctx)) this.finish(l, ctx, 'over');
    }
    if (this.held) return;
    this.clock += dt;
    for (let k = 0; k < this.tracks.length; k++) {
      const track = this.tracks[k];
      if (this.countOn(track.name) >= (track.max ?? 1)) continue;
      if (this.busy > TOO_BUSY && !track.always) continue;
      this.due[k] -= dt;
      if (this.due[k] > 0) continue;
      this.due[k] = this.startOne(track, ctx) ? this.gapOf(track) : ASK_AGAIN;
      return;
    }
  }

  /** Start this one now, whatever its weight (a debug menu, a script). It takes the place of the oldest on a full track. */
  force(id: string, ctx: C): boolean {
    const spec = this.specs.get(id);
    if (!spec) return false;
    const running = this.live.find((l) => l.id === id);
    if (running) this.finish(running, ctx, 'replaced');
    const track = this.trackOf(spec);
    if (this.countOn(track.name) >= (track.max ?? 1)) this.finish(this.live.find((l) => l.track === track.name)!, ctx, 'replaced');
    return this.begin(spec, ctx);
  }

  /** Stop one, or all of them. */
  cut(ctx: C, id?: string): void {
    for (const l of [...this.live]) if (id === undefined || l.id === id) this.finish(l, ctx, 'cut');
  }

  /** What happened when, and the generator: `restore` it, and this goes on as if it had never stopped. */
  save(): EventMemory {
    return { clock: this.clock, rng: this.rng, last: this.last, seen: structuredClone(this.seen) };
  }

  restore(m: EventMemory): void {
    this.clock = m.clock;
    this.rng = m.rng >>> 0;
    this.last = m.last;
    this.seen = structuredClone(m.seen);
  }

  private countOn(track: string): number {
    let n = 0;
    for (const l of this.live) if (l.track === track) n++;
    return n;
  }

  private trackOf(spec: EventSpec<C>): EventTrack {
    return this.tracks.find((t) => t.name === spec.track) ?? this.tracks[0];
  }

  private gapOf(t: EventTrack): number {
    return t.gap[0] + this.rand() * (t.gap[1] - t.gap[0]);
  }

  /** One of the track's events by weight. The first drawn that finds nowhere to be is out, and another is due soon. */
  private startOne(track: EventTrack, ctx: C): boolean {
    let total = 0;
    const could: { spec: EventSpec<C>; w: number }[] = [];
    for (const spec of this.specs.values()) {
      if (this.trackOf(spec) !== track) continue;
      const w = this.weightOf(spec.id, ctx);
      if (w > 0) {
        could.push({ spec, w });
        total += w;
      }
    }
    if (could.length === 0) return false;
    let pick = this.rand() * total;
    const chosen = could.find((c) => (pick -= c.w) <= 0) ?? could[could.length - 1];
    return this.begin(chosen.spec, ctx);
  }

  private begin(spec: EventSpec<C>, ctx: C): boolean {
    const run = spec.start(ctx, this.rand);
    if (!run) return false;
    this.live.push({ id: spec.id, track: this.trackOf(spec).name, run, age: 0 });
    this.seen[spec.id] = { at: this.clock, times: (this.seen[spec.id]?.times ?? 0) + 1 };
    this.last = spec.id;
    this.tell({ kind: 'started', id: spec.id });
    return true;
  }

  private finish(l: LiveEvent<C>, ctx: C, why: EventEnd): void {
    const at = this.live.indexOf(l);
    if (at < 0) return;
    this.live.splice(at, 1);
    l.run.end?.(ctx, why);
    // The quiet starts when it is over, not when it began.
    const k = this.tracks.findIndex((t) => t.name === l.track);
    this.due[k] = Math.max(this.due[k], this.gapOf(this.tracks[k]));
    this.tell({ kind: 'ended', id: l.id, why });
  }

  private tell(n: EventNotice): void {
    for (const fn of this.listeners) fn(n);
  }
}
