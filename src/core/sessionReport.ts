/**
 * A play session on a real device, as numbers someone else can read: what it ran on, how the frame time held up from
 * one half minute to the next (a phone slows down as it warms), what each long frame was waiting for, and what
 * happened when. Nothing is sent anywhere: `DebugDiagnostics` saves it as a file, `scripts/session-report.mjs` reads it.
 *
 * What a browser won't tell is given as `{ unavailable: why }`, never as 0.
 */
import { lightingHealth, onLightingNote, type LightingHealth } from './lightingHealth';
import { describeHitch, hitchCause, percentile, type HitchCauseTotal, type HitchRecord } from './frameStats';

export const SESSION_FORMAT = 'fresnel-session-v1';

export type Reading = number | { unavailable: string };

/** A stretch of play (30 s by default). Times in ms unless said otherwise. */
export interface SessionSegment {
  /** Seconds since the page was opened. */
  at: number;
  /** Seconds of play in it, pauses left out. */
  seconds: number;
  frames: number;
  fps: number;
  p50: number;
  p95: number;
  max: number;
  /** Main thread, 95th percentile. */
  cpuP95: number;
  gpu: Reading;
  over50: number;
  over250: number;
  draws: number;
  triangles: number;
  tier: string;
  /** Pixels drawn, "width×height". */
  buffer: string;
  textures: number;
  geometries: number;
  textureMB: Reading;
  heapMB: Reading;
}

/** A step of loading. */
export interface LoadStep {
  step: string;
  ms: number;
  /** When it ended, ms from the start of loading. */
  at: number;
  /** It ran alongside the others, or is part of one: not in their sum. */
  parallel?: boolean;
}

export interface SessionEvent {
  at: number;
  kind: string;
  detail: string;
}

export interface SessionReport {
  format: typeof SESSION_FORMAT;
  app: string;
  version: string;
  started: string;
  page: string;
  device: {
    userAgent: string;
    backend: string;
    gpu: string;
    cores: Reading;
    memoryGB: Reading;
    screen: string;
    pixelRatio: number;
    touch: boolean;
  };
  /** ms from opening the page. */
  load: { firstFrame: Reading; ready: Reading; firstInput: Reading; steps?: LoadStep[]; notes?: Record<string, number | string> };
  total: { seconds: number; paused: number; frames: number; p50: number; p95: number; p99: number; over50: number; over250: number; over1000: number };
  segments: SessionSegment[];
  /** Long frames by what they waited for. */
  causes: Record<string, HitchCauseTotal>;
  slowest: string[];
  events: SessionEvent[];
  /** What was found on the GPU of the environment and three's table for shiny surfaces. Older sessions have none. */
  lighting?: LightingHealth;
  /** The one before, when it stopped without the page being closed: a crash, or the phone dropping the tab. */
  cutShort: Omit<SessionReport, 'cutShort'> | null;
}

/** What is measured: `GamePipeline`, or anything shaped like it. */
export interface SessionSource {
  readonly tier: string;
  readonly backendName?: string;
  readonly stats: { draws: number; triangles: number };
  readonly renderer: { readonly domElement?: { width: number; height: number }; readonly info: { memory: { geometries: number; textures: number } } };
  readonly gpuTimer?: { readonly enabled: boolean; readonly supported: boolean; readonly total: number } | null;
  readonly perf?: {
    readonly warm: boolean;
    readonly warmAtMs?: number;
    readonly lastJsMs?: number;
    onFrame?(fn: (intervalMs: number, nowMs: number, paused: boolean) => void): () => void;
    onHitch?(fn: (h: HitchRecord) => void): () => void;
    textureMemory?(top?: number): { bytes: number };
  };
}

interface Kept {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const SEGMENT_MS = 30_000;
const MAX_SEGMENTS = 240;
const MAX_EVENTS = 200;
const SLOWEST = 20;
/** Whole-session percentiles come from quarter-millisecond bins, so hours of play take no more room than minutes. */
const BIN_MS = 0.25;
const BINS = 8000;

const round = (v: number, d = 1): number => Math.round(v * 10 ** d) / 10 ** d;

export class SessionRecorder {
  private readonly segments: SessionSegment[] = [];
  private readonly events: SessionEvent[] = [];
  private readonly slowest: HitchRecord[] = [];
  private readonly causes: Record<string, HitchCauseTotal> = {};
  private readonly bins = new Uint32Array(BINS + 1);
  private readonly over = [0, 0, 0];
  private frames = 0;
  private playedMs = 0;
  private pausedMs = 0;
  private firstFrame = 0;
  private firstInput = 0;
  private intervals: number[] = [];
  private cpu: number[] = [];
  private segmentMs = 0;
  private segmentAt = 0;
  private tier: string;
  private readonly started = new Date().toISOString();
  private readonly cutShort: SessionReport['cutShort'];
  private readonly key: string;
  private readonly cleanups: (() => void)[] = [];

  /** Records `source` from now on, or null when it can't be measured. */
  static start(app: string, version: string, source: SessionSource, gpu: { renderer: string }, kept: Kept | null = storage()): SessionRecorder | null {
    return source.perf?.onFrame ? new SessionRecorder(app, version, source, gpu.renderer, kept) : null;
  }

  /** Where the time went until play could start, from a game that times it. */
  loading: (() => { steps: readonly LoadStep[]; notes?: Record<string, number | string> }) | null = null;

  private constructor(private readonly app: string, private readonly version: string, private readonly source: SessionSource, private readonly gpu: string, private readonly kept: Kept | null) {
    this.key = `fresnel.session:${app}`;
    this.cutShort = this.readCutShort();
    this.tier = source.tier;
    this.cleanups.push(onLightingNote((n) => this.event('lighting', n.detail, n.at), true));
    this.cleanups.push(source.perf!.onFrame!((ms, now, paused) => this.frame(ms, now, paused)));
    if (source.perf!.onHitch) this.cleanups.push(source.perf!.onHitch((h) => this.hitch(h)));
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const on = (to: EventTarget, type: string, fn: (e: Event) => void): void => {
      to.addEventListener(type, fn, { passive: true, capture: true });
      this.cleanups.push(() => to.removeEventListener(type, fn, { capture: true }));
    };
    const input = (e: Event): void => {
      if (e.isTrusted) this.firstInput ||= performance.now();
    };
    on(window, 'pointerdown', input);
    on(window, 'keydown', input);
    on(window, 'resize', () => this.event('resize', `${window.innerWidth}×${window.innerHeight}`));
    on(document, 'visibilitychange', () => {
      this.event('page', document.visibilityState);
      // The last chance to: a phone may drop a tab in the background without another word.
      this.keep(false);
    });
    on(window, 'pagehide', () => this.keep(true));
    on(window, 'pageshow', () => this.keep(false));
  }

  event(kind: string, detail: string, at = round(clock() / 1000)): void {
    // A frame that fails every time must not push out everything else.
    const last = this.events[this.events.length - 1];
    if (this.events.length >= MAX_EVENTS || (last?.kind === kind && last.detail === detail.slice(0, 300))) return;
    this.events.push({ at, kind, detail: detail.slice(0, 300) });
  }

  private frame(ms: number, now: number, paused: boolean): void {
    this.firstFrame ||= now;
    if (this.source.tier !== this.tier) {
      this.event('quality', `${this.tier} → ${this.source.tier}`);
      this.tier = this.source.tier;
    }
    if (paused) {
      this.pausedMs += ms;
      return;
    }
    // Loading is reported on its own.
    if (!this.source.perf!.warm || !(ms > 0)) return;
    if (this.intervals.length === 0) this.segmentAt = now - ms;
    this.frames++;
    this.playedMs += ms;
    this.segmentMs += ms;
    this.bins[Math.min(BINS, Math.floor(ms / BIN_MS))]++;
    if (ms > 50) this.over[0]++;
    if (ms > 250) this.over[1]++;
    if (ms > 1000) this.over[2]++;
    this.intervals.push(ms);
    this.cpu.push(this.source.perf!.lastJsMs ?? 0);
    if (this.segmentMs >= SEGMENT_MS) {
      this.segments.push(this.segment());
      if (this.segments.length > MAX_SEGMENTS) this.segments.shift();
      this.intervals = [];
      this.cpu = [];
      this.segmentMs = 0;
      this.keep(false);
    }
  }

  private hitch(h: HitchRecord): void {
    if (!this.source.perf!.warm) return;
    const t = (this.causes[hitchCause(h)] ??= { count: 0, totalMs: 0, maxMs: 0 });
    t.count++;
    t.totalMs = round(t.totalMs + h.intervalMs);
    t.maxMs = round(Math.max(t.maxMs, h.intervalMs));
    this.slowest.push(h);
    this.slowest.sort((a, b) => b.intervalMs - a.intervalMs);
    if (this.slowest.length > SLOWEST) this.slowest.length = SLOWEST;
  }

  private segment(): SessionSegment {
    const s = this.source;
    const { memory } = s.renderer.info;
    const heap = (globalThis.performance as { memory?: { usedJSHeapSize: number } } | undefined)?.memory?.usedJSHeapSize;
    const bytes = s.perf!.textureMemory?.(0).bytes;
    const t = s.gpuTimer;
    return {
      at: round(this.segmentAt / 1000),
      seconds: round(this.segmentMs / 1000),
      frames: this.intervals.length,
      fps: round((this.intervals.length * 1000) / this.segmentMs),
      p50: round(percentile(this.intervals, 0.5)),
      p95: round(percentile(this.intervals, 0.95)),
      max: round(this.intervals.reduce((a, b) => Math.max(a, b), 0)),
      cpuP95: round(percentile(this.cpu, 0.95)),
      gpu: t?.enabled && t.total > 0 ? round(t.total) : { unavailable: t?.supported ? 'GPU timing is off' : 'no timestamp queries here, or not asked for' },
      over50: this.intervals.filter((v) => v > 50).length,
      over250: this.intervals.filter((v) => v > 250).length,
      draws: s.stats.draws,
      triangles: s.stats.triangles,
      tier: s.tier,
      buffer: `${s.renderer.domElement?.width ?? 0}×${s.renderer.domElement?.height ?? 0}`,
      textures: memory.textures,
      geometries: memory.geometries,
      textureMB: bytes === undefined ? { unavailable: 'not counted' } : round(bytes / 2 ** 20),
      heapMB: heap === undefined ? { unavailable: 'this browser does not say' } : round(heap / 2 ** 20),
    };
  }

  private quantile(p: number): number {
    let left = p * this.frames;
    for (let i = 0; i <= BINS; i++) if ((left -= this.bins[i]) < 0) return round((i + 1) * BIN_MS, 2);
    return 0;
  }

  report(): SessionReport {
    const nav = typeof navigator === 'undefined' ? null : (navigator as Navigator & { deviceMemory?: number });
    const scr = typeof screen === 'undefined' ? null : screen;
    const warm = this.source.perf!.warmAtMs ?? 0;
    const yet = (ms: number): Reading => (ms > 0 ? Math.round(ms) : { unavailable: 'not yet' });
    return {
      format: SESSION_FORMAT,
      app: this.app,
      version: this.version,
      started: this.started,
      page: typeof location === 'undefined' ? '' : location.pathname + location.search,
      device: {
        userAgent: nav?.userAgent ?? '',
        backend: this.source.backendName ?? 'unknown',
        gpu: this.gpu,
        cores: nav?.hardwareConcurrency ?? { unavailable: 'this browser does not say' },
        memoryGB: nav?.deviceMemory ?? { unavailable: 'this browser does not say' },
        screen: scr ? `${scr.width}×${scr.height}` : '',
        pixelRatio: globalThis.devicePixelRatio ?? 1,
        touch: (nav?.maxTouchPoints ?? 0) > 0,
      },
      load: { firstFrame: yet(this.firstFrame), ready: yet(warm), firstInput: yet(this.firstInput), ...this.loadSteps() },
      total: {
        seconds: round(this.playedMs / 1000),
        paused: round(this.pausedMs / 1000),
        frames: this.frames,
        p50: this.quantile(0.5),
        p95: this.quantile(0.95),
        p99: this.quantile(0.99),
        over50: this.over[0],
        over250: this.over[1],
        over1000: this.over[2],
      },
      segments: this.intervals.length > 0 ? [...this.segments, this.segment()] : [...this.segments],
      causes: { ...this.causes },
      slowest: this.slowest.map(describeHitch),
      events: [...this.events],
      lighting: { ...lightingHealth, hidden: [...lightingHealth.hidden] },
      cutShort: this.cutShort,
    };
  }

  private loadSteps(): { steps?: LoadStep[]; notes?: Record<string, number | string> } {
    const l = this.loading?.();
    if (!l) return {};
    return { steps: l.steps.map((s) => ({ step: s.step, ms: Math.round(s.ms), at: Math.round(s.at), ...(s.parallel ? { parallel: true } : {}) })), notes: { ...l.notes } };
  }

  /** Leave the session where the next page load finds it. `closed`: the page was left, not lost. */
  private keep(closed: boolean): void {
    if (!this.kept || this.frames === 0) return;
    try {
      this.kept.setItem(this.key, JSON.stringify({ closed, report: { ...this.report(), cutShort: null } }));
    } catch {
      // No room: the session still saves by hand.
    }
  }

  private readCutShort(): SessionReport['cutShort'] {
    try {
      const last = JSON.parse(this.kept?.getItem(this.key) ?? 'null') as { closed?: boolean; report?: SessionReport } | null;
      return last && last.closed === false && last.report?.format === SESSION_FORMAT ? last.report : null;
    } catch {
      return null;
    }
  }

  dispose(): void {
    this.keep(true);
    for (const fn of this.cleanups.splice(0)) fn();
  }
}

function clock(): number {
  return typeof performance === 'undefined' ? 0 : performance.now();
}

function storage(): Kept | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}
