import './arena.css';
import { arenaPlan } from './plan.ts';
import { weaponTable } from './loadout.ts';
import { readRules, day, type ArenaRules, type ArenaLook } from './rules.ts';
import { readArena, arenaBytes, type Arena } from './file.ts';
import { publishedArena } from './publish.ts';
import { blankMap, docFromMap, type EditorDoc } from '../../tethered/src/editor/doc.ts';
import { STORAGE_KEY } from '../../tethered/src/editor/storage.ts';
import { MAPS } from '../../tethered/src/sim/map.ts';
import { slugify } from '../../tethered/src/sim/mapio.ts';
import type { EditorState } from '../../tethered/src/editor/state.ts';
import type { PlanView } from '../../tethered/src/editor/plan.ts';
import { keepOriginal } from '../../../src/core/storage.ts';

type Host = { st: EditorState; plan: PlanView; preview: { visible: boolean; setVisible(visible: boolean): void } };
type Draft = EditorDoc & ArenaRules;

function library() {
  const raw = localStorage.getItem(STORAGE_KEY) ?? '{}';
  try {
    const data = JSON.parse(raw);
    if (data && typeof data === 'object' && !Array.isArray(data)) return data as Record<string, unknown>;
  } catch {
    /* Preserve unreadable libraries before a new write. */
  }
  keepOriginal(localStorage, STORAGE_KEY, raw);
  return {};
}

export function mount({ st, plan, preview }: Host) {
  // The classic reader only returns geometry. Recover the file's extra settings on an explicit open.
  const picker = document.querySelector<HTMLSelectElement>('#map-select')!;
  function restore(id: string | null) {
    if (!id || st.dirty) return;
    const custom = id.startsWith('custom:');
    if (custom ? st.savedId !== id : !Object.hasOwn(MAPS, id)) return;
    try {
      const raw = custom ? library()[id] : MAPS[id]();
      if (!raw) return;
      const map = readArena(raw);
      if (!custom && st.doc.name !== map.name + ' copy') return;
      Object.assign(st.doc, readRules(map));
      if (custom && st.doc.authored) {
        for (const group of ['vehicles', 'relays'] as const) {
          const list = map[group];
          if (list && st.doc.authored[group]?.length === list.length)
            Object.assign(st.doc.authored, { [group]: list });
        }
      }
      st.setDoc(st.doc, true);
    } catch (e) {
      console.warn('Arena settings unavailable', e);
    }
  }
  picker.addEventListener(
    'change',
    () => {
      const id = picker.value;
      queueMicrotask(() => restore(id));
    },
    true,
  );
  restore(new URLSearchParams(location.search).get('map') ?? st.savedId);
  const launch = document.createElement('button');
  launch.id = 'ap-launch';
  launch.textContent = 'Arena tools';
  document.getElementById('topbar')!.prepend(launch);
  const panel = document.createElement('dialog');
  panel.id = 'arena-panel';
  panel.setAttribute('aria-label', 'Arena tools');
  panel.innerHTML = `<header><input aria-label="Arena name" maxlength="60"><button data-tab="plan">Plan</button><button data-tab="look">Look</button><button data-tab="weapons">Weapons</button><button data-close>Done</button></header>
 <section class="ap-plan"></section>
 <section class="ap-look" hidden><h2>Environment</h2>
 <label>Lighting<select data-look="night"><option value="false">Day</option><option value="true">Night</option></select></label>
 <label>Surface kit<select data-look="dressing"><option value="standard">Industrial</option><option value="array">Array</option></select></label>
 <label>Lane markings<input data-look="lanes" type="checkbox"></label>
 <label>Dark score<input data-look="darkScore" type="checkbox"></label>
 <label>Open-air sound<input data-look="openAir" type="checkbox"></label>
 <p>Stored with this arena. Return to the main designer to change walls, spawn points and lights.</p></section>
 <section class="ap-weapons" hidden></section>
 <footer><output role="status"></output><div class="ap-tools"><button data-new>New</button><button data-import>Import</button><input type="file" accept=".json,application/json" hidden>
 <button data-save>Save</button><button data-export>Export</button><button data-watch>Watch bots</button><button data-play>Play</button></div></footer>`;
  document.body.append(panel);
  panel.onkeydown = (e) => e.stopPropagation();
  const get = <T extends HTMLElement = HTMLButtonElement>(s: string) => panel.querySelector<T>(s)!;
  const say = (s: string) => {
    get('footer output').textContent = s;
  };
  const name = get<HTMLInputElement>('header input');
  const read = () => readRules(st.doc as Draft);
  const edit = (changes: ArenaRules) => st.change((d) => Object.assign(d, changes));
  const fit = arenaPlan(get('.ap-plan'), st, plan, say);
  const table = weaponTable(get('.ap-weapons'), read, (arsenal) => edit({ arsenal }));
  const settings = panel.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-look]');
  function refresh() {
    name.value = st.doc.name;
    const look = read().look ?? day;
    for (const input of settings) {
      const key = input.dataset.look as keyof ArenaLook;
      if (input instanceof HTMLInputElement) input.checked = !!look[key];
      else input.value = String(look[key]);
      input.onchange = () =>
        edit({
          look: {
            ...(read().look ?? day),
            [key]:
              input instanceof HTMLInputElement
                ? input.checked
                : key === 'dressing'
                  ? input.value
                  : input.value === 'true',
          },
        });
    }
  }
  name.onchange = () => {
    const value = name.value.trim();
    if (value)
      st.change((d) => {
        d.name = value;
        if (!st.savedId) d.id = 'custom:' + slugify(value);
      });
    name.value = st.doc.name;
  };
  const tabs = Array.from(panel.querySelectorAll<HTMLButtonElement>('[data-tab]'));
  function show(tab: string) {
    refresh();
    for (const b of tabs) {
      const on = b.dataset.tab === tab;
      get('.ap-' + b.dataset.tab).hidden = !on;
      b.setAttribute('aria-pressed', String(on));
    }
    if (tab === 'weapons') table();
    say(
      tab === 'plan'
        ? 'Choose an item, then tap the plan.'
        : tab === 'look'
          ? 'Appearance and sound'
          : 'Select a weapon to test its primary fire.',
    );
  }
  for (const b of tabs) b.onclick = () => show(b.dataset.tab!);
  let previewVisible = false;
  panel.onclose = () => preview.setVisible(previewVisible);
  launch.onclick = () => {
    previewVisible = preview.visible;
    preview.setVisible(false);
    panel.showModal();
    show('plan');
    fit();
  };
  get('[data-close]').onclick = () => panel.close();
  const action = (kind: string, run: () => unknown) => {
    get('[data-' + kind + ']').onclick = async () => {
      try {
        await run();
      } catch (e) {
        say((e as Error).message);
      }
    };
  };
  const discard = () => !st.dirty || confirm('Replace this unsaved draft?');
  function open(map: Arena) {
    st.selection.clear();
    st.issues = [];
    st.nav = null;
    st.test = null;
    st.savedId = null;
    st.dirty = true;
    st.setDoc(Object.assign(docFromMap(map), readRules(map)));
    plan.fit();
    show('plan');
    fit();
  }
  action('new', () => {
    if (!discard()) return;
    const taken = library();
    let n = 1;
    while (Object.hasOwn(taken, 'custom:new-arena-' + n)) n++;
    open(blankMap('custom:new-arena-' + n, 'New Arena ' + n));
    name.focus();
    name.select();
  });
  const file = get<HTMLInputElement>('input[type=file]');
  action('import', () => file.click());
  file.onchange = async () => {
    const f = file.files?.[0];
    file.value = '';
    if (!f) return;
    try {
      if (f.size > arenaBytes) throw Error('Choose a map under 2 MiB.');
      const map = readArena(await f.text());
      if (!map.id.startsWith('custom:')) map.id = 'custom:' + slugify(map.name);
      if (discard()) open(map);
    } catch (e) {
      say((e as Error).message);
    }
  };
  function serialize() {
    const data = JSON.stringify({ ...st.built.map, ...read() });
    readArena(data);
    return data;
  }
  action('export', () => {
    const text = serialize();
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    link.download = slugify(st.doc.name) + '.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    say('Exported ' + link.download);
  });
  function save(play = false) {
    const data = serialize();
    if (play) publishedArena(data);
    const all = library(),
      id = st.doc.id;
    if (Object.hasOwn(all, id) && id !== st.savedId) {
      if (!confirm('Replace ' + id + ' in this browser?')) return;
      try {
        readArena(all[id]);
      } catch {
        keepOriginal(localStorage, STORAGE_KEY, JSON.stringify(all));
      }
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...all, [id]: JSON.parse(data) }));
    const group = picker.querySelector('optgroup');
    if (group) {
      const item = Array.from(group.children).find((o) => (o as HTMLOptionElement).value === id);
      const option = new Option(st.doc.name + '  [' + id.slice('custom:'.length) + ']', id);
      if (item) item.replaceWith(option);
      else {
        group.querySelector('option:disabled')?.remove();
        group.append(option);
      }
    }
    st.savedId = id;
    st.dirty = false;
    st.emit('doc');
    say('Saved ' + st.doc.name);
    return id;
  }
  action('save', () => save());
  for (const kind of ['watch', 'play'])
    action(kind, () => {
      const id = save(true);
      if (!id) return;
      const u = new URL('./index.html', location.href);
      u.searchParams.set('map', id);
      if (kind === 'watch') u.searchParams.set('watch', '1');
      if (!window.open(u, 'tether-playtest')) say('Allow pop-ups to open the game.');
    });
}
mount((window as unknown as { __editor: Host }).__editor);
