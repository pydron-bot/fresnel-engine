/**
 * Reading a project from files, wherever those are. An archive is read strictly: it was written by Fresnel, so anything
 * that doesn't add up is damage or worse, and all of it is refused. A folder is read with patience: people edit, move
 * and merge files in it with other tools, and what changed is taken over and reported.
 */
import { canonicalJson, hashText } from './canonicalJson';
import { ProjectKinds } from './projectKinds';
import {
  findProjectRefs,
  freePath,
  parseProjectRef,
  pathKey,
  pathProblem,
  PROJECT_FILE,
  PROJECT_LIMITS,
  ProjectError,
  readProjectManifest,
  type ProjectAssetEntry,
  type ProjectDocumentEntry,
  type ProjectManifest,
} from './projectManifest';
import { decodeDocument, isScriptFile, isStrayScript, SCRIPT_FOLDER } from './projectScript';
import type { ProjectContents } from './projectStore';
import { sha256Hex } from './worldAssets';

export interface ProjectFiles {
  /** Paths from the project's folder. Hidden files are left out. */
  paths: string[];
  /** Read one, refusing more than `limit` bytes. */
  bytes(path: string, limit: number): Promise<ArrayBuffer>;
}
const bad = (message: string) => new ProjectError(message);
const utf8 = (bytes: ArrayBuffer, path: string, ignoreBOM = false) => {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM }).decode(bytes);
  } catch {
    throw bad(`“${path}” is damaged: it is not text.`);
  }
};
const listed = (names: string[]) => names.slice(0, 3).join(', ') + (names.length > 3 ? ` and ${names.length - 3} more` : '');

export async function readProjectFiles(files: ProjectFiles, options: { strict: boolean; kinds?: ProjectKinds }): Promise<ProjectContents> {
  const { strict, kinds = new ProjectKinds() } = options;
  const manifestText = utf8(await files.bytes(PROJECT_FILE, PROJECT_LIMITS.manifestBytes), PROJECT_FILE);
  const manifest = readProjectManifest(manifestText);
  const notes: string[] = [];
  const at = new Map(files.paths.map((p) => [pathKey(p), p]));
  at.delete(pathKey(PROJECT_FILE));
  const entries: [string, ProjectDocumentEntry | ProjectAssetEntry][] = [...Object.entries(manifest.documents), ...Object.entries(manifest.assets)];
  const used = new Map<string, string>();
  for (const [id, e] of entries) {
    const path = at.get(pathKey(e.path));
    if (path !== undefined) {
      used.set(id, path);
      at.delete(pathKey(e.path));
    } else if (strict) throw bad(`“${e.name}” is listed in the project, but its file “${e.path}” is not there. Export the project again.`);
  }
  // Moved with another tool: the only unlisted file of the same name is the one.
  const moved: string[] = [],
    lost: string[] = [];
  for (const [id, e] of entries) {
    if (used.has(id)) continue;
    const name = pathKey(e.path.slice(e.path.lastIndexOf('/') + 1));
    const candidates = [...at.values()].filter((p) => pathKey(p.slice(p.lastIndexOf('/') + 1)) === name && !pathProblem(p));
    if (candidates.length === 1) {
      e.path = candidates[0];
      used.set(id, candidates[0]);
      at.delete(pathKey(candidates[0]));
      moved.push(e.name);
    } else {
      delete manifest.documents[id];
      delete manifest.assets[id];
      manifest.missing[id] = { kind: e.kind, name: e.name };
      lost.push(e.name);
    }
  }
  // Code goes nowhere else, where another tool might run it.
  const strays: string[] = [];
  let held: ProjectManifest | undefined;
  for (const [id, d] of Object.entries(manifest.documents)) {
    if (!isStrayScript(d)) continue;
    if (strict) throw bad(`The file was refused: “${d.path.slice(0, 80)}” in it is a script outside the folder “${SCRIPT_FOLDER}”.`);
    held ??= structuredClone(manifest);
    d.path = freePath(manifest, SCRIPT_FOLDER, d.path.slice(d.path.lastIndexOf('/') + 1).replace(/\.ts$/i, ''), 'ts', id);
    strays.push(d.name);
  }
  if (strays.length) notes.push(`Scripts stay in the folder “${SCRIPT_FOLDER}”, so these go there: ${listed(strays)}.`);
  if (moved.length) notes.push(`Moved outside Studio: ${listed(moved)}.`);
  if (lost.length) notes.push(`No longer in the folder: ${listed(lost)}.`);
  if (at.size) notes.push(`Not part of the project, so left alone: ${listed([...at.values()])}.`);

  const texts = new Map<string, string>();
  const edited: string[] = [];
  let total = manifestText.length;
  const count = (bytes: number) => {
    total += bytes;
    if (total > PROJECT_LIMITS.totalBytes) throw bad('The project unpacks to more than 1 GB, the most one can be.');
  };
  for (const [id, d] of Object.entries(manifest.documents)) {
    const bytes = await files.bytes(used.get(id)!, PROJECT_LIMITS.documentBytes);
    count(bytes.byteLength);
    let data: unknown;
    try {
      data = decodeDocument(d, utf8(bytes, d.path, isScriptFile(d)));
    } catch (e) {
      throw e instanceof ProjectError ? e : bad(`“${d.path}” is damaged: it is not valid JSON.`);
    }
    let text: string;
    try {
      if (typeof data !== 'object' || data === null) throw Error('It holds no record.');
      kinds.documents.get(d.kind)?.check(data);
      text = canonicalJson(data);
    } catch (e) {
      throw bad(`“${d.name}” (${d.path}) can’t be read: ${(e as Error).message}`);
    }
    const hash = await hashText(text);
    if (hash !== d.hash) {
      edited.push(d.name);
      d.hash = hash;
    }
    texts.set(id, text);
    for (const { ref, at: where } of findProjectRefs(data)) {
      const r = parseProjectRef(ref)!;
      if (r.dependency || Object.hasOwn(manifest.documents, r.id) || Object.hasOwn(manifest.assets, r.id) || Object.hasOwn(manifest.missing, r.id)) continue;
      if (strict) throw bad(`“${d.name}” refers to a ${kinds.label(r.kind)} the project knows nothing of (${r.id}, at ${where}). The file is damaged or incomplete.`);
      manifest.missing[r.id] = { kind: r.kind, name: '' };
    }
  }
  const start = manifest.entry && parseProjectRef(manifest.entry)!;
  if (start && !start.dependency && !Object.hasOwn(manifest.documents, start.id) && !Object.hasOwn(manifest.missing, start.id)) {
    if (strict) throw bad('The project starts with something it does not have. The file is damaged or incomplete.');
    manifest.missing[start.id] = { kind: start.kind, name: '' };
  }
  for (const [id, a] of Object.entries(manifest.assets)) {
    const bytes = await files.bytes(used.get(id)!, PROJECT_LIMITS.assetBytes);
    count(bytes.byteLength);
    const hash = await sha256Hex(bytes);
    if (hash !== a.hash || bytes.byteLength !== a.bytes) {
      if (strict) throw bad(`“${a.name}” (${a.path}) is damaged: its checksum does not match.`);
      edited.push(a.name);
      a.hash = hash;
      a.bytes = bytes.byteLength;
    }
    try {
      kinds.assets.get(a.kind)?.check?.(bytes);
    } catch (e) {
      throw bad(`“${a.name}” (${a.path}) can’t be used: ${(e as Error).message}`);
    }
  }
  for (const section of ['documents', 'assets'] as const)
    for (const [id, e] of Object.entries(held?.[section] ?? {})) Object.assign(e, { ...manifest[section][id], path: e.path });
  if (edited.length) notes.push(`Changed outside Studio: ${listed(edited)}.`);
  return {
    manifest,
    ...(held && { held }),
    notes,
    text: async (id) => texts.get(id) ?? Promise.reject(bad('That document is not in the project.')),
    asset: (id) => files.bytes(used.get(id)!, PROJECT_LIMITS.assetBytes),
  };
}
