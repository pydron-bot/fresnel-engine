/**
 * Fresnel Engine — which fingers are still on the glass (`src/input/fingers.ts`), by the browser's own list.
 *
 * A control that waits for its own `pointerup` waits for ever when that event never comes: a system gesture, an alert
 * or an app switch can end a touch without a word, and an element taken off the page takes its events with it.
 * Every `TouchEvent` though lists the fingers still down (`touches`). {@link FingerWatch} pairs those with the
 * pointers it saw go down and says so when one is missing.
 *
 * The two lists have different ids. A finger is paired when it goes down (its `pointerdown` comes just before the
 * `touchstart` that first lists it) with the pointer nearest to it, at the same spot. A finger that rests keeps its
 * place in the list however long it is still, so it is never taken for a missing one. Browsers use a lifted finger's
 * number again for the next: a pointer that has just gone down and finds its number taken is the one it belongs to.
 */

interface Finger {
  /** `Touch.identifier`, once paired. */
  touch: number | null;
  x: number;
  y: number;
}

export class FingerWatch {
  /** True once the browser has sent a touch event: until then there is no list to go by. */
  listed = false;
  private readonly fingers = new Map<number, Finger>();
  private readonly undo: Array<() => void> = [];

  /** `gone` gets the pointer id of each finger that left unannounced. It runs before the page's own handlers. */
  constructor(win: EventTarget, private readonly gone: (pointerId: number) => void) {
    const on = <E extends Event>(types: readonly string[], fn: (e: E) => void): void => {
      for (const type of types) {
        win.addEventListener(type, fn as unknown as EventListener, { capture: true, passive: true });
        this.undo.push(() => win.removeEventListener(type, fn as unknown as EventListener, { capture: true }));
      }
    };
    on<PointerEvent>(['pointerdown'], (e) => {
      // The same pointer again: its last release was lost.
      if (this.fingers.has(e.pointerId)) this.drop(e.pointerId);
      if (e.pointerType === 'touch') this.fingers.set(e.pointerId, { touch: null, x: e.clientX, y: e.clientY });
    });
    on<PointerEvent>(['pointermove'], (e) => {
      const f = this.fingers.get(e.pointerId);
      if (f) {
        f.x = e.clientX;
        f.y = e.clientY;
      } else if (e.pointerType !== 'touch' && e.buttons === 0) this.gone(e.pointerId); // a mouse or pen let go out of sight
    });
    on<PointerEvent>(['pointerup', 'pointercancel'], (e) => this.fingers.delete(e.pointerId));
    on<TouchEvent>(['touchstart', 'touchmove', 'touchend', 'touchcancel'], (e) => this.compare(e.touches, e.type === 'touchstart' ? e.changedTouches : null));
  }

  dispose(): void {
    for (const fn of this.undo) fn();
    this.undo.length = 0;
    this.fingers.clear();
  }

  private drop(id: number): void {
    this.fingers.delete(id);
    this.gone(id);
  }

  /** `touches`: every finger down; `started`: those that have just come down, if this says so. */
  private compare(touches: TouchList, started: TouchList | null): void {
    this.listed = true;
    if (this.fingers.size === 0) return;
    const free: Touch[] = [];
    for (let i = 0; i < touches.length; i++) free.push(touches[i]);
    const loose: number[] = [];
    /** Paired just now: these can't be leftovers. */
    const settled = new Set<number>();
    for (const [id, f] of this.fingers) {
      if (f.touch === null) {
        loose.push(id);
        continue;
      }
      const at = free.findIndex((t) => t.identifier === f.touch);
      if (at < 0) this.drop(id);
      else free.splice(at, 1);
    }
    // The nearest pairs first, so that a finger on a button isn't taken for the lost one of a stick.
    while (loose.length && free.length) {
      let best = Infinity, l = 0, t = 0;
      loose.forEach((id, i) => {
        const f = this.fingers.get(id)!;
        free.forEach((c, k) => {
          const d = (c.clientX - f.x) ** 2 + (c.clientY - f.y) ** 2;
          if (d < best) (best = d), (l = i), (t = k);
        });
      });
      this.fingers.get(loose[l])!.touch = free[t].identifier;
      settled.add(loose[l]);
      loose.splice(l, 1);
      free.splice(t, 1);
    }
    for (const id of loose) {
      let before: number | undefined;
      for (let i = 0; started && before === undefined && i < started.length; i++) {
        for (const [other, f] of this.fingers) if (f.touch === started[i].identifier && !settled.has(other)) before = other;
      }
      if (before === undefined) {
        this.drop(id);
        continue;
      }
      const f = this.fingers.get(id)!;
      f.touch = this.fingers.get(before)!.touch;
      settled.add(id);
      this.drop(before);
    }
  }
}
