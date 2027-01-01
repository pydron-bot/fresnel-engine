import { parseGlb } from '../../../src/experimental/glb';
import { prepareModel, setups } from '../motion/models';
import { replaceModel } from '../motion/review';
import { addFile } from '../project/files';
import { entryOf, isBroken, projectRef, type GameProject, type ProjectDraft, type ProjectReference } from 'fresnel-engine/experimental';
import { sha256Hex } from '../../../src/experimental/worldAssets';
import type { ModelCatalog } from '../../../tools/editor/models';
import { growAgain, savedTree } from '../trees/asset';
import { ask, button, choose, make, pickFile, size } from '../project/sheet';
import { line } from './fields';

/** Save a step and tell what came of it, also when another tab was first. */
export type Commit = (title: string, change: (d: ProjectDraft) => void | Promise<void>) => Promise<void>;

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
    private place: (id: string, tree: boolean) => void,
    private building: (id: string, vary: boolean) => void,
    private paint: (ref: string) => void,
    private design: (id: string, building?: boolean | 'vehicle' | 'animal') => void,
    private commit: Commit,
    private inspect: () => void,
    private warn: (s: string) => void,
  ) {}
  private preview?: string;
  private reported: string[] = [];
  async sync(current: string) {
    const m = this.p.manifest;
    this.refs = await this.p.references();
    // The shelf shows metadata for every file. Decode models for the active document
    // and at most one other file the author explicitly asked to inspect.
    // One damaged setup must not keep the rest of the project from opening. Each problem is said once.
    const problems: string[] = [];
    const files = await setups(this.p.contents(), (text) => problems.push(text));
    for (const text of problems) if (!this.reported.includes(text)) this.warn(text);
    this.reported = problems;
    const needed = new Set<string>();
    const owners = new Set([current]);
    for (const id of owners)
      for (const r of this.refs) {
        if (r.from !== id) continue;
        if (r.kind === 'model') needed.add(r.target);
        if (r.kind === 'entities') owners.add(r.target);
      }
    const key = (id: string) => m.assets[id]?.hash + (files.get(projectRef('model', id))?.hash ?? '');
    if (this.preview) needed.add(this.preview);
    for (const [id, hash] of this.loaded)
      if (!needed.has(id) || key(id) !== hash) {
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
          if (a.kind === 'model') await this.models.add(ref, { name: a.name, data: await prepareModel(data, files.get(ref)) });
          else this.p.store.kinds.assets.get(a.kind)?.check?.(data);
        } catch (e) {
          this.errors.set(id, String(e));
          this.warn(a.name + ' · ' + String(e));
        }
        this.loaded.set(id, key(id));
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
      if (a.kind === 'model') {
        b.ondragover = (event) => {
          event.preventDefault();
          b.classList.add('dropModel');
        };
        b.ondragleave = () => b.classList.remove('dropModel');
        b.ondrop = (event) => {
          event.preventDefault();
          event.stopPropagation();
          b.classList.remove('dropModel');
          const files = Array.from(event.dataTransfer?.files ?? []);
          if (files.length !== 1) return this.warn('Drop one GLB file on this model.');
          this.act(() => this.import(files, id));
        };
      }
      const icon = model ? img : make('b', this.errors.has(id) ? '!' : a.kind === 'model' ? 'GLB' : '♫');
      if (a.kind === 'model') b.classList.add('modelFile');
      b.prepend(icon);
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
    if (!Object.keys(m.assets).length) items.push(make('p', 'Choose Import or drop a TypeScript file, GLB model, WAV recording or editor file here.'));
    this.list.replaceChildren(...items);
  }
  async import(files: File[], replace?: string) {
    if (replace && (this.p.manifest.assets[replace]?.kind ?? this.p.manifest.missing[replace]?.kind) === 'model') {
      if (files.length !== 1) throw Error('Choose one model.');
      await replaceModel(this.p, replace, files[0]);
      this.preview = replace;
      return;
    }
    if (!replace && files.length === 1) {
      this.preview = (await addFile(this.p, files[0])).model;
      return;
    }
    let lastModel: string | undefined;
    await this.p.commit(replace ? 'Replace file' : 'Import files', async (d) => {
      for (const file of files) {
        const ext = file.name.split('.').pop()!.toLowerCase();
        if (!['glb', 'wav'].includes(ext)) throw Error('Choose a GLB model or WAV recording.');
        const data = await file.arrayBuffer();
        if (replace) await d.replaceAsset(replace, data, ext);
        else {
          const id = await d.addAsset(ext === 'glb' ? 'model' : 'audio', file.name, data, ext);
          if (ext === 'glb') lastModel = id;
        }
      }
    });
    this.preview = lastModel;
    if (replace) {
      this.loaded.delete(replace);
      this.models.remove(projectRef('model', replace));
      this.errors.delete(replace);
    }
  }
  request(id?: string) {
    this.preview = id;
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
      const preview = make('img', '', 'modelPreview');
      preview.src = this.models.thumbnail(ref);
      preview.alt = 'Preview of ' + name;
      f.prepend(preview);
      const asset = parseGlb(this.models.assets.get(ref)!.data).doc.asset as { generator?: string };
      if (asset?.generator === 'Fresnel Animals') f.append(button('Edit animal', () => this.design(id, 'animal')));
      if(asset?.generator==='Fresnel Vehicles') f.append(button('Edit vehicle',()=>this.design(id,'vehicle')));
      const building = asset?.generator === 'Fresnel Buildings';
      preview.after(
        make('small', 'Saved in Assets · ' + name),
        button('Place in scene', () => building ? this.building(id, false) : this.place(ref, asset?.generator === 'Fresnel Trees'), '', 'primary'),
      );
      if (building) f.append(
        button('Edit building', () => this.design(id, true)),
        button('Place with seed', () => this.building(id, true)),
      );
      if (asset?.generator === 'Fresnel Trees') {
        f.append(
          button('Edit tree', () => this.design(id)),
          ...(savedTree(this.models.assets.get(ref)!.data)?.current === false
            ? [
                button('Grow again', () =>
                  this.act(async () => {
                    const bytes = await growAgain(await this.p.asset(id));
                    await this.commit('Grow ' + name + ' again', (d) =>
                      d.replaceAsset(id, bytes, 'glb', { name, kind: 'model' }),
                    );
                    this.preview = id;
                  }),
                ),
              ]
            : []),
          button('Paint forest', () => this.paint(ref)),
        );
      }
      f.append(
        button('Parts and points', () =>
          this.act(async () => {
            await (await import('../motion/setup')).editSetup(this.p, id);
            this.preview = id;
          }),
        ),
      );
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
          ...(kind === 'model-setup'
            ? []
            : [
                button('Copy', () =>
                  this.act(() =>
                    this.p.commit('Duplicate file', (d) => {
                      d.duplicate(id);
                    }),
                  ),
                ),
              ]),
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
