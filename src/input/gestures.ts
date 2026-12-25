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
