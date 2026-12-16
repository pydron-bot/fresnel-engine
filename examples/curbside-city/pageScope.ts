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
 */
type Listener = [target: EventTarget, type: string, fn: EventListenerOrEventListenerObject, opts: boolean | EventListenerOptions | undefined];

/** Prune listeners on detached elements once the list grows past this (a UI that makes and drops elements). */
const PRUNE_AT = 4000;
/** The console methods a session may wrap. */
const CONSOLE_METHODS = ['log', 'info', 'warn', 'error', 'debug'] as const;

export class PageScope {
  private listeners: Listener[] = [];
  private readonly timeouts = new Set<number>();
  private readonly intervals = new Set<number>();
  private audio: BaseAudioContext[] = [];
  /** The console's methods and the page's error handlers as they were at `open()` (a session's log capture wraps them). */
  private globals: { console: Record<string, unknown>; onerror: unknown; onunhandledrejection: unknown } | null = null;
  private recording = false;
  private paused = 0;

  /** Wrap the page's APIs (once per page). */
  constructor(private readonly win: Window & typeof globalThis = window) {
    const self = this;
    const proto = win.EventTarget.prototype;
    const add = proto.addEventListener;
    proto.addEventListener = function (this: EventTarget, type: string, fn: EventListenerOrEventListenerObject | null, opts?: boolean | AddEventListenerOptions) {
      add.call(this, type, fn, opts);
      if (fn && self.on) self.noteListener(this, type, fn, opts);
    };
    const setT = win.setTimeout.bind(win);
    const clearT = win.clearTimeout.bind(win);
    const setI = win.setInterval.bind(win);
    const clearI = win.clearInterval.bind(win);
    win.setTimeout = ((fn: TimerHandler, ms?: number, ...args: unknown[]) => {
      if (!self.on || typeof fn !== 'function') return setT(fn, ms, ...args);
      const id: number = setT((...a: unknown[]) => {
        self.timeouts.delete(id);
        (fn as (...x: unknown[]) => void)(...a);
      }, ms, ...args);
      self.timeouts.add(id);
      return id;
    }) as typeof win.setTimeout;
    win.clearTimeout = ((id?: number) => {
      if (id !== undefined) self.timeouts.delete(id);
      clearT(id);
    }) as typeof win.clearTimeout;
    win.setInterval = ((fn: TimerHandler, ms?: number, ...args: unknown[]) => {
      const id = setI(fn, ms, ...args);
      if (self.on) self.intervals.add(id);
      return id;
    }) as typeof win.setInterval;
    win.clearInterval = ((id?: number) => {
      if (id !== undefined) self.intervals.delete(id);
      clearI(id);
    }) as typeof win.clearInterval;
    this.clearT = clearT;
    this.clearI = clearI;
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

  private readonly clearT: (id?: number) => void;
  private readonly clearI: (id?: number) => void;

  private get on(): boolean {
    return this.recording && this.paused === 0;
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
