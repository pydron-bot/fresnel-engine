/**
 * The last minute of something as bytes (`src/experimental/rewind/stateTape.ts`): a whole state every so often, and in between only what
 * is different from the one before. What stands still costs next to nothing. Any state comes back bit for bit.
 *
 * A state is made of records as `StateWriter` packs them: eight bytes that say what and how long, then the numbers. Each
 * record is held against the one in the same place before, so that one which grows doesn't shift the others.
 */
export interface StateTapeOptions {
  /** So many states at most (default 3600: a minute at 60 a second). */
  readonly most?: number;
  /** One in so many is whole (default 30). Fewer take less room, and going back takes longer. */
  readonly whole?: number;
  /** Bytes at most (default 60 MB). The oldest go first. */
  readonly budget?: number;
}

/** From one whole state to the next. */
interface Run { first: number; whole: Uint8Array; changes: Uint8Array[]; bytes: number }

const pad = (n: number): number => (n + 7) & ~7;
const SIZE = [8, 4, 1];
/** How long a record's numbers are, by its two heading numbers. */
const lengthOf = (type: number, count: number): number => pad(count * SIZE[type]);

export class StateTape {
  /** Bytes it holds now. */
  bytes = 0;
  private readonly most: number;
  private readonly whole: number;
  private readonly budget: number;
  private readonly runs: Run[] = [];
  private next = 0;
  private last: Uint8Array | null = null;
  private room = new Uint8Array(1 << 16);
  /** The last one read, so that the one after it is one step away. */
  private read: { at: number; bytes: Uint8Array } | null = null;

  constructor(options: StateTapeOptions = {}) {
    this.most = Math.max(2, Math.floor(options.most ?? 3600));
    this.whole = Math.max(1, Math.floor(options.whole ?? 30));
    this.budget = options.budget ?? 60e6;
    if (!(this.budget > 0)) throw new RangeError('StateTape: a budget is a number of bytes');
  }

  /** The number of the oldest one it has, and of the one after the newest. */
  get first(): number { return this.runs[0]?.first ?? this.next; }
  get end(): number { return this.next; }

  /** Keep this one; the bytes are the tape's from now on. Returns its number. */
  push(state: Uint8Array): number {
    if (state.byteOffset % 8 || state.length % 8) throw new RangeError('StateTape: a state lies on eight bytes');
    let run = this.runs[this.runs.length - 1];
    if (!this.last || !run || run.changes.length + 1 >= this.whole) {
      this.runs.push((run = { first: this.next, whole: state, changes: [], bytes: state.length }));
      this.bytes += state.length;
    } else {
      const change = this.pack(this.last, state);
      run.changes.push(change);
      run.bytes += change.length;
      this.bytes += change.length;
    }
    this.last = state;
    // A run goes when all of it is too old. At least the newest stays.
    while (this.runs.length > 1 && (this.bytes > this.budget || this.next + 1 - this.runs[1].first >= this.most)) this.bytes -= this.runs.shift()!.bytes;
    return this.next++;
  }

  /** State number `at`, as it was. Yours to read, not to write to. */
  get(at: number): Uint8Array {
    if (!Number.isInteger(at) || at < this.first || at >= this.next) throw new RangeError(`StateTape: it has ${this.first} to ${this.next - 1}, not ${at}`);
    if (at === this.next - 1) return this.last!;
    let r = this.runs.length - 1;
    while (this.runs[r].first > at) r--;
    const run = this.runs[r], near = this.read;
    let from = run.first, bytes = run.whole;
    if (near && near.at >= from && near.at <= at) ({ at: from, bytes } = near);
    for (; from < at; from++) bytes = this.unpack(bytes, run.changes[from - run.first]);
    this.read = { at, bytes };
    return bytes;
  }

  /** Forget everything after number `at`: it goes on from there. */
  cut(at: number): void {
    const state = this.get(at);
    while (this.runs[this.runs.length - 1].first > at) this.bytes -= this.runs.pop()!.bytes;
    const run = this.runs[this.runs.length - 1];
    for (const c of run.changes.splice(at - run.first)) { run.bytes -= c.length; this.bytes -= c.length; }
    this.last = state;
    this.next = at + 1;
    this.read = null;
  }

  clear(): void {
    this.runs.length = 0;
    this.bytes = 0;
    this.last = this.read = null;
  }

  /**
   * What is different, eight bytes at a time: how many are the same, then which of the eight differ, then those. The upper
   * bytes of a number that only moves a little are the same, and take no room.
   */
  private pack(old: Uint8Array, now: Uint8Array): Uint8Array {
    // At worst: nine bytes for each eight, and a record's heading.
    if (this.room.length < now.length * 2 + 64) this.room = new Uint8Array(now.length * 2 + 64);
    const out = this.room, a = new Uint32Array(old.buffer, old.byteOffset, old.length >> 2), b = new Uint32Array(now.buffer, now.byteOffset, now.length >> 2);
    let o = 0, same = 0, i = 0, k = 0;
    const count = (n: number): void => { while (n > 127) { out[o++] = (n & 127) | 128; n >>>= 7; } out[o++] = n; };
    count(now.length >> 3);
    while (k < b.length) {
      const long = lengthOf(b[k], b[k + 1]) >> 2, had = i < a.length ? lengthOf(a[i], a[i + 1]) >> 2 : 0, headed = i < a.length;
      for (let w = 0; w < long + 2; w += 2) {
        const there = headed && w < had + 2, lo = b[k + w] ^ (there ? a[i + w] : 0), hi = b[k + w + 1] ^ (there ? a[i + w + 1] : 0);
        if (!lo && !hi) { same++; continue; }
        count(same);
        same = 0;
        const at = o++;
        let which = 0;
        for (let n = 0; n < 4; n++) { const v = (lo >>> (n * 8)) & 255; if (v) { which |= 1 << n; out[o++] = v; } }
        for (let n = 0; n < 4; n++) { const v = (hi >>> (n * 8)) & 255; if (v) { which |= 16 << n; out[o++] = v; } }
        out[at] = which;
      }
      k += long + 2;
      if (headed) i += had + 2;
    }
    return out.slice(0, o);
  }

  private unpack(old: Uint8Array, change: Uint8Array): Uint8Array {
    let p = 0;
    const count = (): number => { let n = 0, s = 0, c = 0; do { c = change[p++]; n |= (c & 127) << s; s += 7; } while (c & 128); return n; };
    const words = count(), now = new Uint8Array(words * 8), a = new Uint32Array(old.buffer, old.byteOffset, old.length >> 2), b = new Uint32Array(now.buffer);
    let same = p < change.length ? count() : Infinity, i = 0, k = 0;
    const word = (w: number, there: boolean): void => {
      let lo = there ? a[i + w] : 0, hi = there ? a[i + w + 1] : 0;
      if (same > 0) same--;
      else {
        const which = change[p++];
        for (let n = 0; n < 4; n++) if (which & (1 << n)) lo ^= change[p++] << (n * 8);
        for (let n = 0; n < 4; n++) if (which & (16 << n)) hi ^= change[p++] << (n * 8);
        same = p < change.length ? count() : Infinity;
      }
      b[k + w] = lo;
      b[k + w + 1] = hi;
    };
    while (k < b.length) {
      const headed = i < a.length, had = headed ? lengthOf(a[i], a[i + 1]) >> 2 : 0;
      word(0, headed);
      const long = lengthOf(b[k], b[k + 1]) >> 2;
      for (let w = 2; w < long + 2; w += 2) word(w, headed && w < had + 2);
      k += long + 2;
      if (headed) i += had + 2;
    }
    return now;
  }
}
