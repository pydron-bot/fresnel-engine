/**
 * A model file that comes in again (`planReimport`). Finds every part the project knows in the new file, also when it
 * was renamed, moved under another or had its origin changed, and carries over what a person set: a pivot stays on
 * the hub it was put on, a colour stays the one somebody chose. What it can't decide alone it asks, and forgets
 * nothing meanwhile.
 */
import { sameJson as same } from '../canonicalJson';
import type { ProjectRef } from '../projectManifest';
import { apply, invert, multiply, openGlb, partsOf, sameShape, sameSurface, type GlbData, type GlbPart, type Matrix, type Measure } from './glbData';
import { checkModelSetup, DEFAULT_BUILD, MODEL_PARTS_LIMIT, MODEL_SETUP_FORMAT, type MaterialLook, type MaterialRecord, type ModelBuild, type ModelSetup, type PartRecord, type PartSettings, type Point } from './modelSetup';

/** How a part was found again. */
export type PartMatch = 'key' | 'path' | 'name' | 'shape' | 'place' | 'answer';
export interface PartChange {
  id: string;
  name: string;
  what: 'added' | 'gone' | 'back' | 'renamed' | 'moved' | 'reshaped' | 'materials';
  /** The name before. */
  was?: string;
  by?: PartMatch;
}
/** Something set by hand that was moved along with its part. */
export interface CarriedSetting {
  id: string;
  name: string;
  /** `pivot`, or `points.` and a name. */
  setting: string;
  /**
   * `origin`: the part's origin or axes were changed, so the same spot has other numbers. `scale`: the part was
   * scaled. `guess`: its shape is another one, so somebody should look.
   */
  why: 'origin' | 'scale' | 'guess';
}
export interface PartQuestion {
  id: string;
  /** What it was called. */
  name: string;
  path: string;
  /** Paths in the new file it could be, the likeliest first. */
  candidates: string[];
}
export interface ReimportPlan {
  setup: ModelSetup;
  parts: PartChange[];
  materials: { id: string; name: string; what: 'added' | 'gone' | 'back' | 'renamed' | 'changed'; was?: string }[];
  carried: CarriedSetting[];
  /** Parts with settings that may be one of several. Their settings wait until `answers` says which. */
  questions: PartQuestion[];
  /** Nothing is different in what the project keeps. */
  same: boolean;
}

const round = (v: number, by = 1e6): number => Math.round(v * by) / by + 0;
const tidy = <T extends number[]>(v: T): T => v.map((x) => round(x)) as T;
const tidyMeasure = (m: Measure): Measure => ({ min: tidy(m.min), max: tidy(m.max), area: Math.max(1e-12, m.area < 1e-3 ? m.area : round(m.area, 1e9)), center: tidy(m.center), spread: m.spread.map((x) => round(x, 1e9)) as Measure['spread'] });

/** A short ID from a text, the same everywhere, so two people who import one file give its parts the same IDs. */
function idOf(letter: string, text: string, taken: (id: string) => boolean): string {
  for (let salt = 0; ; salt++) {
    let a = 0x811c9dc5, b = 0x9e3779b9 ^ salt;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      a = Math.imul(a ^ c, 0x01000193);
      b = Math.imul(b ^ c ^ (a >>> 13), 0x85ebca6b);
    }
    const id = `${letter}-${(a >>> 0).toString(16).padStart(8, '0')}${(b >>> 16).toString(16).padStart(4, '0')}`;
    if (!taken(id)) return id;
  }
}

function lookOf(m: Record<string, any>): MaterialLook { // eslint-disable-line @typescript-eslint/no-explicit-any
  const p = m.pbrMetallicRoughness ?? {}, [r, g, b, a] = p.baseColorFactor ?? [1, 1, 1, 1], limit = (v: number): number => Math.min(1, Math.max(0, round(v)));
  const glow = m.extensions?.KHR_materials_emissive_strength?.emissiveStrength ?? 1;
  return {
    color: [limit(r), limit(g), limit(b)], opacity: limit(a), roughness: limit(p.roughnessFactor ?? 1), metalness: limit(p.metallicFactor ?? 1),
    emissive: (m.emissiveFactor ?? [0, 0, 0]).map(limit) as Point, emissiveStrength: Math.max(0, round(glow)), doubleSided: !!m.doubleSided,
  };
}
const materialName = (m: Record<string, unknown>, i: number): string => String(m.name ?? '').trim().slice(0, 1000) || `Material ${i + 1}`;

/** Names Blender numbers by itself. They change when something else is deleted, so they say little. */
const numbered = (name: string): boolean => /\.\d{3,}$/.test(name);
const lengthOf = (m: Measure): number => Math.hypot(m.max[0] - m.min[0], m.max[1] - m.min[1], m.max[2] - m.min[2]);
const middle = (p: { world?: Measure; at: Matrix }): Point => p.world?.center ?? [p.at[12], p.at[13], p.at[14]];

interface Pair { score: number; by: PartMatch }
/** How sure it is that `now` is the part known as `was`. Below 2.5 it isn't. */
function likeness(was: PartRecord, now: GlbPart, model: number): Pair {
  if (was.key && now.key) return { score: was.key === now.key ? 100 : -100, by: 'key' };
  let score = 0, by: PartMatch = 'place';
  const loose = numbered(was.name);
  if (was.path === now.path) {
    score += loose ? 2 : 4;
    by = 'path';
  } else if (was.name === now.name) {
    score += loose ? 1 : 3;
    by = 'name';
  }
  if (!!was.own !== !!now.own) return { score: score - 2.5, by };
  if (was.own && now.own && was.world && now.world) {
    const alike = sameSurface(was.world, now.world) ? 4 : sameSurface(was.own, now.own) ? 3 : sameShape(was.own, now.own) || sameShape(was.world, now.world) ? 2.5 : 0;
    if (alike > score) by = 'shape';
    score += alike;
    const ratio = lengthOf(now.world) / lengthOf(was.world);
    if (!alike && ratio > 0.8 && ratio < 1.25) score += 0.6;
    // Another part's name on quite another thing: Blender hands numbers on.
    if (!alike && (ratio < 0.4 || ratio > 2.5)) score -= loose ? 2 : 1;
  }
  const a = middle(was), b = middle(now), off = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / model;
  score += off < 0.002 ? 1.5 : off < 0.05 ? 1 : off < 0.15 ? 0.3 : 0;
  return { score, by };
}
const ENOUGH = 2.5;
/** A name and a shape, or an ID: nothing to think about. */
const CERTAIN = 5;
/** Two candidates nearer to each other than this are a question. */
const CLEAR = 0.5;

/**
 * Finds the known parts among the new ones. `answers` settles what was asked before: an old part's ID → the new path,
 * or null for none.
 */
function match(known: [string, PartRecord][], now: readonly GlbPart[], cares: (id: string) => boolean, answers: Readonly<Record<string, string | null>>): { found: Map<string, { part: GlbPart; by: PartMatch }>; questions: PartQuestion[] } {
  const found = new Map<string, { part: GlbPart; by: PartMatch }>(), used = new Set<GlbPart>(), questions: PartQuestion[] = [];
  const settled = new Set<string>();
  for (const [id, path] of Object.entries(answers)) {
    const record = known.find(([k]) => k === id);
    if (!record) throw Error(`There is no part with the ID ${id} to answer for`);
    settled.add(id);
    if (path === null) continue;
    const part = now.find((p) => p.path === path);
    if (!part) throw Error(`The new file has no part “${path}”`);
    if (used.has(part)) throw Error(`“${path}” was given to two parts`);
    used.add(part);
    found.set(id, { part, by: 'answer' });
  }
  let model = 0;
  for (const p of [...known.map(([, r]) => r), ...now]) if (p.world) model = Math.max(model, lengthOf(p.world), Math.hypot(...middle(p)));
  model ||= 1;
  const open = known.filter(([id]) => !settled.has(id));
  // Only parts that share a name, a shape or a place are compared.
  const byName = new Map<string, GlbPart[]>(), byArea: { area: number; part: GlbPart }[] = [];
  for (const p of now) {
    byName.set(p.name, [...(byName.get(p.name) ?? []), p]);
    if (p.own) byArea.push({ area: p.own.area, part: p }, { area: p.world!.area, part: p });
  }
  byArea.sort((a, b) => a.area - b.area);
  const byKey = new Map(now.flatMap((p) => (p.key ? [[p.key, p] as const] : [])));
  const cell = (p: Point): string => p.map((v) => Math.round(v / (model * 0.05))).join();
  const near = new Map<string, GlbPart[]>();
  for (const p of now) near.set(cell(middle(p)), [...(near.get(cell(middle(p))) ?? []), p]);
  const pairs: { id: string; part: GlbPart; score: number; by: PartMatch }[] = [];
  for (const [id, was] of open) {
    const may = new Set<GlbPart>(byName.get(was.name) ?? []);
    if (was.key && byKey.has(was.key)) may.add(byKey.get(was.key)!);
    for (const area of was.own ? [was.own.area, was.world!.area] : []) {
      let lo = 0, hi = byArea.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (byArea[mid].area < area * 0.99) lo = mid + 1;
        else hi = mid;
      }
      for (let i = lo; i < byArea.length && byArea[i].area <= area * 1.01; i++) may.add(byArea[i].part);
    }
    const [x, y, z] = middle(was).map((v) => Math.round(v / (model * 0.05)));
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) for (const p of near.get([x + dx, y + dy, z + dz].join()) ?? []) may.add(p);
    for (const part of may) {
      if (used.has(part)) continue;
      const { score, by } = likeness(was, part, model);
      if (score >= ENOUGH) pairs.push({ id, part, score, by });
    }
  }
  const order = new Map(open.map(([id], i) => [id, i]));
  // Clear cases first, then parts somebody set something for: a part nobody cares about may not take one of several
  // look-alikes and so decide for those that matter.
  const turn = (p: { id: string; score: number }): number => (p.score >= CERTAIN ? 0 : cares(p.id) ? 1 : 2);
  pairs.sort((a, b) => turn(a) - turn(b) || b.score - a.score || order.get(a.id)! - order.get(b.id)! || a.part.node - b.part.node);
  const asked = new Set<string>(), wanted = new Set<GlbPart>();
  for (const p of pairs) {
    if (found.has(p.id) || used.has(p.part) || asked.has(p.id) || (wanted.has(p.part) && turn(p) === 2)) continue;
    if (p.by !== 'key' && p.by !== 'path') {
      const rivals = pairs.filter((r) => r.id === p.id && r.part !== p.part && !used.has(r.part) && r.score > p.score - CLEAR);
      // Several that look alike only matter to somebody who set something, or the wrong one would get it.
      if (rivals.length && cares(p.id)) {
        const was = known.find(([id]) => id === p.id)![1];
        asked.add(p.id);
        for (const r of [p, ...rivals]) wanted.add(r.part);
        questions.push({ id: p.id, name: was.name, path: was.path, candidates: [p, ...rivals].map((r) => r.part.path) });
        continue;
      }
    }
    found.set(p.id, p);
    used.add(p.part);
  }
  // A candidate that went to another part meanwhile is none any more, and with one left there is no question.
  for (let again = true; again;) {
    again = false;
    for (const q of [...questions]) {
      const left = q.candidates.filter((path) => !used.has(now.find((p) => p.path === path)!));
      const shared = questions.some((o) => o !== q && o.candidates.some((c) => left.includes(c)));
      if (left.length === 1 && !shared) {
        const part = now.find((p) => p.path === left[0])!;
        used.add(part);
        found.set(q.id, { part, by: 'shape' });
        questions.splice(questions.indexOf(q), 1);
        again = true;
      } else q.candidates = left;
    }
  }
  return { found, questions: questions.filter((q) => q.candidates.length) };
}

/** Where a spot in a part's old axes is in its new ones, and why the numbers changed. */
export function carry(was: PartRecord, now: PartRecord): { move: (p: Point) => Point; scale: number; turn: Matrix | null; why: CarriedSetting['why'] | null } {
  const stay = { move: (p: Point): Point => p, scale: 1, turn: null, why: null };
  if (!was.own || !now.own || !was.world || !now.world || sameSurface(was.own, now.own)) return stay;
  const back = invert(now.at);
  const inPlace = back && multiply(back, was.at);
  if (inPlace && sameSurface(was.world, now.world)) return { move: (p) => apply(inPlace, p), scale: 1, turn: inPlace, why: 'origin' };
  const k = sameShape(was.own, now.own);
  if (k) {
    const a = was.own.center, b = now.own.center;
    return { move: (p) => p.map((v, i) => b[i] + (v - a[i]) * k) as Point, scale: k, turn: null, why: Math.abs(k - 1) > 1e-3 ? 'scale' : 'origin' };
  }
  // Another shape. Keep the numbers, or keep the spot if the origin was moved away from under it: whichever leaves it
  // where it was within the part.
  if (!inPlace) return { ...stay, why: 'guess' };
  const within = (m: Measure, p: Point): Point => p.map((v, i) => (v - m.min[i]) / Math.max(1e-6, m.max[i] - m.min[i])) as Point;
  const off = (p: Point, q: Point): number => {
    const x = within(was.own!, p), y = within(now.own!, q);
    return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
  };
  const c = was.own.center, spot = off(c, apply(inPlace, c)) + 1e-6 < off(c, c);
  return spot ? { move: (p) => apply(inPlace, p), scale: 1, turn: inPlace, why: 'guess' } : { ...stay, why: 'guess' };
}

/** A turn seen from other axes. */
function turned(q: readonly number[], m: Matrix): [number, number, number, number] {
  // The rotation in `m`, without its scale.
  const col = [0, 1, 2].map((c) => {
    const v = [m[c * 4], m[c * 4 + 1], m[c * 4 + 2]], l = Math.hypot(...v) || 1;
    return v.map((x) => x / l);
  });
  const [[a, d, g], [b, e, h], [c, f, i]] = col, t = a + e + i;
  let r: number[];
  if (t > 0) {
    const s = 2 * Math.sqrt(t + 1);
    r = [(h - f) / s, (c - g) / s, (d - b) / s, s / 4];
  } else if (a > e && a > i) {
    const s = 2 * Math.sqrt(1 + a - e - i);
    r = [s / 4, (b + d) / s, (c + g) / s, (h - f) / s];
  } else if (e > i) {
    const s = 2 * Math.sqrt(1 + e - a - i);
    r = [(b + d) / s, s / 4, (f + h) / s, (c - g) / s];
  } else {
    const s = 2 * Math.sqrt(1 + i - a - e);
    r = [(c + g) / s, (f + h) / s, s / 4, (d - b) / s];
  }
  const [x, y, z, w] = r, [px, py, pz, pw] = q;
  const o = [w * px + x * pw + y * pz - z * py, w * py - x * pz + y * pw + z * px, w * pz + x * py - y * px + z * pw, w * pw - x * px - y * py - z * pz], l = Math.hypot(...o);
  return o.map((v) => round(v / l)) as [number, number, number, number];
}

function carrySettings(id: string, s: PartSettings, was: PartRecord, now: PartRecord, note: CarriedSetting[]): PartSettings {
  if (!s.pivot && !s.points) return s;
  const { move, turn, why } = carry(was, now);
  if (!why) return s;
  const out = { ...s }, tell = (setting: string, before: Point, after: Point): void => {
    if (why === 'guess' || !same(before, after)) note.push({ id, name: now.name, setting, why });
  };
  if (s.pivot) {
    out.pivot = tidy(move(s.pivot));
    tell('pivot', s.pivot, out.pivot);
  }
  if (s.points) {
    out.points = {};
    for (const [name, p] of Object.entries(s.points)) {
      out.points[name] = { at: tidy(move(p.at)), ...(p.turn && { turn: turn ? turned(p.turn, turn) : p.turn }) };
      tell(`points.${name}`, p.at, out.points[name].at);
    }
  }
  return out;
}

function readMaterials(g: GlbData, old: ModelSetup | null, usedBy: Map<number, Set<string>>): { ids: string[]; records: Record<string, MaterialRecord>; changes: ReimportPlan['materials'] } {
  const list = (g.doc.materials ?? []) as Record<string, any>[], known = Object.entries(old?.materials ?? {}), ids: (string | undefined)[] = list.map(() => undefined); // eslint-disable-line @typescript-eslint/no-explicit-any
  const taken = new Set<string>(), names = list.map(materialName), looks = list.map(lookOf);
  const claim = (i: number, id: string): void => {
    ids[i] = id;
    taken.add(id);
  };
  // By name; then the one that looks the same or is on the same parts under another name.
  list.forEach((_, i) => {
    const hit = known.find(([id, m]) => m.name === names[i] && !taken.has(id));
    if (hit) claim(i, hit[0]);
  });
  const parts = (id: string): string[] => Object.entries(old!.parts).filter(([, p]) => p.materials.includes(id)).map(([k]) => k);
  list.forEach((_, i) => {
    if (ids[i]) return;
    const rest = known.filter(([id, m]) => !taken.has(id) && !m.gone);
    const on = rest.filter(([id]) => parts(id).some((p) => usedBy.get(i)?.has(p))), alike = (on.length ? on : rest).filter(([, m]) => same(m.look, looks[i]));
    const hit = alike.length === 1 ? alike[0] : on.length === 1 ? on[0] : undefined;
    if (hit) claim(i, hit[0]);
  });
  const records: Record<string, MaterialRecord> = {}, changes: ReimportPlan['materials'] = [];
  list.forEach((_, i) => {
    const before = ids[i] === undefined ? undefined : old!.materials[ids[i]!];
    const id = ids[i] ?? idOf('m', names[i], (x) => taken.has(x) || !!old && Object.hasOwn(old.materials, x));
    claim(i, id);
    records[id] = { name: names[i], look: looks[i] };
    if (!old) return;
    if (!before) changes.push({ id, name: names[i], what: 'added' });
    else {
      if (before.gone) changes.push({ id, name: names[i], what: 'back' });
      if (before.name !== names[i]) changes.push({ id, name: names[i], what: 'renamed', was: before.name });
      if (!same(before.look, looks[i])) changes.push({ id, name: names[i], what: 'changed' });
    }
  });
  for (const [id, m] of known) {
    if (taken.has(id)) continue;
    if (!m.gone) changes.push({ id, name: m.name, what: 'gone' });
    if (Object.hasOwn(old!.set.materials, id)) records[id] = { ...m, gone: true };
  }
  return { ids: ids as string[], records, changes };
}

const recordOf = (p: GlbPart, materials: string[]): PartRecord => ({
  name: p.name.slice(0, 1000), path: p.path, at: tidy(p.at), ...(p.key && { key: p.key }), ...(p.own && { own: tidyMeasure(p.own), world: tidyMeasure(p.world!) }), materials: p.materials.map((m) => materials[m]),
});

function read(bytes: ArrayBuffer): { g: GlbData; parts: GlbPart[] } {
  const g = openGlb(bytes), parts = partsOf(g);
  if (!parts.length) throw Error('The file has no parts in its scene');
  if (parts.length > MODEL_PARTS_LIMIT) throw Error(`The file has ${parts.length} parts. The most is ${MODEL_PARTS_LIMIT}.`);
  const keys = parts.flatMap((p) => (p.key ? [p.key] : [])), twice = keys.find((k, i) => keys.indexOf(k) !== i);
  // Duplicating an object in Blender copies its properties. Then the ID says nothing.
  if (twice !== undefined) for (const p of parts) if (keys.filter((k) => k === p.key).length > 1) delete p.key;
  return { g, parts };
}

/** The setup of a model that comes in for the first time. */
export function firstImport(bytes: ArrayBuffer, source: ProjectRef<'model'>, file: string, build: ModelBuild = DEFAULT_BUILD): ModelSetup {
  const { g, parts } = read(bytes), { ids, records } = readMaterials(g, null, new Map()), known: Record<string, PartRecord> = {};
  for (const p of parts) known[idOf('n', p.key ?? p.path, (x) => Object.hasOwn(known, x))] = recordOf(p, ids);
  const setup: ModelSetup = { format: MODEL_SETUP_FORMAT, source, file, parts: known, materials: records, set: { parts: {}, materials: {}, data: {} }, build: structuredClone(build) };
  checkModelSetup(setup);
  return setup;
}

/**
 * What a new version of the file means for a setup. Changes nothing: `plan.setup` is the new one. Parts that are gone
 * keep their settings and get them back when they return.
 */
export function planReimport(old: ModelSetup, bytes: ArrayBuffer, options: { file?: string; answers?: Readonly<Record<string, string | null>> } = {}): ReimportPlan {
  const { g, parts } = read(bytes), known = Object.entries(old.parts), cares = (id: string): boolean => Object.hasOwn(old.set.parts, id);
  const { found, questions } = match(known, parts, cares, options.answers ?? {});
  const idAt = new Map<GlbPart, string>([...found].map(([id, f]) => [f.part, id]));
  const usedBy = new Map<number, Set<string>>();
  for (const [part, id] of idAt) for (const m of part.materials) usedBy.set(m, (usedBy.get(m) ?? new Set()).add(id));
  const { ids, records, changes } = readMaterials(g, old, usedBy);
  const next: Record<string, PartRecord> = {}, set: Record<string, PartSettings> = {}, notes: PartChange[] = [], carried: CarriedSetting[] = [];
  const asked = new Set(questions.map((q) => q.id));
  for (const p of parts) {
    const known = idAt.get(p), id = known ?? idOf('n', p.key ?? p.path, (x) => Object.hasOwn(old.parts, x) || Object.hasOwn(next, x)), now = recordOf(p, ids), was = known && old.parts[known];
    next[id] = now;
    if (!was) {
      notes.push({ id, name: now.name, what: 'added' });
      continue;
    }
    const by = found.get(id)!.by;
    if (was.gone) notes.push({ id, name: now.name, what: 'back', by });
    if (was.name !== now.name) notes.push({ id, name: now.name, what: 'renamed', was: was.name, by });
    if (was.own && now.own ? !sameSurface(was.own, now.own) && !sameSurface(was.world!, now.world!) && !sameShape(was.own, now.own) : !!was.own !== !!now.own) notes.push({ id, name: now.name, what: 'reshaped' });
    else if (was.world && now.world ? !sameSurface(was.world, now.world) : !same(was.at, now.at)) notes.push({ id, name: now.name, what: 'moved' });
    if (!same(was.materials, now.materials)) notes.push({ id, name: now.name, what: 'materials' });
    if (cares(id)) set[id] = carrySettings(id, old.set.parts[id], was, now, carried);
  }
  for (const [id, was] of known) {
    if (found.has(id)) continue;
    if (!was.gone && !asked.has(id)) notes.push({ id, name: was.name, what: 'gone' });
    if (!cares(id)) continue;
    const { gone: _, ...rest } = was;
    next[id] = { ...rest, gone: true, materials: rest.materials.filter((m) => Object.hasOwn(records, m)) };
    set[id] = old.set.parts[id];
  }
  const setup: ModelSetup = { ...old, file: options.file ?? old.file, parts: next, materials: records, set: { ...old.set, parts: set } };
  checkModelSetup(setup);
  return { setup, parts: notes, materials: changes, carried, questions, same: same({ ...setup, file: '' }, { ...old, file: '' }) };
}
