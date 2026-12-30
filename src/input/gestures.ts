import { standForBrowser } from '../core/browserClick';

/**
 * Fresnel Engine — keep iOS Safari's own gestures out of a game (`src/input/gestures.ts`, Original
 * Curbside's `ui/gestures.ts`): pinch-zoom (ignored maximum-scale), double-tap zoom, the text loupe and
 * callout on long presses, and as much of the edge swipe as a page can stop. Two-thumb play (stick +
 * buttons) is exactly when an accidental pinch happens.
 *
 * `surfaces` are the elements played on (canvas, virtual controller): their touchstart is cancelled
 * outright (pointer events still fire). Anything inside `[data-scroll]` keeps one-finger scrolling while it has something to scroll.
 * Returns a function that removes every listener.
 */
export function blockBrowserGestures(surfaces: HTMLElement[]): () => void {
  const stop = (e: Event) => e.preventDefault();
  const offs: Array<() => void> = [];
  const on = (t: EventTarget, type: string, fn: EventListener, opts?: AddEventListenerOptions) => {
    t.addEventListener(type, fn, opts);
    offs.push(() => t.removeEventListener(type, fn, opts));
  };
  // Safari's proprietary pinch events.
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) on(document, type, stop, { passive: false });
  on(document, 'dblclick', stop, { passive: false });
  on(document, 'contextmenu', stop);
  // Two fingers anywhere are a pinch in the making.
  on(
    document,
    'touchmove',
    (e) => {
      if ((e as TouchEvent).touches.length > 1 || !scrollableTarget(e.target)) e.preventDefault();
    },
    { passive: false },
  );
  for (const el of surfaces) on(el, 'touchstart', stop, { passive: false });
  return () => {
    for (const off of offs) off();
  };
}

/**
 * Inside something that's meant to scroll (a settings list) and has something to scroll? A sheet that fits keeps the
 * finger: the browser would take it for a scroll that goes nowhere, and a thumb that rolls on a button lose its press.
 */
function scrollableTarget(t: EventTarget | null): boolean {
  const list = t instanceof Element ? t.closest('[data-scroll]') : null;
  if (!list) return false;
  // A slider or a text field moves by the browser's own hand.
  if ((t as Element).matches('input, select, textarea')) return true;
  for (let el = t as Element; ; el = el.parentElement!) {
    if (el.scrollHeight > el.clientHeight + 2 || el.scrollWidth > el.clientWidth + 2) return true;
    if (el === list) return false;
  }
}

/** Two taps this close together, in time (ms) and place (CSS px), are what a phone takes for "zoom in here". */
const TWICE_MS = 500;
const TWICE_PX = 48;
/** A finger that moved farther than this scrolled or dragged, and one that stayed longer than this held: no tap. */
const MOVED_PX = 12;
const HELD_MS = 700;
/** Here a second tap has a meaning of its own (it marks a word, puts the cursor), and the browser keeps it. */
const WRITING = 'textarea, select, [contenteditable=""], [contenteditable="true"], input:not([type="button"], [type="submit"], [type="reset"], [type="checkbox"], [type="radio"], [type="range"], [type="color"])';
const HELD_BACK = Symbol.for('fresnel-engine.quickTaps');

/**
 * Tapping fast doesn't zoom the page: a phone takes the second of two quick taps for "zoom in here", also on a button
 * and in spite of `user-scalable=no`, and there is no easy way back out. For any page: unlike {@link blockBrowserGestures}
 * it leaves scrolling, pinching and long presses alone. Every tap still counts, with one `click` each.
 *
 * Once per document however often it is called ({@link InputManager} does), and for as long as the page lives.
 */
export function stopQuickTapZoom(doc: Document | undefined = globalThis.document): void {
  const flags = doc as unknown as Record<symbol, boolean> | undefined;
  if (!doc?.addEventListener || flags![HELD_BACK]) return;
  flags![HELD_BACK] = true;
  let down: { id: number; x: number; y: number; at: number; start: Event } | null = null;
  let last: { x: number; y: number; at: number; count: number } | null = null;
  doc.addEventListener('touchstart', (e) => {
    const t = e.touches.length === 1 ? e.changedTouches[0] : null;
    down = t && { id: t.identifier, x: t.clientX, y: t.clientY, at: e.timeStamp, start: e };
  }, { passive: true, capture: true });
  // Not caught on the way in: a game that takes the touch for itself (`preventDefault`) has said what it means.
  doc.addEventListener('touchend', (e) => {
    const t = e.changedTouches[0], from = down;
    down = null;
    if (!from || e.touches.length > 0 || t?.identifier !== from.id
      || Math.hypot(t.clientX - from.x, t.clientY - from.y) > MOVED_PX || e.timeStamp - from.at > HELD_MS) {
      last = null;
      return;
    }
    const twice = last !== null && from.at - last.at < TWICE_MS && Math.hypot(t.clientX - last.x, t.clientY - last.y) < TWICE_PX;
    const count = twice ? last!.count + 1 : 1;
    last = { x: t.clientX, y: t.clientY, at: e.timeStamp, count };
    const el = e.target as HTMLElement | null;
    if (!twice || from.start.defaultPrevented || e.defaultPrevented || !e.cancelable || !el?.closest || el.closest(WRITING)) return;
    // Without its default the touch brings no click either, so the page gets one from here, and its double click.
    e.preventDefault();
    const say = (type: string) => el.dispatchEvent(standForBrowser(new MouseEvent(type, {
      bubbles: true, cancelable: true, composed: true, detail: count, view: doc.defaultView,
      clientX: t.clientX, clientY: t.clientY, screenX: t.screenX, screenY: t.screenY,
    })));
    say('click');
    if (count % 2 === 0) say('dblclick');
  }, { passive: false });
}
