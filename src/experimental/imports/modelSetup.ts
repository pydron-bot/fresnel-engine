/**
 * What a project knows about a model beyond its file (`ModelSetup`): which part is which, whatever the file calls it
 * today, and everything a person set for them, kept apart from what the file says itself. The file may come again and
 * again; this stays.
 *
 * Only what somebody set is stored. A colour nobody touched follows the file.
 */
import { formatVersion, refuseNewer } from '../formatVersion';
import { parseProjectRef, type ProjectRef } from '../projectManifest';
import type { ProjectDocumentKind } from '../projectKinds';
import { MODEL_PARTS_LIMIT, MODEL_PATH_LIMIT, type Matrix, type Measure } from './glbData';

export const MODEL_SETUP_KIND = 'model-setup';
export const MODEL_SETUP_FORMAT = 'fresnel-model-setup-v1';
const VERSION = 1;

export type ImportJson = null | boolean | number | string | ImportJson[] | { [key: string]: ImportJson };
export type Point = [number, number, number];

/** What the file held for a part when it last came in: how it is found again. */
export interface PartRecord {
  name: string;
  path: string;
  /** Its place in the model, column by column. */
  at: Matrix;
  key?: string;
  own?: Measure;
  world?: Measure;
  materials: string[];
  /** The file no longer has it. What was set for it waits here in case it comes back. */
  gone?: true;
}
export interface MaterialRecord {
  name: string;
  /** What the file says it looks like. */
  look: MaterialLook;
  gone?: true;
}
export interface MaterialLook {
  /** Linear, 0 … 1. */
  color?: Point;
  opacity?: number;
  roughness?: number;
  metalness?: number;
  /** Linear, times `emissiveStrength`. */
  emissive?: Point;
  emissiveStrength?: number;
  doubleSided?: boolean;
}

/** A place on a part, in the part's own axes: where a spring is fixed, where smoke comes out. */
export interface PartPoint {
  at: Point;
  /** x, y, z, w. */
  turn?: [number, number, number, number];
}
export type CollisionShape = 'none' | 'box' | 'sphere' | 'capsule' | 'hull' | 'mesh';
export interface PartSettings {
  /** What it turns about, in its own axes: a wheel's hub, a door's hinge. */
  pivot?: Point;
  points?: Record<string, PartPoint>;
  /** What breaks off with it. */
  damage?: string;
  collision?: CollisionShape;
  /** False: always drawn in full. */
  lod?: false;
  /** Whatever the game needs to know. */
  data?: Record<string, ImportJson>;
}
export interface ModelBuild {
  /** Coarser levels to make: how much of the triangles is left, and the most the surface may be off, m. */
  lods?: { share: number; error: number }[];
  /** For every part with a surface that doesn't say otherwise. */
  collision?: CollisionShape;
  /** Smaller numbers for positions, normals and texture places. */
  quantize?: boolean;
  /** Also pack buffers with meshopt, if the program that builds has it. */
  meshopt?: boolean;
  /** Largest side, px, and the format, if the program that builds can write it. */
  textures?: { size?: number; format?: 'ktx2' | 'webp' };
}
export interface ModelSetup {
  format: typeof MODEL_SETUP_FORMAT;
  source: ProjectRef<'model'>;
  /** The file it came in from last. */
  file: string;
  parts: Record<string, PartRecord>;
  materials: Record<string, MaterialRecord>;
  set: {
    parts: Record<string, PartSettings>;
    materials: Record<string, MaterialLook>;
    data: Record<string, ImportJson>;
  };
  build: ModelBuild;
}
export const DEFAULT_BUILD: ModelBuild = { lods: [{ share: 0.4, error: 0.02 }, { share: 0.12, error: 0.08 }], collision: 'hull', quantize: true };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const bad = (message: string): never => {
  throw Error(message);
};
const numbers = (v: unknown, n: number, what: string): void => {
  if (!Array.isArray(v) || v.length !== n || !v.every((x) => typeof x === 'number' && Number.isFinite(x))) bad(`${what} needs ${n} numbers`);
};
const only = (v: unknown, fields: readonly string[], what: string): Record<string, unknown> => {
  if (!isObject(v)) return bad(`${what} is not described`);
  const other = Object.keys(v).find((k) => !fields.includes(k));
  return other === undefined ? v : bad(`${what} has a field it shouldn’t: “${other.slice(0, 40)}”`);
};
const COLLISIONS: readonly CollisionShape[] = ['none', 'box', 'sphere', 'capsule', 'hull', 'mesh'];
const ID = /^[a-z]-[0-9a-f]{12}$/;
const share = (v: unknown, what: string): void => {
  if (typeof v !== 'number' || !(v >= 0 && v <= 1)) bad(`${what} is a share from 0 to 1`);
};
const text = (v: unknown, what: string, most = 1000): void => {
  if (typeof v !== 'string' || !v || v.length > most) bad(`${what} needs a name`);
};
function checkLook(v: unknown, what: string): void {
  const l = only(v, ['color', 'opacity', 'roughness', 'metalness', 'emissive', 'emissiveStrength', 'doubleSided'], what);
  for (const k of ['color', 'emissive']) if (l[k] !== undefined) {
    numbers(l[k], 3, `The ${k} of ${what}`);
    (l[k] as number[]).forEach((x) => share(x, `The ${k} of ${what}`));
  }
  for (const k of ['opacity', 'roughness', 'metalness']) if (l[k] !== undefined) share(l[k], `The ${k} of ${what}`);
  if (l.emissiveStrength !== undefined && !(typeof l.emissiveStrength === 'number' && l.emissiveStrength >= 0 && Number.isFinite(l.emissiveStrength))) bad(`The glow of ${what} is 0 or more`);
  if (l.doubleSided !== undefined && typeof l.doubleSided !== 'boolean') bad(`${what} is double-sided or not`);
}
function checkMeasure(v: unknown, what: string): void {
  const m = only(v, ['min', 'max', 'area', 'center', 'spread'], what);
  for (const k of ['min', 'max', 'center']) numbers(m[k], 3, what);
  numbers(m.spread, 6, what);
  if (!(typeof m.area === 'number' && m.area > 0)) bad(`${what} has no surface`);
}

/** Throws, with a reason, when the data isn't a setup. */
export function checkModelSetup(value: unknown): asserts value is ModelSetup {
  if (!isObject(value)) return bad('This is not a model’s setup');
  refuseNewer('model setup', formatVersion(value.format, 'fresnel-model-setup'), VERSION);
  if (value.format !== MODEL_SETUP_FORMAT) bad('This is not a model’s setup');
  only(value, ['format', 'source', 'file', 'parts', 'materials', 'set', 'build'], 'The setup');
  if (parseProjectRef(value.source)?.kind !== 'model') bad('The setup names no model');
  text(value.file, 'The file');
  if (!isObject(value.parts) || !isObject(value.materials)) return bad('The setup has no list of parts or materials');
  const { parts, materials } = value, set = only(value.set, ['parts', 'materials', 'data'], 'What was set');
  if (Object.values(parts).filter((p) => !(p as PartRecord | null)?.gone).length > MODEL_PARTS_LIMIT) bad(`A model has at most ${MODEL_PARTS_LIMIT} parts`);
  for (const [id, m] of Object.entries(materials)) {
    if (!ID.test(id)) bad(`“${id.slice(0, 40)}” is not a valid ID`);
    const r = only(m, ['name', 'look', 'gone'], 'A material');
    text(r.name, 'A material');
    checkLook(r.look, `“${r.name}”`);
  }
  for (const [id, p] of Object.entries(parts)) {
    if (!ID.test(id)) bad(`“${id.slice(0, 40)}” is not a valid ID`);
    const r = only(p, ['name', 'path', 'at', 'key', 'own', 'world', 'materials', 'gone'], 'A part');
    text(r.name, 'A part');
    text(r.path, 'A part', MODEL_PATH_LIMIT);
    numbers(r.at, 16, `The place of “${r.name}”`);
    for (const k of ['own', 'world']) if (r[k] !== undefined) checkMeasure(r[k], `The surface of “${r.name}”`);
    if (!Array.isArray(r.materials) || r.materials.some((m) => typeof m !== 'string' || !Object.hasOwn(materials, m))) bad(`“${r.name}” has a material the setup doesn’t know`);
  }
  if (!isObject(set.parts) || !isObject(set.materials) || !isObject(set.data)) return bad('What was set is not described');
  for (const [id, s] of Object.entries(set.parts)) {
    if (!Object.hasOwn(parts, id)) bad(`Something was set for a part that isn’t there: “${id.slice(0, 40)}”`);
    const what = `“${(parts[id] as PartRecord).name}”`, r = only(s, ['pivot', 'points', 'damage', 'collision', 'lod', 'data'], what);
    if (r.pivot !== undefined) numbers(r.pivot, 3, `The pivot of ${what}`);
    if (r.points !== undefined) for (const [name, point] of Object.entries(only(r.points, Object.keys(r.points as object), what))) {
      text(name, `A point of ${what}`, 100);
      const p = only(point, ['at', 'turn'], `The point “${name}”`);
      numbers(p.at, 3, `The point “${name}”`);
      if (p.turn !== undefined) {
        numbers(p.turn, 4, `The turn of “${name}”`);
        if (Math.abs(Math.hypot(...(p.turn as number[])) - 1) > 1e-3) bad(`The turn of “${name}” is not a turn`);
      }
    }
    if (r.damage !== undefined) text(r.damage, `The damage group of ${what}`, 100);
    if (r.collision !== undefined && !COLLISIONS.includes(r.collision as CollisionShape)) bad(`${what} can’t collide as “${String(r.collision).slice(0, 40)}”`);
    if (r.lod !== undefined && r.lod !== false) bad(`${what}: lod is false or left out`);
    if (r.data !== undefined && !isObject(r.data)) bad(`The data of ${what} is a record`);
  }
  for (const [id, l] of Object.entries(set.materials)) {
    if (!Object.hasOwn(materials, id)) bad(`Something was set for a material that isn’t there: “${id.slice(0, 40)}”`);
    checkLook(l, `“${(materials[id] as MaterialRecord).name}”`);
  }
  const b = only(value.build, ['lods', 'collision', 'quantize', 'meshopt', 'textures'], 'How it is built');
  if (b.lods !== undefined) {
    if (!Array.isArray(b.lods) || b.lods.length > 6) bad('A model has at most 6 coarser levels');
    let last = 1;
    for (const l of b.lods as unknown[]) {
      const { share: s, error } = only(l, ['share', 'error'], 'A coarser level');
      if (typeof s !== 'number' || !(s > 0 && s < last)) bad('Each coarser level keeps fewer triangles than the one before');
      if (typeof error !== 'number' || !(error > 0) || !Number.isFinite(error)) bad('A coarser level may be off by some metres');
      last = s as number;
    }
  }
  if (b.collision !== undefined && !COLLISIONS.includes(b.collision as CollisionShape)) bad('That collision shape isn’t known');
  for (const k of ['quantize', 'meshopt']) if (b[k] !== undefined && typeof b[k] !== 'boolean') bad(`${k} is yes or no`);
  if (b.textures !== undefined) {
    const t = only(b.textures, ['size', 'format'], 'How textures are built');
    if (t.size !== undefined && !(Number.isInteger(t.size) && (t.size as number) >= 4 && (t.size as number) <= 16384)) bad('A texture is 4 to 16384 px wide');
    if (t.format !== undefined && t.format !== 'ktx2' && t.format !== 'webp') bad('A texture is written as ktx2 or webp');
  }
}

/** For `new ProjectKinds().with(modelSetupKind)`. */
export const modelSetupKind: ProjectDocumentKind = {
  kind: MODEL_SETUP_KIND,
  label: 'model setup',
  folder: 'Assets/Models',
  extension: 'model.json',
  check: checkModelSetup,
  describe(d: ModelSetup) {
    const n = Object.values(d.parts).filter((p) => !p.gone).length, set = Object.keys(d.set.parts).length + Object.keys(d.set.materials).length;
    return `${n} ${n === 1 ? 'part' : 'parts'}${set ? ` · ${set} set by hand` : ''}`;
  },
};

/** A part's ID by its path or, when only one has it, its name. Throws when there is none or more than one. */
export function partOf(setup: ModelSetup, nameOrPath: string): string {
  const here = Object.entries(setup.parts).filter(([, p]) => !p.gone);
  const hits = here.filter(([, p]) => p.path === nameOrPath), found = hits.length ? hits : here.filter(([, p]) => p.name === nameOrPath);
  if (found.length !== 1) throw Error(found.length ? `${found.length} parts are called “${nameOrPath}”. Give the whole path.` : `The model has no part called “${nameOrPath}”.`);
  return found[0][0];
}
export function materialOf(setup: ModelSetup, name: string): string {
  const found = Object.entries(setup.materials).filter(([, m]) => !m.gone && m.name === name);
  if (found.length !== 1) throw Error(`The model has ${found.length || 'no'} material${found.length > 1 ? 's' : ''} called “${name}”.`);
  return found[0][0];
}
function merge<T extends object>(old: T | undefined, change: { [K in keyof T]?: T[K] | null }): T | undefined {
  const next = { ...old } as Record<string, unknown>;
  for (const [k, v] of Object.entries(change)) {
    if (v === null || v === undefined) delete next[k];
    else next[k] = structuredClone(v);
  }
  return Object.keys(next).length ? (next as T) : undefined;
}
/** Set some of a part's settings; null takes one back. Returns a new setup. */
export function setPart(setup: ModelSetup, id: string, change: { [K in keyof PartSettings]?: PartSettings[K] | null }): ModelSetup {
  const { [id]: old, ...rest } = setup.set.parts, next = merge(old, change);
  const out = { ...setup, set: { ...setup.set, parts: next ? { ...rest, [id]: next } : rest } };
  checkModelSetup(out);
  return out;
}
/** Set some of a material's values; null follows the file again. Returns a new setup. */
export function setMaterial(setup: ModelSetup, id: string, change: { [K in keyof MaterialLook]?: MaterialLook[K] | null }): ModelSetup {
  const { [id]: old, ...rest } = setup.set.materials, next = merge(old, change);
  const out = { ...setup, set: { ...setup.set, materials: next ? { ...rest, [id]: next } : rest } };
  checkModelSetup(out);
  return out;
}
