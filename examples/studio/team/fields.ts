/** A missing property differs from a stored null. All inputs are already parsed project JSON. */
type Value = unknown;
type RecordValue = Record<string, Value>;
const record = (v: Value): v is RecordValue => !!v && typeof v === 'object' && !Array.isArray(v);
const read = (r: RecordValue, k: string) => (Object.hasOwn(r, k) ? r[k] : undefined);
const keys = (...maps: RecordValue[]) => [...new Set(maps.flatMap((m) => Object.keys(m)))].sort();
export function same(a: Value, b: Value): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => same(v, b[i]));
  if (!record(a) || !record(b)) return false;
  const list = Object.keys(a);
  return list.length === Object.keys(b).length && list.every((k) => same(a[k], read(b, k)));
}
export type Side = 'ours' | 'theirs';
export type Answers = Record<string, Side>;
export interface Change {
  path: string;
  label: string;
  message: string;
  before: Value;
  after: Value;
}
export interface Question extends Change {
  ancestor: Value;
  choice?: Side;
}
const pointer = (path: string, key: string) => path + '/' + key.replaceAll('~', '~0').replaceAll('/', '~1');
const nameOf = (a: Value) => {
  if (record(a))
    for (const key of ['name', 'title', 'label', 'speaker', 'line']) if (typeof a[key] === 'string') return a[key];
};
const readable = (key: string) => key.replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('_', ' ');
export function display(v: Value) {
  if (v === undefined) return 'Absent';
  if (v === null) return 'None';
  if (typeof v === 'string') return v;
  if (typeof v === 'boolean') return v ? 'On' : 'Off';
  return JSON.stringify(v);
}
/** A thing in a few lines: its plain fields, and how much is in the others. The whole text is one tap away. */
export function summary(v: Value): string {
  if (!record(v)) return display(v);
  const lines = Object.entries(v).flatMap(([key, x]) => {
    if (['id', 'path', 'hash', 'format', 'version', 'versions'].includes(key) || x === undefined) return [];
    if (key === 'data' && record(x)) return [summary(x)];
    const count = Array.isArray(x) ? x.length : record(x) ? Object.keys(x).length : -1;
    if (Array.isArray(x) && count <= 4 && x.every((n) => typeof n === 'number')) return readable(key) + ': ' + x.join(', ');
    return readable(key) + ': ' + (count < 0 ? display(x) : count + (count === 1 ? ' entry' : ' entries'));
  });
  return lines.filter(Boolean).join('\n') || display(v);
}
function message(label: string, field: string, a: Value, b: Value) {
  if (field === 'position' && Array.isArray(a) && Array.isArray(b) && a.length === 3 && b.length === 3) {
    const metres = Math.hypot(...b.map((v, i) => v - a[i]));
    return label.replace(/ · position$/, '') + ' moved ' + Number(metres.toFixed(3)) + ' m';
  }
  if (field === 'hash') return label.replace(/ · hash$/, '') + ' was replaced';
  if (a === undefined) return 'Added ' + label;
  if (b === undefined) return 'Removed ' + label;
  return label + ' changed';
}
/** Rows by what identifies them for good: an ID, an arena's number, or for a tile its place in the world. Undefined when a row has none. */
function idMap(values: Value[], key: string) {
  const map = new Map<string, Value>();
  for (const v of values) {
    if (!record(v)) return;
    const id =
      key === 'tiles' && Number.isInteger(v.x) && Number.isInteger(v.z)
        ? v.x + '_' + v.z
        : Number.isInteger(v.uid)
          ? String(v.uid)
          : v.id;
    if (typeof id !== 'string' || map.has(id)) return;
    map.set(id, v);
  }
  return map;
}
/**
 * Rows without an ID are matched by their place in the list. False once a row of `before` stands in another place:
 * then the place no longer says which row it is, and merging by place would give one row the other's changes.
 */
function inPlace(before: Value[], after: Value[]) {
  if (before.every((v) => typeof v === 'number' || typeof v === 'boolean')) return true;
  const rows = new Set(before.map((v) => JSON.stringify(v))),
    names = new Set(before.map(nameOf));
  return after.every((v, i) => {
    if (same(v, before[i])) return true;
    const name = nameOf(v);
    return !rows.has(JSON.stringify(v)) && (name === undefined || name === nameOf(before[i]) || !names.has(name));
  });
}
/** Things that stand about on a Curbside map. They have no ID, and their order means nothing. */
const loose = new Set(['props', 'parking', 'pads', 'piers', 'boats', 'slips']);
/** How many more or fewer of each row `after` has. */
function tally(before: Value[], after: Value[]) {
  const count = new Map<string, number>();
  for (const [rows, by] of [
    [before, -1],
    [after, 1],
  ] as const)
    for (const v of rows) count.set(JSON.stringify(v), (count.get(JSON.stringify(v)) ?? 0) + by);
  return count;
}
/** Ours with what the other side put down and took away. Undefined when both touched the same thing. */
function gather(b: Value[], l: Value[], r: Value[]) {
  const [mine, other] = [tally(b, l), tally(b, r)];
  const added = [...mine.values(), ...other.values()].some((n) => n > 0);
  for (const [row, n] of mine)
    if (n < 0 && other.get(row)! < 0) {
      // Gone from both. If something new stands on either side, one of them may have moved it instead.
      if (added) return;
      other.set(row, Math.min(0, other.get(row)! - n));
    }
  // The same new thing on both sides is one thing.
  for (const [row, n] of other) if (n > 0 && mine.get(row)! > 0) other.set(row, Math.max(0, n - mine.get(row)!));
  const out = l.filter((v) => {
    const n = other.get(JSON.stringify(v)) ?? 0;
    if (n < 0) other.set(JSON.stringify(v), n + 1);
    return n >= 0;
  });
  for (const v of r) {
    const n = other.get(JSON.stringify(v)) ?? 0;
    if (n > 0) {
      out.push(v);
      other.set(JSON.stringify(v), n - 1);
    }
  }
  return out;
}
function itemName(key: string, i: number, v: Value) {
  const kind =
    (
      {
        story: 'Dialogue',
        goals: 'Objective',
        choices: 'Reply',
        keys: 'Key',
        cues: 'Cue',
        actors: 'Actor',
      } as Record<string, string>
    )[key] ?? readable(key);
  return kind + ' ' + (i + 1) + (nameOf(v) ? ' · ' + nameOf(v) : '');
}
function childLabel(parent: string, key: string, v: Value) {
  const tile = /^(-?\d+)_(-?\d+)$/.exec(key);
  if (tile) return parent + ' · Tile ' + tile[1] + ', ' + tile[2];
  if (['data', 'script', 'missions', 'changes', '.', 'story', 'line', 'tiles', 'terrain'].includes(key)) return parent;
  if (key === 'entities' || key === 'nodes') return parent;
  if (key === 'components' || key === 'added') return parent + ' · Component';
  if (key === 'equipment' && parent.endsWith(' · Component'))
    return parent.slice(0, -' · Component'.length) + ' · Equipment';
  if (key === 'bar' && parent.endsWith(' · Equipment')) return parent + ' · Light bar';
  const label = nameOf(v) ?? readable(key);
  return parent === label || parent.endsWith(' · ' + label) ? parent : parent + ' · ' + label;
}

/** Compare by ID even when an array is reordered. A position is one movement in a review, three axes in a merge. */
import {edits,mergeLines} from './code';

export function differences(before: Value, after: Value, label: string, path = '', out: Change[] = []) {
  function walk(a: Value, b: Value, name: string, p: string, key: string) {
    if (a === b) return;
    if (record(a) && record(b)) {
      for (const k of keys(a, b)) {
        const l = read(a, k),
          r = read(b, k);
        if(k==='source'&&a.format==='fresnel-behavior-v1'&&b.format===a.format&&typeof l==='string'&&typeof r==='string'&&l!==r){
          const lines=l.split('\n');
          for(const h of edits(lines,r.split('\n'))){
            const before=h.end>h.at?lines.slice(h.at,h.end).join('\n'):undefined,after=h.lines.length?h.lines.join('\n'):undefined;
            out.push({label:name,path:pointer(pointer(p,k),String(h.at+1)),message:name+' · Line '+(h.at+1)+(h.end===h.at?' added':h.lines.length?' changed':' removed'),before,after});
          }
        }else walk(l, r, childLabel(name, k, r ?? l), pointer(p, k), k);
      }
      return;
    }
    if (Array.isArray(a) && Array.isArray(b) && key !== 'position') {
      const left = idMap(a, key),
        right = idMap(b, key);
      if (left && right) {
        const ids = [...new Set([...left.keys(), ...right.keys()])];
        for (const id of ids)
          walk(
            left.get(id),
            right.get(id),
            childLabel(name, id, right.get(id) ?? left.get(id)),
            pointer(p, id),
            id,
          );
        const from = [...left.keys()].filter((id) => right.has(id)),
          to = [...right.keys()].filter((id) => left.has(id));
        if (!same(from, to)) walk(from, to, name + ' · Order', pointer(p, 'order'), 'order');
        return;
      }
      if (loose.has(key) && (a.length !== b.length || !inPlace(a, b))) {
        // By its place in the list, every lamp after one that is gone would look changed.
        for (const [row, n] of tally(a, b))
          for (let i = 0; i < Math.abs(n); i++) {
            const v = JSON.parse(row),
              item = name + ' · ' + (nameOf(v) ?? v.kind ?? readable(key));
            const at = pointer(p, String((n < 0 ? a : b).findIndex((x) => JSON.stringify(x) === row)));
            walk(n < 0 ? v : undefined, n < 0 ? undefined : v, item, at, '');
          }
        return;
      }
      if (a.some(record) || b.some(record)) {
        for (let i = 0; i < Math.max(a.length, b.length); i++)
          walk(a[i], b[i], name + ' · ' + itemName(key, i, b[i] ?? a[i]), pointer(p, String(i)), String(i));
        return;
      }
    }
    if (!same(a, b)) out.push({ path: p, label: name, message: message(name, key, a, b), before: a, after: b });
  }
  walk(before, after, label, path, '');
  return out;
}

/** Lists whose rows are referred to by number, with everything that does. */
const numbered = [
  { lists: { goals: 'label', story: 'line' }, graph: ['story', 'goals'], at: 'route', label: 'Dialogue and destinations' },
  { lists: { stages: 'name' }, graph: ['stages', 'gates', 'tubes', 'turrets', 'relays'], at: 'links', label: 'Stages, gates and bases' },
];
type Numbered = (typeof numbered)[number];
/** What the numbers in this record mean. An arena that is still being built numbers its stages for good. */
const numbering = (v: RecordValue) =>
  Array.isArray(v.goals) ? numbered[0] : Array.isArray(v.stages) && Array.isArray(v.gates) && v.nextUid === undefined ? numbered[1] : undefined;
/** Do not silently splice two different sets of numbered links into one graph. */
function numberedChange(base: RecordValue, side: RecordValue, { lists }: Numbered) {
  for (const [key, title] of Object.entries(lists)) {
    const a = base[key],
      b = side[key];
    if (!Array.isArray(a) || !Array.isArray(b)) {
      if (!!a !== !!b) return true;
      continue;
    }
    if (a.length !== b.length) return true;
    const labels = a.map((row) => row[title!]);
    if (b.some((row, i) => row[title!] !== labels[i] && labels.includes(row[title!]))) return true;
  }
  return false;
}
export function combine(
  base: Value,
  ours: Value,
  theirs: Value,
  label: string,
  path: string,
  answers: Answers,
  questions: Question[],
): Value {
  function ask(b: Value, l: Value, r: Value, name: string, p: string, message?: string) {
    const choice = Object.hasOwn(answers, p) ? answers[p] : undefined;
    questions.push({
      path: p,
      label: name,
      message:
        message ??
        (l === undefined
          ? name + ' was deleted in this project and changed in the incoming one. Which should stay?'
          : r === undefined
            ? name + ' was changed in this project and deleted in the incoming one. Which should stay?'
            : 'Which version of ' + name + ' should stay?'),
      ancestor: b,
      before: l,
      after: r,
      choice,
    });
    return choice === 'theirs' ? r : l;
  }
  function visit(b: Value, l: Value, r: Value, name: string, p: string, key: string): Value {
    if (same(l, r) || same(b, r)) return l;
    if (same(b, l)) return r;
    // The next free number of an arena. The lower one would be handed out twice.
    if (key === 'nextUid' && typeof l === 'number' && typeof r === 'number') return Math.max(l, r);
    if ((record(b) || b === undefined) && record(l) && record(r)) {
      // A new entity with the same ID or a new document with the same ID is one collision.
      // An arena's number may stand for another box by now, so a box is never put together from two.
      if ((b === undefined && (/^[ade]-[a-z0-9]{16}$/.test(key) || ('id' in l && 'id' in r))) || 'uid' in l)
        return ask(b, l, r, name, p);
      const prior = b ?? {};
      const result: RecordValue = Object.create(null);
      let fields = keys(prior, l, r);
      const links = numbering(prior);
      if (links && (numberedChange(prior, l, links) || numberedChange(prior, r, links))) {
        const graph = (a: RecordValue) =>
          Object.fromEntries(links.graph.filter((k) => Object.hasOwn(a, k)).map((k) => [k, a[k]]));
        const [a, x, y] = [prior, l, r].map(graph);
        Object.assign(
          result,
          same(x, y) || same(a, y)
            ? x
            : same(a, x)
              ? y
              : ask(a, x, y, name + ' · ' + links.label, pointer(p, links.at)),
        );
        fields = fields.filter((k) => !links.graph.includes(k));
      }
      for (const k of fields) {
        const a = read(prior, k),
          x = read(l, k),
          y = read(r, k);
        if(k==='source'&&prior.format==='fresnel-behavior-v1'&&l.format===prior.format&&r.format===prior.format&&typeof a==='string'&&typeof x==='string'&&typeof y==='string'){
          result[k]=mergeLines(a,x,y,(at,before,left,right)=>String(ask(before,left,right,name+' · Line '+(at+1),pointer(pointer(p,k),String(at+1)))));
          continue;
        }
        const value = visit(a, x, y, childLabel(name, k, x ?? y ?? a), pointer(p, k), k);
        if (value !== undefined) result[k] = value;
      }
      return result;
    }
    if (Array.isArray(b) && Array.isArray(l) && Array.isArray(r)) {
      const left = idMap(l, key),
        right = idMap(r, key),
        old = idMap(b, key);
      if (left && right && old) {
        const merged = new Map<string, Value>();
        for (const id of new Set([...old.keys(), ...left.keys(), ...right.keys()])) {
          const a = old.get(id),
            x = left.get(id),
            y = right.get(id);
          const v = visit(a, x, y, childLabel(name, id, x ?? y ?? a), pointer(p, id), id);
          if (v !== undefined) merged.set(id, v);
        }
        const common = (m: Map<string, Value>) =>
          [...m.keys()].filter((id) => left.has(id) && right.has(id) && old.has(id));
        const [a, x, y] = [old, left, right].map(common);
        const order =
          same(x, y) || same(a, y)
            ? x
            : same(a, x)
              ? y
              : (ask(a, x, y, name + ' · Order', pointer(p, 'order')) as string[]);
        // Insert each new item immediately following its closest retained predecessor.
        const next = new Map<string | null, string[]>(),
          placed = new Set(order);
        for (const source of [left, right]) {
          let prev: string | null = null;
          for (const id of source.keys())
            if (merged.has(id)) {
              if (!placed.has(id)) {
                const group = next.get(prev) ?? [];
                group.push(id);
                next.set(prev, group);
                placed.add(id);
              }
              prev = id;
            }
        }
        const stack = [...order].reverse(),
          out: Value[] = [];
        stack.push(...(next.get(null) ?? []).reverse());
        while (stack.length) {
          const id = stack.pop()!;
          out.push(merged.get(id));
          stack.push(...(next.get(id) ?? []).reverse());
        }
        return out;
      }
      const standing = loose.has(key) && gather(b, l, r);
      if (standing) return standing;
      // A sculpted hill or painted ground is thousands of numbers. Where both changed the same ones, that is one question.
      if (b.length > 4 && b.length === l.length && b.length === r.length && b.every((v) => typeof v === 'number')) {
        const both = b.flatMap((v, i) => (l[i] !== v && r[i] !== v && l[i] !== r[i] ? [i] : []));
        const out = b.map((v, i) => (l[i] === v ? r[i] : l[i]));
        if (!both.length) return out;
        const chosen = ask(b, l, r, name, p, 'Both changed ' + both.length + ' of the same values in ' + name + '. Whose should stay there?') as Value[];
        for (const i of both) out[i] = chosen[i];
        return out;
      }
      if (b.length === l.length && b.length === r.length && key !== 'rotation' && inPlace(b, l) && inPlace(b, r)) {
        return b.map((a, i) =>
          visit(
            a,
            l[i],
            r[i],
            name + ' · ' + (key === 'position' ? 'XYZ'[i] : itemName(key, i, a)),
            pointer(p, String(i)),
            String(i),
          ),
        );
      }
    }
    return ask(b, l, r, name, p);
  }
  return visit(base, ours, theirs, label, path, '');
}
