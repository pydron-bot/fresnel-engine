/** Studio home's projects: make, open, rename, duplicate, export, import and delete them. */
import { IndexedProjectBackend, type GameProject, type ProjectInfo } from 'fresnel-engine/experimental';
import { workspaceStore } from './kinds';
import { canUseFolders, exportFile, importFile, openFolder, type Arrival } from './portable';
import { ask, button, choose, make, pickFile, sheet, size, when } from './sheet';

const el = (id: string) => document.getElementById(id)!;
const store = workspaceStore(new IndexedProjectBackend());
const pageOf = (id: string) => './project.html?id=' + id;

export function projectsHome(status: (text: string) => void) {
  const act = async (work: () => Promise<string | void>) => {
    status('');
    try {
      const done = await work();
      if (done) status(done);
    } catch (e) {
      status((e as Error).message);
    }
    await draw();
  };
  const go = (project: GameProject) => location.assign(pageOf(project.id));
  function arrive(a: Arrival | undefined) {
    if (!a) return;
    if (a.notes.length) sessionStorage.setItem('studio:project:notes', JSON.stringify(a.notes));
    go(a.project);
  }
  const create = async () => {
    const { templates, applyTemplate } = await import('../publish/templates');
    type Template = keyof typeof templates;
    const choice = await sheet<{name: string; template: Template | ''; edit: boolean}>('New project', '', (box, done) => {
      const form = make('form');
      const label = make('label', 'Name'), input = make('input');
      input.required = true;
      input.maxLength = 100;
      input.value = 'My game';
      label.append(input);
      const starter = make('label', 'Template'), select = make('select');
      select.add(new Option('Blank project · no files', ''));
      for (const [id, name] of Object.entries(templates)) select.add(new Option(name, id));
      starter.htmlFor = select.id = 'project-template';
      const hint = make('p', '', 'templateHint');
      const descriptions: Record<Template | '', string> = {
        '': 'Start editing opens Studio, where you can build on open ground. Create takes you to project files.',
        drive: 'Drive a rally car on a test track with a dashboard and music.',
        walk: 'Follow the lanterns on foot. The door opens as you approach.',
        empty: 'A playable field with a finish gate. Bring your own models.',
      };
      hint.id = 'templateHint';
      select.setAttribute('aria-describedby', hint.id);
      const describe = () => { hint.textContent = descriptions[select.value as Template | '']; };
      select.onchange = describe;
      describe();
      const actions = make('div', '', 'row');
      const edit = make('button', 'Start editing', 'primary');
      actions.append(make('button', 'Create'), edit);
      starter.append(select);
      form.append(label, starter, hint, actions);
      form.onsubmit = (event) => {
        event.preventDefault();
        if (input.value.trim()) done({name: input.value.trim(), template: select.value as Template | '', edit: event.submitter === edit});
      };
      box.append(form);
      queueMicrotask(() => input.select());
    });
    if (choice) await act(async () => {
      const project = await store.create(choice.name);
      if (choice.template) await applyTemplate(project, choice.template);
      if (choice.edit) location.assign('./shell.html?id=' + project.id);
      else go(project);
    });
  };
  /** Opens a designer in the project that is to keep the model. Without a project, one is made for it. */
  const design = (kind: string, title: string) =>
    act(async () => {
      const live = (await store.list()).filter((p) => p.deleted === undefined && !p.problem);
      const id = live.length
        ? await choose(title, 'Which project keeps the model?', [
            ...live.map((p) => ({ label: p.name, note: `Saved ${when(p.savedAt)}`, value: p.id })),
            { label: 'New project', note: 'Named “My models”', value: '' },
          ])
        : '';
      if (id === undefined) return;
      location.assign(`./shell.html?id=${id || (await store.create('My models')).id}&design=${kind}`);
    });
  const bring = (file: File) => act(async () => arrive(await importFile(store, file)));

  async function menu(p: ProjectInfo) {
    const what = await choose(p.name, '', [
      { label: 'Rename', value: 'rename' },
      { label: 'Duplicate', value: 'duplicate' },
      { label: 'Delete', note: 'You can bring it back for 30 days', value: 'delete', danger: true },
    ]);
    const open = async () => (await store.open(p.id)).project;
    if (what === 'rename') {
      const name = await ask('Rename the project', 'Name', p.name, 'Rename');
      if (name) await act(async () => void (await (await open()).commit('Renamed the project', (d) => d.set({ name }))));
    } else if (what === 'duplicate') await act(async () => `Made “${(await store.copy((await open()).contents())).manifest.name}”.`);
    else if (what === 'delete')
      await act(async () => {
        await store.remove(p.id);
        return `Deleted “${p.name}”. It is under Deleted projects for 30 days.`;
      });
  }
  async function deleted(bin: ProjectInfo[]) {
    const p = await choose('Deleted projects', 'Choose one to bring back or to delete for good.', bin.map((b) => ({ label: b.name, note: `Deleted ${when(b.deleted!)}`, value: b })));
    const what = p && (await choose(p.name, '', [{ label: 'Bring it back', value: 'back' }, { label: 'Delete for good', note: 'This can’t be undone', value: 'gone', danger: true }]));
    if (what === 'back') await act(async () => (await store.restore(p!.id), `“${p!.name}” is back.`));
    if (what === 'gone') await act(async () => (await store.purge(p!.id), `“${p!.name}” is deleted for good.`));
  }

  async function draw() {
    const all = await store.list();
    const live = all.filter((p) => p.deleted === undefined);
    const items: HTMLElement[] = live.map((p) => {
      const li = make('li');
      const text = make('div');
      const parts = [`${p.documents} ${p.documents === 1 ? 'document' : 'documents'}`, ...(p.assets ? [`${p.assets} ${p.assets === 1 ? 'file' : 'files'}, ${size(p.assetBytes)}`] : []), `saved ${when(p.savedAt)}`];
      text.append(make('strong', p.name), make('small', p.problem ?? parts.join(' · ')));
      const row = make('div', '', 'row');
      if (!p.problem) {
        const link = make('a', 'Files', 'button');
        link.href = pageOf(p.id);
        link.setAttribute('aria-label', 'Open ' + p.name);
        const edit = make('a', 'Edit', 'button primary');
        edit.href = './shell.html?id=' + p.id;
        edit.setAttribute('aria-label', 'Edit ' + p.name);
        row.append(link, edit, button('Export', () => act(async () => `Exported as ${await exportFile((await store.open(p.id)).project)}.`), 'Export ' + p.name), button('⋯', () => menu(p), 'More for ' + p.name, 'dots'));
      }
      li.append(text, row);
      return li;
    });
    if (!live.length) items.push(make('li', 'No projects yet. Projects stay in this browser. Export a ZIP to keep a copy.', 'empty'));
    const bin = all.filter((p) => p.deleted !== undefined);
    if (bin.length) {
      const li = make('li');
      li.append(button(`Deleted projects (${bin.length})`, () => deleted(bin), '', 'quiet'));
      items.push(li);
    }
    el('projects').replaceChildren(...items);
  }

  // Loading the templates can span several Enter presses on a slow phone.
  let creating = false;
  el('project-new').onclick = async () => {
    if (creating) return;
    creating = true;
    try { await create(); } finally { creating = false; }
  };
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-design]')) b.onclick = () => void design(b.dataset.design!, b.textContent!);
  el('project-import').onclick = async () => {
    const file = await pickFile('.zip,application/zip,application/x-zip-compressed');
    if (file) await bring(file);
  };
  if (canUseFolders()) {
    el('project-folder').hidden = false;
    el('project-folder').onclick = () => void act(async () => arrive(await openFolder(store)));
  }
  const refresh = () => void draw().catch(() => (el('projects').replaceChildren(make('li', 'This browser is blocking site storage, so projects can’t be kept here.', 'empty'))));
  void store
    .recoverAll()
    .then((r) => {
      for (const { outcome, name } of r) if (outcome === 'finished') status(`The last save of “${name}” was cut off, and has been finished.`);
    })
    .catch(() => {})
    .then(refresh);
  store.backend.listen?.(refresh);
  return { refresh, bring };
}
