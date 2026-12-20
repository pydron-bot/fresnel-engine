/**
 * GPU time for the top bar, from WebGPURenderer's timestamp queries (`trackTimestamp`): WebGPU's timestamp-query
 * feature, or EXT_disjoint_timer_query_webgl2 on the WebGL 2 backend. Where neither is available (usual on phones
 * and Safari) `supported` is false.
 *
 * The renderer times every render pass it records (a scene, a shadow map, a post pass) under its own id, and sums
 * them per frame. `begin(label)` / `end()` note which ids were recorded in between, so after each resolve the
 * frame splits into sections (pre / main / env, as v0.5.0's timer queries did). Results arrive a few frames late;
 * the figures are smoothed.
 */
import * as THREE from 'three/webgpu';

interface Pool { queryOffsets: Map<string, number>; timestamps: Map<string, number> }
interface Backend { trackTimestamp?: boolean; isWebGPUBackend?: boolean; disjoint?: unknown; timestampQueryPool?: Record<string, Pool | null> }

export class GpuTimer {
  readonly supported: boolean;
  /** Smoothed milliseconds per section. */
  readonly ms = new Map<string, number>();
  /** Smoothed milliseconds for the whole frame (every pass, inside a section or not). */
  total = 0;
  private busy = false;
  private generation = 0;
  /** Raw render milliseconds for each completed resolve, before governor smoothing. */
  onSample: ((ms: number) => void) | null = null;

  /** Pause or resume timestamp recording between frames. Requires trackTimestamp at creation.
   * Leave enabled while an adaptive governor is using these samples. */
  setEnabled(enabled: boolean): void {
    const backend = this.renderer.backend as unknown as Backend;
    if (!this.supported || backend.trackTimestamp === enabled) return;
    backend.trackTimestamp = enabled;
    this.generation++;
    this.total = 0;
    this.pending.clear();
    this.ms.clear();
    this.before.clear();
    this.label = null;
  }

  get enabled(): boolean {
    return this.supported && !!(this.renderer.backend as unknown as Backend).trackTimestamp;
  }
  private label: string | null = null;
  /** Called after each resolve with every timed pass's GPU milliseconds, by timestamp id (diagnostics.ts). */
  onTimes: ((times: Map<string, number>) => void) | null = null;
  /** The section being recorded ('pre', 'main', 'env'), or null between sections. */
  get section(): string | null { return this.label; }
  private before = new Set<string>();
  /** Render-pass ids recorded in each section since the last resolve started. */
  private pending = new Map<string, string[]>();

  constructor(private renderer: THREE.WebGPURenderer) {
    const b = renderer.backend as unknown as Backend;
    this.supported = !!b.trackTimestamp && (!!b.isWebGPUBackend || !!b.disjoint);
  }

  private pool(): Pool | null {
    return (this.renderer.backend as unknown as Backend).timestampQueryPool?.[THREE.TimestampQuery.RENDER] ?? null;
  }

  begin(label: string): void {
    this.label = label;
    if (!this.enabled) return;
    this.before = new Set(this.pool()?.queryOffsets.keys() ?? []);
  }

  end(): void {
    const pool = this.pool();
    if (!this.enabled || !this.label || !pool) { this.label = null; return; }
    let ids = this.pending.get(this.label);
    if (!ids) this.pending.set(this.label, ids = []);
    for (const uid of pool.queryOffsets.keys()) if (!this.before.has(uid)) ids.push(uid);
    this.label = null;
  }

  /** Call once a frame, after rendering: folds in the frames whose queries have finished. */
  poll(): void {
    if (!this.enabled || this.busy) return;
    const generation = this.generation;
    this.busy = true;
    // This resolve covers the passes recorded so far, so it takes the section lists as they stand.
    const sections = this.pending;
    this.pending = new Map();
    this.renderer.resolveTimestampsAsync(THREE.TimestampQuery.RENDER).then((ms) => {
      this.busy = false;
      if (generation !== this.generation || typeof ms !== 'number' || !isFinite(ms) || ms <= 0) return;
      this.total = this.total ? this.total * 0.9 + ms * 0.1 : ms;
      this.onSample?.(ms);
      const times = this.pool()?.timestamps;
      if (!times) return;
      this.onTimes?.(times);
      for (const [label, ids] of sections) {
        // Per frame: the section's passes summed, averaged over the frames they came from.
        let sum = 0;
        const frames = new Set<string>();
        for (const uid of ids) {
          const t = times.get(uid);
          if (t === undefined) continue;
          sum += t;
          frames.add(uid.slice(uid.lastIndexOf(':f')));
        }
        if (!frames.size) continue;
        const v = sum / frames.size, prev = this.ms.get(label);
        this.ms.set(label, prev === undefined ? v : prev * 0.9 + v * 0.1);
      }
    }, () => { this.busy = false; });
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

/**
 * May a new GPU timer query start now? WebGL 2 has one `TIME_ELAPSED_EXT` query at a time for the whole context, but
 * three r186 keeps one timestamp pool per query type (render / compute), each tracking only its own active query: a
 * compute pass inside a render pass, or a pool that runs full (it resets its own `activeQuery` to null while that
 * query is still running on the GPU, then begins the next) starts a second one, and the browser logs
 * "beginQuery: a query is already active" (about 90 per benchmark run in 6.5.1). No while any pool has a query
 * running; so a pass inside another is never timed on its own, and a pool only ever wraps with nothing running.
 */
export function timerQueryMayBegin(pools: Record<string, GuardPool | null | undefined>): boolean {
  for (const k in pools) if (pools[k] && pools[k]!.activeQuery !== null) return false;
  return true;
}

/**
 * Keep three's WebGL 2 backend to one GPU timer query at a time (see {@link timerQueryMayBegin}): a pass that starts
 * while another pass's query runs is simply not timed (it is inside the outer pass's time anyway). No-op on WebGPU
 * (its timestamp writes nest freely) and when called twice. Returns whether it installed.
 */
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
    // A pass whose query never began (guarded above) may have no pool of its type yet.
    if (!b.timestampQueryPool?.[type]) return;
    prepare(type, uid);
  };
  b.__fresnelQueryGuard = true;
  return true;
}
