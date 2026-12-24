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
 * Register the game's offline worker and follow its state. Call it once. The worker opens every launch with the newest
 * release it has stored whole; one that arrives during play waits for the next launch, and this page keeps its own
 * files. The state is also on the page as `<html data-offline="…" data-update="ready">`.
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
    else delete root.dataset.update;
    opts.onChange?.(status);
  };
  if (!('serviceWorker' in navigator) || !window.isSecureContext) {
    report('unavailable');
    return status;
  }
  report('installing');
  const workers = navigator.serviceWorker;
  // Only the worker knows which release opened this page: the browser may go on running an older release's worker.
  const askForUpdate = (): void => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = (event) => report(status.state, event.data === true);
    workers.controller?.postMessage('update-ready?', [port2]);
  };
  try {
    const registration = await workers.register(opts.worker ?? './sw.js', {
      scope: opts.scope ?? './',
      updateViaCache: 'none',
    });
    const refresh = (): void => {
      if (registration.waiting) askForUpdate();
      if (registration.active?.state === 'activated') report('ready');
      else if (!registration.installing && !registration.waiting) report('unavailable');
    };
    const watch = (): void => {
      registration.installing?.addEventListener('statechange', refresh);
      refresh();
    };
    registration.addEventListener('updatefound', watch);
    watch();
    workers.addEventListener('controllerchange', refresh);
    void workers.ready.then(refresh);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && navigator.onLine) void registration.update().catch(() => {});
    });
  } catch (error) {
    report('unavailable');
    console.warn('Game offline installation unavailable', error);
  }
  return status;
}
