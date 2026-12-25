import { drawLaunchImages, installOffline, offlineText, watchOffline } from 'fresnel-engine/offline';

/** Show the state of the download on a settings screen. The page needs the worker that `offlineApp` writes. */
export async function settingsLine() {
  const line = document.body.appendChild(document.createElement('p'));
  await installOffline({ worker: './sw.js' });
  const stop = watchOffline((status) => {
    line.textContent = offlineText(status);
  });
  const shown = line.textContent;
  stop(); // When the settings close.
  return { shown };
}

/** Give an iPhone or iPad a first picture before the game is added to the Home Screen. Elsewhere this does nothing. */
export async function firstPicture() {
  await drawLaunchImages({ background: '#101923' });
  return { pictures: document.querySelectorAll('link[rel="apple-touch-startup-image"]').length };
}
