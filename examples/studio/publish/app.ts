import { drawLaunchImages, fillHomeScreen, InstallOffer, installOffline, installSteps, offlineText } from '../../../src/offline';
import { button, tag } from '../director/ui';

/** The installable game: stored for play without a network, offered as an app, and whole on an iPhone's Home Screen. */
export function installable(cover: HTMLElement): void {
  if (!document.querySelector('link[rel="manifest"]')) return;
  const box = tag('div', '', 'app');
  const stored = tag('span');
  const steps = tag('p');
  const offer = new InstallOffer('studio:install:' + new URL('.', location.href).pathname);
  let asked = false;
  const install = button('Install', () => {
    if (offer.way === 'prompt') return void offer.install();
    asked = steps.hidden;
    if (!asked) offer.dismiss();
    draw();
  });
  function draw() {
    const { way } = offer;
    install.hidden = !way;
    steps.hidden = !way || way === 'prompt' || !(asked || offer.suggest);
    // The engine's own words, with its Share icon. Nothing from the project is in them.
    if (way) steps.innerHTML = installSteps(way);
  }
  offer.onChange(draw);
  draw();
  box.append(install, steps, stored);
  cover.append(box);
  fillHomeScreen();
  void drawLaunchImages();
  void installOffline({
    onChange: (status) => {
      stored.textContent = offlineText(status) + (status.updateReady ? '. An update is ready: it opens the next time.' : '');
    },
  });
}
