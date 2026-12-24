/** Installing TETHER: the button in the options, the card on the menu, and how much of the game is stored. */
import { InstallOffer, installSteps, offlineText, watchOffline } from '../../../../src/offline';

declare global {
  interface ImportMetaEnv {
    readonly TETHER_STANDALONE?: boolean;
  }
}

/** Call it as the page starts: the browser makes its own offer once, early. */
export function bindInstall(): void {
  // Only the game's own edition can be installed, not the engine's demo.
  if (!import.meta.env.TETHER_STANDALONE) return;
  const $ = (id: string) => document.getElementById(id)!;
  const offer = new InstallOffer('tether.install');
  const card = $('install-card');
  const steps = $('install-steps');
  const sync = () => {
    const { way, suggest } = offer;
    $('install-wrap').classList.toggle('hidden', !way);
    card.hidden = !suggest;
    if (suggest && way) $('install-how').innerHTML = installSteps(way);
    if (!way) steps.hidden = true;
  };
  offer.onChange(sync);
  sync();
  $('btn-install').addEventListener('click', () => {
    if (offer.way === 'prompt') return void offer.install();
    steps.innerHTML = offer.way ? installSteps(offer.way) : '';
    steps.hidden = !steps.hidden;
  });
  $('install-close').addEventListener('click', () => offer.dismiss());
  watchOffline((status) => {
    $('offline-state').textContent = ' · ' + offlineText(status) + (status.updateReady ? ' · a new version opens next time' : '');
  });
}
