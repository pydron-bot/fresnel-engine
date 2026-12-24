/**
 * What one game session (one map, `game.ts`) attached to the page, so it can be taken off again when the next map
 * boots in the same page (`main.ts`): the event listeners it added (to the window, the document, the canvas, any
 * element), the timeouts and intervals still pending, the audio contexts it opened, and the console methods and
 * error handlers it wrapped (a log capture). Its DOM is put back by the
 * host from a pristine copy of the page's markup; its GPU objects by `freeWorld`.
 *
 * Recording is by wrapping `EventTarget.prototype.addEventListener`, `setTimeout` / `setInterval` and
 * `AudioContext` once (`install`), recording only while a scope is open. A scope is opened around a session's boot
 * and stays open while it plays (a listener added mid-game is the session's too); `pause()` keeps something made
 * meanwhile out of it (the renderer, which outlives every session).
 *
 * A second session may get ready meanwhile, in a page of its own ({@link PageScope.prepare}, `standbyPage.ts`): what
 * its code attaches is noted there while it runs, and becomes this scope's when it takes over ({@link PageScope.goLive}).
 */
import { StandbyPage, type PageFunctions } from './standbyPage';

type Listener = [target: EventTarget, type: string, fn: EventListenerOrEventListenerObject, opts: boolean | EventListenerOptions | undefined];

/** Prune listeners on detached elements once the list grows past this (a UI that makes and drops elements). */
const PRUNE_AT = 4000;
/** A session's sounds stop this long after it ends (its bus has faded by then), ms. */
const SOUND_TAIL = 700;
/** The console methods a session may wrap. */
const CONSOLE_METHODS = ['log', 'info', 'warn', 'error', 'debug'] as const;

export class PageScope {
  private listeners: Listener[] = [];
  private readonly timeouts = new Set<number>();
  private readonly intervals = new Set<number>();
  private audio: BaseAudioContext[] = [];
  private sounds = new Set<AudioScheduledSourceNode>();
  /** The console's methods and the page's error handlers as they were at `open()` (a session's log capture wraps them). */
  private globals: { console: Record<string, unknown>; onerror: unknown; onunhandledrejection: unknown } | null = null;
  private recording = false;
  private paused = 0;

  /** Wrap the page's APIs (once per page). */
  constructor(private readonly win: Window & typeof globalThis = window) {
    const self = this;
    const proto = win.EventTarget.prototype;
    const add = proto.addEventListener;
    /**
     * What the player does (a key, a touch, a turned phone) finds the page on screen in place, also right after a task
     * of the next session's that hadn't said it stopped. Heard before any listener of a session, once for each type.
     */
    const guarded = new WeakMap<EventTarget, Set<string>>();
    const ownPage = (e: Event): void => {
      // (What code sends itself comes in the middle of a task, and is that code's.)
      if (e.isTrusted) self.behind?.taskOver();
    };
    const guard = (target: EventTarget, type: string): void => {
      const passesWindow = target instanceof win.Node;
      if (!passesWindow && target !== win && target !== win.visualViewport && !('MediaQueryList' in win && target instanceof win.MediaQueryList)) return;
      const at = passesWindow ? win : target;
      const types = guarded.get(at) ?? new Set<string>();
      if (types.has(type)) return;
      guarded.set(at, types.add(type));
      add.call(at, type, ownPage as EventListener, { capture: true, passive: true });
    };
    proto.addEventListener = function (this: EventTarget, type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | AddEventListenerOptions) {
      const next = self.nextPage;
      if (fn && next && next.listen(this ?? win, type, fn, opts)) return;
      if (fn && !next) guard(this ?? win, type);
      add.call(this, type, fn, opts);
      // (The next session's page keeps count of its own.)
      if (fn && self.on && !next) self.noteListener(this, type, fn, opts);
    };
    const remove = proto.removeEventListener;
    if (remove) {
      proto.removeEventListener = function (this: EventTarget, type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | EventListenerOptions) {
        self.nextPage?.unlisten(this ?? win, type, fn);
        remove.call(this, type, fn, opts);
      };
    }
    const setT = win.setTimeout.bind(win);
    const clearT = win.clearTimeout.bind(win);
    const setI = win.setInterval.bind(win);
    const clearI = win.clearInterval.bind(win);
    /**
     * `fn`, which isn't the next session's, as a task of its own: the page is the one on screen again by then, also
     * where the next session's code stopped to wait for something without saying so. (A frame of the game drawn in the
     * next one's page would ask for the frame after it there too, and so on for good.)
     */
    const here = <A extends unknown[]>(fn: (...a: A) => unknown) => (...a: A): void => {
      self.behind?.taskOver();
      fn(...a);
    };
    win.setTimeout = ((fn: TimerHandler, ms?: number, ...args: unknown[]) => {
      const next = self.nextPage;
      if (next && typeof fn === 'function') return setT(next.timeout(fn as (...a: unknown[]) => unknown), ms, ...args);
      // What outlives the session goes on doing so from its own timers.
      if (self.away && typeof fn === 'function') return setT(here((...a: unknown[]) => self.outside(() => (fn as (...x: unknown[]) => void)(...a))), ms, ...args);
      if (typeof fn !== 'function') return setT(fn, ms, ...args);
      if (!self.on) return setT(here(fn as (...x: unknown[]) => void), ms, ...args);
      const id: number = setT(here((...a: unknown[]) => {
        self.timeouts.delete(id);
        (fn as (...x: unknown[]) => void)(...a);
      }), ms, ...args);
      self.timeouts.add(id);
      return id;
    }) as typeof win.setTimeout;
    win.clearTimeout = ((id?: number) => {
      if (id !== undefined) self.timeouts.delete(id);
      clearT(id);
    }) as typeof win.clearTimeout;
    win.setInterval = ((fn: TimerHandler, ms?: number, ...args: unknown[]) => {
      const next = self.nextPage;
      if (next && typeof fn === 'function') return next.interval(fn as (...a: unknown[]) => unknown, ms, args);
      if (self.away && typeof fn === 'function') return setI(here((...a: unknown[]) => self.outside(() => (fn as (...x: unknown[]) => void)(...a))), ms, ...args);
      const id = setI(typeof fn === 'function' ? here(fn as (...x: unknown[]) => void) : fn, ms, ...args);
      if (self.on) self.intervals.add(id);
      return id;
    }) as typeof win.setInterval;
    win.clearInterval = ((id?: number) => {
      // (A negative one was given out by a session before it was on screen.)
      const real = id !== undefined && id < 0 ? (self.behind?.clear(id) ?? self.stoodIn?.clear(id) ?? undefined) : id;
      if (real !== undefined) self.intervals.delete(real);
      clearI(real);
    }) as typeof win.clearInterval;
    const raf = win.requestAnimationFrame?.bind(win);
    if (raf) {
      win.requestAnimationFrame = (fn) => {
        const next = self.nextPage;
        if (next) return raf((t) => void next.run(() => fn(t)));
        return raf(here(self.away ? (t: number) => self.outside(() => fn(t)) : fn));
      };
    }
    // (A message comes sooner than any timer, which waits 4 ms once one has set another.)
    const { port1, port2 } = 'MessageChannel' in win ? new win.MessageChannel() : { port1: null, port2: null };
    const due: (() => void)[] = [];
    if (port1) port1.onmessage = () => due.shift()?.();
    const soon = (fn: () => void): void => {
      if (!port2) return void setT(fn, 0);
      due.push(fn);
      port2.postMessage(null);
    };
    this.page = {
      listen: (t, type, fn, opts) => t.addEventListener(type, fn, opts),
      setTimeout: setT as PageFunctions['setTimeout'],
      soon,
      setInterval: (fn, ms, ...args) => {
        const id = setI(fn, ms, ...args);
        self.intervals.add(id);
        return id;
      },
      clearInterval: clearI,
      requestAnimationFrame: raf,
    };
    this.clearT = clearT;
    this.clearI = clearI;
    // Sounds: a loop goes on for as long as its context, which may be the page's own.
    for (const k of ['AudioScheduledSourceNode', 'AudioBufferSourceNode'] as const) {
      const at = (win as unknown as Record<string, { prototype: AudioScheduledSourceNode } | undefined>)[k]?.prototype;
      if (!at || !Object.hasOwn(at, 'start')) continue;
      const start = at.start as (...a: unknown[]) => void;
      at.start = function (this: AudioScheduledSourceNode, ...a: unknown[]) {
        start.apply(this, a);
        if (!self.on || self.sounds.has(this)) return;
        self.sounds.add(this);
        const { sounds } = self;
        add.call(this, 'ended', () => sounds.delete(this), { once: true });
      };
    }
    for (const k of ['AudioContext', 'webkitAudioContext'] as const) {
      const AC = (win as unknown as Record<string, (new (o?: AudioContextOptions) => AudioContext) | undefined>)[k];
      if (!AC) continue;
      const Tracked = class extends AC {
        constructor(o?: AudioContextOptions) {
          super(o);
          if (self.on) self.audio.push(this);
        }
      };
      (win as unknown as Record<string, unknown>)[k] = Tracked;
    }
  }

  /** The page's own functions, for a page getting ready. */
  private readonly page: PageFunctions;
  /** The next session's page while it gets ready, and the last one that did (its stand-in intervals). */
  private behind: StandbyPage | null = null;
  private stoodIn: StandbyPage | null = null;

  /** The number of the session whose code runs now: the one on screen, or the one getting ready. */
  get session(): number {
    return this.nextPage?.id ?? this.stoodIn?.id ?? 0;
  }

  /** The next session's page if its code is what runs now. */
  private get nextPage(): StandbyPage | null {
    return this.behind?.entered && !this.away ? this.behind : null;
  }

  private readonly clearT: (id?: number) => void;
  private readonly clearI: (id?: number) => void;

  private get on(): boolean {
    return this.recording && this.paused === 0 && !this.away;
  }

  /** Inside {@link outside}. */
  private away = false;

  /**
   * Run `fn` for something the page keeps from session to session (the radio, the audio context): nothing it
   * attaches, starts or schedules now, or later from a timer it sets here, is the session's.
   */
  outside<T>(fn: () => T): T {
    const was = this.away;
    this.away = true;
    try {
      return fn();
    } finally {
      this.away = was;
    }
  }

  /** `o`, an object the page keeps from session to session: every call of it runs {@link outside} the session's. */
  keep<T extends object>(o: T): T {
    const calls = new Map<unknown, unknown>();
    return new Proxy(o, {
      get: (t, k) => {
        const v = Reflect.get(t, k, t);
        if (typeof v !== 'function') return v;
        if (!calls.has(v)) calls.set(v, (...a: unknown[]) => this.outside(() => (v as (...x: unknown[]) => unknown).apply(t, a)));
        return calls.get(v);
      },
      set: (t, k, v) => Reflect.set(t, k, v, t),
    });
  }

  private noteListener(target: EventTarget, type: string, fn: EventListenerOrEventListenerObject, opts: boolean | AddEventListenerOptions | undefined): void {
    const capture = typeof opts === 'boolean' ? opts : !!opts?.capture;
    this.listeners.push([target, type, fn, { capture }]);
    if (this.listeners.length > PRUNE_AT) {
      this.listeners = this.listeners.filter(([t]) => !(t instanceof this.win.Node) || t.isConnected || t === this.win.document);
    }
  }

  /** Start recording a session. */
  open(): void {
    this.recording = true;
    const c = this.win.console as unknown as Record<string, unknown>;
    this.globals = {
      console: Object.fromEntries(CONSOLE_METHODS.map((k) => [k, c[k]])),
      onerror: this.win.onerror,
      onunhandledrejection: this.win.onunhandledrejection,
    };
  }

  /**
   * A page for the next session to get ready in, behind the one on screen: `markup` and `attrs` as `index.html` wrote
   * them. One at a time. `globals`: the window properties every session makes its own of, as the first found them.
   */
  prepare(markup: readonly Node[], attrs: ConstructorParameters<typeof StandbyPage>[3], globals: Record<string, unknown>): StandbyPage {
    this.behind?.drop();
    const console = this.globals?.console ?? (Object.fromEntries(CONSOLE_METHODS.map((k) => [k, (this.win.console as unknown as Record<string, unknown>)[k]])));
    this.behind = new StandbyPage(this.win, this.page, markup, attrs, { console, globals });
    return this.behind;
  }

  /** The player turned back: the page getting ready isn't needed. */
  drop(): void {
    this.behind?.drop();
    this.behind = null;
  }

  /**
   * The page that got ready takes over: the running session's things come off, the new one's go on. In one task, and
   * the rest of that task is the new session's, even one begun {@link outside} the old one's.
   */
  goLive(canvas: Element, keep: readonly Element[] = [], keepHtmlAttrs: readonly string[] = []): ReturnType<PageScope['close']> | null {
    const next = this.behind;
    if (!next) return null;
    next.leave();
    const took = this.close();
    this.open();
    this.behind = null;
    this.stoodIn = next;
    this.away = false;
    for (const l of next.goLive(canvas, keep, keepHtmlAttrs)) this.noteListener(l.target, l.type, l.fn, l.opts);
    return took;
  }

  /** Run `fn` (and what it awaits) with recording off: what it attaches outlives the session. */
  async pause<T>(fn: () => Promise<T> | T): Promise<T> {
    this.paused++;
    try {
      return await fn();
    } finally {
      this.paused--;
    }
  }

  /** Stop recording and take off everything recorded: listeners, pending timers, audio. */
  close(): { listeners: number; timers: number; audio: number } {
    this.recording = false;
    const out = { listeners: this.listeners.length, timers: this.timeouts.size + this.intervals.size, audio: this.audio.length };
    for (const [t, type, fn, opts] of this.listeners) {
      try {
        t.removeEventListener(type, fn, opts);
      } catch {
        // A target that's gone.
      }
    }
    this.listeners = [];
    for (const id of this.timeouts) this.clearT(id);
    for (const id of this.intervals) this.clearI(id);
    this.timeouts.clear();
    this.intervals.clear();
    for (const a of this.audio) {
      if ('close' in a && a.state !== 'closed') void (a as AudioContext).close().catch(() => {});
    }
    this.audio = [];
    // Sounds on a context that goes on: over once the bus they play on has faded (`AudioBus.fadeOut`).
    const { sounds } = this;
    this.sounds = new Set();
    if (sounds.size) {
      this.page.setTimeout(() => {
        for (const n of sounds) {
          try {
            n.stop();
          } catch {
            // Never started, or its context closed.
          }
          n.disconnect();
        }
      }, SOUND_TAIL);
    }
    // Unwrapped again: a wrapper left in place would keep its session (and, wrapped by the next, every one after).
    const g = this.globals;
    if (g) {
      Object.assign(this.win.console, g.console);
      this.win.onerror = g.onerror as OnErrorEventHandler;
      this.win.onunhandledrejection = g.onunhandledrejection as Window['onunhandledrejection'];
      this.globals = null;
    }
    return out;
  }
}
