/**
 * What a component is made of. A field knows its type, its default and what it allows. Data is kept sparse: only what
 * somebody set is stored, the rest comes from the defaults. What an instance changes about its prefab has the same shape.
 */
import { parseProjectRef, type ProjectRef } from '../projectManifest';

/** The data is wrong, or can't be changed like that. Nothing was changed. */
export class ComponentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ComponentError';
  }
}
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** What an inspector may show beside a field. */
export interface FieldInfo {
  label?: string;
  hint?: string;
  unit?: string;
}
export interface Field<T = any> extends Readonly<FieldInfo> {
  readonly kind: 'number' | 'boolean' | 'text' | 'choice' | 'color' | 'vector' | 'ref' | 'entity' | 'list' | 'group' | 'map';
  /** Never set at runtime: it carries the type. */
  readonly __type?: T;
  readonly default: Json;
  readonly min?: number;
  readonly max?: number;
  readonly whole?: boolean;
  /** Of a choice. */
  readonly options?: readonly string[];
  /** The kind of document or asset a reference leads to. */
  readonly refers?: string;
  /** Of a vector. */
  readonly size?: number;
  /** Of a group. */
  readonly fields?: Fields;
  /** Of a list or a map. */
  readonly item?: Field;
}
export type Fields = Readonly<Record<string, Field>>;
export type FieldData<F> = F extends Field<infer T> ? T : never;
export type FieldsData<F extends Fields> = { -readonly [K in keyof F]: FieldData<F[K]> };

const NAME = /^[a-z][A-Za-z0-9]{0,39}$/;
const KEY = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const ENTITY = /^e-[a-z0-9]{16}(\/e-[a-z0-9]{16}){0,63}$/;
/** The most entries in one list or map, and characters in one text. */
export const FIELD_LIMITS = { items: 10_000, text: 100_000 };
export const isEntityPath = (v: unknown): v is string => typeof v === 'string' && ENTITY.test(v);
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function made<T>(f: Field<T>): Field<T> {
  // A default that its own field refuses would only show up in somebody's game.
  if (f.kind !== 'group') readValue(f, f.default, 'The default');
  return Object.freeze(f);
}
type Range = FieldInfo & { min?: number; max?: number };
export const field = {
  number: (value = 0, o: Range = {}): Field<number> => made({ kind: 'number', default: value, ...o }),
  integer: (value = 0, o: Range = {}): Field<number> => made({ kind: 'number', default: value, whole: true, ...o }),
  boolean: (value = false, o: FieldInfo = {}): Field<boolean> => made({ kind: 'boolean', default: value, ...o }),
  text: (value = '', o: FieldInfo & { /** Characters. */ max?: number } = {}): Field<string> => made({ kind: 'text', default: value, ...o }),
  choice: <const T extends readonly [string, ...string[]]>(options: T, value: T[number] = options[0], o: FieldInfo = {}): Field<T[number]> => made({ kind: 'choice', default: value, options, ...o }),
  /** `#rrggbb` */
  color: (value = '#ffffff', o: FieldInfo = {}): Field<string> => made({ kind: 'color', default: value, ...o }),
  vector2: (value: readonly [number, number] = [0, 0], o: Range = {}): Field<[number, number]> => made({ kind: 'vector', size: 2, default: [...value], ...o }),
  vector3: (value: readonly [number, number, number] = [0, 0, 0], o: Range = {}): Field<[number, number, number]> => made({ kind: 'vector', size: 3, default: [...value], ...o }),
  /** x, y, z, w */
  rotation: (value: readonly [number, number, number, number] = [0, 0, 0, 1], o: FieldInfo = {}): Field<[number, number, number, number]> => made({ kind: 'vector', size: 4, default: [...value], ...o }),
  /** A document or asset of the project, or nothing. */
  ref: <K extends string>(kind: K, o: FieldInfo = {}): Field<ProjectRef<K> | null> => made({ kind: 'ref', refers: kind, default: null, ...o }),
  /** Another entity of the same document or inside one of its instances, or nothing. */
  entity: (o: FieldInfo = {}): Field<string | null> => made({ kind: 'entity', default: null, ...o }),
  /** Changed as a whole: an instance that changes one entry no longer follows the prefab's list. Use a map for more. */
  list: <T>(item: Field<T>, value: readonly T[] = [], o: FieldInfo & { max?: number } = {}): Field<T[]> => made({ kind: 'list', item, default: value as unknown as Json[], ...o }),
  group: <F extends Fields>(fields: F, o: FieldInfo = {}): Field<FieldsData<F>> => {
    checkNames(fields);
    return made({ kind: 'group', fields, default: {}, ...o });
  },
  /** Entries under keys of their own. An instance can change, add and take out single ones. */
  map: <T>(item: Field<T>, value: Readonly<Record<string, T>> = {}, o: FieldInfo & { max?: number } = {}): Field<Record<string, T>> => made({ kind: 'map', item, default: value as Json, ...o }),
};
export function checkNames(fields: Fields) {
  for (const name of Object.keys(fields)) if (!NAME.test(name)) throw new ComponentError(`"${name}" can’t be the name of a field.`);
}

// ---- reading -----------------------------------------------------------------------------------
/** An entry an instance adds to a map, and one it takes out. In a prefab's or an entity's own data there are neither. */
export const ADDED = '$added';
export const REMOVED = '$removed';
export const isAdded = (v: unknown): v is { [ADDED]: Json } => isObject(v) && Object.hasOwn(v, ADDED);
export const isRemoved = (v: unknown) => isObject(v) && v[REMOVED] === true;

const wrong = (at: string, what: string): never => {
  throw new ComponentError(`${at} ${what}.`);
};
const number = (v: unknown, f: Field, at: string) => {
  if (typeof v !== 'number' || !Number.isFinite(v)) return wrong(at, 'must be a number');
  if (f.whole && !Number.isSafeInteger(v)) wrong(at, 'must be a whole number');
  if (f.min !== undefined && v < f.min) wrong(at, `must be at least ${f.min}`);
  if (f.max !== undefined && v > f.max) wrong(at, `must be at most ${f.max}`);
  return v === 0 ? 0 : v; // JSON has no −0.
};
/** Check a whole value of a field, and return a copy with nothing left out. */
export const readValue = (f: Field, v: unknown, at: string): Json => fill(f, readSparse(f, v, at));

/** Check what is there and leave out what isn't. `change`: it may add to maps and take out of them. */
export function readSparse(f: Field, v: unknown, at: string, change = false): Json {
  switch (f.kind) {
    case 'number':
      return number(v, f, at);
    case 'boolean':
      return typeof v === 'boolean' ? v : wrong(at, 'must be true or false');
    case 'text':
      if (typeof v !== 'string') return wrong(at, 'must be a text');
      return v.length <= (f.max ?? FIELD_LIMITS.text) ? v : wrong(at, `is longer than ${f.max ?? FIELD_LIMITS.text} characters`);
    case 'choice':
      return f.options!.includes(v as string) ? (v as string) : wrong(at, `must be one of ${f.options!.join(', ')}`);
    case 'color':
      return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : wrong(at, 'must be a colour such as #20a0ff');
    case 'vector':
      return Array.isArray(v) && v.length === f.size ? v.map((x, i) => number(x, f, `${at}[${i}]`)) : wrong(at, `must be ${f.size} numbers`);
    case 'ref':
      return v === null || parseProjectRef(v)?.kind === f.refers ? (v as Json) : wrong(at, `must refer to a ${f.refers}`);
    case 'entity':
      return v === null || isEntityPath(v) ? v : wrong(at, 'must be the ID of an entity');
    case 'list':
      if (!Array.isArray(v)) return wrong(at, 'must be a list');
      if (v.length > (f.max ?? FIELD_LIMITS.items)) wrong(at, `has more than ${f.max ?? FIELD_LIMITS.items} entries`);
      return v.map((x, i) => readValue(f.item!, x, `${at}[${i}]`));
    case 'group':
      return readGroup(f.fields!, v, at, change);
    case 'map': {
      if (!isObject(v)) return wrong(at, 'must be a record');
      const keys = Object.keys(v);
      if (keys.length > (f.max ?? FIELD_LIMITS.items)) wrong(at, `has more than ${f.max ?? FIELD_LIMITS.items} entries`);
      const out: Record<string, Json> = {};
      for (const k of keys) {
        if (!KEY.test(k)) wrong(at, `can’t have an entry called "${k.slice(0, 40)}"`);
        const x = v[k];
        if (change && isRemoved(x)) out[k] = { [REMOVED]: true };
        else if (change && isAdded(x)) out[k] = { [ADDED]: readSparse(f.item!, x[ADDED], `${at}.${k}`) };
        else out[k] = readSparse(f.item!, x, `${at}.${k}`, change);
      }
      return out;
    }
  }
}
export function readGroup(fields: Fields, v: unknown, at: string, change = false): Record<string, Json> {
  if (!isObject(v)) return wrong(at, 'must be a record');
  const out: Record<string, Json> = {};
  for (const k of Object.keys(v)) {
    if (!Object.hasOwn(fields, k)) wrong(at, `has no field "${k.slice(0, 40)}"`);
    if (v[k] !== undefined) out[k] = readSparse(fields[k], v[k], `${at}.${k}`, change);
  }
  return out;
}
/** Put the defaults in where nothing was set. */
export function fill(f: Field, v: Json | undefined): Json {
  if (f.kind === 'group') return fillGroup(f.fields!, (v ?? {}) as Record<string, Json>);
  if (v === undefined) return f.kind === 'map' ? fill(f, f.default) : structuredClone(f.default);
  // Sorted, so that a game goes through them in the same order wherever each of them came from.
  if (f.kind === 'map') return Object.fromEntries(Object.entries(v as Record<string, Json>).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, fill(f.item!, x)]));
  return structuredClone(v);
}
export const fillGroup = (fields: Fields, v: Readonly<Record<string, Json>>): Record<string, Json> =>
  Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, fill(f, Object.hasOwn(v, k) ? v[k] : undefined)]));

// ---- changing ----------------------------------------------------------------------------------
/** Told about changes to something that is no longer there. They are kept, and do nothing. */
type Gone = (at: string) => void;
/** Put a change over sparse data. The data may itself be a change (`onto: 'change'`): the two then become one. */
export function overlay(f: Field, base: Json | undefined, change: Json, at: string, gone: Gone, onto: 'data' | 'change' = 'data'): Json {
  if (f.kind === 'group') return overlayGroup(f.fields!, (base ?? {}) as Record<string, Json>, change as Record<string, Json>, at, gone, onto);
  if (f.kind !== 'map') return structuredClone(change);
  // Over data without a map of its own a change is to the entries of the default.
  const out: Record<string, Json> = structuredClone((base ?? (onto === 'data' ? f.default : {})) as Record<string, Json>);
  for (const [k, x] of Object.entries(change as Record<string, Json>)) {
    const old = Object.hasOwn(out, k) ? out[k] : undefined;
    if (isRemoved(x)) {
      if (onto === 'change' && !isAdded(old)) out[k] = { [REMOVED]: true };
      else delete out[k];
    } else if (isAdded(x)) out[k] = onto === 'change' ? structuredClone(x) : structuredClone(x[ADDED]);
    else if (onto === 'change') {
      if (isRemoved(old)) gone(`${at}.${k}`);
      else if (isAdded(old)) out[k] = { [ADDED]: overlay(f.item!, old[ADDED], x, `${at}.${k}`, gone) };
      else out[k] = overlay(f.item!, old, x, `${at}.${k}`, gone, 'change');
    } else if (old === undefined) gone(`${at}.${k}`);
    else out[k] = overlay(f.item!, old, x, `${at}.${k}`, gone);
  }
  return out;
}
export function overlayGroup(fields: Fields, base: Readonly<Record<string, Json>>, change: Readonly<Record<string, Json>>, at: string, gone: Gone, onto: 'data' | 'change' = 'data'): Record<string, Json> {
  const out: Record<string, Json> = structuredClone(base) as Record<string, Json>;
  for (const [k, x] of Object.entries(change)) out[k] = overlay(fields[k], Object.hasOwn(out, k) ? out[k] : undefined, x, `${at}.${k}`, gone, onto);
  return out;
}

/** Replace every entity a value leads to. Works on sparse data and on changes. */
export function mapEntities(f: Field, v: Json, change: (path: string) => string | null): Json {
  if (v === null) return v;
  if (f.kind === 'entity') return change(v as string);
  if (f.kind === 'list') return (v as Json[]).map((x) => mapEntities(f.item!, x, change));
  if (f.kind === 'group') return mapGroupEntities(f.fields!, v as Record<string, Json>, change);
  if (f.kind !== 'map') return v;
  return Object.fromEntries(
    Object.entries(v as Record<string, Json>).map(([k, x]) => [k, isRemoved(x) ? x : isAdded(x) ? { [ADDED]: mapEntities(f.item!, x[ADDED], change) } : mapEntities(f.item!, x, change)]),
  );
}
export const mapGroupEntities = (fields: Fields, v: Readonly<Record<string, Json>>, change: (path: string) => string | null): Record<string, Json> =>
  Object.fromEntries(Object.entries(v).map(([k, x]) => [k, Object.hasOwn(fields, k) ? mapEntities(fields[k], x, change) : x]));

/** The field a path such as `handling.grip` or `lights.left.color` leads to, with every step on the way. */
export function fieldAt(fields: Fields, path: string): { keys: string[]; steps: Field[] } {
  const keys = path.split('.'), steps: Field[] = [];
  let inside: Field = { kind: 'group', fields, default: {} };
  for (const k of keys) {
    const next = inside.kind === 'group' ? (Object.hasOwn(inside.fields!, k) ? inside.fields![k] : undefined) : inside.kind === 'map' && KEY.test(k) ? inside.item : undefined;
    if (!next) throw new ComponentError(`There is no field "${path.slice(0, 100)}".`);
    steps.push(next);
    inside = next;
  }
  return { keys, steps };
}
