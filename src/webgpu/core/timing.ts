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
  private sectionActive = false;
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
    this.supported = typeof b?.beginTimer === 'function' && typeof b?.endTimer === 'function' && (b.isWebGPUBackend ? b.hasTimestamp !== false : !!b.disjoint);
    this.timer = new THREE.GPUTimer(renderer);
  }

  begin(label: string): void {
    this.label = label;
    if (!this.enabled || this.sectionActive) return;
    try {
      this.timer.begin();
      this.sectionActive = true;
    } catch {
      this.sectionActive = false;
    }
  }

  end(): void {
    const lbl = this.label;
    this.label = null;
    if (!this.enabled || !lbl || !this.sectionActive) return;
    const generation = this.generation;
    this.sectionActive = false;
    try {
      const p = this.timer.end();
      if (!p) return;
      p.then((res) => {
        if (generation !== this.generation || !res || typeof res.delta !== 'number' || !isFinite(res.delta) || res.delta <= 0) return;
        const prev = this.ms.get(lbl);
        this.raw.set(lbl, res.delta);
        this.ms.set(lbl, prev === undefined ? res.delta : prev * 0.9 + res.delta * 0.1);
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
