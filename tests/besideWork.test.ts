/** Work beside the page (`src/experimental/besideWork.ts`), and everything that can go wrong with a worker. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { inSteps, type Steps } from '../src/index';
import { BesideWork, buffersIn, serveBeside } from '../src/experimental/besideWork';

const log: string[] = [];
const jobs = {
  *squares(n: number): Steps<{ all: Float32Array; sum: number }> {
    const all = new Float32Array(n);
    let sum = 0;
    for (let i = 0; i < n; i++) {
      sum += all[i] = i * i;
      if (i % 100 === 99) yield 'squares';
    }
    return { all, sum };
  },
  *long(name: string): Steps<string> {
    try {
      for (;;) {
        for (const until = performance.now() + 3; performance.now() < until; );
        log.push(name);
        yield 'on and on';
      }
    } finally {
      log.push(`${name} cleaned up`);
    }
  },
  *broken(): Steps<number> {
    yield 'something';
    throw new Error('no such hill');
  },
};
/** A worker in this thread that clones and hands over as a real one does. `mood`: how it misbehaves. */
class FakeWorker {
  static made = 0;
  static ended = 0;
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  onmessageerror: (() => void) | null = null;
  private gone = false;
  private readonly inside: { postMessage(m: unknown, t?: Transferable[]): void; onmessage: ((e: MessageEvent) => void) | null } = {
    onmessage: null,
    postMessage: (m, t) => {
      const data = structuredClone(m, { transfer: t as ArrayBuffer[] });
      queueMicrotask(() => !this.gone && this.onmessage?.({ data } as MessageEvent));
    },
  };
  constructor(private readonly mood: 'well' | 'mute' | 'no start' = 'well') {
    FakeWorker.made++;
    serveBeside(jobs, this.inside);
    if (mood === 'no start') setTimeout(() => this.onerror?.({ message: 'blocked by the page’s policy' } as ErrorEvent), 0);
  }
  postMessage(m: unknown): void {
    const data = structuredClone(m);
    if (this.mood === 'well') queueMicrotask(() => !this.gone && this.inside.onmessage?.({ data } as MessageEvent));
  }
  terminate(): void {
    this.gone = true;
    FakeWorker.ended++;
  }
}
const make = (mood?: 'well' | 'mute' | 'no start', o = {}) => new BesideWork<typeof jobs>(() => new FakeWorker(mood) as unknown as Worker, o);
beforeEach(() => {
  FakeWorker.made = FakeWorker.ended = log.length = 0;
});
afterEach(() => void vi.useRealTimers());

describe('BesideWork', () => {
  it('gives what the page would have worked out itself, and starts one worker for all', async () => {
    const work = make(), [a, b] = await Promise.all([work.ask('squares', 1000), work.ask('squares', 10)]);
    expect(a).toEqual(await inSteps(jobs.squares(1000)));
    expect(b!.sum).toBe(285);
    expect(FakeWorker.made).toBe(1);
    expect(work.done.squares.times).toBe(2);
    work.dispose();
  });
  it.each(['no start', 'mute'] as const)('leaves the work to the page when the worker is no good (%s), and doesn’t try again', async (mood) => {
    const work = make(mood, { patience: 600 }), began = performance.now();
    expect(await Promise.all([work.ask('squares', 10), work.ask('squares', 20)])).toEqual([null, null]);
    expect(performance.now() - began).toBeLessThan(3000);
    expect(work.failed).not.toBeNull();
    expect(await work.ask('squares', 10)).toBeNull();
    expect([FakeWorker.made, FakeWorker.ended]).toEqual([1, 1]);
  });
  it('does without where there are no workers, or the input can’t be sent', async () => {
    const none = new BesideWork<typeof jobs>(() => { throw new ReferenceError('Worker is not defined'); });
    expect(await none.ask('squares', 10)).toBeNull();
    expect(none.failed).toContain('not defined');
    const work = make();
    expect(await work.ask('squares', (() => 1) as never)).toBeNull();
  });
  it('a job that throws is the page’s to try; the worker goes on with others', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {}), work = make();
    expect(await work.ask('broken', undefined as never)).toBeNull();
    expect(warn.mock.calls[0][0]).toContain('no such hill');
    expect((await work.ask('squares', 10))!.sum).toBe(285);
    warn.mockRestore();
    work.dispose();
  });
  it('stops when nobody wants it any more, and tidies up', async () => {
    const work = make(), off = new AbortController(), asked = work.ask('long', 'town', off.signal);
    await new Promise((r) => setTimeout(r, 60));
    expect(log.length).toBeGreaterThan(3);
    off.abort();
    expect(await asked).toBeNull();
    await new Promise((r) => setTimeout(r, 60));
    expect(log.at(-1)).toBe('town cleaned up');
    const n = log.length;
    await new Promise((r) => setTimeout(r, 40));
    expect(log.length).toBe(n);
    expect(await work.ask('squares', 5, off.signal)).toBeNull();
    expect((await work.ask('squares', 10))!.sum).toBe(285);
    work.dispose();
  });
  it('isn’t given up while it is only slow: it says that it is there', async () => {
    const work = make('well', { patience: 900 }), off = new AbortController();
    let over = false;
    void work.ask('long', 'slow', off.signal).then(() => (over = true));
    await new Promise((r) => setTimeout(r, 2200));
    expect([over, work.failed]).toEqual([false, null]);
    off.abort();
    work.dispose();
  });
  it('lets a worker without work go, and starts another when there is some', async () => {
    const work = make('well', { idle: 900 });
    await work.ask('squares', 10);
    await new Promise((r) => setTimeout(r, 1700));
    expect(FakeWorker.ended).toBe(1);
    expect((await work.ask('squares', 10))!.sum).toBe(285);
    expect([FakeWorker.made, work.failed]).toEqual([2, null]);
    work.dispose();
  });
});

it('buffersIn finds every array once, however deep, and nothing twice', () => {
  const shared = new Float32Array(4), round: Record<string, unknown> = { a: shared, b: { c: [new Uint8Array(shared.buffer), new Map([['x', new Uint16Array(2)]])] }, n: null, s: 'text' };
  round.me = round;
  expect(buffersIn(round).length).toBe(2);
});
