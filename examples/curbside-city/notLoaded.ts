/**
 * When a town can't start: its file refused or cut off (the downloads were tried again by then), or anything else thrown
 * on the way. The loading screen used to stay at its last percent for ever.
 */
import { showRendererLost } from '../../src/index';

/** One card over the loading screen. With the network away it goes on by itself once that is back. */
export function showNotLoaded(page: Pick<Window, 'document' | 'navigator' | 'addEventListener'>, name: string, why: unknown, again: () => void): void {
  const doc = page.document;
  // The graphics went on the way: their own card says so, or the page is starting again already.
  if (doc.getElementById('curbside-gpu-lost')) return;
  const offline = page.navigator.onLine === false;
  if (offline) page.addEventListener('online', again, { once: true });
  showRendererLost(doc, {
    id: 'curbside-not-loaded',
    title: `${name.toUpperCase()} DIDN’T LOAD`,
    text: offline
      ? 'There is no internet connection. The game goes on when it is back. Your cash and progress are saved.'
      : 'Something went wrong on the way. Check your connection, then try again. Your cash and progress are saved.',
    why: why instanceof Error ? why.message : String(why),
    actions: [{ label: 'TRY AGAIN', run: again }],
  });
}
