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
import { extractPrefab, fleetWorkshop, studioTypes } from '../project/components';
import { ask, button, choose, make } from '../project/sheet';
import { line, textField } from './fields';
import { componentFields } from './componentFields';
import { park } from '../motion/sample';
import { entityLayout, setSurfacePose } from './entityLayout';
import { issueLines, prefabName, type IssueLine } from './entityIssues';
import { movedPositions, nodes } from './document';

type Target = { document?: string; select?: string };
type Change = (edit: EntityEdit, target: Target) => void | Promise<void>;

export class Components {
  codeIssue='';
  private programs=new Map<string,import('../behavior/document').Program>();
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
    private prepareUpdate: () => (target: Target) => void,
    private visit: (id: string, at?: string, entity?: string) => void,
    private warn: (message: string) => void,
    private log: (message: string, id?: string, level?: string) => void,
  ) {
    this.editor = new EntityEditor(project, studioTypes);
  }
  async load(id: string) {
    this.codeIssue='';
    this.programs.clear();
    if (!id) {
      this.id = this.last = '';
      return;
    }
    const { project, editor } = this;
    const doc = await editor.read(id);
    const resolved = await editor.resolve(id);
    const issues = await issueLines(project, editor, resolved, id);
    const users = new Set((await project.references()).filter((r) => r.target === id && r.from && r.from !== id).map((r) => r.from!));
    const graphs = new Map<string,unknown>();
    for (const { components: c } of resolved.entities) {
      const ref = String(c.walker?.graph);
      const graph = parseProjectRef(ref);
      if (graph && project.manifest.documents[graph.id]?.kind === 'motion' && !graphs.has(ref))
        graphs.set(ref, await project.read(graph.id));
    }
    const layout = entityLayout(resolved,graphs);
    if(resolved.entities.some(e=>e.components.behavior)){
      try{
        const {bind}=await import('../behavior/bind');
        await bind(nodes(layout),resolved,project.manifest,async (_,k)=>project.read(k));
      } catch(e){this.codeIssue=(e as Error).message; this.log(this.codeIssue,undefined,'error');}
      for(const n of nodes(layout))if(n.behavior)this.programs.set(n.behavior.ref,n.behavior.program);
    }
    const items = new Map(nodes(layout).map((n) => [n.id, n]));
    const instances = Object.entries(doc.entities).flatMap(([key, e]) => (isInstance(e) ? [{ key, e, prefab: parseProjectRef(e.prefab)!.id }] : []));
    const removed = new Map<string, string>(), lost = new Set<string>();
    for (const prefab of new Set(instances.map((i) => i.prefab))) {
      const here = !!project.manifest.documents[prefab];
      if (!here && (await project.lost(prefab))) lost.add(prefab);
      let names: Map<string, string> | undefined;
      for (const { key, e } of instances.filter((i) => i.prefab === prefab)) {
        const node = items.get(key)!;
        node.instance = here ? 'linked' : 'missing';
        if (!here) {
          node.name = e.name ?? prefabName(project, e) ?? node.name;
          continue;
        }
        for (const [path, c] of Object.entries(e.changes)) {
          if (!c.removed) continue;
          names ??= new Map((await editor.resolve(prefab).catch(() => undefined))?.entities.map((x) => [x.path, x.name]));
          removed.set(key + '/' + path, names.get(path) ?? 'A part that is gone');
        }
      }
    }
    // All at once: until here the inspector still shows, and edits, the document before.
    this.id = id;
    this.doc = doc;
    this.resolved = resolved;
    this.issues = issues;
    this.users = [...users];
    this.removed = removed;
    this.lost = lost;
    return layout;
  }

  private step(title: string, change: Change) {
    const update = this.prepareUpdate();
    this.run(async () => {
      const target: Target = {};
      const result = await this.editor.edit(title, (edit) => change(edit, target));
      if (result.conflicts.length) {
        const message = 'Both versions saved. Open project files to review the copies.';
        this.warn(message);
        this.log(message, undefined, 'warning');
      } else update(target);
      if (result.changed) this.log(title, target.select);
      for (const note of result.notes) this.log(note, undefined, 'warning');
    });
  }
  /** `id`: the document to change, for a field that may outlast its place on the screen. */
  private edit(title: string, change: (d: EntitiesEdit, t: Target) => void | Promise<void>, id = this.id) {
    this.step(title, (edit, target) => change(edit.open(id), target));
  }
  patrolStop(id: string, x: number, z: number) {
    this.edit('Draw patrol', d => {
      const points = d.field(id, 'guard.patrol').value as number[][];
      if (points.length >= 16) throw Error('Use up to 16 stops. Remove one to add another.');
      d.set(id, 'guard.patrol', [...points, [x, z]]);
    });
  }
  watch() {
    this.step('Create Night watch', async (edit, target) => {
      const sample = await (await import('../guards/sample')).nightWatch(edit);
      target.document = sample.scene;
      target.select = sample.guard;
    });
  }
  lift() {
    this.step('Create lift ride', async (edit, target) => {
      const sample = await (await import('../behavior/lift')).liftRide(edit);
      target.document = sample.scene;
      target.select = sample.deck;
    });
  }
  bell(){
    this.step('Create bell walk',async(edit,target)=>{
      const sample=await (await import('../logic/sample')).createGate(edit,matchMedia('(max-width:600px)').matches);
      target.document=sample.scene;
      target.select=sample.gate;
    });
  }
  gate(){
    this.step('Create key walk',async(edit,target)=>{
      const sample=await (await import('../behavior/sample')).keyGate(edit);
      target.document=sample.scene;
      target.select=sample.instance;
    });
  }
  park() {
    this.step('Create park walk',async (edit,t)=>{
      const response=await fetch('../studio-samples/park-bench.glb');
      if(!response.ok)throw Error('Could not load the park bench.');
      const scene=await park(edit,await response.arrayBuffer());
      t.document=scene.scene;
      t.select=scene.character;
    });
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
  placeOnSurface(poses: import('../../../tools/editor/surfaceSnap').SnapPose[]) {
    const parents = new Map(this.resolved.entities.map(e => [e.path, e.parent]));
    if (poses.some(p => this.missing(p.id) || !parents.has(p.id))) throw Error('Restore the missing prefab first.');
    this.edit('Place on surface', (doc) => {
      for (const pose of poses) setSurfacePose(doc, pose, parents.get(pose.id)!);
    });
  }
  move(ids: Set<string>, x: number, z: number) {
    const chosen = new Set([...ids].filter((path) => !this.missing(path)));
    if (!chosen.size) return this.warn('Its prefab is missing, so it can’t be moved now.');
    this.edit('Move selection', async (doc) => {
      // From where it is by now: earlier moves may still have been on their way when this one was made.
      const now = await this.editor.resolve(doc.id);
      for (const { n, position } of movedPositions(entityLayout(now), chosen, x, z)) {
        if (!doc.has(n.id, 'transform')) doc.addComponent(n.id, 'transform');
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
  /** An X coordinate with room beside the others under a parent, at one Z coordinate. The one asked for, if it is free. */
  private freeX(parent: string | null, x = 0, z = 0) {
    const others = this.resolved.entities
      .filter((e) => e.parent === parent)
      .map((e) => (e.components.transform?.position as number[] | undefined) ?? [0, 0, 0]);
    while (others.some((p) => Math.abs(p[0] - x) < 2.5 && Math.abs(p[2] - z) < 4.5)) x += 3;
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
    options.sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
    const prefab = await choose('Place prefab', 'Choose a document with one root entity.', options);
    if (!prefab) return;
    this.edit('Place prefab', async (doc, t) => {
      const root = (await this.editor.resolve(prefab)).entities.find((e) => e.parent === null);
      if (!root) throw Error('The prefab needs a root entity.');
      t.select = doc.place(prefab, { parent });
      const p = (root.components.transform?.position as number[] | undefined) ?? [0, 0, 0];
      const x = this.freeX(parent, p[0], p[2]);
      if (x !== p[0]) {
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
        await extractPrefab(doc, path, name);
      });
  }

  inspect(panel: HTMLElement, path?: string) {
    const { id } = this;
    const here = this.project.manifest.documents[id];
    const entity = this.resolved.entities.find((e) => e.path === path);
    const key = id + '/' + path;
    if (this.last !== key) {
      this.last = key;
      this.closed.clear();
      panel.closest('.panel')?.scrollTo(0, 0);
    }
    if (this.issues.length) {
      const info = make('details');
      info.append(make('summary', this.issues.length === 1 ? '1 thing to look at' : this.issues.length + ' things to look at', 'warning'));
      for (const { text, document, entity } of this.issues.slice(0, 20))
        info.append(button(text, () => this.visit(document, undefined, entity), '', 'issue'));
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
        const gone = (name ? '“' + name + '”' : 'Its prefab') + ' is no longer in the project.';
        panel.append(make('p', gone + ' What was changed here is kept.', 'warning'));
        const actions = line();
        if (this.lost.has(missing))
          actions.append(
            button('Bring it back', () =>
              this.step('Bring back ' + (name || 'prefab'), async (edit) => {
                await edit.draft.bringBack(missing);
              }),
            ),
          );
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
    else if (!instance) panel.append(textField('Entity name', entity.name, (name) => this.edit('Rename entity', (d) => d.rename(path, name), id)));
    else {
      const field = textField('Local name', instance.name ?? '', (name) =>
        this.edit(name ? 'Rename entity' : 'Use the prefab’s name', (d) => d.rename(path, name || null), id),
      );
      field.querySelector('input')!.placeholder = instance.name ? 'As in the prefab' : missing ? (prefabName(this.project, instance) ?? entity.name) : entity.name;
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
      (title, change) => this.edit(title, change, id),
      this.closed,
      this.project.manifest,
      this.programs,
      id=>this.visit(id),
    );
    panel.append(
      line(
        button('Place prefab', () => this.place()),
        button('Delete', () => this.remove(path), '', 'danger'),
      ),
    );
  }
}
