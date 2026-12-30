/**
 * A whole project as one file: an ordinary ZIP that holds the project's folder, so it can also be opened by hand.
 * Written the same way every time: the same project gives the same bytes. Read with suspicion, before anything is kept.
 */
import { readDirectory, unpack, type Entry } from './zipReader';
import { writeZip } from './zipWriter';
import { readProjectFiles } from './projectFiles';
import type { ProjectKinds } from './projectKinds';
import { fileNameFor, pathKey, pathProblem, PROJECT_CACHE_FOLDER, PROJECT_FILE, PROJECT_FOLDERS, PROJECT_LIMITS, ProjectError, writeProjectManifest } from './projectManifest';
import { documentText } from './projectScript';
import type { ProjectContents } from './projectStore';

export const PROJECT_ARCHIVE_EXTENSION = '.fresnel.zip';
/** Which versions of each file came before the one here. Lets a project that travels between devices tell older from newer. */
const HISTORY = `${PROJECT_CACHE_FOLDER}/history.json`;
const bad = (message: string) => new ProjectError(message);

export interface ProjectArchiveProgress {
  done: number;
  total: number;
}
export async function writeProjectArchive(contents: ProjectContents, onProgress?: (p: ProjectArchiveProgress) => void): Promise<{ blob: Blob; fileName: string }> {
  const { manifest } = contents;
  const files: [path: string, load: () => Promise<ArrayBuffer | string>][] = [
    ...Object.entries(manifest.documents).map(([id, d]): [string, () => Promise<string>] => [d.path, () => documentText(contents, id)]),
    ...Object.entries(manifest.assets).map(([id, a]): [string, () => Promise<ArrayBuffer>] => [a.path, () => contents.asset(id)]),
    ...PROJECT_FOLDERS.map((f): [string, () => Promise<string>] => [f + '/', async () => '']),
  ];
  files.sort(([a], [b]) => (a < b ? -1 : 1));
  files.unshift([PROJECT_FILE, async () => writeProjectManifest(manifest)]);
  if (contents.earlier) files.push([HISTORY, async () => JSON.stringify(contents.earlier)]);
  return { blob: await writeZip(files, true, onProgress), fileName: fileNameFor(manifest.name) + PROJECT_ARCHIVE_EXTENSION };
}

/** Read and check a whole project file. Throws a {@link ProjectError} that says what is wrong; nothing is kept then. */
export async function readProjectArchive(blob: Blob, options: { kinds?: ProjectKinds } = {}): Promise<ProjectContents> {
  const all = await readDirectory(blob);
  const hidden = (path: string) => path.split('/').some((s) => s.startsWith('.') || s === '__MACOSX' || /^(thumbs\.db|desktop\.ini)$/i.test(s));
  let files = all.filter((e) => !e.path.endsWith('/') && !hidden(e.path));
  // Packed by hand, a project is often inside one folder.
  let root = '';
  if (!files.some((e) => e.path === PROJECT_FILE)) {
    const inside = files.filter((e) => e.path.endsWith('/' + PROJECT_FILE)).map((e) => e.path.slice(0, -PROJECT_FILE.length));
    if (inside.length !== 1 || !files.every((e) => e.path.startsWith(inside[0]))) {
      if (inside.length > 1) throw bad('There is more than one project in this file. Unpack it and choose one.');
      throw bad(`There is no project in this file: it has no “${PROJECT_FILE}”.`);
    }
    root = inside[0];
    files = files.map((e) => ({ ...e, path: e.path.slice(root.length) }));
  }
  const at = new Map<string, Entry>();
  let total = 0;
  for (const e of files) {
    const problem = pathProblem(e.path);
    if (problem) throw bad(`The file was refused: “${e.path.slice(0, 80)}” in it can’t be used, because ${problem}.`);
    if (at.has(pathKey(e.path))) throw bad(`The file was refused: “${e.path}” is in it twice.`);
    at.set(pathKey(e.path), e);
    total += e.size;
  }
  if (total > PROJECT_LIMITS.totalBytes) throw bad('The project unpacks to more than 1 GB, the most one can be.');
  const contents = await readProjectFiles({ paths: files.map((e) => e.path), bytes: (path, limit) => unpack(blob, at.get(pathKey(path))!, limit) }, { ...options, strict: true });
  const history = all.find((e) => e.path === root + HISTORY);
  if (history) {
    try {
      const earlier = JSON.parse(new TextDecoder().decode(await unpack(blob, history, PROJECT_LIMITS.manifestBytes))) as Record<string, string[]>;
      if (Object.entries(earlier).every(([id, h]) => /^([ad]-[a-z0-9]{16}|project)$/.test(id) && Array.isArray(h) && h.every((x) => /^[0-9a-f]{64}$/.test(x)))) contents.earlier = earlier;
    } catch {
      // Only a help for telling versions apart. The project is whole without it.
    }
  }
  return contents;
}
