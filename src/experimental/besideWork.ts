/**
 * Long calculations beside the page (`BesideWork`): written once as {@link Steps}, done in a worker when there is one,
 * and otherwise on the page, a piece at a time. What comes back is the same either way. Results are handed over and not
 * copied. No shared memory, so no response headers are needed.
 *
 *   // jobs.ts, without three.js and without the page
 *   export const jobs = { hills: hillSteps, coast: coastSteps };
 *   // worker.ts
 *   serveBeside(jobs);
 *   // on the page
 *   const work = new BesideWork<typeof jobs>(() => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }));
 *   const hills = (await work.ask('hills', map)) ?? (await inSteps(jobs.hills(map), rest));
 */
import type { Steps } from '../core/steps';

export type BesideJobs = Readonly<Record<string, (input: any) => Steps<any>>>;
type InputOf<J extends BesideJobs, K extends keyof J> = Parameters<J[K]>[0];
type ResultOf<J extends BesideJobs, K extends keyof J> = J[K] extends (input: any) => Steps<infer T> ? T : never;

type ToWorker = { id: number; job: string; input: unknown } | { stop: number };
type FromWorker = { id: number; result?: unknown; ms?: number; failed?: string; alive?: true };

/** What a worker works before it listens again, and how often it says that it is still there, ms. */
const TURN = 12;
const ALIVE = 400;
/** Now and then it waits for a timer and not for a message of its own: whatever the browser does first, it hears "stop". */
const LISTEN = 100;

interface Port { postMessage(message: unknown, transfer?: Transferable[]): void; onmessage: ((e: MessageEvent) => void) | null }

/** Call once in the worker's own file. */
export function serveBeside(jobs: BesideJobs, port: Port = globalThis as unknown as Port): void {
  const stopped = new Set<number>(), open = new Set<number>();
  const breath = new MessageChannel(), waiting: (() => void)[] = [];
  breath.port1.onmessage = () => waiting.shift()?.();
  let listened = 0;
  const rest = (): Promise<void> => new Promise((r) => {
    if (performance.now() - listened > LISTEN) {
      setTimeout(() => {
        listened = performance.now();
        r();
      });
      return;
    }
    waiting.push(r);
    breath.port2.postMessage(0);
  });
  const work = async (id: number, name: string, input: unknown): Promise<void> => {
    open.add(id);
    const say = (m: Omit<FromWorker, 'id'>, transfer: Transferable[] = []): void => port.postMessage({ id, ...m }, transfer);
    try {
      if (!Object.hasOwn(jobs, name)) throw Error(`There is no work called ${name}.`);
      say({ alive: true });
      const steps = jobs[name](input);
      let turn = performance.now(), said = turn, ms = 0;
      for (;;) {
        const r = steps.next(), t = performance.now();
        if (r.done) {
          say({ result: r.value, ms: ms + t - turn }, buffersIn(r.value));
          break;
        }
        if (t - said >= ALIVE) {
          say({ alive: true });
          said = t;
        }
        if (t - turn < TURN) continue;
        ms += t - turn;
        await rest();
        if (stopped.has(id)) {
          steps.return(undefined);
          break;
        }
        turn = performance.now();
      }
    } catch (e) {
      say({ failed: e instanceof Error ? e.message : String(e) });
    }
    open.delete(id);
    stopped.delete(id);
  };
  port.onmessage = ({ data }: MessageEvent<ToWorker>) => {
    if ('stop' in data) {
      if (open.has(data.stop)) stopped.add(data.stop);
    } else void work(data.id, data.job, data.input);
  };
}

/** The buffers of every typed array in a result, once each. */
export function buffersIn(value: unknown): ArrayBuffer[] {
  const found = new Set<ArrayBuffer>(), seen = new Set<object>();
  const look = (v: unknown): void => {
    if (typeof v !== 'object' || v === null || seen.has(v)) return;
    seen.add(v);
    if (ArrayBuffer.isView(v)) {
      if (v.buffer instanceof ArrayBuffer) found.add(v.buffer);
    } else if (v instanceof ArrayBuffer) found.add(v);
    else if (v instanceof Map) for (const [k, x] of v) (look(k), look(x));
    else for (const x of Array.isArray(v) || v instanceof Set ? v : Object.values(v)) look(x);
  };
  look(value);
  return [...found];
}

export interface BesideOptions {
  /** So long without a word from the worker, ms, and the page does the work itself. Default 4000. */
  patience?: number;
  /** The worker is let go after so long without work, ms, and started anew when there is some. Default 20 000. */
  idle?: number;
}
interface Asked { name: string; done: (result: unknown) => void }

export class BesideWork<J extends BesideJobs> {
  private worker: Worker | null = null;
  private readonly asked = new Map<number, Asked>();
  private next = 1;
  private quiet = 0;
  private watch: ReturnType<typeof setInterval> | null = null;
  private rested = 0;
  /** Why the worker isn't used any more, or null. */
  failed: string | null = null;
  /** What was done beside the page so far: how often, and the worker's own time, ms. */
  readonly done: Record<string, { times: number; ms: number }> = {};

  constructor(private readonly start: () => Worker, private readonly o: BesideOptions = {}) {}

  /**
   * The result, or null when the caller has to do the work: no worker starts here, it failed, it fell silent, or
   * `signal` says that nobody wants it any more. Never rejects.
   */
  ask<K extends keyof J & string>(name: K, input: InputOf<J, K>, signal?: AbortSignal): Promise<ResultOf<J, K> | null> {
    if (this.failed !== null || signal?.aborted) return Promise.resolve(null);
    return new Promise((resolve) => {
      const id = this.next++, stop = (): void => {
        this.worker?.postMessage({ stop: id } satisfies ToWorker);
        this.settle(id, null);
      };
      this.asked.set(id, { name, done: (result) => {
        signal?.removeEventListener('abort', stop);
        resolve(result as ResultOf<J, K> | null);
      } });
      signal?.addEventListener('abort', stop, { once: true });
      try {
        this.up().postMessage({ id, job: name, input } satisfies ToWorker);
      } catch (e) {
        // No workers here, or an input that can't be sent.
        this.giveUp(e instanceof Error ? e.message : String(e));
      }
    });
  }

  /** Let the worker go. What was asked for comes back null. */
  dispose(): void {
    this.giveUp('disposed');
  }

  private up(): Worker {
    this.quiet = this.rested = 0;
    if (!this.worker) {
      const w = (this.worker = this.start());
      w.onmessage = ({ data }: MessageEvent<FromWorker>) => this.hear(data);
      w.onerror = (e) => {
        e.preventDefault?.();
        this.giveUp(e.message || 'the worker didn’t start');
      };
      w.onmessageerror = () => this.giveUp('a message couldn’t be read');
    }
    // By turns and not by the clock: a page that was asleep hasn't been waiting.
    this.watch ??= setInterval(() => this.look(), 500);
    return this.worker;
  }
  private look(): void {
    if (this.asked.size) {
      if (++this.quiet * 500 > (this.o.patience ?? 4000)) this.giveUp('the worker doesn’t answer');
    } else if (++this.rested * 500 > (this.o.idle ?? 20000)) this.sleep();
  }
  private hear(m: FromWorker): void {
    this.quiet = 0;
    if (m.alive) return;
    const a = this.asked.get(m.id);
    if (!a) return;
    if (m.failed !== undefined) {
      // The page tries it, and says what is wrong if it is the work itself.
      console.warn(`[Fresnel] ${a.name} failed in the worker: ${m.failed}`);
      return this.settle(m.id, null);
    }
    const d = (this.done[a.name] ??= { times: 0, ms: 0 });
    d.times++;
    d.ms += m.ms ?? 0;
    this.settle(m.id, m.result);
  }
  private settle(id: number, result: unknown): void {
    const a = this.asked.get(id);
    this.asked.delete(id);
    this.rested = 0;
    a?.done(result);
  }
  private sleep(): void {
    if (this.watch !== null) clearInterval(this.watch);
    this.watch = null;
    this.worker?.terminate();
    this.worker = null;
  }
  private giveUp(why: string): void {
    this.failed ??= why;
    this.sleep();
    for (const id of [...this.asked.keys()]) this.settle(id, null);
  }
}
