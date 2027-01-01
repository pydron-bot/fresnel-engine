import { keyboardAccess } from './keyboard';
keyboardAccess();
/** Studio home: every editor and every project in this browser, Curbside and TETHER first. */
import { listDrafts } from '../../tools/editor/autosave';
import { listWorlds } from '../../tools/editor/worldStore';
import { draftKey } from '../../tools/editor/music/files';
import { isArchive } from './project/files';
import { projectsHome } from './project/homeList';
import {
  CURBSIDE_WORLDS,
  curbsideProjects,
  directorProjects,
  keptCopies,
  readGameMap,
  tetherProjects,
  tetherUnsaved,
  type StudioProject,
} from './projects';

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const status = (text: string) => (el('status').textContent = text);

function make<K extends keyof HTMLElementTagNameMap>(tag: K, text: string, className = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}
function link(text: string, href: string, className = 'button') {
  const a = make('a', text, className);
  a.href = href;
  return a;
}
// Reuse the editor destinations. Their descriptions and saved drafts stay further down.
for (const a of document.querySelectorAll<HTMLAnchorElement>('.tools h3 a')) {
  document.querySelector('.quickTools')!.append(link(a.textContent!, a.href));
}

function download(name: string, text: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** The TETHER designer keeps one unsaved session: opening another map and editing it takes its place. */
function guardTether(a: HTMLAnchorElement) {
  const replacing = a.search.length > 0;
  if (matchMedia('(pointer: coarse) and (max-width: 640px)').matches) {
    const url = new URL(a.href);
    url.searchParams.set('tools', '1');
    a.href = url.href;
  }
  if (!replacing) return;
  a.addEventListener('click', (e) => {
    const unsaved = tetherUnsaved(localStorage);
    if (unsaved && !confirm(`“${unsaved}” has unsaved changes, and editing another map replaces them. Open anyway?`)) e.preventDefault();
  });
}

function show(id: string, projects: StudioProject[], empty: string) {
  const items = projects.map((p) => {
    const li = document.createElement('li');
    const text = document.createElement('div');
    text.append(make('strong', p.name), make('small', p.detail));
    const row = make('div', '', 'row');
    if (p.edit) {
      const a = link('Edit', p.edit, 'button primary');
      a.setAttribute('aria-label', 'Edit ' + p.name);
      if (p.edit.includes('tethered/editor.html')) guardTether(a);
      row.append(a);
    }
    if (p.play) {
      const a = link('Play', p.play);
      a.setAttribute('aria-label', 'Play ' + p.name);
      a.onclick = (e) => {
        if (!p.handoff) return;
        try {
          sessionStorage.setItem(...p.handoff);
        } catch {
          e.preventDefault();
          status('This browser has no room to hand the map to the game. Export it, free some space and try again.');
        }
      };
      row.append(a);
    }
    if (p.file) {
      const { name, text: data, forGame } = p.file;
      const b = make('button', 'Export');
      b.setAttribute('aria-label', 'Export ' + p.name);
      b.onclick = () => {
        const { text: file, ask } = forGame?.() ?? { text: data, ask: undefined };
        if (!ask || confirm(ask)) download(name, file);
      };
      row.append(b);
    }
    li.append(text, row);
    return li;
  });
  el(id).replaceChildren(...(items.length || !empty ? items : [make('li', empty, 'empty')]));
}

function refreshLocal() {
  try {
    show('curbside-projects', curbsideProjects(localStorage), 'No Curbside maps yet. Pick a world to start one.');
    show('tether-projects', tetherProjects(localStorage), 'No TETHER maps yet. Start a new arena.');
    show('director-projects', directorProjects(localStorage), '');
    const score = localStorage.getItem(draftKey) ? [{ id: draftKey, name: 'Score draft', detail: 'Autosaved', edit: './music.html' }] : [];
    show('music-projects', [...score, ...keptCopies(localStorage, draftKey, 'Score')], '');
  } catch {
    status('This browser is blocking site storage, so projects can’t be listed or saved here. Export your work from each editor.');
  }
}
async function refreshDatabases() {
  const [scenes, worlds] = await Promise.allSettled([listDrafts('latest'), listWorlds()]);
  if (scenes.status === 'fulfilled' && scenes.value.main) {
    const { main, copies } = scenes.value;
    const extra = copies.length ? ` · ${copies.length} recovery ${copies.length === 1 ? 'copy' : 'copies'}` : '';
    show('scene-projects', [{ id: 'scene', name: main.name, detail: `${main.nodes} objects${extra}`, edit: './index.html?continue=1' }], '');
  }
  if (worlds.status === 'fulfilled')
    show(
      'world-projects',
      worlds.value.worlds
        .filter((w) => w.slot.startsWith('w-') || w.slot === 'imported')
        .map((w) => ({ id: w.slot, name: w.name, detail: `${w.tiles} tiles`, edit: './world.html?world=' + encodeURIComponent(w.slot) })),
      '',
    );
}

for (const [id, name] of CURBSIDE_WORLDS) el('curbside-new').append(link(name, './curbside.html?map=' + id));
for (const a of document.querySelectorAll<HTMLAnchorElement>('[data-tether]')) guardTether(a);

el('import').onclick = () => el('file').click();
el<HTMLInputElement>('file').onchange = async () => {
  const input = el<HTMLInputElement>('file');
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  if (await isArchive(file)) return void home.bring(file);
  try {
    if (file.size > 8e6) throw Error('Choose a map under 8 MB.');
    const map = readGameMap(await file.text());
    const old = map.replaces(localStorage);
    if (old && !confirm(`This replaces “${old}” in this browser. Export it first to keep a copy. Replace it?`)) return;
    map.store(localStorage);
    refreshLocal();
    status(`Imported “${map.name}” into ${map.game === 'curbside' ? 'Curbside' : 'TETHER'}.`);
  } catch (e) {
    status('Import failed. ' + (e as Error).message);
  }
};

status('');
const home = projectsHome(status);
document.documentElement.removeAttribute('data-opening');
refreshLocal();
void refreshDatabases();
// Back from an editor (possibly out of the page cache), or edited in another tab.
window.addEventListener('pageshow', (e) => {
  if (!e.persisted) return;
  refreshLocal();
  home.refresh();
  void refreshDatabases();
});
window.addEventListener('storage', refreshLocal);
