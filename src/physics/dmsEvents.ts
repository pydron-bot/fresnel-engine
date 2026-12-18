/**
 * DMS event log (`src/physics/dmsEvents.ts`): what the supervisor did and why — behaviors starting and ending
 * with their reason ("balance → catchFall: pelvis 0.45 m < 0.48 m", "getUp ended: timed out upright after
 * 3.2 s, handed over unsettled"), messages received, and balance state changes. A fixed-size ring buffer; reading
 * it allocates, writing only allocates the event itself (transitions are rare: a few per second at most).
 */
import type { DmsBehaviorName } from './dmsCore';

export type DmsEventKind = 'start' | 'end' | 'message' | 'balance';

export interface DmsEvent {
  /** Supervisor step index (fixed steps since construction). */
  readonly step: number;
  /** Simulated time (s). */
  readonly time: number;
  readonly kind: DmsEventKind;
  /** The behavior that started / ended (`start` / `end`), or `balance` for balance state changes. */
  readonly behavior?: DmsBehaviorName;
  /** Message type (`message`) or the new balance state (`balance`). */
  readonly what?: string;
  /** Why. */
  readonly reason: string;
}

/** One line: `12.35s  start  getUp — catchFall settled`. */
export function formatDmsEvent(e: DmsEvent): string {
  const head = e.kind === 'message' ? `message ${e.what}` : e.kind === 'balance' ? `balance → ${e.what}` : `${e.kind} ${e.behavior}`;
  return `${e.time.toFixed(2)}s  ${head}${e.reason ? ` — ${e.reason}` : ''}`;
}

export class DmsEventLog {
  private readonly buf: (DmsEvent | undefined)[];
  private head = 0;
  private count = 0;
  private readonly listeners = new Set<(e: DmsEvent) => void>();

  constructor(readonly capacity = 512) {
    this.buf = new Array(Math.max(1, capacity));
  }

  push(e: DmsEvent): void {
    this.buf[this.head] = e;
    this.head = (this.head + 1) % this.buf.length;
    if (this.count < this.buf.length) this.count++;
    for (const l of this.listeners) l(e);
  }

  /** Every retained event, oldest first. */
  all(): DmsEvent[] {
    const out: DmsEvent[] = [];
    const n = this.buf.length;
    for (let i = 0; i < this.count; i++) out.push(this.buf[(this.head - this.count + i + n) % n]!);
    return out;
  }

  /** The last `n` events, oldest first. */
  last(n: number): DmsEvent[] {
    const a = this.all();
    return a.slice(Math.max(0, a.length - n));
  }

  /** Events at or after supervisor step `step`. */
  since(step: number): DmsEvent[] {
    return this.all().filter((e) => e.step >= step);
  }

  get size(): number {
    return this.count;
  }

  clear(): void {
    this.count = 0;
    this.head = 0;
    this.buf.fill(undefined);
  }

  /** Listen for new events; returns an unsubscribe function. */
  onEvent(listener: (e: DmsEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
