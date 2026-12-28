import { CUSTOM_MAP_KEY, readMap } from '../curbside-city/workshop/roads';

import type { TownScene } from './townScenery';
interface TownPlayer extends TownScene {
  startRace(index: number): void;
}

export function startTown(query: URLSearchParams) {
  const text = sessionStorage.getItem(CUSTOM_MAP_KEY);
  if (!text) return;
  let town: ReturnType<typeof readMap>;
  try {
    town = readMap(text);
  } catch {
    return;
  }
  const race = town.content?.races?.[0];
  const host = window as unknown as { curbsideDemo?: TownPlayer; __fresnel?: { stats(): { frames: number } } };
  const raw = JSON.parse(text);
  if (raw.townModels?.length) {
    const lost: string[] = [];
    const tell = (text: string) => {
      const alert = document.createElement('button');
      alert.textContent = text;
      alert.style.cssText = 'position:fixed;z-index:10001;bottom:20%;left:10%;max-width:80%;padding:12px';
      alert.onclick = () => alert.remove();
      document.body.append(alert);
    };
    void import('./townScenery')
      .then(({ scenery }) => scenery(raw, (name) => lost.push(name.slice(0, 70))))
      .then((attach) => {
        let tries = 0;
        function mount() {
          if (host.curbsideDemo) attach(host.curbsideDemo);
          else if (++tries < 3600) requestAnimationFrame(mount);
        }
        mount();
        if (lost.length) tell('Cannot show ' + lost.join(', '));
      })
      .catch((e) => tell('Models unavailable · ' + String(e)));
  }
  let attempts = 0;
  const wait = () => {
    const game = host.curbsideDemo;
    if (!game || !host.__fresnel?.stats()?.frames) {
      if (++attempts < 3600) requestAnimationFrame(wait);
      return;
    }
    if (race && query.get('testdrive') === '1' && query.get('race') === race.id) {
      // Over the driving controls, under the game's cards and menus: it lay on the answers to a call.
      const b = document.createElement('button');
      b.textContent = 'Start ' + race.name;
      b.style.cssText =
        'position:fixed;top:calc(46% + 48px);left:env(safe-area-inset-left,0);z-index:30;min-height:44px;max-width:35vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;touch-action:manipulation;background:#152736;color:#ffcb55;border:1px solid #ffcb55;border-radius:0 10px 10px 0;padding:0 10px;font:600 14px system-ui';
      // A card closes as the finger lifts, and the browser then gives the click to what lies under it.
      let pressed = false;
      b.onpointerdown = () => (pressed = true);
      b.onclick = (e) => {
        if (e.detail && !pressed) return;
        game.startRace(0);
        b.remove();
      };
      document.body.append(b);
    }
  };
  wait();
}
