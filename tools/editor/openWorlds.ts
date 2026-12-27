import { startWorlds } from './worldEditor';

/**
 * Start world.html: `?world=roads` is the road trial. Both pages (this folder's and Studio's) call it. An import for
 * its side effects alone would not do: the package says it has none, so a build leaves such an import out.
 */
export function openWorlds(): void {
  const roads = new URLSearchParams(location.search).get('world') === 'roads';
  void (roads ? import('./roadEditor').then((m) => m.startRoads()) : startWorlds()).catch((error) => {
    console.error(error);
    document.getElementById('msg')!.textContent = String(error);
  });
}
