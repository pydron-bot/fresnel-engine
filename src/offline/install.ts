import { isInstalledApp } from './installOffer';

/** `installing` while files are stored, `ready` when the game starts without a network, else `unavailable`. */
export type OfflineState = 'installing' | 'ready' | 'unavailable';

export interface OfflineStatus {
  state: OfflineState;
  /** A newer release is stored and starts on the next launch. */
  updateReady: boolean;
  /** Bytes stored of `size`, the whole game. Both are 0 until they are known. */
  stored: number;
  size: number;
  /**
   * Why it is `unavailable`: no space left, the download broke off (it goes on with the next connection or launch), or
   * the browser can't: an address without HTTPS, a private window.
   */
  why?: 'full' | 'network' | 'unsupported';
}

export interface OfflineOptions {
  /** The worker, relative to the page (default `./sw.js`, where the Vite plugin writes it). */
  worker?: string;
  /** What the worker controls (default `./`). */
  scope?: string;
  onChange?: (status: OfflineStatus) => void;
}

/** What a worker says about its files. Workers built with an older engine say nothing. */
interface Report {
  stored?: number;
  total?: number;
  /** Nothing is missing. */
  whole?: boolean;
  failed?: 'full' | 'network';
}

/** After a first download that broke off with the game open and the network there (ms), and how often. */
const RETRY_AFTER = 15_000;
const RETRIES = 6;

/**
 * The page's own, from before the game started: a game that records what it adds to the page, to take it off with the
 * next map, would take these off as well when they are added while it plays.
 */
const listen = EventTarget.prototype.addEventListener;
const later = globalThis.setTimeout.bind(globalThis);

let current: OfflineStatus | null = null;
/** An event target, so a game that takes its listeners off the page when it changes maps takes these off, too. */
const changes = new EventTarget();

/**
 * Follow the state from anywhere in the game, such as a settings screen: called now, if `installOffline` has run, and
 * at every change. Returns a function that stops it.
 */
export function watchOffline(fn: (status: OfflineStatus) => void): () => void {
  const tell = (): void => void (current && fn(current));
  changes.addEventListener('change', tell);
  tell();
  return () => changes.removeEventListener('change', tell);
}

/** The state in a few plain words, with the game's size once it is known: `Ready to play offline · 64 MB`. */
export function offlineText(status: OfflineStatus): string {
  const mb = (bytes: number): string => `${Math.max(1, Math.round(bytes / 1e6))} MB`;
  const size = status.size ? ` · ${mb(status.size)}` : '';
  if (status.state === 'ready') return `Ready to play offline${size}`;
  if (status.state === 'installing') return status.size ? `Saving for offline play · ${mb(status.stored)} of ${mb(status.size)}` : 'Saving for offline play';
  if (status.why === 'full') return `Not enough space to play offline${size}`;
  return status.why === 'network' ? 'Saving for offline play stopped. It goes on when you are online' : 'This browser can’t save the game for offline play';
}

/**
 * Register the game's offline worker and follow its state. Call it once. The worker opens every launch with the newest
 * release it has stored whole; one that arrives during play waits for the next launch, and this page keeps its own
 * files. A download that broke off goes on with the next connection or launch, and files that went missing are fetched
 * again. An installed game asks the browser not to clear its files when space runs short. The state is also on the page
 * as `<html data-offline="…" data-update="ready">`.
 */
export async function installOffline(opts: OfflineOptions = {}): Promise<OfflineStatus> {
  const root = document.documentElement;
  const status: OfflineStatus = { state: 'unavailable', updateReady: false, stored: 0, size: 0 };
  current = status;
  const report = (change: Partial<OfflineStatus>): void => {
    const next = { ...status, why: undefined, ...change };
    if (root.dataset.offline && (Object.keys(next) as (keyof OfflineStatus)[]).every((key) => status[key] === next[key])) return;
    Object.assign(status, next);
    root.dataset.offline = status.state;
    if (status.updateReady) root.dataset.update = 'ready';
    else delete root.dataset.update;
    opts.onChange?.(status);
    changes.dispatchEvent(new Event('change'));
  };
  if (!('serviceWorker' in navigator) || !window.isSecureContext) {
    report({ why: 'unsupported' });
    return status;
  }
  report({ state: 'installing' });
  const workers = navigator.serviceWorker;
  // Only the worker knows which release opened this page: the browser may go on running an older release's worker.
  const askForUpdate = (): void => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = (event) => report({ updateReady: event.data === true });
    workers.controller?.postMessage('update-ready?', [port2]);
  };
  let registration: ServiceWorkerRegistration | undefined;
  let failed: Report['failed'];
  let checked = false;
  let tries = 0;
  /** Once a launch: how much is stored, and is it still all there? */
  const check = (): void => {
    if (checked) return;
    checked = true;
    if (isInstalledApp()) void navigator.storage?.persist?.().catch(() => {});
    for (const worker of [registration?.active, registration?.waiting]) {
      if (!worker) continue;
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = ({ data }: MessageEvent<Report>) => {
        if (data.failed) report({ state: 'unavailable', why: data.failed });
        else report({ state: data.whole ? 'ready' : 'installing', stored: data.stored, size: data.total });
      };
      worker.postMessage('offline?', [port2]);
    }
  };
  const refresh = (): void => {
    if (!registration) return;
    if (registration.waiting) askForUpdate();
    const mine = [registration.installing, registration.waiting, registration.active];
    // A page that was busy, or opened halfway through a download, finds the worker a step further than it left it.
    for (const worker of mine) if (worker) listen.call(worker, 'statechange', refresh);
    const coming = mine.some((worker) => worker && worker.state !== 'redundant');
    if (registration.active?.state === 'activated') {
      if (!checked) report({ state: 'ready' });
      check();
    } else if (!coming) {
      report({ state: 'unavailable', why: failed ?? 'network' });
      // Browsers end a download that takes minutes, and a server may have a bad moment.
      if (tries++ < RETRIES) later(again, RETRY_AFTER);
    }
  };
  const register = async (): Promise<void> => {
    try {
      const found = await workers.register(opts.worker ?? './sw.js', { scope: opts.scope ?? './', updateViaCache: 'none' });
      if (found !== registration) {
        registration = found;
        listen.call(registration, 'updatefound', refresh);
      }
      refresh();
    } catch (error) {
      // A browser that refuses to store anything, such as a private window in Firefox, says so here.
      const refused = error instanceof DOMException && error.name === 'SecurityError';
      report({ state: 'unavailable', why: refused ? 'unsupported' : 'network' });
      console.warn('Game offline installation unavailable', error);
    }
  };
  workers.addEventListener('message', ({ data }) => {
    const said = (data as { offline?: Report } | null)?.offline;
    if (!said) return;
    failed = said.failed;
    if (failed && status.state === 'unavailable') report({ state: 'unavailable', why: failed });
    // An update on its way changes nothing about the release that is stored.
    if (!said.failed && status.state !== 'ready' && !registration?.active) report({ state: 'installing', stored: said.stored, size: said.total });
  });
  workers.startMessages?.();
  workers.addEventListener('controllerchange', refresh);
  void workers.ready.then(refresh);
  function again(): void {
    if (document.visibilityState !== 'visible' || !navigator.onLine) return;
    const broken = status.state === 'unavailable' && status.why === 'network';
    if (registration?.active) {
      if (broken) {
        checked = false;
        check();
      }
      void registration.update().catch(() => {});
    } else if (broken) {
      report({ state: 'installing', stored: status.stored, size: status.size });
      void register();
    }
  }
  document.addEventListener('visibilitychange', again);
  window.addEventListener('online', again);
  await register();
  return status;
}
