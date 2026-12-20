// This module is injected only into the dedicated production build.
export {};
const root = document.documentElement;
function setOfflineState(value: 'installing' | 'ready' | 'unavailable') {
  root.dataset.offline = value;
}

async function enableOffline() {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return setOfflineState('unavailable');
  setOfflineState('installing');
  try {
    const registration = await navigator.serviceWorker.register('./sw.js', {
      scope: './',
      updateViaCache: 'none',
    });
    function refresh() {
      if (registration.active?.state === 'activated') setOfflineState('ready');
      else if (!registration.installing && !registration.waiting) setOfflineState('unavailable');
      if (registration.waiting && registration.active) root.dataset.update = 'ready';
    }
    function watch() {
      registration.installing?.addEventListener('statechange', refresh);
      refresh();
    }
    registration.addEventListener('updatefound', watch);
    watch();
    navigator.serviceWorker.addEventListener('controllerchange', refresh);
    void navigator.serviceWorker.ready.then(refresh);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && navigator.onLine) void registration.update().catch(() => {});
    });
  } catch (error) {
    setOfflineState('unavailable');
    console.warn('TETHER offline installation unavailable', error);
  }
}

void enableOffline();
