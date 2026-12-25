import { installOffline } from 'fresnel-engine/offline';

/** Report readiness after registration. The first visit still requires a connection and HTTPS or localhost. */
export async function offlineStatus(label: HTMLElement) {
  const status = await installOffline({
    onChange(info) {
      label.textContent = info.updateReady
        ? 'Update on next visit'
        : info.state === 'ready'
          ? 'Saved offline'
          : info.state === 'installing'
            ? 'Saving offline…'
            : 'Online only';
    },
  });
  return status;
}
