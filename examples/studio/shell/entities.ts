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
import { issueLines, prefabName, type IssueLine } from './entityIssues';
import { movedPositions, nodes } from './document';

type Target = { document?: string; select?: string };
type Change = (edit: EntityEdit, target: Target) => void | Promise<void>;

export class Components {
  private editor: EntityEditor;
  private doc!: EntitiesDocument;
  private resolved!: ResolvedEntities;
  private issues: IssueLine[] = [];
  /** What each instance took out of its prefab, by path. */
  private removed = new Map<string, string>();
  /** Prefabs that are gone and could be brought back. */
  private lost = new Set<string>();
  /** The documents that have an instance of this one. */
  private users: string[] = [];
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
    private visit: (id: string, at?: string, entity?: string) => void,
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
    this.issues = await issueLines(this.project, this.editor, this.resolved, id);
    this.users = [...new Set((await this.project.references()).filter((r) => r.target === id && r.from && r.from !== id).map((r) => r.from!))];
    this.removed.clear();
    this.lost.clear();
    const layout = entityLayout(this.resolved);
    for (const [key, e] of Object.entries(this.doc.entities)) {
      if (!isInstance(e)) continue;
      const prefab = parseProjectRef(e.prefab)!.id;
      const here = !!this.project.manifest.documents[prefab];
      const node = nodes(layout).find((n) => n.id === key)!;
      node.instance = here ? 'linked' : 'missing';
      if (!here) node.name = e.name ?? prefabName(this.project, e) ?? node.name;
      if (!here) {
        if (await this.project.lost(prefab)) this.lost.add(prefab);
        continue;
      }
      const out = Object.keys(e.changes).filter((k) => e.changes[k].removed);
      if (!out.length) continue;
      const names = new Map((await this.editor.resolve(prefab).catch(() => undefined))?.entities.map((x) => [x.path, x.name]));
      for (const k of out) this.removed.set(key + '/' + k, names.get(k) ?? 'A part that is gone');
    }
    return layout;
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
  move(ids: Set<string>, x: number, z: number) {
    const chosen = new Set([...ids].filter((path) => !this.missing(path)));
    if (!chosen.size) return this.warn('Its prefab is missing, so it can’t be moved now.');
    this.edit('Move selection', async (doc) => {
      // From where it is by now: earlier moves may still have been on their way when this one was made.
      const now = await this.editor.resolve(doc.id);
      for (const { n, position } of movedPositions(entityLayout(now), chosen, x, z)) {
        if (!now.entities.find((e) => e.path === n.id)?.components.transform) doc.addComponent(n.id, 'transform');
        // Horizontal drags leave the stored elevation unchanged, including the root's floor offset.
        position[1] = (doc.field(n.id, 'transform.position').value as number[])[1];
        doc.set(n.id, 'transform.position', position);
      }
    });
  }
  /** The prefab of an instance, when the project doesn't have it. */
  private missing(path: string) {
    const e = this.doc.entities[path];
    const id = e && isInstance(e) ? parseProjectRef(e.prefab)!.id : '';
    return id && !this.project.manifest.documents[id] ? id : '';
  }
  async remove(path: string) {
    const name = this.resolved.entities.find((e) => e.path === path)?.name;
    const message =
      path === this.defaultParent()
        ? 'This empties the prefab. ' +
          (this.users.length
            ? 'It is placed in ' + this.usersText() + ', where it will have no contents until it has a root again.'
            : 'It can’t be placed until it has a root again.')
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
  private usersText() {
    const names = this.users.map((id) => this.project.manifest.documents[id].name);
    return names.length > 3 ? names.slice(0, 2).join(', ') + ' and ' + (names.length - 2) + ' more' : names.join(', ');
  }
  /** Preserve the single root that all placements of this prefab depend on. */
  private defaultParent() {
    const roots = this.resolved.entities.filter((e) => e.parent === null);
    const prefab = this.users.length || this.project.manifest.documents[this.id].path.startsWith('Prefabs/');
    return prefab && roots.length === 1 ? roots[0].path : null;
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
        if (roots.length === 1 && !(await this.holds(id, this.id)))
          options.push({ label: d.name, value: id, note: isInstance(roots[0]) ? 'Variant' : 'Prefab' });
      } catch (e) {
        this.log(String(e), undefined, 'warning');
      }
    }
    if (!options.length) {
      this.warn('There is no other prefab to place here. Make one from an entity first.');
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
  /** Whether a document has another one in it, however deep. */
  private async holds(id: string, other: string, seen = new Set<string>()): Promise<boolean> {
    if (id === other) return true;
    if (seen.has(id) || !this.project.manifest.documents[id]) return false;
    seen.add(id);
    for (const e of Object.values((await this.editor.read(id)).entities))
      if (isInstance(e) && (await this.holds(parseProjectRef(e.prefab)!.id, other, seen))) return true;
    return false;
  }
  private async extract(path: string, initial: string, variant: boolean) {
    const action = variant ? 'Make variant' : 'Make prefab';
    const name = await ask(action, 'Name', initial + (variant ? ' variant' : ' prefab'), 'Create');
    if (name)
      this.edit(action, async (doc) => {
        const placed = !!(await this.editor.resolve(doc.id)).entities.find((e) => e.path === path)?.components.transform;
        const at = (field: string) => doc.field(path, 'transform.' + field).value;
        const [position, yaw] = placed ? [at('position'), at('yaw')] : [];
        const prefab = await doc.extract(path, name);
        if (!placed) return;
        // Where it stands belongs to this document. In the prefab it would move every other placement with it.
        prefab.set(path, 'transform.position', [0, 0, 0]);
        prefab.set(path, 'transform.yaw', 0);
        doc.set(path, 'transform.position', position);
        doc.set(path, 'transform.yaw', yaw);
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
    if (this.issues.length) {
      const info = make('details');
      info.append(make('summary', this.issues.length === 1 ? '1 thing to look at' : this.issues.length + ' things to look at', 'warning'));
      for (const issue of this.issues.slice(0, 20)) info.append(button(issue.text, () => this.visit(issue.document, undefined, issue.entity), '', 'issue'));
      if (this.issues.length > 20) info.append(make('p', 'And ' + (this.issues.length - 20) + ' more.'));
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
    const missing = this.missing(top);
    const change = instance?.changes[path === top ? INSTANCE_ROOT : path.slice(top.length + 1)];
    if (instance) {
      const variant = here.path.startsWith('Prefabs/') && entity.parent === null;
      panel.append(make('strong', (variant ? 'Variant' : 'Instance') + ' · ' + (source ?? 'Missing prefab')));
      if (missing) {
        const name = prefabName(this.project, instance);
        panel.append(make('p', (name ? '“' + name + '” is' : 'Its prefab is') + ' no longer in the project. What was changed here is kept.', 'warning'));
        const actions = line();
        if (this.lost.has(missing))
          actions.append(button('Bring it back', () => this.step('Bring back ' + (name || 'prefab'), async (edit) => void (await edit.draft.bringBack(missing)))));
        const files = make('a', 'Mend in project files', 'subtle');
        files.href = './project.html?id=' + this.project.id;
        actions.append(files);
        panel.append(actions);
      }
      if (source) panel.append(button('Open prefab', () => this.visit(sourceId), '', 'subtle'));
      const summary = Object.entries(change?.components ?? {}).flatMap(([name, fields]) =>
        Object.keys(fields).map((k) => studioTypes.get(name)?.fields[k]?.label ?? name + '.' + k),
      );
      summary.push(...Object.keys(change?.added ?? {}).map((k) => '+' + (studioTypes.get(k)?.label ?? k)));
      summary.push(...(change?.without ?? []).map((k) => '−' + (studioTypes.get(k)?.label ?? k)));
      if (summary.length) panel.append(make('p', 'Changed here · ' + summary.join(', '), 'delta'));
      if (path === top)
        for (const [removed, name] of this.removed) {
          if (!removed.startsWith(top + '/')) continue;
          panel.append(
            make('p', 'Removed here · ' + name, 'delta'),
            line(
              button('Restore', () => this.edit('Restore ' + name, (d) => d.reset(removed)), 'Restore ' + name),
              button(
                'Apply removal',
                async () => {
                  if (
                    await choose('Remove from ' + source + '?', 'Every instance loses ' + name + '.', [
                      { label: 'Remove ' + name, value: true, danger: true },
                    ])
                  )
                    this.edit('Apply removal of ' + name, (d) => d.apply(removed));
                },
                'Apply removal of ' + name,
              ),
            ),
          );
        }
    }
    if (path !== top) panel.append(make('strong', entity.name));
    else if (!instance) panel.append(textField('Entity name', entity.name, (name) => this.edit('Rename entity', (d) => d.rename(path, name))));
    else {
      const field = textField('Local name', instance.name ?? '', (name) => this.edit(name ? 'Rename entity' : 'Use the prefab’s name', (d) => d.rename(path, name || null)));
      field.querySelector('input')!.placeholder = instance.name ? 'As in the prefab' : entity.name;
      panel.append(field);
    }
    const actions = line();
    if (path === top && !missing)
      actions.append(
        button(instance ? 'Make variant' : 'Make prefab', () => this.extract(path, entity.name, !!instance)),
      );
    if (instance && path === top && !missing)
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
    if (!missing) actions.append(button('Add child', () => this.add(path)));
    if (actions.childElementCount) panel.append(actions);
    if (!missing) componentFields(
      panel,
      entity,
      this.resolved.issues.filter((i) => i.kind === 'unknown-component' && i.at.startsWith(path + ': ')).map((i) => i.at.slice(path.length + 2)),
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
