/** From documents with instances in instances to the plain list of entities a game runs. */
import { isInstance, prefabOf, ROOT, type ComponentMap, type EntitiesDocument, type EntityChange, type InstanceEntity } from './document';
import { ComponentError, mapGroupEntities, overlayGroup, type Json } from './fields';
import { wholeComponent, type ComponentTypes } from './types';

/** Something in a document that has no effect, because what it was about is gone or not known. It is kept. */
export interface EntityIssue {
  kind:
    | 'missing-prefab' | 'prefab-loop' | 'no-single-root' | 'too-many'
    /** A change to an entity, a component or an entry the prefab no longer has. */
    | 'gone-entity' | 'gone-component' | 'gone-entry'
    /** Something added below an entity that is gone. It is below the instance now. */
    | 'gone-parent'
    /** A field that led to an entity that is gone. It is empty now. */
    | 'gone-link'
    | 'unknown-component' | 'bad-component';
  /** The document it is written in. */
  document: string;
  /** The entity of that document. */
  entity: string;
  /** What about it: a path to an entity, or `path: component.field`. */
  at: string;
}
export interface ResolvedEntity {
  /** The same on every load. */
  path: string;
  name: string;
  parent: string | null;
  order: number;
  /** Every field of every component. Those of a type this game doesn't know are left out. */
  components: Record<string, Record<string, Json>>;
}
export interface ResolvedEntities {
  /** Parents before their children, and children in order. */
  entities: ResolvedEntity[];
  issues: EntityIssue[];
}
/** The most entities a document may come to with everything its instances bring. */
export const RESOLVED_LIMIT = 100_000;
const DEPTH = 32;

/** Which of two siblings with the same order comes first. */
export const comparePaths = (p: string, q: string) => compare(p.slice(p.lastIndexOf('/') + 1), q.slice(q.lastIndexOf('/') + 1)) || compare(p, q);

/** An entity with its sparse data, before the defaults. */
export interface EntityNode {
  name: string;
  parent: string | null;
  order: number;
  components: ComponentMap;
  /** The document and entity to name in an issue about its links. */
  document: string;
  entity: string;
}
type Nodes = Map<string, EntityNode>;

export class EntityResolver {
  private readonly done = new Map<string, { nodes: Nodes; root: string | null }>();
  private readonly issues: EntityIssue[] = [];
  private count = 0;
  constructor(
    /** A document by its ID, or undefined when the project doesn't have it. */
    private readonly load: (id: string) => EntitiesDocument | undefined,
    private readonly types: ComponentTypes,
  ) {}

  resolve(id: string): ResolvedEntities {
    this.issues.length = this.count = 0;
    this.done.clear();
    const { nodes } = this.nodes(id, []), children = new Map<string | null, [string, EntityNode][]>();
    for (const entry of nodes) {
      const list = children.get(entry[1].parent);
      if (list) list.push(entry);
      else children.set(entry[1].parent, [entry]);
    }
    const entities: ResolvedEntity[] = [];
    const visit = (parent: string | null): void => {
      for (const [path, n] of (children.get(parent) ?? []).sort(([p, a], [q, b]) => a.order - b.order || comparePaths(p, q))) {
        entities.push({ path, name: n.name, parent, order: n.order, components: this.whole(path, n, nodes) });
        visit(path);
      }
    };
    visit(null);
    return { entities, issues: [...this.issues] };
  }

  /** The entities of a document by their path, with only what was set. */
  sparse(id: string): ReadonlyMap<string, EntityNode> {
    this.issues.length = this.count = 0;
    this.done.clear();
    return this.nodes(id, []).nodes;
  }

  private whole(path: string, n: EntityNode, nodes: Nodes) {
    const out: ResolvedEntity['components'] = {};
    for (const name of Object.keys(n.components).sort()) {
      const type = this.types.get(name), about = { document: n.document, entity: n.entity, at: `${path}: ${name}` };
      if (!type) {
        this.issues.push({ kind: 'unknown-component', ...about });
        continue;
      }
      const linked = mapGroupEntities(type.fields, n.components[name], (to) => {
        if (nodes.has(to)) return to;
        this.issues.push({ kind: 'gone-link', ...about });
        return null;
      });
      try {
        out[name] = wholeComponent(type, linked, name);
      } catch (e) {
        if (!(e instanceof ComponentError)) throw e;
        // Each side was right by itself, and together they are not. A game gets the defaults.
        this.issues.push({ kind: 'bad-component', ...about });
        out[name] = wholeComponent(type, {}, name);
      }
    }
    return out;
  }

  /** A document's entities by their path in it. Worked out once, however many instances there are. */
  private nodes(id: string, inside: readonly string[]): { nodes: Nodes; root: string | null } {
    const known = this.done.get(id);
    if (known) return known;
    const doc = this.load(id)!, out: Nodes = new Map(), removed = new Set<string>(), added: [string, EntityNode][] = [];
    const way = [...inside, id];
    for (const [key, e] of Object.entries(doc.entities).sort(([a], [b]) => (a < b ? -1 : 1))) {
      const own = { parent: e.parent, order: e.order, document: id, entity: key };
      if (!isInstance(e)) out.set(key, { ...own, name: e.name, components: e.components });
      else this.instance(key, e, own, way, out, removed);
      if (e.parent !== null) added.push([key, out.get(key)!]);
      if (out.size > RESOLVED_LIMIT) throw new ComponentError(`These entities come to more than ${RESOLVED_LIMIT} with everything their prefabs bring.`);
    }
    // What the instance took out goes with everything below it. What the prefab lost leaves its children behind.
    for (const [key, n] of added) {
      if (out.has(n.parent!)) continue;
      this.issues.push({ kind: 'gone-parent', document: id, entity: key, at: n.parent! });
      n.parent = n.parent!.split('/', 1)[0];
    }
    if (removed.size) {
      const below = new Map<string, string[]>();
      for (const [key, n] of out) {
        if (n.parent === null) continue;
        const list = below.get(n.parent);
        if (list) list.push(key);
        else below.set(n.parent, [key]);
      }
      for (const key of removed) {
        out.delete(key);
        for (const child of below.get(key) ?? []) removed.add(child);
      }
    }
    const top = [...out].filter(([, n]) => n.parent === null), result = { nodes: out, root: top.length === 1 ? top[0][0] : null };
    this.done.set(id, result);
    return result;
  }

  private instance(key: string, e: InstanceEntity, own: Pick<EntityNode, 'parent' | 'order' | 'document' | 'entity'>, way: readonly string[], out: Nodes, removed: Set<string>) {
    const prefab = prefabOf(e), issue = (kind: EntityIssue['kind'], at = key) => void this.issues.push({ kind, document: own.document, entity: key, at });
    const empty = () => void out.set(key, { ...own, name: e.name ?? 'Missing prefab', components: {} });
    if (way.includes(prefab) || way.length >= DEPTH) return issue('prefab-loop'), empty();
    if (!this.load(prefab)) return issue('missing-prefab'), empty();
    const { nodes, root } = this.nodes(prefab, way);
    if (root === null) return issue('no-single-root'), empty();
    const from = (path: string) => (path === root ? key : `${key}/${path}`);
    this.count += nodes.size;
    if (this.count > RESOLVED_LIMIT * 4 || out.size + nodes.size > RESOLVED_LIMIT) throw new ComponentError(`These entities come to more than ${RESOLVED_LIMIT} with everything their prefabs bring.`);
    for (const [path, n] of nodes)
      out.set(from(path), {
        ...n, components: this.moved(n.components, from), parent: n.parent === null ? own.parent : from(n.parent),
        ...(path === root && { order: own.order, name: e.name ?? n.name }),
      });
    for (const [path, c] of Object.entries(e.changes)) {
      const at = path === ROOT ? key : `${key}/${path}`, n = out.get(at);
      if (!n) {
        issue('gone-entity', at);
        continue;
      }
      if (c.removed) {
        removed.add(at);
        continue;
      }
      Object.assign(n, { document: own.document, entity: key }, c.name !== undefined && { name: c.name }, c.order !== undefined && { order: c.order });
      n.components = this.changed(n.components, c, (kind, where) => issue(kind, `${at}: ${where}`));
    }
  }

  private moved(components: ComponentMap, to: (path: string) => string): ComponentMap {
    return Object.fromEntries(
      Object.entries(components).map(([name, data]) => {
        const type = this.types.get(name);
        return [name, type ? mapGroupEntities(type.fields, data, to) : data];
      }),
    );
  }
  private changed(components: ComponentMap, c: EntityChange, issue: (kind: 'gone-component' | 'gone-entry', at: string) => void): ComponentMap {
    const out = { ...components };
    for (const name of c.without ?? []) {
      if (Object.hasOwn(out, name)) delete out[name];
      else issue('gone-component', name);
    }
    for (const [name, data] of Object.entries(c.added ?? {})) out[name] = data;
    for (const [name, data] of Object.entries(c.components ?? {})) {
      const type = this.types.get(name);
      if (!Object.hasOwn(out, name)) issue('gone-component', name);
      else out[name] = type ? overlayGroup(type.fields, out[name], data, name, (at) => issue('gone-entry', at)) : { ...out[name], ...data };
    }
    return out;
  }
}
/** At the same place their own IDs decide, which stay when a part becomes a prefab or stops being one. */
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Which documents a document has instances of. */
export const prefabsIn = (d: EntitiesDocument) => new Set(Object.values(d.entities).filter(isInstance).map(prefabOf));