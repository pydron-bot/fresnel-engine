import { CUSTOM_MAP_KEY, readMap } from '../curbside-city/workshop/roads';
import { densityForTown } from './curbsideDrive';

import type { TownScene } from './townScenery';
interface TownPlayer extends TownScene {
  traffic: { density: { moving: number; parked: number }; setDensity(moving: number, parked: number): void };
  crowd: { density: number; setDensity(n: number): void };
  startRace(index: number): void;
  pipeline: { tier: string };
}

export function startTown(query: URLSearchParams) {
  const text = sessionStorage.getItem(CUSTOM_MAP_KEY);
  if (!text) return;
  let town;
  try {
    town = readMap(text);
  } catch {
    return;
  }
  const cap = densityForTown(town);
  const race = town.content?.races?.[0];
  const host = window as unknown as { curbsideDemo?: TownPlayer; __fresnel?: { stats(): { frames: number } } };
  const raw = JSON.parse(text);
  if (raw.townModels?.length) {
    void import('./townScenery')
      .then(({ scenery }) => scenery(raw))
      .then((attach) => {
        let tries = 0;
        function mount() {
          if (host.curbsideDemo) attach(host.curbsideDemo);
          else if (++tries < 3600) requestAnimationFrame(mount);
        }
        mount();
      })
      .catch((e) => {
        const alert = document.createElement('button');
        alert.textContent = 'Model unavailable · ' + String(e);
        alert.style.cssText = 'position:fixed;z-index:10001;bottom:20%;left:10%;max-width:80%;padding:12px';
        alert.onclick = () => alert.remove();
        document.body.append(alert);
      });
  }
  let attempts = 0;
  const wait = () => {
    const game = host.curbsideDemo;
    if (!game || !host.__fresnel?.stats()?.frames) {
      if (++attempts < 3600) requestAnimationFrame(wait);
      return;
    }
    // Cap the active pools only. Never increase the number chosen by a phone or touch map-owned vehicles.
    function size(g: TownPlayer) {
      const { moving, parked } = g.traffic.density;
      if (moving > cap.moving || parked > cap.parked)
        g.traffic.setDensity(Math.min(cap.moving, moving), Math.min(cap.parked, parked));
      if (g.crowd.density > cap.crowd) g.crowd.setDensity(cap.crowd);
    }
    size(game);
    const monitor = setInterval(() => {
      if (host.curbsideDemo !== game) {
        clearInterval(monitor);
        return;
      }
      size(game);
    }, 1500);
    window.addEventListener('pagehide', () => clearInterval(monitor), { once: true });
    if (race && query.get('studio') === '1' && query.get('race') === race.id) {
      const b = document.createElement('button');
      b.textContent = 'Start ' + race.name;
      b.style.cssText =
        'position:fixed;top:calc(46% + 48px);left:env(safe-area-inset-left,0);z-index:10000;min-height:44px;max-width:35vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;touch-action:manipulation;background:#152736;color:#ffcb55;border:1px solid #ffcb55;border-radius:0 10px 10px 0;padding:0 10px;font:600 14px system-ui';
      b.onclick = () => {
        game.startRace(0);
        b.remove();
      };
      document.body.append(b);
    }
  };
  wait();
}
