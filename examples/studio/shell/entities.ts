import {
  EntityEditor,
  INSTANCE_ROOT,
  isInstance,
  parseProjectRef,
  projectRef,
  type ComponentMap,
  type EntitiesDocument,
  type EntitiesEdit,
  type EntityEdit,
  type GameProject,
  type ResolvedEntities,
} from 'fresnel-engine/experimental';
import { fleetWorkshop, studioTypes } from '../project/components';
import { ask, button, choose, make } from '../project/sheet';
import { line, textField } from './fields';
import { componentFields } from './componentFields';
import { entityLayout } from './entityLayout';
import { movedPositions, type Layout } from './document';

type Target = { document?: string; select?: string };
type Change = (edit: EntityEdit, target: Target) => void | Promise<void>;

export class Components {
  private editor: EntityEditor;
  private doc!: EntitiesDocument;
  private resolved!: ResolvedEntities;
  private closed = new Set<string>();
  private last = '';
  private id = '';
  get active() {
    return !!this.id;
  }
  constructor(
    private project: GameProject,
    private run: (f: () => Promise<unknown>) => void,
    private update: (target: Target) => void,
    private visit: (id: string) => void,
    private warn: (message: string) => void,
    private log: (message: string, id?: string, level?: string) => void,
  ) {
    this.editor = new EntityEditor(project, studioTypes);
  }
  async load(id: string) {
    this.id = id;
    if (!id) {
      this.last = '';
      return;
    }
    this.doc = await this.editor.read(id);
    this.resolved = await this.editor.resolve(id);
    return entityLayout(this.resolved);
  }

  private step(title: string, change: Change) {
    this.run(async () => {
      const target: Target = {};
      const result = await this.editor.edit(title, (edit) => change(edit, target));
      if (result.conflicts.length) this.warn('Both versions saved. Open project files to review the copies.');
      else this.update(target);
      if (result.changed) this.log(title, target.select);
      for (const note of result.notes) this.log(note, undefined, 'warning');
    });
  }
  private edit(title: string, change: (d: EntitiesEdit, t: Target) => void | Promise<void>) {
    const id = this.id;
    this.step(title, (edit, target) => change(edit.open(id), target));
  }
  async create(sample: boolean) {
    const name = await ask('New component scene', 'Name', sample ? 'Fleet workshop' : 'Street', 'Create');
    if (!name) return;
    this.step('Create ' + name, async (edit, t) => {
      if (sample) t.document = (await fleetWorkshop(edit, name)).street;
      else {
        t.document = (await edit.create(name, 'Scenes')).id;
        if (!edit.draft.manifest.entry) edit.draft.set({ entry: projectRef('entities', t.document) });
      }
    });
  }
  move(layout: Layout, ids: Set<string>, x: number, z: number) {
    const positions = movedPositions(layout, ids, x, z);
    const snapshot = this.resolved;
    this.edit('Move selection', (doc) => {
      for (const { n, position } of positions) {
        if (!snapshot.entities.find((e) => e.path === n.id)?.components.transform)
          doc.addComponent(n.id, 'transform');
        // Horizontal drags leave the stored elevation unchanged, including the root's floor offset.
        position[1] = (doc.field(n.id, 'transform.position').value as number[])[1];
        doc.set(n.id, 'transform.position', position);
      }
    });
  }
  async remove(path: string) {
    const name = this.resolved.entities.find((e) => e.path === path)?.name;
    const message =
      path === this.defaultParent()
        ? 'This empties the prefab. Its instances will have no contents until it has a root again.'
        : 'This removes the selected entity and all its children.';
    if (
      name &&
      (await choose('Delete ' + name + '?', message, [{ label: 'Delete entity', value: true, danger: true }]))
    )
      this.edit('Delete ' + name, (doc, t) => {
        doc.remove(path);
        t.select = path.split('/').length > 1 ? path.split('/')[0] : '';
      });
  }
  /** Preserve the single root that all placements of this prefab depend on. */
  private defaultParent() {
    const roots = this.resolved.entities.filter((e) => e.parent === null);
    return this.project.manifest.documents[this.id].path.startsWith('Prefabs/') && roots.length === 1
      ? roots[0].path
      : null;
  }
  async add(parent: string | null = this.defaultParent()) {
    const choices = [
      { label: 'Vehicle', value: 'car' },
      { label: 'Block', value: 'block' },
      { label: 'Empty entity', value: 'empty' },
      { label: 'Place prefab', value: 'place' },
    ];
    const kind = await choose(parent ? 'Add child' : 'Add entity', '', choices);
    if (!kind) return;
    if (kind === 'place') return this.place(parent);
    const name = await ask('Add entity', 'Name', choices.find((c) => c.value === kind)!.label, 'Add');
    if (!name) return;
    const x = this.freeX(parent);
    this.edit('Add ' + name, (doc, t) => {
      const parts: ComponentMap =
        kind === 'car' ? { vehicle: {}, paint: {} } : kind === 'block' ? { block: {}, paint: {} } : {};
      t.select = doc.add(name, { parent, components: { ...parts, transform: x ? { position: [x, 0, 0] } : {} } });
    });
  }
  private freeX(parent: string | null) {
    const used = new Set(
      this.resolved.entities
        .filter((e) => e.parent === parent)
        .map((e) => Number((e.components.transform?.position as number[])?.[0] ?? 0)),
    );
    let x = 0;
    while (used.has(x)) x += 3;
    return x;
  }
  async place(parent: string | null = this.defaultParent()) {
    const options = [];
    for (const [id, d] of Object.entries(this.project.manifest.documents)) {
      if (id === this.id || d.kind !== 'entities') continue;
      try {
        const roots = Object.values((await this.editor.read(id)).entities).filter((e) => e.parent === null);
        if (roots.length === 1)
          options.push({ label: d.name, value: id, note: isInstance(roots[0]) ? 'Variant' : 'Prefab' });
      } catch (e) {
        this.log(String(e), undefined, 'warning');
      }
    }
    if (!options.length) {
      this.warn('Make a prefab from an entity first.');
      return;
    }
    const prefab = await choose('Place prefab', 'Choose a document with one root entity.', options);
    if (!prefab) return;
    const x = this.freeX(parent);
    const siblings = this.resolved.entities.filter((e) => e.parent === parent);
    this.edit('Place prefab', async (doc, t) => {
      const root = (await this.editor.resolve(prefab)).entities.find((e) => e.parent === null);
      if (!root) throw Error('The prefab needs a root entity.');
      t.select = doc.place(prefab, { parent });
      const p = (root.components.transform?.position as number[] | undefined) ?? [0, 0, 0];
      if (siblings.some((e) => Number((e.components.transform?.position as number[])?.[0] ?? 0) === p[0])) {
        if (!root.components.transform) doc.addComponent(t.select, 'transform');
        doc.set(t.select, 'transform.position', [x, p[1], p[2]]);
      }
    });
  }
  private async extract(path: string, initial: string, variant: boolean) {
    const action = variant ? 'Make variant' : 'Make prefab';
    const name = await ask(action, 'Name', initial + (variant ? ' variant' : ' prefab'), 'Create');
    if (name)
      this.edit(action, async (doc) => {
        await doc.extract(path, name);
      });
  }

  inspect(panel: HTMLElement, path?: string) {
    const here = this.project.manifest.documents[this.id];
    const entity = this.resolved.entities.find((e) => e.path === path);
    const key = this.id + '/' + path;
    if (this.last !== key) {
      this.last = key;
      this.closed.clear();
      panel.closest('.panel')?.scrollTo(0, 0);
    }
    const issues = this.resolved.issues;
    if (issues.length) {
      const info = make('details');
      info.append(make('summary', issues.length + ' issues in this document', 'warning'));
      for (const issue of issues.slice(0, 20))
        info.append(make('p', issue.kind.replaceAll('-', ' ') + ' · ' + issue.at));
      panel.append(info);
    }
    if (!entity || !path) {
      panel.append(
        make('strong', here.name),
        make('p', 'Add a vehicle or place a prefab. Select it in the tree to edit its components.'),
        line(
          button('Add entity', () => this.add()),
          button('Place prefab', () => this.place()),
        ),
      );
      return;
    }
    const top = path.split('/')[0],
      raw = this.doc.entities[top];
    const instance = isInstance(raw) ? raw : undefined;
    const sourceId = instance ? parseProjectRef(instance.prefab)!.id : '';
    const source = this.project.manifest.documents[sourceId]?.name;
    const change = instance?.changes[path === top ? INSTANCE_ROOT : path.slice(top.length + 1)];
    if (instance) {
      const variant = here.path.startsWith('Prefabs/') && entity.parent === null;
      panel.append(make('strong', (variant ? 'Variant' : 'Instance') + ' · ' + (source ?? 'Missing prefab')));
      if (source) panel.append(button('Open prefab', () => this.visit(sourceId), '', 'subtle'));
      const summary = Object.entries(change?.components ?? {}).flatMap(([name, fields]) =>
        Object.keys(fields).map((k) => studioTypes.get(name)?.fields[k]?.label ?? name + '.' + k),
      );
      summary.push(...Object.keys(change?.added ?? {}).map((k) => '+' + (studioTypes.get(k)?.label ?? k)));
      summary.push(...(change?.without ?? []).map((k) => '−' + (studioTypes.get(k)?.label ?? k)));
      if (summary.length) panel.append(make('p', 'Changed here · ' + summary.join(', '), 'delta'));
      if (path === top)
        for (const [child, delta] of Object.entries(instance.changes)) {
          if (delta.removed) {
            const removed = top + '/' + child;
            panel.append(
              make('small', 'Removed child · ' + child),
              line(
                button('Restore child', () => this.edit('Restore child', (d) => d.reset(removed))),
                button('Apply removal', async () => {
                  if (
                    await choose('Remove from ' + source + '?', 'Every instance loses this child.', [
                      { label: 'Remove child', value: true, danger: true },
                    ])
                  )
                    this.edit('Apply removal', (d) => d.apply(removed));
                }),
              ),
            );
          }
        }
    }
    if (!path.includes('/'))
      panel.append(
        textField(instance ? 'Local name' : 'Entity name', entity.name, (name) =>
          this.edit('Rename entity', (d) => d.rename(path, name)),
        ),
      );
    else panel.append(make('strong', entity.name));
    const actions = line();
    if (path === top)
      actions.append(
        button(instance ? 'Make variant' : 'Make prefab', () => this.extract(path, entity.name, !!instance)),
      );
    if (instance && path === top)
      actions.append(
        button('Unpack', async () => {
          if (
            await choose('Unpack ' + entity.name + '?', 'This instance will stop following its prefab.', [
              { label: 'Unpack instance', value: true },
            ])
          )
            this.edit('Unpack instance', (d) => d.unpack(path));
        }),
      );
    actions.append(button('Add child', () => this.add(path)));
    panel.append(actions);
    componentFields(
      panel,
      entity,
      change,
      instance ? (source ?? 'Missing prefab') : '',
      (title, change) => this.edit(title, change),
      this.closed,
    );
    panel.append(
      line(
        button('Place prefab', () => this.place()),
        button('Delete', () => this.remove(path), '', 'danger'),
      ),
    );
  }
}
