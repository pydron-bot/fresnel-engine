/**
 * Which fields of a component go over the network, how finely and how often. A replicated value is a few whole numbers
 * (`Packed`): both sides compare and remember those, so what counts as a change is the same everywhere.
 */
import { isEntityPath, type Field, type FieldsData } from '../components/fields';
import type { ComponentType } from '../components/types';
import type { BitReader, BitWriter } from './bits';

export interface ReplicatedFieldOptions {
  /** The finest difference that is sent. Needed for a number that isn't whole, and for vectors. */
  step?: number;
  /** The range, where the field itself has none. A number outside is sent as the end of it. */
  min?: number;
  max?: number;
  /** Looked at only every so many ticks. Default 1. */
  every?: number;
  /**
   * What the other side shows between two snapshots: a mixture, one for an angle in radians (the short way round), or
   * the older of the two. Numbers mix by default, unless they are whole.
   */
  between?: 'mix' | 'angle' | 'older';
}
type Path<D> = D extends readonly unknown[] ? never : D extends object ? { [K in keyof D & string]: K | `${K}.${Path<D[K]>}` }[keyof D & string] : never;

/** One field, as whole numbers and as one text at most. */
export type Packed = readonly (number | string)[];
type Json = unknown;
interface Codec {
  readonly path: string;
  readonly keys: readonly string[];
  readonly every: number;
  readonly between: 'mix' | 'angle' | 'older' | 'rotation';
  /** The finest difference that is sent; 0 where there is none. */
  readonly step: number;
  /** On or off: pressed once counts, even if it is let go before anybody looks. */
  readonly button?: true;
  pack(value: Json): Packed;
  unpack(packed: Packed): Json;
  write(w: BitWriter, now: Packed, before: Packed | null): void;
  /** Throws for what no other side of the same game would send. */
  read(r: BitReader, before: Packed | null): Packed;
}

const bitsFor = (count: number): number => Math.max(1, Math.ceil(Math.log2(count)));
/** Numbers from 0 to `most`, near ones shortly after each other. */
function numbers(most: number, size: number): Pick<Codec, 'write' | 'read'> {
  const full = bitsFor(most + 1);
  // How long a small step takes: a sign and one of three lengths.
  const near = [Math.min(4, full), Math.min(8, full), Math.min(12, full)];
  return {
    write(w, now, before) {
      for (let i = 0; i < size; i++) {
        const v = now[i] as number, d = before ? v - (before[i] as number) : 0, z = d < 0 ? -d * 2 - 1 : d * 2;
        const k = before ? near.findIndex((n) => z < 2 ** n) : -1;
        w.bits(k < 0 ? 3 : k, 2);
        w.bits(k < 0 ? v : z, k < 0 ? full : near[k]);
      }
    },
    read(r, before) {
      return Array.from({ length: size }, (_, i) => {
        const k = r.bits(2), z = r.bits(k === 3 ? full : near[k]);
        if (k < 3 && !before) throw new Error('A change to nothing.');
        const v = k === 3 ? z : (before![i] as number) + (z % 2 ? -(z + 1) / 2 : z / 2);
        if (v < 0 || v > most) throw new Error('A number is out of its range.');
        return v;
      });
    },
  };
}

function codec(field: Field, path: string, o: ReplicatedFieldOptions, where: string): Codec {
  const { every = 1 } = o, keys = path.split('.');
  if (!Number.isSafeInteger(every) || every < 1) throw new Error(`${where}: every must be a whole number from 1.`);
  const plain = { path, keys, every, between: 'older' as const, step: 0 };
  const ranged = (size: number, get: (v: Json) => readonly number[], put: (v: number[]) => Json): Codec => {
    const angle = o.between === 'angle', step = o.step ?? (field.whole ? 1 : undefined), min = o.min ?? field.min ?? (angle ? -Math.PI : undefined), max = o.max ?? field.max ?? (angle ? Math.PI : undefined);
    if (!step || !(step > 0)) throw new Error(`${where}: say how finely it is sent (step).`);
    if (min === undefined || max === undefined || !(max > min)) throw new Error(`${where}: say between which values it lies (min, max).`);
    const most = Math.round((max - min) / step);
    if (most > 2 ** 31) throw new Error(`${where}: so fine a step over so wide a range doesn’t fit.`);
    return {
      ...plain,
      step,
      between: o.between ?? (field.whole ? 'older' : 'mix'),
      pack: (v) => get(v).map((x) => Math.min(most, Math.max(0, Math.round(((angle ? wrap(x) : x) - min) / step) || 0))),
      // To twelve places, so that 0.1 comes back as 0.1.
      unpack: (p) => put(p.map((n) => Number((min + (n as number) * step).toFixed(12)))),
      ...numbers(most, size),
    };
  };
  switch (field.kind) {
    case 'number':
      return ranged(1, (v) => [v as number], (v) => v[0]);
    case 'vector':
      if (field.size !== 4) return ranged(field.size!, (v) => v as number[], (v) => v);
      return { ...plain, between: 'rotation', step: o.step ?? 0.002, ...rotation(o.step ?? 0.002) };
    case 'boolean':
      return { ...plain, button: true, pack: (v) => [v ? 1 : 0], unpack: (p) => p[0] === 1, write: (w, now) => w.bits(now[0] as number, 1), read: (r) => [r.bits(1)] };
    case 'choice': {
      const all = field.options!, n = bitsFor(all.length);
      return {
        ...plain,
        pack: (v) => [Math.max(0, all.indexOf(v as string))],
        unpack: (p) => all[p[0] as number],
        write: (w, now) => w.bits(now[0] as number, n),
        read(r) {
          const v = r.bits(n);
          if (v >= all.length) throw new Error('There is no such choice.');
          return [v];
        },
      };
    }
    case 'color':
      return { ...plain, pack: (v) => [parseInt((v as string).slice(1), 16)], unpack: (p) => `#${(p[0] as number).toString(16).padStart(6, '0')}`, write: (w, now) => w.bits(now[0] as number, 24), read: (r) => [r.bits(24)] };
    case 'text':
    case 'entity': {
      const most = field.kind === 'text' ? (field.max ?? 200) : 1400;
      return {
        ...plain,
        pack: (v) => [(v as string | null) ?? ''],
        unpack: (p) => (field.kind === 'entity' && p[0] === '' ? null : p[0]),
        write: (w, now) => w.string(now[0] as string),
        read(r) {
          const v = r.string(most * 4);
          if (v.length > most || (field.kind === 'entity' && v !== '' && !isEntityPath(v))) throw new Error('A text is not what it should be.');
          return [v];
        },
      };
    }
    default:
      throw new Error(`${where}: a ${field.kind} can’t be replicated. Name the fields in it, or give each entry an entity of its own.`);
  }
}

/** A turn (x, y, z, w) as its three smaller parts and which one was left out. */
function rotation(step: number): Pick<Codec, 'pack' | 'unpack' | 'write' | 'read'> {
  const half = Math.ceil(Math.SQRT1_2 / step), n = bitsFor(half * 2 + 1);
  return {
    pack(v) {
      const q = v as number[], l = Math.hypot(...q) || 1, big = q.reduce((b, x, i) => (Math.abs(x) > Math.abs(q[b]) ? i : b), 0), s = q[big] < 0 ? -1 : 1;
      return [big, ...q.filter((_, i) => i !== big).map((x) => Math.min(half * 2, Math.max(0, Math.round((x * s) / l / step) + half)))];
    },
    unpack(p) {
      const small = p.slice(1).map((x) => ((x as number) - half) * step), left = Math.sqrt(Math.max(0, 1 - small.reduce((a, x) => a + x * x, 0)));
      small.splice(p[0] as number, 0, left);
      const l = Math.hypot(...small);
      return small.map((x) => x / l);
    },
    write(w, now) {
      w.bits(now[0] as number, 2);
      for (let i = 1; i < 4; i++) w.bits(now[i] as number, n);
    },
    read(r) {
      const out = [r.bits(2)];
      for (let i = 0; i < 3; i++) out.push(r.bits(n));
      if (out.some((x, i) => i && x > half * 2)) throw new Error('A turn is out of its range.');
      return out;
    },
  };
}

/** A component and what of it is replicated. Made by {@link replicated}. */
export interface ReplicatedComponent {
  readonly type: ComponentType<any>;
  /** @internal */
  readonly codecs: readonly Codec[];
  /** Kept for a while on the server, so that a shot can be judged by what whoever fired it saw. */
  readonly rewinds: boolean;
}

/**
 * Say which fields of a component are replicated:
 * `replicated(Car, { position: { step: 0.01, min: -2000, max: 2000 }, 'lights.on': {} })`. The rest stays with the server.
 */
export function replicated<C extends ComponentType<any>>(
  type: C,
  fields: C extends ComponentType<infer F> ? { [K in Path<FieldsData<F>>]?: ReplicatedFieldOptions } : never,
  options: { rewinds?: boolean } = {},
): ReplicatedComponent {
  const codecs = Object.entries(fields as Record<string, ReplicatedFieldOptions>).map(([path, o]) => {
    let field: Field | undefined = { kind: 'group', fields: type.fields, default: {} } as Field;
    for (const k of path.split('.')) field = field?.kind === 'group' && Object.hasOwn(field.fields!, k) ? field.fields![k] : undefined;
    if (!field) throw new Error(`${type.name} has no field ${path}.`);
    return codec(field, path, o, `${type.name}.${path}`);
  });
  if (!codecs.length) throw new Error(`${type.name}: name at least one field.`);
  return Object.freeze({ type, codecs, rewinds: options.rewinds ?? false });
}

const reach = (data: any, keys: readonly string[]): any => keys.reduce((d, k) => d[k], data);
const store = (data: any, keys: readonly string[], value: Json): void => {
  const at = reach(data, keys.slice(0, -1));
  at[keys[keys.length - 1]] = value;
};
/** @internal Remembers what the replicated fields hold, and returns what puts it back. */
export function keepFields(c: ReplicatedComponent, data: unknown): () => void {
  const held = c.codecs.map((f) => reach(data, f.keys));
  return () => c.codecs.forEach((f, i) => store(data, f.keys, held[i]));
}
const same = (a: Packed, b: Packed): boolean => a.length === b.length && a.every((v, i) => v === b[i]);

/** What is known of one component: a packed value for each field. Never changed, only replaced. */
export type PackedComponent = readonly Packed[];

/**
 * @internal What the component holds now. `before`: keeps a field that wasn't due since `last`, and the same object if
 * nothing changed.
 */
export function packComponent(c: ReplicatedComponent, data: unknown, before: PackedComponent | undefined, tick: number, last = tick - 1): PackedComponent {
  let changed = !before;
  const out = c.codecs.map((f, i) => {
    if (before && f.every > 1 && Math.floor(tick / f.every) === Math.floor(last / f.every)) return before[i];
    const now = f.pack(reach(data, f.keys));
    if (before && same(now, before[i])) return before[i];
    changed = true;
    return now;
  });
  return changed ? out : before!;
}
/** @internal Puts it into a component's data. With `older` and `k`, what lies between the two is put there, or a little beyond. */
export function unpackComponent(c: ReplicatedComponent, data: unknown, now: PackedComponent, older?: PackedComponent, k = 1): void {
  c.codecs.forEach((f, i) => {
    const to = f.unpack(now[i]);
    if (!older || k === 1 || older[i] === now[i]) return store(data, f.keys, to);
    store(data, f.keys, between(f.between, f.unpack(older[i]), to, k));
  });
}
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
/** What lies `k` of the way from `a` to `b`. */
export function between(how: Codec['between'], a: any, b: any, k: number): any {
  if (how === 'older') return k < 1 ? a : b;
  if (typeof a === 'number') return how === 'angle' ? a + wrap(b - a) * k : a + (b - a) * k;
  if (how !== 'rotation') return (a as number[]).map((x, i) => (how === 'angle' ? x + wrap(b[i] - x) * k : x + (b[i] - x) * k));
  const s = (a as number[]).reduce((n, x, i) => n + x * b[i], 0) < 0 ? -1 : 1, mixed = (a as number[]).map((x, i) => x + (b[i] * s - x) * k), l = Math.hypot(...mixed) || 1;
  return mixed.map((x) => x / l);
}
/** @internal What a component shows less what it should, field by field: what is left of a correction. */
export function eachField(c: ReplicatedComponent, a: unknown, b: unknown, use: (how: Codec['between'], a: any, b: any, set: (v: Json) => void, step: number) => void): void {
  for (const f of c.codecs) use(f.between, reach(a, f.keys), reach(b, f.keys), (v) => store(b, f.keys, v), f.step);
}

/** @internal `before` null: all of it. */
export function writeComponent(w: BitWriter, c: ReplicatedComponent, now: PackedComponent, before: PackedComponent | null): void {
  c.codecs.forEach((f, i) => {
    if (before) {
      const new_ = !same(now[i], before[i]);
      w.flag(new_);
      if (!new_) return;
    }
    f.write(w, now[i], before && before[i]);
  });
}
/** @internal */
export function readComponent(r: BitReader, c: ReplicatedComponent, before: PackedComponent | null): PackedComponent {
  return c.codecs.map((f, i) => (before && !r.flag() ? before[i] : f.read(r, before && before[i])));
}

/** A number that differs when two builds of a game don't replicate the same things. */
export function replicationKey(components: readonly ReplicatedComponent[], input: ReplicatedComponent): number {
  let h = 2166136261;
  const list = [...components, input].map((c) => [c.type.name, c.type.version, c.codecs.map((f) => [f.path, f.every, f.between, f.pack(sample(c, f)), f.unpack(f.pack(sample(c, f)))])]);
  for (const ch of JSON.stringify(list)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h;
}
const sample = (c: ReplicatedComponent, f: Codec): Json => {
  let at: Field = { kind: 'group', fields: c.type.fields, default: {} } as Field;
  for (const k of f.keys) at = at.fields![k];
  // A value that shows its step and range: a third of the way through them, whatever they are.
  return typeof at.default === 'number' ? 1e9 : Array.isArray(at.default) && at.default.length < 4 ? at.default.map(() => 1e9) : at.default;
};
