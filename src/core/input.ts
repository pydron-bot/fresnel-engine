/**
 * Unified Input Manager merging Keyboard, Mouse drag/wheel, and Gamepad API into clean
 * frame-polled action axes and edge-triggered presses (`justPressed`).
 */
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
  private readonly keys = new Set<string>();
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

  attach(target: HTMLElement): void {
    this.targetEl = target;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      const k = e.key.toLowerCase();
      if (!this.keys.has(k)) this.edge.add(k);
      this.keys.add(k);
      if (k === ' ' || k.startsWith('arrow')) e.preventDefault();
    };
    const onKeyUp = (e: KeyboardEvent) => { this.keys.delete(e.key.toLowerCase()); };
    const onBlur = () => {
      this.keys.clear();
      this.dragging = false;
      this.dragPointerId = null;
      this.rightMouseDown = false;
    };
    const onPointerDown = (e: PointerEvent) => {
      if (e.button === 2) {
        this.rightMouseDown = true;
        return;
      }
      if (e.button !== 0 || this.dragging) return;
      this.dragging = true;
      this.dragPointerId = e.pointerId;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    };
    const onPointerMove = (e: PointerEvent) => {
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
      if (e.button === 2) this.rightMouseDown = false;
      if (e.pointerId === this.dragPointerId) {
        this.dragging = false;
        this.dragPointerId = null;
      }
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
    target.addEventListener('pointerdown', onPointerDown);
    target.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    target.addEventListener('wheel', onWheel, { passive: true });

    this.cleanups.push(
      () => window.removeEventListener('keydown', onKeyDown),
      () => window.removeEventListener('keyup', onKeyUp),
      () => window.removeEventListener('blur', onBlur),
      () => target.removeEventListener('pointerdown', onPointerDown),
      () => target.removeEventListener('contextmenu', onContextMenu),
      () => window.removeEventListener('pointermove', onPointerMove),
      () => window.removeEventListener('pointerup', onPointerUp),
      () => target.removeEventListener('wheel', onWheel),
    );
  }

  isDown(key: string): boolean {
    return this.keys.has(key.toLowerCase());
  }

  consumeEdge(key: string): boolean {
    const k = key.toLowerCase();
    if (!this.edge.has(k)) return false;
    this.edge.delete(k);
    return true;
  }

  /** Poll combined keyboard + mouse + gamepad state and reset per-frame deltas. */
  poll(): InputSnapshot {
    let moveX = (this.isDown('d') || this.isDown('arrowright') ? 1 : 0) - (this.isDown('a') || this.isDown('arrowleft') ? 1 : 0);
    let moveY = (this.isDown('w') || this.isDown('arrowup') ? 1 : 0) - (this.isDown('s') || this.isDown('arrowdown') ? 1 : 0);
    let jump = this.isDown(' ');
    let boost = this.isDown('shift');
    let handbrake = this.isDown(' ');
    let lx = this.lookX;
    let ly = this.lookY;

    // Poll standard Gamepad API if connected
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
    for (const gp of pads) {
      if (!gp) continue;
      const dead = (v: number) => (Math.abs(v) > 0.14 ? v : 0);
      moveX = Math.max(-1, Math.min(1, moveX + dead(gp.axes[0] ?? 0)));
      const trigAccel = (gp.buttons[7]?.value ?? 0) - (gp.buttons[6]?.value ?? 0);
      moveY = Math.max(-1, Math.min(1, moveY - dead(gp.axes[1] ?? 0) + trigAccel));
      lx -= dead(gp.axes[2] ?? 0) * 0.045;
      ly -= dead(gp.axes[3] ?? 0) * 0.035;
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
      ads: this.rightMouseDown || this.isDown('q'),
      interactPressed: this.consumeEdge('e'),
      ragdollPressed: this.consumeEdge('f'),
      gustPressed: this.consumeEdge('g'),
      cameraTogglePressed: this.consumeEdge('v'),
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
