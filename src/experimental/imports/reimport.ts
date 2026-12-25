/**
 * A model file that comes in again (`planReimport`). Finds every part the project knows in the new file, also when it
 * was renamed, moved under another or had its origin changed, and carries over what a person set: a pivot stays on
 * the hub it was put on, a colour stays the one somebody chose. What it can't decide alone it asks, and forgets
 * nothing meanwhile.
 */
import { sameJson as same } from '../canonicalJson';
import type { ProjectRef } from '../projectManifest';
import { apply, invert, materialNames, MODEL_PARTS_LIMIT, multiply, nodeMatrix, openGlb, partsOf, reading, sameShape, sameSurface, type GlbData, type GlbPart, type Matrix, type Measure } from './glbData';
import { checkModelSetup, DEFAULT_BUILD, MODEL_SETUP_FORMAT, type MaterialLook, type MaterialRecord, type ModelBuild, type ModelSetup, type PartRecord, type PartSettings, type Point } from './modelSetup';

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
   * scaled. `guess`: its shape is another one or was mirrored, so somebody should look.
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
  const found = new Map<string, { part: GlbPart; by: PartMatch }>(), used = new Set<GlbPart>(), records = new Map(known), byPath = new Map(now.map((p) => [p.path, p]));
  const settled = new Set<string>();
  for (const [id, path] of Object.entries(answers)) {
    if (!records.has(id)) throw Error(`There is no part with the ID ${id} to answer for`);
    settled.add(id);
    if (path === null) continue;
    const part = byPath.get(path);
    if (!part) throw Error(`The new file has no part “${path}”`);
    if (used.has(part)) throw Error(`“${path}” was given to two parts`);
    used.add(part);
    found.set(id, { part, by: 'answer' });
  }
  let model = 0;
  for (const p of [...known.map(([, r]) => r), ...now]) if (p.world) model = Math.max(model, lengthOf(p.world), Math.hypot(...middle(p)));
  model ||= 1;
  const byName = new Map<string, GlbPart[]>(), names = new Map<string, number>();
  const put = <K>(m: Map<K, GlbPart[]>, k: K, p: GlbPart): void => {
    const list = m.get(k);
    if (list) list.push(p);
    else m.set(k, [p]);
  };
  for (const p of now) put(byName, p.name, p);
  for (const [, r] of known) names.set(r.name, (names.get(r.name) ?? 0) + 1);
  // What has its path, or a name no other has, and is as it was where it was: nothing else could be likelier.
  for (const [id, was] of known) {
    if (settled.has(id) || was.key) continue;
    const alone = names.get(was.name) === 1 ? byName.get(was.name) : undefined, part = byPath.get(was.path) ?? (alone?.length === 1 ? alone[0] : undefined), sure = part?.path === was.path ? 4 : 3;
    if (!part || part.key || used.has(part)) continue;
    const { score, by } = likeness(was, part, model);
    if (score < (numbered(was.name) ? sure - 2 : sure) + (was.own ? 5.5 : 1.5)) continue;
    used.add(part);
    found.set(id, { part, by });
  }
  const open = known.filter(([id]) => !settled.has(id) && !found.has(id));
  // Only parts that share a name, a shape or a place are compared.
  const byArea: { area: number; part: GlbPart }[] = [];
  for (const p of now) if (p.own && !used.has(p)) byArea.push({ area: p.own.area, part: p }, { area: p.world!.area, part: p });
  byArea.sort((a, b) => a.area - b.area);
  const byKey = new Map(now.flatMap((p) => (p.key ? [[p.key, p] as const] : [])));
  const cell = (p: Point): string => p.map((v) => Math.round(v / (model * 0.05))).join();
  const near = new Map<string, GlbPart[]>();
  for (const p of now) if (!used.has(p)) put(near, cell(middle(p)), p);
  const pairs: { id: string; part: GlbPart; score: number; by: PartMatch }[] = [], mine = new Map<string, typeof pairs>(), cut = new Set<string>();
  for (const [id, was] of open) {
    // Thousands of bolts are each as likely as the next. Some of them are enough to ask about.
    const may = new Set<GlbPart>(byName.get(was.name) ?? []), most = cares(id) ? 400 : 50;
    if (was.key && byKey.has(was.key)) may.add(byKey.get(was.key)!);
    for (const area of was.own ? [was.own.area, was.world!.area] : []) {
      let lo = 0, hi = byArea.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (byArea[mid].area < area * 0.99) lo = mid + 1;
        else hi = mid;
      }
      for (let i = lo; i < byArea.length && byArea[i].area <= area * 1.01; i++) {
        if (i === lo + most * 2) {
          cut.add(id);
          break;
        }
        may.add(byArea[i].part);
      }
    }
    const [x, y, z] = middle(was).map((v) => Math.round(v / (model * 0.05)));
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) for (const p of near.get([x + dx, y + dy, z + dz].join()) ?? []) may.add(p);
    const list: typeof pairs = [];
    for (const part of may) {
      if (used.has(part)) continue;
      const { score, by } = likeness(was, part, model);
      if (score >= ENOUGH) list.push({ id, part, score, by });
    }
    if (list.length > most) {
      list.sort((a, b) => b.score - a.score || a.part.node - b.part.node).length = most;
      cut.add(id);
    }
    mine.set(id, list);
    for (const p of list) pairs.push(p);
  }
  const order = new Map(open.map(([id], i) => [id, i]));
  // Clear cases first, then parts somebody set something for: a part nobody cares about may not take one of several
  // look-alikes and so decide for those that matter.
  const turn = (p: { id: string; score: number }): number => (p.score >= CERTAIN ? 0 : cares(p.id) ? 1 : 2);
  pairs.sort((a, b) => turn(a) - turn(b) || b.score - a.score || order.get(a.id)! - order.get(b.id)! || a.part.node - b.part.node);
  const wanted = new Set<GlbPart>(), asked = new Map<string, GlbPart[]>();
  for (const p of pairs) {
    if (found.has(p.id) || used.has(p.part) || asked.has(p.id) || (wanted.has(p.part) && turn(p) === 2)) continue;
    // Several that look alike only matter to somebody who set something, or the wrong one would get it.
    if (p.by !== 'key' && p.by !== 'path' && cares(p.id)) {
      const alike = mine.get(p.id)!.filter((r) => r.part !== p.part && !used.has(r.part) && r.score > p.score - CLEAR);
      if (alike.length) {
        const may = [p, ...alike.sort((a, b) => b.score - a.score || a.part.node - b.part.node)].map((r) => r.part);
        for (const part of may) wanted.add(part);
        asked.set(p.id, may);
        continue;
      }
    }
    found.set(p.id, p);
    used.add(p.part);
  }
  // A candidate that went to another part meanwhile is none any more, and with one left there is no question.
  const holders = new Map<GlbPart, number>();
  const count = (parts: readonly GlbPart[], by: number): void => parts.forEach((p) => holders.set(p, (holders.get(p) ?? 0) + by));
  for (const may of asked.values()) count(may, 1);
  for (let again = true; again;) {
    again = false;
    for (const [id, may] of asked) {
      const left = may.filter((p) => !used.has(p));
      count(may, -1);
      if (left.length === 1 && !holders.get(left[0]) && !cut.has(id)) {
        used.add(left[0]);
        found.set(id, { part: left[0], by: 'shape' });
        asked.delete(id);
        again = true;
        continue;
      }
      count(left, 1);
      asked.set(id, left);
    }
  }
  const questions = [...asked].filter(([, may]) => may.length).map(([id, may]): PartQuestion => ({ id, name: records.get(id)!.name, path: records.get(id)!.path, candidates: may.map((p) => p.path) }));
  return { found, questions };
}

const mirrors = (m: Matrix): boolean => m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]) < 0;
/** Whether a part has another place than before, beyond what an export makes of the same one. */
const differ = (a: Matrix, b: Matrix): boolean => a.some((v, i) => Math.abs(v - b[i]) > 1e-5);

/** Where a spot in a part's old axes is in its new ones, and why the numbers changed. */
export function carry(was: PartRecord, now: PartRecord): { move: (p: Point) => Point; scale: number; turn: Matrix | null; why: CarriedSetting['why'] | null } {
  const stay = { move: (p: Point): Point => p, scale: 1, turn: null, why: null };
  if (!was.own || !now.own || !was.world || !now.world) return stay;
  const back = invert(now.at), inPlace = back && multiply(back, was.at), there = sameSurface(was.world, now.world);
  if (sameSurface(was.own, now.own)) {
    if (!inPlace || !differ(was.at, now.at)) return stay;
    const a = was.own.center, b = now.own.center;
    if (inPlace.every((v, i) => i > 11 || Math.abs(v - (i % 5 ? 0 : 1)) < 1e-3)) {
      // Moved by so little that the measures don't tell. An origin that was moved takes the surface's numbers with it.
      const off = [0, 1, 2].map((i) => b[i] - a[i]);
      return there && Math.hypot(...off.map((v, i) => v - inPlace[12 + i])) < Math.hypot(...off) ? { move: (p) => apply(inPlace, p), scale: 1, turn: inPlace, why: 'origin' } : stay;
    }
    // Turned, and only the numbers show it, as with a wheel or a box: by hand, or its rotation was applied.
    if (Math.abs(sameShape(was.world, now.world) - 1) > 2e-3) return stay;
    if (now.at.some((v, i) => i < 12 && (i % 5 ? Math.abs(v) > 1e-4 : v <= 0))) return { ...stay, why: 'guess' };
    const turn = [...inPlace], c = apply(turn, a);
    if (!there) for (let i = 0; i < 3; i++) turn[12 + i] += b[i] - c[i];
    return { move: (p) => apply(turn, p), scale: 1, turn, why: there ? 'origin' : 'guess' };
  }
  if (inPlace && there) return { move: (p) => apply(inPlace, p), scale: 1, turn: inPlace, why: 'origin' };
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

/** A turn seen from other axes. Mirrored ones can't hold it whole: up and forward stay what they are. */
function turned(q: readonly number[], m: Matrix): [number, number, number, number] {
  const old = nodeMatrix({ rotation: q }), [, up, front] = [0, 1, 2].map((c) => {
    const p = [old[c * 4], old[c * 4 + 1], old[c * 4 + 2]], v = [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2]), l = Math.hypot(...v) || 1;
    return v.map((x) => x / l);
  });
  const cross = (u: readonly number[], v: readonly number[]): number[] => {
    const w = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...w) || 1;
    return w.map((x) => x / l);
  };
  const side = cross(up, front), [a, d, g] = side, [b, e, h] = up, [c, f, i] = cross(side, up), t = a + e + i;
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
  const l = Math.hypot(...r) * (r[3] < 0 ? -1 : 1);
  return r.map((v) => round(v / l)) as [number, number, number, number];
}

function carrySettings(id: string, s: PartSettings, was: PartRecord, now: PartRecord, note: CarriedSetting[]): PartSettings {
  if (!s.pivot && !s.points) return s;
  const { move, turn, why } = carry(was, now);
  if (!why) return s;
  const out = { ...s }, mirrored = turn && mirrors(turn), tell = (setting: string, before: unknown, after: unknown, unsure = false): void => {
    if (unsure || why === 'guess' || !same(before, after)) note.push({ id, name: now.name, setting, why: unsure ? 'guess' : why });
  };
  if (s.pivot) {
    out.pivot = tidy(move(s.pivot));
    tell('pivot', s.pivot, out.pivot);
  }
  if (s.points) {
    out.points = {};
    for (const [name, p] of Object.entries(s.points)) {
      out.points[name] = { at: tidy(move(p.at)), ...(p.turn && { turn: turn ? turned(p.turn, turn) : p.turn }) };
      tell(`points.${name}`, p, out.points[name], !!(mirrored && p.turn));
    }
  }
  return out;
}

function readMaterials(g: GlbData, old: ModelSetup | null, usedBy: Map<number, Set<string>>): { ids: string[]; records: Record<string, MaterialRecord>; changes: ReimportPlan['materials'] } {
  const list = (g.doc.materials ?? []) as Record<string, any>[], known = Object.entries(old?.materials ?? {}), ids: (string | undefined)[] = list.map(() => undefined); // eslint-disable-line @typescript-eslint/no-explicit-any
  const taken = new Set<string>(), names = materialNames(g), looks = list.map(lookOf);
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
  const g = openGlb(bytes), parts = partsOf(g), times = new Map<string, number>();
  if (!parts.length) throw Error('The file has no parts in its scene');
  if ((g.doc.materials?.length ?? 0) > MODEL_PARTS_LIMIT) throw Error(`The file has more than ${MODEL_PARTS_LIMIT} materials`);
  for (const p of parts) if (p.key) times.set(p.key, (times.get(p.key) ?? 0) + 1);
  // Duplicating an object in Blender copies its properties. Then the ID says nothing.
  for (const p of parts) if (p.key && times.get(p.key)! > 1) delete p.key;
  return { g, parts };
}

/** The setup of a model that comes in for the first time. */
export function firstImport(bytes: ArrayBuffer, source: ProjectRef<'model'>, file: string, build: ModelBuild = DEFAULT_BUILD): ModelSetup {
  return reading(() => first(bytes, source, file, build));
}
function first(bytes: ArrayBuffer, source: ProjectRef<'model'>, file: string, build: ModelBuild): ModelSetup {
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
  return reading(() => planned(old, bytes, options));
}
function planned(old: ModelSetup, bytes: ArrayBuffer, options: { file?: string; answers?: Readonly<Record<string, string | null>> }): ReimportPlan {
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
    else if (was.world && now.world ? !sameSurface(was.world, now.world) || (sameSurface(was.own!, now.own!) && differ(was.at, now.at) && carry(was, now).why !== 'origin') : !same(was.at, now.at)) notes.push({ id, name: now.name, what: 'moved' });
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
