/**
 * Reusable Virtual Analog Thumbstick & Action Buttons (`TouchControls`) for Fresnel Engine:
 *  - Multi-touch safe (tracks individual pointerId so left thumb steers while right thumb boosts/orbits)
 *  - Smooth 360° analog joystick (`moveX`, `moveY` in [-1, 1]) with deadzone
 *  - Configurable hold buttons (Boost, Drift/Jump) & tap buttons (Mode, Ragdoll, Gust, etc.)
 *  - Auto-shows on touch devices (`pointer: coarse`) and can be toggled on/off anytime on desktop too!
 */
export interface TouchActionDef {
  id: string;
  label: string;
  hold?: boolean; // true = stays true while pressed; false = fires one-shot callback / flag
  accent?: boolean;
  onPress?: () => void;
}

export interface TouchControlsState {
  moveX: number; // [-1, 1] left/right
  moveY: number; // [-1, 1] back/forward
  holds: Record<string, boolean>;
}

/** Pure joystick deflection math (clamped to unit circle with deadzone). */
export function computeStickAxes(
  dx: number,
  dy: number,
  maxRadius: number,
  deadzone = 0.08,
): { x: number; y: number; clampedDx: number; clampedDy: number } {
  const r = Math.max(1, maxRadius);
  const dist = Math.hypot(dx, dy);
  const clampedDist = Math.min(dist, r);
  const scale = dist > 1e-5 ? clampedDist / dist : 0;
  const cdx = dx * scale;
  const cdy = dy * scale;
  const norm = clampedDist / r;
  if (norm < deadzone) return { x: 0, y: 0, clampedDx: cdx, clampedDy: cdy };
  const remapped = (norm - deadzone) / (1 - deadzone);
  const ux = dist > 1e-5 ? dx / dist : 0;
  const uy = dist > 1e-5 ? dy / dist : 0;
  return {
    x: ux * remapped,
    y: -uy * remapped, // screen UP (-dy) -> forward (+1)
    clampedDx: cdx,
    clampedDy: cdy,
  };
}

let styleInjected = false;
function ensureStyles(): void {
  if (styleInjected || typeof document === 'undefined') return;
  styleInjected = true;
  const style = document.createElement('style');
  style.textContent = `
    .fe-touch-root {
      position: fixed; inset: 0; pointer-events: none; z-index: 12;
      display: none;
    }
    .fe-touch-root.visible { display: block; }
    .fe-stick-base {
      position: fixed;
      left: max(18px, env(safe-area-inset-left, 18px));
      bottom: max(22px, calc(env(safe-area-inset-bottom, 0px) + 18px));
      width: 118px; height: 118px; border-radius: 50%;
      background: radial-gradient(circle, rgba(16,24,38,0.42), rgba(10,15,24,0.72));
      border: 1.5px solid rgba(127,216,255,0.34);
      backdrop-filter: blur(8px);
      pointer-events: auto; touch-action: none;
      box-shadow: 0 8px 24px rgba(0,0,0,0.42);
    }
    .fe-stick-knob {
      position: absolute; left: 50%; top: 50%;
      width: 48px; height: 48px; margin: -24px 0 0 -24px;
      border-radius: 50%;
      background: radial-gradient(circle at 35% 30%, #7fd8ff, #2674d8);
      border: 1.5px solid rgba(255,255,255,0.55);
      box-shadow: 0 4px 14px rgba(38,116,216,0.5);
      will-change: transform;
    }
    .fe-actions-cluster {
      position: fixed;
      right: max(16px, env(safe-area-inset-right, 16px));
      bottom: max(22px, calc(env(safe-area-inset-bottom, 0px) + 18px));
      display: grid; grid-template-columns: repeat(2, 58px); gap: 10px;
      pointer-events: none;
    }
    .fe-act-btn {
      width: 58px; height: 58px; border-radius: 50%;
      background: rgba(12, 18, 30, 0.78); color: #eef4fc;
      border: 1.5px solid rgba(255,255,255,0.22);
      backdrop-filter: blur(8px);
      font-family: system-ui, -apple-system, sans-serif;
      font-size: 11px; font-weight: 700; letter-spacing: 0.2px;
      display: flex; align-items: center; justify-content: center; text-align: center;
      pointer-events: auto; touch-action: none; user-select: none; cursor: pointer;
      box-shadow: 0 6px 18px rgba(0,0,0,0.42);
      transition: transform 0.08s, background 0.1s;
    }
    .fe-act-btn.accent {
      border-color: rgba(56,232,255,0.55);
      background: rgba(24, 62, 118, 0.82);
    }
    .fe-act-btn.active {
      transform: scale(0.92);
      background: #2674d8;
      border-color: #93d5ff;
    }
  `;
  document.head.appendChild(style);
}

export class TouchControls {
  readonly root: HTMLDivElement;
  readonly state: TouchControlsState = { moveX: 0, moveY: 0, holds: {} };
  private _visible: boolean;

  private readonly stickBase: HTMLDivElement;
  private readonly stickKnob: HTMLDivElement;
  private readonly maxRadius = 38;
  private stickPointerId: number | null = null;
  private stickCenterX = 0;
  private stickCenterY = 0;

  constructor(actions: readonly TouchActionDef[] = [], opts: { autoShowOnTouch?: boolean; bottomOffsetPx?: number } = {}) {
    ensureStyles();
    const isCoarse = typeof window !== 'undefined' && (window.matchMedia?.('(pointer: coarse)').matches || navigator.maxTouchPoints > 0);
    this._visible = (opts.autoShowOnTouch ?? true) && isCoarse;

    this.root = document.createElement('div');
    this.root.className = `fe-touch-root${this._visible ? ' visible' : ''}`;

    // Virtual analog thumbstick
    this.stickBase = document.createElement('div');
    this.stickBase.className = 'fe-stick-base';
    this.stickKnob = document.createElement('div');
    this.stickKnob.className = 'fe-stick-knob';
    this.stickBase.appendChild(this.stickKnob);
    this.root.appendChild(this.stickBase);

    const onStickDown = (e: PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (this.stickPointerId !== null) return;
      this.stickPointerId = e.pointerId;
      this.stickBase.setPointerCapture?.(e.pointerId);
      const rect = this.stickBase.getBoundingClientRect();
      this.stickCenterX = rect.left + rect.width * 0.5;
      this.stickCenterY = rect.top + rect.height * 0.5;
      this.updateStick(e.clientX, e.clientY);
    };
    const onStickMove = (e: PointerEvent) => {
      if (e.pointerId !== this.stickPointerId) return;
      e.preventDefault();
      e.stopPropagation();
      this.updateStick(e.clientX, e.clientY);
    };
    const onStickUp = (e: PointerEvent) => {
      if (e.pointerId !== this.stickPointerId) return;
      this.stickPointerId = null;
      this.state.moveX = 0;
      this.state.moveY = 0;
      this.stickKnob.style.transform = 'translate3d(0px, 0px, 0px)';
    };
    this.stickBase.addEventListener('pointerdown', onStickDown);
    this.stickBase.addEventListener('pointermove', onStickMove);
    this.stickBase.addEventListener('pointerup', onStickUp);
    this.stickBase.addEventListener('pointercancel', onStickUp);

    // Right-side action buttons
    const cluster = document.createElement('div');
    cluster.className = 'fe-actions-cluster';
    if (opts.bottomOffsetPx) {
      cluster.style.bottom = `max(${opts.bottomOffsetPx}px, calc(env(safe-area-inset-bottom, 0px) + ${opts.bottomOffsetPx}px))`;
    }
    for (const act of actions) {
      if (act.hold) this.state.holds[act.id] = false;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `fe-act-btn${act.accent ? ' accent' : ''}`;
      btn.textContent = act.label;
      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        btn.classList.add('active');
        if (act.hold) this.state.holds[act.id] = true;
        act.onPress?.();
      });
      const release = (e: PointerEvent) => {
        e.stopPropagation();
        btn.classList.remove('active');
        if (act.hold) this.state.holds[act.id] = false;
      };
      btn.addEventListener('pointerup', release);
      btn.addEventListener('pointercancel', release);
      btn.addEventListener('pointerleave', release);
      cluster.appendChild(btn);
    }
    this.root.appendChild(cluster);
    document.body.appendChild(this.root);
  }

  private updateStick(clientX: number, clientY: number): void {
    const res = computeStickAxes(clientX - this.stickCenterX, clientY - this.stickCenterY, this.maxRadius);
    this.state.moveX = res.x;
    this.state.moveY = res.y;
    this.stickKnob.style.transform = `translate3d(${res.clampedDx.toFixed(1)}px, ${res.clampedDy.toFixed(1)}px, 0px)`;
  }

  get visible(): boolean {
    return this._visible;
  }

  setVisible(on: boolean): void {
    this._visible = on;
    this.root.classList.toggle('visible', on);
    if (!on) {
      this.state.moveX = 0;
      this.state.moveY = 0;
      for (const k of Object.keys(this.state.holds)) this.state.holds[k] = false;
      this.stickKnob.style.transform = 'translate3d(0px, 0px, 0px)';
    }
  }

  toggle(): boolean {
    this.setVisible(!this._visible);
    return this._visible;
  }

  dispose(): void {
    this.root.remove();
  }
}
