/**
 * Curbside Observe & Sandbox Mode (`examples/curbside-city/observeSandbox.ts`):
 *
 * Full free-fly observer camera (WASD + Q/E elevation + Shift boost + mouse-drag & touch-drag orbit
 * + wheel/pinch dolly) paired with a sleek collapsible live parameter & scenario drawer.
 * Designed for both desktop and phone screens so players/devs can fly around, tweak time/weather/
 * wanted/sim speed, jump to landmarks, and launch live city scenarios on demand.
 */
import * as THREE from 'three/webgpu';
import { delegateTaps } from '../../src/index';
import type { CurbsideWeatherMode } from './curbsidePhase6';

export interface ObserveCamState {
  x: number;
  y: number;
  z: number;
  yaw: number;   // rad: camera faces (-sin yaw, cos pitch * ..., -cos yaw)
  pitch: number; // rad: +up / -down, clamped to ±1.42
  speed: number; // m/s base fly speed
}

export interface ObserveMoveInput {
  fwd: number;   // -1..1
  right: number; // -1..1
  up: number;    // -1..1
  boost: boolean;
}

export function clampObservePitch(p: number): number {
  return Math.max(-1.42, Math.min(1.42, p));
}

/** Pure helper: advance free-fly camera state in its facing frame (`y >= minY`). */
export function stepObserveCam(
  s: ObserveCamState,
  input: ObserveMoveInput,
  dt: number,
  minY = 1.8,
): void {
  const safeDt = Math.min(0.05, Math.max(0, dt));
  const spd = s.speed * (input.boost ? 2.6 : 1.0);
  const sinY = Math.sin(s.yaw);
  const cosY = Math.cos(s.yaw);
  const cosP = Math.cos(s.pitch);
  const sinP = Math.sin(s.pitch);
  // Looking direction: (-sinY * cosP, sinP, -cosY * cosP); Right vector: (cosY, 0, -sinY)
  const fx = -sinY * cosP;
  const fy = sinP;
  const fz = -cosY * cosP;
  const rx = cosY;
  const rz = -sinY;
  s.x += (fx * input.fwd + rx * input.right) * spd * safeDt;
  s.y += (fy * input.fwd + input.up) * spd * safeDt;
  s.z += (fz * input.fwd + rz * input.right) * spd * safeDt;
  if (s.y < minY) s.y = minY;
}

/** Pure helper: apply look delta (`dx` right-drag turns right, `dy` down-drag looks down). */
export function rotateObserveCam(s: ObserveCamState, dxPx: number, dyPx: number, sens = 0.0045): void {
  s.yaw -= dxPx * sens;
  s.pitch = clampObservePitch(s.pitch - dyPx * sens);
}

/** Pure helper: push camera forward/back along look vector (wheel / pinch dolly). */
export function dollyObserveCam(s: ObserveCamState, delta: number, minY = 1.8): void {
  const sinY = Math.sin(s.yaw);
  const cosY = Math.cos(s.yaw);
  const cosP = Math.cos(s.pitch);
  const sinP = Math.sin(s.pitch);
  s.x += -sinY * cosP * delta;
  s.y = Math.max(minY, s.y + sinP * delta);
  s.z += -cosY * cosP * delta;
}

export interface ObserveSandboxCallbacks {
  getHour(): number;
  setHour(h: number): void;
  getDayCycle(): boolean;
  setDayCycle(on: boolean): void;
  setWeather(mode: CurbsideWeatherMode): void;
  setWanted(stars: number): void;
  getHudVisible(): boolean;
  setHudVisible(on: boolean): void;
  teleportTargets(): { label: string; x: number; y: number; z: number }[];
  onScenario(id: 'blast' | 'chase' | 'firefight' | 'fireworks' | 'rainyDusk' | 'race', aim: { x: number; y: number; z: number; fx: number; fz: number }): void;
  /** Street events that can be started here and now (`events/`). */
  events(): { id: string; title: string }[];
  onEvent(id: string): void;
  onExit(): void;
}

const STYLE_CSS = `
.obs-sandbox { position: fixed; top: calc(env(safe-area-inset-top, 0px) + 12px); right: calc(env(safe-area-inset-right, 0px) + 12px); z-index: 45; font-family: system-ui, -apple-system, sans-serif; color: #eef4fc; pointer-events: auto; }
.obs-bar { display: flex; gap: 6px; justify-content: flex-end; align-items: center; }
.obs-pill { border: 1px solid rgba(255,255,255,0.2); background: rgba(12,18,28,0.82); color: #eef4fc; backdrop-filter: blur(12px); border-radius: 999px; padding: 7px 13px; font-size: 12px; font-weight: 700; cursor: pointer; touch-action: manipulation; }
.obs-pill.primary { background: rgba(0,180,220,0.88); color: #04121b; border-color: rgba(130,240,255,0.7); }
.obs-pill.exit { background: rgba(215,52,70,0.86); border-color: rgba(255,140,150,0.55); }
.obs-drawer { margin-top: 8px; width: min(296px, calc(100vw - 24px)); max-height: calc(100vh - 90px); overflow-y: auto; background: rgba(10,16,26,0.88); border: 1px solid rgba(255,255,255,0.16); border-radius: 14px; padding: 12px; backdrop-filter: blur(16px); box-shadow: 0 12px 36px rgba(0,0,0,0.45); display: flex; flex-direction: column; gap: 10px; touch-action: pan-y; }
.obs-drawer[hidden] { display: none; }
.obs-sec { font-size: 10px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; color: rgba(200,220,245,0.7); margin-bottom: 4px; }
.obs-row { display: flex; flex-wrap: wrap; gap: 5px; }
.obs-chip { flex: 1 1 auto; min-width: 44px; padding: 6px 8px; font-size: 11px; font-weight: 650; border-radius: 8px; border: 1px solid rgba(255,255,255,0.16); background: rgba(255,255,255,0.08); color: #eef4fc; cursor: pointer; touch-action: manipulation; }
.obs-chip.on { background: rgba(56,220,255,0.28); border-color: rgba(56,220,255,0.85); color: #fff; }
.obs-slider { display: flex; align-items: center; gap: 8px; font-size: 11px; }
.obs-slider input { flex: 1; accent-color: #38dcff; }
.obs-hint { font-size: 10px; color: rgba(200,220,245,0.62); line-height: 1.35; }
.obs-elev { position: fixed; right: calc(env(safe-area-inset-right, 0px) + 14px); bottom: calc(env(safe-area-inset-bottom, 0px) + 20px); z-index: 44; display: none; flex-direction: column; gap: 8px; }
body[data-device="touch"] .obs-elev.on { display: flex; }
.obs-elev button { width: 48px; height: 48px; border-radius: 50%; border: 1px solid rgba(255,255,255,0.25); background: rgba(12,18,28,0.78); color: #fff; font-size: 18px; touch-action: none; }
`;

export class ObserveSandbox {
  readonly cam: ObserveCamState = { x: 0, y: 18, z: 40, yaw: 0, pitch: -0.25, speed: 38 };
  simScale = 1.0;
  private active = false;
  private open = true;
  private readonly root: HTMLDivElement;
  private readonly drawer: HTMLDivElement;
  private readonly elevEl: HTMLDivElement;
  private readonly styleEl: HTMLStyleElement;
  private readonly keys = new Set<string>();
  private readonly hourVal: HTMLSpanElement;
  private readonly hourInput: HTMLInputElement;
  private readonly speedVal: HTMLSpanElement;
  private readonly tpWrap: HTMLDivElement;
  private dragging = false;
  private lastX = 0;
  private lastY = 0;
  private touchUp = 0;
  private pinchDist = 0;
  private readonly touchIds = new Map<number, { x: number; y: number }>();
  private readonly cleanups: (() => void)[] = [];
  private readonly cb: ObserveSandboxCallbacks;

  constructor(cb: ObserveSandboxCallbacks) {
    this.cb = cb;
    this.styleEl = document.createElement('style');
    this.styleEl.textContent = STYLE_CSS;
    document.head.appendChild(this.styleEl);

    this.root = document.createElement('div');
    this.root.className = 'obs-sandbox';
    this.root.style.display = 'none';

    const bar = document.createElement('div');
    bar.className = 'obs-bar';
    const toggleBtn = document.createElement('button');
    toggleBtn.className = 'obs-pill primary';
    toggleBtn.textContent = 'Sandbox';
    toggleBtn.onclick = () => {
      this.open = !this.open;
      this.drawer.hidden = !this.open;
    };
    const hudBtn = document.createElement('button');
    hudBtn.className = 'obs-pill';
    hudBtn.textContent = 'Hide HUD';
    hudBtn.onclick = () => {
      const next = !this.cb.getHudVisible();
      this.cb.setHudVisible(next);
      hudBtn.textContent = next ? 'Hide HUD' : 'Show HUD';
    };
    const exitBtn = document.createElement('button');
    exitBtn.className = 'obs-pill exit';
    exitBtn.textContent = 'Exit';
    exitBtn.onclick = () => this.cb.onExit();
    bar.append(toggleBtn, hudBtn, exitBtn);

    this.drawer = document.createElement('div');
    this.drawer.className = 'obs-drawer';

    // Time of day
    const timeSec = this.mkSection('Time of Day');
    const hourRow = document.createElement('div');
    hourRow.className = 'obs-slider';
    this.hourInput = document.createElement('input');
    this.hourInput.type = 'range';
    this.hourInput.min = '0';
    this.hourInput.max = '24';
    this.hourInput.step = '0.1';
    this.hourVal = document.createElement('span');
    this.hourVal.style.minWidth = '38px';
    this.hourInput.oninput = () => {
      const h = parseFloat(this.hourInput.value);
      this.cb.setHour(h);
      this.syncHourLabel(h);
    };
    const cycleBtn = document.createElement('button');
    cycleBtn.className = 'obs-chip';
    cycleBtn.textContent = 'Cycle';
    cycleBtn.style.flex = '0 0 auto';
    cycleBtn.onclick = () => {
      const next = !this.cb.getDayCycle();
      this.cb.setDayCycle(next);
      cycleBtn.classList.toggle('on', next);
    };
    hourRow.append(this.hourInput, this.hourVal, cycleBtn);
    timeSec.append(hourRow);

    // Weather
    const wxSec = this.mkSection('Weather');
    const wxRow = document.createElement('div');
    wxRow.className = 'obs-row';
    const wxModes: { id: CurbsideWeatherMode; label: string }[] = [
      { id: 'auto', label: 'Auto' },
      { id: 'clear', label: 'Clear' },
      { id: 'rain', label: 'Rain' },
      { id: 'storm', label: 'Storm' },
      { id: 'snow', label: 'Snow' },
    ];
    for (const wm of wxModes) {
      const b = document.createElement('button');
      b.className = 'obs-chip';
      b.textContent = wm.label;
      b.onclick = () => this.cb.setWeather(wm.id);
      wxRow.append(b);
    }
    wxSec.append(wxRow);

    // Wanted
    const wantSec = this.mkSection('Wanted Level');
    const wantRow = document.createElement('div');
    wantRow.className = 'obs-row';
    for (let st = 0; st <= 5; st++) {
      const b = document.createElement('button');
      b.className = 'obs-chip';
      b.textContent = st === 0 ? '0' : `${st}★`;
      b.onclick = () => this.cb.setWanted(st);
      wantRow.append(b);
    }
    wantSec.append(wantRow);

    // Sim speed
    const simSec = this.mkSection('Simulation Speed');
    const simRow = document.createElement('div');
    simRow.className = 'obs-row';
    const scales = [
      { label: 'Pause', v: 0 },
      { label: '0.25×', v: 0.25 },
      { label: '0.5×', v: 0.5 },
      { label: '1×', v: 1 },
      { label: '2×', v: 2 },
    ];
    const scaleBtns: HTMLButtonElement[] = [];
    for (const sc of scales) {
      const b = document.createElement('button');
      b.className = `obs-chip${sc.v === 1 ? ' on' : ''}`;
      b.textContent = sc.label;
      b.onclick = () => {
        this.simScale = sc.v;
        scaleBtns.forEach((x) => x.classList.remove('on'));
        b.classList.add('on');
      };
      scaleBtns.push(b);
      simRow.append(b);
    }
    simSec.append(simRow);

    // Camera speed
    const camSec = this.mkSection('Camera Speed');
    const spdRow = document.createElement('div');
    spdRow.className = 'obs-slider';
    const spdInput = document.createElement('input');
    spdInput.type = 'range';
    spdInput.min = '10';
    spdInput.max = '120';
    spdInput.step = '2';
    spdInput.value = String(this.cam.speed);
    this.speedVal = document.createElement('span');
    this.speedVal.textContent = `${this.cam.speed} m/s`;
    this.speedVal.style.minWidth = '48px';
    spdInput.oninput = () => {
      this.cam.speed = parseFloat(spdInput.value);
      this.speedVal.textContent = `${this.cam.speed} m/s`;
    };
    spdRow.append(spdInput, this.speedVal);
    camSec.append(spdRow);

    // Teleports
    const tpSec = this.mkSection('Teleport Camera');
    this.tpWrap = document.createElement('div');
    this.tpWrap.className = 'obs-row';
    tpSec.append(this.tpWrap);

    // Scenarios
    const scSec = this.mkSection('Launch Scenarios');
    const scRow = document.createElement('div');
    scRow.className = 'obs-row';
    const scenarios: { id: 'blast' | 'chase' | 'firefight' | 'fireworks' | 'rainyDusk' | 'race'; label: string }[] = [
      { id: 'blast', label: '💥 Blast' },
      { id: 'chase', label: '🚨 Chase' },
      { id: 'firefight', label: '🔫 Firefight' },
      { id: 'fireworks', label: '🎆 Fireworks' },
      { id: 'rainyDusk', label: '🌧 Rainy Dusk' },
      { id: 'race', label: '🏁 Race' },
    ];
    for (const sc of scenarios) {
      const b = document.createElement('button');
      b.className = 'obs-chip';
      b.textContent = sc.label;
      b.onclick = () => this.cb.onScenario(sc.id, this.aimPoint(22));
      scRow.append(b);
    }
    scSec.append(scRow);

    // Street events
    const evSec = this.mkSection('Street Events');
    const evRow = document.createElement('div');
    evRow.className = 'obs-row';
    for (const ev of this.cb.events()) {
      const b = document.createElement('button');
      b.className = 'obs-chip';
      b.dataset.event = ev.id;
      b.textContent = ev.title;
      b.onclick = () => this.cb.onEvent(ev.id);
      evRow.append(b);
    }
    evSec.append(evRow);

    const hint = document.createElement('div');
    hint.className = 'obs-hint';
    hint.textContent = 'WASD move · Q/E down/up · Shift boost · Drag to orbit · Wheel/pinch zoom · On touch, left stick flies and ▲/▼ adjusts altitude.';

    this.drawer.append(timeSec, wxSec, wantSec, simSec, camSec, tpSec, scSec, evSec, hint);
    this.root.append(bar, this.drawer);
    document.body.appendChild(this.root);

    // Touch elevation buttons
    this.elevEl = document.createElement('div');
    this.elevEl.className = 'obs-elev';
    const upBtn = document.createElement('button');
    upBtn.textContent = '▲';
    const dnBtn = document.createElement('button');
    dnBtn.textContent = '▼';
    upBtn.addEventListener('pointerdown', (e) => { e.stopPropagation(); this.touchUp = 1; });
    dnBtn.addEventListener('pointerdown', (e) => { e.stopPropagation(); this.touchUp = -1; });
    const clrUp = () => { this.touchUp = 0; };
    upBtn.addEventListener('pointerup', clrUp);
    upBtn.addEventListener('pointercancel', clrUp);
    dnBtn.addEventListener('pointerup', clrUp);
    dnBtn.addEventListener('pointercancel', clrUp);
    this.elevEl.append(upBtn, dnBtn);
    document.body.appendChild(this.elevEl);
    // The drawer answers while the other thumb flies.
    this.cleanups.push(delegateTaps(this.root));

    this.attachListeners();
  }

  private mkSection(title: string): HTMLDivElement {
    const wrap = document.createElement('div');
    const lbl = document.createElement('div');
    lbl.className = 'obs-sec';
    lbl.textContent = title;
    wrap.append(lbl);
    return wrap;
  }

  private syncHourLabel(h: number): void {
    const hh = Math.floor(h) % 24;
    const mm = Math.floor((h - Math.floor(h)) * 60);
    this.hourVal.textContent = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }

  private aimPoint(dist: number): { x: number; y: number; z: number; fx: number; fz: number } {
    const fx = -Math.sin(this.cam.yaw);
    const fz = -Math.cos(this.cam.yaw);
    return { x: this.cam.x + fx * dist, y: Math.max(0, this.cam.y - 4), z: this.cam.z + fz * dist, fx, fz };
  }

  private attachListeners(): void {
    const on = <K extends keyof WindowEventMap>(type: K, h: (e: WindowEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      window.addEventListener(type, h, opts);
      this.cleanups.push(() => window.removeEventListener(type, h, opts));
    };
    on('keydown', (e) => {
      if (!this.active) return;
      this.keys.add(e.code);
    });
    on('keyup', (e) => this.keys.delete(e.code));
    on('blur', () => { this.keys.clear(); this.dragging = false; this.touchIds.clear(); this.touchUp = 0; });
    on('pointerdown', (e) => {
      if (!this.active) return;
      const t = e.target as Element | null;
      if (t && (this.root.contains(t) || this.elevEl.contains(t))) return;
      if (e.pointerType === 'mouse') {
        this.dragging = true;
        this.lastX = e.clientX;
        this.lastY = e.clientY;
      } else {
        this.touchIds.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (this.touchIds.size === 2) {
          const pts = [...this.touchIds.values()];
          this.pinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        }
      }
    });
    on('pointermove', (e) => {
      if (!this.active) return;
      if (e.pointerType === 'mouse' && this.dragging) {
        rotateObserveCam(this.cam, e.clientX - this.lastX, e.clientY - this.lastY);
        this.lastX = e.clientX;
        this.lastY = e.clientY;
      } else if (e.pointerType === 'touch' && this.touchIds.has(e.pointerId)) {
        const prev = this.touchIds.get(e.pointerId)!;
        if (this.touchIds.size === 1) {
          // Only orbit with drags starting outside the far-left touch stick region
          if (e.clientX > window.innerWidth * 0.32) {
            rotateObserveCam(this.cam, e.clientX - prev.x, e.clientY - prev.y, 0.0055);
          }
          prev.x = e.clientX;
          prev.y = e.clientY;
        } else if (this.touchIds.size === 2) {
          prev.x = e.clientX;
          prev.y = e.clientY;
          const pts = [...this.touchIds.values()];
          const d = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
          if (this.pinchDist > 1) dollyObserveCam(this.cam, (d - this.pinchDist) * 0.14);
          this.pinchDist = d;
        }
      }
    });
    const up = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') this.dragging = false;
      this.touchIds.delete(e.pointerId);
      if (this.touchIds.size < 2) this.pinchDist = 0;
    };
    on('pointerup', up);
    on('pointercancel', up);
    on('wheel', (e) => {
      if (!this.active) return;
      const t = e.target as Element | null;
      if (t && this.root.contains(t)) return;
      dollyObserveCam(this.cam, -e.deltaY * 0.08);
    }, { passive: true });
  }

  enter(camera: THREE.Camera): void {
    this.active = true;
    this.cam.x = camera.position.x;
    this.cam.y = Math.max(4, camera.position.y);
    this.cam.z = camera.position.z;
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    this.cam.yaw = Math.atan2(-dir.x, -dir.z);
    this.cam.pitch = clampObservePitch(Math.asin(Math.max(-1, Math.min(1, dir.y))));

    const h = this.cb.getHour();
    this.hourInput.value = String(h);
    this.syncHourLabel(h);

    // Refresh landmark teleport chips
    this.tpWrap.replaceChildren();
    for (const tp of this.cb.teleportTargets()) {
      const b = document.createElement('button');
      b.className = 'obs-chip';
      b.textContent = tp.label;
      b.onclick = () => {
        this.cam.x = tp.x;
        this.cam.y = tp.y;
        this.cam.z = tp.z;
      };
      this.tpWrap.append(b);
    }

    this.root.style.display = 'block';
    this.drawer.hidden = !this.open;
    this.elevEl.classList.add('on');
  }

  leave(): void {
    this.active = false;
    this.simScale = 1.0;
    this.keys.clear();
    this.dragging = false;
    this.touchIds.clear();
    this.touchUp = 0;
    this.root.style.display = 'none';
    this.elevEl.classList.remove('on');
  }

  update(camera: THREE.Camera, dt: number, touchMoveX: number, touchMoveY: number): void {
    if (!this.active) return;
    const kFwd = (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) - (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    const kRight = (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) - (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);
    const kUp = (this.keys.has('KeyE') || this.keys.has('Space') ? 1 : 0) - (this.keys.has('KeyQ') || this.keys.has('KeyC') ? 1 : 0);
    stepObserveCam(
      this.cam,
      {
        fwd: Math.max(-1, Math.min(1, kFwd + touchMoveY)),
        right: Math.max(-1, Math.min(1, kRight + touchMoveX)),
        up: Math.max(-1, Math.min(1, kUp + this.touchUp)),
        boost: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'),
      },
      dt,
    );
    camera.position.set(this.cam.x, this.cam.y, this.cam.z);
    camera.rotation.order = 'YXZ';
    camera.rotation.set(this.cam.pitch, this.cam.yaw, 0);
    camera.updateMatrixWorld();
  }

  dispose(): void {
    this.leave();
    for (const fn of this.cleanups) fn();
    this.cleanups.length = 0;
    this.root.remove();
    this.elevEl.remove();
    this.styleEl.remove();
  }
}
