/**
 * Minimal frame-count benchmark runner (`src/ui/benchmark.ts`): feed it frame times, get avg / 1 % low / p50 / p95 /
 * max and draw calls per scenario. Renderer-agnostic and synchronous — kept for games that only want a frame-time
 * table. Its statistics come from the shared `core/frameStats` module.
 *
 * The engine's three measuring tools, and when to use which:
 *  - **`GameBenchmark`** (`fresnel-engine/webgpu`, `src/webgpu/game/benchmark.ts`): scripted *game* scenarios on a
 *    `GamePipeline` — warm-up/prewarm, hitch counts and attribution, pipelines compiled after warm-up, post rebuilds,
 *    overlay + report, `?bench`. Use this to find stutters.
 *  - **Render Lab suite** (`examples/render-lab/exhibits/benchmark.ts`): sweeps renderer settings presets over Render Lab's
 *    own scene with GPU pass timings — a renderer regression tool, specific to that demo.
 *  - **`BenchmarkRunner`** (this file): legacy frame-count runner.
 */
import { ENGINE_VERSION } from '../version';
import { summarizeFrames } from '../core/frameStats';

export interface BenchmarkScenario {
  id: string;
  label: string;
  warmupFrames?: number;
  measureFrames?: number;
  /** Applied right before warmup begins (e.g. switch quality tier, move camera, toggle feature). */
  setup: () => void;
  /** Optional per-frame hook (e.g. orbit camera during measurement). */
  onFrame?: (frameIdx: number) => void;
}

export interface BenchmarkRow {
  id: string;
  label: string;
  frames: number;
  avgFps: number;
  low1Fps: number;
  avgMs: number;
  p50Ms: number;
  p95Ms: number;
  maxMs: number;
  avgDraws: number;
}

export interface BenchmarkReport {
  version: string;
  timestamp: string;
  rows: BenchmarkRow[];
}

export function computeBenchmarkStats(
  id: string,
  label: string,
  frameTimesMs: readonly number[],
  drawCounts: readonly number[],
): BenchmarkRow {
  const f = summarizeFrames(frameTimesMs);
  let drawSum = 0;
  for (const d of drawCounts) drawSum += d;
  return {
    id,
    label,
    frames: frameTimesMs.length,
    avgFps: f.avgFps,
    low1Fps: f.low1Fps,
    avgMs: f.avgMs,
    p50Ms: f.p50,
    p95Ms: f.p95,
    maxMs: f.maxMs,
    avgDraws: drawCounts.length ? drawSum / drawCounts.length : 0,
  };
}

export function formatBenchmarkTable(report: BenchmarkReport): string {
  const lines = [
    `Fresnel Engine benchmark ${report.version} — ${report.timestamp}`,
    `${'scenario'.padEnd(24)} ${'fps'.padStart(6)} ${'1%lo'.padStart(6)} ${'ms'.padStart(6)} ${'p95'.padStart(6)} ${'max'.padStart(6)} ${'draws'.padStart(6)}`,
  ];
  for (const r of report.rows) {
    lines.push(
      `${r.label.slice(0, 24).padEnd(24)} ${r.avgFps.toFixed(1).padStart(6)} ${r.low1Fps.toFixed(1).padStart(6)} ${r.avgMs.toFixed(1).padStart(6)} ${r.p95Ms.toFixed(1).padStart(6)} ${r.maxMs.toFixed(1).padStart(6)} ${Math.round(r.avgDraws).toString().padStart(6)}`,
    );
  }
  return lines.join('\n');
}

/**
 * Stateful frame-driven multi-scenario benchmark runner (frame times only).
 * For game stutter hunting use `GameBenchmark` from `fresnel-engine/webgpu` (hitches, compiles, post rebuilds).
 */
export class BenchmarkRunner {
  readonly version: string;
  private scenarios: BenchmarkScenario[] = [];
  private activeIdx = -1;
  private phase: 'idle' | 'warmup' | 'measure' = 'idle';
  private phaseFrame = 0;
  private frameTimes: number[] = [];
  private drawCounts: number[] = [];
  private rows: BenchmarkRow[] = [];
  private onComplete?: (report: BenchmarkReport) => void;
  private onProgress?: (label: string, idx: number, total: number) => void;

  constructor(version = `v${ENGINE_VERSION}`) {
    this.version = version;
  }

  get running(): boolean {
    return this.phase !== 'idle';
  }

  start(
    scenarios: BenchmarkScenario[],
    callbacks: {
      onProgress?: (label: string, idx: number, total: number) => void;
      onComplete?: (report: BenchmarkReport) => void;
    } = {},
  ): void {
    this.scenarios = [...scenarios];
    this.rows = [];
    this.onProgress = callbacks.onProgress;
    this.onComplete = callbacks.onComplete;
    if (this.scenarios.length === 0) {
      this.phase = 'idle';
      return;
    }
    this.beginScenario(0);
  }

  cancel(): void {
    this.phase = 'idle';
    this.activeIdx = -1;
  }

  private beginScenario(idx: number): void {
    this.activeIdx = idx;
    const sc = this.scenarios[idx];
    sc.setup();
    this.phase = 'warmup';
    this.phaseFrame = 0;
    this.frameTimes = [];
    this.drawCounts = [];
    this.onProgress?.(sc.label, idx + 1, this.scenarios.length);
  }

  /** Feed one rendered frame's delta time (`frameMs`) and GPU draw count. Returns finished report when done. */
  recordFrame(frameMs: number, drawCalls: number): BenchmarkReport | null {
    if (this.phase === 'idle' || this.activeIdx < 0) return null;
    const sc = this.scenarios[this.activeIdx];
    const warmup = sc.warmupFrames ?? 12;
    const measure = sc.measureFrames ?? 45;

    sc.onFrame?.(this.phaseFrame);
    this.phaseFrame++;

    if (this.phase === 'warmup') {
      if (this.phaseFrame >= warmup) {
        this.phase = 'measure';
        this.phaseFrame = 0;
      }
      return null;
    }

    this.frameTimes.push(Math.max(0.1, frameMs));
    this.drawCounts.push(Math.max(0, drawCalls));

    if (this.phaseFrame >= measure) {
      this.rows.push(computeBenchmarkStats(sc.id, sc.label, this.frameTimes, this.drawCounts));
      if (this.activeIdx + 1 < this.scenarios.length) {
        this.beginScenario(this.activeIdx + 1);
      } else {
        this.phase = 'idle';
        this.activeIdx = -1;
        const report: BenchmarkReport = {
          version: this.version,
          timestamp: new Date().toISOString(),
          rows: [...this.rows],
        };
        this.onComplete?.(report);
        return report;
      }
    }
    return null;
  }
}
