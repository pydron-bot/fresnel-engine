/**
 * PROTOTYPE of a proposed engine module: pieces of a long road (or river, or railway), each at one of a few levels of
 * detail, built in workers and put into fixed slots. Nothing is made or thrown away while driving. A piece keeps its
 * old level on screen until the new one is in its slot, so there is never a hole and never two at once.
 */
export interface RibbonLevel { /** Shown to this distance, m. */ readonly to: number; /** Floats/bytes one piece takes at most. */ readonly bytes: number }
export interface RibbonStreamOptions {
  readonly length: number; readonly piece: number; readonly levels: readonly RibbonLevel[];
  /** How far behind pieces are kept, as a part of `to` (1: the same both ways, so turning round loads nothing). */
  readonly behind?: number;
  readonly concurrency?: number;
  /** Ask for a piece this many seconds of driving before it is due. */
  readonly lead?: number;
}
export interface RibbonHost {
  /** Have `piece` built at `level` into a buffer (a worker). Answer with `stream.arrived(ticket, buffer)`. */
  build(piece: number, level: number, ticket: number): void;
  /** Copy what arrived into slot `slot` of `level` and show it there. */
  commit(piece: number, level: number, slot: number, data: ArrayBuffer): void;
  hide(level: number, slot: number): void;
  /** The buffer is free again. */
  recycle(level: number, data: ArrayBuffer): void;
}
const NONE = -1;
export class RibbonStream {
  readonly count: number; readonly slots: readonly number[];
  readonly shownLevel: Int8Array; private readonly shownSlot: Int16Array;
  private readonly wanted: Int8Array; private readonly asked: Int8Array; private readonly ticketOf: Uint32Array;
  private readonly free: Int16Array[]; private readonly freeCount: number[];
  private readonly ready: { ticket: number; piece: number; level: number; data: ArrayBuffer }[] = [];
  private readonly tickets = new Map<number, number>();
  private lo = 0; private hi = -1; private ticket = 1; private flying = 0; private at = NaN; private was = 1; private late = false;
  readonly stats = { asked: 0, committed: 0, dropped: 0, resident: 0 };
  constructor(private readonly o: RibbonStreamOptions, private readonly host: RibbonHost) {
    this.count = Math.ceil(o.length / o.piece);
    this.shownLevel = new Int8Array(this.count).fill(NONE); this.shownSlot = new Int16Array(this.count).fill(NONE);
    this.wanted = new Int8Array(this.count).fill(NONE); this.asked = new Int8Array(this.count).fill(NONE); this.ticketOf = new Uint32Array(this.count);
    // As many slots as can be wanted at once, and a few more: what is shown stays until what replaces it is there.
    this.slots = o.levels.map((l, i) => 2 * Math.ceil((l.to - (i ? o.levels[i - 1].to : 0)) / o.piece) + 6);
    this.free = this.slots.map((n) => Int16Array.from({ length: n }, (_, i) => n - 1 - i)); this.freeCount = [...this.slots];
  }
  private levelAt(d: number, had: number): number {
    const { levels, piece } = this.o;
    for (let l = 0; l < levels.length; l++) if (d <= levels[l].to + (had === l ? piece * 0.25 : 0)) return l;
    return NONE;
  }
  private plan(s: number, way: number, speed: number): void {
    const { piece, levels } = this.o, far = levels[levels.length - 1].to, behind = this.o.behind ?? 1, lead = (this.o.lead ?? 4) * speed;
    const back = far * behind + piece, front = far + piece + lead;
    const a = Math.max(0, Math.floor((s - (way > 0 ? back : front)) / piece)), b = Math.min(this.count - 1, Math.floor((s + (way > 0 ? front : back)) / piece));
    for (let i = this.lo; i <= this.hi; i++) if (i < a || i > b) this.drop(i);
    this.lo = a; this.hi = b;
    for (let i = a; i <= b; i++) {
      const from = i * piece, to = from + piece;
      let d = s < from ? from - s : s > to ? s - to : 0;
      if ((from + to) / 2 > s === way > 0) d = Math.max(0, d - lead); else d /= behind;
      const l = this.levelAt(d, this.wanted[i]);
      if (l === NONE) { if (this.shownLevel[i] !== NONE || this.wanted[i] !== NONE) this.drop(i); } else this.wanted[i] = l;
    }
  }
  private drop(i: number): void {
    this.wanted[i] = NONE; this.asked[i] = NONE; this.ticketOf[i] = 0;
    if (this.shownLevel[i] !== NONE) this.put(i);
  }
  private put(i: number): void {
    const l = this.shownLevel[i], slot = this.shownSlot[i];
    this.host.hide(l, slot); this.free[l][this.freeCount[l]++] = slot; this.shownLevel[i] = this.shownSlot[i] = NONE; this.stats.resident--;
  }
  /** Once a frame. `budgetMs`: how long pieces that arrived may take to be put in place (one always may). */
  tick(s: number, way: number, speed: number, budgetMs: number, now: () => number): number {
    const { piece } = this.o;
    if (!(Math.abs(s - this.at) < piece / 8) || way !== this.was) { this.at = s; this.was = way; this.plan(s, way, speed); this.late = true; }
    let done = 0;
    if (this.ready.length) {
      const until = now() + budgetMs;
      do {
        const r = this.ready.shift()!;
        this.flying--; this.late = true;
        if (this.ticketOf[r.piece] !== r.ticket) this.stats.dropped++;
        else if (this.freeCount[r.level] === 0) { this.stats.dropped++; this.asked[r.piece] = NONE; }
        else {
          const slot = this.free[r.level][--this.freeCount[r.level]];
          this.host.commit(r.piece, r.level, slot, r.data);
          if (this.shownLevel[r.piece] !== NONE) this.put(r.piece);
          this.shownLevel[r.piece] = r.level; this.shownSlot[r.piece] = slot; this.asked[r.piece] = NONE; this.stats.resident++; this.stats.committed++; done++;
        }
        this.host.recycle(r.level, r.data);
      } while (this.ready.length && now() < until);
    }
    if (this.late) this.ask(s, way);
    return done;
  }
  private ask(s: number, way: number): void {
    this.late = false;
    const most = this.o.concurrency ?? 4, mid = Math.max(this.lo, Math.min(this.hi, Math.floor(s / this.o.piece)));
    for (let k = 0; this.flying < most && (mid + k <= this.hi || mid - k >= this.lo); k++) for (let side = 0; side < (k ? 2 : 1); side++) {
      const i = mid + (side ? -k : k) * way;
      if (i < this.lo || i > this.hi || this.flying >= most) continue;
      const l = this.wanted[i];
      if (l === NONE || this.shownLevel[i] === l || this.asked[i] === l) continue;
      this.asked[i] = l; this.ticketOf[i] = this.ticket; this.tickets.set(this.ticket, i * 8 + l); this.flying++; this.stats.asked++;
      this.host.build(i, l, this.ticket++);
    }
  }
  /** From the worker's message, at any time: nothing is shown before the next {@link tick}. */
  arrived(ticket: number, data: ArrayBuffer): void {
    const t = this.tickets.get(ticket)!; this.tickets.delete(ticket);
    this.ready.push({ ticket, piece: t >> 3, level: t & 7, data });
  }
  get inFlight(): number { return this.flying; }
  wantedLevel(i: number): number { return this.wanted[i]; }
}
