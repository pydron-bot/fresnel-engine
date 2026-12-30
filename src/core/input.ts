/**
 * Unified Input Manager merging Keyboard, Mouse drag/wheel, and Gamepad API into clean
 * frame-polled action axes and edge-triggered presses (`justPressed`).
 *
 * Keys are tracked by PHYSICAL key (`KeyboardEvent.code`), so WASD works on AZERTY/Dvorak and a key
 * released while Shift is held (`1` → `!`) is still released. `isDown` / `consumeEdge` accept either a
 * code (`'KeyW'`, `'Space'`, `'ShiftLeft'`, `'Digit1'`) or a legacy key name (`'w'`, `' '`, `'shift'`,
 * `'1'`, `'arrowup'`), which is mapped onto the matching physical code(s) of a US layout.
 */
import { stopQuickTapZoom } from '../input/gestures';

export interface InputSnapshot {
  /** Left/Right movement or steering in [-1, 1]. */
  moveX: number;
  /** Forward/Backward throttle or walk in [-1, 1]. */
  moveY: number;
  /** Camera yaw delta accumulated since last poll (radians). */
  lookX: number;
  /** Camera pitch delta accumulated since last poll (radians). */
  lookY: number;
  /** Zoom wheel delta since last poll. */
  zoomDelta: number;
  jump: boolean;
  boost: boolean;
  handbrake: boolean;
  /** True while holding Aim-Down-Sights (Right Mouse Button or Q). */
  ads: boolean;
  interactPressed: boolean;
  ragdollPressed: boolean;
  gustPressed: boolean;
  /** Edge-triggered camera perspective toggle (`V` key). */
  cameraTogglePressed: boolean;
}

export class InputManager {
  /** Physical key codes currently held (`KeyboardEvent.code`). */
  private readonly keys = new Set<string>();
  /** One-shot press queue (codes), cleared by `consumeEdge` / focus loss. */
  private readonly edge = new Set<string>();
  private lookX = 0;
  private lookY = 0;
  private zoomDelta = 0;
  private dragging = false;
  private dragPointerId: number | null = null;
  private rightMouseDown = false;
  private targetEl: HTMLElement | null = null;
  private lastX = 0;
  private lastY = 0;
  private readonly cleanups: (() => void)[] = [];

  /** Gamepad right-stick look speed at full deflection (rad/s). */
  gamepadLookSpeedX = 2.7;
  gamepadLookSpeedY = 2.1;
  /** Radial stick deadzone (fraction of full deflection). */
  gamepadDeadzone = 0.14;

  get isPointerLocked(): boolean {
    return typeof document !== 'undefined' && this.targetEl !== null && document.pointerLockElement === this.targetEl;
  }

  requestPointerLock(): void {
    if (this.targetEl && typeof this.targetEl.requestPointerLock === 'function') {
      try {
        this.targetEl.requestPointerLock();
      } catch {
        // Ignore browser rejections when not triggered by a direct user gesture
      }
    }
  }

  exitPointerLock(): void {
    if (typeof document !== 'undefined' && document.pointerLockElement && typeof document.exitPointerLock === 'function') {
      try {
        document.exitPointerLock();
      } catch {
        // ignore
      }
    }
  }

  /** Feed a key-down (physical `code`). Exposed for tests / synthetic input. */
  handleKeyDown(code: string): void {
    if (!code) return;
    if (!this.keys.has(code)) this.edge.add(code);
    this.keys.add(code);
  }

  /** Feed a key-up (physical `code`). */
  handleKeyUp(code: string): void {
    this.keys.delete(code);
  }

  /** Apply a pointer event's `buttons` bitmask (works for chorded presses/releases that fire no pointerdown/up). */
  handlePointerButtons(buttons: number, pointerId: number | null = null): void {
    this.rightMouseDown = (buttons & 2) !== 0;
    if (this.dragging && (buttons & 1) === 0 && (pointerId === null || pointerId === this.dragPointerId)) {
      this.endDrag();
    }
  }

  /** Drop every held key, queued press, button and drag (window blur / tab hidden / pointer cancel). */
  releaseAll(): void {
    this.keys.clear();
    this.edge.clear();
    this.endDrag();
    this.rightMouseDown = false;
    this.lookX = 0;
    this.lookY = 0;
    this.zoomDelta = 0;
  }

  private endDrag(): void {
    this.dragging = false;
    this.dragPointerId = null;
  }

  attach(target: HTMLElement): void {
    stopQuickTapZoom(target?.ownerDocument);
    this.targetEl = target;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      const code = e.code || legacyCodeFromKey(e.key);
      this.handleKeyDown(code);
      if (code === 'Space' || code.startsWith('Arrow')) e.preventDefault();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      this.handleKeyUp(e.code || legacyCodeFromKey(e.key));
    };
    const onBlur = () => this.releaseAll();
    const onVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') this.releaseAll();
    };
    const onPointerDown = (e: PointerEvent) => {
      this.handlePointerButtons(e.buttons);
      if (e.button !== 0 || this.dragging) return;
      this.dragging = true;
      this.dragPointerId = e.pointerId;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    };
    const onPointerMove = (e: PointerEvent) => {
      // Chorded button changes arrive as pointermove (no pointerdown/up) — always resync from `buttons`
      if (e.pointerType === 'mouse') this.handlePointerButtons(e.buttons, e.pointerId);
      if (this.isPointerLocked) {
        this.lookX -= e.movementX * 0.0024;
        this.lookY -= e.movementY * 0.0022;
        return;
      }
      if (!this.dragging || e.pointerId !== this.dragPointerId) return;
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.lookX -= dx * 0.0055;
      this.lookY -= dy * 0.0045;
    };
    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') this.handlePointerButtons(e.buttons, e.pointerId);
      else if (e.button === 2) this.rightMouseDown = false;
      if (e.pointerId === this.dragPointerId) this.endDrag();
    };
    const onPointerCancel = (e: PointerEvent) => {
      if (e.pointerId === this.dragPointerId) this.endDrag();
      if (e.pointerType === 'mouse') this.rightMouseDown = false;
    };
    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };
    const onWheel = (e: WheelEvent) => {
      this.zoomDelta += Math.sign(e.deltaY) * 0.85;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);
    target.addEventListener('pointerdown', onPointerDown);
    target.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    target.addEventListener('lostpointercapture', onPointerCancel);
    target.addEventListener('wheel', onWheel, { passive: true });

    this.cleanups.push(
      () => window.removeEventListener('keydown', onKeyDown),
      () => window.removeEventListener('keyup', onKeyUp),
      () => window.removeEventListener('blur', onBlur),
      () => {
        if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
      },
      () => target.removeEventListener('pointerdown', onPointerDown),
      () => target.removeEventListener('contextmenu', onContextMenu),
      () => window.removeEventListener('pointermove', onPointerMove),
      () => window.removeEventListener('pointerup', onPointerUp),
      () => window.removeEventListener('pointercancel', onPointerCancel),
      () => target.removeEventListener('lostpointercapture', onPointerCancel),
      () => target.removeEventListener('wheel', onWheel),
    );
  }

  /** True while the physical key is held. Accepts a `code` (`'KeyW'`) or legacy key name (`'w'`, `' '`, `'shift'`). */
  isDown(key: string): boolean {
    const codes = codesFor(key);
    for (let i = 0; i < codes.length; i++) if (this.keys.has(codes[i])) return true;
    return false;
  }

  /** Consume a queued one-shot press of `key` (code or legacy key name). */
  consumeEdge(key: string): boolean {
    const codes = codesFor(key);
    let hit = false;
    for (let i = 0; i < codes.length; i++) {
      if (this.edge.delete(codes[i])) hit = true;
    }
    return hit;
  }

  /**
   * Poll combined keyboard + mouse + gamepad state and reset per-frame deltas.
   * `dt` (seconds since the previous poll) scales gamepad stick look so turn speed is frame-rate independent.
   */
  poll(dt = 1 / 60): InputSnapshot {
    const pollDt = Math.min(Math.max(dt, 0), 0.1);
    let moveX = (this.isDown('KeyD') || this.isDown('ArrowRight') ? 1 : 0) - (this.isDown('KeyA') || this.isDown('ArrowLeft') ? 1 : 0);
    let moveY = (this.isDown('KeyW') || this.isDown('ArrowUp') ? 1 : 0) - (this.isDown('KeyS') || this.isDown('ArrowDown') ? 1 : 0);
    let jump = this.isDown('Space');
    let boost = this.isDown('shift');
    let handbrake = this.isDown('Space');
    let lx = this.lookX;
    let ly = this.lookY;

    // Poll standard Gamepad API if connected
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
    for (const gp of pads) {
      if (!gp) continue;
      const left = radialDeadzone(gp.axes[0] ?? 0, gp.axes[1] ?? 0, this.gamepadDeadzone, STICK_SCRATCH);
      moveX = Math.max(-1, Math.min(1, moveX + left.x));
      const trigAccel = (gp.buttons[7]?.value ?? 0) - (gp.buttons[6]?.value ?? 0);
      moveY = Math.max(-1, Math.min(1, moveY - left.y + trigAccel));
      const right = radialDeadzone(gp.axes[2] ?? 0, gp.axes[3] ?? 0, this.gamepadDeadzone, STICK_SCRATCH);
      lx -= right.x * this.gamepadLookSpeedX * pollDt;
      ly -= right.y * this.gamepadLookSpeedY * pollDt;
      if (gp.buttons[0]?.pressed) jump = true;
      if (gp.buttons[1]?.pressed) handbrake = true;
      if (gp.buttons[2]?.pressed) boost = true;
      break;
    }

    const snap: InputSnapshot = {
      moveX,
      moveY,
      lookX: lx,
      lookY: ly,
      zoomDelta: this.zoomDelta,
      jump,
      boost,
      handbrake,
      ads: this.rightMouseDown || this.isDown('KeyQ'),
      interactPressed: this.consumeEdge('KeyE'),
      ragdollPressed: this.consumeEdge('KeyF'),
      gustPressed: this.consumeEdge('KeyG'),
      cameraTogglePressed: this.consumeEdge('KeyV'),
    };
    this.lookX = 0;
    this.lookY = 0;
    this.zoomDelta = 0;
    return snap;
  }

  dispose(): void {
    for (const fn of this.cleanups) fn();
    this.cleanups.length = 0;
    this.keys.clear();
    this.edge.clear();
  }
}

const STICK_SCRATCH = { x: 0, y: 0 };

/**
 * Radial (circular) stick deadzone with rescale: magnitudes below `dz` read 0, and the remaining range is
 * remapped to `0..1` so there is no jump at the deadzone edge and diagonals are not clipped per-axis.
 */
export function radialDeadzone(x: number, y: number, dz: number, out = { x: 0, y: 0 }): { x: number; y: number } {
  const mag = Math.hypot(x, y);
  if (mag <= dz || mag < 1e-6) {
    out.x = 0;
    out.y = 0;
    return out;
  }
  const scaled = (Math.min(1, mag) - dz) / (1 - dz);
  out.x = (x / mag) * scaled;
  out.y = (y / mag) * scaled;
  return out;
}

const NAMED_KEY_CODES: Record<string, readonly string[]> = {
  ' ': ['Space'],
  space: ['Space'],
  spacebar: ['Space'],
  shift: ['ShiftLeft', 'ShiftRight'],
  control: ['ControlLeft', 'ControlRight'],
  ctrl: ['ControlLeft', 'ControlRight'],
  alt: ['AltLeft', 'AltRight'],
  meta: ['MetaLeft', 'MetaRight'],
  enter: ['Enter', 'NumpadEnter'],
  escape: ['Escape'],
  esc: ['Escape'],
  tab: ['Tab'],
  backspace: ['Backspace'],
  arrowup: ['ArrowUp'],
  arrowdown: ['ArrowDown'],
  arrowleft: ['ArrowLeft'],
  arrowright: ['ArrowRight'],
  '-': ['Minus', 'NumpadSubtract'],
  '=': ['Equal'],
  '+': ['Equal', 'NumpadAdd'],
  ',': ['Comma'],
  '.': ['Period'],
  '/': ['Slash'],
  ';': ['Semicolon'],
  "'": ['Quote'],
  '[': ['BracketLeft'],
  ']': ['BracketRight'],
  '\\': ['Backslash'],
  '`': ['Backquote'],
};

const codeCache = new Map<string, readonly string[]>();

/** Resolve a query (`'KeyW'`, `'w'`, `' '`, `'shift'`, `'1'`, `'ArrowUp'`) to the physical codes it means. */
function codesFor(key: string): readonly string[] {
  let codes = codeCache.get(key);
  if (codes) return codes;
  const lower = key.toLowerCase();
  if (NAMED_KEY_CODES[lower]) codes = NAMED_KEY_CODES[lower];
  else if (/^[a-z]$/.test(lower)) codes = [`Key${lower.toUpperCase()}`];
  else if (/^[0-9]$/.test(lower)) codes = [`Digit${lower}`, `Numpad${lower}`];
  else if (/^key[a-z]$/.test(lower)) codes = [`Key${lower.slice(3).toUpperCase()}`];
  else if (/^digit[0-9]$/.test(lower)) codes = [`Digit${lower.slice(5)}`];
  else codes = [key];
  codeCache.set(key, codes);
  return codes;
}

/** Fallback for synthetic events without `code`: map a US-layout `key` to its physical code. */
function legacyCodeFromKey(key: string): string {
  return codesFor(key)[0] ?? key;
}
