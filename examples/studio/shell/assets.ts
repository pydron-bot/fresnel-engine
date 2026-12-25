import { addFile } from '../project/files';
import { entryOf, isBroken, projectRef, type GameProject, type ProjectReference } from 'fresnel-engine/experimental';
import { sha256Hex } from '../../../src/experimental/worldAssets';
import type { ModelCatalog } from '../../../tools/editor/models';
import { ask, button, choose, make, pickFile, size } from '../project/sheet';
import { line } from './fields';

export class Shelf {
  private loaded = new Map<string, string>();
  private errors = new Map<string, string>();
  refs: ProjectReference[] = [];
  constructor(
    private p: GameProject,
    private models: ModelCatalog,
    private list: HTMLElement,
    private fields: HTMLElement,
    private act: (fn: () => Promise<unknown>) => void,
    private visit: (id: string, at?: string) => void,
    private place: (id: string) => void,
    private inspect: () => void,
    private warn: (s: string) => void,
  ) {}
  private preview?: string;
  async sync(current: string) {
    const m = this.p.manifest;
    this.refs = await this.p.references();
    // The shelf shows metadata for every file. Decode models for the active document
    // and at most one other file the author explicitly asked to inspect.
    const needed = new Set(this.refs.filter((r) => r.from === current && r.kind === 'model').map((r) => r.target));
    if (this.preview) needed.add(this.preview);
    for (const [id, hash] of this.loaded)
      if (!needed.has(id) || m.assets[id]?.hash !== hash) {
        this.models.remove(projectRef('model', id));
        this.loaded.delete(id);
        this.errors.delete(id);
      }
    const items: HTMLElement[] = [];
    for (const [id, a] of Object.entries(m.assets)) {
      const ref = projectRef(a.kind, id);
      if (needed.has(id) && !this.loaded.has(id)) {
        try {
          const data = await this.p.asset(id);
          if ((await sha256Hex(data)) !== a.hash) throw Error('File contents changed.');
          if (a.kind === 'model') await this.models.add(ref, { name: a.name, data });
          else this.p.store.kinds.assets.get(a.kind)?.check?.(data);
        } catch (e) {
          this.errors.set(id, String(e));
          this.warn(a.name + ' · ' + String(e));
        }
        this.loaded.set(id, a.hash);
      }
      const img = make('img');
      img.alt = '';
      const model = this.models.has(ref);
      if (model) img.src = this.models.thumbnail(ref);
      const open = () => {
        if (this.loaded.has(id)) this.show(id);
        else this.act(async () => { this.preview = id; });
      };
      const b = button(a.name, open, a.name, this.errors.has(id) ? 'error' : '');
      b.prepend(model ? img : make('b', this.errors.has(id) ? '!' : a.kind === 'model' ? '◇' : '♫'));
      items.push(b);
    }
    const missing = new Set<string>();
    for (const r of this.refs.filter(isBroken))
      if (!missing.has(r.target)) {
        missing.add(r.target);
        items.push(button('Missing · ' + r.name, () => this.show(r.target), r.name, 'error'));
      }
    for (const [id, d] of Object.entries(m.documents)) {
      const b = button(d.name, () => this.show(id), 'Details for ' + d.name);
      b.prepend(make('b', d.kind === 'music' ? '♫' : d.kind === 'world' ? '◎' : '◇'));
      items.push(b);
    }
    if (!Object.keys(m.assets).length) items.push(make('p', 'Drop a model, recording or editor file here.'));
    this.list.replaceChildren(...items);
  }
  async import(files: File[], replace?: string) {
    if (!replace && files.length === 1) {
      await addFile(this.p, files[0]);
      return;
    }
    await this.p.commit(replace ? 'Replace file' : 'Import files', async (d) => {
      for (const file of files) {
        const ext = file.name.split('.').pop()!.toLowerCase();
        if (!['glb', 'wav'].includes(ext)) throw Error('Choose a GLB model or WAV recording.');
        const data = await file.arrayBuffer();
        if (replace) await d.replaceAsset(replace, data, ext);
        else await d.addAsset(ext === 'glb' ? 'model' : 'audio', file.name, data, ext);
      }
    });
    if (replace) {
      this.loaded.delete(replace);
      this.models.remove(projectRef('model', replace));
      this.errors.delete(replace);
    }
  }
  showRequested() {
    const id = this.preview;
    this.preview = undefined;
    if (id && this.p.manifest.assets[id]) this.show(id);
  }
  private show(id: string) {
    const m = this.p.manifest,
      e = entryOf(m, id),
      used = this.refs.filter((r) => r.target === id);
    const kind = e?.kind ?? used[0]?.kind;
    const name = e?.name ?? used[0]?.name;
    const f = this.fields;
    f.replaceChildren(make('strong', name), make('p', e ? e.path : 'Broken reference'));
    if (e && 'bytes' in e) f.append(make('p', size(e.bytes)));
    const ref = projectRef(kind, id);
    if (this.errors.has(id)) f.append(make('p', this.errors.get(id), 'error'));
    if (this.models.has(ref)) {
      f.append(button('Place in scene', () => this.place(ref), '', 'subtle'));
      for (const w of this.models.warnings(ref)) f.append(make('p', w, 'warning'));
    }
    if (e && m.documents[id]) f.append(button('Open document', () => this.visit(id), '', 'subtle'));
    if (kind === 'model' || kind === 'audio')
      f.append(
        button(e ? 'Replace file' : 'Repair file', async () => {
          const file = await pickFile(kind === 'model' ? '.glb' : '.wav');
          if (file) this.act(() => this.import([file], id));
        }),
      );
    if (e)
      f.append(
        line(
          button('Rename', async () => {
            const next = await ask('Rename file', 'Name', name, 'Rename');
            if (next) this.act(() => this.p.commit('Rename file', (d) => d.rename(id, next)));
          }),
          button('Copy', () =>
            this.act(() =>
              this.p.commit('Duplicate file', (d) => {
                d.duplicate(id);
              }),
            ),
          ),
          button(
            'Delete',
            async () => {
              if (used.length) {
                f.prepend(make('p', 'Change the references below before deleting.', 'warning'));
                return;
              }
              if (
                await choose('Delete ' + name + '?', 'Nothing in the project uses this file.', [
                  { label: 'Delete', danger: true, value: true },
                ])
              )
                this.act(() => this.p.commit('Delete file', (d) => d.remove(id)));
            },
            '',
            'danger',
          ),
        ),
      );
    f.append(make('h3', 'Used by · ' + used.length));
    for (const r of used)
      f.append(
        r.from
          ? button(m.documents[r.from].name + ' · ' + r.at, () => this.visit(r.from!, r.at))
          : make('p', 'Project start'),
      );
    this.inspect();
  }
}
