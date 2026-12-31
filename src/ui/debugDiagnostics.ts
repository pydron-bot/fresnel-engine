/**
 * Universal Diagnostic & Error-Collection Debug Mode (`DebugDiagnostics`) for Fresnel Engine (`v3.2.0`):
 *  - Always-on lightweight error/warning collector: captures `window.error`, `unhandledrejection`,
 *    `console.error`, `console.warn`, and `webglcontextlost` into a timestamped ring buffer even when closed!
 *  - Tracks rolling frame timing (FPS, avg, p50, p95, max, slow frames > 33ms), GPU renderer string,
 *    Three.js `renderer.info` (draws, triangles, geometries, textures, shader programs), viewport/DPR,
 *    and custom live game-state snapshots (`getState`).
 *  - Mobile-friendly frosted-glass Debug Panel with 1-tap `Copy Report` (with iOS Safari fallback),
 *    `Download .txt`, and live error badge callback (`onErrorCountChange`)!
 */
import { describeHitch, summarizeFrames, type HitchRecord } from '../core/frameStats';
import type { PerfProbe } from '../webgpu/core/perfProbe';
import { describeLighting, lightingNotes } from '../core/lightingHealth';
import { SessionRecorder, describeSpot, type PageView, type SessionPlace } from '../core/sessionReport';
import { safeInsets } from '../input/safeArea';
import { homeScreenReport } from '../offline/homeScreen';
import type { GpuTimer } from '../webgpu/core/timing';
import { copyText, downloadText, shareFile } from './shareText';
import { tapCounts, type TapCount } from './tap';

/**
 * What the diagnostics read from a renderer facade: the engine's
 * `GamePipeline` (WebGPU or its WebGL 2 backend), or any object of the same shape.
 */
export interface DiagnosticsPipeline {
  readonly tier: string;
  readonly stats: { draws: number; triangles: number };
  readonly renderer: {
    readonly domElement?: HTMLCanvasElement;
    readonly info: { memory: { geometries: number; textures: number }; programs?: unknown[] | null };
    /** WebGLRenderer only. */
    getContext?: () => unknown;
    /** WebGLRenderer only. */
    readonly capabilities?: { getMaxAnisotropy(): number };
    /** WebGPURenderer: `backend.isWebGLBackend` / `backend.gl` (WebGL 2 fallback) or a WebGPU device. */
    readonly backend?: object;
  };
  /**
   * Frame instrumentation (`GamePipeline.perf`): when present, frame stats come from the raw frame intervals (not the
   * game's smoothed average) and the report shows hitches and pipeline compiles since start and after warm-up.
   */
  readonly perf?: Pick<PerfProbe, 'totals' | 'sinceWarm' | 'warm' | 'hitches' | 'intervals'> &
    Partial<Pick<PerfProbe, 'onFrame' | 'onHitch' | 'lastJsMs' | 'sizes' | 'slowCompiles' | 'warmAtMs' | 'textureMemory'>>;
  readonly backendName?: string;
  readonly gpuTimer?: Pick<GpuTimer, 'enabled' | 'supported' | 'total'> | null;
}

export type DebugLogLevel = 'error' | 'warn' | 'info';

export interface DebugLogEntry {
  time: string;
  level: DebugLogLevel;
  source: string;
  message: string;
  stack?: string;
}

export interface DebugDiagnosticsOptions {
  appName: string;
  version: string;
  pipeline: DiagnosticsPipeline;
  open?: boolean;
  maxEntries?: number;
  getState?: () => Record<string, unknown>;
  /** Where the player is, for the report's slow moments and slow places. Asked once a second and on each long frame. */
  where?: () => SessionPlace;
  /** Where the time went until play could start, from a game that times it. */
  loading?: SessionRecorder['loading'];
  /**
   * Calls `fn` once this game is played (left out: it counts from the start, loading too). A game that is built behind
   * another sees the frames of the one being played, so its own session starts only then, and one that is let go before
   * never has any.
   */
  whenLive?: (fn: () => void) => void;
  /** Kept by a page that shows one game after another: their play is one session, which goes on from each to the next. */
  page?: { session: SessionRecorder | null };
  onErrorCountChange?: (errorCount: number, warnCount: number) => void;
}

let debugStylesInjected = false;
function ensureDebugStyles(): void {
  if (debugStylesInjected || typeof document === 'undefined') return;
  debugStylesInjected = true;
  const style = document.createElement('style');
  style.textContent = `
    .fe-dbg-panel {
      position: fixed;
      top: calc(max(10px, env(safe-area-inset-top, 10px)) + 42px);
      left: 50%;
      transform: translateX(-50%);
      z-index: 45;
      width: min(560px, calc(100vw - 16px));
      max-height: calc(100vh - 76px);
      display: none;
      flex-direction: column;
      background: rgba(8, 12, 22, 0.94);
      backdrop-filter: blur(12px);
      border: 1px solid rgba(56, 232, 255, 0.38);
      border-radius: 14px;
      color: #e6effa;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 11px;
      box-shadow: 0 18px 46px rgba(0, 0, 0, 0.65);
      overflow: hidden;
      pointer-events: auto;
      touch-action: pan-y;
    }
    .fe-dbg-panel.open { display: flex; }
    .fe-dbg-head {
      display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap;
      padding: 10px 12px;
      background: rgba(16, 26, 44, 0.9);
      border-bottom: 1px solid rgba(255, 255, 255, 0.12);
    }
    .fe-dbg-title { font-weight: 800; color: #38e8ff; font-size: 12px; letter-spacing: 0.4px; }
    .fe-dbg-actions { display: flex; gap: 5px; flex-wrap: wrap; }
    .fe-dbg-btn {
      background: rgba(255,255,255,0.10); color: #eef4fc;
      border: 1px solid rgba(255,255,255,0.18); border-radius: 7px;
      padding: 4px 8px; font-size: 10.5px; font-weight: 700; cursor: pointer;
      font-family: system-ui, -apple-system, sans-serif;
    }
    .fe-dbg-btn:hover { background: rgba(56,232,255,0.22); }
    .fe-dbg-btn.primary { background: #1d6fe2; border-color: #79beff; }
    .fe-dbg-body {
      padding: 10px 12px;
      overflow-y: auto;
      -webkit-overflow-scrolling: touch;
      display: flex; flex-direction: column; gap: 8px;
    }
    .fe-dbg-grid {
      display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 5px 10px;
      background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.08);
      border-radius: 8px; padding: 8px 10px; line-height: 1.45;
    }
    .fe-dbg-k { color: #8ea5c2; }
    .fe-dbg-v { color: #eef4fc; font-weight: 700; word-break: break-word; }
    .fe-dbg-state {
      background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.08);
      border-radius: 8px; padding: 7px 9px; white-space: pre-wrap; word-break: break-word;
      color: #b7d3ee; font-size: 10.5px; line-height: 1.38;
    }
    .fe-dbg-logs {
      display: flex; flex-direction: column; gap: 5px;
      max-height: 220px; overflow-y: auto;
    }
    .fe-dbg-entry {
      padding: 6px 8px; border-radius: 7px; line-height: 1.35;
      border-left: 3px solid #38e8ff; background: rgba(255,255,255,0.04);
      white-space: pre-wrap; word-break: break-word;
    }
    .fe-dbg-entry.error { border-left-color: #ff4757; background: rgba(255, 71, 87, 0.14); color: #ffd5da; }
    .fe-dbg-entry.warn { border-left-color: #f59e0b; background: rgba(245, 158, 11, 0.12); color: #fde68a; }
    .fe-dbg-empty { color: #7f95b0; font-style: italic; padding: 6px 2px; }
  `;
  document.head.appendChild(style);
}

type GpuInfo = { vendor: string; renderer: string; maxTex: number; maxAniso: number };

/** What a WebGL context said of itself: asking waits for all it was given to draw, and the answer never changes. */
const askedOf = new WeakMap<WebGL2RenderingContext, GpuInfo>();

function queryGpuInfo(renderer: DiagnosticsPipeline['renderer']): GpuInfo {
  try {
    const backend = renderer.backend as
      | { isWebGLBackend?: boolean; gl?: WebGL2RenderingContext; device?: { limits?: { maxTextureDimension2D?: number } } | null }
      | undefined;
    if (backend && !backend.isWebGLBackend) {
      // WebGPU: the device names its adapter where the browser allows it.
      const a = (backend.device as { adapterInfo?: { vendor?: string; architecture?: string; device?: string; description?: string } } | null)?.adapterInfo;
      const name = a ? a.description || [a.vendor, a.architecture, a.device].filter(Boolean).join(' ') : '';
      return { vendor: a?.vendor || 'WebGPU', renderer: name ? `WebGPU · ${name}` : 'WebGPU', maxTex: backend.device?.limits?.maxTextureDimension2D ?? 0, maxAniso: 16 };
    }
    const gl = (backend?.gl ?? renderer.getContext?.()) as WebGL2RenderingContext;
    const known = askedOf.get(gl);
    if (known) return known;
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const vendor = dbg ? String(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) ?? 'unknown') : String(gl.getParameter(gl.VENDOR) ?? 'unknown');
    const gpu = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) ?? 'unknown') : String(gl.getParameter(gl.RENDERER) ?? 'unknown');
    const info = {
      vendor,
      renderer: gpu,
      maxTex: Number(gl.getParameter(gl.MAX_TEXTURE_SIZE) ?? 0),
      maxAniso: renderer.capabilities?.getMaxAnisotropy() ?? 16,
    };
    askedOf.set(gl, info);
    return info;
  } catch {
    return { vendor: 'unknown', renderer: 'unknown', maxTex: 0, maxAniso: 1 };
  }
}

/** Shader program count (classic `WebGLRenderer` only; node renderers don't expose one). */
function programCount(info: unknown): number {
  return (info as { programs?: unknown[] | null }).programs?.length ?? 0;
}

/** Presses that should have done something: not a list that was scrolled. */
const lost = (t: TapCount): number => Object.values(t.lost).reduce((a, b) => a + b, 0) - (t.lost.scrolled ?? 0);
/** The presses for the report: the display's own buttons always, then those of the menus with the most lost. */
export function pressLines(counts: readonly TapCount[]): string[] {
  if (!counts.length) return [];
  const all = [...counts].sort((a, b) => lost(b) - lost(a));
  return [
    'presses (and those that did nothing, by why; fingers from the middle, px):',
    ...[...all.filter((t) => t.display), ...all.filter((t) => !t.display).slice(0, 12)].map((t) => {
      const why = Object.entries(t.lost).map(([k, n]) => `${k} ${n}${k === 'beside' ? ` at ${t.missX},${t.missY}` : ''}`).join(', ');
      return `  ${t.control}: ${t.pressed}${why ? `, lost ${why}` : ''} (${t.offX},${t.offY})`;
    }),
  ];
}
/** The page against the glass, now. */
function pageView(): PageView {
  const s = safeInsets();
  const v = window.visualViewport;
  const homeScreen = homeScreenReport();
  return {
    width: window.innerWidth,
    height: window.innerHeight,
    margins: [s.top, s.right, s.bottom, s.left],
    scrolled: [Math.round(window.scrollX), Math.round(window.scrollY)],
    seenFrom: [Math.round(v?.offsetLeft ?? 0), Math.round(v?.offsetTop ?? 0)],
    scale: v?.scale ?? 1,
    fromHomeScreen: (navigator as Navigator & { standalone?: boolean }).standalone === true,
    ...(homeScreen ? { homeScreen } : {}),
  };
}
const f1 = (v: number) => (Number.isFinite(v) ? v.toFixed(0) : '–');

function formatArgs(args: unknown[]): string {
  return args
    .map((a) => {
      if (a instanceof Error) return a.stack || `${a.name}: ${a.message}`;
      if (typeof a === 'object' && a !== null) {
        try { return JSON.stringify(a); } catch { return String(a); }
      }
      return String(a);
    })
    .join(' ');
}

export class DebugDiagnostics {
  readonly entries: DebugLogEntry[] = [];
  /** The whole session, from the first frame on, for `Save session` (null without a full `pipeline.perf`). */
  get session(): SessionRecorder | null { return this._session; }
  private _session: SessionRecorder | null = null;
  /** Errors from before there was a session. */
  private early: { detail: string; at: number }[] = [];
  private disposed = false;
  private readonly maxEntries: number;
  private readonly frameSamples: number[] = [];
  private readonly gpuInfo: GpuInfo;
  private readonly cleanups: (() => void)[] = [];
  private readonly panel: HTMLDivElement | null = null;
  private readonly gridEl: HTMLDivElement | null = null;
  private readonly stateEl: HTMLDivElement | null = null;
  private readonly logsEl: HTMLDivElement | null = null;
  private readonly copyBtn: HTMLButtonElement | null = null;

  private _open = false;
  private _errorCount = 0;
  private _warnCount = 0;
  private refreshAccum = 0;
  private logsDirty = true;

  constructor(private readonly opts: DebugDiagnosticsOptions) {
    this.maxEntries = opts.maxEntries ?? 80;
    this.gpuInfo = queryGpuInfo(opts.pipeline.renderer);
    if (opts.whenLive) opts.whenLive(() => this.startSession());
    else this.startSession();
    this.cleanups.push(() => this._session?.leave(opts.pipeline));

    this.installHooks();

    if (typeof document !== 'undefined') {
      ensureDebugStyles();
      const panel = document.createElement('div');
      panel.className = 'fe-dbg-panel';
      panel.innerHTML = `
        <div class="fe-dbg-head">
          <span class="fe-dbg-title">🐞 ${opts.appName} Debug · v${opts.version}</span>
          <div class="fe-dbg-actions">
            <button type="button" class="fe-dbg-btn primary" data-act="copy">📋 Copy Report</button>
            <button type="button" class="fe-dbg-btn" data-act="dl">💾 Save .txt</button>
            ${opts.pipeline.perf?.onFrame ? '<button type="button" class="fe-dbg-btn" data-act="session">📈 Save session</button>' : ''}
            <button type="button" class="fe-dbg-btn" data-act="clear">🗑️ Clear</button>
            <button type="button" class="fe-dbg-btn" data-act="close">✕</button>
          </div>
        </div>
        <div class="fe-dbg-body">
          <div class="fe-dbg-grid"></div>
          <div class="fe-dbg-state"></div>
          <div class="fe-dbg-logs"></div>
        </div>
      `;
      this.panel = panel;
      this.gridEl = panel.querySelector('.fe-dbg-grid');
      this.stateEl = panel.querySelector('.fe-dbg-state');
      this.logsEl = panel.querySelector('.fe-dbg-logs');
      this.copyBtn = panel.querySelector('[data-act="copy"]');

      panel.querySelector('[data-act="copy"]')?.addEventListener('click', () => void this.copyReport());
      panel.querySelector('[data-act="dl"]')?.addEventListener('click', () => this.downloadReport());
      panel.querySelector('[data-act="session"]')?.addEventListener('click', () => void this.saveSession());
      panel.querySelector('[data-act="clear"]')?.addEventListener('click', () => this.clear());
      panel.querySelector('[data-act="close"]')?.addEventListener('click', () => this.setOpen(false));

      document.body.appendChild(panel);
      if (opts.open) this.setOpen(true);
    }

    this.log('info', 'init', `Debug diagnostics active (${this.gpuInfo.renderer})`);
    // Later ones arrive through `console.warn`.
    for (const n of lightingNotes()) this.log('warn', 'lighting', `${n.detail} (at ${n.at} s)`);
  }

  private startSession(): void {
    const { opts } = this;
    if (this.disposed) return;
    const { page, where = null, loading = null } = opts;
    if (page?.session && opts.pipeline.perf?.onFrame) {
      this._session = page.session;
      this._session.follow(opts.pipeline, where, loading);
    } else {
      this._session = SessionRecorder.start(opts.appName, opts.version, opts.pipeline, this.gpuInfo);
      if (!this._session) return;
      this._session.where = where;
      this._session.loading = loading;
      if (page) page.session = this._session;
    }
    for (const { detail, at } of this.early.splice(0)) this._session.event('error', detail, at);
  }

  get open(): boolean { return this._open; }
  get errorCount(): number { return this._errorCount; }
  get warnCount(): number { return this._warnCount; }

  setOpen(on: boolean): void {
    this._open = on;
    this.panel?.classList.toggle('open', on);
    if (on) {
      this.logsDirty = true;
      this.refreshDom();
    }
  }

  toggle(): boolean {
    this.setOpen(!this._open);
    return this._open;
  }

  log(level: DebugLogLevel, source: string, message: string, stack?: string): void {
    const entry: DebugLogEntry = {
      time: new Date().toISOString().slice(11, 23),
      level,
      source,
      message: message.slice(0, 600),
      stack: stack?.slice(0, 1200),
    };
    this.entries.push(entry);
    if (this.entries.length > this.maxEntries) this.entries.shift();
    if (level === 'error') {
      this._errorCount++;
      const detail = `${source}: ${message}`;
      if (this._session) this._session.event('error', detail);
      else if (this.early.length < 20) this.early.push({ detail, at: Math.round(performance.now() / 100) / 10 });
    }
    else if (level === 'warn') this._warnCount++;
    this.logsDirty = true;
    this.opts.onErrorCountChange?.(this._errorCount, this._warnCount);
    if (this._open) this.refreshDom();
  }

  clear(): void {
    this.entries.length = 0;
    this._errorCount = 0;
    this._warnCount = 0;
    this.logsDirty = true;
    this.opts.onErrorCountChange?.(0, 0);
    if (this._open) this.refreshDom();
  }

  /**
   * Feed one frame. `frameMs` is only used without `pipeline.perf` (then pass the raw frame interval, not a smoothed
   * average, or freezes vanish from the stats).
   */
  recordFrame(dtSec: number, frameMs: number): void {
    if (!this.opts.pipeline.perf && Number.isFinite(frameMs) && frameMs > 0) {
      this.frameSamples.push(frameMs);
      if (this.frameSamples.length > 180) this.frameSamples.shift();
    }
    if (!this._open) return;
    this.refreshAccum += dtSec;
    if (this.refreshAccum >= 0.25) {
      this.refreshAccum = 0;
      this.refreshDom();
    }
  }

  private getFrameStats(): { fps: number; avgMs: number; p50: number; p95: number; maxMs: number; slow: number; count: number } {
    // Raw frame intervals from the probe when there is one: a smoothed (EMA) frame time hides multi-second freezes.
    const perf = this.opts.pipeline.perf;
    const f = perf && perf.intervals.count > 0 ? perf.intervals.summary() : summarizeFrames(this.frameSamples);
    return { fps: f.avgFps, avgMs: f.avgMs, p50: f.p50, p95: f.p95, maxMs: f.maxMs, slow: f.over33, count: f.frames };
  }

  /** Hitch and compile lines (empty without a probe). */
  private perfLines(): string[] {
    const perf = this.opts.pipeline.perf;
    if (!perf) return [];
    const t = perf.totals;
    const w = perf.sinceWarm();
    const warm = perf.warm ? 'after warm-up' : 'warm-up not over';
    const lines = [
      `hitches: ${t.hitches.over50} >50ms · ${t.hitches.over250} >250ms · ${t.hitches.over1000} >1s since start (${t.frames} frames) · ${warm}: ${w.hitches.over50} / ${w.hitches.over250} / ${w.hitches.over1000}`,
      `compiles: ${t.pipelines + t.computePipelines} pipelines (${w.pipelines + w.computePipelines} ${warm}) · ${t.nodeBuilds} node builds (${w.nodeBuilds}) · post rebuilds ${t.postRebuilds} (${w.postRebuilds}) · resizes ${t.resizes}${perf.sizes?.length ? ` (${perf.sizes.map((s) => `${s.size} @${(s.atMs / 1000).toFixed(1)}s`).join(', ')})` : ''} · uploads ${t.textures} tex / ${t.buffers} buf`,
    ];
    if (perf.slowCompiles?.length) lines.push(`slowest pipelines beside the game, asked for until ready: ${perf.slowCompiles.map((c) => `${f1(c.ms)} ms ${c.label} @${(c.atMs / 1000).toFixed(1)}s`).join(', ')}`);
    const play = this.session?.report();
    if (play?.spots?.length) lines.push('slow places in play, the worst first:', ...play.spots.slice(0, 8).map((s) => `  ${describeSpot(s)}`));
    if (play?.slowest.length) {
      lines.push('worst hitches in play:', ...play.slowest.slice(0, 12).map((s) => `  ${s}`));
      return lines;
    }
    const worst: HitchRecord[] = [...perf.hitches].sort((a, b) => b.intervalMs - a.intervalMs).slice(0, 5);
    if (worst.length) {
      lines.push('worst hitches (recent):');
      for (const h of worst) lines.push(`  ${describeHitch(h)}`);
    }
    return lines;
  }

  /** What fingers did: the page against the glass, and each control's presses, those that did nothing by why. */
  private touchLines(): string[] {
    if (typeof window === 'undefined' || typeof navigator === 'undefined' || !(navigator.maxTouchPoints > 0)) return [];
    const v = pageView();
    return [
      `page: ${v.width}×${v.height}, margins ${v.margins.join(' ')}, scrolled ${v.scrolled}, seen from ${v.seenFrom} at ${v.scale.toFixed(2)}×${v.fromHomeScreen ? ', from the Home Screen' : ''}`,
      ...(v.homeScreen ? [v.homeScreen] : []),
      ...pressLines(tapCounts()),
    ];
  }

  /** Build a complete copy-pasteable diagnostics report (plaintext summary + JSON snapshot). */
  buildReport(): string {
    const f = this.getFrameStats();
    const r = this.opts.pipeline.renderer;
    const info = r.info;
    const stats = this.opts.pipeline.stats;
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const winW = typeof window !== 'undefined' ? window.innerWidth : 0;
    const winH = typeof window !== 'undefined' ? window.innerHeight : 0;
    const scrW = typeof screen !== 'undefined' ? screen.width : 0;
    const scrH = typeof screen !== 'undefined' ? screen.height : 0;
    const bufW = r.domElement?.width ?? 0;
    const bufH = r.domElement?.height ?? 0;
    const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency ?? 0 : 0;
    const memGB = typeof navigator !== 'undefined' ? (navigator as unknown as { deviceMemory?: number }).deviceMemory ?? null : null;
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : 'node';
    const gameState = this.opts.getState?.() ?? {};

    const lines: string[] = [
      `${this.opts.appName} Diagnostics v${this.opts.version} — ${new Date().toISOString()}`,
      `gpu: ${this.gpuInfo.renderer} (${this.gpuInfo.vendor}) · maxTex ${this.gpuInfo.maxTex} · maxAniso ${this.gpuInfo.maxAniso}`,
      `screen ${scrW}×${scrH} · window ${winW}×${winH} · dpr ${dpr.toFixed(2)} · buffer ${bufW}×${bufH} · cores ${cores}${memGB ? ` · ram ${memGB}GB` : ''}`,
      `ua: ${ua}`,
      `tier: ${this.opts.pipeline.tier} · frame ${f.avgMs.toFixed(1)} ms (${f.fps.toFixed(1)} fps · p50 ${f.p50.toFixed(1)} · p95 ${f.p95.toFixed(1)} · max ${f.maxMs.toFixed(1)} · ${f.slow}/${f.count} >33ms)`,
      `render: ${stats.draws} draws · ${(stats.triangles / 1000).toFixed(1)}k tris · mem: ${info.memory.geometries} geos, ${info.memory.textures} tex, ${programCount(info)} progs`,
      ...this.perfLines(),
      ...this.touchLines(),
      `lighting: ${describeLighting()}`,
      `errors: ${this._errorCount} · warnings: ${this._warnCount}`,
      `state: ${JSON.stringify(gameState)}`,
    ];

    if (this.entries.length > 0) {
      lines.push('', '--- LOGS ---');
      for (const e of this.entries) {
        lines.push(`[${e.time}] [${e.level.toUpperCase()}] (${e.source}) ${e.message}`);
        if (e.stack) lines.push(e.stack);
      }
    }

    return lines.join('\n');
  }

  async copyReport(): Promise<boolean> {
    const ok = await copyText(this.buildReport());
    if (this.copyBtn) {
      this.copyBtn.textContent = ok ? '✓ Copied!' : '⚠️ Copy failed';
      window.setTimeout(() => {
        if (this.copyBtn) this.copyBtn.textContent = '📋 Copy Report';
      }, 1800);
    }
    return ok;
  }

  downloadReport(): void {
    downloadText(`fresnel-debug-${Date.now()}.txt`, this.buildReport());
  }

  /**
   * Share or save the session as JSON: `node scripts/session-report.mjs <file>` reads it. Resolves to what became of it.
   * Call it straight from a `click`.
   */
  async saveSession(): Promise<'shared' | 'saved' | 'closed' | 'nothing'> {
    if (!this.session) return 'nothing';
    // These two are asked for only now, so they are in this file and never in the copy a lost session leaves behind.
    const session = { ...this.session.report(), view: pageView(), presses: tapCounts() };
    return shareFile(`fresnel-session-${Date.now()}.json`, JSON.stringify(session, null, 1), 'application/json');
  }

  private perfGridHtml(): string {
    const perf = this.opts.pipeline.perf;
    if (!perf) return '';
    const t = perf.totals;
    const w = perf.sinceWarm();
    const bad = w.hitches.over250 > 0 || w.pipelines + w.computePipelines > 0;
    return `
      <div><span class="fe-dbg-k">Hitches >50/250/1000:</span> <span class="fe-dbg-v">${t.hitches.over50}/${t.hitches.over250}/${t.hitches.over1000} (max ${f1(this.getFrameStats().maxMs)}ms)</span></div>
      <div><span class="fe-dbg-k">Pipelines / rebuilds:</span> <span class="fe-dbg-v" style="color:${bad ? '#fca5a5' : '#86efac'}">${t.pipelines + t.computePipelines} (+${w.pipelines + w.computePipelines} in play) · ${t.postRebuilds} (+${w.postRebuilds})</span></div>`;
  }

  private refreshDom(): void {
    if (!this.gridEl || !this.stateEl || !this.logsEl) return;
    const f = this.getFrameStats();
    const r = this.opts.pipeline.renderer;
    const st = this.opts.pipeline.stats;
    const mem = r.info.memory;
    this.gridEl.innerHTML = `
      <div><span class="fe-dbg-k">FPS / ms:</span> <span class="fe-dbg-v">${f.fps.toFixed(1)} · ${f.avgMs.toFixed(1)}ms (p95 ${f.p95.toFixed(1)})</span></div>
      <div><span class="fe-dbg-k">Tier / Draws:</span> <span class="fe-dbg-v">${this.opts.pipeline.tier} · ${st.draws}d · ${(st.triangles / 1000).toFixed(0)}k tris</span></div>
      <div><span class="fe-dbg-k">GPU Mem:</span> <span class="fe-dbg-v">${mem.geometries} geos · ${mem.textures} tex · ${programCount(r.info)} progs</span></div>
      <div><span class="fe-dbg-k">Buffer:</span> <span class="fe-dbg-v">${r.domElement?.width ?? 0}×${r.domElement?.height ?? 0} (dpr ${(window.devicePixelRatio || 1).toFixed(2)})</span></div>
      <div style="grid-column:span 2"><span class="fe-dbg-k">GPU:</span> <span class="fe-dbg-v">${this.gpuInfo.renderer}</span></div>
      <div style="grid-column:span 2"><span class="fe-dbg-k">Lighting:</span> <span class="fe-dbg-v">${describeLighting()}</span></div>
      ${this.perfGridHtml()}
    `;
    const state = this.opts.getState?.();
    if (state) {
      this.stateEl.textContent = Object.entries(state)
        .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
        .join(' · ');
    }
    if (this.logsDirty) {
      this.logsDirty = false;
      this.logsEl.innerHTML = '';
      if (this.entries.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'fe-dbg-empty';
        empty.textContent = 'No errors or warnings captured.';
        this.logsEl.appendChild(empty);
      } else {
        for (let i = this.entries.length - 1; i >= 0; i--) {
          const e = this.entries[i];
          const row = document.createElement('div');
          row.className = `fe-dbg-entry ${e.level}`;
          row.textContent = `[${e.time}] ${e.source}: ${e.message}${e.stack ? `\n${e.stack}` : ''}`;
          this.logsEl.appendChild(row);
        }
      }
    }
  }

  private installHooks(): void {
    if (typeof window !== 'undefined') {
      const onError = (ev: ErrorEvent) => {
        this.log('error', 'window.error', ev.message || 'Runtime error', ev.error?.stack ?? `${ev.filename}:${ev.lineno}:${ev.colno}`);
      };
      const onRej = (ev: PromiseRejectionEvent) => {
        const reason = ev.reason;
        const msg = reason instanceof Error ? reason.message : String(reason);
        const stack = reason instanceof Error ? reason.stack : undefined;
        this.log('error', 'unhandledrejection', msg, stack);
      };
      window.addEventListener('error', onError);
      window.addEventListener('unhandledrejection', onRej);
      this.cleanups.push(
        () => window.removeEventListener('error', onError),
        () => window.removeEventListener('unhandledrejection', onRej),
      );
    }

    const canvas = this.opts.pipeline.renderer.domElement as HTMLCanvasElement | undefined;
    if (canvas && typeof canvas.addEventListener === 'function') {
      const onLost = () => this.log('error', 'webgl', 'WebGL context lost!');
      const onRestored = () => this.log('info', 'webgl', 'WebGL context restored.');
      canvas.addEventListener('webglcontextlost', onLost);
      canvas.addEventListener('webglcontextrestored', onRestored);
      this.cleanups.push(
        () => canvas.removeEventListener('webglcontextlost', onLost),
        () => canvas.removeEventListener('webglcontextrestored', onRestored),
      );
    }

    const origError = console.error;
    const origWarn = console.warn;
    const error = (console.error = (...args: unknown[]) => {
      this.log('error', 'console.error', formatArgs(args));
      origError.apply(console, args);
    });
    const warn = (console.warn = (...args: unknown[]) => {
      this.log('warn', 'console.warn', formatArgs(args));
      origWarn.apply(console, args);
    });
    this.cleanups.push(() => {
      // (Another game's by now, if it took over before this one went.)
      if (console.error === error) console.error = origError;
      if (console.warn === warn) console.warn = origWarn;
    });
  }

  dispose(): void {
    this.disposed = true;
    for (const fn of this.cleanups) fn();
    this.cleanups.length = 0;
    this.panel?.remove();
  }
}
