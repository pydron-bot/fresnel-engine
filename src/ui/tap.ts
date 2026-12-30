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
 *
 * What counts as a press depends on what is pressed ({@link TapRule}). A surface that is dragged as well (a map's
 * canvas) takes only a short, still one. A button works as a phone's own does: it fires when the finger lifts on or
 * near it, however the thumb rolled and however long it stayed; in a list that scrolls, a push up or down is a scroll.
 * A button on a game's driving display (`onTap(..., { hud: true })`) is pressed by a thumb in motion, next to a stick:
 * it answers beside itself too, and gives a thumb that turns out to steer to what lies beneath.
 */
import { isBrowserClick } from '../core/browserClick';
import { eventTime } from '../core/eventTime';
import { FingerWatch } from '../input/fingers';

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

/** What a finger may do and still have pressed. Distances in CSS px. */
export interface TapRule {
  /** Travel from where the finger went down, along a list and (`across`, the same if left out) at right angles to it. */
  slop: number;
  across?: number;
  /** How far outside the control it may be let go. */
  edge: number;
  /** How long it may stay. */
  maxMs: number;
  /** Taken away by the phone (`pointercancel`) this soon and without having moved, it was a press all the same. */
  cancelMs?: number;
  /** A thumb that goes this far and stays down for {@link holdMs} was steering. */
  steer?: number;
}

/** A surface that is dragged too. */
export const TAP_STILL: Readonly<TapRule> = { slop: TAP_SLOP, edge: TAP_EDGE, maxMs: TAP_MAX_MS };
/** A button. */
export const TAP_BUTTON: Readonly<TapRule> = { slop: Infinity, edge: 32, maxMs: Infinity };
/** A button in a list that scrolls. The phone takes a finger that scrolls away from the page, so this can be wide. */
export const TAP_IN_LIST: Readonly<TapRule> = { slop: 18, across: 32, edge: 12, maxMs: Infinity };
/** A button on the display of a game in play. */
export const TAP_HUD: Readonly<TapRule> = { slop: 44, edge: 32, maxMs: Infinity, cancelMs: 500, steer: 24 };
/**
 * The same button, for a finger that went down beside it. That may as well be a thumb that wants the stick there, so a
 * press is short (after {@link BESIDE_MS} what lies beneath has the finger), and one the phone takes away is none:
 * between the button and the glass begins the swipe that opens the phone's own panels.
 */
const TAP_HUD_BESIDE: Readonly<TapRule> = { slop: TAP_HUD.slop, edge: TAP_HUD.edge, maxMs: 600 };
const BESIDE_MS = TAP_HUD_BESIDE.maxMs;
/** How far beside itself a button on the display answers (CSS px; to where its neighbour is nearer). */
export const TAP_HUD_REACH = 12;
/** Longer than this, a finger that has also travelled was no press but a thumb that steers (ms). */
const STEER_MS = 700;
/** A finger the phone takes away has moved less than this if it was a press; one that swipes has moved more (CSS px). */
const CANCEL_SLOP = 8;
/** A thumb that went down beside a button and has come this far, not towards it, wants what is under it, the stick (CSS px). */
const PASS_ON_PX = 20;

/**
 * Why a press was none: it moved, took too long, was taken away by the phone, scrolled its list, came with another, or
 * (`passed`) went down beside a button on the display and was given to what lies there, but ended at the button.
 */
export type TapLoss = 'travel' | 'time' | 'cancelled' | 'scrolled' | 'other' | 'passed';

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
  rule: Readonly<TapRule>;
  /** The furthest it has been from where it went down. */
  far: number;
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
  private fromX = 0;
  private fromY = 0;
  private slowTarget: T | null = null;
  /** Why the last {@link up} or {@link cancel} pressed nothing, or null. */
  loss: TapLoss | null = null;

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
        rule: TAP_STILL,
        far: 0,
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

  down(target: T, pointerId: number, x: number, y: number, t: number, rect: TapRect, list: C | null = null, scroll = 0, rule: Readonly<TapRule> = TAP_STILL): void {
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
    p.rule = rule;
    p.far = 0;
  }

  /** Would the finger press if it were lifted here? (For how the control looks.) */
  move(pointerId: number, x: number, y: number): boolean {
    const p = this.find(pointerId);
    if (!p) return false;
    p.far = Math.max(p.far, Math.hypot(x - p.x, y - p.y));
    // A control that forgives a long way forgives it on the way back too; elsewhere a drag stays a drag.
    if (p.rule.slop <= TAP_IN_LIST.slop && !this.near(p, x, y)) p.still = false;
    return p.still && this.near(p, x, y) && this.within(p, x, y);
  }

  /** Where and when the finger went down. */
  origin(pointerId: number): { x: number; y: number; t: number } | null {
    const p = this.find(pointerId);
    return p && { x: p.x, y: p.y, t: p.t };
  }

  /** Does any finger press `target`? */
  holds(target: T): boolean {
    for (const p of this.presses) if (p.target === target) return true;
    return false;
  }

  /** How far the finger has been from where it went down. */
  travel(pointerId: number): number {
    return this.find(pointerId)?.far ?? 0;
  }

  /** The phone took the finger away at `t`. The control it pressed all the same, where its rule has it so. */
  cancel(pointerId: number, t = Infinity): T | null {
    this.loss = null;
    const p = this.find(pointerId);
    if (!p) return null;
    const { target } = p;
    p.target = null;
    // In a list the phone takes a finger away to scroll.
    this.loss = p.spent ? 'other' : p.list !== null ? 'scrolled' : 'cancelled';
    if (p.spent || !p.still || p.far > CANCEL_SLOP || !(t - p.t <= (p.rule.cancelMs ?? -1))) return null;
    this.loss = null;
    this.endAt(p, p.x, p.y, t);
    this.spendOthers();
    return target;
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
    this.loss = null;
    const p = this.find(pointerId);
    if (!p) return null;
    const target = p.target!;
    this.move(pointerId, x, y);
    p.target = null;
    this.endAt(p, x, y, t);
    if (p.list !== null && Math.abs(scroll - p.scroll) > 1) this.loss = 'scrolled';
    else if (p.spent) this.loss = 'other';
    else if (!p.still || !this.near(p, x, y) || !this.within(p, x, y)) this.loss = 'travel';
    else if (p.rule.steer !== undefined && p.far > p.rule.steer && t - p.t > STEER_MS) this.loss = 'travel';
    else if (t - p.t > p.rule.maxMs) {
      this.loss = 'time';
      this.slowTarget = target;
    }
    if (this.loss) return null;
    this.spendOthers();
    return target;
  }

  /** Eat the browser's own click after a tap, once. It comes where the finger went down or where it was let go. */
  trailingClick(x: number, y: number, t: number): boolean {
    if (!this.trails(x, y, t)) return false;
    this.endedAt = -Infinity;
    return true;
  }

  /** Is this the browser's own mouse event for the press that just ended? Unlike {@link trailingClick}, asks only. */
  trails(x: number, y: number, t: number): boolean {
    return t - this.endedAt <= CLICK_TRAIL_MS && !(beyond(x - this.endX, y - this.endY, CLICK_TRAIL_PX) && beyond(x - this.fromX, y - this.fromY, CLICK_TRAIL_PX));
  }

  releaseClick(): void {
    this.endedAt = -Infinity;
  }

  private near(p: Press<T, C>, x: number, y: number): boolean {
    const { slop, across } = p.rule;
    const dx = x - p.x, dy = y - p.y;
    return across === undefined ? !beyond(dx, dy, slop) : Math.abs(dy) <= slop && Math.abs(dx) <= across;
  }

  private within(p: Press<T, C>, x: number, y: number): boolean {
    const r = p.rect!, { edge } = p.rule;
    return x >= r.left - edge && x <= r.right + edge && y >= r.top - edge && y <= r.bottom + edge;
  }

  private endAt(p: Press<T, C>, x: number, y: number, t: number): void {
    this.endedAt = t;
    this.endX = x;
    this.endY = y;
    this.fromX = p.x;
    this.fromY = p.y;
  }

  /** A press may open a sheet: fingers that were down on something else then press nothing. */
  private spendOthers(): void {
    for (const q of this.presses) q.spent = q.target !== null;
  }

  private find(pointerId: number): Press<T, C> | null {
    for (const p of this.presses) if (p.target !== null && p.pointerId === pointerId) return p;
    return null;
  }
}

export interface OnTapOptions {
  /**
   * Fire on the browser's own `click` only, for what a phone allows in a click alone (the clipboard, the share sheet).
   * A second finger has no click.
   */
  clickOnly?: boolean;
  /**
   * A button on the display of a game in play, pressed by a thumb in motion ({@link TAP_HUD}). It answers
   * {@link TAP_HUD_REACH} px beside itself (`--tap-reach` in CSS, or `--tap-top`, `-right`, `-bottom` and `-left`), the
   * nearest of several answers, and the phone's own gestures are kept off it. A thumb that goes down beside it and
   * pushes away, or stays, goes to what lies there, the stick. The element must be positioned; its `::after` is used.
   */
  hud?: boolean;
  /** The finger has gone down: the place for a haptic tick. Touch and pen. */
  press?: () => void;
}

/** On a control while a finger presses it, and for a moment after: iOS may not show `:active`. */
export const TAP_PRESSED_CLASS = 'tap-pressed';
/** A quick press shows this long, ms: in a slow frame its down and up are handled together, before anything is drawn. */
const PRESSED_SHOW_MS = 120;
/** A quick, still tap within this of a button on the display that it missed is counted for the diagnostics (CSS px, ms). */
const STRAY_PX = 44;
const STRAY_MS = 350;
const HUD_CLASS = 'tap-hud';
const HUD_CSS = `:where(.${HUD_CLASS}){position:relative;touch-action:none}
@media (any-pointer:coarse){.${HUD_CLASS}::after{content:'';position:absolute;top:calc(-1*var(--tap-top,var(--tap-reach,${TAP_HUD_REACH}px)));right:calc(-1*var(--tap-right,var(--tap-reach,${TAP_HUD_REACH}px)));bottom:calc(-1*var(--tap-bottom,var(--tap-reach,${TAP_HUD_REACH}px)));left:calc(-1*var(--tap-left,var(--tap-reach,${TAP_HUD_REACH}px)))}}`;

const domTracker = new TapTracker<HTMLElement, HTMLElement>();
let domBound = false;
/** The control the last touch tap set off, until the next press. */
let tapped: HTMLElement | null = null;
/**
 * Touch / pen tap handlers by control. One shared `pointerup` listener resolves the press and calls its control's.
 * Weak: a control dropped from the page without its unbind goes with its handlers (and whatever they close over).
 */
const domTapHandlers = new WeakMap<HTMLElement, Set<(e: Event) => void>>();
/** What a button on the display does as a finger goes down on it. The buttons themselves are the page's `.tap-hud`. */
const hudPress = new WeakMap<HTMLElement, () => void>();
let hudButtons: HTMLCollectionOf<Element> | null = null;
/** A finger that went down beside a button on the display, `d` px from it, on the way to what it may turn out to want. */
interface Beside {
  el: HTMLElement;
  x: number;
  y: number;
  d: number;
  /** Its latest event. */
  last: PointerEvent;
  timer: ReturnType<typeof setTimeout>;
}
const beside = new Map<number, Beside>();
/** Those that were passed on, with the button they had gone down beside. */
const passed = new Map<number, HTMLElement>();
/** While {@link passOn} hands a finger over: these events are ours. */
let passing = false;
const strays = new Map<number, { el: HTMLElement; x: number; y: number; t: number }>();

// ------------------------------------------------------------------ what was pressed and what was lost
/** The presses of one control since the page was opened. */
export interface TapCount {
  control: string;
  pressed: number;
  /** Presses that did nothing, by why; `beside`: quick taps that just missed it. */
  lost: Partial<Record<TapLoss | 'beside', number>>;
  /** Where the fingers went down, from the middle of the control, on average (CSS px): the same everywhere, and the page is shifted against its touches. */
  offX: number;
  offY: number;
  /** The same for the taps that just missed it (`lost.beside`), which the average of the others would hide. */
  missX: number;
  missY: number;
  /** A button on the driving display (`hud`). */
  display: boolean;
}

const counts = new Map<string, TapCount & { n: number; misses: number }>();

function nameOf(el: HTMLElement): string {
  const text = el.tagName === 'BUTTON' ? el.textContent?.trim().replace(/\s+/g, ' ').slice(0, 24) : '';
  return el.id || el.getAttribute?.('aria-label') || text || String(el.className ?? '').split(' ')[0] || 'control';
}

function count(el: HTMLElement, x: number, y: number, why: TapLoss | 'beside' | null): void {
  const control = nameOf(el);
  let c = counts.get(control);
  if (!c) {
    const display = !!el.classList?.contains(HUD_CLASS);
    if (counts.size >= 60 && !display) return;
    counts.set(control, (c = { control, pressed: 0, lost: {}, offX: 0, offY: 0, missX: 0, missY: 0, display, n: 0, misses: 0 }));
  }
  if (why) c.lost[why] = (c.lost[why] ?? 0) + 1;
  else c.pressed++;
  const r = el.getBoundingClientRect();
  // A control that its own press has taken off the screen has no middle any more.
  if (!(r.right > r.left)) return;
  const dx = x - (r.left + r.right) / 2, dy = y - (r.top + r.bottom) / 2;
  if (why === 'beside') {
    c.misses++;
    c.missX += (dx - c.missX) / c.misses;
    c.missY += (dy - c.missY) / c.misses;
    return;
  }
  c.n++;
  c.offX += (dx - c.offX) / c.n;
  c.offY += (dy - c.offY) / c.n;
}

/** The presses on every {@link onTap} control so far, those that did nothing too. Kept in memory only. */
export function tapCounts(): TapCount[] {
  return [...counts.values()].map(({ control, pressed, lost, offX, offY, missX, missY, display }) => ({
    control, pressed, lost: { ...lost }, offX: Math.round(offX), offY: Math.round(offY), missX: Math.round(missX), missY: Math.round(missY), display,
  }));
}

// ------------------------------------------------------------------ how a pressed control looks
const shownAt = new WeakMap<HTMLElement, number>();

function showPressed(el: HTMLElement, on: boolean): void {
  if (!el.classList) return;
  if (on) {
    shownAt.set(el, performance.now());
    el.classList.add(TAP_PRESSED_CLASS);
    return;
  }
  const at = shownAt.get(el);
  if (at === undefined) return;
  const left = at + PRESSED_SHOW_MS - performance.now();
  if (left <= 0) el.classList.remove(TAP_PRESSED_CLASS);
  else setTimeout(() => { if (shownAt.get(el) === at) el.classList.remove(TAP_PRESSED_CLASS); }, left);
}

// ------------------------------------------------------------------ buttons on the display
function distance(r: TapRect, x: number, y: number): number {
  return Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
}

/** On the screen, and to be pressed. */
function live(el: HTMLElement): boolean {
  const r = el.getBoundingClientRect();
  return r.right > r.left && !('disabled' in el && el.disabled) && el.checkVisibility?.({ visibilityProperty: true }) !== false;
}

/** The button on the display nearest to the finger, `within` px at most. */
function nearestHud(x: number, y: number, within: number): HTMLElement | null {
  let best: HTMLElement | null = null;
  let least = within;
  let middle = Infinity;
  for (let i = 0; hudButtons && i < hudButtons.length; i++) {
    const el = hudButtons[i] as HTMLElement;
    if (!live(el)) continue;
    const r = el.getBoundingClientRect();
    const d = distance(r, x, y);
    const m = Math.hypot(x - (r.left + r.right) / 2, y - (r.top + r.bottom) / 2);
    if (d < least || (d === least && m < middle)) (best = el), (least = d), (middle = m);
  }
  return best;
}

/** Not under a sheet. */
function uncovered(el: HTMLElement): boolean {
  const r = el.getBoundingClientRect();
  const top = document.elementFromPoint?.((r.left + r.right) / 2, (r.top + r.bottom) / 2);
  return !top || el.contains(top);
}

/** The finger went down beside a button on the display: see what it wants. */
function watchBeside(id: number, el: HTMLElement, d: number, e: PointerEvent): void {
  const due = performance.now() + BESIDE_MS;
  const over = (): void => {
    const b = beside.get(id);
    if (!b) return;
    // After a slow frame the finger's release may still be waiting behind this timer.
    if (performance.now() > due + 40 && !late) {
      late = true;
      b.timer = setTimeout(over, 60);
    } else passOn(id, b);
  };
  let late = false;
  beside.set(id, { el, x: e.clientX, y: e.clientY, d, last: e, timer: setTimeout(over, BESIDE_MS) });
}

function leaveBeside(id: number): void {
  const b = beside.get(id);
  if (!b) return;
  clearTimeout(b.timer);
  beside.delete(id);
}

/** A thumb that went down beside a button pushes away or stays: give it to what lies there, from where it went down. */
function passOn(id: number, b: Beside): void {
  leaveBeside(id);
  domTracker.cancel(id);
  const spent = domTracker.loss === 'other';
  if (!domTracker.holds(b.el)) showPressed(b.el, false);
  // Another press, or the game itself, has put something else here since: that is not what the thumb went down on.
  if (spent || !live(b.el) || !uncovered(b.el)) return;
  const under = document.elementsFromPoint?.(b.x, b.y).find((el) => !el.closest(`.${HUD_CLASS}`));
  if (!under) return;
  const { pointerId, pointerType, isPrimary, width, height, pressure, clientX, clientY } = b.last;
  const like = { bubbles: true, cancelable: true, composed: true, pointerId, pointerType, isPrimary, width, height, pressure, buttons: 1 };
  passing = true;
  under.dispatchEvent(new PointerEvent('pointerdown', { ...like, clientX: b.x, clientY: b.y }));
  if (clientX !== b.x || clientY !== b.y) under.dispatchEvent(new PointerEvent('pointermove', { ...like, clientX, clientY }));
  passing = false;
  passed.set(id, b.el);
}

/** A finger left without a word (a system gesture, an alert): its control must not stay lit, nor fire at a later touch. */
function fingerGone(id: number): void {
  strays.delete(id);
  passed.delete(id);
  const el = domTracker.pressing(id);
  const from = domTracker.origin(id);
  if (!el || !from) return;
  // A moment later: should the browser tell the touch before the pointer, the release still counts.
  setTimeout(() => {
    if (domTracker.origin(id)?.t === from.t) {
      leaveBeside(id);
      domTracker.cancel(id);
      if (domTracker.loss) count(el, from.x, from.y, domTracker.loss);
    }
    if (!domTracker.holds(el)) showPressed(el, false);
  }, 100);
}

/** The press is over: how the control looks, what it does, and the count. `hit`: what was pressed, if anything. */
function finish(e: PointerEvent, was: HTMLElement | null, from: { x: number; y: number } | null, hit: HTMLElement | null): void {
  leaveBeside(e.pointerId);
  if (was) showPressed(was, false);
  // A button on the display that has gone from it under the finger presses nothing; the finger may have stayed long.
  const fires = hit && !('disabled' in hit && hit.disabled) && (!hit.classList?.contains(HUD_CLASS) || live(hit));
  if (was && from && (hit ? fires : domTracker.loss)) count(was, from.x, from.y, hit ? null : domTracker.loss);
  if (fires) {
    tapped = hit;
    const fns = domTapHandlers.get(hit);
    if (fns) for (const fn of [...fns]) fn(e);
    else hit.click(); // a `delegateTaps` control: its own click handlers
  } else if (domTracker.slow || domTracker.loss === 'travel') domTracker.releaseClick(); // if the browser calls it a tap, it is one
}

/**
 * Add the shared window listeners every {@link onTap} control relies on (once per page; `onTap` does it on first
 * use). Call it up front where a page takes off whatever a part of it added (Curbside's in-page map switch,
 * `PageScope`): bound inside that part, they'd go with it and leave every later control dead on touch.
 */
export function bindTapListeners(): void {
  if (domBound || typeof window === 'undefined') return;
  domBound = true;
  if (typeof document !== 'undefined' && document.head) {
    const style = document.createElement('style');
    style.textContent = HUD_CSS;
    document.head.append(style);
    hudButtons = document.getElementsByClassName(HUD_CLASS);
  }
  new FingerWatch(window, fingerGone);
  window.addEventListener('pointermove', (e) => {
    if (passing || e.pointerType === 'mouse' || !domTracker.active) return;
    const el = domTracker.pressing(e.pointerId);
    if (!el) return;
    const on = domTracker.move(e.pointerId, e.clientX, e.clientY);
    if (on !== el.classList?.contains(TAP_PRESSED_CLASS)) showPressed(el, on);
    const b = beside.get(e.pointerId);
    if (!b) return;
    b.last = e;
    const far = domTracker.travel(e.pointerId);
    if (far <= PASS_ON_PX) return;
    // One that rolls onto the button means it. Less than a quarter of the way towards it is along it, or away.
    const d = distance(el.getBoundingClientRect(), e.clientX, e.clientY);
    if (far > TAP_HUD_BESIDE.slop || (d > 0 && b.d - d < far / 4)) passOn(e.pointerId, b);
  }, { passive: true });
  window.addEventListener('pointercancel', (e) => {
    strays.delete(e.pointerId);
    if (e.pointerType === 'mouse') return;
    passed.delete(e.pointerId);
    const was = domTracker.pressing(e.pointerId);
    const from = domTracker.origin(e.pointerId);
    // Taken away because the game itself went to the background: nobody pressed that.
    if (was) finish(e, was, from, domTracker.cancel(e.pointerId, document.hidden ? Infinity : eventTime(e)));
  }, { passive: true });
  window.addEventListener('pointerdown', (e) => {
    if (passing) return;
    tapped = null;
    if (e.pointerType === 'mouse') return domTracker.releaseClick();
    if (!hudButtons?.length || !(e.target instanceof Element) || e.target.closest('button, a, input, [role="button"], .tbtn')) return;
    const el = nearestHud(e.clientX, e.clientY, STRAY_PX);
    if (el && uncovered(el)) strays.set(e.pointerId, { el, x: e.clientX, y: e.clientY, t: eventTime(e) });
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
    const stray = strays.get(e.pointerId);
    if (stray) {
      strays.delete(e.pointerId);
      if (eventTime(e) - stray.t < STRAY_MS && !beyond(e.clientX - stray.x, e.clientY - stray.y, CANCEL_SLOP)) count(stray.el, stray.x, stray.y, 'beside');
    }
    const near = passed.get(e.pointerId);
    if (near) {
      passed.delete(e.pointerId);
      if (distance(near.getBoundingClientRect(), e.clientX, e.clientY) <= TAP_HUD_REACH) count(near, e.clientX, e.clientY, 'passed');
    }
    const was = domTracker.pressing(e.pointerId);
    const from = domTracker.origin(e.pointerId);
    const list = domTracker.listOf(e.pointerId);
    finish(e, was, from, domTracker.up(e.pointerId, e.clientX, e.clientY, eventTime(e), list?.scrollTop ?? 0));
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

const BUTTONS = 'button, a, summary, label, [role="button"]';

function pressDown(el: HTMLElement, e: PointerEvent, rule?: Readonly<TapRule>): void {
  const list = rule ? null : findScrollParent(el);
  rule ??= !el.matches?.(BUTTONS) ? TAP_STILL : list ? TAP_IN_LIST : TAP_BUTTON;
  domTracker.down(el, e.pointerId, e.clientX, e.clientY, eventTime(e), el.getBoundingClientRect(), list, list?.scrollTop ?? 0, rule);
  if (domTracker.pressing(e.pointerId) === el) showPressed(el, true);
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
    if (!isBrowserClick(e) || !controlOf(e) || !domTracker.trailingClick(e.clientX, e.clientY, eventTime(e))) return;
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

/** Make `el` a button on the display: its felt area, and the phone's own gestures off it. Returns the undo. */
function bindHud(el: HTMLElement, press?: () => void): () => void {
  if (press) hudPress.set(el, press);
  el.classList.add(HUD_CLASS);
  // As on a controller's own buttons. Left to itself a phone may take the finger for a gesture (a long press, a pinch
  // with the thumb on the stick, a double tap) and cancel the press. Pointer events still come; its click doesn't.
  const keep = (e: Event): void => { if (e.cancelable) e.preventDefault(); };
  el.addEventListener('touchstart', keep, { passive: false });
  return () => {
    hudPress.delete(el);
    el.classList.remove(HUD_CLASS);
    el.removeEventListener('touchstart', keep);
  };
}

/**
 * Multi-touch-safe tap/click binder for menu controls.
 * Fires on mouse click or on touch/pen pointerup validated by `TapTracker`, eating the trailing click.
 */
export function onTap(el: HTMLElement, fn: (e: Event) => void, opts: OnTapOptions = {}): () => void {
  bindTapListeners();
  const onClick = (e: MouseEvent) => {
    if (isBrowserClick(e) && domTracker.trailingClick(e.clientX, e.clientY, eventTime(e))) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    fn(e);
  };
  el.addEventListener('click', onClick);
  if (opts.clickOnly) {
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return;
      // Whatever tap came before, the next click here is this one's.
      domTracker.releaseClick();
      showPressed(el, true);
      showPressed(el, false);
      opts.press?.();
    };
    el.addEventListener('pointerdown', onDown, { passive: true });
    return () => {
      el.removeEventListener('click', onClick);
      el.removeEventListener('pointerdown', onDown);
    };
  }
  const offHud = opts.hud ? bindHud(el, opts.press) : null;
  const onDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' || ('disabled' in el && el.disabled)) return;
    if (!offHud) {
      pressDown(el, e);
      opts.press?.();
      return;
    }
    // The areas of two buttons overlap: the nearer one is meant.
    const at = nearestHud(e.clientX, e.clientY, Infinity) ?? el;
    const d = distance(at.getBoundingClientRect(), e.clientX, e.clientY);
    leaveBeside(e.pointerId);
    pressDown(at, e, d > 0 ? TAP_HUD_BESIDE : TAP_HUD);
    if (d > 0) watchBeside(e.pointerId, at, d, e);
    hudPress.get(at)?.();
  };
  el.addEventListener('pointerdown', onDown, { passive: true });
  let fns = domTapHandlers.get(el);
  if (!fns) domTapHandlers.set(el, (fns = new Set()));
  fns.add(fn);
  return () => {
    el.removeEventListener('click', onClick);
    el.removeEventListener('pointerdown', onDown);
    offHud?.();
    fns.delete(fn);
    if (fns.size === 0 && domTapHandlers.get(el) === fns) domTapHandlers.delete(el);
  };
}
