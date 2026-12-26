/**
 * Frame-time statistics and hitch attribution — the pure, DOM-free and renderer-free core shared by every
 * measuring tool in the engine:
 *
 *  - `PerfProbe` (`src/webgpu/core/perfProbe.ts`): always-on per-frame instrumentation (frame interval, JS time,
 *    pipeline compiles, post-chain rebuilds, uploads, marks) that records a {@link HitchRecord} for every long frame;
 *  - `GameBenchmark` (`src/webgpu/game/benchmark.ts`): scripted game scenarios, reported with {@link summarizeFrames},
 *    {@link frameHistogram} and {@link aggregateHitches};
 *  - `DebugDiagnostics`, Render Lab's settings sweep and the legacy `BenchmarkRunner` use the same percentiles.
 *
 * Percentiles are nearest-rank on the ascending sample (`sorted[min(n-1, floor(p·n))]`), the convention the engine's
 * tools have always used, so numbers stay comparable with older reports.
 */

/** Frame intervals above these (ms) are hitches: noticeable (> 50), a stall (> 250), a freeze (> 1000). */
export const HITCH_THRESHOLDS_MS = [50, 250, 1000] as const;

/**
 * Upper edges (ms) of the frame-time histogram buckets: ≤ 8.4 (120 Hz), ≤ 16.7 (60), ≤ 25, ≤ 33.4 (30), ≤ 50, ≤ 100,
 * ≤ 250, ≤ 1000, and a final open bucket for everything slower.
 */
export const FRAME_HISTOGRAM_EDGES_MS = [8.4, 16.7, 25, 33.4, 50, 100, 250, 1000] as const;

/** Nearest-rank percentile of an ascending array (`p` in [0, 1]); 0 for an empty one. */
export function percentileSorted(sorted: ArrayLike<number>, p: number): number {
  const n = sorted.length;
  if (n === 0) return 0;
  return sorted[Math.max(0, Math.min(n - 1, Math.floor(p * n)))];
}

/** Nearest-rank percentile of unsorted values (copies and sorts). */
export function percentile(values: ArrayLike<number>, p: number): number {
  return percentileSorted(Float64Array.from(values as ArrayLike<number>).sort(), p);
}

export interface FrameSummary {
  frames: number;
  /** Sum of the intervals (ms): the measured wall time. */
  totalMs: number;
  avgMs: number;
  /** Frames per second over the window (`frames / total time`). */
  avgFps: number;
  p50: number;
  p95: number;
  p99: number;
  maxMs: number;
  /** 1 % low: the frame rate of the 99th-percentile frame. */
  low1Fps: number;
  /** Frames slower than 30 fps (> 33.4 ms). */
  over33: number;
}

/** Summary statistics of the first `count` frame intervals (ms) of `values`. */
export function summarizeFrames(values: ArrayLike<number>, count = values.length): FrameSummary {
  const n = Math.max(0, Math.min(count, values.length));
  if (n === 0) return { frames: 0, totalMs: 0, avgMs: 0, avgFps: 0, p50: 0, p95: 0, p99: 0, maxMs: 0, low1Fps: 0, over33: 0 };
  const sorted = new Float64Array(n);
  let sum = 0;
  let over33 = 0;
  for (let i = 0; i < n; i++) {
    const v = values[i];
    sorted[i] = v;
    sum += v;
    if (v > 33.4) over33++;
  }
  sorted.sort();
  const avgMs = sum / n;
  const p99 = percentileSorted(sorted, 0.99);
  return {
    frames: n,
    totalMs: sum,
    avgMs,
    avgFps: avgMs > 0 ? 1000 / avgMs : 0,
    p50: percentileSorted(sorted, 0.5),
    p95: percentileSorted(sorted, 0.95),
    p99,
    maxMs: sorted[n - 1],
    low1Fps: p99 > 0 ? 1000 / p99 : 0,
    over33,
  };
}

export interface FrameHistogram {
  /** Upper bucket edges (ms); `counts` has one more entry, for frames above the last edge. */
  edges: number[];
  counts: number[];
}

/** Count frame intervals per bucket (`value ≤ edge`, first matching edge; the last bucket is open). */
export function frameHistogram(values: ArrayLike<number>, count = values.length, edges: readonly number[] = FRAME_HISTOGRAM_EDGES_MS): FrameHistogram {
  const counts = new Array<number>(edges.length + 1).fill(0);
  const n = Math.min(count, values.length);
  for (let i = 0; i < n; i++) {
    const v = values[i];
    let b = 0;
    while (b < edges.length && v > edges[b]) b++;
    counts[b]++;
  }
  return { edges: [...edges], counts };
}

/** One-line histogram, e.g. `≤16.7:812 ≤33.4:40 ≤50:3 >1000:1` (empty buckets omitted). */
export function formatHistogram(h: FrameHistogram): string {
  const parts: string[] = [];
  for (let i = 0; i < h.counts.length; i++) {
    if (!h.counts[i]) continue;
    parts.push(i < h.edges.length ? `≤${h.edges[i]}:${h.counts[i]}` : `>${h.edges[h.edges.length - 1]}:${h.counts[i]}`);
  }
  return parts.join(' ') || '–';
}

/** A frame gap at least this long with no work to explain it is treated as a pause (see {@link isPausedInterval}). */
export const PAUSE_GAP_MS = 5000;

/** What is known about one frame interval when deciding whether the page was paused rather than frozen. */
export interface FrameGapEvidence {
  intervalMs: number;
  /** Main-thread time of that frame. */
  jsMs: number;
  /** The page was hidden at some point in the interval (`document.visibilityState`, `visibilitychange`). */
  hidden: boolean;
  /** Compile / rebuild / long-task work in that frame or the two before it (pipelined GPU work stalls later). */
  work: number;
}

/**
 * Was this interval a pause (tab hidden, window minimised, laptop asleep) rather than a frame the player waited for?
 * A pause is excluded from fps, percentiles, max, the histogram and the hitch counts and reported on its own
 * ("paused (tab hidden) N s"). Hidden → paused. As a fallback for pauses the visibility API misses (rAF throttled
 * while occluded, a debugger break, sleep): a gap of `gapMs` or more with under 5% of it on the main thread and no
 * compile, rebuild or long-task work around it. A real freeze (a 10 s compile, a GPU wait after one) has that work
 * nearby and stays a hitch.
 */
export function isPausedInterval(e: FrameGapEvidence, gapMs = PAUSE_GAP_MS): boolean {
  if (e.hidden) return true;
  return e.intervalMs >= gapMs && e.jsMs < e.intervalMs * 0.05 && e.work === 0;
}

/** Hitch counts. Cumulative: a 1.2 s freeze counts in all three. */
export interface HitchCounts {
  over50: number;
  over250: number;
  over1000: number;
}

export function emptyHitchCounts(): HitchCounts {
  return { over50: 0, over250: 0, over1000: 0 };
}

/** Add one frame interval to `counts` (no-op below the first threshold). Returns whether it was a hitch. */
export function addHitch(counts: HitchCounts, intervalMs: number, thresholds: readonly number[] = HITCH_THRESHOLDS_MS): boolean {
  if (!(intervalMs > thresholds[0])) return false;
  counts.over50++;
  if (intervalMs > thresholds[1]) counts.over250++;
  if (intervalMs > thresholds[2]) counts.over1000++;
  return true;
}

/** Hitch counts of the first `count` intervals of `values`. */
export function countHitches(values: ArrayLike<number>, count = values.length, thresholds: readonly number[] = HITCH_THRESHOLDS_MS): HitchCounts {
  const c = emptyHitchCounts();
  const n = Math.min(count, values.length);
  for (let i = 0; i < n; i++) addHitch(c, values[i], thresholds);
  return c;
}

/**
 * What happened in the frame before a long frame interval (everything recorded since the previous frame started):
 * the probe's evidence for what caused the hitch.
 */
export interface HitchRecord {
  /** `performance.now()` at the start of the late frame (ms). */
  atMs: number;
  /** Frame number (probe frame counter). */
  frame: number;
  /** The long interval between two frame starts (ms). */
  intervalMs: number;
  /** Main-thread time inside the instrumented frame (game update + render submission), ms. */
  jsMs: number;
  /** `intervalMs - jsMs - behindMs`: time spent waiting (GPU / compositor / driver compile / other tasks), ms. */
  waitMs: number;
  /**
   * The longest stretch outside the frame's own js in which the main thread answered nothing at all (a timer beside the
   * game found it busy), ms: a long wait with this is something on the page or in the browser, one without it is the
   * GPU's or the system's. Left out where it is short or not known.
   */
  heldMs?: number;
  /**
   * Main-thread time spent on something that isn't on screen yet, such as the next level built between the
   * frames of this one (`probe.noteBehind`), ms, and what the longest piece of it was.
   */
  behindMs?: number;
  behind?: string;
  /** What that work gave the GPU in this interval (`probe.background`). */
  behindGpu?: { pipelines: number; textures: number; buffers: number; bytes: number };
  /** Pipelines asked for beside the game that weren't ready when the interval began: how many, and the one that took longest (so far). */
  compiling?: { count: number; ms: number; label: string };
  /** Render pipelines created (WebGPU `GPURenderPipeline`, WebGL 2 linked program). */
  pipelines: number;
  /** Compute pipelines created. */
  computePipelines: number;
  /** Shader stages created (WebGPU shader modules / WebGL 2 shader compiles). */
  programs: number;
  /** Node-material builds (TSL → WGSL/GLSL code generation, main thread). */
  nodeBuilds: number;
  /** Main-thread ms inside pipeline/program creation and node builds. */
  compileMs: number;
  /** Post-chain rebuilds (GamePipeline `rebuild()`). */
  postRebuilds: number;
  /** Why the chain was rebuilt: changed setting keys, `tier:…`, `resize`, `effect:…`, `view`, … */
  rebuildReasons: string[];
  rebuildMs: number;
  /** Textures created or re-uploaded. */
  textures: number;
  /** Geometry buffers created. */
  buffers: number;
  /** Bytes of those textures and buffers (three's estimate). */
  uploadBytes?: number;
  uploadMs: number;
  /** Canvas resizes. */
  resizes: number;
  /** Game marks (`probe.mark(label)`): spawns, asset loads, map switches … */
  marks: string[];
  /** Material / object names of the pipelines created (first few). */
  labels: string[];
  /** Long-task time (PerformanceObserver 'longtask') overlapping the frame, ms; -1 where unsupported. */
  longTaskMs: number;
  /**
   * Evidence from the two frames before: GPU work is pipelined, so a pipeline created (or a chain rebuilt) in one frame
   * often stalls the next frame or the one after (the driver compiles while the queue waits).
   */
  earlier: { pipelines: number; postRebuilds: number; rebuildReasons: string[]; labels: string[] };
}

/** The primary cause of a hitch, from the evidence in its record (most specific first). */
export function hitchCause(h: HitchRecord): string {
  if (h.postRebuilds > 0 || h.earlier?.postRebuilds > 0) return 'post rebuild';
  if (h.pipelines + h.computePipelines > 0 || h.earlier?.pipelines > 0) return 'pipeline compile';
  if (h.nodeBuilds > 0 || h.programs > 0) return 'shader build';
  if (h.textures + h.buffers > 0 && h.uploadMs > 4) return 'upload';
  if (h.resizes > 0) return 'resize';
  if ((h.behindMs ?? 0) > h.intervalMs * 0.4) return 'built behind';
  if ((h.heldMs ?? 0) > h.intervalMs * 0.5) return 'page held';
  if (h.marks.length > 0) return `mark:${h.marks[0]}`;
  if (h.jsMs > h.intervalMs * 0.5) return 'js';
  // A long task (≥ 50 ms by definition) that merely touches the frame's edge says nothing about it.
  if (h.longTaskMs >= Math.min(50, h.intervalMs * 0.5)) return 'long task';
  return 'wait (gpu/os)';
}

const r1 = (v: number) => (Math.round(v * 10) / 10).toString();
const megabytes = (bytes: number | undefined) => (bytes && bytes >= 5e4 ? ` ${r1(bytes / 1e6)}MB` : '');

/** One line describing a hitch and its evidence. */
export function describeHitch(h: HitchRecord): string {
  const ev: string[] = [];
  if (h.postRebuilds) ev.push(`post rebuild ×${h.postRebuilds}${h.rebuildReasons.length ? ` [${h.rebuildReasons.join(', ')}]` : ''} ${r1(h.rebuildMs)}ms`);
  if (h.pipelines || h.computePipelines) ev.push(`${h.pipelines} render + ${h.computePipelines} compute pipelines`);
  if (h.nodeBuilds) ev.push(`${h.nodeBuilds} node builds`);
  if (h.programs) ev.push(`${h.programs} shaders`);
  if (h.compileMs >= 0.5) ev.push(`compile js ${r1(h.compileMs)}ms`);
  if (h.textures || h.buffers) ev.push(`uploads ${h.textures} tex / ${h.buffers} buf${megabytes(h.uploadBytes)} ${r1(h.uploadMs)}ms`);
  if (h.resizes) ev.push('resize');
  if (h.marks.length) ev.push(`marks: ${h.marks.join(', ')}`);
  if ((h.behindMs ?? 0) >= 1) ev.push(`built behind ${r1(h.behindMs!)}ms${h.behind ? ` (${h.behind})` : ''}`);
  const b = h.behindGpu;
  if (b) ev.push(`given to the GPU for it: ${b.pipelines} pipelines, ${b.textures} tex / ${b.buffers} buf${megabytes(b.bytes)}`);
  if (h.compiling) ev.push(`${h.compiling.count} compiling, longest ${r1(h.compiling.ms)}ms (${h.compiling.label})`);
  if (h.heldMs !== undefined) ev.push(`page held ${r1(h.heldMs)}ms`);
  if (h.longTaskMs >= 1) ev.push(`longtask ${r1(h.longTaskMs)}ms`);
  if (h.labels.length) ev.push(`(${h.labels.join(', ')})`);
  const e = h.earlier;
  if (e && (e.pipelines || e.postRebuilds)) {
    ev.push(`frames before: ${e.postRebuilds ? `post rebuild [${e.rebuildReasons.join(', ')}] ` : ''}${e.pipelines ? `${e.pipelines} pipelines${e.labels.length ? ` (${e.labels.join(', ')})` : ''}` : ''}`.trim());
  }
  return `${r1(h.intervalMs)}ms @${r1(h.atMs / 1000)}s [${hitchCause(h)}] js ${r1(h.jsMs)} / wait ${r1(h.waitMs)}${ev.length ? ' — ' + ev.join('; ') : ''}`;
}

export interface HitchCauseTotal {
  count: number;
  totalMs: number;
  maxMs: number;
}

export interface HitchAggregate {
  counts: HitchCounts;
  /** Hitches per primary cause ({@link hitchCause}). */
  byCause: Record<string, HitchCauseTotal>;
  /** Pipelines / rebuilds seen inside hitch frames. */
  pipelinesInHitches: number;
  rebuildsInHitches: number;
  /** The worst hitches, longest first. */
  worst: HitchRecord[];
}

/** Aggregate hitch records: counts by bucket, totals per cause, the `top` worst. */
export function aggregateHitches(hitches: readonly HitchRecord[], top = 5, thresholds: readonly number[] = HITCH_THRESHOLDS_MS): HitchAggregate {
  const counts = emptyHitchCounts();
  const byCause: Record<string, HitchCauseTotal> = {};
  let pipelinesInHitches = 0;
  let rebuildsInHitches = 0;
  for (const h of hitches) {
    if (!addHitch(counts, h.intervalMs, thresholds)) continue;
    const c = hitchCause(h);
    const t = (byCause[c] ??= { count: 0, totalMs: 0, maxMs: 0 });
    t.count++;
    t.totalMs += h.intervalMs;
    t.maxMs = Math.max(t.maxMs, h.intervalMs);
    pipelinesInHitches += h.pipelines + h.computePipelines + (h.earlier?.pipelines ?? 0);
    rebuildsInHitches += h.postRebuilds + (h.earlier?.postRebuilds ?? 0);
  }
  const worst = hitches.filter((h) => h.intervalMs > thresholds[0]).sort((a, b) => b.intervalMs - a.intervalMs).slice(0, top);
  return { counts, byCause, pipelinesInHitches, rebuildsInHitches, worst };
}

/**
 * Fixed-capacity ring of frame intervals (Float32Array): `push` never allocates, `copyTo` / `summary` read the last
 * `count` values in insertion order.
 */
export class FrameRing {
  private readonly buf: Float32Array;
  private head = 0;
  private n = 0;

  constructor(readonly capacity = 600) {
    this.buf = new Float32Array(Math.max(1, capacity));
  }

  get count(): number {
    return this.n;
  }

  push(v: number): void {
    this.buf[this.head] = v;
    this.head = (this.head + 1) % this.buf.length;
    if (this.n < this.buf.length) this.n++;
  }

  clear(): void {
    this.head = 0;
    this.n = 0;
  }

  /** The most recent value (0 when empty). */
  last(): number {
    return this.n ? this.buf[(this.head - 1 + this.buf.length) % this.buf.length] : 0;
  }

  /** Copy the stored values, oldest first, into `out` (allocated when omitted). */
  copyTo(out: Float32Array = new Float32Array(this.n)): Float32Array {
    const start = (this.head - this.n + this.buf.length) % this.buf.length;
    for (let i = 0; i < this.n; i++) out[i] = this.buf[(start + i) % this.buf.length];
    return out;
  }

  summary(): FrameSummary {
    return summarizeFrames(this.copyTo());
  }
}
