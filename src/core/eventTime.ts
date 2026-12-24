/**
 * When an input event happened (`src/core/eventTime.ts`), on `performance.now()`'s clock.
 *
 * A handler runs when the main thread is free, not when the finger moved. Behind a long frame a quick tap's press and
 * release are both handled late, and by different amounts, so timing them with `performance.now()` in the handler
 * turns the tap into a long hold and it is dropped. The browser stamps the event itself; this returns that stamp.
 */
export function eventTime(e: Pick<Event, 'timeStamp'>, now: number = performance.now()): number {
  const t = e.timeStamp;
  // A stamp on another clock (an old browser's epoch time) or none at all: the handler's own time is the best there is.
  return Number.isFinite(t) && t > 0 && t <= now + 50 ? t : now;
}
