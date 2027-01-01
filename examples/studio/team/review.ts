import { wholeComponent } from '../../../src/experimental/components/types';
import { canonicalJson, hashText } from '../../../src/experimental/canonicalJson';
import { EntityResolver, readEntities, type EntitiesDocument } from '../../../src/experimental/components';
import {
  findProjectRefs,
  isBroken,
  resolveProjectRef,
  validateProjectManifest,
  entryOf,
  freePath,
  pathKey,
  compareEngineVersions,
  type ProjectManifest,
  type ProjectDocumentEntry,
  type ProjectAssetEntry,
} from '../../../src/experimental/projectManifest';
import { ProjectKinds, hudKind } from '../../../src/experimental/projectKinds';
import { sha256Hex } from '../../../src/experimental/worldAssets';
import type { ProjectContents } from '../../../src/experimental/projectStore';
import { libraryKind, type Catalog } from './catalog';
import { logicKind } from '../logic/graph';
import { behaviorKind, type BehaviorFile } from '../behavior/document';
import { motionKind } from '../motion/document';
import { modelSetupKind, type ModelSetup } from '../../../src/experimental/imports';
import { checkChapter, storyKind, type StoryFile } from '../mission/story';
import { missionKind, checkRoute, type MissionFile } from '../mission/document';
import type { Layout } from '../shell/document';
import { entityLayout } from '../shell/entityLayout';
import { studioTypes } from '../project/components';
import { gameKind } from '../game/book';
import { gameKinds } from '../project/gameKinds';
import type { EditorDoc } from '../../tethered/src/editor/doc.ts';
import { parseProjectRef } from '../../../src/experimental/projectManifest';
import { combine, differences, same, type Answers, type Question, type Change, type Side } from './fields';

export interface Snapshot {
  manifest: ProjectManifest;
  texts: Record<string, string>;
  /** Checksums of what each file was before, when the project came with them. */
  earlier?: Record<string, string[]>;
}
export async function snapshot(p: ProjectContents): Promise<Snapshot> {
  const texts: Record<string, string> = Object.create(null);
  const manifest = structuredClone(p.manifest);
  const ids = Object.keys(manifest.documents);
  for (let i = 0; i < ids.length; i += 32)
    await Promise.all(
      ids.slice(i, i + 32).map(async (id) => {
        texts[id] = await p.text(id);
      }),
    );
  return { manifest, texts, ...(p.earlier && { earlier: p.earlier }) };
}
/** Keep binaries out of the worker. Fetch only the chosen version, and check for a changed source. */
export function contents(result: Snapshot, sources: ProjectContents[]): ProjectContents {
  const { manifest, texts } = result;
  return {
    manifest,
    text: async (id) => {
      if (!Object.hasOwn(texts, id)) throw Error('Missing project document.');
      return texts[id];
    },
    asset: async (id) => {
      const asset = manifest.assets[id];
      const source = sources.find((p) => p.manifest.assets[id]?.hash === asset.hash);
      if (!source) throw Error('Cannot find the selected file for ' + asset.name + '.');
      const bytes = await source.asset(id);
      if (bytes.byteLength !== asset.bytes || (await sha256Hex(bytes)) !== asset.hash)
        throw Error(asset.name + ' changed. Open the review again.');
      return bytes;
    },
  };
}
function settings({ name, entry, dependencies, builds }: ProjectManifest) {
  return { name, entry, dependencies, builds };
}
function documents(...inputs: Snapshot[]) {
  return [...new Set(inputs.flatMap((p) => Object.keys(p.manifest.documents)))].sort();
}
type FileData = Omit<ProjectDocumentEntry, 'hash'> & { data: unknown };
function file(s: Snapshot, id: string): FileData | undefined {
  const item = s.manifest.documents[id];
  if (!item) return;
  const { hash, ...rest } = item;
  return { ...rest, data: JSON.parse(s.texts[id]) };
}
/** Missing fields on owned components mean the default. Missing overrides mean inheritance, so leave those sparse. */
function described(s: Snapshot, id: string) {
  const item = file(s, id);
  if (item?.kind === libraryKind.kind) {
    // The actual content changes are already listed under their file names.
    const { name, version } = item.data as { name: string; version: string };
    item.data = { name, version };
  }
  if (item?.kind === 'entities') {
    const doc = readEntities(item.data, studioTypes);
    for (const entity of Object.values(doc.entities)) {
      const groups =
        'components' in entity ? [entity.components] : Object.values(entity.changes).map((c) => c.added);
      for (const group of groups)
        if (group)
          for (const [name, value] of Object.entries(group)) {
            const type = studioTypes.get(name);
            if (type) group[name] = wholeComponent(type, value, name);
          }
    }
    item.data = doc;
  }
  return item;
}
// The store derives the size and the checksum suffix from the bytes. Deciding on a model decides both.
function metadata(entry?: ProjectAssetEntry) {
  if (!entry) return;
  const { bytes, ...meta } = entry;
  const suffix = '-' + entry.hash.slice(0, 12);
  const end = entry.path.lastIndexOf('.');
  if (end >= suffix.length && entry.path.slice(end - suffix.length, end) === suffix)
    meta.path = entry.path.slice(0, end - suffix.length) + ':hash' + entry.path.slice(end);
  return meta;
}
export function compare(a: Snapshot, b: Snapshot) {
  const list = differences(settings(a.manifest), settings(b.manifest), 'Project', '/project');
  for (const id of documents(a, b)) {
    const left = a.manifest.documents[id],
      right = b.manifest.documents[id];
    if (
      left &&
      right &&
      left.hash === right.hash &&
      left.name === right.name &&
      left.path === right.path &&
      left.kind === right.kind &&
      left.copyOf === right.copyOf
    )
      continue;
    differences(described(a, id), described(b, id), (right ?? left).name, '/documents/' + id, list);
  }
  for (const id of [...new Set([a, b].flatMap((d) => Object.keys(d.manifest.assets)))].sort()) {
    const left = a.manifest.assets[id],
      right = b.manifest.assets[id];
    differences(metadata(left), metadata(right), (right ?? left).name, '/assets/' + id, list);
  }
  return list;
}

const kinds = new ProjectKinds().with(...gameKinds, hudKind, motionKind, logicKind, behaviorKind, modelSetupKind, missionKind, storyKind, gameKind, libraryKind);
interface Problem {
  /** The document it is in, or null for the project itself. */
  doc: string | null;
  /** Stays the same while the document around it changes. */
  key: string;
  reason: string;
  text: string;
  /** The ID of what is missing. */
  target?: string;
}
/** Checks the code of the documents that were put together from two versions. */
type CodeCheck = (id: string, source: string) => void;
function problems(result: Snapshot, code?: CodeCheck): Problem[] {
  const m = result.manifest;
  const out: Problem[] = [];
  const entities = new Map<string, EntitiesDocument>();
  const set = new Set<string>();
  const problem = (doc: string | null, error: unknown, key?: string, target?: string) => {
    const reason = error instanceof Error ? error.message : String(error);
    const text = (doc ? m.documents[doc].name : 'Project') + ' · ' + reason;
    out.push({ doc, reason, text, key: doc + ' ' + (key ?? reason), target });
  };
  try {
    validateProjectManifest(m);
  } catch (e) {
    problem(null, e);
    return out;
  }
  const start = m.entry && resolveProjectRef(m, null, { ref: m.entry, at: 'entry' });
  if (start && isBroken(start)) problem(null, 'Choose an existing start.', start.ref, start.target);
  for (const [id, d] of Object.entries(m.documents)) {
    try {
      const data = JSON.parse(result.texts[id]);
      kinds.documents.get(d.kind)?.check(data);
      if (d.kind === behaviorKind.kind) code?.(id, (data as BehaviorFile).source);
      if (d.kind === modelSetupKind.kind) {
        const { source, file } = data as ModelSetup;
        if (set.has(source)) throw Error('Another setup already describes “' + file + '”. Keep one setup per model.');
        set.add(source);
      }
      for (const r of findProjectRefs(data)) {
        const link = resolveProjectRef(m, id, r);
        if (isBroken(link))
          problem(id, 'Repair ' + r.at + ' (' + (link.name || link.kind) + ').', r.ref, link.target);
      }
      if (d.kind === 'entities') entities.set(id, readEntities(data, studioTypes));
      if (d.kind === storyKind.kind) {
        const story = data as StoryFile;
        for (const c of story.chapters) {
          const key = parseProjectRef(c.mission)!.id;
          if (!result.texts[key]) continue;
          const mission = JSON.parse(result.texts[key]) as MissionFile;
          checkChapter(story,c,mission);
        }
      }
    } catch (e) {
      problem(id, e);
    }
  }
  const resolver = new EntityResolver((key) => entities.get(key), studioTypes);
  for (const [id,d] of Object.entries(m.documents)) {
    if(d.kind !== missionKind.kind)continue;
    try {
      const mission = JSON.parse(result.texts[id]) as MissionFile;
      const scene = parseProjectRef(mission.scene)!.id;
      if (!result.texts[scene]) continue;
      const layout=m.documents[scene]?.kind==='entities' ? entityLayout(resolver.resolve(scene)) : JSON.parse(result.texts[scene]) as Layout;
      checkRoute(mission.script.missions[0],layout);
    }catch(e){problem(id,e);}
  }
  for (const id of entities.keys()) {
    try {
      for (const issue of resolver.resolve(id).issues)
        // A missing prefab is already listed as a broken reference.
        if (issue.kind !== 'unknown-component' && issue.kind !== 'missing-prefab')
          problem(id, issue.kind.replaceAll('-', ' ') + ' at ' + issue.at);
    } catch (e) {
      problem(id, e);
    }
  }
  return out;
}
export const inspect = (result: Snapshot) => problems(result).map((p) => p.text);

export interface Review {
  result: Snapshot;
  changes: Change[];
  questions: Question[];
  /** What the result would break. It can't be applied while there is one. */
  issues: string[];
  /** Worth knowing before applying: a doubtful starting point, or something that was broken already. */
  notes: string[];
  /** What the incoming project has and the result does not, because this project deleted it. */
  left: Change[];
}
/** Problems neither version had, and a line for each that one of them brought along. */
export function judge(result: Snapshot, before: Snapshot[], code?: CodeCheck) {
  const known = new Set(before.flatMap((s) => problems(s, code)).map((p) => p.key));
  const all = problems(result, code);
  return {
    fresh: all.filter((p) => !known.has(p.key)),
    notes: all.filter((p) => known.has(p.key)).map((p) => 'Already broken before this: ' + p.text),
  };
}
const filesOf = (s: Snapshot) => [...Object.keys(s.manifest.documents), ...Object.keys(s.manifest.assets)];
/** Two versions of one project share its ID or at least some files. Anything else would come in twice or go out whole. */
function related(a: Snapshot, b: Snapshot) {
  const [x, y] = [filesOf(a), filesOf(b)];
  return a.manifest.id === b.manifest.id || !x.length || !y.length || x.some((id) => entryOf(b.manifest, id));
}
function doubts(base: Snapshot, ours: Snapshot, theirs: Snapshot) {
  if (!related(ours, theirs)) throw Error('These projects have no file in common. Choose two versions of the same project.');
  for (const [side, name] of [
    [ours, 'this project'],
    [theirs, 'the incoming project'],
  ] as const)
    if (!related(base, side))
      throw Error('The starting point has no file in common with ' + name + '. Choose the version that both were made from.');
  const notes: string[] = [];
  const equal = (a: Snapshot, b: Snapshot) => {
    const of = ({ manifest: m }: Snapshot) => ({ ...settings(m), documents: m.documents, assets: m.assets });
    return same(of(a), of(b));
  };
  if (equal(base, theirs) && !equal(ours, theirs))
    notes.push('The incoming project is the starting point itself, so it brings nothing. Check that you chose the right file.');
  // The starting point knows an older version of a file. Whoever has that one did not start from here.
  for (const [side, name] of [
    [ours, 'this project'],
    [theirs, 'the incoming project'],
  ] as const) {
    const older = Object.keys(base.earlier ?? {}).filter((id) => {
      const [a, b] = [entryOf(side.manifest, id), entryOf(base.manifest, id)];
      return a && b && a.hash !== b.hash && base.earlier![id].includes(a.hash) && !side.earlier?.[id]?.includes(b.hash);
    });
    if (older.length)
      notes.push(
        'The starting point is newer than ' + name + ': ' +
          older.slice(0, 3).map((id) => entryOf(side.manifest, id)!.name).join(', ') +
          (older.length > 3 ? ' and ' + (older.length - 3) + ' more' : '') +
          '. Unless those were taken back on purpose, choose the version that both were made from.',
      );
  }
  return notes;
}
const versionOf = (s: Snapshot, id: string) => {
  const { name, version, members } = JSON.parse(s.texts[id]) as Catalog;
  return { name, version, members };
};
/** Two versions of one library are chosen between as a whole: its files belong together. Files edited here are merged. */
function libraries(base: Snapshot, ours: Snapshot, theirs: Snapshot, answers: Answers, questions: Question[]) {
  const follow = new Map<string, Side>();
  for (const [id, l] of Object.entries(ours.manifest.documents)) {
    const r = theirs.manifest.documents[id],
      b = base.manifest.documents[id];
    if (l.kind !== libraryKind.kind || r?.kind !== l.kind || l.hash === r.hash || l.hash === b?.hash || r.hash === b?.hash)
      continue;
    const [x, y] = [versionOf(ours, id), versionOf(theirs, id)],
      path = '/documents/' + id,
      choice = answers[path];
    questions.push({
      path,
      label: x.name,
      message: 'Which version of the library ' + x.name + ' should stay?',
      ancestor: b && versionOf(base, id).version,
      before: x.version,
      after: y.version,
      choice,
    });
    follow.set(id, choice ?? 'ours');
    for (const member of new Set([...Object.keys(x.members), ...Object.keys(y.members)]))
      if (
        entryOf(ours.manifest, member)?.hash === x.members[member] &&
        entryOf(theirs.manifest, member)?.hash === y.members[member]
      )
        follow.set(member, choice ?? 'ours');
  }
  return follow;
}
function put(result: Snapshot, id: string, from: Snapshot) {
  const { documents, assets } = result.manifest;
  delete documents[id];
  delete assets[id];
  delete result.texts[id];
  if (from.manifest.assets[id]) assets[id] = { ...from.manifest.assets[id] };
  else if (from.manifest.documents[id]) {
    documents[id] = { ...from.manifest.documents[id] };
    result.texts[id] = from.texts[id];
  }
}
/** Two people may give different files the same name. The one that is here keeps its place in the folder. */
function separate(result: Snapshot, ours: Snapshot) {
  const m = result.manifest,
    taken = new Set<string>();
  const entries = [...Object.entries(m.documents), ...Object.entries(m.assets)];
  const stays = ([id, e]: (typeof entries)[number]) => entryOf(ours.manifest, id)?.path === e.path;
  for (const [id, e] of [...entries.filter(stays), ...entries.filter((x) => !stays(x))]) {
    if (taken.has(pathKey(e.path))) {
      const slash = e.path.lastIndexOf('/'),
        dot = e.path.indexOf('.', slash + 2);
      e.path = freePath(m, e.path.slice(0, Math.max(0, slash)), e.path.slice(slash + 1, dot), e.path.slice(dot + 1), id);
    }
    taken.add(pathKey(e.path));
  }
}
/**
 * Ask about what each version had right by itself and the two together do not: something in use that the other one
 * deleted, and a document whose parts no longer fit. `path` names the question about a file.
 */
export function settle(
  result: Snapshot,
  sides: Record<Side, Snapshot>,
  answers: Answers,
  questions: Question[],
  path: (id: string) => string,
  gone: Record<Side, string>,
  code?: CodeCheck,
) {
  const { ours, theirs } = sides;
  const asked = new Set(questions.map((q) => q.path));
  /** There are two versions to choose from, and nobody has yet. */
  const differs = (id: string) => {
    const [l, r] = [file(ours, id), file(theirs, id)];
    return !!l && !!r && !same(l, r) && !asked.has(path(id));
  };
  for (;;) {
    separate(result, ours);
    noteMissing(result, [ours, theirs]);
    const { fresh, notes } = judge(result, [ours, theirs], code);
    const before = asked.size;
    for (const p of fresh) {
      let id = p.target ?? p.doc;
      if (!id) continue;
      if (!p.target && !differs(id)) id = uses(result, id).find(differs) ?? null;
      if (!id || asked.has(path(id))) continue;
      const has = (['ours', 'theirs'] as const).filter((side) => entryOf(sides[side].manifest, id));
      const lost = !!p.target && !entryOf(result.manifest, id) && has.length > 0;
      const [l, r] = [file(ours, id), file(theirs, id)];
      if (!lost && p.target) continue;
      const name = entryOf(sides[has[0]].manifest, id)!.name,
        user = p.doc ? result.manifest.documents[p.doc].name : 'The project';
      const choice = Object.hasOwn(answers, path(id)) ? answers[path(id)] : undefined;
      questions.push({
        path: path(id),
        label: name,
        message: lost
          ? user + ' uses ' + name + ', which ' + gone[has[0] === 'ours' ? 'theirs' : 'ours'] + '. Keep it or leave it out?'
          : id === p.doc
            ? 'The two versions of ' + name + ' do not fit together: ' + p.reason.replace(/\.$/, '') + '. Which should stay whole?'
            : user + ' does not work with the merged ' + name + ': ' + p.reason.replace(/\.$/, '') + '. Which version of ' + name + ' should stay whole?',
        ancestor: undefined,
        before: l ?? ours.manifest.assets[id],
        after: r ?? theirs.manifest.assets[id],
        choice,
      });
      asked.add(path(id));
      // Until it is answered nothing is taken away.
      put(result, id, sides[choice ?? (lost ? has[0] : 'ours')]);
    }
    if (asked.size > before) continue;
    const open = new Set(questions.filter((q) => !q.choice).map((q) => q.path));
    // Left out by an answer, and still needed. Only another answer helps.
    const explain = (p: Problem) => {
      const name = p.target && asked.has(path(p.target)) && (entryOf(ours.manifest, p.target) ?? entryOf(theirs.manifest, p.target))?.name;
      return p.text + (name && !entryOf(result.manifest, p.target!) ? ' One of your answers left out ' + name + '.' : '');
    };
    return {
      notes,
      issues: [...new Set(fresh.filter((p) => !open.has(path(p.target ?? p.doc ?? ''))).map(explain))],
    };
  }
}
/** The documents one works with, nearest first: its prefabs and theirs, or a mission's scene. */
function uses(s: Snapshot, id: string) {
  const all = new Set([id]);
  for (const key of all)
    for (const { ref } of findProjectRefs(JSON.parse(s.texts[key]))) {
      const r = parseProjectRef(ref)!;
      if (!r.dependency && s.manifest.documents[r.id]) all.add(r.id);
    }
  all.delete(id);
  return [...all];
}
/** What is still referred to and gone, by the last name anybody knew. */
function noteMissing(result: Snapshot, inputs: Snapshot[]) {
  const m = result.manifest,
    before = m.missing;
  m.missing = {};
  const refs = Object.values(result.texts).flatMap((text) => findProjectRefs(JSON.parse(text)).map((r) => r.ref));
  for (const ref of m.entry ? [m.entry, ...refs] : refs) {
    const r = parseProjectRef(ref)!;
    if (r.dependency || entryOf(m, r.id)) continue;
    const last =
      inputs.map((s) => entryOf(s.manifest, r.id)).find(Boolean) ??
      [before, ...inputs.map((s) => s.manifest.missing)].map((x) => x[r.id]).find(Boolean);
    m.missing[r.id] = { kind: last?.kind ?? r.kind, name: last?.name ?? '' };
  }
}
/** Whole things the incoming project has and the result does not. Answered questions are not repeated. */
function leftOut(theirs: Snapshot, result: Snapshot, questions: Question[], settled: Set<string>) {
  const out: Change[] = [];
  for (const id of filesOf(theirs)) {
    if (settled.has(id)) continue;
    const e = entryOf(theirs.manifest, id)!,
      now = result.manifest.documents[id];
    const where = theirs.manifest.assets[id] ? '/assets/' : '/documents/';
    if (!entryOf(result.manifest, id)) out.push({ path: where + id, label: e.name, message: '', before: e, after: undefined });
    else if (now && now.hash !== e.hash)
      for (const c of differences(described(theirs, id), described(result, id), e.name, where + id))
        if (c.after === undefined && typeof c.before === 'object' && c.before) out.push(c);
  }
  return out
    .filter((c) => !questions.some((q) => c.path === q.path || c.path.startsWith(q.path + '/')))
    .map((c) => ({ ...c, message: 'Left out ' + c.label }))
    .sort((a, b) => (a.message < b.message ? -1 : 1));
}
/**
 * An unfinished arena numbers what is in it, and two people who both went on from one version give the same numbers to
 * different things. The incoming ones that collide move on to free numbers, with what refers to them.
 */
function renumber(base: EditorDoc, ours: EditorDoc, theirs: EditorDoc) {
  const lists = ['boxes', 'spawns', 'pickups', 'pads', 'lamps', 'stages', 'gates'] as const;
  const moved = new Map<number, number>();
  let free = Math.max(ours.nextUid, theirs.nextUid);
  // A gate that reads the same on both sides is another one when the stage it opens at is.
  const refers = (v: { stages?: number[]; box?: number; opens?: number }) =>
    [...(v.stages ?? []), v.box, v.opens].some((uid) => uid !== undefined && moved.has(uid));
  for (let before = -1; before !== moved.size; ) {
    before = moved.size;
    for (const key of lists) {
      const here = new Map((ours[key] ?? []).map((v) => [v.uid, v]));
      for (const v of theirs[key] ?? [])
        if (v.uid >= base.nextUid && !moved.has(v.uid) && here.has(v.uid) && (!same(here.get(v.uid), v) || refers(v as object)))
          moved.set(v.uid, free++);
    }
  }
  if (!moved.size) return;
  const now = (uid: number) => moved.get(uid) ?? uid;
  for (const key of lists) for (const v of theirs[key] ?? []) v.uid = now(v.uid);
  for (const v of [...theirs.boxes, ...theirs.spawns]) if (v.stages) v.stages = v.stages.map(now);
  for (const v of theirs.stages ?? []) v.box = now(v.box);
  for (const v of theirs.gates ?? []) v.opens = now(v.opens);
  theirs.nextUid = free;
}
/** Two people can each be the first to set up the same model. A model has one setup, so one of the two stays. */
function oneSetup(result: Snapshot, sides: Record<Side, Snapshot>, answers: Answers, questions: Question[]) {
  const settled = new Set<string>();
  const { manifest: m, texts } = result;
  const first = new Map<string, string>();
  const drop = (id: string) => {
    settled.add(id);
    delete m.documents[id];
    delete texts[id];
  };
  const all = Object.entries(m.documents).filter(([, d]) => d.kind === modelSetupKind.kind);
  const mine = ([id]: (typeof all)[number]) => !!sides.ours.manifest.documents[id];
  for (const [id] of [...all.filter(mine), ...all.filter((x) => !mine(x))]) {
    const { source, file } = JSON.parse(texts[id]) as ModelSetup;
    const other = first.get(source);
    // Twice in one version already: that is no question about two versions, and is reported as what it is.
    if (!other || sides.ours.manifest.documents[id] || sides.theirs.manifest.documents[other]) {
      if (!other) first.set(source, id);
      continue;
    }
    const before: unknown = JSON.parse(texts[other]),
      after: unknown = JSON.parse(texts[id]);
    if (same(before, after)) {
      drop(id);
      continue;
    }
    const path = '/documents/' + other,
      choice = Object.hasOwn(answers, path) ? answers[path] : undefined;
    questions.push({
      path,
      label: m.documents[other].name,
      message: 'Both versions set up the model ' + file + '. Which setup should stay?',
      ancestor: undefined,
      before,
      after,
      choice,
    });
    drop(choice === 'theirs' ? other : id);
    if (choice === 'theirs') first.set(source, id);
  }
  return settled;
}
/** Two edits that each work alone may not work together, such as the same new name in two places. */
async function mergedCode(result: Snapshot, sides: Snapshot[]): Promise<CodeCheck | undefined> {
  const merged = new Set(
    Object.entries(result.manifest.documents)
      .filter(([id, d]) => d.kind === behaviorKind.kind && !sides.some((s) => s.manifest.documents[id]?.hash === d.hash))
      .map(([id]) => id),
  );
  if (!merged.size) return;
  const { compile } = await import('../behavior/compiler');
  return (id, source) => void (merged.has(id) && compile(source));
}
export async function merge(
  base: Snapshot,
  ours: Snapshot,
  theirs: Snapshot,
  answers: Answers = {},
): Promise<Review> {
  const doubtful = doubts(base, ours, theirs);
  const questions: Question[] = [];
  const m = structuredClone(ours.manifest);
  const result: Snapshot = { manifest: m, texts: Object.create(null) };
  const inputs = [base, ours, theirs];
  const sides = { ours, theirs };
  const follow = libraries(base, ours, theirs, answers, questions);
  const join = (b: unknown, l: unknown, r: unknown, label: string, path: string) =>
    combine(b, l, r, label, path, answers, questions);
  Object.assign(m, join(settings(base.manifest), settings(m), settings(theirs.manifest), 'Project', '/project'));
  if (compareEngineVersions(m.engine.min, theirs.manifest.engine.min)! < 0)
    m.engine.min = theirs.manifest.engine.min;
  // A renamed file is renamed on disk as well. That is one decision.
  const together = <T extends { name: string; path: string }>(rows: (T | undefined)[], path: string) => {
    const [b, l, r] = rows;
    if (b && l && r && l.name !== r.name && l.name !== b.name && r.name !== b.name)
      b.path = l.path = r.path = (answers[path + '/name'] === 'theirs' ? r : l).path;
    return rows;
  };
  for (const id of documents(...inputs)) {
    if (follow.has(id)) {
      put(result, id, sides[follow.get(id)!]);
      continue;
    }
    const path = '/documents/' + id;
    const [b, l, r] = together(inputs.map((p) => file(p, id)), path);
    if (b && l && r && [b, l, r].every((x) => x.kind === 'tether-session'))
      renumber(b.data as EditorDoc, l.data as EditorDoc, r.data as EditorDoc);
    const next = join(b, l, r, (l ?? r ?? b)!.name, path) as FileData | undefined;
    if (!next) {
      delete m.documents[id];
      continue;
    }
    const { data, ...meta } = next;
    const text = canonicalJson(data);
    result.texts[id] = text;
    m.documents[id] = { ...meta, hash: await hashText(text) };
  }
  const ids = new Set(inputs.flatMap((p) => Object.keys(p.manifest.assets)));
  for (const id of [...ids].sort()) {
    if (follow.has(id)) {
      put(result, id, sides[follow.get(id)!]);
      continue;
    }
    const path = '/assets/' + id;
    const [b, l, r] = together(inputs.map((p) => metadata(p.manifest.assets[id])), path);
    const asset = join(b, l, r, (l ?? r ?? b)!.name, path) as ProjectAssetEntry | undefined;
    if (!asset) {
      delete m.assets[id];
      continue;
    }
    const from = inputs.map((p) => p.manifest.assets[id]).find((x) => x?.hash === asset.hash)!;
    m.assets[id] = {
      ...asset,
      path: asset.path.replace(':hash', '-' + asset.hash.slice(0, 12)),
      bytes: from.bytes,
    };
  }
  const settled = oneSetup(result, sides, answers, questions);
  const { issues, notes } = settle(
    result,
    sides,
    answers,
    questions,
    (id) => (inputs.some((p) => p.manifest.assets[id]) ? '/assets/' : '/documents/') + id,
    { ours: 'this project deleted', theirs: 'the incoming project deleted' },
    await mergedCode(result, [ours, theirs]),
  );
  return {
    result,
    changes: compare(ours, result),
    questions,
    issues,
    notes: [...doubtful, ...notes],
    left: leftOut(theirs, result, questions, settled),
  };
}
