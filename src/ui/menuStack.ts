/**
 * `src/ui/menuStack.ts` — Generic menu stack router, 2-tap confirm arming, portrait rotate
 * overlay, and 3-2-1 resume countdown (engine-generic counterpart to Curbside's `frontDoor.ts`,
 * `rotateOverlay.ts`, and `countdown.ts`).
 */
import { keyToNavCommand, type NavCommand, type Panel } from './menuNav';

export class MenuStack {
  private stack: Panel[] = [];

  get top(): Panel | null {
    return this.stack.length > 0 ? this.stack[this.stack.length - 1] : null;
  }

  get depth(): number {
    return this.stack.length;
  }

  get open(): boolean {
    return this.stack.length > 0;
  }

  push(panel: Panel): void {
    const idx = this.stack.indexOf(panel);
    if (idx >= 0) this.stack.splice(idx, 1);
    this.stack.push(panel);
  }

  pop(expected?: Panel): Panel | null {
    if (this.stack.length === 0) return null;
    if (expected && this.top !== expected) {
      const idx = this.stack.indexOf(expected);
      if (idx >= 0) return this.stack.splice(idx, 1)[0];
      return null;
    }
    return this.stack.pop() ?? null;
  }

  closeAll(): void {
    while (this.stack.length > 0) {
      const p = this.stack.pop()!;
      p.hide?.();
    }
  }

  /** Dispatch a navigation command to the top panel. Returns true if consumed. */
  handle(cmd: NavCommand): boolean {
    const top = this.top;
    if (!top) return false;
    if (cmd === 'back') {
      top.back();
      return true;
    }
    top.nav.handle(cmd);
    return true;
  }

  /** Bind `window` keydown events to this menu stack while `open` is true. Returns an unbind function. */
  bindKeyboard(target: Window | HTMLElement = window): () => void {
    const onKey = (ev: Event) => {
      const e = ev as KeyboardEvent;
      if (!this.open) return;
      const cmd = keyToNavCommand(e.code);
      if (!cmd) return;
      e.preventDefault();
      this.handle(cmd);
    };
    target.addEventListener('keydown', onKey);
    return () => target.removeEventListener('keydown', onKey);
  }

  /** Poll standard Gamepad D-pad / stick / A / B buttons (edge-triggered) and dispatch to this stack. */
  pollGamepad(prevState: { mask: number }, deadzone = 0.55): void {
    if (!this.open || typeof navigator === 'undefined' || !navigator.getGamepads) return;
    const pads = navigator.getGamepads();
    let mask = 0;
    for (const gp of pads) {
      if (!gp) continue;
      if (gp.buttons[12]?.pressed || (gp.axes[1] ?? 0) < -deadzone) mask |= 1;
      if (gp.buttons[13]?.pressed || (gp.axes[1] ?? 0) > deadzone) mask |= 2;
      if (gp.buttons[14]?.pressed || (gp.axes[0] ?? 0) < -deadzone) mask |= 4;
      if (gp.buttons[15]?.pressed || (gp.axes[0] ?? 0) > deadzone) mask |= 8;
      if (gp.buttons[0]?.pressed) mask |= 16;
      if (gp.buttons[1]?.pressed) mask |= 32;
    }
    const rising = mask & ~prevState.mask;
    prevState.mask = mask;
    if (rising & 1) this.handle('up');
    if (rising & 2) this.handle('down');
    if (rising & 4) this.handle('left');
    if (rising & 8) this.handle('right');
    if (rising & 16) this.handle('confirm');
    if (rising & 32) this.handle('back');
  }
}

/**
 * Two-tap destructive-action guard (e.g. RESTART / QUIT in pause menu).
 * First press arms the action for `windowMs` (default 3000 ms); a second press within the window confirms.
 */
export class ConfirmArm {
  private armedKey: string | null = null;
  private armedUntil = -Infinity;

  constructor(private readonly windowMs = 3000) {}

  get armed(): string | null {
    return this.armedKey;
  }

  isArmed(key: string, nowMs: number): boolean {
    if (this.armedKey !== key) return false;
    if (nowMs > this.armedUntil) {
      this.armedKey = null;
      return false;
    }
    return true;
  }

  /** Returns `true` on the confirming second tap, `false` on the initial arming tap. */
  press(key: string, nowMs: number): boolean {
    if (this.isArmed(key, nowMs)) {
      this.armedKey = null;
      this.armedUntil = -Infinity;
      return true;
    }
    this.armedKey = key;
    this.armedUntil = nowMs + this.windowMs;
    return false;
  }

  reset(): void {
    this.armedKey = null;
    this.armedUntil = -Infinity;
  }
}

/** Full-screen portrait-orientation blocker ("Rotate your device"). */
export class RotateOverlay {
  readonly root: HTMLElement;

  constructor(container: HTMLElement, message = 'Rotate your device to landscape') {
    this.root = document.createElement('div');
    this.root.className = 'ui-overlay ui-rotate-overlay';
    this.root.hidden = true;
    this.root.innerHTML = `<div class="ui-card" style="text-align:center;max-width:300px"><div style="font-size:28px;margin-bottom:8px">⟳</div><div style="font-weight:700;letter-spacing:0.06em;text-transform:uppercase">${message}</div></div>`;
    container.append(this.root);
  }

  setVisible(visible: boolean): void {
    this.root.hidden = !visible;
  }
}

/** Full-screen 3-2-1 resume countdown overlay. */
export class CountdownOverlay {
  readonly root: HTMLElement;
  private readonly numEl: HTMLElement;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(container: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'ui-overlay ui-countdown-overlay';
    this.root.hidden = true;
    this.numEl = document.createElement('div');
    this.numEl.className = 'ui-countdown-num';
    this.root.append(this.numEl);
    container.append(this.root);
  }

  start(from: number, onDone: () => void, onTick?: (n: number) => void, stepMs = 750): void {
    this.cancel();
    let n = from;
    this.root.hidden = false;
    this.numEl.textContent = String(n);
    onTick?.(n);
    this.timer = setInterval(() => {
      n--;
      if (n <= 0) {
        this.cancel();
        onDone();
      } else {
        this.numEl.textContent = String(n);
        onTick?.(n);
      }
    }, stepMs);
  }

  cancel(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.root.hidden = true;
  }
}
