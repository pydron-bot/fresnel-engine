/**
 * Editing entities and prefabs in a project. One edit may touch many documents, and is saved and undone as one step of
 * the project: `project.undo()` takes all of it back.
 */
import { sameJson } from '../canonicalJson';
import { documentOf, findProjectRefs, parseProjectRef, projectRef } from '../projectManifest';
import type { GameProject, ProjectDraft, ProjectSave } from '../projectStore';
import {
  checkEntityName, emptyEntities, ENTITIES_FORMAT, ENTITIES_KIND, entityOf, isInstance, newEntityId, prefabOf, readEntities, ROOT,
  type ComponentMap, type EntitiesDocument, type Entity, type EntityChange, type InstanceEntity,
} from './document';
import { ADDED, ComponentError, fieldAt, fillGroup, isAdded, isRemoved, mapGroupEntities, overlayGroup, readSparse, REMOVED, type Field, type Json } from './fields';
import { comparePaths, EntityResolver, prefabsIn, type EntityNode, type ResolvedEntities } from './resolve';
import { readComponent, type ComponentTypes } from './types';

type Data = Record<string, Json>;
const own = (o: object, k: string) => Object.hasOwn(o, k);
const fail = (message: string): never => {
  throw new ComponentError(message);
};
const topOf = (path: string) => path.split('/', 1)[0];
/** `<component>.<field>.<field>` */
const partsOf = (path: string): [component: string, field: string] => {
  const i = path.indexOf('.');
  return i < 0 ? [path, ''] : [path.slice(0, i), path.slice(i + 1)];
};
const hasMap = (f: Field): boolean => f.kind === 'map' || (f.kind === 'group' && Object.values(f.fields!).some(hasMap));

/** Every record of components in some entities, their own and what they change in a prefab. */
const componentsIn = (entities: EntitiesDocument['entities']) => Object.values(entities).flatMap((e) => (isInstance(e) ? Object.values(e.changes).flatMap((c) => [c.components, c.added]) : [e.components]));

/** A document this game can't read, and what it refers to, when at least that can be told. */
class Unread extends ComponentError {
  constructor(message: string, readonly refs?: ReadonlySet<string>) {
    super(message);
  }
}
type Known = EntitiesDocument | Unread;

export interface FieldState {
  value: Json;
  /** Who says so: this document, a prefab it comes from, or nobody. */
  from: 'here' | 'prefab' | 'default';
}

export class EntityEditor {
  /** By checksum: a document's text never changes under one. */
  private readonly read1 = new Map<string, EntitiesDocument>();
  constructor(
    readonly project: GameProject,
    readonly types: ComponentTypes,
  ) {}

  /** Every document of entities as the project has it now. One that can't be read is an error in its place. */
  private async all(): Promise<Map<string, Known>> {
    const out = new Map<string, Known>(), live = new Set<string>();
    for (const [id, d] of Object.entries(this.project.manifest.documents)) {
      if (d.kind !== ENTITIES_KIND) continue;
      live.add(d.hash);
      let doc: Known | undefined = this.read1.get(d.hash);
      if (!doc) {
        let refs: Set<string> | undefined;
        try {
          const data = await this.project.read(id);
          // A later format may say it in another way.
          if ((data as { format?: unknown } | null)?.format === ENTITIES_FORMAT) refs = new Set(findProjectRefs(data).map((r) => parseProjectRef(r.ref)!.id));
          this.read1.set(d.hash, (doc = readEntities(data, this.types)));
        } catch (e) {
          doc = new Unread(`“${d.name}” can’t be read: ${(e as Error).message}`, refs);
        }
      }
      out.set(id, doc);
    }
    for (const hash of this.read1.keys()) if (!live.has(hash)) this.read1.delete(hash);
    return out;
  }
  async read(id: string): Promise<EntitiesDocument> {
    const d = (await this.all()).get(id);
    if (!d) return fail('That document is not in the project.');
    if (d instanceof Error) throw d;
    return structuredClone(d);
  }
  /** What a game gets: every entity with everything its prefabs bring. */
  async resolve(id: string): Promise<ResolvedEntities> {
    const docs = await this.all(), d = docs.get(id);
    if (!d) return fail('That document is not in the project.');
    if (d instanceof Error) throw d;
    return new EntityResolver((other) => usable(docs.get(other)), this.types).resolve(id);
  }

  /** Change entities, prefabs and anything else in the project in one step. Nothing is saved if it throws. */
  edit(label: string, change: (edit: EntityEdit) => void | Promise<void>): Promise<ProjectSave> {
    return this.project.commit(label, async (draft) => {
      const edit = new EntityEdit(await this.all(), draft, this.types);
      await change(edit);
      await edit.finish();
    });
  }
}
const usable = (d: Known | undefined) => (d instanceof Error ? undefined : d);

/** The changes of one step. */
export class EntityEdit {
  private readonly changed = new Map<string, EntitiesDocument>();
  private views = new Map<string, ReadonlyMap<string, EntityNode>>();
  constructor(
    private readonly before: ReadonlyMap<string, Known>,
    /** For anything else that belongs to the same step. */
    readonly draft: ProjectDraft,
    readonly types: ComponentTypes,
  ) {}

  /** Start a new document. The ID is for good. */
  async create(name: string, folder?: string): Promise<EntitiesEdit> {
    const id = await this.draft.add(ENTITIES_KIND, name, emptyEntities(), { ...(folder !== undefined && { folder }) });
    this.changed.set(id, emptyEntities());
    return new EntitiesEdit(this, id);
  }
  open(id: string): EntitiesEdit {
    this.look(id);
    return new EntitiesEdit(this, id);
  }
  /** @internal */
  look(id: string): EntitiesDocument {
    const d = this.changed.get(id) ?? this.before.get(id);
    if (!d) return fail('That document is not in the project.');
    if (d instanceof Error) throw d;
    return d;
  }
  /** @internal A document to write in. */
  write(id: string): EntitiesDocument {
    this.views.clear();
    let d = this.changed.get(id);
    if (!d) this.changed.set(id, (d = structuredClone(this.look(id))));
    return d;
  }
  /** @internal */
  view(id: string): ReadonlyMap<string, EntityNode> {
    let v = this.views.get(id);
    if (!v) this.views.set(id, (v = new EntityResolver((other) => this.changed.get(other) ?? usable(this.before.get(other)), this.types).sparse(id)));
    return v;
  }
  private ids() {
    return new Set([...this.before.keys(), ...this.changed.keys()]);
  }
  /** @internal The only entity at the top of a prefab. */
  rootOf(id: string): string {
    const top = Object.entries(this.look(id).entities).filter(([, e]) => e.parent === null);
    return top.length === 1 ? top[0][0] : fail(`A prefab needs a single entity at the top, and this one has ${top.length}.`);
  }

  /** @internal Paths in one document have changed: follow them in every document that reaches into it. */
  remap(target: string, change: (path: string) => string) {
    const old = new Map<string, EntitiesDocument>();
    for (const id of this.ids()) {
      const d = this.changed.get(id) ?? this.before.get(id)!;
      if (!(d instanceof Error)) old.set(id, structuredClone(d));
    }
    // The documents with paths that may lead into this one: its own, and those that have it in them, however deep.
    const reach = new Set([target]), prefabs = [...old].map(([id, d]) => [id, prefabsIn(d)] as const);
    for (const at of reach) for (const [id, inside] of prefabs) if (inside.has(at)) reach.add(id);
    for (const [id, d] of this.before)
      if (d instanceof Error && !this.changed.has(id) && documentOf(this.draft.manifest, id) && (!d.refs || [...d.refs].some((ref) => reach.has(ref))))
        throw new ComponentError(`${d.message} It may refer to these entities, so they stay as they are.`);
    const follow = (doc: string, path: string): string => {
      if (doc === target) return change(path);
      const top = topOf(path), e = old.get(doc) && entityOf(old.get(doc)!, top);
      return path === top || !e || !isInstance(e) ? path : `${top}/${follow(prefabOf(e), path.slice(top.length + 1))}`;
    };
    for (const id of reach) {
      const was = old.get(id)!, now = structuredClone(was), to = (path: string) => follow(id, path);
      for (const e of Object.values(now.entities)) {
        if (e.parent !== null) e.parent = to(e.parent);
        if (!isInstance(e)) {
          e.components = this.linked(e.components, to);
          continue;
        }
        const prefab = prefabOf(e);
        e.changes = Object.fromEntries(
          Object.entries(e.changes).map(([key, c]) => [
            key === ROOT ? key : follow(prefab, key),
            { ...c, ...(c.components && { components: this.linked(c.components, to) }), ...(c.added && { added: this.linked(c.added, to) }) },
          ]),
        );
      }
      if (!sameJson(now, was)) Object.assign(this.write(id), now);
    }
  }
  /** @internal */
  linked(components: ComponentMap, to: (path: string) => string): ComponentMap {
    return Object.fromEntries(Object.entries(components).map(([name, data]) => [name, this.types.get(name) ? mapGroupEntities(this.types.get(name)!.fields, data, to) : data]));
  }

  /** @internal Components have come from another document. One this game doesn't know brings its version along. */
  carry(from: EntitiesDocument, to: string, maps: Iterable<ComponentMap | undefined>) {
    for (const map of maps)
      for (const name of Object.keys(map ?? {})) {
        if (this.types.get(name)) continue;
        const { versions } = this.write(to);
        if (own(versions, name) && versions[name] !== from.versions[name]) fail(`The component ${name} has another version there, and this game doesn’t know it.`);
        versions[name] = from.versions[name];
      }
  }

  /** @internal Check everything together, and hand it to the project. */
  async finish() {
    // One that two tabs or a file made together stays editable, so that it can be taken out.
    for (const id of this.changed.keys())
      if (this.loops(id, (other) => this.changed.get(other) ?? usable(this.before.get(other))) && !this.loops(id, (other) => usable(this.before.get(other)))) fail('A prefab can’t be inside itself.');
    for (const [id, d] of this.changed) {
      if (!documentOf(this.draft.manifest, id)) continue; // Taken out again in the same step.
      for (const e of Object.values(d.entities)) for (const map of isInstance(e) ? Object.values(e.changes).flatMap((c) => [c.components ?? {}, c.added ?? {}]) : [e.components]) for (const name of Object.keys(map)) d.versions[name] ??= this.types.need(name).version;
      const checked = readEntities(d, this.types), was = this.before.get(id);
      if (!was || !sameJson(checked, was)) await this.draft.write(id, checked);
    }
    if ([...this.types].some((t) => t.check)) this.sound();
  }
  /** What fields can't say alone: refuse what this step has made wrong, not what was wrong already. */
  private sound() {
    const wrong = (docs: (id: string) => EntitiesDocument | undefined, id: string) =>
      new Set(docs(id) ? new EntityResolver(docs, this.types).resolve(id).issues.filter((i) => i.kind === 'bad-component' && i.document === id).map((i) => i.at) : []);
    for (const id of this.changed.keys()) {
      const old = wrong((other) => usable(this.before.get(other)), id);
      for (const at of wrong((other) => this.changed.get(other) ?? usable(this.before.get(other)), id)) if (!old.has(at)) fail(`The fields of ${at} don’t go together.`);
    }
  }
  /** Whether a document leads back to itself, or to others that do. */
  private loops(id: string, docs: (id: string) => EntitiesDocument | undefined): boolean {
    const clear = new Set<string>();
    const visit = (at: string, way: readonly string[]): boolean => {
      if (way.includes(at)) return true;
      const d = docs(at);
      if (d && !clear.has(at)) for (const next of prefabsIn(d)) if (visit(next, [...way, at])) return true;
      clear.add(at);
      return false;
    };
    return visit(id, []);
  }
}

/** One document in an edit. Entities are named by their ID, and what is inside an instance by its path. */
export class EntitiesEdit {
  constructor(
    private readonly edit: EntityEdit,
    readonly id: string,
  ) {}
  private get doc() {
    return this.edit.look(this.id);
  }
  private get types() {
    return this.edit.types;
  }
  private need(path: string): EntityNode {
    return this.edit.view(this.id).get(path) ?? fail('That entity is not there.');
  }
  private ownEntity(id: string): Entity {
    this.need(id);
    return entityOf(this.edit.write(this.id), id) ?? fail('That belongs to a prefab. Change it there, or take the instance apart first.');
  }
  private last(parent: string | null) {
    let order = 0;
    for (const n of this.edit.view(this.id).values()) if (n.parent === parent) order = Math.max(order, n.order);
    return Math.floor(order) + 1;
  }
  /** Everything in it, by path. */
  paths() {
    return [...this.edit.view(this.id).keys()];
  }
  /** Whether an entity has a component, from here or from a prefab. */
  has(path: string, component: string) {
    return own(this.need(path).components, component);
  }
  /** Whether this document has an instance of a prefab there. */
  isInstance(path: string) {
    const e = entityOf(this.doc, path);
    return !!e && isInstance(e);
  }

  // ---- entities ----
  add(name: string, o: { parent?: string | null; order?: number; components?: ComponentMap } = {}): string {
    checkEntityName(name);
    const { parent = null } = o, id = newEntityId();
    if (parent !== null) this.need(parent);
    const order = o.order ?? this.last(parent), components: ComponentMap = {};
    for (const [n, data] of Object.entries(o.components ?? {})) components[n] = this.fresh(n, data);
    this.edit.write(this.id).entities[id] = { name: name.trim(), parent, order, components };
    return id;
  }
  /** Put an instance of a prefab in. */
  place(prefab: string, o: { parent?: string | null; order?: number; name?: string } = {}): string {
    this.edit.rootOf(prefab);
    const { parent = null } = o, id = newEntityId();
    if (o.name !== undefined) checkEntityName(o.name);
    if (parent !== null) this.need(parent);
    const order = o.order ?? this.last(parent);
    this.edit.write(this.id).entities[id] = { ...(o.name !== undefined && { name: o.name.trim() }), parent, order, prefab: projectRef(ENTITIES_KIND, prefab), changes: {} };
    return id;
  }
  /** `null`: an instance, or something inside one, goes by its prefab's name again. */
  rename(path: string, name: string | null) {
    if (name !== null) checkEntityName(name);
    this.need(path);
    const e = entityOf(this.edit.write(this.id), path);
    if (e && !isInstance(e)) e.name = name?.trim() ?? fail('Only an instance has a prefab to take its name from.');
    else {
      const at: { name?: string } = e ?? this.change(path);
      if (name === null) delete at.name;
      else at.name = name.trim();
      this.tidy(path);
    }
  }
  /** Under another entity, or to another place among its siblings. What comes from a prefab only changes its order. */
  move(path: string, to: { parent?: string | null; order?: number }) {
    this.need(path);
    if (to.parent !== undefined && to.parent !== null) this.need(to.parent);
    if (to.order !== undefined && !Number.isFinite(to.order)) fail('Invalid order.');
    if (!entityOf(this.doc, path)) {
      if (to.parent !== undefined && to.parent !== this.need(path).parent) fail('That belongs to a prefab. Move it there, or take the instance apart first.');
      if (to.order !== undefined) this.change(path).order = to.order;
      return;
    }
    if (to.parent !== undefined && to.parent !== null && this.below(path).has(to.parent)) fail('An entity can’t be inside itself.');
    const order = to.order ?? (to.parent !== undefined ? this.last(to.parent) : undefined), e = this.ownEntity(path);
    if (to.parent !== undefined) e.parent = to.parent;
    if (order !== undefined) e.order = order;
  }
  /** An entity and everything below it, by path. */
  private below(path: string): Set<string> {
    const children = new Map<string, string[]>(), out = new Set([path]);
    for (const [p, n] of this.edit.view(this.id)) if (n.parent !== null) children.set(n.parent, [...(children.get(n.parent) ?? []), p]);
    for (const p of out) for (const c of children.get(p) ?? []) out.add(c);
    return out;
  }
  /** Take an entity out, with everything below it. */
  remove(path: string) {
    this.need(path);
    const gone = this.below(path), d = this.edit.write(this.id);
    for (const p of gone) delete d.entities[p];
    if (path.includes('/')) {
      const [e, key] = this.instance(path);
      e.changes[key] = { removed: true };
    }
  }

  // ---- components ----
  private fresh(name: string, data: unknown = {}): Data {
    const type = this.types.need(name);
    return readComponent(type, type.version, data, type.label);
  }
  /** Where the changes to something in an instance are kept. */
  private instance(path: string): [InstanceEntity, string] {
    const top = topOf(path), e = entityOf(this.edit.write(this.id), top);
    return e && isInstance(e) ? [e, path === top ? ROOT : path.slice(top.length + 1)] : fail('That is not an instance.');
  }
  private change(path: string): EntityChange {
    const [e, key] = this.instance(path);
    return own(e.changes, key) ? e.changes[key] : (e.changes[key] = {});
  }
  private plain(path: string) {
    const e = entityOf(this.doc, path);
    return !!e && !isInstance(e);
  }
  addComponent(path: string, name: string, data: Data = {}) {
    if (own(this.need(path).components, name)) fail(`There is a component ${name} already.`);
    const next = this.fresh(name, data);
    if (this.plain(path)) (this.ownEntity(path) as { components: ComponentMap }).components[name] = next;
    else (this.change(path).added ??= {})[name] = next;
  }
  removeComponent(path: string, name: string) {
    if (!own(this.need(path).components, name)) fail(`There is no component ${name}.`);
    if (this.plain(path)) {
      delete (this.ownEntity(path) as { components: ComponentMap }).components[name];
      return;
    }
    const c = this.change(path);
    if (c.components) delete c.components[name];
    if (c.added && own(c.added, name)) delete c.added[name];
    else c.without = [...new Set([...(c.without ?? []), name])].sort();
    this.tidy(path);
  }
  /** Set a field: `set(id, 'car.handling.grip', 0.9)`. In an instance only this is different from the prefab. */
  set(path: string, at: string, value: unknown) {
    const { keys, steps, data, inside } = this.reach(path, at), f = steps.at(-1)!;
    if (inside && hasMap(f)) fail(`Change the entries of ${at} one by one, so that the others still follow the prefab.`);
    data[keys.at(-1)!] = readSparse(f, value, at);
  }
  /** Put an entry into a map. */
  addEntry(path: string, at: string, key: string, value: unknown = {}) {
    const { data, inside, steps } = this.reach(path, `${at}.${key}`, true), next = readSparse(steps.at(-1)!, value, `${at}.${key}`);
    data[key] = inside ? { [ADDED]: next } : next;
  }
  removeEntry(path: string, at: string) {
    const { keys, steps, data, inside } = this.reach(path, at), key = keys.at(-1)!;
    if (steps.at(-2)?.kind !== 'map') fail(`${at} is not an entry of a map.`);
    const mine = own(data, key) && isAdded(data[key]);
    if (inside && !mine) data[key] = { [REMOVED]: true };
    else delete data[key];
    this.tidy(path);
  }
  /** Find the record that holds a field, and make the way to it. `free`: the last step must not be there yet. */
  private reach(path: string, at: string, free = false) {
    const [name, field] = partsOf(at), node = this.need(path), type = this.types.need(name);
    if (!own(node.components, name)) fail(`There is no component ${name}.`);
    if (!field) fail('Name a field of the component.');
    const { keys, steps } = fieldAt(type.fields, field);
    // What is there now, whoever set it.
    let now: Json | undefined = fillGroup(type.fields, node.components[name]);
    keys.forEach((k, i) => {
      const there = now !== null && typeof now === 'object' && own(now, k), last = i === keys.length - 1;
      if (free && last && steps[i - 1]?.kind !== 'map') fail(`${at} is not an entry of a map.`);
      if (free && last ? there : !there) fail(there ? `There is an entry ${k} already.` : `There is no ${name}.${keys.slice(0, i + 1).join('.')}.`);
      now = there ? (now as Data)[k] : undefined;
    });
    let data: Data, inside = false;
    if (this.plain(path)) data = (this.ownEntity(path) as { components: ComponentMap }).components[name];
    else {
      const c = this.change(path);
      inside = !(c.added && own(c.added, name));
      data = inside ? ((c.components ??= {})[name] ??= {}) : c.added![name];
    }
    for (let i = 0; i < keys.length - 1; i++) {
      const k = keys[i];
      // An own map stands for all of the default's entries.
      if (!own(data, k)) data[k] = steps[i].kind === 'map' && !inside ? structuredClone(steps[i].default) : {};
      let next = data[k] as Data;
      if (isAdded(next)) {
        next = next[ADDED] as Data;
        inside = false;
      }
      data = next;
    }
    return { keys, steps, data, inside };
  }
  /** Follow the prefab again: in one field (`car.speed`), one component (`car`), or everything about an entity. */
  reset(path: string, at?: string) {
    const [e, key] = this.instance(path);
    if (!own(e.changes, key)) return;
    const c = e.changes[key];
    if (at === undefined) delete e.changes[key];
    else {
      const [name, field] = partsOf(at);
      if (!field) {
        delete c.components?.[name];
        delete c.added?.[name];
        if (c.without) c.without = c.without.filter((n) => n !== name);
      } else this.cut(c, name, field);
    }
    this.tidy(path);
  }
  /** Take one change out and return it, in the records it was in. */
  private cut(c: EntityChange, name: string, field: string): Data | undefined {
    const keys = field.split('.'), way: Data[] = [];
    let at = c.components?.[name] as Json | undefined;
    for (const k of keys) {
      if (at === undefined || at === null || typeof at !== 'object' || !own(at, k) || isAdded(at)) return undefined;
      way.push(at as Data);
      at = (at as Data)[k];
    }
    let out: Json = at!;
    for (let i = keys.length - 1; i >= 0; i--) out = { [keys[i]]: out };
    delete way.at(-1)![keys.at(-1)!];
    for (let i = way.length - 1; i > 0; i--) if (!Object.keys(way[i]).length) delete way[i - 1][keys[i - 1]];
    return out as Data;
  }
  /** Leave no empty records behind. */
  private tidy(path: string) {
    if (this.plain(path)) return;
    const [e, key] = this.instance(path), c = e.changes[key];
    if (!c) return;
    if (c.components) for (const [n, d] of Object.entries(c.components)) if (!Object.keys(d).length) delete c.components[n];
    for (const k of ['components', 'added'] as const) if (c[k] && !Object.keys(c[k]!).length) delete c[k];
    if (c.without && !c.without.length) delete c.without;
    if (!Object.keys(c).length) delete e.changes[key];
  }
  /** What a field is, and who set it. */
  field(path: string, at: string): FieldState {
    const [name, field] = partsOf(at), node = this.need(path), type = this.types.need(name);
    if (!own(node.components, name)) fail(`There is no component ${name}.`);
    const { keys } = fieldAt(type.fields, field), find = (from: Json | undefined): Json | undefined => {
      for (const k of keys) {
        if (isAdded(from)) from = from[ADDED];
        from = from !== null && typeof from === 'object' && own(from, k) ? (from as Data)[k] : undefined;
      }
      return from;
    };
    const value = find(fillGroup(type.fields, node.components[name]));
    if (value === undefined) return fail(`There is no ${at}.`);
    const e = entityOf(this.doc, topOf(path)), key = path === topOf(path) ? ROOT : path.slice(topOf(path).length + 1);
    const c = e && isInstance(e) ? (own(e.changes, key) ? e.changes[key] : {}) : undefined;
    const here = c ? c.added && own(c.added, name) ? c.added[name] : c.components?.[name] : node.components[name];
    return { value, from: find(here) !== undefined ? 'here' : find(node.components[name]) !== undefined ? 'prefab' : 'default' };
  }

  // ---- prefabs ----
  /**
   * Hand changes of an instance on to its prefab, so that every other instance has them too: one field, one component,
   * or everything about an entity.
   */
  apply(path: string, at?: string) {
    const [e, key] = this.instance(path), prefab = prefabOf(e), root = this.edit.rootOf(prefab), top = topOf(path);
    const c = own(e.changes, key) ? e.changes[key] : undefined;
    if (!c) return;
    let part: EntityChange;
    if (at === undefined) {
      part = c;
      delete e.changes[key];
    } else {
      const [name, field] = partsOf(at);
      if (field) {
        const data = this.cut(c, name, field);
        if (!data) return;
        part = { components: { [name]: data } };
      } else {
        part = {
          ...(c.components && own(c.components, name) && { components: { [name]: c.components[name] } }), ...(c.added && own(c.added, name) && { added: { [name]: c.added[name] } }),
          ...(c.without?.includes(name) && { without: [name] }),
        };
        this.reset(path, name);
      }
    }
    const to = (link: string) => (link === top ? root : link.startsWith(top + '/') ? link.slice(top.length + 1) : fail('It leads to an entity outside the instance, which the prefab can’t know.'));
    if (part.components) part.components = this.edit.linked(part.components, to);
    if (part.added) part.added = this.edit.linked(part.added, to);
    this.edit.carry(this.doc, prefab, [part.components, part.added]);
    if (own(e.changes, key)) this.tidy(path);
    new EntitiesEdit(this.edit, prefab).take(key === ROOT ? root : key, part);
  }
  /** Take changes over from an instance. */
  private take(path: string, c: EntityChange) {
    this.need(path);
    if (c.removed) return this.remove(path);
    const e = entityOf(this.edit.write(this.id), path);
    if (e) {
      if (c.name !== undefined) e.name = c.name;
      if (c.order !== undefined) e.order = c.order;
    }
    if (e && !isInstance(e)) e.components = this.onto(e.components, c);
    else {
      const [i, key] = this.instance(path), { name: _, order: __, ...rest } = c;
      i.changes[key] = this.merged(own(i.changes, key) ? i.changes[key] : {}, e ? rest : c);
      this.tidy(path);
    }
  }
  /** Components with changes put over them. */
  private onto(components: ComponentMap, c: EntityChange): ComponentMap {
    const out = { ...components };
    for (const n of c.without ?? []) delete out[n];
    Object.assign(out, c.added);
    for (const [n, d] of Object.entries(c.components ?? {})) if (own(out, n)) out[n] = overlayGroup(this.together(n), out[n], d, n, () => {});
    return out;
  }
  private together(name: string) {
    return (this.types.get(name) ?? fail(`This game doesn’t know the component ${name}, so it can’t put the changes in it together with the prefab’s.`)).fields;
  }
  /** Two changes to the same entity as one, the second over the first. */
  private merged(a: EntityChange, b: EntityChange): EntityChange {
    if (a.removed || b.removed) return { removed: true };
    const out: EntityChange = { ...a, ...(b.name !== undefined && { name: b.name }), ...(b.order !== undefined && { order: b.order }) };
    const components = { ...a.components }, added = { ...a.added }, without = new Set(a.without);
    for (const n of b.without ?? []) {
      if (own(added, n)) delete added[n];
      else without.add(n);
      delete components[n];
    }
    for (const [n, d] of Object.entries(b.added ?? {})) {
      added[n] = d;
      delete components[n];
    }
    for (const [n, d] of Object.entries(b.components ?? {})) {
      if (own(added, n)) added[n] = overlayGroup(this.together(n), added[n], d, n, () => {});
      else if (!without.has(n)) components[n] = own(components, n) ? overlayGroup(this.together(n), components[n], d, n, () => {}, 'change') : d;
    }
    return { ...out, components, added, without: [...without].sort() };
  }

  /** Make a prefab of an entity and everything below it, and leave an instance in its place. */
  async extract(id: string, name: string, folder?: string): Promise<EntitiesEdit> {
    this.ownEntity(id);
    const inside = this.below(id), d = this.doc, part: EntitiesDocument['entities'] = {};
    const to = (link: string) => (inside.has(link) ? link : fail('Something in it leads to an entity outside, which a prefab can’t know.'));
    for (const [key, e] of Object.entries(d.entities)) {
      if (!inside.has(key)) continue;
      const copy = structuredClone(e);
      if (key === id) copy.parent = null;
      if (!isInstance(copy)) copy.components = this.edit.linked(copy.components, to);
      else
        for (const c of Object.values(copy.changes)) {
          if (c.components) this.edit.linked(c.components, to);
          if (c.added) this.edit.linked(c.added, to);
        }
      part[key] = copy;
    }
    const prefab = await this.edit.create(name, folder);
    this.edit.write(prefab.id).entities = part;
    this.edit.carry(d, prefab.id, componentsIn(part));
    const now = this.edit.write(this.id), { parent, order } = now.entities[id];
    for (const key of Object.keys(part)) delete now.entities[key];
    now.entities[id] = { parent, order, prefab: projectRef(ENTITIES_KIND, prefab.id), changes: {} };
    this.edit.remap(this.id, (path) => (topOf(path) !== id && own(part, topOf(path)) ? `${id}/${path}` : path));
    return prefab;
  }

  /**
   * Take an instance apart: its entities become this document's own, with the changes in them, and no longer follow the
   * prefab. Instances within it stay instances. Changes to what is no longer there are dropped.
   */
  unpack(id: string) {
    this.ownEntity(id);
    const [e] = this.instance(id), prefab = prefabOf(e), root = this.edit.rootOf(prefab), from = this.edit.look(prefab), there = this.edit.view(this.id);
    const names = new Map<string, string>(), d = this.edit.write(this.id), into = (path: string) => (path === root ? id : `${id}/${path}`);
    for (const key of Object.keys(from.entities)) if (there.has(into(key))) names.set(key, key === root ? id : own(d.entities, key) ? newEntityId() : key);
    const changes = (key: string): EntityChange => (own(e.changes, key) ? e.changes[key] : {});
    this.edit.carry(from, this.id, componentsIn(from.entities));
    for (const [key, name] of names) {
      const was = structuredClone(from.entities[key]), c = structuredClone(changes(key === root ? ROOT : key)), { name: _, order: __, ...rest } = c;
      const base = {
        parent: key === root ? e.parent : into(was.parent!), order: key === root ? e.order : (c.order ?? was.order),
        ...((key === root ? e.name : c.name) ?? was.name) !== undefined && { name: (key === root ? e.name : c.name) ?? was.name },
      };
      if (!isInstance(was)) {
        d.entities[name] = { ...base, name: base.name!, components: this.onto(this.edit.linked(was.components, into), rest) };
        continue;
      }
      const all: InstanceEntity['changes'] = {};
      for (const [k, x] of Object.entries(was.changes)) all[k] = { ...x, ...(x.components && { components: this.edit.linked(x.components, into) }), ...(x.added && { added: this.edit.linked(x.added, into) }) };
      all[ROOT] = this.merged(all[ROOT] ?? {}, rest);
      for (const [k, x] of Object.entries(e.changes)) if (k.startsWith(key + '/')) all[k.slice(key.length + 1)] = this.merged(all[k.slice(key.length + 1)] ?? {}, structuredClone(x));
      d.entities[name] = { ...base, prefab: was.prefab, changes: all };
    }
    this.edit.remap(this.id, (path) => {
      if (topOf(path) !== id || path === id) return path;
      const rest = path.slice(id.length + 1), top = topOf(rest), name = names.get(top);
      return name ? name + rest.slice(top.length) : path;
    });
    for (const name of names.values()) if (isInstance(d.entities[name] ?? entityOf(this.doc, name)!)) for (const k of Object.keys((entityOf(this.doc, name) as InstanceEntity).changes)) this.tidy(k === ROOT ? name : `${name}/${k}`);
    this.keepOrder(id, there, (path) => {
      const rest = path.slice(id.length + 1), top = topOf(rest);
      return (names.get(top) ?? top) + rest.slice(top.length);
    });
  }

  /** Siblings with the same order come by their ids, and some below `id` have new ones now: say in numbers how they stood. */
  private keepOrder(id: string, was: ReadonlyMap<string, EntityNode>, moved: (path: string) => string) {
    const groups = new Map<string, string[]>();
    for (const [path, n] of was) {
      if (n.parent === null) continue;
      const key = `${n.parent} ${n.order}`, group = groups.get(key);
      if (group) group.push(path);
      else groups.set(key, [path]);
    }
    for (const group of groups.values()) {
      if (group.length < 2 || !group.some((p) => p.startsWith(id + '/'))) continue;
      const now = group.sort(comparePaths).map((p) => (p.startsWith(id + '/') ? moved(p) : p));
      if (now.every((p, i) => !i || comparePaths(now[i - 1], p) < 0)) continue;
      const { parent, order } = was.get(group[0])!;
      let next = order + 1;
      for (const n of was.values()) if (n.parent === parent && n.order > order) next = Math.min(next, n.order);
      now.forEach((p, i) => i && this.move(p, { order: order + ((next - order) * i) / now.length }));
    }
  }
}
