/**
 * Shareable performance recordings (`PerfRecorder`, `PerfRecording`):
 * a player taps Record on a phone, plays through a stutter or crossing, taps Stop, and downloads a compact JSON trace.
 * Studio (`examples/studio/profiler.html`) opens that file as a timeline showing frame parts, stalls, compiles,
 * uploads, memory, and downloads.
 */
import type { HitchRecord } from '../../core/frameStats';
import type { CompileEvent, PerfProbe } from './perfProbe';

export const PERF_RECORDING_FORMAT = 'fresnel-perf-recording-v1' as const;

export interface PerfFrameSample {
  atMs: number;
  frame: number;
  intervalMs: number;
  mainMs: number;
  compileMs: number;
  uploadMs: number;
  pipelines: number;
  nodeBuilds: number;
  textures: number;
  buffers: number;
}

export interface PerfMemorySample {
  atMs: number;
  heapUsedMB: number | null;
  heapTotalMB: number | null;
  geometries: number | null;
  textures: number | null;
}

export interface PerfDownloadSample {
  name: string;
  startMs: number;
  durationMs: number;
  transferSize: number;
  initiatorType: string;
}

export interface PerfRecordingSummary {
  frameCount: number;
  medianMs: number;
  p95Ms: number;
  maxMs: number;
  stallsOver50: number;
  stallsOver250: number;
  compileCount: number;
  totalCompileMs: number;
  totalUploadMs: number;
  totalDownloadBytes: number;
  peakHeapMB: number | null;
}

export interface PerfRecording {
  format: typeof PERF_RECORDING_FORMAT;
  createdAt: string;
  backend: string;
  tier: string;
  url: string;
  userAgent: string;
  viewport: { width: number; height: number; dpr: number };
  durationMs: number;
  frames: PerfFrameSample[];
  compiles: CompileEvent[];
  hitches: HitchRecord[];
  memory: PerfMemorySample[];
  downloads: PerfDownloadSample[];
  summary: PerfRecordingSummary;
}

export interface PerfRecorderOptions {
  probe?: PerfProbe | null;
  backend?: string;
  tier?: string;
  /** Optional provider for live renderer memory counts (`{ geometries, textures }`). */
  memoryStats?: () => { geometries?: number; textures?: number } | null;
  /** Max frame samples retained per recording (default `7200`, ~2 min at 60 fps). */
  maxFrames?: number;
  /** Memory sampling interval in ms (default `250`). */
  memoryIntervalMs?: number;
}

const percentile = (sorted: readonly number[], p: number): number => {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)));
  return +sorted[idx].toFixed(2);
};

/** Compute aggregate stats over a recording's frame, compile, memory, and download arrays. */
export function summarizePerfRecording(rec: Pick<PerfRecording, 'frames' | 'compiles' | 'memory' | 'downloads'>): PerfRecordingSummary {
  const intervals = rec.frames.map((f) => f.intervalMs).filter((v) => Number.isFinite(v) && v >= 0).sort((a, b) => a - b);
  let stallsOver50 = 0;
  let stallsOver250 = 0;
  let totalUploadMs = 0;
  for (const f of rec.frames) {
    if (f.intervalMs >= 50) stallsOver50++;
    if (f.intervalMs >= 250) stallsOver250++;
    totalUploadMs += f.uploadMs;
  }
  const totalCompileMs = rec.compiles.reduce((s, c) => s + c.ms, 0);
  const totalDownloadBytes = rec.downloads.reduce((s, d) => s + Math.max(0, d.transferSize), 0);
  let peakHeapMB: number | null = null;
  for (const m of rec.memory) {
    if (m.heapUsedMB !== null && (peakHeapMB === null || m.heapUsedMB > peakHeapMB)) peakHeapMB = m.heapUsedMB;
  }
  return {
    frameCount: rec.frames.length,
    medianMs: percentile(intervals, 0.5),
    p95Ms: percentile(intervals, 0.95),
    maxMs: intervals.length ? +intervals[intervals.length - 1].toFixed(2) : 0,
    stallsOver50,
    stallsOver250,
    compileCount: rec.compiles.length,
    totalCompileMs: +totalCompileMs.toFixed(1),
    totalUploadMs: +totalUploadMs.toFixed(1),
    totalDownloadBytes,
    peakHeapMB: peakHeapMB !== null ? +peakHeapMB.toFixed(1) : null,
  };
}

/** Validate and parse a JSON string produced by {@link PerfRecorder.stop}. Throws descriptive errors on invalid input. */
export function parsePerfRecording(jsonText: string): PerfRecording {
  const raw = JSON.parse(jsonText) as Partial<PerfRecording>;
  if (!raw || raw.format !== PERF_RECORDING_FORMAT) {
    throw new Error(`Unsupported recording format (expected ${PERF_RECORDING_FORMAT})`);
  }
  if (!Array.isArray(raw.frames) || !Array.isArray(raw.compiles) || !Array.isArray(raw.hitches) || !Array.isArray(raw.memory) || !Array.isArray(raw.downloads)) {
    throw new Error('Recording is missing required timeline arrays');
  }
  const base: PerfRecording = {
    format: PERF_RECORDING_FORMAT,
    createdAt: String(raw.createdAt ?? new Date().toISOString()),
    backend: String(raw.backend ?? 'unknown'),
    tier: String(raw.tier ?? 'unknown'),
    url: String(raw.url ?? ''),
    userAgent: String(raw.userAgent ?? ''),
    viewport: raw.viewport ?? { width: 0, height: 0, dpr: 1 },
    durationMs: Number(raw.durationMs ?? 0),
    frames: raw.frames,
    compiles: raw.compiles,
    hitches: raw.hitches,
    memory: raw.memory,
    downloads: raw.downloads,
    summary: summarizePerfRecording({
      frames: raw.frames,
      compiles: raw.compiles,
      memory: raw.memory,
      downloads: raw.downloads,
    }),
  };
  return base;
}

const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** Captures frame parts, stalls, compiles, uploads, memory, and downloads into a downloadable {@link PerfRecording}. */
export class PerfRecorder {
  private readonly probe: PerfProbe | null;
  private readonly backend: string;
  private readonly tier: string;
  private readonly memoryStats: (() => { geometries?: number; textures?: number } | null) | undefined;
  private readonly maxFrames: number;
  private readonly memoryIntervalMs: number;
  private active = false;
  private startAt = 0;
  private startCompileCount = 0;
  private startHitchCount = 0;
  private lastTotals = { compileMs: 0, uploadMs: 0, pipelines: 0, nodeBuilds: 0, textures: 0, buffers: 0 };
  private lastMemoryAt = -Infinity;
  private unsubFrame: (() => void) | null = null;
  private frames: PerfFrameSample[] = [];
  private memory: PerfMemorySample[] = [];

  constructor(opts: PerfRecorderOptions = {}) {
    this.probe = opts.probe ?? null;
    this.backend = opts.backend ?? 'WebGPU';
    this.tier = opts.tier ?? 'unknown';
    this.memoryStats = opts.memoryStats;
    this.maxFrames = Math.max(60, opts.maxFrames ?? 7200);
    this.memoryIntervalMs = Math.max(50, opts.memoryIntervalMs ?? 250);
  }

  get recording(): boolean {
    return this.active;
  }

  get elapsedMs(): number {
    return this.active ? Math.max(0, nowMs() - this.startAt) : 0;
  }

  /** Begin recording from `now`. Resets previous buffered samples. */
  start(): void {
    this.frames = [];
    this.memory = [];
    this.startAt = nowMs();
    this.lastMemoryAt = -Infinity;
    this.active = true;
    if (this.probe) {
      const snap = this.probe.snapshot();
      this.lastTotals = {
        compileMs: snap.compileMs,
        uploadMs: snap.uploadMs,
        pipelines: snap.pipelines + snap.computePipelines,
        nodeBuilds: snap.nodeBuilds,
        textures: snap.textures,
        buffers: snap.buffers,
      };
      this.startCompileCount = this.probe.compileLog.length;
      this.startHitchCount = this.probe.hitches.length;
      if (typeof this.probe.onFrame === 'function') {
        this.unsubFrame?.();
        this.unsubFrame = this.probe.onFrame((intervalMs, at, paused) => {
          if (!this.active || paused) return;
          const cur = this.probe!.snapshot();
          const sample: PerfFrameSample = {
            atMs: +(at - this.startAt).toFixed(2),
            frame: this.frames.length,
            intervalMs: +intervalMs.toFixed(2),
            mainMs: +((this.probe!.jsTimes.last() || Math.min(intervalMs, cur.compileMs - this.lastTotals.compileMs + cur.uploadMs - this.lastTotals.uploadMs))).toFixed(2),
            compileMs: +(Math.max(0, cur.compileMs - this.lastTotals.compileMs)).toFixed(2),
            uploadMs: +(Math.max(0, cur.uploadMs - this.lastTotals.uploadMs)).toFixed(2),
            pipelines: Math.max(0, cur.pipelines + cur.computePipelines - this.lastTotals.pipelines),
            nodeBuilds: Math.max(0, cur.nodeBuilds - this.lastTotals.nodeBuilds),
            textures: Math.max(0, cur.textures - this.lastTotals.textures),
            buffers: Math.max(0, cur.buffers - this.lastTotals.buffers),
          };
          this.lastTotals = {
            compileMs: cur.compileMs,
            uploadMs: cur.uploadMs,
            pipelines: cur.pipelines + cur.computePipelines,
            nodeBuilds: cur.nodeBuilds,
            textures: cur.textures,
            buffers: cur.buffers,
          };
          this.pushFrame(sample);
        });
      }
    }
    this.sampleMemory(0);
  }

  /** Manually record a frame sample (for custom loops or tests without `PerfProbe.onFrame`). */
  pushFrame(sample: PerfFrameSample): void {
    if (!this.active) return;
    if (this.frames.length >= this.maxFrames) this.frames.shift();
    this.frames.push(sample);
    if (sample.atMs - this.lastMemoryAt >= this.memoryIntervalMs) this.sampleMemory(sample.atMs);
  }

  private sampleMemory(atMs: number): void {
    this.lastMemoryAt = atMs;
    const pm = (typeof performance !== 'undefined' ? (performance as unknown as { memory?: { usedJSHeapSize?: number; totalJSHeapSize?: number } }).memory : undefined);
    const gpu = this.memoryStats?.() ?? null;
    this.memory.push({
      atMs: +atMs.toFixed(1),
      heapUsedMB: pm?.usedJSHeapSize !== undefined ? +(pm.usedJSHeapSize / 1048576).toFixed(2) : null,
      heapTotalMB: pm?.totalJSHeapSize !== undefined ? +(pm.totalJSHeapSize / 1048576).toFixed(2) : null,
      geometries: gpu?.geometries ?? null,
      textures: gpu?.textures ?? null,
    });
  }

  /** Stop recording and return the complete, JSON-serializable {@link PerfRecording}. */
  stop(): PerfRecording {
    const durationMs = this.active ? Math.max(0, nowMs() - this.startAt) : 0;
    this.sampleMemory(durationMs);
    this.active = false;
    this.unsubFrame?.();
    this.unsubFrame = null;

    const compiles = this.probe ? this.probe.compileLog.slice(this.startCompileCount) : [];
    const hitches = this.probe ? this.probe.hitches.slice(this.startHitchCount) : [];
    const downloads: PerfDownloadSample[] = [];
    if (typeof performance !== 'undefined' && typeof performance.getEntriesByType === 'function') {
      for (const entry of performance.getEntriesByType('resource') as PerformanceResourceTiming[]) {
        const cleanName = entry.name.split('?')[0].split('/').slice(-2).join('/') || entry.name;
        downloads.push({
          name: cleanName,
          startMs: +entry.startTime.toFixed(1),
          durationMs: +entry.duration.toFixed(1),
          transferSize: entry.transferSize || entry.encodedBodySize || 0,
          initiatorType: entry.initiatorType || 'other',
        });
      }
    }

    const base = {
      format: PERF_RECORDING_FORMAT,
      createdAt: new Date().toISOString(),
      backend: this.backend,
      tier: this.tier,
      url: typeof location !== 'undefined' ? location.href : '',
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
      viewport: {
        width: typeof window !== 'undefined' ? window.innerWidth : 0,
        height: typeof window !== 'undefined' ? window.innerHeight : 0,
        dpr: typeof window !== 'undefined' ? window.devicePixelRatio : 1,
      },
      durationMs: +durationMs.toFixed(1),
      frames: this.frames,
      compiles,
      hitches,
      memory: this.memory,
      downloads,
    };
    return { ...base, summary: summarizePerfRecording(base) };
  }
}

/** Trigger a browser download of a {@link PerfRecording} JSON file. */
export function downloadPerfRecording(rec: PerfRecording, prefix = 'fresnel-trace'): void {
  if (typeof document === 'undefined') return;
  const stamp = rec.createdAt.replace(/[:.]/g, '-').slice(0, 19);
  const blob = new Blob([JSON.stringify(rec)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${prefix}-${stamp}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/**
 * Mount a compact floating **Record** button (designed for phone testing) that starts/stops `recorder`
 * and automatically downloads the `.json` trace for Studio's Profiler page. Returns a detach callback.
 */
export function attachRecordButton(recorder: PerfRecorder, opts: { label?: string; corner?: 'tl' | 'tr' | 'bl' | 'br' } = {}): () => void {
  if (typeof document === 'undefined') return () => {};
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.dataset.fresnelRecord = '1';
  const corner = opts.corner ?? 'tr';
  const pos = corner === 'tl' ? 'top:12px;left:12px' : corner === 'bl' ? 'bottom:12px;left:12px' : corner === 'br' ? 'bottom:12px;right:12px' : 'top:12px;right:12px';
  btn.style.cssText = `position:fixed;${pos};z-index:99999;padding:8px 14px;border-radius:999px;border:1px solid rgba(255,255,255,0.28);background:rgba(15,20,30,0.86);color:#f3f6fc;font:600 13px/1 system-ui,-apple-system,sans-serif;cursor:pointer;box-shadow:0 4px 16px rgba(0,0,0,0.45);touch-action:manipulation`;
  const idleText = opts.label ?? '● Record';
  btn.textContent = idleText;
  let timer = 0;
  const update = () => {
    if (!recorder.recording) {
      btn.textContent = idleText;
      btn.style.background = 'rgba(15,20,30,0.86)';
      return;
    }
    btn.textContent = `■ Stop (${(recorder.elapsedMs / 1000).toFixed(0)}s)`;
    btn.style.background = 'rgba(185,38,48,0.94)';
  };
  const onClick = () => {
    if (!recorder.recording) {
      recorder.start();
      update();
      timer = window.setInterval(update, 500);
    } else {
      window.clearInterval(timer);
      const rec = recorder.stop();
      downloadPerfRecording(rec);
      update();
    }
  };
  btn.addEventListener('click', onClick);
  document.body.appendChild(btn);
  return () => {
    window.clearInterval(timer);
    btn.removeEventListener('click', onClick);
    btn.remove();
  };
}
