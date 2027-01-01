/**
 * Shaders made beside the page. Safari on an iPhone compiles one in the page's own time, however it is asked for: the
 * picture stands still for up to a second. But what one device has compiled, the next one finds: a worker with a device
 * of its own compiles it first, the page asks for it afterwards and has it in a frame (measured on an iPhone: 903 ms in
 * the worker with the page held for 9, then 19 ms on the page).
 *
 * Whether that holds for this browser is measured as it goes ({@link ShaderBeside.proven}): where the page needs as long
 * as the worker did, or the worker doesn't answer, it is given up and everything is as without it.
 *
 *   const beside = new ShaderBeside(() => new Worker(new URL('./shaderBeside.worker.ts', import.meta.url), { type: 'module' }));
 *   sharedPipelinesOf(renderer)?.useBeside(beside);
 */

/** A pipeline as plain data: the code, what is bound, and the state as JSON. */
export interface PlainPipeline {
  vertex: string;
  fragment: string | null;
  /** The entries of each group's layout. */
  groups: readonly object[][];
  state: string;
}
/** The first message to the worker: a device like the page's. */
export interface BesideDevice { features: string[]; limits: Record<string, number> }
/** Its answer to each pipeline: how long it took, ms, or why not. */
export type BesideAnswer = number | string;

export interface BesideWorker {
  onmessage: ((e: MessageEvent<BesideAnswer>) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
  postMessage(m: BesideDevice | PlainPipeline): void;
  terminate(): void;
}

/** A compile shorter than this says nothing about who had it from whom, ms. */
const TELLING_MS = 100;
/** It is of use where the page then needs less than this share of the worker's time. */
const WORTH = 0.4;
/** So many telling ones decide (against it: so many more than were for it). */
const PROOFS = 3;
/** No answer after this long, ms: the page goes on by itself. */
const PATIENCE_MS = 15_000;

interface Seat { worker: BesideWorker; done: ((a: BesideAnswer) => void) | null }

export class ShaderBeside {
  /** For reports: made beside the page, the longest the page then needed, ms, and why it was given up. */
  readonly told = { made: 0, longestHereMs: 0, off: '' };
  private readonly seats: Seat[] = [];
  private readonly line: (() => void)[] = [];
  private good = 0;
  private bad = 0;

  /** `sure`: taken to be of use without proof, for a check on a computer where it isn't. */
  constructor(private readonly spawn: () => BesideWorker, private readonly workers = 1, private readonly now: () => number = () => performance.now(), private readonly sure = false) {}

  /** The page has been seen to gain by it: shaders can be made while somebody plays. */
  get proven(): boolean {
    return (this.sure || this.good >= PROOFS) && !this.told.off;
  }

  /** The device its workers' are to be like. Called once, by `useBeside`. */
  begin(device: BesideDevice): void {
    try {
      for (let i = 0; i < this.workers; i++) {
        const worker = this.spawn(), seat: Seat = { worker, done: null };
        worker.onmessage = (e) => seat.done?.(e.data);
        worker.onerror = (e) => this.end(e.message || 'the worker stopped');
        worker.postMessage(device);
        this.seats.push(seat);
      }
    } catch (e) {
      this.end(String(e));
    }
  }

  /**
   * Made by a worker first, then by `here`, the page's own way. Without workers it is `here` alone. Never fails for the
   * worker's sake.
   */
  async make(p: PlainPipeline, here: () => Promise<object>): Promise<object> {
    if (this.told.off) return here();
    const ms = await this.ask(p);
    if (ms === null) return here();
    const since = this.now(), made = await here(), took = this.now() - since;
    this.told.made++;
    this.told.longestHereMs = Math.max(this.told.longestHereMs, Math.round(took));
    if (ms >= TELLING_MS && !this.proven) {
      if (took < ms * WORTH) this.good++;
      else if (++this.bad >= PROOFS + this.good) this.end('the page needs as long again');
    }
    return made;
  }

  /** No more of it: the workers go, and whoever waits goes on without. */
  end(why = 'ended'): void {
    this.told.off ||= why;
    for (const s of this.seats.splice(0)) {
      s.worker.terminate();
      s.done?.(why);
    }
    for (const go of this.line.splice(0)) go();
  }

  /** How long a worker took, ms; null: it didn't. */
  private async ask(p: PlainPipeline): Promise<number | null> {
    let seat: Seat | undefined;
    while (!(seat = this.seats.find((s) => !s.done))) {
      if (this.told.off || !this.seats.length) return null;
      await new Promise<void>((go) => this.line.push(go));
    }
    const at = seat;
    let patience: ReturnType<typeof setTimeout> | undefined;
    const answer = await new Promise<BesideAnswer>((done) => {
      at.done = done;
      patience = setTimeout(() => done('no answer'), PATIENCE_MS);
      at.worker.postMessage(p);
    });
    clearTimeout(patience);
    at.done = null;
    // (A late answer would be taken for the next one's.)
    if (answer === 'no answer' || (typeof answer === 'string' && answer.startsWith('!'))) this.end(answer.replace('!', ''));
    this.line.shift()?.();
    return typeof answer === 'number' ? answer : null;
  }
}
