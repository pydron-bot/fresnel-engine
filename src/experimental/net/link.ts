/** A connection in memory that behaves like a bad one (`MemoryLink`): for tests and for trying a game out alone. */

export interface MemoryLinkOptions {
  /** One way, ms. */
  delay?: number;
  /** Up to so much more, ms: messages overtake each other. */
  jitter?: number;
  /** Share of messages that never arrive, and that arrive twice. */
  loss?: number;
  twice?: number;
  seed?: number;
}

/** mulberry32 */
function seeded(a: number): () => number {
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

export class MemoryLink {
  /** ms */
  now = 0;
  readonly sent = { messages: 0, bytes: 0, lost: 0 };
  /** Nothing gets through while this is set. */
  down = false;
  private waiting: { at: number; order: number; bytes: Uint8Array; to: (bytes: Uint8Array) => void }[] = [];
  private readonly random: () => number;
  constructor(private readonly o: MemoryLinkOptions = {}) {
    this.random = seeded(o.seed ?? 1);
  }

  /** One direction: what is given to the function reaches `to` later, or doesn't. */
  to(to: (bytes: Uint8Array) => void): (bytes: Uint8Array) => void {
    const { delay = 0, jitter = 0, loss = 0, twice = 0 } = this.o;
    return (bytes) => {
      const { sent } = this;
      sent.messages++;
      sent.bytes += bytes.length;
      // The same number of random numbers whatever happens, so that one message lost changes nothing for the next.
      const [a, b, c, d] = [this.random(), this.random(), this.random(), this.random()];
      if (this.down || a < loss) return void sent.lost++;
      this.waiting.push({ at: this.now + delay + b * jitter, order: sent.messages, bytes: bytes.slice(), to });
      if (c < twice) this.waiting.push({ at: this.now + delay + d * jitter, order: sent.messages, bytes: bytes.slice(), to });
    };
  }
  /** Time goes on by `ms`, and what is due arrives. */
  advance(ms: number): void {
    this.now += ms;
    const due = this.waiting.filter((m) => m.at <= this.now).sort((a, b) => a.at - b.at || a.order - b.order);
    this.waiting = this.waiting.filter((m) => m.at > this.now);
    for (const m of due) m.to(m.bytes);
  }
}
