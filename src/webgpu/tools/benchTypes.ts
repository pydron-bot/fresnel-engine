/**
 * `src/webgpu/tools/benchTypes.ts` — Core benchmark report types, baseline persistence, and
 * human-readable report formatter. Shared by `diagnostics.ts` (core) and `benchmark.ts`
 * (game-specific) to break the `diagnostics <-> benchmark` cycle.
 */

const BASELINE_KEY = 'renderlab.bench.baseline.v1';

export const BENCH_TARGETS = ['Current', 'Phone', 'Low', 'Medium', 'High', 'Ultra', 'Features', 'All'] as const;
export type BenchTarget = (typeof BENCH_TARGETS)[number];

export interface BenchRow {
  id: string;
  label: string;
  frames: number;
  avgMs: number;
  p50: number;
  p95: number;
  p99: number;
  maxMs: number;
  avgFps: number;
  low1Fps: number;
  slow: number;
  cpuMs: number;
  cpuLogicMs: number;
  cpuRenderMs: number;
  gpuMs: number | null;
  draws: number;
  trisM: number;
  bound: string;
  topCpu: { label: string; cpu: number; draws: number }[];
  topGpu: { label: string; gpu: number; draws: number }[];
}

export interface BenchReport {
  version: string;
  timestamp: string;
  target: BenchTarget;
  env: Record<string, unknown>;
  rows: BenchRow[];
}

export function loadBaseline(): BenchReport | null {
  try {
    const raw = localStorage.getItem(BASELINE_KEY);
    return raw ? (JSON.parse(raw) as BenchReport) : null;
  } catch {
    return null;
  }
}

export function saveBaseline(report: BenchReport): boolean {
  try {
    localStorage.setItem(BASELINE_KEY, JSON.stringify(report));
    return true;
  } catch {
    return false;
  }
}

export function clearBaseline(): void {
  try { localStorage.removeItem(BASELINE_KEY); } catch { /* ignore */ }
}

const f1 = (v: number | null | undefined) => (v === null || v === undefined || !isFinite(v) ? '–' : v.toFixed(1));
const f0 = (v: number | null | undefined) => (v === null || v === undefined || !isFinite(v) ? '–' : v.toFixed(0));

/** Human-readable text summary (with optional diff against saved baseline). */
export function formatBenchReport(report: BenchReport, baseline: BenchReport | null = loadBaseline()): string {
  const L: string[] = [];
  const env = report.env;
  L.push(`Render Lab benchmark v${report.version} (${report.target ?? 'All'}) — ${report.timestamp}`);
  L.push(`backend ${env.backend} · adapter ${JSON.stringify(env.adapter ?? 'n/a')}${env.featureLevel ? ` · ${env.featureLevel}` : ''}`);
  L.push(`screen ${env.screen} · window ${env.window} · dpr ${env.dpr} · buffer ${env.drawingBuffer} · cores ${env.cores ?? '?'}`);
  L.push('');
  const hdr = 'scenario'.padEnd(23) + 'fps'.padStart(6) + '1%lo'.padStart(6) + 'ms'.padStart(7) + 'p95'.padStart(7)
    + 'max'.padStart(8) + 'cpu'.padStart(6) + 'gpu'.padStart(6) + 'draws'.padStart(6) + 'bound'.padStart(10);
  L.push(hdr);
  for (const r of report.rows) {
    let line = r.label.slice(0, 22).padEnd(23)
      + f1(r.avgFps).padStart(6) + f1(r.low1Fps).padStart(6) + f1(r.avgMs).padStart(7) + f1(r.p95).padStart(7)
      + f1(r.maxMs).padStart(8) + f1(r.cpuMs).padStart(6) + f1(r.gpuMs).padStart(6) + f0(r.draws).padStart(6)
      + r.bound.padStart(10);
    const b = baseline?.rows.find((x) => x.id === r.id);
    if (b && baseline !== report) {
      const df = r.avgFps - b.avgFps;
      const dc = r.cpuMs - b.cpuMs;
      const dg = r.gpuMs !== null && b.gpuMs !== null ? r.gpuMs - b.gpuMs : null;
      line += `   (vs base: ${df >= 0 ? '+' : ''}${df.toFixed(1)} fps, cpu ${dc >= 0 ? '+' : ''}${dc.toFixed(1)}`
        + (dg !== null ? `, gpu ${dg >= 0 ? '+' : ''}${dg.toFixed(1)}` : '') + ')';
    }
    L.push(line);
  }
  const focus = report.rows.find((r) => r.id === 'ultra-dusk-static') ?? report.rows[0];
  const slowest = [...report.rows].sort((a, b) => b.avgMs - a.avgMs)[0];
  const showPassDetails = (row: BenchRow) => {
    if (!row.topCpu.length && !row.topGpu.length) return;
    L.push('');
    L.push(`${row.label} top passes (cpu logic ${f1(row.cpuLogicMs)}ms, render ${f1(row.cpuRenderMs)}ms):`);
    if (row.topCpu.length) L.push('  CPU: ' + row.topCpu.map((p) => `${p.label} ${p.cpu.toFixed(1)}ms (${p.draws.toFixed(0)}d)`).join(' · '));
    if (row.topGpu.length) L.push('  GPU: ' + row.topGpu.map((p) => `${p.label} ${p.gpu.toFixed(1)}ms`).join(' · '));
  };
  if (focus) showPassDetails(focus);
  if (slowest && slowest !== focus) showPassDetails(slowest);
  if (baseline && baseline !== report) {
    L.push('');
    L.push(`baseline: v${baseline.version} (${baseline.timestamp}, ${baseline.env.backend})`);
  }
  return L.join('\n');
}
