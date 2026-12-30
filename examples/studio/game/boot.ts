import { scoreControl, type Score } from './score';
import { mount, script } from './folder';
import type { campaign, Family, Level, Menu, Exit } from './book';
import type { ModelTown } from '../townModels';

declare let studioLocal: Storage, studioSession: Storage;
type Host = ReturnType<typeof campaign>;
type Files = { gameScore: Score; gameMenus: (Menu & { assets: string[] })[]; gameLevel: Level };

// Keep overrides out of both the stock game and the browser's storage quota.
function storage(prefix: string, kind: 'local' | 'session', initial: Record<string, string>): Storage {
  let store: Storage | undefined;
  try {
    store = Reflect.get(window, kind + 'Storage');
  } catch {
    /* private folder */
  }
  const memory = new Map(Object.entries(initial));
  function keys() {
    const set = new Set(memory.keys());
    if (store)
      for (let i = 0; i < store.length; i++) {
        const k = store.key(i)!;
        if (k.startsWith(prefix)) set.add(k.slice(prefix.length));
      }
    return [...set];
  }
  return {
    get length() {
      return keys().length;
    },
    key: (i) => keys()[i] ?? null,
    getItem(k) {
      return memory.get(k) ?? store?.getItem(prefix + k) ?? null;
    },
    setItem(k, v) {
      if (!store || memory.has(k)) memory.set(k, String(v));
      else store.setItem(prefix + k, String(v));
    },
    removeItem(k) {
      memory.delete(k);
      store?.removeItem(prefix + k);
    },
    clear() {
      for (const k of keys()) this.removeItem(k);
    },
  };
}

export async function boot(family: Family) {
  const params = new URLSearchParams(location.search),
    n = Number(params.get('level'));
  const preview = params.has('preview');
  const files = window as unknown as Files;
  const hosts = preview ? (parent as unknown as { studioPreview: Host[] }).studioPreview : null;
  if (!hosts) await script('../settings.js');
  const menus = hosts?.map((h) => h.menu) ?? files.gameMenus;
  const part = menus.findIndex((m) => m.family === family);
  if (part < 0) throw Error('This game does not include this player.');
  const host = hosts?.[part],
    menu = menus[part],
    other = menus[1 - part];
  const prefixFile = part ? family + '-' : '';
  if (menu.family !== family || !Number.isInteger(n) || !menu.names[n]) throw Error('Unknown level.');
  let level: Level;
  if (host) level = await host.level(n);
  else {
    mount(files.gameMenus[part].assets);
    await script('../levels/' + prefixFile + n + '.js');
    level = files.gameLevel;
  }
  const local: Record<string, string> = {},
    session: Record<string, string> = {};
  if (family === 'curbside') {
    const town = level.map as ModelTown;
    const exit = level.exits.find((e) => String(e.road) === params.get('road'));
    if (exit) {
      const { heading, x, z } = exit;
      town.places.spawn = { heading, x: x + Math.sin(heading) * 6, z: z + Math.cos(heading) * 6 };
    }
    session['fresnel-curbside-custom-map'] = JSON.stringify({
      ...town,
      modelSources: undefined,
      townModels: undefined,
    });
  } else {
    local['tethered.maps'] = JSON.stringify({ ['custom:stage-' + n]: level.map });
    local['tethered.tuning'] = JSON.stringify(menu.weapons);
  }
  const prefix = 'studio/' + menu.save + '/' + family + '/' + (preview ? 'preview/' : 'play/');
  studioLocal = storage(prefix, 'local', local);
  studioSession = storage(prefix, 'session', session);
  document.title = menu.title + ' · ' + menu.names[n];
  function controls(position?: () => { x: number; z: number } | undefined) {
    const box = document.createElement('dialog');
    box.style.cssText =
      'margin:auto;background:#102032;color:white;border:1px solid #5c798e;border-radius:20px;padding:20px;width:min(340px,86vw);max-height:75dvh;overflow:auto;pointer-events:auto;font:600 17px system-ui';
    const go = (i: number, exit?: Exit) => {
      const url = new URL(location.href);
      url.searchParams.set('level', String(i));
      url.searchParams.delete('road');
      if (exit) url.searchParams.set('road', String(exit.road));
      if (family === 'tether') url.searchParams.set('map', 'custom:stage-' + i);
      location.replace(url);
    };
    function button(title: string, action: () => void, side = false) {
      const b = document.createElement('button');
      b.textContent = title;
      b.onclick = action;
      b.type = 'button';
      b.style.cssText =
        'display:block;pointer-events:auto;touch-action:manipulation;background:#102938eb;color:#90f2da;border:1px solid #6cb4b8;border-radius:15px;font:700 14px system-ui;min-height:44px;padding:8px 12px;' +
        (side
          ? 'position:fixed;left:max(8px,env(safe-area-inset-left));top:41%;z-index:5000;max-width:38vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap'
          : 'width:100%;margin:8px 0;');
      (side ? document.body : box).append(b);
      return b;
    }
    document.body.append(box);
    box.textContent = menu.title;
    button('Resume', () => box.close());
    if (menu.soundtrack) {
      const control = button('Play project sound', () => {});
      control.id = 'game-score';
      scoreControl(control, async () => {
        if (host) return host.score();
        await script('../' + prefixFile + 'score.js');
        return files.gameScore;
      });
    }
    if (other)
      button((other.family === 'tether' ? 'Arenas · ' : 'Towns · ') + other.names[other.first], () => {
        const dest = new URL('./' + other.family + '.html', location.href);
        dest.searchParams.set('map', other.family === 'tether' ? 'custom:stage-' + other.first : 'custom');
        dest.searchParams.set('level', String(other.first));
        dest.searchParams.set('play', '1');
        dest.searchParams.set('view', 'chase');
        if (preview) dest.searchParams.set('preview', '1');
        location.replace(dest.href);
      });
    menu.names.forEach((name, i) => button((i === n ? 'Restart · ' : '') + name, () => go(i)));
    if (!preview) button('Title screen', () => location.replace('../index.html'));
    for (const h of level.rooms ?? []) {
      button('Visit ' + (h.sign || h.kind) + ' · ' + h.id, async () => {
        try {
          const { visit } = await import('./visit');
          await visit(h);
        } catch {
          const error = document.createElement('p');
          error.textContent = 'This room could not open. Try closing other tabs.';
          error.role = 'alert';
          box.prepend(error);
        }
      });
    }
    const picker = button('☰ ' + menu.names[n], () => box.showModal(), true);
    picker.id = 'game-levels';
    if (family === 'curbside') {
      const style = document.createElement('style');
      style.textContent =
        'body:has(#dialogue:not([hidden])) :is(#game-road,#game-levels){visibility:hidden} #game-road,#game-levels{z-index:28!important}';
      document.head.append(style);
    }
    if (position && level.exits.length) {
      let nearest: Exit | undefined;
      const b = button(
        '',
        () => {
          if (nearest) go(nearest.to, nearest);
        },
        true,
      );
      b.id = 'game-road';
      b.style.top = 'calc(41% + 47px)';
      const update = () => {
        const p = position();
        nearest = p && level.exits.find((e) => Math.hypot(p.x - e.x, p.z - e.z) < 24);
        b.style.display = nearest ? 'block' : 'none';
        if (nearest) b.textContent = 'Drive to ' + menu.names[nearest.to];
      };
      update();
      setInterval(update, 300);
    }
  }
  return { level, controls };
}
