/**
 * Universal `F3` / `~` Live Engine Profiler, Shader Inspector & Photo Mode (`EngineProfiler`)
 * for Fresnel Engine (`v2.9.0`):
 *  - Drop into any Fresnel Engine demo in 1 line: `new EngineProfiler({ pipeline, sky })`
 *  - Live 60-frame frame-time sparkline + FPS / frame ms / draws / triangles / GPU memory readout
 *  - Real-time sliders & toggles for GTAO, SSR Wetness, Bokeh DoF (strength & focus distance),
 *    Motion Blur, Bloom, Exposure, FXAA, Time of Day, and Volumetric Cloud Coverage
 *  - Built-in **📸 Save PNG Snapshot** button + **Photo Mode** toggle!
 */
import type { RenderPipeline } from '../render/pipeline';
import type { GamePipeline } from '../webgpu/game/gamePipeline';
import type { GameSky } from '../webgpu/game/gameSky';
import type { SkyAtmosphere } from '../world/sky';

export interface EngineProfilerOptions {
  /** The legacy WebGL `RenderPipeline` or the WebGPU `GamePipeline`. */
  pipeline: RenderPipeline | GamePipeline;
  sky?: SkyAtmosphere | GameSky;
  /** Toggle shortcut key (default `'F3'`; also accepts `Backquote` `` ` ``). */
  hotkey?: string;
  /** Start visible immediately (default `false`). */
  open?: boolean;
}

export class EngineProfiler {
  private readonly root: HTMLDivElement;
  private readonly sparkCanvas: HTMLCanvasElement;
  private readonly sparkCtx: CanvasRenderingContext2D;
  private readonly statsEl: HTMLDivElement;
  private readonly history = new Float32Array(72);
  private cursor = 0;
  private visible = false;
  private photoMode = false;
  private readonly onKeyDown: (e: KeyboardEvent) => void;

  constructor(private readonly opts: EngineProfilerOptions) {
    this.visible = !!opts.open;
    this.root = document.createElement('div');
    this.root.style.cssText = [
      'position:fixed', 'top:54px', 'right:12px', 'z-index:9990', 'width:268px',
      'background:rgba(8,12,20,0.90)', 'border:1px solid rgba(110,210,255,0.28)',
      'border-radius:12px', 'padding:10px 12px', 'color:#e6f2fc',
      'font:600 11px/1.4 system-ui,-apple-system,sans-serif',
      'backdrop-filter:blur(10px)', 'box-shadow:0 12px 32px rgba(0,0,0,0.55)',
      'display:' + (this.visible ? 'block' : 'none'),
    ].join(';');

    const title = document.createElement('div');
    title.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;color:#7edbff;letter-spacing:0.06em;text-transform:uppercase;font-size:10px';
    title.innerHTML = '<span>Fresnel Profiler · F3</span><span style="opacity:0.7">Photo &amp; FX</span>';
    this.root.appendChild(title);

    this.sparkCanvas = document.createElement('canvas');
    this.sparkCanvas.width = 242;
    this.sparkCanvas.height = 42;
    this.sparkCanvas.style.cssText = 'width:100%;height:42px;border-radius:6px;background:rgba(0,0,0,0.42);margin-bottom:6px;display:block';
    this.sparkCtx = this.sparkCanvas.getContext('2d')!;
    this.root.appendChild(this.sparkCanvas);

    this.statsEl = document.createElement('div');
    this.statsEl.style.cssText = 'font-variant-numeric:tabular-nums;color:#b8cfe6;margin-bottom:8px;font-size:10.5px';
    this.root.appendChild(this.statsEl);

    const legacy = 'getSettings' in opts.pipeline ? opts.pipeline : null;
    const gpu = legacy ? null : (opts.pipeline as GamePipeline);
    if (legacy) {
      const s = legacy.getSettings();
      this.addToggle('GTAO + Contact Shadows', s.gtaoEnabled, (on) => legacy.setGtao(on));
      this.addToggle('FXAA Edge Anti-Aliasing', s.aaEnabled, (on) => legacy.setAntiAliasing(on));
      this.addSlider('SSR Wet Reflect', 0, 0.75, 0.05, s.ssrStrength, (v) => legacy.setSsr(v));
      this.addSlider('Bokeh DoF Blur', 0, 1, 0.05, s.dofStrength, (v) => legacy.setDof(v));
      this.addSlider('DoF Focus (m)', 3, 60, 1, s.dofFocus, (v) => legacy.setDof(legacy.getSettings().dofStrength, v));
      this.addSlider('Exposure', 0.6, 1.6, 0.05, s.exposure, (v) => legacy.setExposure(v));
      this.addSlider('Bloom', 0, 1.0, 0.05, s.bloomStrength, (v) => legacy.setBloom(v));
    } else if (gpu) {
      // GamePipeline: post features are on/off settings (each toggle rebuilds the post graph once).
      const st = gpu.settings;
      this.addToggle('GTAO', !!st.ao, (on) => gpu.set('ao', on));
      this.addToggle('Anti-Aliasing', String(st.aa) !== 'off', (on) => gpu.setAntiAliasing(on));
      this.addToggle('Screen-Space Reflections', !!st.ssr, (on) => gpu.setSsr(on ? 1 : 0));
      this.addToggle('Bokeh DoF', String(st.dof) !== 'off', (on) => gpu.setDof(on ? 1 : 0));
      this.addSlider('DoF Focus (m)', 3, 60, 1, 12, (v) => gpu.setDof(String(gpu.settings.dof) !== 'off' ? 1 : 0, v));
      this.addSlider('Exposure', 0.4, 2.0, 0.05, Number(st.exposure ?? 1), (v) => gpu.setExposure(v));
      this.addToggle('Bloom', String(st.bloom) !== 'off', (on) => gpu.setBloom(on ? 1 : 0));
    }

    if (opts.sky) {
      const sky = opts.sky;
      this.addSlider('Time of Day', 0, 23.9, 0.2, sky.hour, (v) => { sky.hour = v; });
      if ('cloudCoverage' in sky) {
        this.addSlider('Cloud Cover', 0, 0.9, 0.05, sky.cloudCoverage, (v) => { sky.cloudCoverage = v; });
      } else if (sky.clouds) {
        const clouds = sky.clouds;
        this.addSlider('Cloud Cover', 0, 0.9, 0.05, clouds.coverage, (v) => { clouds.coverage = v; });
      }
    }

    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:6px;margin-top:8px';
    const photoBtn = this.makeBtn('📷 Photo DoF', () => {
      this.photoMode = !this.photoMode;
      photoBtn.style.background = this.photoMode ? 'rgba(38,162,216,0.55)' : 'rgba(255,255,255,0.08)';
      if (legacy) legacy.setDof(this.photoMode ? 0.65 : 0, 16, 14);
      else gpu?.setDof(this.photoMode ? 1 : 0, 14);
    });
    const snapBtn = this.makeBtn('💾 Save PNG', () => this.captureSnapshot());
    actions.append(photoBtn, snapBtn);
    this.root.appendChild(actions);

    if (typeof document !== 'undefined') document.body.appendChild(this.root);

    const hotkey = opts.hotkey ?? 'F3';
    this.onKeyDown = (e: KeyboardEvent) => {
      if (e.code === hotkey || e.code === 'Backquote') {
        e.preventDefault();
        this.toggle();
      }
    };
    if (typeof window !== 'undefined') window.addEventListener('keydown', this.onKeyDown);
  }

  get isOpen(): boolean {
    return this.visible;
  }

  toggle(): boolean {
    this.visible = !this.visible;
    this.root.style.display = this.visible ? 'block' : 'none';
    return this.visible;
  }

  /** Record frame duration (`ms`) and redraw sparkline when overlay is open. */
  recordFrame(frameMs: number): void {
    this.history[this.cursor] = frameMs;
    this.cursor = (this.cursor + 1) % this.history.length;
    if (!this.visible) return;

    const p = this.opts.pipeline;
    const st = p.stats;
    const mem = p.renderer.info.memory;
    const fps = frameMs > 0.1 ? Math.round(1000 / frameMs) : 60;
    this.statsEl.textContent = `${fps} fps · ${frameMs.toFixed(1)} ms · ${st.draws} draws · ${(st.triangles / 1000).toFixed(1)}k tris · ${mem.geometries}g/${mem.textures}t`;

    const ctx = this.sparkCtx;
    const w = this.sparkCanvas.width;
    const h = this.sparkCanvas.height;
    ctx.clearRect(0, 0, w, h);

    // 16.7 ms (60 fps) guideline
    const y60 = h - (16.67 / 40) * h;
    ctx.strokeStyle = 'rgba(110,235,175,0.35)';
    ctx.beginPath();
    ctx.moveTo(0, y60);
    ctx.lineTo(w, y60);
    ctx.stroke();

    ctx.strokeStyle = '#6ce2ff';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i < this.history.length; i++) {
      const ms = this.history[(this.cursor + i) % this.history.length];
      const x = (i / (this.history.length - 1)) * w;
      const y = h - Math.min(1, ms / 40) * h;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  captureSnapshot(filename = 'fresnel-snapshot.png'): void {
    if (typeof document === 'undefined') return;
    try {
      const url = this.opts.pipeline.renderer.domElement.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
    } catch {
      // Ignore if canvas is tainted or preserveDrawingBuffer is false
    }
  }

  private addToggle(label: string, initial: boolean, onChange: (v: boolean) => void): void {
    const row = document.createElement('label');
    row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin:4px 0;cursor:pointer';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = initial;
    cb.addEventListener('change', () => onChange(cb.checked));
    row.append(document.createTextNode(label), cb);
    this.root.appendChild(row);
  }

  private addSlider(label: string, min: number, max: number, step: number, val: number, onChange: (v: number) => void): void {
    const wrap = document.createElement('div');
    wrap.style.cssText = 'margin:4px 0';
    const head = document.createElement('div');
    head.style.cssText = 'display:flex;justify-content:space-between;font-size:10px;color:#b2cbe0';
    const vEl = document.createElement('span');
    vEl.textContent = val.toFixed(step < 1 ? 2 : 0);
    head.append(document.createTextNode(label), vEl);
    const inp = document.createElement('input');
    inp.type = 'range';
    inp.min = String(min);
    inp.max = String(max);
    inp.step = String(step);
    inp.value = String(val);
    inp.style.cssText = 'width:100%;accent-color:#54d2ff;height:14px';
    inp.addEventListener('input', () => {
      const n = Number(inp.value);
      vEl.textContent = n.toFixed(step < 1 ? 2 : 0);
      onChange(n);
    });
    wrap.append(head, inp);
    this.root.appendChild(wrap);
  }

  private makeBtn(text: string, onClick: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.textContent = text;
    b.style.cssText = 'flex:1;padding:5px 6px;border-radius:7px;border:1px solid rgba(255,255,255,0.18);background:rgba(255,255,255,0.08);color:#eef6ff;font-size:10.5px;font-weight:600;cursor:pointer';
    b.addEventListener('click', onClick);
    return b;
  }

  dispose(): void {
    if (typeof window !== 'undefined') window.removeEventListener('keydown', this.onKeyDown);
    this.root.remove();
  }
}
