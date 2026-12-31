import { startWorlds } from './worldEditor';

/** The worlds that the road and town editor opens. Any other name is a tiled world. */
const drawn = ['roads', 'town', 'blank', 'dockside'];

/**
 * Start world.html: `?world=roads`, `town`, `blank` and `dockside` open the road and town editor. Both pages (this
 * folder's and Studio's) call it. An import for its side effects alone would not do: the package says it has none, so a
 * build leaves such an import out.
 */
export function openWorlds(): void {
  const roads = drawn.includes(new URLSearchParams(location.search).get('world') ?? '');
  void (roads ? import('./roadEditor').then((m) => m.startRoads()) : startWorlds())
    .then(() => document.documentElement.removeAttribute('data-opening'))
    .catch((error) => {
      console.error(error);
      document.getElementById('msg')!.textContent = String(error);
    });
}
