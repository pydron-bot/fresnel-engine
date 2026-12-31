/**
 * When the phone closes the page. iOS ends a page that takes too much memory without a word to it, and opens it again by
 * itself: at the title, with the drive, the car and the stars gone (0.118.1, on the second crossing). So while somebody
 * plays on a phone or a tablet, where they are is written down every few seconds (the crossing's own hand-off,
 * `Crossing.snapshot`), and taken away again whenever the page goes the ordinary way: left, reloaded or put in the
 * background. What is still there when a page opens was left by one that was ended, and play goes on from it. Once: ended
 * again soon after, the game opens at the title, or a phone that can't hold a town would open it for ever.
 */
import type { DeviceInfo } from '../../src/index';
import { RECOVERY_WINDOW } from '../../src/index';
import type { Handoff, HandoffStores, WorldId } from './crossing';

export const PLAYING_KEY = 'curbside.playing';
/** When play was last taken up again after the page was ended. */
export const TAKEN_UP_KEY = 'curbside.takenUp';
/** Written this often, ms: what they lose at the most. */
export const KEEP_EVERY = 3000;

/** The larger store first: opened anew from the Home Screen, the game has no session of before. */
const each = (stores: HandoffStores, fn: (s: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>) => boolean | void): void => {
  for (const s of [stores.local, stores.session]) {
    try {
      if (s && fn(s)) return;
    } catch {
      // Blocked or full: the next store.
    }
  }
};

/** Is this a device that ends pages for their memory? */
export const endsPages = (d: Pick<DeviceInfo, 'isPhone' | 'isIPad'>): boolean => d.isPhone || d.isIPad;

/** Play as it is now (null: nothing to keep, as at the title). */
export function writePlay(h: Handoff | null, stores: HandoffStores, now = Date.now()): void {
  if (!h) return forgetPlay(stores);
  const text = JSON.stringify({ ...h, at: now });
  each(stores, (s) => (s.setItem(PLAYING_KEY, text), true));
}

/** The page goes the ordinary way. */
export function forgetPlay(stores: HandoffStores): void {
  each(stores, (s) => s.removeItem(PLAYING_KEY));
}

/** The play an ended page left behind for `world`, as text for `readHandoff`, or null. Read once. */
export function playLeftBehind(stores: HandoffStores, world: WorldId, now = Date.now()): string | null {
  let text: string | null = null, last = -Infinity;
  each(stores, (s) => {
    text ??= s.getItem(PLAYING_KEY);
    s.removeItem(PLAYING_KEY);
    last = Math.max(last, Number(s.getItem(TAKEN_UP_KEY)) || -Infinity);
  });
  if (!text || (now - last >= 0 && now - last < RECOVERY_WINDOW)) return null;
  try {
    if ((JSON.parse(text) as Handoff).to !== world) return null;
  } catch {
    return null;
  }
  each(stores, (s) => (s.setItem(TAKEN_UP_KEY, String(now)), true));
  return text;
}

/**
 * Write play down while the page is open and seen, and take it away when it goes the ordinary way. Once it is left it
 * writes no more: what a browser still tells a page on its way out (that it is hidden, or seen) wrote it back.
 */
export function keepPlayWhileOpen(d: { stores: HandoffStores; snapshot(): Handoff | null; /** Nothing of this page's to say just now. */ quiet(): boolean }, page: Pick<Window, 'addEventListener'> = window, doc: Pick<Document, 'addEventListener' | 'visibilityState'> = document): void {
  let left = false;
  const keep = (): void => {
    if (!left && doc.visibilityState !== 'hidden' && !d.quiet()) writePlay(d.snapshot(), d.stores);
  };
  const go = (): void => ((left = true), forgetPlay(d.stores));
  keep();
  setInterval(keep, KEEP_EVERY);
  page.addEventListener('pagehide', go);
  // (Back again as it was, from the browser's memory.)
  page.addEventListener('pageshow', (e) => {
    if (!(e as PageTransitionEvent).persisted) return;
    left = false;
    keep();
  });
  doc.addEventListener('visibilitychange', () => (doc.visibilityState === 'hidden' ? forgetPlay(d.stores) : keep()));
}
