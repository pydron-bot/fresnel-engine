/**
 * Opt-in Fresnel roadmap proof-of-concept for Tethered (`?roadmap=1`).
 *
 * Reuses `src/experimental/capture` (`ScopeCapture`) for bounded frame, sim, and render
 * CPU timing rings, paired with real renderer draw/memory stats (`renderer.gl.info`).
 *
 * Inactive unless `?roadmap=1` is present; default Tethered behavior is untouched.
 */
import { ScopeCapture } from '../../../../src/experimental/capture';

export type RoadmapBackend = 'webgpu' | 'webgl2';

export interface RoadmapDrawStats {
  calls: number;
  triangles: number;
  lines: number;
  geometries: number;
  textures: number;
  backend: RoadmapBackend;
}

export interface RoadmapCaptureScopeReport {
  name: string;
  count: number;
  p50: number;
  p95: number;
  p99: number;
}

export interface RoadmapCaptureReport {
  capacity: number;
  frame: RoadmapCaptureScopeReport;
  sim: RoadmapCaptureScopeReport;
  render: RoadmapCaptureScopeReport;
  draw: RoadmapDrawStats;
}

export interface RoadmapInfoSource {
  readonly gl: {
    readonly info: {
      readonly render: { readonly calls: number; readonly triangles: number; readonly lines: number };
      readonly memory: { readonly geometries: number; readonly textures: number };
    };
  };
  readonly pipeline: {
    readonly stats: { draws:number; triangles:number };
    readonly info: {
      readonly isWebGPU: boolean;
    };
  };
}

export const DEFAULT_ROADMAP_CAPTURE_CAPACITY = 240;

export function isRoadmapCaptureEnabled(search: string): boolean {
  return new URLSearchParams(search).get('roadmap') === '1';
}

export function parseRoadmapCaptureCapacity(search: string): number {
  const params = new URLSearchParams(search);
  const raw = Number(params.get('captureSize'));
  if (params.has('captureSize') && Number.isSafeInteger(raw) && raw >= 16 && raw <= 4096) {
    return raw;
  }
  return DEFAULT_ROADMAP_CAPTURE_CAPACITY;
}

/**
 * Bounded frame/sim/render profiler built on `ScopeCapture` plus live draw stats.
 */
export class RoadmapCapture {
  readonly capacity: number;
  readonly frameScope: ScopeCapture;
  readonly simScope: ScopeCapture;
  readonly renderScope: ScopeCapture;
  private draw: RoadmapDrawStats = {
    calls: 0,
    triangles: 0,
    lines: 0,
    geometries: 0,
    textures: 0,
    backend: 'webgl2',
  };
  private hud: RoadmapCaptureHud | null = null;
  private hudTimer = 0;
  private disposed = false;

  constructor(capacity = DEFAULT_ROADMAP_CAPTURE_CAPACITY) {
    if (!Number.isSafeInteger(capacity) || capacity < 1) {
      throw new RangeError('capacity must be a positive integer');
    }
    this.capacity = capacity;
    this.frameScope = new ScopeCapture('frame', capacity);
    this.simScope = new ScopeCapture('sim', capacity);
    this.renderScope = new ScopeCapture('render', capacity);
  }

  attachHud(parent: HTMLElement = document.body): void {
    if (this.disposed || this.hud) return;
    this.hud = new RoadmapCaptureHud(parent);
  }

  recordFrame(ms: number): void {
    if (this.disposed || !Number.isFinite(ms) || ms < 0) return;
    this.frameScope.record(ms);
  }

  recordSim(ms: number): void {
    if (this.disposed || !Number.isFinite(ms) || ms < 0) return;
    this.simScope.record(ms);
  }

  recordRender(ms: number): void {
    if (this.disposed || !Number.isFinite(ms) || ms < 0) return;
    this.renderScope.record(ms);
  }

  captureDrawStats(source: RoadmapInfoSource): void {
    if (this.disposed) return;
    const info = source.gl.info;
    this.draw = {
      calls: source.pipeline.stats.draws,
      triangles: source.pipeline.stats.triangles,
      lines: info.render.lines,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      backend: source.pipeline.info.isWebGPU ? 'webgpu' : 'webgl2',
    };
  }

  tickHud(dt: number): void {
    if (this.disposed || !this.hud) return;
    this.hudTimer -= dt;
    if (this.hudTimer > 0) return;
    this.hudTimer = 0.25;
    this.hud.update(this.report());
  }

  trace(scope: 'frame' | 'sim' | 'render'): number[] {
    if (scope === 'frame') return this.frameScope.trace();
    if (scope === 'sim') return this.simScope.trace();
    return this.renderScope.trace();
  }

  report(): RoadmapCaptureReport {
    return {
      capacity: this.capacity,
      frame: this.frameScope.report(),
      sim: this.simScope.report(),
      render: this.renderScope.report(),
      draw: { ...this.draw },
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.hud?.dispose();
    this.hud = null;
  }
}

/** Compact, mobile-safe live readout pill for `?roadmap=1&metrics=1`. */
export class RoadmapCaptureHud {
  readonly el: HTMLDivElement;
  private readonly line1: HTMLSpanElement;
  private readonly line2: HTMLSpanElement;
  private last1 = '';
  private last2 = '';

  constructor(parent: HTMLElement = document.body) {
    const el = document.createElement('div');
    el.id = 'roadmap-capture-hud';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.style.cssText = [
      'position:fixed',
      'right:max(10px, env(safe-area-inset-right))',
      'bottom:max(10px, env(safe-area-inset-bottom))',
      'z-index:950',
      'pointer-events:none',
      'display:flex',
      'flex-direction:column',
      'gap:2px',
      'max-width:calc(100vw - 20px - env(safe-area-inset-left) - env(safe-area-inset-right))',
      'padding:6px 10px',
      'border-radius:10px',
      'background:rgba(10,14,22,0.74)',
      'border:1px solid rgba(120,235,190,0.28)',
      'backdrop-filter:blur(8px)',
      '-webkit-backdrop-filter:blur(8px)',
      'color:#e6f6f0',
      'font:600 11px/1.25 ui-monospace,SFMono-Regular,Menlo,monospace',
      'letter-spacing:0.01em',
      'box-shadow:0 4px 16px rgba(0,0,0,0.28)',
    ].join(';');

    const head = document.createElement('div');
    head.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;';

    const badge = document.createElement('span');
    badge.textContent = 'CAPTURE';
    badge.style.cssText = 'color:#6ee7b7;font-weight:700;letter-spacing:0.06em;';

    const line1 = document.createElement('span');
    line1.dataset.roadmapField = 'timing';

    const line2 = document.createElement('span');
    line2.dataset.roadmapField = 'draw';
    line2.style.cssText = 'color:#b8d7cb;';

    head.append(badge, line1);
    el.append(head, line2);
    parent.appendChild(el);
    this.el = el;
    this.line1 = line1;
    this.line2 = line2;
  }

  update(rep: RoadmapCaptureReport): void {
    const t1 = `p50 ${rep.frame.p50.toFixed(1)} · p95 ${rep.frame.p95.toFixed(1)}ms (${rep.frame.count}/${rep.capacity})`;
    const tri = rep.draw.triangles >= 1000 ? `${(rep.draw.triangles / 1000).toFixed(1)}k` : `${rep.draw.triangles}`;
    const t2 = `${rep.draw.backend} · ${rep.draw.calls} calls · ${tri} tris · ${rep.draw.textures} tex · r ${rep.render.p50.toFixed(1)}ms`;
    if (t1 !== this.last1) {
      this.last1 = t1;
      this.line1.textContent = t1;
    }
    if (t2 !== this.last2) {
      this.last2 = t2;
      this.line2.textContent = t2;
    }
  }

  dispose(): void {
    this.el.remove();
  }
}
