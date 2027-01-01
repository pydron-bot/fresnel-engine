const STANDS_IN = Symbol.for('fresnel-engine.browserClick');

/** Mark a click we send in place of the browser's own, whose default was taken away (`stopQuickTapZoom`). */
export function standForBrowser<E extends Event>(e: E): E {
  (e as unknown as Record<symbol, boolean>)[STANDS_IN] = true;
  return e;
}

/**
 * Does this click come from a finger or a mouse, either from the browser or from what stands in for it? A button that
 * presses on touch eats this one, as the same press come again. A click made by a script isn't one.
 */
export function isBrowserClick(e: Event): boolean {
  return e.isTrusted || (e as unknown as Record<symbol, boolean>)[STANDS_IN] === true;
}
