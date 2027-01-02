/**
 * GPU time for the top bar, backed by three r188's `THREE.GPUTimer` (replacing removed `trackTimestamp` /
 * `resolveTimestampsAsync()`). Where the backend does not expose GPU timer queries (usual on phones and Safari),
 * `supported` is false and measurements are safely skipped.
 */
import * as THREE from 'three/webgpu';

interface TimerBackend {
  isWebGPUBackend?: boolean;
  disjoint?: unknown;
  /** Whether the device was given timestamp queries. */
  hasTimestamp?: boolean;
  beginTimer?: () => unknown;
  endTimer?: (m: unknown) => Promise<{ start: number | null; end: number | null; delta: number } | null>;
}

/** From when to when the GPU worked on each pass, in nanoseconds, as they come back. */
type Spans = [begin: bigint, end: bigint][];

/** How long the GPU worked, in ms: passes that overlap count once, and the time between them not at all. */
function busyMs(spans: Readonly<Spans>): number {
  let sum = 0n, until = 0n;
  for (const [begin, end] of [...spans].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
    // (A pass whose times were never written reads 0.)
    if (begin === 0n || end <= until || end <= begin) continue;
    sum += end - (begin > until ? begin : until);
    until = end;
  }
  return Number(sum) / 1e6;
}

/**
 * Have three's measurement note every pass by itself. On WebGPU it keeps only the earliest begin and the latest end: a
 * GPU that waits for the processor between two passes counts as busy, and a page that takes it 1 ms read 20 to 489.
 * (It writes an end where none is yet, so one that always says "none yet" is told all of them.) Null where three has
 * no times of passes to give: WebGL 2 measures the work itself.
 */
function notePasses(measurement: unknown): Spans | null {
  if (!measurement || typeof measurement !== 'object' || !('begin' in measurement) || !('finish' in measurement)) return null;
  const spans: Spans = [];
  let begin = 0n;
  Object.defineProperties(measurement, {
    begin: { get: () => null, set: (at: bigint) => { begin = at; } },
    finish: { get: () => null, set: (at: bigint) => { spans.push([begin, at]); } },
  });
  return spans;
}

export class GpuTimer {
  readonly supported: boolean;
  /** Smoothed milliseconds per section. */
  readonly ms = new Map<string, number>();
  private readonly raw = new Map<string, number>();
  /** Smoothed milliseconds for the whole frame. */
  total = 0;
  private busy = false;
  private generation = 0;
  private active = true;
  private readonly timer: THREE.GPUTimer;
  private readonly webgpu: boolean;
  private sectionActive = false;
  /** The passes of the section being recorded, or null where three measures the work by itself. */
  private spans: Spans | null = null;
  /** Raw render milliseconds for each completed resolve, before governor smoothing. */
  onSample: ((ms: number) => void) | null = null;
  /** Optional per-pass map (unused by `GPUTimer`, kept for API compatibility). */
  onTimes: ((times: Map<string, number>) => void) | null = null;

  /** Pause or resume timestamp recording between frames. */
  setEnabled(enabled: boolean): void {
    if (!this.supported || this.active === enabled) return;
    this.active = enabled;
    this.generation++;
    this.total = 0;
    this.ms.clear();
    this.raw.clear();
    this.label = null;
    this.sectionActive = false;
  }

  get enabled(): boolean {
    return this.supported && this.active;
  }

  private label: string | null = null;
  /** The section being recorded ('pre', 'main', 'env'), or null between sections. */
  get section(): string | null { return this.label; }

  constructor(private renderer: THREE.WebGPURenderer) {
    const b = renderer.backend as unknown as TimerBackend;
    this.webgpu = b?.isWebGPUBackend === true;
    this.supported = typeof b?.beginTimer === 'function' && typeof b?.endTimer === 'function' && (b.isWebGPUBackend ? b.hasTimestamp !== false : !!b.disjoint);
    this.timer = new THREE.GPUTimer(renderer);
  }

  begin(label: string): void {
    this.label = label;
    if (!this.enabled || this.sectionActive) return;
    try {
      this.timer.begin();
      this.spans = this.webgpu ? notePasses((this.timer as unknown as { _measurement: unknown })._measurement) : null;
      this.sectionActive = true;
    } catch {
      this.sectionActive = false;
    }
  }

  end(): void {
    const lbl = this.label;
    this.label = null;
    if (!this.enabled || !lbl || !this.sectionActive) return;
    const { generation, spans } = this;
    this.sectionActive = false;
    this.spans = null;
    try {
      const p = this.timer.end();
      if (!p) return;
      p.then((res) => {
        if (generation !== this.generation || !res) return;
        const ms = spans ? busyMs(spans) : res.delta;
        if (typeof ms !== 'number' || !isFinite(ms) || ms <= 0) return;
        const prev = this.ms.get(lbl);
        this.raw.set(lbl, ms);
        this.ms.set(lbl, prev === undefined ? ms : prev * 0.9 + ms * 0.1);
      }, () => {});
    } catch { /* ignore */ }
  }

  /** Call once a frame, after rendering: folds in the completed GPU section deltas. */
  poll(): void {
    if (!this.enabled || this.busy) return;
    this.busy = true;
    let sum = 0;
    for (const v of this.raw.values()) sum += v;
    if (sum > 0) {
      this.raw.clear();
      this.total = this.total ? this.total * 0.9 + sum * 0.1 : sum;
      this.onSample?.(sum);
    }
    this.busy = false;
  }

  /** "pre 0.4 · main 6.2 · env 0.1" */
  breakdown(): string {
    return [...this.ms].map(([k, v]) => `${k} ${v.toFixed(1)}`).join(' · ');
  }
}

/** The parts of three's WebGL timestamp-query pool {@link guardTimerQueries} looks at. */
interface GuardPool { activeQuery: number | null }
/** The parts of three's WebGL backend {@link guardTimerQueries} wraps. */
interface GuardBackend {
  isWebGPUBackend?: boolean;
  timestampQueryPool?: Record<string, GuardPool | null | undefined>;
  initTimestampQuery?: (type: string, uid: string) => void;
  prepareTimestampBuffer?: (type: string, uid: string) => void;
  __fresnelQueryGuard?: boolean;
}

/** Retained for compatibility with pre-r188 callers and unit tests. */
export function timerQueryMayBegin(pools: Record<string, GuardPool | null | undefined>): boolean {
  for (const k in pools) if (pools[k] && pools[k]!.activeQuery !== null) return false;
  return true;
}

/** No-op on WebGPU and on r188+ where `GPUTimer` manages query lifetimes directly. */
export function guardTimerQueries(backend: unknown): boolean {
  const b = backend as GuardBackend;
  if (!b || b.isWebGPUBackend || b.__fresnelQueryGuard || typeof b.initTimestampQuery !== 'function' || typeof b.prepareTimestampBuffer !== 'function') return false;
  const init = b.initTimestampQuery.bind(b);
  const prepare = b.prepareTimestampBuffer.bind(b);
  b.initTimestampQuery = (type, uid) => {
    if (!timerQueryMayBegin(b.timestampQueryPool ?? {})) return;
    init(type, uid);
  };
  b.prepareTimestampBuffer = (type, uid) => {
    if (!b.timestampQueryPool?.[type]) return;
    prepare(type, uid);
  };
  b.__fresnelQueryGuard = true;
  return true;
}
