/**
 * `GameBenchmark` — the engine's benchmark mode for games on a {@link GamePipeline}: run named, scripted gameplay
 * scenarios and report what a player would feel — frame times, **hitches** with attribution, and above all the number
 * of **pipelines compiled after warm-up** (each one is a frame-long freeze on mobile WebGPU, often seconds on iOS) and
 * **post-chain rebuilds** during play. Those two counts don't depend on the GPU or backend, so a headless software
 * renderer (SwiftShader) finds the same stutter sources as the phone.
 *
 *   const bench = new GameBenchmark(pipeline, { ctx: game, ready: () => assetsLoaded, prewarm: () => pipeline.prewarm() });
 *   bench.register({ name: 'drive', duration: 12, setup: (g) => g.teleport(0, 0), steps: [{ at: 1, run: (g) => g.autopilot(true) }] });
 *   void bench.runFromUrl(); // ?bench (all) · ?bench=drive,combat · &benchTiers=phone,medium,high · &benchQuick
 *
 * Per run (scenario × tier): tier switch → `setup` → warm-up (`ready()`, then `prewarm()`; the probe's warm baseline)
 * → settle frames → measure (steps fire on the scenario clock, see `BenchScenarioRunner`) → `teardown`. Results show
 * in an on-screen overlay while running and in a report panel at the end (Copy / Share / Download .txt / .json); the
 * report is also on `globalThis.__fresnel.bench` (`phase`, `done`, `report`, `text`, `run()`), for automation
 * (`scripts/bench.mjs`).
 */
import {
  aggregateHitches,
  describeHitch,
  frameHistogram,
  formatHistogram,
  hitchCause,
  summarizeFrames,
  type FrameHistogram,
  type FrameSummary,
  type HitchCauseTotal,
  type HitchCounts,
  type HitchRecord,
} from '../../core/frameStats';
import { BenchScenarioRunner, type BenchPhase, type BenchRun, type BenchScenarioDef, type BenchStep } from '../../core/benchRunner';
import type { QualityTier } from '../../core/quality';
import { copyText, downloadText, shareText } from '../../ui/shareText';
import { ENGINE_VERSION } from '../../version';
import { diffPerfCounters, type PerfCounters, type PerfProbe } from '../core/perfProbe';
import type { GamePipeline } from './gamePipeline';

export type GameBenchScenario<C = unknown> = BenchScenarioDef<C>;
export type GameBenchStep<C = unknown> = BenchStep<C>;

/** Counts over the measured window (after warm-up). */
export interface BenchAfterWarmup {
  pipelines: number;
  computePipelines: number;
  programs: number;
  nodeBuilds: number;
  postRebuilds: number;
  /** Why the chain was rebuilt (from the hitch records and the probe). */
  rebuildReasons: string[];
  textures: number;
  buffers: number;
  /** Pipelines compiled and shaders built (kind `node`) in the window, by `material@object` label (most frequent first). */
  compiled: { label: string; kind: string; count: number }[];
}

export interface GameBenchScenarioResult {
  name: string;
  label: string;
  tier: string;
  backend: string;
  /** Measured frames and wall time. */
  frames: number;
  wallMs: number;
  /** Scenario-clock seconds covered. */
  scenarioSeconds: number;
  fps: FrameSummary;
  histogram: FrameHistogram;
  hitches: HitchCounts;
  hitchCauses: Record<string, HitchCauseTotal>;
  /** Worst hitches, with attribution. */
  worstHitches: { ms: number; cause: string; text: string }[];
  afterWarmup: BenchAfterWarmup;
  /** The warm-up phase (setup → measure start): what got compiled before play. */
  warmup: { ms: number; pipelines: number; postRebuilds: number };
  /** Average main-thread ms per frame (probe JS time). */
  jsMs: number;
  draws: { avg: number; max: number };
  triangles: { avg: number; max: number };
  /**
   * Intervals the page was paused (tab hidden …) during measurement: left out of fps, percentiles, max, histogram,
   * hitches and draws, and not counted on the scenario clock (the measurement ran on to its full duration).
   */
  paused: { count: number; ms: number };
  /** False when a pause happened mid-measurement: the numbers hold, but warm caches / thermals may differ. */
  trustworthy: boolean;
  errors: string[];
}

export interface GameBenchReport {
  app: string;
  version: string;
  engine: string;
  timestamp: string;
  url: string;
  env: Record<string, unknown>;
  /** Did any run compile more than `budget` pipelines after warm-up? (see {@link GameBenchmarkOptions.pipelineBudget}) */
  pass: boolean;
  pipelineBudget: number;
  /** Everything built from the renderer's start to the first measured frame: what loading the game costs. */
  load: { nodeBuilds: number; pipelines: number };
  totals: { pipelinesAfterWarmup: number; postRebuilds: number; hitches: HitchCounts; scenarios: number };
  scenarios: GameBenchScenarioResult[];
}

export interface GameBenchmarkOptions<C> {
  /** Handle passed to every scenario hook (the game's API). */
  ctx: C;
  appName?: string;
  version?: string;
  /** Resolves when the game is ready to play (assets loaded). Awaited in every warm-up. */
  ready?: () => unknown;
  /**
   * Warm-up after `ready` (default: `pipeline.prewarm()`); `null` skips it, measuring a cold start. The probe's warm
   * baseline is set after it.
   */
  prewarm?: ((tier: QualityTier) => unknown) | null;
  /** Switch tier (default `pipeline.setQuality(tier)`). */
  applyTier?: (tier: QualityTier) => unknown;
  /** Frames between warm-up and measurement (default 20). */
  settleFrames?: number;
  /** Scale on scenario durations (`?benchQuick` = 0.4). */
  timeScale?: number;
  /** Pipelines-after-warm-up budget per run for `report.pass` (default 0). */
  pipelineBudget?: number;
  /** Show the overlay and the report panel (default: in a browser). */
  ui?: boolean;
  onDone?: (report: GameBenchReport) => void;
}

/** What `?bench…` asks for. */
export interface BenchUrlRequest {
  names: string[] | 'all';
  tiers: QualityTier[] | null;
  quick: boolean;
  noWarm: boolean;
}

const TIERS: readonly string[] = ['phone', 'low', 'medium', 'high', 'ultra'];

/** Parse `?bench` / `?bench=a,b` / `&benchTiers=phone,high` / `&benchQuick` / `&benchNoWarm` (null without `bench`). */
export function benchRequestFromUrl(search = typeof location !== 'undefined' ? location.search : ''): BenchUrlRequest | null {
  const p = new URLSearchParams(search);
  if (!p.has('bench')) return null;
  const raw = (p.get('bench') ?? '').trim();
  const names = raw === '' || raw === '1' || raw === 'all' || raw === 'true' ? 'all' : raw.split(',').map((s) => s.trim()).filter(Boolean);
  const tiers = (p.get('benchTiers') ?? '').split(',').map((s) => s.trim().toLowerCase()).filter((t) => TIERS.includes(t)) as QualityTier[];
  const flag = (k: string) => p.has(k) && p.get(k) !== '0' && p.get(k) !== 'false';
  return { names, tiers: tiers.length ? tiers : null, quick: flag('benchQuick'), noWarm: flag('benchNoWarm') };
}

const f1 = (v: number) => (Number.isFinite(v) ? v.toFixed(1) : '–');

/** "paused (tab hidden) 20.3 s" (one or more intervals the page was paused). */
export function formatPaused(p: { count: number; ms: number }): string {
  return `paused (tab hidden) ${f1(p.ms / 1000)} s${p.count > 1 ? ` ×${p.count}` : ''}`;
}

/** Plain-text report: one table row per run, then the worst hitches and what compiled after warm-up. */
export function formatGameBenchReport(r: GameBenchReport): string {
  const L: string[] = [];
  L.push(`${r.app} benchmark v${r.version} (engine ${r.engine}) — ${r.timestamp}`);
  const e = r.env;
  L.push(`backend ${e.backend} · ${e.adapter ?? ''} · screen ${e.screen} · dpr ${e.dpr} · canvas ${e.canvas} · cores ${e.cores ?? '?'}${e.memory ? ` · ${e.memory} GB` : ''}`);
  L.push(`ua: ${e.ua}`);
  L.push(`${r.pass ? 'PASS' : 'FAIL'}: pipelines compiled after warm-up ${r.totals.pipelinesAfterWarmup} (budget ${r.pipelineBudget}/run) · post rebuilds ${r.totals.postRebuilds} · hitches >50/250/1000ms ${r.totals.hitches.over50}/${r.totals.hitches.over250}/${r.totals.hitches.over1000}`);
  L.push(`built while loading: ${r.load.nodeBuilds} shaders written, ${r.load.pipelines} pipelines`);
  L.push('');
  L.push('scenario'.padEnd(18) + 'tier'.padEnd(7) + 'fps'.padStart(6) + 'p50'.padStart(7) + 'p95'.padStart(7) + 'p99'.padStart(7) + 'max'.padStart(8) + ' hitch>50/250/1k'.padEnd(17) + 'pipes'.padStart(6) + 'rebld'.padStart(6) + 'draws'.padStart(6) + 'ktris'.padStart(7));
  for (const s of r.scenarios) {
    L.push(
      s.name.slice(0, 17).padEnd(18) + s.tier.slice(0, 6).padEnd(7) + f1(s.fps.avgFps).padStart(6) + f1(s.fps.p50).padStart(7) + f1(s.fps.p95).padStart(7)
      + f1(s.fps.p99).padStart(7) + f1(s.fps.maxMs).padStart(8) + ` ${s.hitches.over50}/${s.hitches.over250}/${s.hitches.over1000}`.padEnd(17)
      + String(s.afterWarmup.pipelines + s.afterWarmup.computePipelines).padStart(6) + String(s.afterWarmup.postRebuilds).padStart(6)
      + Math.round(s.draws.avg).toString().padStart(6) + (s.triangles.avg / 1000).toFixed(0).padStart(7)
      + (s.paused?.count ? `  ${formatPaused(s.paused)}` : ''),
    );
  }
  for (const s of r.scenarios) {
    const detail: string[] = [];
    if (s.worstHitches.length) detail.push(...s.worstHitches.map((h) => `  hitch ${h.text}`));
    if (s.afterWarmup.compiled.length) detail.push(`  compiled after warm-up: ${s.afterWarmup.compiled.slice(0, 12).map((c) => `${c.kind === 'node' ? 'shader ' : ''}${c.label}${c.count > 1 ? ` ×${c.count}` : ''}`).join(', ')}`);
    if (s.afterWarmup.rebuildReasons.length) detail.push(`  post rebuilds: ${s.afterWarmup.rebuildReasons.join(', ')}`);
    if (s.errors.length) detail.push(`  errors: ${s.errors.join(' | ')}`);
    if (s.paused?.count) detail.push(`  ${formatPaused(s.paused)} mid-measurement: excluded from every number above; re-run it in the foreground to be sure`);
    if (!detail.length) continue;
    L.push('', `${s.name} @ ${s.tier} — ${s.frames} frames, ${f1(s.scenarioSeconds)} s scenario, warm-up ${f1(s.warmup.ms / 1000)} s (${s.warmup.pipelines} pipelines), histogram ${formatHistogram(s.histogram)}`);
    L.push(...detail);
  }
  return L.join('\n');
}

/** Pipelines compiled in a window, grouped by label. */
function groupCompiles(events: { kind: string; label: string }[]): BenchAfterWarmup['compiled'] {
  const m = new Map<string, { label: string; kind: string; count: number }>();
  for (const e of events) {
    if (e.kind === 'program') continue;
    const k = `${e.kind}|${e.label}`;
    const g = m.get(k) ?? { label: e.label, kind: e.kind, count: 0 };
    g.count++;
    m.set(k, g);
  }
  return [...m.values()].sort((a, b) => b.count - a.count);
}

interface Measure {
  counters: PerfCounters;
  compileSeq: number;
  warmStart: number;
  warmCounters: PerfCounters;
  startMs: number;
  frames: number;
  intervals: Float32Array;
  hitches: HitchRecord[];
  jsSum: number;
  drawSum: number;
  drawMax: number;
  triSum: number;
  triMax: number;
  unsub: () => void;
}

const nowMs = () => performance.now();

export class GameBenchmark<C = unknown> {
  readonly scenarios: GameBenchScenario<C>[] = [];
  report: GameBenchReport | null = null;
  private runner: BenchScenarioRunner<C, GameBenchScenarioResult> | null = null;
  private measure: Measure | null = null;
  private warmStartMs = 0;
  private warmStartCounters: PerfCounters | null = null;
  private load: GameBenchReport['load'] | null = null;
  private overlay: HTMLDivElement | null = null;
  private panel: HTMLDivElement | null = null;
  private unsubFrame: (() => void) | null = null;
  private readonly probe: PerfProbe;

  constructor(readonly pipeline: GamePipeline, private readonly opts: GameBenchmarkOptions<C>) {
    this.probe = pipeline.perf;
    this.expose('idle');
  }

  register(...scenarios: GameBenchScenario<C>[]): this {
    for (const s of scenarios) {
      const i = this.scenarios.findIndex((x) => x.name === s.name);
      if (i >= 0) this.scenarios[i] = s;
      else this.scenarios.push(s);
    }
    return this;
  }

  get running(): boolean {
    return !!this.runner?.running;
  }

  /** Run what the URL asks for (`?bench…`); resolves null when the URL has no `bench`. */
  async runFromUrl(search?: string): Promise<GameBenchReport | null> {
    const req = benchRequestFromUrl(search);
    if (!req) return null;
    return this.run(req.names, req.tiers, { quick: req.quick, noWarm: req.noWarm });
  }

  /** Run scenarios (`'all'` or names) at `tiers` (null: the current tier). */
  async run(names: string[] | 'all' = 'all', tiers: QualityTier[] | null = null, o: { quick?: boolean; noWarm?: boolean } = {}): Promise<GameBenchReport> {
    if (this.running) throw new Error('benchmark already running');
    const list = names === 'all' ? [...this.scenarios] : names.map((n) => {
      const s = this.scenarios.find((x) => x.name === n);
      if (!s) throw new Error(`unknown benchmark scenario "${n}" (have: ${this.scenarios.map((x) => x.name).join(', ')})`);
      return s;
    });
    this.closePanel();
    const prewarm = o.noWarm ? null : this.opts.prewarm === undefined ? () => this.pipeline.prewarm() : this.opts.prewarm;
    const runner = new BenchScenarioRunner<C, GameBenchScenarioResult>({
      ctx: this.opts.ctx,
      applyTier: async (tier) => {
        if (this.opts.applyTier) await this.opts.applyTier(tier as QualityTier);
        else this.pipeline.setQuality(tier as QualityTier);
      },
      warmup: async (run) => {
        this.warmStartMs = nowMs();
        this.warmStartCounters = this.probe.snapshot();
        await this.opts.ready?.();
        if (prewarm) await prewarm((run.tier ?? this.pipeline.tier) as QualityTier);
      },
      beginMeasure: (run) => this.beginMeasure(run),
      frame: (interval, _run, paused) => this.recordFrame(interval, paused),
      onStep: (step) => this.probe.mark(step.label ?? `step@${step.at}`),
      endMeasure: (run) => this.endMeasure(run),
      progress: (phase, run, t) => this.progress(phase, run, t),
    }, { settleFrames: this.opts.settleFrames, timeScale: o.quick ? 0.4 : this.opts.timeScale ?? 1 });
    this.runner = runner;
    this.unsubFrame = this.probe.onFrame((interval, _now, paused) => runner.tick(interval, paused));
    this.expose('setup');
    const results = await runner.start(list, tiers ?? [null]);
    this.unsubFrame?.();
    this.unsubFrame = null;
    const report = this.buildReport(results, o.noWarm ?? false);
    this.report = report;
    this.expose(runner.phase);
    this.overlay?.remove();
    this.overlay = null;
    const text = formatGameBenchReport(report);
    console.info(`[bench] done\n${text}`);
    if (this.ui) this.showPanel(report, text);
    this.opts.onDone?.(report);
    return report;
  }

  cancel(): void {
    this.runner?.cancel();
  }

  private get ui(): boolean {
    return (this.opts.ui ?? true) && typeof document !== 'undefined';
  }

  private beginMeasure(run: BenchRun<C>): void {
    this.probe.markWarm();
    const { nodeBuilds, pipelines, computePipelines } = this.probe.totals;
    this.load ??= { nodeBuilds, pipelines: pipelines + computePipelines };
    const m: Measure = {
      counters: this.probe.snapshot(),
      compileSeq: this.probe.compileSequence,
      warmStart: this.warmStartMs,
      warmCounters: this.warmStartCounters ?? this.probe.snapshot(),
      startMs: nowMs(),
      frames: 0,
      intervals: new Float32Array(8192),
      hitches: [],
      jsSum: 0, drawSum: 0, drawMax: 0, triSum: 0, triMax: 0,
      unsub: () => {},
    };
    m.unsub = this.probe.onHitch((h) => m.hitches.push(h));
    this.measure = m;
    void run;
  }

  private recordFrame(interval: number, paused = false): void {
    const m = this.measure;
    if (!m || paused) return;
    if (m.frames >= m.intervals.length) {
      const grown = new Float32Array(m.intervals.length * 2);
      grown.set(m.intervals);
      m.intervals = grown;
    }
    m.intervals[m.frames++] = interval;
    m.jsSum += this.probe.lastJsMs;
    const st = this.pipeline.stats;
    m.drawSum += st.draws;
    m.drawMax = Math.max(m.drawMax, st.draws);
    m.triSum += st.triangles;
    m.triMax = Math.max(m.triMax, st.triangles);
  }

  private endMeasure(run: BenchRun<C>): GameBenchScenarioResult {
    const m = this.measure!;
    this.measure = null;
    m.unsub();
    const d = diffPerfCounters(this.probe.totals, m.counters);
    const w = diffPerfCounters(m.counters, m.warmCounters);
    const agg = aggregateHitches(m.hitches, 5);
    const n = Math.max(1, m.frames);
    const reasons = new Set<string>();
    for (const h of m.hitches) for (const r of h.rebuildReasons) reasons.add(r);
    if (d.postRebuilds > 0 && reasons.size === 0) reasons.add('(not in a hitch frame)');
    const events = this.probe.compileEventsSince(m.compileSeq);
    return {
      name: run.scenario.name,
      label: run.scenario.label ?? run.scenario.name,
      tier: this.pipeline.tier,
      backend: this.pipeline.backendName,
      frames: m.frames,
      wallMs: nowMs() - m.startMs,
      scenarioSeconds: this.runner?.t ?? 0,
      fps: summarizeFrames(m.intervals, m.frames),
      histogram: frameHistogram(m.intervals, m.frames),
      hitches: agg.counts,
      hitchCauses: agg.byCause,
      worstHitches: agg.worst.map((h) => ({ ms: h.intervalMs, cause: hitchCause(h), text: describeHitch(h) })),
      afterWarmup: {
        pipelines: d.pipelines,
        computePipelines: d.computePipelines,
        programs: d.programs,
        nodeBuilds: d.nodeBuilds,
        postRebuilds: d.postRebuilds,
        rebuildReasons: [...reasons],
        textures: d.textures,
        buffers: d.buffers,
        compiled: groupCompiles(events),
      },
      warmup: { ms: m.startMs - m.warmStart, pipelines: w.pipelines + w.computePipelines, postRebuilds: w.postRebuilds },
      jsMs: m.jsSum / n,
      draws: { avg: m.drawSum / n, max: m.drawMax },
      triangles: { avg: m.triSum / n, max: m.triMax },
      paused: { count: run.pauses, ms: run.pausedMs },
      trustworthy: run.pauses === 0,
      errors: [...run.errors],
    };
  }

  private buildReport(results: GameBenchScenarioResult[], noWarm: boolean): GameBenchReport {
    const budget = this.opts.pipelineBudget ?? 0;
    const hitches = { over50: 0, over250: 0, over1000: 0 };
    let pipes = 0;
    let rebuilds = 0;
    let pass = results.length > 0;
    for (const s of results) {
      const p = s.afterWarmup.pipelines + s.afterWarmup.computePipelines;
      pipes += p;
      rebuilds += s.afterWarmup.postRebuilds;
      hitches.over50 += s.hitches.over50;
      hitches.over250 += s.hitches.over250;
      hitches.over1000 += s.hitches.over1000;
      if (p > budget || s.afterWarmup.postRebuilds > 0 || s.errors.length > 0) pass = false;
    }
    const r = this.pipeline.renderer;
    const nav = typeof navigator !== 'undefined' ? navigator : null;
    // three keeps no adapter: `GPUDevice.adapterInfo` (Chromium 132+, WebKit) where the browser has it.
    type Info = { vendor?: string; architecture?: string; description?: string };
    const adapterInfo = (r.backend as unknown as { device?: { adapterInfo?: Info } | null }).device?.adapterInfo;
    return {
      app: this.opts.appName ?? 'Fresnel game',
      version: this.opts.version ?? ENGINE_VERSION,
      engine: ENGINE_VERSION,
      timestamp: new Date().toISOString(),
      url: typeof location !== 'undefined' ? location.href : '',
      env: {
        backend: this.pipeline.backendName,
        adapter: adapterInfo ? [adapterInfo.vendor, adapterInfo.architecture, adapterInfo.description].filter(Boolean).join(' ') : this.pipeline.isWebGPU ? 'WebGPU' : 'WebGL 2',
        tierAtEnd: this.pipeline.tier,
        prewarm: !noWarm && this.opts.prewarm !== null,
        ua: nav?.userAgent ?? 'node',
        cores: nav?.hardwareConcurrency ?? null,
        memory: (nav as unknown as { deviceMemory?: number } | null)?.deviceMemory ?? null,
        dpr: typeof window !== 'undefined' ? window.devicePixelRatio : 1,
        screen: typeof screen !== 'undefined' ? `${screen.width}×${screen.height}` : '',
        canvas: `${r.domElement.width}×${r.domElement.height}`,
        longTasks: this.probe.longTasksSupported,
      },
      pass,
      pipelineBudget: budget,
      load: this.load ?? { nodeBuilds: 0, pipelines: 0 },
      totals: { pipelinesAfterWarmup: pipes, postRebuilds: rebuilds, hitches, scenarios: results.length },
      scenarios: results,
    };
  }

  /** `globalThis.__fresnel.bench`: state for automation. */
  private expose(phase: BenchPhase | 'setup'): void {
    const g = globalThis as { __fresnel?: Record<string, unknown> };
    const host = (g.__fresnel ??= {});
    const run = this.runner?.current;
    const scenarios = this.scenarios;
    host.bench = {
      phase,
      done: phase === 'done' || phase === 'cancelled',
      scenario: run?.scenario.name ?? null,
      index: run ? run.index + 1 : 0,
      total: run?.total ?? 0,
      t: this.runner?.t ?? 0,
      report: this.report,
      text: this.report ? formatGameBenchReport(this.report) : '',
      get scenarios() { return scenarios.map((s) => s.name); },
      run: (names?: string[] | 'all', tiers?: QualityTier[] | null, o?: { quick?: boolean; noWarm?: boolean }) => this.run(names, tiers ?? null, o),
      cancel: () => this.cancel(),
    };
  }

  private progress(phase: BenchPhase, run: BenchRun<C> | null, t: number): void {
    this.expose(phase);
    if (!this.ui || !run) return;
    if (!this.overlay) {
      const el = document.createElement('div');
      el.style.cssText = 'position:fixed;left:8px;top:8px;z-index:9999;padding:6px 9px;border-radius:8px;background:rgba(8,12,22,0.86);'
        + 'color:#e6effa;font:600 11px ui-monospace,Menlo,monospace;pointer-events:auto;border:1px solid rgba(56,232,255,0.45);max-width:92vw';
      el.title = 'Benchmark running — tap to cancel';
      el.addEventListener('click', () => this.cancel());
      document.body.appendChild(el);
      this.overlay = el;
    }
    const dur = this.runner?.durationOf(run.scenario) ?? 0;
    const tierTxt = run.tier ?? this.pipeline.tier;
    const sw = this.probe.sinceWarm();
    this.overlay.textContent = `BENCH ${run.index + 1}/${run.total} · ${run.scenario.name} @ ${tierTxt} · ${phase}${phase === 'measure' ? ` ${t.toFixed(1)}/${dur.toFixed(1)}s` : ''}`
      + ` · hitches ${sw.hitches.over50} · compiles ${sw.pipelines + sw.computePipelines} · rebuilds ${sw.postRebuilds} (tap to cancel)`;
    if (phase === 'measure' && this.liveTimer === 0) {
      this.liveTimer = window.setInterval(() => {
        const r = this.runner?.current;
        if (!this.runner || this.runner.phase !== 'measure' || !r) { window.clearInterval(this.liveTimer); this.liveTimer = 0; return; }
        this.progress('measure', r, this.runner.t);
      }, 500);
    }
  }

  private liveTimer = 0;

  private closePanel(): void {
    this.panel?.remove();
    this.panel = null;
  }

  private showPanel(report: GameBenchReport, text: string): void {
    this.closePanel();
    const p = document.createElement('div');
    p.style.cssText = 'position:fixed;inset:max(8px,env(safe-area-inset-top)) 8px 8px 8px;z-index:10000;display:flex;flex-direction:column;gap:6px;'
      + 'background:rgba(8,12,22,0.95);border:1px solid rgba(56,232,255,0.45);border-radius:12px;padding:10px;color:#e6effa;font:11px ui-monospace,Menlo,monospace';
    const head = document.createElement('div');
    head.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;align-items:center';
    const title = document.createElement('b');
    title.textContent = `Benchmark ${report.pass ? 'PASS' : 'FAIL'} — ${report.totals.pipelinesAfterWarmup} pipelines after warm-up, ${report.totals.postRebuilds} rebuilds`;
    title.style.cssText = `color:${report.pass ? '#86efac' : '#fca5a5'};margin-right:auto`;
    head.appendChild(title);
    const json = JSON.stringify(report, null, 1);
    const stamp = report.timestamp.replace(/[:.]/g, '-');
    const btn = (label: string, fn: (b: HTMLButtonElement) => void | Promise<void>) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.style.cssText = 'background:#1d6fe2;color:#fff;border:0;border-radius:6px;padding:5px 9px;font:700 11px system-ui,sans-serif';
      b.addEventListener('click', () => void fn(b));
      head.appendChild(b);
    };
    btn('Copy', async (b) => { b.textContent = (await copyText(`${text}\n\n${json}`)) ? 'Copied' : 'Copy failed'; });
    btn('Share', async (b) => { const r = await shareText(`${report.app} benchmark`, `${text}\n\n${json}`); b.textContent = r === 'shared' ? 'Shared' : r === 'copied' ? 'Copied' : 'Share failed'; });
    btn('.txt', () => downloadText(`bench-${stamp}.txt`, text));
    btn('.json', () => downloadText(`bench-${stamp}.json`, json, 'application/json'));
    btn('Close', () => this.closePanel());
    const pre = document.createElement('pre');
    pre.style.cssText = 'margin:0;overflow:auto;flex:1;white-space:pre;-webkit-overflow-scrolling:touch;user-select:text;-webkit-user-select:text';
    pre.textContent = text;
    p.append(head, pre);
    document.body.appendChild(p);
    this.panel = p;
  }
}
