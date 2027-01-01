import { checkpoint, watchVersions } from './versions';
import { keyboardAccess } from '../keyboard';
keyboardAccess();
/** One project: what is in it, what in it is broken and how to mend that, and what else this browser holds. */
import {
  assetOf,
  documentOf,
  entryOf,
  IndexedProjectBackend,
  isBroken,
  parseProjectRef,
  projectRef,
  ProjectError,
  projectUnpacker,
  runAssetPipeline,
  unpackCampaign,
  type CampaignProjectDocument,
  type GameProject,
  type ProjectRecovery,
  type ProjectRef,
  type ProjectReference,
  type ProjectSave,
} from 'fresnel-engine/experimental';
import { CUSTOM_MAP_KEY } from '../../curbside-city/workshop/roads';
import { isPlaceId } from '../../curbside-city/places/ids';
import { shippedMap, studioEditors, type EditorWork } from './editors';
import { addFile, FILE_TYPES } from './files';
import { studioExtensions } from './components';
import { workspaceStore } from './kinds';
import { canUseFolders, exportFile, folderOf, saveFolder } from './portable';
import { ask, button, choose, make, pickFile, size, when, type Choice } from './sheet';
import { StudioSync, type SyncConflict, type SyncReport } from './sync';

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const say = (text: string) => (el('status').textContent = text);
const store = workspaceStore(new IndexedProjectBackend());
const sync = new StudioSync(store, studioEditors);
const label = (kind: string) => store.kinds.label(kind);
const a = (word: string) => (/^[aeiou]/.test(word) ? 'an ' : 'a ') + word;
const PLAY = '../curbside-city/index.html?map=custom&play=1&view=chase&studio=1';

let project: GameProject;
let report: SyncReport = { updated: [], conflicts: [], loose: [], elsewhere: [], notes: [] };
let references: ProjectReference[] = [];
/** What happened that nobody asked for, until it is read. */
const notices: string[] = [];

// ---- doing things ----------------------------------------------------------------------------
let busy = false;
/** One thing at a time, with its outcome in the status line, and the page drawn again whatever happens. */
async function act(work: () => Promise<string | void>) {
  if (busy) return;
  busy = true;
  document.body.classList.add('busy');
  say('');
  try {
    const done = await work();
    if (done) say(done);
  } catch (e) {
    say((e as Error).message);
    if (!(e instanceof ProjectError)) console.warn(e);
  }
  busy = false;
  document.body.classList.remove('busy');
  await draw();
}
function noteSave(save: ProjectSave) {
  notices.push(...save.notes);
  for (const c of save.conflicts) notices.push(`“${c.name}” was changed in another tab too. Both versions are in the project: yours is called “${project.manifest.documents[c.copy]?.name ?? c.name}”.`);
}
const commit = async (what: string, change: Parameters<GameProject['commit']>[1]) => noteSave(await project.commit(what, change));

async function pull() {
  report = await sync.pull(project);
  for (const u of report.updated) notices.push(`“${u.name}” was changed in the ${u.editor} editor. The project has the new version now.`);
  notices.push(...report.notes);
}
const add = (slots: string[]) =>
  act(async () => {
    const { added, problems } = await sync.add(project, slots);
    notices.push(...problems);
    await pull();
    return added.length === 1 ? `Added “${added[0].name}”.` : added.length ? `Added ${added.length} things. They also stay in their editors.` : undefined;
  });
/** The page of the editor that now holds a document, or nothing when it was not opened. */
async function checkOut(id: string): Promise<string | undefined> {
  let over: EditorWork | undefined;
  for (;;) {
    const r = await sync.open(project, id, over);
    if ('url' in r) return r.url;
    if ('conflict' in r) {
      await pull();
      throw Error(`“${r.conflict.name}” was changed here and in the ${r.conflict.editor} editor. Choose which one to keep first.`);
    }
    const { held } = r;
    const go = await choose(`The ${held.editor} editor holds “${held.name}”`, 'It is in no project, and opening this takes its place there.', [
      { label: 'Add it to this project, then open', value: 'add' },
      { label: 'Replace it', note: 'This can’t be undone', value: 'replace', danger: true },
    ]);
    if (!go) return undefined;
    if (go === 'replace') {
      over = held;
      continue;
    }
    const { problems } = await sync.add(project, [held.slot]);
    if (problems.length) throw Error(problems[0]);
  }
}
const open = (id: string) =>
  act(async () => {
    const url = await checkOut(id);
    if (url) location.assign(url);
  });

/** Without an editor of their own: they open in the workspace. */
const workspaceKinds = ['entities', 'hud', 'motion', 'model-setup', 'behavior', 'logic'];
const playable = ['curbside-map', 'tether-map', 'campaign'];
const play = (id: string) =>
  act(async () => {
    await checkpoint(project, 'Play');
    const kind = documentOf(project.manifest, id)!.kind;
    if (kind === 'tether-map') {
      const url = await checkOut(id);
      if (url) location.assign(url.replace('editor.html', 'index.html'));
      return;
    }
    const data = await project.read<CampaignProjectDocument>(id);
    let map: unknown = data;
    if (kind === 'campaign') {
      if (!data.map) throw Error('This campaign has no map. Open it in Director and give it one.');
      const r = parseProjectRef(data.map)!;
      const from = projectUnpacker(project);
      map = r.dependency && isPlaceId(r.name) ? await shippedMap(r.name) : await from.document(data.map);
      const url = await checkOut(id);
      if (!url) return;
      const world = new URL(url, location.href).searchParams.get('map');
      sessionStorage.setItem('director:play', JSON.stringify({ project: await unpackCampaign(data, from), selected: 0, campaign: true, debug: false, world }));
    }
    sessionStorage.setItem(CUSTOM_MAP_KEY, JSON.stringify(map));
    location.assign(PLAY + (kind === 'campaign' ? '&director=1' : ''));
  });

// ---- menus -----------------------------------------------------------------------------------
const usedBy = (id: string) => references.filter((r) => r.target === id && r.from !== id);
const nameOf = (id: string | null) => (id === null ? 'the start' : `“${entryOf(project.manifest, id)?.name ?? ''}”`);
const listed = (names: string[]) => (names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', '));

async function menu(id: string) {
  const e = entryOf(project.manifest, id)!;
  const isDocument = !('bytes' in e);
  const users = [...new Set(usedBy(id).map((r) => nameOf(r.from)))];
  const starts = project.manifest.entry && parseProjectRef(project.manifest.entry)?.id === id;
  const choices: Choice<string>[] = [{ label: 'Rename', value: 'rename' }];
  if (isDocument && e.kind !== 'model-setup') choices.push({ label: 'Duplicate', value: 'duplicate' });
  choices.push({ label: 'Move to a folder', note: e.path, value: 'move' });
  if (isDocument && playable.concat('scene', 'world', 'entities', 'studio-mission','studio-story').includes(e.kind) && !starts) choices.push({ label: 'Start the game here', value: 'start' });
  if (!isDocument) choices.push({ label: 'Replace the file', note: 'Everything that uses it gets the new one', value: 'replace' });
  choices.push({ label: 'Remove from the project', note: users.length ? `${listed(users)} will miss it` : 'You can undo it', value: 'remove', danger: true });
  const what = await choose(e.name, users.length ? `Used by ${listed(users)}.` : 'Nothing in the project uses it.', choices);
  if (what === 'rename') {
    const name = await ask('Rename', 'Name', e.name, 'Rename');
    if (name) await act(() => commit(`Renamed “${e.name}”`, (d) => d.rename(id, name)));
  } else if (what === 'duplicate') await act(() => commit(`Duplicated “${e.name}”`, (d) => void d.duplicate(id)));
  else if (what === 'move') {
    const folder = await ask('Move to a folder', 'Folder, such as Worlds/Harbor', e.path.slice(0, Math.max(0, e.path.lastIndexOf('/'))), 'Move', true);
    if (folder !== undefined) await act(() => commit(`Moved “${e.name}”`, (d) => d.move(id, folder)));
  } else if (what === 'start') await act(() => commit(`The game starts with “${e.name}”`, (d) => d.set({ entry: projectRef(e.kind, id) })));
  else if (what === 'replace') await replaceFile(id, e.kind);
  else if (what === 'remove') await act(async () => {
    await commit(`Removed “${e.name}”`, (d) => d.remove(id));
    return `Removed “${e.name}”. Undo brings it back.`;
  });
}
const extension = (kind: string) => (kind === 'audio' ? 'wav' : 'glb');
async function replaceFile(id: string, kind: string) {
  const file = await pickFile('.' + extension(kind));
  if (!file) return;
  if (kind === 'model') return act(async () => (await import('../motion/review')).replaceModel(project, id, file));
  const name = file.name.replace(/\.[^.]+$/, '');
  await act(() => commit(`New file for “${entryOf(project.manifest, id)?.name ?? name}”`, async (d) => d.replaceAsset(id, await file.arrayBuffer(), extension(kind), { kind, name })));
}

/** Every way to mend one broken reference, wherever it is used. */
async function mend(ref: ProjectRef, where: ProjectReference[]) {
  const r = parseProjectRef(ref)!;
  const { state, name } = where[0];
  const what = label(r.kind);
  type Mend = { back: true } | { file: true } | { needs: string } | { to: ProjectRef } | { out: true };
  const choices: Choice<Mend>[] = [];
  const asset = store.kinds.assets.has(r.kind);
  if (r.dependency && store.dependencies[r.dependency]?.name(r.kind, r.name!) !== undefined) choices.push({ label: `Take it from ${r.dependency === 'tether' ? 'TETHER' : 'Curbside'}`, note: 'The project will need the game', value: { needs: r.dependency } });
  if (state === 'missing' && (await project.lost(r.id))) choices.push({ label: 'Bring it back', note: 'As it was when it was removed', value: { back: true } });
  if (state === 'missing' && asset && !r.dependency) choices.push({ label: 'Choose a file', value: { file: true } });
  for (const [id, e] of Object.entries(asset ? project.manifest.assets : project.manifest.documents))
    if (e.kind === r.kind) choices.push({ label: `Use “${e.name}” instead`, value: { to: projectRef(r.kind, id) } });
  choices.push({ label: 'Do without it', note: r.kind === 'model' ? 'Its objects stay, as plain boxes' : `Leaves the ${what} out`, value: { out: true }, danger: true });
  const how = await choose(name ? `“${name}”` : `A missing ${what}`, `${[...new Set(where.map((x) => nameOf(x.from)))].join(', ')} ${where.length > 1 ? 'need' : 'needs'} ${a(what)} that is not here.`, choices);
  if (!how) return;
  if ('file' in how) return replaceFile(r.id, r.kind);
  await act(async () => {
    await commit(`Mended “${name || what}”`, async (d) => {
      if ('needs' in how) d.needs(how.needs);
      else if ('back' in how) await d.bringBack(r.id);
      else for (const from of new Set(where.map((x) => x.from))) await d.repoint(from, ref, 'to' in how ? how.to : undefined);
    });
    return 'Mended.';
  });
}

const settle = (c: SyncConflict, choice: 'editor' | 'project' | 'both') =>
  act(async () => {
    await sync.settle(project, c, choice);
    await pull();
    return choice === 'both' ? 'Both versions are in the project now.' : 'Settled. The other version is one undo away.';
  });

async function more() {
  const link = await folderOf(project);
  const choices: Choice<string>[] = [
    { label: 'Rename', value: 'rename' },
    { label: 'Check web export', note: 'Check a playable ZIP or HTML file on this device', value: 'preflight' },
  ];
  if (canUseFolders()) {
    if (link) choices.push({ label: `Save to “${link.handle.name}”`, note: 'Also takes in what changed there', value: 'folder' });
    choices.push({ label: link ? 'Save to another folder' : 'Save to a folder', note: 'For Git, or to edit the files with other programs', value: 'another' });
  }
  choices.push({ label: 'Duplicate', value: 'duplicate' }, { label: 'Delete', note: 'You can bring it back from Studio home for 30 days', value: 'delete', danger: true });
  const what = await choose(project.manifest.name, '', choices);
  if (what === 'preflight') {
    const file = await pickFile('.zip,.html,.htm');
    if (file) await act(async () => (await import('../publish/dialog')).inspectDownload(file));
  } else if (what === 'rename') {
    const name = await ask('Rename the project', 'Name', project.manifest.name, 'Rename');
    if (name) await act(() => commit('Renamed the project', (d) => d.set({ name })));
  } else if (what === 'folder' || what === 'another')
    await act(async () => {
      const done = await saveFolder(project, what === 'another');
      if (!done) return;
      notices.push(...done.notes);
      return `Saved to the folder “${done.folder}”.`;
    });
  else if (what === 'duplicate')
    await act(async () => {
      const copy = await store.copy(project.contents());
      location.assign('?id=' + copy.id);
    });
  else if (what === 'delete')
    await act(async () => {
      await store.remove(project.id);
      location.assign('./home.html');
    });
}

// ---- drawing ---------------------------------------------------------------------------------
function item(title: string, detail: string, buttons: HTMLElement[], badge = '') {
  const li = make('li');
  const text = make('div');
  const strong = make('strong', title);
  if (badge) strong.append(' ', make('span', badge, 'badge'));
  text.append(strong);
  if (detail) text.append(make('small', detail));
  const row = make('div', '', 'row');
  row.append(...buttons);
  li.append(text, row);
  return li;
}
function card(title: string, note: string, className = '') {
  const s = make('section', '', 'card ' + className);
  s.append(make('h2', title));
  if (note) s.append(make('p', note, 'note'));
  return s;
}
const list = (...items: HTMLElement[]) => {
  const ul = make('ul');
  ul.append(...items);
  return ul;
};
const GROUPS: [string, string[]][] = [
  ['Maps and worlds', ['curbside-map', 'tether-map', 'tether-session', 'world']],
  ['Stories', ['studio-story']],
  ['Missions', ['campaign', 'studio-mission']],
  ['Scenes and prefabs', ['scene', 'entities', 'prefab']],
  ['Interfaces', ['hud']],
  ['Behaviors', ['behavior','logic']],
  ['Motion and models', ['motion','model-setup']],
  ['Music', ['music']],
  ['Mixes', ['studio-mix']],
];

function drawNotices() {
  const out: HTMLElement[] = [];
  const code=Object.values(project.manifest.documents).filter(d=>d.kind==='behavior');
  if(code.length)out.push(make('p','Project code · '+code.map(d=>d.name).join(', ')+'. Opening files does not run code. Play asks about each new version.','notice'));
  for (const text of notices) {
    const p = make('div', '', 'notice');
    p.append(make('p', text), button('OK', () => (notices.splice(notices.indexOf(text), 1), drawNotices()), 'Dismiss'));
    out.push(p);
  }
  el('notices').replaceChildren(...out);
}
const stepBack = () =>
  act(async () => {
    const what = project.undoLabel;
    if (!what) return;
    return (await project.undo()) ? `Undone: ${what}` : 'Another tab changed this project just now. Look at it first, then undo.';
  });
const stepForward = () =>
  act(async () => {
    const what = project.redoLabel;
    if (!what) return;
    return (await project.redo()) ? `Done again: ${what}` : 'Another tab changed this project just now. Look at it first, then redo.';
  });
const mix = (id?: string) => act(async () => (await import('../desk/desk')).soundDesk(project, id));
const stories = (id?:string) => act(async () => (await import('../mission/storyEditor')).stories(project,id));
const missions = (id?: string) => act(async () => (await import('../mission/editor')).missions(project, id));
async function publishGame() {
  // Finish the export check before the repair sheet starts its own project transaction.
  let missing: ProjectRef | undefined;
  await act(async () => {
    say('Preparing the game…');
    try {
      return await (await import('../publish/dialog')).publish(project, (ref) => { missing = ref; });
    } finally {
      say('');
    }
  });
  if (!missing) return;
  const where = references.filter(r => r.ref === missing && isBroken(r));
  if (where.length) await mend(missing, where);
}
function drawActions() {
  const undo = button('Undo', stepBack, `Undo: ${project.undoLabel ?? 'nothing'}`);
  const redo = button('Redo', stepForward, `Redo: ${project.redoLabel ?? 'nothing'}`);
  undo.disabled = !project.undoLabel;
  redo.disabled = !project.redoLabel;
  const start = project.manifest.entry && parseProjectRef(project.manifest.entry);
  const first = start && !start.dependency && documentOf(project.manifest, start.id);
  el('actions').replaceChildren(
    button('Edit in Studio', () => location.assign('./shell.html?id=' + project.id), '', 'primary'),
    ...(start && first && playable.includes(first.kind) ? [button('Play', () => play(start.id), `Play ${first.name}`, 'primary')] : []),
    button('Whole game', () => act(async () => (await import('../game/panel')).openGame(project, checkOut))),
    button('Publish game', publishGame, '', 'publish'),
    button('Export ZIP', () => act(async () => `Exported as ${await exportFile(project)}.`), 'Export'),
    button('Missions', () => missions()),
    button('Stories', () => stories()),
    button('Sound desk', () => mix()),
    undo,
    redo,
    button('Versions', () => act(async () => {
      const { historyPanel } = await import('./historyPanel');
      if (await historyPanel(project)) return 'Earlier version restored. Undo returns to the previous project.';
      await project.refresh();
    })),
    button('Teamwork', () => act(async () => (await import('../team/panel')).teamwork(project))),
    button('Extensions', () => act(async () => (await import('./extensionPanel')).extensionPanel(project))),
    button('More', more),
  );
  el('saved').textContent = `${project.undoLabel ?? 'New project'} · saved ${when(project.savedAt)}`;
}
async function drawContents() {
  const { manifest } = project;
  const out: HTMLElement[] = [];
  for (const c of report.conflicts) {
    const s = card(`Which “${c.name}”?`, `It was changed here and in the ${c.editor} editor since they last agreed. Nothing is lost, whichever you choose.`, 'warn');
    const row = make('div', '', 'row');
    row.append(
      button(`Use the ${c.editor} editor’s`, () => settle(c, 'editor')),
      button('Keep the project’s', () => settle(c, 'project')),
      button('Keep both', () => settle(c, 'both')),
    );
    s.append(row);
    out.push(s);
  }
  const broken = new Map<ProjectRef, ProjectReference[]>();
  for (const r of references) if (isBroken(r)) broken.set(r.ref, [...(broken.get(r.ref) ?? []), r]);
  if (broken.size) {
    const s = card(broken.size === 1 ? 'Something is missing' : `${broken.size} things are missing`, 'The rest of the project works. Mend these before you share it.', 'warn');
    s.id = 'broken';
    s.append(
      list(
        ...[...broken].map(([ref, where]) => {
          const name = where[0].name ? `“${where[0].name}”` : `A ${label(where[0].kind)}`;
          const why = where[0].state === 'wrong-kind' ? `is not ${a(label(where[0].kind))}` : where[0].state === 'unavailable' ? 'comes from a game this project does not list' : `is gone (${label(where[0].kind)})`;
          return item(`${name} ${why}`, `Used by ${listed([...new Set(where.map((r) => nameOf(r.from)))])}`, [button('Mend', () => mend(ref, where), `Mend ${name}`, 'primary')]);
        }),
      ),
    );
    out.push(s);
  }
  if (report.loose.length) {
    const s = card('Not in this project yet', 'Work this browser’s editors hold. Adding it changes nothing in the editors.');
    s.id = 'loose';
    const good = report.loose.filter((w) => !w.problem);
    if (good.length > 1) s.append(button(`Add all ${good.length}`, () => add(good.map((w) => w.slot)), '', 'primary wide'));
    s.append(list(...report.loose.map((w) => item(w.name, w.problem ? `${w.detail} · ${w.problem} It stays where it is.` : w.detail, w.problem ? [] : [button('Add', () => add([w.slot]), `Add ${w.name}`)]))));
    out.push(s);
  }

  const start = manifest.entry && parseProjectRef(manifest.entry);
  const known = new Set(GROUPS.flatMap(([, kinds]) => kinds));
  const documents = Object.entries(manifest.documents).sort(([, x], [, y]) => x.name.localeCompare(y.name));
  const groups: [string, string[]][] = [...GROUPS, ['Other', [...new Set(documents.map(([, d]) => d.kind))].filter((k) => !known.has(k))]];
  const box = card('In this project', '');
  box.id = 'documents';
  for (const [title, kinds] of groups) {
    const items: HTMLElement[] = [];
    for (const [id, d] of documents.filter(([, x]) => kinds.includes(x.kind))) {
      const ext = studioExtensions.find(e => e.document.kind === d.kind);
      const buttons = [
        ...(d.kind === 'studio-mix' ? [button('Edit', () => mix(id), 'Edit ' + d.name)] : []),
        ...(d.kind === 'studio-story' ? [button('Edit', () => stories(id), 'Edit ' + d.name)] : []),
        ...(d.kind === 'studio-mission' ? [button('Edit', () => missions(id), 'Edit ' + d.name)] : []),
        ...(ext ? [button('Edit', () => act(async () => (await import('./extensionPanel')).settings(project, ext, id)), 'Edit ' + d.name)] : []),
        ...(sync.editorFor(d.kind) ? [button('Open', () => open(id), `Open ${d.name}`)] : workspaceKinds.includes(d.kind) ? [button('Open', () => location.assign(`./shell.html?id=${project.id}&doc=${id}`), `Open ${d.name}`)] : []),
        ...(playable.includes(d.kind) ? [button('Play', () => play(id), `Play ${d.name}`)] : []),
        button('⋯', () => menu(id), `More for ${d.name}`, 'dots'),
      ];
      items.push(item(d.name, (await project.describe(id)) || label(d.kind), buttons, start?.id === id ? 'Start' : ''));
    }
    if (items.length) box.append(make('h3', title), list(...items));
  }
  const files = Object.entries(manifest.assets).sort(([, x], [, y]) => x.name.localeCompare(y.name));
  if (files.length)
    box.append(
      make('h3', 'Models and recordings'),
      list(
        ...files.map(([id, f]) => {
          const n = usedBy(id).length;
          return item(f.name, `${label(f.kind)} · ${size(f.bytes)} · ${n ? `used ${n === 1 ? 'once' : n + ' times'}` : 'not used'}`, [button('⋯', () => menu(id), `More for ${f.name}`, 'dots')]);
        }),
      ),
    );
  if (!documents.length && !files.length)
    box.append(make('p', report.loose.length ? 'Nothing yet. Add what you have above, or a file.' : 'Choose Stories for Beacon Pass. For Park walk, choose Edit in Studio, then New.', 'empty'));
  box.append(
    button('Add a file', async () => {
      const file = await pickFile(FILE_TYPES);
      if (file) await act(async () => `Added “${(await addFile(project, file)).name}”.`);
    }, '', 'wide'),
    button('Optimize GLB…', async () => {
      const file = await pickFile('.glb');
      if (!file) return;
      await act(async () => {
        const bytes = await file.arrayBuffer();
        const res = await runAssetPipeline(bytes, {
          fileName: file.name,
          tier: 'phone',
          quantize: true,
          lods: [{ share: 0.5, error: 0.01 }, { share: 0.25, error: 0.03 }],
        });
        const r = res.report;
        const summary = [
          `${r.fileName}: ${(r.before.rawBytes / 1024).toFixed(1)} KB → ${(r.after.rawBytes / 1024).toFixed(1)} KB (${r.rawSavedPct}% saved)`,
          `LOD triangles: ${r.lodTriangles.join(' / ')}`,
          `Phone budget: ${r.budget.passed ? 'PASS' : 'FAIL — ' + r.budget.violations.map((v) => `${v.metric} ${v.actual}/${v.limit}`).join(', ')}`,
          ...(r.issues.length ? [`Notes: ${r.issues.join('; ')}`] : []),
        ].join('\n');
        const choice = await choose('Optimized GLB ready', summary, [
          { label: 'Download GLB', value: 'glb' },
          { label: 'Download Report (.json)', value: 'json' },
          { label: 'Close', value: 'close' },
        ]);
        if (choice === 'glb') {
          const url = URL.createObjectURL(new Blob([res.glb], { type: 'model/gltf-binary' }));
          const aEl = document.createElement('a');
          aEl.href = url;
          aEl.download = file.name.replace(/\.glb$/i, '') + '.opt.glb';
          aEl.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        } else if (choice === 'json') {
          const url = URL.createObjectURL(new Blob([JSON.stringify(r, null, 2)], { type: 'application/json' }));
          const aEl = document.createElement('a');
          aEl.href = url;
          aEl.download = file.name.replace(/\.glb$/i, '') + '.report.json';
          aEl.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        }
        return `Optimized ${r.fileName} (${r.rawSavedPct}% saved).`;
      });
    }, '', 'wide'),
  );
  out.push(box);

  const needs = Object.entries(manifest.dependencies).map(([name, version]) => `${name === 'tether' ? 'TETHER' : name[0].toUpperCase() + name.slice(1)} ${version}`);
  const about = make('p', `Needs Fresnel ${manifest.engine.min}${needs.length ? `, ${needs.join(' and ')}` : ''} or newer.`, 'note');
  if (report.elsewhere.length) about.append(` In other projects: ${listed(report.elsewhere.map((w) => `“${w.name}” (${w.project})`))}.`);
  about.append(' Projects are kept in this browser, on this device. Export the ones you want to keep safe.');
  out.push(about);
  el('contents').replaceChildren(...out);
}
async function draw() {
  references = await project.references();
  document.title = `${project.manifest.name} · Fresnel Studio`;
  el('name').textContent = project.manifest.name;
  drawActions();
  drawNotices();
  await drawContents();
}

// ---- starting --------------------------------------------------------------------------------
const recovery = (r: ProjectRecovery) =>
  r.outcome === 'finished'
    ? `The last save was cut off (${r.label}). It was complete enough to finish, so nothing is lost.`
    : r.outcome === 'waiting'
      ? `The last save was cut off (${r.label}) and can’t be finished yet. It is kept, and tried again the next time the project opens.`
      : `The last save was cut off before all its files arrived (${r.label}). The project is as it was before that. Do it again.`;
async function start() {
  const id = new URLSearchParams(location.search).get('id') ?? '';
  const opened = await store.open(id);
  project = opened.project;
  watchVersions(project);
  for (const r of opened.recovered) {
    notices.push(recovery(r), ...r.notes);
    for (const c of r.conflicts) notices.push(`“${c.name}” had been changed in another tab. Both versions are in the project.`);
  }
  for (const text of JSON.parse(sessionStorage.getItem('studio:project:notes') ?? '[]') as string[]) notices.push(text);
  sessionStorage.removeItem('studio:project:notes');
  await pull();
  await draw();
  document.body.classList.add('ready');
  // The workspace sends a mission here, to its editor.
  const mission = new URLSearchParams(location.search).get('mission');
  if (mission) history.replaceState(null, '', './project.html?id=' + id);
  if (mission && project.manifest.documents[mission]?.kind === 'studio-mission') void missions(mission);
  if (mission && project.manifest.documents[mission]?.kind === 'studio-story') void stories(mission);
  const look = () => {
    if (!busy && !document.querySelector('dialog')) void act(async () => void (await pull()));
  };
  store.backend.listen?.((changed) => {
    if (changed === project.id && !busy) void project.refresh().then((newer) => (newer ? draw() : undefined)).catch((e: Error) => say(e.message));
  });
  addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || document.querySelector('dialog')) return;
    const key = e.key.toLowerCase();
    if (key !== 'z' && key !== 'y') return;
    e.preventDefault();
    void (key === 'y' || e.shiftKey ? stepForward() : stepBack());
  });
  // Back from an editor, or an editor saved something in another tab.
  addEventListener('pageshow', (e) => e.persisted && look());
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && look());
}
(globalThis as Record<string, unknown>).__project = { store, sync, current: () => project };
start().catch((e: Error) => {
  say(e.message);
  document.body.classList.add('failed');
});
