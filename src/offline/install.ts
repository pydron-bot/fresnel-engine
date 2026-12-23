/** `installing` while files are stored, `ready` when the game starts without a network, else `unavailable`. */
export type OfflineState = 'installing' | 'ready' | 'unavailable';

export interface OfflineStatus {
  state: OfflineState;
  /** A newer release is stored and starts on the next launch. */
  updateReady: boolean;
}

export interface OfflineOptions {
  /** The worker, relative to the page (default `./sw.js`, where the Vite plugin writes it). */
  worker?: string;
  /** What the worker controls (default `./`). */
  scope?: string;
  onChange?: (status: OfflineStatus) => void;
}

/**
 * Register the game's offline worker and follow its state. Call it once, as early as possible: a release downloaded
 * on an earlier visit starts here, before play, with one reload. A release that arrives later waits for the next
 * launch. The state is also on the page as `<html data-offline="…" data-update="ready">`.
 */
export async function installOffline(opts: OfflineOptions = {}): Promise<OfflineStatus> {
  const root = document.documentElement;
  const status: OfflineStatus = { state: 'unavailable', updateReady: false };
  const report = (state: OfflineState, updateReady = status.updateReady): void => {
    if (root.dataset.offline === state && status.updateReady === updateReady) return;
    status.state = state;
    status.updateReady = updateReady;
    root.dataset.offline = state;
    if (updateReady) root.dataset.update = 'ready';
    opts.onChange?.(status);
  };
  if (!('serviceWorker' in navigator) || !window.isSecureContext) {
    report('unavailable');
    return status;
  }
  report('installing');
  try {
    // This page came from a stored release. When another one takes over, whichever window asked for it, this page's files
    // are gone: start again. A first install takes over too, and has nothing to replace.
    if (navigator.serviceWorker.controller)
      navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
    const registration = await navigator.serviceWorker.register(opts.worker ?? './sw.js', {
      scope: opts.scope ?? './',
      updateViaCache: 'none',
    });
    // A release downloaded during an earlier visit is still waiting: a reload alone never lets it in.
    // Switch now, before play starts. One that arrives later waits for the next launch.
    if (registration.waiting && navigator.serviceWorker.controller) {
      registration.waiting.postMessage('activate-update');
      nudgeUntilSwitched(registration);
    }
    const refresh = (): void => {
      const update = !!(registration.waiting && registration.active);
      if (registration.active?.state === 'activated') report('ready', status.updateReady || update);
      else if (!registration.installing && !registration.waiting) report('unavailable');
    };
    const watch = (): void => {
      registration.installing?.addEventListener('statechange', refresh);
      refresh();
    };
    registration.addEventListener('updatefound', watch);
    watch();
    navigator.serviceWorker.addEventListener('controllerchange', refresh);
    void navigator.serviceWorker.ready.then(refresh);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && navigator.onLine) void registration.update().catch(() => {});
    });
  } catch (error) {
    report('unavailable');
    console.warn('Game offline installation unavailable', error);
  }
  return status;
}

/** How often, and for how long, the release that is leaving is given something to finish. */
const NUDGE_MS = 1500;
const NUDGES = 20;

/**
 * The browser switches releases when the old worker has nothing left to do. Chromium looks when the worker finishes
 * something, and can miss that moment while a page is loading: the new release then waits until the old one is next
 * asked for a file, which may be never. A message it ignores is something to finish.
 */
function nudgeUntilSwitched(registration: ServiceWorkerRegistration): void {
  let left = NUDGES;
  const timer = setInterval(() => {
    if (!registration.waiting || left-- === 0) clearInterval(timer);
    else navigator.serviceWorker.controller?.postMessage('nudge');
  }, NUDGE_MS);
}
