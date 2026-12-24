/**
 * What the player holds down, kept by the page: a key, a thumb on the stick, a mouse button. A session's controls
 * only know of presses since they were made, so when the next place takes over under a player at full throttle, its
 * controls are told what is already down ({@link HeldInput.press}) before their first frame.
 */
interface Pointer {
  id: number;
  type: string;
  primary: boolean;
  button: number;
  /** Where it went down, and where it is now. */
  x0: number;
  y0: number;
  x: number;
  y: number;
}

export class HeldInput {
  private readonly keys = new Map<string, { key: string; location: number }>();
  private readonly pointers = new Map<number, Pointer>();

  /** Listens for good: make it before any session, outside its records. */
  constructor(private readonly win: Window & typeof globalThis = window) {
    const on = <K extends keyof WindowEventMap>(type: K, fn: (e: WindowEventMap[K]) => void): void => win.addEventListener(type, fn as EventListener, { capture: true, passive: true });
    on('keydown', (e) => e.isTrusted && this.keys.set(e.code, { key: e.key, location: e.location }));
    on('keyup', (e) => {
      this.keys.delete(e.code);
      // A Mac says nothing of the keys let go while Cmd was down.
      if (e.key === 'Meta') this.keys.clear();
    });
    on('blur', () => this.keys.clear());
    on('pointerdown', (e) => {
      if (e.isTrusted) this.pointers.set(e.pointerId, { id: e.pointerId, type: e.pointerType, primary: e.isPrimary, button: e.button, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY });
    });
    on('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      p.x = e.clientX;
      p.y = e.clientY;
    });
    for (const type of ['pointerup', 'pointercancel'] as const) on(type, (e) => e.isTrusted && this.pointers.delete(e.pointerId));
  }

  /** Is anything down? */
  get any(): boolean {
    return this.keys.size > 0 || this.pointers.size > 0;
  }

  /** Press everything held again, for whoever listens now: each finger down where it went down, then to where it is. */
  press(): void {
    const { win } = this;
    for (const [code, k] of this.keys) {
      win.dispatchEvent(new win.KeyboardEvent('keydown', { code, key: k.key, location: k.location, bubbles: true, cancelable: true }));
    }
    for (const p of this.pointers.values()) {
      const event = (type: string, x: number, y: number): PointerEvent =>
        new win.PointerEvent(type, { pointerId: p.id, pointerType: p.type, isPrimary: p.primary, button: type === 'pointerdown' ? p.button : -1, buttons: 1, clientX: x, clientY: y, bubbles: true, cancelable: true, composed: true });
      const at = win.document.elementFromPoint(p.x0, p.y0);
      if (!at) continue;
      at.dispatchEvent(event('pointerdown', p.x0, p.y0));
      if (p.x !== p.x0 || p.y !== p.y0) at.dispatchEvent(event('pointermove', p.x, p.y));
    }
  }
}
