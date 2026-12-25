import { canonicalJson, hashText } from '../../../src/experimental/canonicalJson';
import {
  findProjectRefs,
  parseProjectRef,
  entryOf,
  compareEngineVersions,
  type ProjectManifest,
} from '../../../src/experimental/projectManifest';
import { libraryKind, checkCatalog, type Catalog } from './catalog';
import { compare, inspect, settle, type Review, type Snapshot } from './review';
import type { Answers, Question } from './fields';

export const shareable = ['prefab', 'entities', 'hud', 'music'];
const receipt = (source: string) => 'd-' + source.slice(2);
export function catalogs(s: Snapshot) {
  return Object.entries(s.manifest.documents)
    .filter(([, d]) => d.kind === libraryKind.kind)
    .map(([id]) => {
      const data = JSON.parse(s.texts[id]);
      checkCatalog(data);
      if (receipt(data.source) !== id || Object.hasOwn(data.members, id)) throw Error('Invalid library identity.');
      return data;
    });
}
function omit(s: Snapshot, id: string) {
  delete s.manifest.documents[id];
  delete s.manifest.assets[id];
  delete s.texts[id];
}
/** Make a normal project archive containing just the selected trees and an optional catalog. */
export async function packLibrary(s: Snapshot, roots: string[], version: string): Promise<Snapshot> {
  const from = s.manifest;
  const manifest: ProjectManifest = {
    ...structuredClone(from),
    missing: {},
    entry: null,
    documents: {},
    assets: {},
  };
  const texts: Record<string, string> = Object.create(null);
  const data: Catalog = { format: 1, name: from.name, source: from.id, version, members: {} };
  const pending = new Set(roots);
  for (const key of pending) {
    if (!shareable.includes(from.documents[key]?.kind)) throw Error('Choose components, prefabs, scores or HUDs.');
  }
  for (const key of pending) {
    const d = from.documents[key],
      a = from.assets[key];
    if (!d && !a) throw Error('Repair missing library files before packaging.');
    if (d?.kind === libraryKind.kind) throw Error('A library cannot include another catalog.');
    if (a) manifest.assets[key] = a;
    else {
      manifest.documents[key] = d;
      texts[key] = s.texts[key];
      for (const { ref } of findProjectRefs(JSON.parse(texts[key]))) {
        const target = parseProjectRef(ref)!;
        if (!target.dependency) pending.add(target.id);
      }
    }
    data.members[key] = (d ?? a).hash;
  }
  checkCatalog(data);
  const key = receipt(from.id);
  if (entryOf(manifest, key)) throw Error('The catalog ID is already in use.');
  texts[key] = canonicalJson(data);
  manifest.documents[key] = {
    kind: libraryKind.kind,
    name: data.name,
    path: 'Libraries/' + key + '.library.json',
    hash: await hashText(texts[key]),
  };
  const out = { manifest, texts };
  const issues = inspect(out);
  if (issues.length) throw Error(issues.join(' '));
  return out;
}
/** The version of a library in another project's hands. Files edited there, and files it dropped that are in use, are asked about. */
export function updateLibrary(current: Snapshot, pack: Snapshot, answers: Answers = {}): Review {
  const all = catalogs(pack);
  if (all.length !== 1 || all[0].source !== pack.manifest.id)
    throw Error('Choose a library exported from Teamwork.');
  const next = all[0],
    source = pack.manifest,
    key = receipt(next.source);
  if (next.source === current.manifest.id) throw Error('Install this library in a different project.');
  const known = catalogs(current);
  const prev = known.find((c) => c.source === next.source);
  if (prev?.version === next.version && canonicalJson(prev) !== canonicalJson(next))
    throw Error('Change the version before sharing a different library.');
  const result = structuredClone(current),
    m = result.manifest;
  const questions: Question[] = [];
  const keep = (id: string) => entryOf(m, id);
  if (!prev && keep(key)) throw Error('That library ID is already used.');
  if (
    Object.keys(next.members).length + 1 !==
    Object.keys(source.documents).length + Object.keys(source.assets).length
  )
    throw Error('Unexpected files in the library.');
  for (const id of new Set([...Object.keys(prev?.members ?? {}), ...Object.keys(next.members)])) {
    const incoming = entryOf(source, id),
      local = keep(id),
      original = prev?.members[id];
    if (next.members[id] !== incoming?.hash) throw Error('The library changed after export. Export it again.');
    if (known.some((c) => c !== prev && Object.hasOwn(c.members, id)))
      throw Error((local?.name ?? incoming!.name) + ' already belongs to another library in this project.');
    if (local?.hash !== original && local?.hash !== incoming?.hash) {
      if (original === incoming?.hash) continue;
      const path = '/library/' + id,
        choice = Object.hasOwn(answers, path) ? answers[path] : undefined;
      const label = local?.name ?? incoming?.name ?? id;
      questions.push({
        path,
        choice,
        label,
        ancestor: undefined,
        message: !local
          ? label + ' was deleted here and changed in the library. Leave it out or take the shared file?'
          : !incoming
            ? label + ' was changed here and is no longer in the library. Keep it or delete it?'
            : 'Keep local changes to ' + label + ' or use the shared file?',
        before: current.texts[id] ? JSON.parse(current.texts[id]) : local,
        after: pack.texts[id] ? JSON.parse(pack.texts[id]) : incoming,
      });
      if (choice !== 'theirs') continue;
    }
    omit(result, id);
    if (!incoming) continue;
    // A file moved to another folder here stays there. Its own name follows the library.
    const path = local?.path ?? 'Libraries/' + next.source + '/' + incoming.path;
    if (source.documents[id]) {
      m.documents[id] = { ...source.documents[id], path };
      result.texts[id] = pack.texts[id];
    } else m.assets[id] = { ...source.assets[id], path };
  }
  m.documents[key] = source.documents[key];
  result.texts[key] = pack.texts[key];
  for (const [name, version] of Object.entries(source.dependencies)) {
    const value = m.dependencies[name];
    if (!value || compareEngineVersions(value, version)! < 0) m.dependencies[name] = version;
  }
  if (compareEngineVersions(m.engine.min, source.engine.min)! < 0) m.engine.min = source.engine.min;
  const { issues, notes } = settle(result, { ours: current, theirs: pack }, answers, questions, (id) => '/library/' + id, {
    ours: 'this project deleted',
    theirs: 'the library no longer has',
  });
  if (prev && compareEngineVersions(next.version, prev.version)! < 0)
    notes.unshift('This is an older version than the one here: ' + next.version + ' instead of ' + prev.version + '.');
  return { result, questions, changes: compare(current, result), issues, notes, left: [] };
}
