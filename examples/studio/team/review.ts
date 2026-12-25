import { wholeComponent } from '../../../src/experimental/components/types';
import { canonicalJson, hashText } from '../../../src/experimental/canonicalJson';
import { EntityResolver, readEntities, type EntitiesDocument } from '../../../src/experimental/components';
import {
  findProjectRefs,
  isBroken,
  resolveProjectRef,
  validateProjectManifest,
  compareEngineVersions,
  type ProjectManifest,
  type ProjectDocumentEntry,
  type ProjectAssetEntry,
} from '../../../src/experimental/projectManifest';
import { ProjectKinds, hudKind } from '../../../src/experimental/projectKinds';
import { sha256Hex } from '../../../src/experimental/worldAssets';
import type { ProjectContents } from '../../../src/experimental/projectStore';
import { motionKind } from '../motion/document';
import { modelSetupKind } from '../../../src/experimental/imports';
import { libraryKind } from './catalog';
import { missionKind, checkRoute, type MissionFile } from '../mission/document';
import type { SceneDocument } from '../../../src/experimental/scene';
import { studioTypes } from '../project/components';
import { parseProjectRef } from '../../../src/experimental/projectManifest';
import { combine, differences, type Answers, type Question, type Change } from './fields';

export interface Snapshot {
  manifest: ProjectManifest;
  texts: Record<string, string>;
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
  return { manifest, texts };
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

const kinds = new ProjectKinds().with(hudKind, motionKind, modelSetupKind, missionKind, libraryKind);
export function inspect(result: Snapshot) {
  const m = result.manifest;
  const issues: string[] = [];
  const entities = new Map<string, EntitiesDocument>();
  const problem = (name: string, error: unknown) =>
    issues.push(name + ' · ' + (error instanceof Error ? error.message : String(error)));
  try {
    validateProjectManifest(m);
  } catch (e) {
    problem('Project', e);
    return issues;
  }
  if (m.entry && isBroken(resolveProjectRef(m, null, { ref: m.entry, at: 'entry' })))
    problem('Project', 'Choose an existing start.');
  for (const [id, d] of Object.entries(m.documents)) {
    try {
      const data = JSON.parse(result.texts[id]);
      kinds.documents.get(d.kind)?.check(data);
      for (const r of findProjectRefs(data)) {
        const link = resolveProjectRef(m, id, r);
        if (isBroken(link)) problem(d.name, 'Repair ' + r.at + ' (' + (link.name || link.kind) + ').');
      }
      if (d.kind === 'entities') entities.set(id, readEntities(data, studioTypes));
      if (d.kind === missionKind.kind) {
        const mission = data as MissionFile;
        const scene = parseProjectRef(mission.scene)!.id;
        if (m.documents[scene]?.kind === 'scene')
          checkRoute(mission.script.missions[0], JSON.parse(result.texts[scene]) as SceneDocument);
      }
    } catch (e) {
      problem(d.name, e);
    }
  }
  for (const id of entities.keys()) {
    const resolved = new EntityResolver((key) => entities.get(key), studioTypes).resolve(id);
    for (const issue of resolved.issues)
      if (issue.kind !== 'unknown-component')
        problem(m.documents[id].name, issue.kind.replaceAll('-', ' ') + ' at ' + issue.at);
  }
  return issues;
}

export interface Review {
  result: Snapshot;
  changes: Change[];
  questions: Question[];
  issues: string[];
}
export async function merge(
  base: Snapshot,
  ours: Snapshot,
  theirs: Snapshot,
  answers: Answers = {},
): Promise<Review> {
  const questions: Question[] = [];
  const m = structuredClone(ours.manifest);
  const result: Snapshot = { manifest: m, texts: Object.create(null) };
  const inputs = [base, ours, theirs];
  const join = (b: unknown, l: unknown, r: unknown, label: string, path: string) =>
    combine(b, l, r, label, path, answers, questions);
  Object.assign(m, join(settings(base.manifest), settings(m), settings(theirs.manifest), 'Project', '/project'));
  if (compareEngineVersions(m.engine.min, theirs.manifest.engine.min)! < 0)
    m.engine.min = theirs.manifest.engine.min;
  for (const id of documents(...inputs)) {
    const [b, l, r] = inputs.map((p) => file(p, id));
    const next = join(b, l, r, (l ?? r ?? b)!.name, '/documents/' + id) as FileData | undefined;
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
    const [b, l, r] = inputs.map((p) => metadata(p.manifest.assets[id]));
    const asset = join(b, l, r, (l ?? r ?? b)!.name, '/assets/' + id) as ProjectAssetEntry | undefined;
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
  m.missing = { ...ours.manifest.missing, ...theirs.manifest.missing };
  for (const id of Object.keys(m.missing)) if (m.assets[id] || m.documents[id]) delete m.missing[id];
  return { result, changes: compare(ours, result), questions, issues: inspect(result) };
}
