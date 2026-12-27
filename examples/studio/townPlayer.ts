import { CUSTOM_MAP_KEY, readMap } from '../curbside-city/workshop/roads';
import { densityForTown } from './curbsideDrive';

import { dispatcher, type TownDispatch } from './townDispatch';
import type { TownScene } from './townScenery';
interface TownPlayer extends TownScene, TownDispatch {
  traffic: { density: { moving: number; parked: number }; setDensity(moving: number, parked: number): void };
  crowd: { density: number; setDensity(n: number): void };
  startRace(index: number): void;
  pipeline: { tier: string };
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
    if (town.content?.jobs?.length) {
      const update = dispatcher(game);
      const message = document.createElement('output');
      message.id = 'town-call';
      message.style.cssText =
        'position:fixed;top:26%;left:50%;transform:translateX(-50%);width:max-content;max-width:62vw;pointer-events:none;padding:6px 12px;border-radius:10px;color:#ffdf90;background:#0f1b29ef;font:600 14px/1.4 system-ui;text-align:center;z-index:10001';
      message.hidden = true;
      document.body.append(message);
      const tick = () => {
        if (host.curbsideDemo !== game) {
          message.remove();
          return;
        }
        const next = update();
        if (message.textContent !== next) {
          message.textContent = next;
          message.hidden = !next;
        }
        requestAnimationFrame(tick);
      };
      tick();
    }
    const monitor = setInterval(() => {
      if (host.curbsideDemo !== game) {
        clearInterval(monitor);
        return;
      }
      size(game);
      if (town.content?.jobs?.length) {
        const update = dispatcher(game);
        const message = document.createElement('output');
        message.id = 'town-call';
        message.style.cssText =
          'position:fixed;top:26%;left:50%;transform:translateX(-50%);width:max-content;max-width:62vw;pointer-events:none;padding:6px 12px;border-radius:10px;color:#ffdf90;background:#0f1b29ef;font:600 14px/1.4 system-ui;text-align:center;z-index:10001';
        message.hidden = true;
        document.body.append(message);
        const tick = () => {
          if (host.curbsideDemo !== game) {
            message.remove();
            return;
          }
          const next = update();
          if (message.textContent !== next) {
            message.textContent = next;
            message.hidden = !next;
          }
          requestAnimationFrame(tick);
        };
        tick();
      }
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
