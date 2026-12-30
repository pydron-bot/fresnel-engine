/**
 * Worker-backed fixed-slot streaming controller for linear roads/corridors.
 * Generalized from `headstart/engine/src/ribbonStream.ts`:
 *  - Zero GPU allocations during driving; fixed slot pool per LOD level.
 *  - Never leaves a hole and never double-draws (old LOD hides only after replacement commits).
 *  - Enforces a main-thread per-frame commit budget (`budgetMs`, e.g. 2.0 ms).
 */
export interface RibbonLevel {
  /** Maximum distance (m) along the road shown by this level. */
  readonly to: number;
  /** Upper bound byte size of one built piece at this level. */
  readonly bytes: number;
}

export interface RibbonStreamOptions {
  readonly length: number;
  readonly piece: number;
  readonly levels: readonly RibbonLevel[];
  /** Kept distance behind camera as fraction of `to` (1.0 = symmetric; U-turns load nothing). */
  readonly behind?: number;
  /** Maximum concurrent worker builds in flight. */
  readonly concurrency?: number;
  /** Lead time ahead of travel direction in seconds of current speed. */
  readonly lead?: number;
}

export interface RibbonHost {
  build(piece: number, level: number, ticket: number): void;
  commit(piece: number, level: number, slot: number, data: ArrayBuffer): void;
  hide(level: number, slot: number): void;
  recycle(level: number, data: ArrayBuffer): void;
}

const NONE = -1;

export class RibbonStream {
  readonly count: number;
  readonly slots: readonly number[];
  readonly shownLevel: Int8Array;
  private readonly shownSlot: Int16Array;
  private readonly wanted: Int8Array;
  private readonly asked: Int8Array;
  private readonly ticketOf: Uint32Array;
  private readonly free: Int16Array[];
  private readonly freeCount: number[];
  private readonly ready: { ticket: number; piece: number; level: number; data: ArrayBuffer }[] = [];
  private readonly tickets = new Map<number, number>();
  private lo = 0;
  private hi = -1;
  private ticket = 1;
  private flying = 0;
  private at = NaN;
  private was = 1;
  private dirty = false;
  readonly stats = { asked: 0, committed: 0, dropped: 0, resident: 0, inFlight: 0, maxCommitMs: 0 };

  constructor(private readonly o: RibbonStreamOptions, private readonly host: RibbonHost) {
    this.count = Math.ceil(o.length / o.piece);
    this.shownLevel = new Int8Array(this.count).fill(NONE);
    this.shownSlot = new Int16Array(this.count).fill(NONE);
    this.wanted = new Int8Array(this.count).fill(NONE);
    this.asked = new Int8Array(this.count).fill(NONE);
    this.ticketOf = new Uint32Array(this.count);
    this.slots = o.levels.map((l, i) => 2 * Math.ceil((l.to - (i ? o.levels[i - 1].to : 0)) / o.piece) + 8);
    this.free = this.slots.map((n) => Int16Array.from({ length: n }, (_, i) => n - 1 - i));
    this.freeCount = [...this.slots];
  }

  private levelAt(d: number, had: number): number {
    const { levels, piece } = this.o;
    for (let l = 0; l < levels.length; l++) {
      if (d <= levels[l].to + (had === l ? piece * 0.25 : 0)) return l;
    }
    return NONE;
  }

  private plan(s: number, way: number, speed: number): void {
    const { piece, levels } = this.o;
    const far = levels[levels.length - 1].to;
    const behind = this.o.behind ?? 1;
    const lead = (this.o.lead ?? 4) * Math.max(0, speed);
    const back = far * behind + piece;
    const front = far + piece + lead;
    const a = Math.max(0, Math.floor((s - (way > 0 ? back : front)) / piece));
    const b = Math.min(this.count - 1, Math.floor((s + (way > 0 ? front : back)) / piece));
    for (let i = this.lo; i <= this.hi; i++) if (i < a || i > b) this.drop(i);
    this.lo = a;
    this.hi = b;
    for (let i = a; i <= b; i++) {
      const from = i * piece;
      const to = from + piece;
      let d = s < from ? from - s : s > to ? s - to : 0;
      if ((from + to) * 0.5 > s === way > 0) d = Math.max(0, d - lead);
      else d /= behind;
      const l = this.levelAt(d, this.wanted[i]);
      if (l === NONE) {
        if (this.shownLevel[i] !== NONE || this.wanted[i] !== NONE) this.drop(i);
      } else {
        this.wanted[i] = l;
      }
    }
  }

  private drop(i: number): void {
    this.wanted[i] = NONE;
    this.asked[i] = NONE;
    this.ticketOf[i] = 0;
    if (this.shownLevel[i] !== NONE) this.put(i);
  }

  private put(i: number): void {
    const l = this.shownLevel[i];
    const slot = this.shownSlot[i];
    this.host.hide(l, slot);
    this.free[l][this.freeCount[l]++] = slot;
    this.shownLevel[i] = NONE;
    this.shownSlot[i] = NONE;
    this.stats.resident--;
  }

  private ask(s: number, way: number): void {
    const maxFly = this.o.concurrency ?? 4;
    if (this.flying >= maxFly) return;
    const { piece } = this.o;
    const picks: { i: number; score: number; level: number }[] = [];
    for (let i = this.lo; i <= this.hi; i++) {
      const w = this.wanted[i];
      if (w === NONE || w === this.shownLevel[i] || w === this.asked[i]) continue;
      const mid = (i + 0.5) * piece;
      const d = Math.abs(mid - s);
      const ahead = (mid > s) === (way > 0);
      // Prioritize closest holes first, then ahead upgrades, then behind.
      const hole = this.shownLevel[i] === NONE ? 0 : 50_000;
      picks.push({ i, level: w, score: hole + w * 4000 + d * (ahead ? 0.8 : 1.3) });
    }
    picks.sort((p, q) => p.score - q.score);
    for (const p of picks) {
      if (this.flying >= maxFly) break;
      const t = this.ticket++;
      this.asked[p.i] = p.level;
      this.ticketOf[p.i] = t;
      this.tickets.set(t, p.i);
      this.flying++;
      this.stats.asked++;
      this.host.build(p.i, p.level, t);
    }
    this.stats.inFlight = this.flying;
  }

  arrived(ticket: number, level: number, data: ArrayBuffer): void {
    const piece = this.tickets.get(ticket);
    if (piece === undefined) {
      this.flying = Math.max(0, this.flying - 1);
      this.host.recycle(level, data);
      return;
    }
    this.tickets.delete(ticket);
    this.ready.push({ ticket, piece, level, data });
  }

  tick(s: number, way: number, speed: number, budgetMs = 2.0, now: () => number = () => performance.now()): number {
    const t0 = now();
    const { piece } = this.o;
    if (!(Math.abs(s - this.at) < piece * 0.125) || way !== this.was) {
      this.at = s;
      this.was = way;
      this.plan(s, way, speed);
      this.dirty = true;
    }
    let done = 0;
    if (this.ready.length) {
      const until = t0 + budgetMs;
      do {
        const r = this.ready.shift()!;
        this.flying = Math.max(0, this.flying - 1);
        this.dirty = true;
        if (this.ticketOf[r.piece] !== r.ticket) {
          this.stats.dropped++;
        } else if (this.freeCount[r.level] === 0) {
          this.stats.dropped++;
          this.asked[r.piece] = NONE;
        } else {
          const slot = this.free[r.level][--this.freeCount[r.level]];
          this.host.commit(r.piece, r.level, slot, r.data);
          if (this.shownLevel[r.piece] !== NONE) this.put(r.piece);
          this.shownLevel[r.piece] = r.level;
          this.shownSlot[r.piece] = slot;
          this.asked[r.piece] = NONE;
          this.stats.resident++;
          this.stats.committed++;
          done++;
        }
        this.host.recycle(r.level, r.data);
      } while (this.ready.length && now() < until);
    }
    if (this.dirty) {
      this.ask(s, way);
      this.dirty = false;
    }
    this.stats.inFlight = this.flying;
    const ms = now() - t0;
    if (ms > this.stats.maxCommitMs) this.stats.maxCommitMs = ms;
    return ms;
  }

  /** Force a full re-plan on teleport / start-at-town. */
  reset(): void {
    for (let i = this.lo; i <= this.hi; i++) this.drop(i);
    this.at = NaN;
    this.dirty = true;
  }
}
