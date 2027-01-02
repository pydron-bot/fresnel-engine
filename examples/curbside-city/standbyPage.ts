/**
 * The page as the next map sees it while it gets ready behind the one being played (`main.ts`): a body of its own,
 * out of the document, that its HUD and menus are built into; listeners on the window, the document or the canvas
 * that wait; timers and promise callbacks that come back to this page and not to the one on screen; a console and
 * the few window properties a session sets, its own.
 *
 * A session's code doesn't know. While it runs, {@link StandbyPage.enter} has put its page in place of the real one,
 * and {@link StandbyPage.leave} takes it away again before anything of the other session runs: the two take turns by
 * task, never within one. {@link StandbyPage.goLive} makes it the page for good, in one task, between two frames.
 *
 * `PageScope` calls in here from its wrappers of the page's functions.
 */
type Fn = (...a: unknown[]) => unknown;
type Timer = { fn: Fn; ms: number | undefined; args: unknown[]; real: number | null };
type Listening = { target: EventTarget; type: string; fn: EventListenerOrEventListenerObject; opts: boolean | AddEventListenerOptions | undefined };

/** What of the page each session has a version of its own of. */
const OWN_GLOBALS = ['curbsideDemo', 'curbsideBootPending', '__fresnel', 'fetch', 'onerror', 'onunhandledrejection'] as const;
const CONSOLE_METHODS = ['log', 'info', 'warn', 'error', 'debug'] as const;
/** Of {@link OWN_GLOBALS}, those the browser calls by itself. */
const HANDLERS: readonly string[] = ['onerror', 'onunhandledrejection'];

/** The page's own functions, unwrapped (`PageScope` has them). */
export interface PageFunctions {
  listen(t: EventTarget, type: string, fn: EventListenerOrEventListenerObject, opts?: boolean | AddEventListenerOptions): void;
  setTimeout(fn: Fn, ms?: number, ...args: unknown[]): number;
  /** In a task of its own, right after this one. */
  soon(fn: () => void): void;
  setInterval(fn: Fn, ms?: number, ...args: unknown[]): number;
  clearInterval(id?: number): void;
  requestAnimationFrame(fn: FrameRequestCallback): number;
}

let made = 0;

export class StandbyPage {
  /** Its number among the page's sessions (the first, which had no wait, is 0). */
  readonly id = ++made;
  /** The session's own `<html>` and `<body>`, out of the document until {@link goLive}. */
  readonly html: HTMLElement;
  readonly body: HTMLElement;
  /** Where the canvas goes in {@link body}. */
  private readonly canvasSpot: Comment;
  private readonly waitingListeners: Listening[] = [];
  /** Attached at once, to things that aren't elements: some are the page's (`install.ts`) and outlive the session. */
  private readonly attached: Listening[] = [];
  private readonly intervals = new Map<number, Timer>();
  private nextInterval = -1;
  /** What it has playing already, silent: on a context the page keeps, which goes on when this page is dropped. */
  readonly sounds = new Set<AudioScheduledSourceNode>();
  private readonly globals: Record<string, unknown> = {};
  private readonly console: Record<string, unknown>;
  private readonly theirs: Record<string, unknown> = {};
  private readonly theirConsole: Record<string, unknown> = {};
  /** This page is in place. Whose window properties and console the page's code finds hangs on it alone ({@link twoOf}). */
  private inside = false;
  /** Takes {@link world} away again. */
  private undoWorld: (() => void) | null = null;
  /** {@link leave} is on its way (once a task is enough). */
  private leaving = false;
  /**
   * All that what {@link standIn} put in the page's functions' place knows of this page, until {@link letGo}. A browser
   * may keep a property's getter long after the property is gone (V8: in the shapes the object once had), and with it
   * whatever that getter can reach: the page's body, and on that the whole town.
   */
  private readonly seat: { page: StandbyPage | null } = { page: this };
  /** Takes away what {@link standIn} put in the page's functions' place. */
  private readonly standDown: () => void;
  private state: 'waiting' | 'live' | 'dropped' = 'waiting';
  /** Put in and taken away with the page (`main.ts`: whose world the renderer draws in). Returns how to undo it. */
  world: (() => () => void) | null = null;
  /** Told whenever this session's code starts to run in a task. */
  onEnter: (() => void) | null = null;
  /** ...and when it stops (also when it had, if nobody had said so). */
  onLeave: (() => void) | null = null;
  /**
   * Has what comes back to this session (a promise it waits on has settled) wait its turn: called with what is to run,
   * it runs it now and returns what that returned, or a promise of it for later. A hundred models arriving at once are
   * a hundred thousand such callbacks in a row, which nothing else would get between.
   */
  inTurn: (<T>(fn: () => T) => T | Promise<T>) | null = null;

  constructor(
    private readonly win: Window & typeof globalThis,
    private readonly page: PageFunctions,
    markup: readonly Node[],
    attrs: { html: readonly [string, string][]; body: readonly [string, string][] },
    /** The console and window properties as a session finds them (unwrapped by the one on screen). */
    clean: { console: Record<string, unknown>; globals: Record<string, unknown> },
  ) {
    const doc = win.document;
    this.html = doc.createElement('html');
    this.body = doc.createElement('body');
    for (const [k, v] of attrs.html) this.html.setAttribute(k, v);
    for (const [k, v] of attrs.body) this.body.setAttribute(k, v);
    for (const n of markup) this.body.append(n.cloneNode(true));
    this.canvasSpot = doc.createComment('');
    this.body.append(this.canvasSpot);
    this.html.append(this.body);
    this.console = { ...clean.console };
    for (const k of OWN_GLOBALS) this.globals[k] = clean.globals[k];
    this.plainThen = win.Promise.prototype.then;
    this.standDown = StandbyPage.standIn(win, this.seat);
  }

  /** The window properties a session has its own of, as they are now. */
  static globalsOf(win: Window): Record<string, unknown> {
    return Object.fromEntries(OWN_GLOBALS.map((k) => [k, (win as unknown as Record<string, unknown>)[k]]));
  }

  /** Is this session's code running now (its page in place of the one on screen)? */
  get entered(): boolean {
    return this.inside;
  }

  get dropped(): boolean {
    return this.state === 'dropped';
  }

  /** Put this page in place, until {@link leave} in the same task (a forgotten one happens by itself at its end). */
  enter(): void {
    if (this.inside || this.state !== 'waiting') return;
    this.onEnter?.();
    // (A model's arrival comes in here a thousand times over, once for each promise, and between two of them the page on
    // screen is in place again: whatever settles there finds its own. So this must cost nothing.)
    this.inside = true;
    this.undoWorld = this.world?.() ?? null;
    if (this.leaving) return;
    this.leaving = true;
    this.page.soon(() => {
      this.leaving = false;
      this.leave();
    });
  }

  /**
   * Stand in for the document and `then`, until the returned function is called: the seated page's while it is
   * {@link entered}. Static, and the seat is all that what it puts there closes over: see {@link seat}.
   */
  private static standIn(win: Window & typeof globalThis, seat: { readonly page: StandbyPage | null }): () => void {
    const doc = win.document;
    const real = Object.getPrototypeOf(doc) as Document;
    /** The seated page while its code runs. */
    const here = (): StandbyPage | null => (seat.page?.inside ? seat.page : null);
    const own: PropertyDescriptorMap = {
      body: { configurable: true, get: () => here()?.body ?? Reflect.get(real, 'body', doc) },
      documentElement: { configurable: true, get: () => here()?.html ?? Reflect.get(real, 'documentElement', doc) },
      getElementById: { configurable: true, value: (id: string) => { const p = here(); return p ? byId(p.body, id) ?? byId(doc.head, id) : real.getElementById.call(doc, id); } },
      querySelector: { configurable: true, value: (q: string) => { const p = here(); return p ? p.html.querySelector(q) ?? doc.head.querySelector(q) : real.querySelector.call(doc, q); } },
      querySelectorAll: { configurable: true, value: (q: string) => here()?.html.querySelectorAll(q) ?? real.querySelectorAll.call(doc, q) },
    };
    Object.defineProperties(doc, own);
    // What the session does when a promise settles, it does in its own page (a model arriving).
    const { prototype } = win.Promise;
    const then = prototype.then;
    prototype.then = function (this: Promise<unknown>, ok?: unknown, bad?: unknown) {
      const p = here();
      return p && !p.unbound ? then.call(this, p.bound(ok) as never, p.bound(bad) as never) : then.call(this, ok as never, bad as never);
    } as typeof then;
    const { globals, theirs, console, theirConsole } = seat.page!;
    const oneAgain = [StandbyPage.twoOf(seat, win, OWN_GLOBALS, globals, theirs), StandbyPage.twoOf(seat, win.console, CONSOLE_METHODS, console, theirConsole)];
    return () => {
      for (const undo of oneAgain) undo();
      prototype.then = then;
      for (const k of Object.keys(own)) delete (doc as unknown as Record<string, unknown>)[k];
    };
  }

  /**
   * Of each of `keys` on `at` two versions, until the returned function is called: whoever reads or sets it has `mine`
   * while the seated page is {@link entered}, and else `theirs`, which is what stays.
   */
  private static twoOf(seat: { readonly page: StandbyPage | null }, at: object, keys: readonly string[], mine: Record<string, unknown>, theirs: Record<string, unknown>): () => void {
    const o = at as Record<string, unknown>, was = keys.map((k) => Object.getOwnPropertyDescriptor(o, k));
    const now = (): Record<string, unknown> => (seat.page?.inside ? mine : theirs);
    for (const k of keys) {
      theirs[k] = o[k];
      // (The browser doesn't read the property: it calls what was last put there.)
      if (HANDLERS.includes(k)) o[k] = (...a: unknown[]) => {
        const fn = now()[k];
        return typeof fn === 'function' ? fn.apply(at, a) : undefined;
      };
      Object.defineProperty(o, k, { configurable: true, enumerable: true, get: () => now()[k], set: (v) => void (now()[k] = v) });
    }
    return () => {
      keys.forEach((k, i) => {
        if (was[i]) Object.defineProperty(o, k, was[i]);
        else delete o[k];
        if (o[k] !== theirs[k]) o[k] = theirs[k];
      });
      // (The page keeps this function, and in here is the whole town that was on screen.)
      was.length = 0;
    };
  }

  /** The page on screen again. */
  leave(): void {
    if (!this.inside) return;
    this.inside = false;
    this.undoWorld?.();
    this.undoWorld = null;
    this.onLeave?.();
  }

  /** What runs now is the page on screen's, in a task of its own: whatever this session was at has stopped. */
  taskOver(): void {
    this.leave();
    this.onLeave?.();
  }

  /** Run `fn` in this page; once it is live, just run it. A dropped session's callbacks never run (nor settle). */
  run<T>(fn: () => T): T | Promise<never> {
    if (this.state === 'live' || this.inside) return fn();
    if (this.state === 'dropped') return new Promise<never>(() => {});
    this.enter();
    try {
      return fn();
    } finally {
      this.leave();
    }
  }

  /** Wait for `p` with the page on screen in place, and come back in this one. Never settles once dropped. */
  async wait<T>(p: PromiseLike<T>): Promise<T> {
    this.leave();
    try {
      return await p;
    } finally {
      if (this.state === 'dropped') await new Promise<never>(() => {});
      this.enter();
    }
  }

  /**
   * Run `start` now, in this page, with what it goes on to do on promises the page's own work: that is done also once
   * this session is let go. What it is to tell the session goes through `own`, and comes back here in its turn, or
   * not at all.
   */
  seeThrough<T>(start: (own: <F>(fn: F) => F) => T): T {
    const was = this.unbound;
    const own = <F>(fn: F): F => this.bound(fn) as F;
    this.unbound = true;
    try {
      return start(own);
    } finally {
      this.unbound = was;
    }
  }
  private unbound = false;

  private bound(fn: unknown): unknown {
    if (typeof fn !== 'function') return fn;
    return (...a: unknown[]) => {
      const back = () => this.run(() => (fn as Fn)(...a));
      if (!this.inTurn || this.state !== 'waiting') return back();
      let had = false;
      const result = this.inTurn(() => ((had = true), back()));
      // Whoever waits for this callback now waits for that promise, with a `then` the browser calls itself. Bound like
      // the session's own, it would queue once more, and so on: three in the queue kept each other in it for good.
      if (!had) Object.defineProperty(result, 'then', { value: this.plainThen });
      return result;
    };
  }
  /** `then` as the page on screen has it. */
  private readonly plainThen: Promise<unknown>['then'];

  // --- what `PageScope`'s wrappers hand over while the session's code runs ---

  /** True: noted, to be attached when the page goes live. False: attach it now (an element of its own, a worker). */
  listen(target: EventTarget, type: string, fn: EventListenerOrEventListenerObject, opts?: boolean | AddEventListenerOptions): boolean {
    const w = this.win;
    const shared = target === w || target === w.document || target === w.visualViewport ||
      ('MediaQueryList' in w && target instanceof w.MediaQueryList) || (target instanceof w.Node && target.isConnected && !w.document.head.contains(target));
    if (!shared) {
      if (!(target instanceof w.Node)) this.attached.push({ target, type, fn, opts });
      return false;
    }
    this.waitingListeners.push({ target, type, fn, opts });
    return true;
  }

  unlisten(target: EventTarget, type: string, fn: EventListenerOrEventListenerObject | null): void {
    for (const list of [this.waitingListeners, this.attached]) {
      const i = list.findIndex((l) => l.target === target && l.type === type && l.fn === fn);
      if (i >= 0) list.splice(i, 1);
    }
  }

  timeout(fn: Fn): Fn {
    return (...a) => this.run(() => fn(...a));
  }

  /** An interval runs only in the page on screen: its number stands in until then. */
  interval(fn: Fn, ms: number | undefined, args: unknown[]): number {
    const id = this.nextInterval--;
    this.intervals.set(id, { fn, ms, args, real: null });
    return id;
  }

  /** Clear an interval handed out by {@link interval}; the real one's id if it runs by now. */
  clear(id: number): number | null {
    const t = this.intervals.get(id);
    this.intervals.delete(id);
    return t?.real ?? null;
  }

  // --- the end of the wait ---

  /**
   * This page is the page: its body in the document (with the canvas moved in), its listeners attached, its
   * intervals running. In one task, after the old session's things came off. Returns what it had attached already.
   */
  goLive(canvas: Element, keep: readonly Element[], keepHtmlAttrs: readonly string[]): Listening[] {
    this.leave();
    if (this.state !== 'waiting') return [];
    this.state = 'live';
    this.standDown();
    const { win } = this;
    const doc = win.document;
    const root = doc.documentElement;
    this.canvasSpot.replaceWith(canvas, ...keep);
    for (const a of [...root.attributes]) if (!keepHtmlAttrs.includes(a.name)) root.removeAttribute(a.name);
    for (const a of [...this.html.attributes]) root.setAttribute(a.name, a.value);
    doc.body.replaceWith(this.body);
    Object.assign(win, this.globals);
    Object.assign(win.console, this.console);
    for (const l of this.waitingListeners) this.page.listen(l.target, l.type, l.fn, l.opts);
    this.waitingListeners.length = 0;
    for (const t of this.intervals.values()) t.real = this.page.setInterval(t.fn, t.ms, ...t.args);
    this.letGo();
    return this.attached.splice(0);
  }

  /** Not needed after all. */
  drop(): void {
    this.leave();
    if (this.state === 'waiting') this.standDown();
    this.state = 'dropped';
    this.waitingListeners.length = 0;
    for (const { target, type, fn, opts } of this.attached.splice(0)) target.removeEventListener(type, fn, opts);
    this.intervals.clear();
    endSounds(this.sounds);
    this.letGo();
  }

  /** The wait is over: hold on to nothing of either session (the page keeps this object, for its intervals' numbers). */
  private letGo(): void {
    for (const o of [this.theirs, this.theirConsole, this.globals, this.console]) for (const k of Object.keys(o)) delete o[k];
    this.world = this.onEnter = this.onLeave = this.inTurn = null;
    this.seat.page = null;
  }
}

/** Stop these for good, and take them off what they played on. */
export function endSounds(sounds: Set<AudioScheduledSourceNode>): void {
  for (const n of sounds) {
    try {
      n.stop();
    } catch {
      // Never started, or its context closed.
    }
    n.disconnect();
  }
  sounds.clear();
}

function byId(root: Element, id: string): HTMLElement | null {
  return root.querySelector<HTMLElement>(`[id="${id.replace(/["\\]/g, '\\$&')}"]`);
}
