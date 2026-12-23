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

/** How long a launch waits for a stored release to take over, ms. It takes about one second. */
const SWITCH_MS = 4000;

/**
 * Register the game's offline worker and follow its state. Await it once, before the game loads anything: a release
 * downloaded on an earlier visit starts here, with one reload. Browsers let it in only when the old release has no
 * request left to answer, so a game that is already loading can keep it out. Without a stored release this returns at
 * once, and registering goes on behind the game. A release that arrives later waits for the next launch.
 *
 * The status that is returned keeps up with later changes. It is also on the page as
 * `<html data-offline="…" data-update="ready">`.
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
  const workers = navigator.serviceWorker;
  const scope = opts.scope ?? './';
  if (workers.controller) {
    // This page came from a stored release. When another one takes over, whichever window asked for it, this page's files
    // are gone: start again. A first install takes over too, and has nothing to replace.
    workers.addEventListener('controllerchange', () => location.reload(), {
      once: true,
    });
    // A release downloaded during an earlier visit is still waiting: a reload alone never lets it in.
    const stored = (await workers.getRegistration(scope).catch(() => undefined))?.waiting;
    if (stored) await letIn(stored);
  }
  void follow(opts.worker ?? './sw.js', scope, status, report);
  return status;
}

/** Ask a stored release to take over. The page starts again if it does; this returns if another window keeps it out. */
function letIn(stored: ServiceWorker): Promise<void> {
  return new Promise((done) => {
    navigator.serviceWorker.addEventListener('message', (event) => event.data === 'update-refused' && done());
    navigator.serviceWorker.startMessages();
    setTimeout(done, SWITCH_MS);
    stored.postMessage('activate-update');
  });
}

async function follow(
  worker: string,
  scope: string,
  status: OfflineStatus,
  report: (state: OfflineState, updateReady?: boolean) => void,
): Promise<void> {
  try {
    const registration = await navigator.serviceWorker.register(worker, {
      scope,
      updateViaCache: 'none',
    });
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
}
