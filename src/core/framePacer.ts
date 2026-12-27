/**
 * Long work between the frames of a running game, without the player feeling it: loading and building the next map
 * while they still drive through this one.
 *
 *   const pacer = new FramePacer();
 *   for (const step of steps) { const ms = await pacer.next(); step.work(ms); }
 *
 * Each `next()` resolves just after a frame of the game has been drawn, with the milliseconds the work may take
 * before the next one is due. Work can't always stop on time (one large shader is built in one go): what it took over
 * its share is a debt, paid back by leaving the following frames alone, so on average no more than `share` of the
 * time goes to it. {@link FramePacer.hurry} raises the share when the work is needed soon.
 *
 * Work cut into pieces much shorter than that asks {@link FramePacer.hasTime} after each, and goes on without a frame
 * in between while there is (`src/core/steps.ts` does it for a generator).
 *
 * A step also ends before the frame is full: a game whose own work takes most of one leaves the least there is
 * (`minMs`). {@link FramePacer.hold} puts all of it aside while nobody needs it, and `hurry` goes on with it.
 *
 * With nothing being played (a picture covers the screen) {@link FramePacer.nonstop} hands out steps back to back, but
 * none while a frame is most of a second late: it waits behind what the steps so far gave the GPU to compile.
 *
 * A step is what is done in one task: waiting for a download or a compile afterwards costs the game nothing and isn't
 * counted. Work that starts by itself (a model has arrived and is unpacked) says so with {@link FramePacer.begin}, and
 * with {@link FramePacer.pause} when it stops: the game's own frames may run before the step's end is noticed.
 */
export interface FramePacerOptions {
  /** Part of each frame interval the work may take, 0…1 (default 0.3). */
  share?: number;
  /** The least and the most ms handed out at once (default 3 and 24). */
  minMs?: number;
  maxMs?: number;
  /** Told of each step done, ms. */
  onStep?: (ms: number) => void;
  /** Clocks, for tests. */
  now?: () => number;
  requestFrame?: (fn: (t: number) => void) => unknown;
  afterFrame?: (fn: () => void) => void;
  afterTask?: (fn: () => void) => void;
  /** In a task of its own as soon as may be ({@link FramePacer.nonstop}). */
  soon?: (fn: () => void) => void;
}

/** One frame longer than this says nothing about the frame rate (a tab in the background), ms. */
const LONGEST = 1000;
/** Where frames are so slow that this part of one is more than `maxMs`, a step may take that much: it isn't noticed. */
const SLOW_SHARE = 0.15;
/** Frames this long, ms, are late whatever the work takes; and above this share the work comes before them. */
const SLOW_FRAME = 60;
const WAITED_FOR = 0.6;
/** A frame filled further than this by the main thread may miss the screen's next turn. */
const FULL = 0.8;
/** With nothing being played, a frame is waited for this long, ms. */
const FRAME_WITHIN = 17;
/**
 * ...and past this it is stuck behind what the steps gave the GPU, ms: no more steps until it has come, or it seems it
 * won't. (Lower, and the GPU runs out of work meanwhile: at 500 getting a town's shaders ready took twice as long in WebGL.)
 */
const LATE = 800;
const GIVEN_UP = 1300;
/** With no frames at all (a hidden page) the work goes on this often, ms. */
const HIDDEN_EVERY = 250;

export class FramePacer {
  share: number;
  private readonly minMs: number;
  private maxMs: number;
  private readonly now: () => number;
  private readonly requestFrame: (fn: (t: number) => void) => unknown;
  private readonly afterFrame: (fn: () => void) => void;
  private readonly afterTask: (fn: () => void) => void;
  private readonly soon: (fn: () => void) => void;
  private readonly baseShare: number;
  private readonly baseMaxMs: number;
  private readonly onStep?: (ms: number) => void;
  /** Smoothed frame interval, ms. */
  private interval = 1000 / 60;
  private lastFrame = NaN;
  private lastWasLong = false;
  /** When the frame under way began, and how long one lasts by itself, without a step after it, ms. */
  private began = 0;
  private tick = 1000 / 60;
  /** How far into this frame the last step began, and ended, ms. */
  private from = 0;
  private until = 0;
  private held = false;
  /** {@link nonstop}: a frame is let through this often, ms (0: a game is running), and when the last one was. */
  private every = 0;
  private shown = 0;
  /** When a frame last came by itself, ms. */
  private seen = 0;
  private messages: MessageChannel | null = null;
  /** Work done beyond what the frames so far allowed, ms. */
  private debt = 0;
  /** A step is under way; what it has taken, and since when it is at work now (NaN: paused). */
  private open = 0;
  private taken = 0;
  private since = NaN;
  /** What it was given (0: it started by itself). */
  private given = 0;
  private stopped = false;
  /** Who waits for a step, in turn, and whether a frame is being waited for on their behalf. */
  private readonly waiting: ((ms: number) => void)[] = [];
  private asking = false;
  /** Since when the first in line has waited for its step (NaN: nobody waits). */
  private askedAt = NaN;
  /** Steps handed out, the last and the longest one and all of them together, and how long somebody waited for one, ms. */
  readonly stats = { steps: 0, lastMs: 0, longestMs: 0, totalMs: 0, waitedMs: 0 };

  constructor(o: FramePacerOptions = {}) {
    this.share = this.baseShare = Math.max(0.02, Math.min(1, o.share ?? 0.3));
    this.onStep = o.onStep;
    this.minMs = o.minMs ?? 3;
    this.maxMs = this.baseMaxMs = o.maxMs ?? 24;
    this.now = o.now ?? (() => performance.now());
    this.requestFrame = o.requestFrame ?? ((fn) => {
      // A hidden page gets no frames; the work still finishes.
      let done = false;
      const once = (t: number): void => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        fn(t);
      };
      const timer = setTimeout(() => once(this.now()), HIDDEN_EVERY);
      requestAnimationFrame(once);
    });
    this.afterFrame = o.afterFrame ?? ((fn) => void setTimeout(fn, 0));
    this.afterTask = o.afterTask ?? ((fn) => void setTimeout(fn, 0));
    // (A message comes sooner than any timer, which waits 4 ms once one has set another.)
    this.soon = o.soon ?? ((fn) => {
      if (typeof MessageChannel === 'undefined') return void setTimeout(fn, 0);
      const { port1, port2 } = (this.messages ??= new MessageChannel());
      port1.onmessage = fn;
      port2.postMessage(null);
    });
  }

  /**
   * The work is needed soon: give it this share of the time from now on (never less than it had), at most `maxMs` at
   * once (never less than `minMs`; default: as before). Goes on with work put aside by {@link hold}. The game is
   * running (again): {@link nonstop} ends.
   */
  hurry(share: number, maxMs?: number): void {
    if (this.every) {
      this.every = 0;
      this.debt = 0;
      this.lastFrame = NaN;
    }
    this.share = Math.max(this.baseShare, Math.min(1, share));
    if (maxMs !== undefined) this.maxMs = Math.max(this.minMs, maxMs);
    if (!this.held) return;
    this.held = false;
    this.lastFrame = NaN;
    this.ask();
  }

  /**
   * Nothing is being played: steps follow each other at once, and a frame is let through every `every` ms, so that a
   * picture over the page goes on moving. Until {@link hurry}.
   */
  nonstop(every = 100): void {
    this.every = Math.max(this.minMs, every);
    this.shown = this.seen = this.now();
    this.held = false;
    this.ask();
  }

  /** Put the work aside: no steps until {@link hurry} asks for it again. Who waits for one keeps waiting. */
  hold(): void {
    this.held = true;
  }

  get holding(): boolean {
    return this.held;
  }

  /** Back to the share and the longest step it started with. */
  relax(): void {
    this.share = this.baseShare;
    this.maxMs = this.baseMaxMs;
  }

  /** Work starts now, for this task: one step more (or part of the one under way). */
  begin(): void {
    if (Number.isNaN(this.since)) this.since = this.now();
    if (this.open) return;
    const id = (this.open = this.stats.steps + 1);
    this.afterTask(() => this.open === id && this.settle());
  }

  /** The work stops here, for now or for this step: what runs next isn't it. */
  pause(): void {
    if (Number.isNaN(this.since)) return;
    this.taken += Math.max(0, this.now() - this.since);
    this.since = NaN;
  }

  /** End of the step under way. It ends with its task, or by itself at the following {@link next}. */
  settle(): void {
    if (!this.open) return;
    this.pause();
    const took = this.taken;
    this.taken = 0;
    this.given = 0;
    this.open = 0;
    this.until = this.now() - this.began;
    this.debt += took;
    this.stats.steps++;
    this.stats.totalMs += took;
    this.stats.lastMs = took;
    if (took > this.stats.longestMs) this.stats.longestMs = took;
    this.onStep?.(took);
  }

  /** What the step under way has taken so far, ms (0 between steps). */
  get spent(): number {
    return this.taken + (Number.isNaN(this.since) ? 0 : Math.max(0, this.now() - this.since));
  }

  /** Is there time left of what the step under way was given? Then the next piece of work can follow at once. */
  get hasTime(): boolean {
    return this.open > 0 && this.spent < this.given;
  }

  /**
   * Resolves after a frame with room for work, with the ms it may take. Asked again before that, each gets a step of
   * its own, in turn. Never resolves once {@link stop}ped.
   */
  next(): Promise<number> {
    this.settle();
    return new Promise((resolve) => {
      if (this.stopped) return;
      if (!this.waiting.length) this.askedAt = this.now();
      this.waiting.push(resolve);
      this.ask();
    });
  }

  private ask(): void {
    if (this.asking || this.held || !this.waiting.length) return;
    this.asking = true;
    if (!this.every) return void this.requestFrame(this.frame);
    if (this.now() - this.shown < this.every - this.minMs) return this.soon(this.turn);
    // A frame that is a little late isn't waited for: it comes between two steps as well. One that is LATE is stuck
    // behind what the steps so far gave the GPU: no more of that until it has come (or won't: a hidden page).
    let gone = false;
    const go = (): void => {
      if (gone) return;
      gone = true;
      this.shown = this.now();
      this.afterFrame(this.turn);
    };
    const look = (): void => {
      const asked = this.now();
      this.requestFrame(() => {
        const now = this.now();
        // (Asked for this long, it is the clock's and not the screen's: `requestFrame` above.)
        if (now - asked < HIDDEN_EVERY) this.seen = now;
        else if (!gone && this.every && !this.stopped && now - this.seen < GIVEN_UP) return look();
        go();
      });
    };
    look();
    // (A hidden page shows nothing that could be stuck: there the work goes on as fast as the timers let it.)
    setTimeout(() => { if (this.now() - this.seen < LATE || (typeof document !== 'undefined' && document.hidden)) go(); }, FRAME_WITHIN);
  }

  private readonly frame = (t: number): void => {
    if (this.stopped) return;
    if (this.held) return void (this.asking = false);
    if (this.every) {
      this.shown = this.now();
      return void this.afterFrame(this.turn);
    }
    this.began = t;
    if (!Number.isNaN(this.lastFrame) && t > this.lastFrame) {
      const dt = t - this.lastFrame;
      const long = dt >= LONGEST;
      // (A frame that would have been over in time but for the work says nothing about the game's own.)
      const ours = this.from < this.tick * 0.9 && this.until >= this.tick * 0.9;
      if (dt < this.tick) this.tick = dt;
      else if (!long && !ours) this.tick += (dt - this.tick) * 0.2;
      if (!long || this.lastWasLong) this.interval += (Math.min(dt, LONGEST) - this.interval) * 0.2;
      this.lastWasLong = long;
      this.debt -= Math.min(dt, LONGEST) * this.share;
    }
    this.lastFrame = t;
    this.from = this.until = 0;
    // Up to one frame's worth can be saved up: a rest isn't an excuse for a long step.
    const room = this.interval * this.share;
    if (this.debt < -room) this.debt = -room;
    if (this.debt > 0) return void this.requestFrame(this.frame);
    this.afterFrame(this.turn);
  };

  /** The first in line gets its step. */
  private readonly turn = (): void => {
    if (this.stopped) return;
    this.asking = false;
    if (this.held) return;
    // (Back to back, a task may not have ended yet for whoever counts by it.)
    if (this.every) this.settle();
    const resolve = this.waiting.shift();
    const now = this.now();
    this.stats.waitedMs += Math.max(0, now - this.askedAt);
    this.askedAt = this.waiting.length ? now : NaN;
    if (this.every) {
      this.begin();
      this.given = Math.max(this.minMs, this.every - (now - this.shown));
    } else {
      // What the game itself has left of this frame. (Over half a share they wait for the work, and not the other way.)
      this.from = now - this.began;
      const left = this.share > WAITED_FOR || this.interval > SLOW_FRAME ? Infinity : this.tick * FULL - this.from;
      this.begin();
      this.given = Math.max(this.minMs, Math.min(Math.max(this.maxMs, this.interval * SLOW_SHARE), this.interval * this.share, left));
    }
    resolve?.(this.given);
    this.ask();
  };

  /** No more steps: a `next()` still waiting never resolves (the work is given up where it stands). */
  stop(): void {
    this.stopped = true;
    this.waiting.length = 0;
    this.messages?.port1.close();
    this.messages = null;
  }
}
