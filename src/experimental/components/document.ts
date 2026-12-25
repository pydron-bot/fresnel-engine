/**
 * A document of entities. It serves as a scene, and with a single entity at the top as a prefab. An entity either has
 * components of its own, or it is an instance of another document and holds only what is different here.
 *
 *   "e-…": { "name": "Door", "parent": "e-…", "order": 2, "components": { "hinge": { "speed": 3 } } }
 *   "e-…": { "name": "Unit 7", "parent": null, "order": 1, "prefab": "ref:entities:d-…",
 *            "changes": { ".": { "components": { "paint": { "color": "#1040a0" } } }, "e-…": { "removed": true } } }
 *
 * An ID never changes. What is inside an instance is reached by a path, `<instance>/<entity>`, which is the same on
 * every load as well.
 */
import { canonicalJson } from '../canonicalJson';
import { formatVersion, refuseNewer } from '../formatVersion';
import { parseProjectRef, type ProjectRef } from '../projectManifest';
import type { ProjectDocumentKind } from '../projectKinds';
import { ComponentError, isEntityPath, type Json } from './fields';
import { readComponent, type ComponentTypes } from './types';

export const ENTITIES_FORMAT = 'fresnel-entities-v1';
export const ENTITIES_KIND = 'entities';
const VERSION = 1;
/** The most entities in one document, before its instances are filled in. */
export const ENTITIES_LIMIT = 20_000;
/** What an instance calls the entity it takes the place of. */
export const ROOT = '.';

export type ComponentMap = Record<string, Record<string, Json>>;
/** What an instance changes about one entity of its prefab. */
export interface EntityChange {
  name?: string;
  order?: number;
  /** Not in this instance, nor anything below it. */
  removed?: true;
  /** Only the fields that are different. */
  components?: ComponentMap;
  /** Components the prefab doesn't have there. */
  added?: ComponentMap;
  /** Components it has and this instance doesn't. */
  without?: string[];
}
export interface PlainEntity {
  name: string;
  /** An entity here, or one inside an instance. */
  parent: string | null;
  /** Among those with the same parent. */
  order: number;
  components: ComponentMap;
}
export interface InstanceEntity {
  /** Left out: as in the prefab. */
  name?: string;
  parent: string | null;
  order: number;
  prefab: ProjectRef<typeof ENTITIES_KIND>;
  changes: Record<string, EntityChange>;
}
export type Entity = PlainEntity | InstanceEntity;
export interface EntitiesDocument {
  format: typeof ENTITIES_FORMAT;
  /** The version of every component type the data below was written with. */
  versions: Record<string, number>;
  entities: Record<string, Entity>;
}
export const isInstance = (e: Entity): e is InstanceEntity => Object.hasOwn(e, 'prefab');
export const emptyEntities = (): EntitiesDocument => ({ format: ENTITIES_FORMAT, versions: {}, entities: {} });
export function newEntityId() {
  const letters = 'abcdefghijkmnpqrstuvwxyz23456789';
  return 'e-' + Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => letters[n & 31]).join('');
}
export const entityOf = (d: EntitiesDocument, id: string): Entity | undefined => (Object.hasOwn(d.entities, id) ? d.entities[id] : undefined);
export const prefabOf = (e: InstanceEntity) => parseProjectRef(e.prefab)!.id;

const ID = /^e-[a-z0-9]{16}$/;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const bad = (message: string): never => {
  throw new ComponentError(message);
};
function only(v: Record<string, unknown>, fields: readonly string[], what: string) {
  const other = Object.keys(v).find((k) => !fields.includes(k));
  if (other !== undefined) bad(`${what} has a field it shouldn’t: "${other.slice(0, 40)}"`);
}
export function checkEntityName(name: unknown): asserts name is string {
  // eslint-disable-next-line no-control-regex
  if (typeof name !== 'string' || !name.trim() || name.length > 100 || /[\x00-\x1f\x7f]/.test(name)) bad('An entity needs a name of 1 to 100 characters.');
}

/**
 * Check a document and bring its components up to date. Returns a new one. Components this game doesn't know are kept
 * as they are, with their version.
 */
export function readEntities(value: unknown, types: ComponentTypes): EntitiesDocument {
  if (!isObject(value)) return bad('This is not a document of entities.');
  refuseNewer('document of entities', formatVersion(value.format, 'fresnel-entities'), VERSION);
  if (value.format !== ENTITIES_FORMAT) bad('This is not a document of entities.');
  only(value, ['format', 'versions', 'entities'], 'The document');
  if (!isObject(value.versions) || !isObject(value.entities)) return bad('The document has no list of entities or versions.');
  const written = value.versions, entities: EntitiesDocument['entities'] = {}, used = new Set<string>();
  for (const [name, v] of Object.entries(written)) if (!Number.isSafeInteger(v) || (v as number) < 1) bad(`The version of the component "${name.slice(0, 40)}" is not valid.`);
  const read = (map: unknown, at: string, change: boolean): ComponentMap => {
    if (!isObject(map)) return bad(`${at} has no list of components.`);
    const out: ComponentMap = {};
    for (const [name, data] of Object.entries(map)) {
      if (!Object.hasOwn(written, name)) bad(`${at} has the component "${name.slice(0, 40)}", and the document doesn’t say its version.`);
      const type = types.get(name);
      used.add(name);
      if (!isObject(data)) bad(`${at}: ${name} must be a record.`);
      out[name] = type ? readComponent(type, written[name] as number, data, `${at}: ${type.label}`, change) : (structuredClone(data) as Record<string, Json>);
    }
    return out;
  };
  const ids = Object.entries(value.entities);
  if (ids.length > ENTITIES_LIMIT) bad(`The document has ${ids.length} entities. The most is ${ENTITIES_LIMIT}.`);
  for (const [id, e] of ids) {
    if (!ID.test(id)) bad(`"${id.slice(0, 40)}" is not a valid ID.`);
    if (!isObject(e)) return bad(`${id} is not described.`);
    if (e.name !== undefined || !Object.hasOwn(e, 'prefab')) checkEntityName(e.name);
    const at = `“${(e.name as string | undefined) ?? id}”`;
    if (e.parent !== null && !isEntityPath(e.parent)) bad(`${at} has no valid parent.`);
    if (typeof e.order !== 'number' || !Number.isFinite(e.order)) bad(`${at} has no valid order.`);
    const base = { ...(e.name !== undefined && { name: e.name as string }), parent: e.parent as string | null, order: (e.order as number) || 0 };
    if (!Object.hasOwn(e, 'prefab')) {
      only(e, ['name', 'parent', 'order', 'components'], at);
      entities[id] = { ...base, name: e.name as string, components: read(e.components, at, false) };
      continue;
    }
    only(e, ['name', 'parent', 'order', 'prefab', 'changes'], at);
    const ref = parseProjectRef(e.prefab);
    if (ref?.kind !== ENTITIES_KIND || ref.dependency) bad(`${at} is an instance of nothing valid.`);
    if (!isObject(e.changes)) return bad(`${at} has no list of changes.`);
    const changes: InstanceEntity['changes'] = {};
    for (const [path, c] of Object.entries(e.changes)) {
      if (path !== ROOT && !isEntityPath(path)) bad(`${at} changes "${(path as string).slice(0, 40)}", which can’t be an entity.`);
      if (!isObject(c)) return bad(`${at} has a change that says nothing.`);
      only(c, ['name', 'order', 'removed', 'components', 'added', 'without'], `A change in ${at}`);
      const out: EntityChange = {};
      if (c.name !== undefined) {
        checkEntityName(c.name);
        out.name = c.name;
      }
      if (c.order !== undefined) out.order = typeof c.order === 'number' && Number.isFinite(c.order) ? c.order || 0 : bad(`${at} has a change with no valid order.`);
      if (c.removed !== undefined) out.removed = c.removed === true && path !== ROOT ? true : bad(`${at} can’t remove that.`);
      if (path === ROOT && (out.name !== undefined || out.order !== undefined)) bad(`${at} has its name and order in itself.`);
      if (c.components !== undefined) out.components = read(c.components, at, true);
      if (c.added !== undefined) out.added = read(c.added, at, false);
      if (c.without !== undefined) out.without = Array.isArray(c.without) && c.without.every((n) => typeof n === 'string') ? [...new Set(c.without as string[])].sort() : bad(`${at} has no valid list of components to leave out.`);
      changes[path] = out;
    }
    entities[id] = { ...base, prefab: e.prefab as InstanceEntity['prefab'], changes };
  }
  for (const [id, e] of Object.entries(entities)) {
    // Up through entities of this document. Where an instance's inside begins, its own parent goes on.
    const seen = new Set([id]);
    for (let p = e.parent; p !== null; ) {
      const top = p.split('/', 1)[0], up = Object.hasOwn(entities, top) ? entities[top] : undefined;
      if (!up) bad(`“${e.name ?? id}” belongs to an entity that isn’t there.`);
      if (seen.has(top)) bad(`“${e.name ?? id}” is inside itself.`);
      if (p !== top && !isInstance(up!)) bad(`“${e.name ?? id}” belongs to something inside an entity that is no instance.`);
      seen.add(top);
      p = up!.parent;
    }
  }
  const versions: Record<string, number> = {};
  for (const name of [...used].sort()) versions[name] = types.get(name)?.version ?? (written[name] as number);
  return { format: ENTITIES_FORMAT, versions, entities };
}
export function decodeEntities(text: string, types: ComponentTypes): EntitiesDocument {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return bad('This document of entities is damaged: it is not valid JSON.');
  }
  return readEntities(value, types);
}
/** The same text for the same content, always. */
export const encodeEntities = (d: EntitiesDocument, types: ComponentTypes) => canonicalJson(readEntities(d, types));

/** So that a project can hold them: `new ProjectKinds().with(entitiesKind(types))`. */
export function entitiesKind(types: ComponentTypes): ProjectDocumentKind {
  return {
    kind: ENTITIES_KIND,
    label: 'set of entities',
    folder: 'Prefabs',
    extension: 'entities.json',
    check: (data) => void readEntities(data, types),
    without(data) {
      // An instance of nothing: what stood under it in this document moves up to where it was.
      const d = data as EntitiesDocument, gone = Object.keys(d.entities).filter((id) => Object.hasOwn(d.entities[id], 'changes') && !Object.hasOwn(d.entities[id], 'prefab'));
      for (const id of gone) {
        const { name = 'Missing prefab', parent, order } = d.entities[id];
        d.entities[id] = { name, parent, order, components: {} };
        for (const e of Object.values(d.entities)) if (e.parent?.startsWith(id + '/')) e.parent = id;
      }
      return d;
    },
    describe(d: EntitiesDocument) {
      const all = Object.values(d.entities), instances = all.filter(isInstance).length;
      return `${all.length} ${all.length === 1 ? 'entity' : 'entities'}${instances ? ` · ${instances} from prefabs` : ''}`;
    },
  };
}
