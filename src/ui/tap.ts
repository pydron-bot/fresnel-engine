/**
 * `src/ui/tap.ts` — Multi-touch-safe tap recognizer (`TapTracker` + `onTap`), 1:1 with
 * Curbside's `ui/tapTracker.ts` & `ui/tap.ts`.
 *
 * A touch or pen press on a menu control counts as a tap even while another finger holds a
 * virtual joystick; scrolling a parent list cancels the tap; trailing browser clicks are
 * eaten once so a tap never double-fires.
 *
 * Presses are timed by the browser's own event stamps (`eventTime`), not by when the handler got to run: in a slow
 * frame a tap's press and release are handled a second or more apart, which used to read as a long hold and drop it.
 */
import { eventTime } from '../core/eventTime';

export interface TapRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Travel (CSS px) that makes a press a drag. */
export const TAP_SLOP = 14;
/** Release margin (CSS px) outside the control that still counts as a tap. */
export const TAP_EDGE = 8;
/** Hold duration (ms) beyond which a touch is treated as a slow hold rather than a tap. */
export const TAP_MAX_MS = 1500;
/** Fling-stop gap (ms) between consecutive list scroll events. */
export const FLING_GAP_MS = 120;
/** Window (ms) in which the browser's trailing click is eaten. */
export const CLICK_TRAIL_MS = 800;
/** Spatial tolerance (CSS px) for eating the browser's trailing click. */
export const CLICK_TRAIL_PX = 24;

const MAX_PRESSES = 4;

interface Press<T, C> {
  target: T | null;
  list: C | null;
  pointerId: number;
  x: number;
  y: number;
  t: number;
  rect: TapRect | null;
  scroll: number;
  still: boolean;
  spent: boolean;
}

function beyond(dx: number, dy: number, r: number): boolean {
  return dx * dx + dy * dy > r * r;
}

export class TapTracker<T, C = unknown> {
  private readonly presses: Press<T, C>[] = [];
  private scrolledList: C | null = null;
  private scrolledAt = -Infinity;
  private scrolledBefore = -Infinity;
  private endedAt = -Infinity;
  private endX = 0;
  private endY = 0;
  private slowTarget: T | null = null;

  constructor() {
    for (let i = 0; i < MAX_PRESSES; i++) {
      this.presses.push({
        target: null,
        list: null,
        pointerId: 0,
        x: 0,
        y: 0,
        t: 0,
        rect: null,
        scroll: 0,
        still: false,
        spent: false,
      });
    }
  }

  pressing(pointerId: number): T | null {
    return this.find(pointerId)?.target ?? null;
  }

  listOf(pointerId: number): C | null {
    return this.find(pointerId)?.list ?? null;
  }

  get active(): boolean {
    for (const p of this.presses) if (p.target !== null) return true;
    return false;
  }

  get slow(): T | null {
    return this.slowTarget;
  }

  down(target: T, pointerId: number, x: number, y: number, t: number, rect: TapRect, list: C | null = null, scroll = 0): void {
    const same = this.find(pointerId);
    if (same) same.target = null;
    if (
      list !== null &&
      list === this.scrolledList &&
      t - this.scrolledAt < FLING_GAP_MS &&
      this.scrolledAt - this.scrolledBefore < FLING_GAP_MS
    ) {
      return;
    }
    let p = this.presses[0];
    for (const q of this.presses) {
      if (q.target === null) {
        p = q;
        break;
      }
      if (q.t < p.t) p = q;
    }
    p.target = target;
    p.list = list;
    p.pointerId = pointerId;
    p.x = x;
    p.y = y;
    p.t = t;
    p.rect = rect;
    p.scroll = scroll;
    p.still = true;
    p.spent = false;
  }

  move(pointerId: number, x: number, y: number): void {
    const p = this.find(pointerId);
    if (p && p.still && beyond(x - p.x, y - p.y, TAP_SLOP)) p.still = false;
  }

  cancel(pointerId: number): void {
    const p = this.find(pointerId);
    if (p) p.target = null;
  }

  scrolled(list: C, t: number): void {
    if (list === this.scrolledList) this.scrolledBefore = this.scrolledAt;
    else {
      this.scrolledList = list;
      this.scrolledBefore = -Infinity;
    }
    this.scrolledAt = t;
    for (const p of this.presses) if (p.target !== null && p.list === list) p.still = false;
  }

  up(pointerId: number, x: number, y: number, t: number, scroll = 0): T | null {
    this.slowTarget = null;
    const p = this.find(pointerId);
    if (!p) return null;
    const target = p.target!;
    p.target = null;
    this.endedAt = t;
    this.endX = x;
    this.endY = y;
    if (p.spent || !p.still || beyond(x - p.x, y - p.y, TAP_SLOP)) return null;
    if (p.list !== null && Math.abs(scroll - p.scroll) > 1) return null;
    const r = p.rect!;
    if (x < r.left - TAP_EDGE || x > r.right + TAP_EDGE || y < r.top - TAP_EDGE || y > r.bottom + TAP_EDGE) return null;
    if (t - p.t > TAP_MAX_MS) {
      this.slowTarget = target;
      return null;
    }
    for (const q of this.presses) q.spent = q.target !== null;
    return target;
  }

  trailingClick(x: number, y: number, t: number): boolean {
    if (t - this.endedAt > CLICK_TRAIL_MS || beyond(x - this.endX, y - this.endY, CLICK_TRAIL_PX)) return false;
    this.endedAt = -Infinity;
    return true;
  }

  /** Is this the browser's own mouse event for the press that just ended? Unlike {@link trailingClick}, asks only. */
  trails(x: number, y: number, t: number): boolean {
    return t - this.endedAt <= CLICK_TRAIL_MS && !beyond(x - this.endX, y - this.endY, CLICK_TRAIL_PX);
  }

  releaseClick(): void {
    this.endedAt = -Infinity;
  }

  private find(pointerId: number): Press<T, C> | null {
    for (const p of this.presses) if (p.target !== null && p.pointerId === pointerId) return p;
    return null;
  }
}

export interface OnTapOptions {
  clickOnly?: boolean;
}

const domTracker = new TapTracker<HTMLElement, HTMLElement>();
let domBound = false;
/** The control the last touch tap set off, until the next press. */
let tapped: HTMLElement | null = null;
/**
 * Touch / pen tap handlers by control. One shared `pointerup` listener resolves the press and calls its control's.
 * Weak: a control dropped from the page without its unbind goes with its handlers (and whatever they close over).
 */
const domTapHandlers = new WeakMap<HTMLElement, Set<(e: Event) => void>>();

/**
 * Add the shared window listeners every {@link onTap} control relies on (once per page; `onTap` does it on first
 * use). Call it up front where a page takes off whatever a part of it added (Curbside's in-page map switch,
 * `PageScope`): bound inside that part, they'd go with it and leave every later control dead on touch.
 */
export function bindTapListeners(): void {
  if (domBound || typeof window === 'undefined') return;
  domBound = true;
  window.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' && domTracker.active) domTracker.move(e.pointerId, e.clientX, e.clientY);
  }, { passive: true });
  window.addEventListener('pointercancel', (e) => {
    if (e.pointerType !== 'mouse') domTracker.cancel(e.pointerId);
  }, { passive: true });
  window.addEventListener('pointerdown', (e) => {
    tapped = null;
    if (e.pointerType === 'mouse') domTracker.releaseClick();
  }, { passive: true, capture: true });
  // After a tap the browser sends a mouse press as well, to whatever is there by then. On a sheet the tap has just
  // opened that can be a slider, which would jump to the finger (Curbside's Settings button set the music volume).
  window.addEventListener('mousedown', (e) => {
    if (tapped && !tapped.contains(e.target as Node | null) && domTracker.trails(e.clientX, e.clientY, eventTime(e))) e.preventDefault();
  }, { capture: true });
  // One listener for every control. With one per control, the first to run took the press out of the shared tracker
  // and, the hit not being its own control, dropped it: every control but the first bound never fired on touch, and
  // the trailing click was then eaten (Curbside's title buttons dead on phones, 6.14.0–6.15.3).
  window.addEventListener('pointerup', (e) => {
    if (e.pointerType === 'mouse') return;
    const list = domTracker.listOf(e.pointerId);
    const hit = domTracker.up(e.pointerId, e.clientX, e.clientY, eventTime(e), list?.scrollTop ?? 0);
    if (hit && !('disabled' in hit && hit.disabled)) {
      tapped = hit;
      const fns = domTapHandlers.get(hit);
      if (fns) for (const fn of [...fns]) fn(e);
      else hit.click(); // a `delegateTaps` control: its own click handlers
    } else if (domTracker.slow) domTracker.releaseClick();
  }, { passive: true });
}

function findScrollParent(el: HTMLElement): HTMLElement | null {
  let cur = el.parentElement;
  while (cur) {
    const oy = getComputedStyle(cur).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && cur.scrollHeight > cur.clientHeight + 2) return cur;
    cur = cur.parentElement;
  }
  return null;
}

function pressDown(el: HTMLElement, e: PointerEvent): void {
  const list = findScrollParent(el);
  domTracker.down(el, e.pointerId, e.clientX, e.clientY, eventTime(e), el.getBoundingClientRect(), list, list?.scrollTop ?? 0);
}

/**
 * Make every button under `root`, now or later, answer a second thumb. A browser only sends `click` for a lone
 * finger, so a page of plain `click` handlers goes dead while the other thumb holds a stick. Each tap that lands on a
 * match for `selector` clicks it, once: the browser's own click after a lone finger's tap is eaten. For markup whose
 * handlers are already `click`; use {@link onTap} for controls you bind yourself (a control bound with it is left to
 * it). Returns the function that takes the listeners off.
 */
export function delegateTaps(root: HTMLElement, selector = 'button'): () => void {
  bindTapListeners();
  const controlOf = (e: Event): HTMLElement | null => {
    const el = e.target instanceof Element ? e.target.closest<HTMLElement>(selector) : null;
    return el && root.contains(el) && !domTapHandlers.has(el) ? el : null;
  };
  const onDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') return;
    const el = controlOf(e);
    if (el && !('disabled' in el && el.disabled)) pressDown(el, e);
  };
  const onClick = (e: MouseEvent) => {
    if (!e.isTrusted || !controlOf(e) || !domTracker.trailingClick(e.clientX, e.clientY, eventTime(e))) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  root.addEventListener('pointerdown', onDown, { passive: true });
  root.addEventListener('click', onClick, { capture: true });
  return () => {
    root.removeEventListener('pointerdown', onDown);
    root.removeEventListener('click', onClick, { capture: true });
  };
}

/**
 * Multi-touch-safe tap/click binder for menu controls.
 * Fires on mouse click or on touch/pen pointerup validated by `TapTracker`, eating the trailing click.
 */
export function onTap(el: HTMLElement, fn: (e: Event) => void, opts: OnTapOptions = {}): () => void {
  bindTapListeners();
  const onClick = (e: MouseEvent) => {
    if (e.isTrusted && domTracker.trailingClick(e.clientX, e.clientY, eventTime(e))) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    fn(e);
  };
  el.addEventListener('click', onClick);
  if (opts.clickOnly) {
    return () => el.removeEventListener('click', onClick);
  }
  const onDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' || ('disabled' in el && el.disabled)) return;
    pressDown(el, e);
  };
  el.addEventListener('pointerdown', onDown, { passive: true });
  let fns = domTapHandlers.get(el);
  if (!fns) domTapHandlers.set(el, (fns = new Set()));
  fns.add(fn);
  return () => {
    el.removeEventListener('click', onClick);
    el.removeEventListener('pointerdown', onDown);
    fns.delete(fn);
    if (fns.size === 0 && domTapHandlers.get(el) === fns) domTapHandlers.delete(el);
  };
}
