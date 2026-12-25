/** Component types: fields with a name and a version, and the steps that bring older data up to date. */
import { refuseNewer } from '../formatVersion';
import { defineComponent, type ComponentType as WorldKey } from '../../core/ecs';
import { ADDED, checkNames, ComponentError, fieldAt, fillGroup, isAdded, isRemoved, readGroup, type Fields, type FieldsData, type Json } from './fields';

type Data = Record<string, Json>;
/** One change between two versions. It works on sparse data and on what an instance changed, so both survive. */
export type Migration = (data: Data, change: boolean) => void;

const isObject = (v: Json | undefined): v is Data => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Every record a path without its last key leads to. `*` stands for each entry of a map. */
function places(data: Data, keys: readonly string[]): { at: Data; own: boolean }[] {
  let out = [{ at: data, own: false }];
  for (const k of keys)
    out = out.flatMap(({ at, own }) =>
      (k === '*' ? Object.values(at) : Object.hasOwn(at, k) ? [at[k]] : []).flatMap((v) => (isRemoved(v) || !isObject(v) ? [] : isAdded(v) ? [{ at: v[ADDED] as Data, own: true }] : [{ at: v, own }])),
    );
  return out;
}
const split = (path: string): [string[], string] => {
  const keys = path.split('.');
  if (!keys.every((k) => k === '*' || /^[A-Za-z0-9][\w-]*$/.test(k)) || keys.at(-1) === '*') throw new ComponentError(`"${path}" is not a path to a field.`);
  return [keys.slice(0, -1), keys.at(-1)!];
};
/** Steps for `migrate`. Paths are like `handling.grip`, or `lights.*.color` for every entry of a map. */
export const migration = {
  /** A field has a new name or is in another group. Within a map both paths begin the same, up to the `*`. */
  rename(from: string, to: string): Migration {
    const [a, last] = split(from), [b, name] = split(to), star = a.lastIndexOf('*') + 1;
    if (b.lastIndexOf('*') + 1 !== star || a.slice(0, star).join() !== b.slice(0, star).join()) throw new ComponentError('Both names must be in the same entry of a map.');
    return (data) => {
      for (const { at } of places(data, a.slice(0, star)))
        for (const { at: old } of places(at, a.slice(star))) {
          if (!Object.hasOwn(old, last)) continue;
          const v = old[last];
          delete old[last];
          let into = at;
          for (const k of b.slice(star)) into = (Object.hasOwn(into, k) && isObject(into[k]) ? into[k] : (into[k] = {})) as Data;
          into[name] = v;
        }
    };
  },
  /** The same thing is written in another way, for example in another unit. Only called where it was set. */
  change(path: string, fn: (value: any) => Json): Migration {
    const [keys, last] = split(path);
    return (data) => {
      for (const { at } of places(data, keys)) if (Object.hasOwn(at, last)) at[last] = fn(at[last]);
    };
  },
  drop(path: string): Migration {
    const [keys, last] = split(path);
    return (data) => {
      for (const { at } of places(data, keys)) delete at[last];
    };
  },
  /** The default has changed, and older data keeps the one it was made with. */
  keepDefault(path: string, value: Json): Migration {
    const [keys, last] = split(path);
    return (data, change) => {
      if (!keys.includes('*')) {
        if (change) return;
        let at = data;
        for (const k of keys) at = (Object.hasOwn(at, k) && isObject(at[k]) ? at[k] : (at[k] = {})) as Data;
        if (!Object.hasOwn(at, last)) at[last] = structuredClone(value);
      } else for (const { at, own } of places(data, keys)) if ((own || !change) && !Object.hasOwn(at, last)) at[last] = structuredClone(value);
    };
  },
};

export interface ComponentType<F extends Fields = Fields> extends WorldKey<FieldsData<F>> {
  readonly name: string;
  readonly label: string;
  readonly version: number;
  readonly fields: F;
  readonly migrate: Readonly<Record<number, readonly Migration[]>>;
  /** What the fields can't say alone, such as a minimum above its maximum. Throw with a reason. */
  readonly check?: (data: FieldsData<F>) => void;
}
export type ComponentData<C> = C extends ComponentType<infer F> ? FieldsData<F> : never;

const TYPE = /^[a-z][a-z0-9-]{0,31}(\/[a-z][a-z0-9-]{0,31})?$/;
/**
 * Define a component type: `const Car = component('car', { fields: { speed: field.number(40) } })`. Raise `version` when
 * older data no longer means the same, and say in `migrate[n]` what to do with data of version `n`.
 */
export function component<const F extends Fields>(
  name: string,
  options: { fields: F; label?: string; version?: number; migrate?: Record<number, Migration | readonly Migration[]>; check?: (data: FieldsData<F>) => void },
): ComponentType<F> {
  const { fields, version = 1, migrate = {} } = options;
  if (!TYPE.test(name)) throw new ComponentError(`"${name}" can’t be the name of a component.`);
  if (!Number.isSafeInteger(version) || version < 1) throw new ComponentError(`The version of ${name} must be a whole number from 1.`);
  checkNames(fields);
  const steps: Record<number, readonly Migration[]> = {};
  for (let v = 1; v < version; v++) {
    if (!migrate[v]) throw new ComponentError(`${name} is at version ${version} and doesn’t say how to bring version ${v} up to date.`);
    steps[v] = [migrate[v]].flat() as Migration[];
  }
  const type: ComponentType<F> = Object.freeze({ ...defineComponent<FieldsData<F>>(name), label: options.label ?? name, version, fields, migrate: steps, ...(options.check && { check: options.check }) });
  type.check?.(fillGroup(fields, {}) as FieldsData<F>);
  return type;
}

/** The component types a game knows. */
export class ComponentTypes {
  private readonly types = new Map<string, ComponentType>();
  constructor(types: Iterable<ComponentType<any>> = []) {
    for (const t of types) {
      if (this.types.has(t.name)) throw new ComponentError(`There are two components called ${t.name}.`);
      this.types.set(t.name, t as unknown as ComponentType);
    }
  }
  get(name: string): ComponentType | undefined {
    return this.types.get(name);
  }
  need(name: string): ComponentType {
    const t = this.types.get(name);
    if (!t) throw new ComponentError(`This game has no component "${name.slice(0, 60)}".`);
    return t;
  }
  [Symbol.iterator]() {
    return this.types.values();
  }
}

/** Bring sparse data, or a change, from an older version up to date, and check it. */
export function readComponent(type: ComponentType, version: number, value: unknown, at: string, change = false): Data {
  refuseNewer(`component “${type.label}”`, version, type.version);
  let data = value;
  if (version < type.version) {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new ComponentError(`${at} must be a record.`);
    data = structuredClone(value);
    for (let v = version; v < type.version; v++)
      for (const step of type.migrate[v]) {
        try {
          step(data as Data, change);
        } catch (e) {
          throw new ComponentError(`${at} can’t be brought from version ${v} to ${v + 1}: ${(e as Error).message}`);
        }
      }
  }
  return readGroup(type.fields, data, at, change);
}
/** A component as a game sees it: every field there, and checked as a whole. */
export function wholeComponent(type: ComponentType, data: Readonly<Data>, at: string): Data {
  const whole = fillGroup(type.fields, data);
  try {
    type.check?.(whole as never);
  } catch (e) {
    throw new ComponentError(`${at}: ${(e as Error).message}`);
  }
  return whole;
}
export { fieldAt };
