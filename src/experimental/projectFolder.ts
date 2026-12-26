/**
 * A project as a real folder, for browsers that let a page open one, so its files can be in Git and in other programs.
 */
import { documentText } from './projectScript';
import { sameJson } from './canonicalJson';
import { readProjectFiles } from './projectFiles';
import type { ProjectKinds } from './projectKinds';
import { fileNameFor, pathKey, PROJECT_FILE, PROJECT_LIMITS, ProjectError, readProjectManifest, writeProjectManifest, type ProjectManifest } from './projectManifest';
import { projectBase, type GameProject, type ProjectContents, type ProjectSave } from './projectStore';

type Directory = FileSystemDirectoryHandle;
const entriesOf = (d: Directory) => (d as unknown as { values(): AsyncIterable<FileSystemDirectoryHandle | FileSystemFileHandle> }).values();
async function fileAt(root: Directory, path: string, create = false): Promise<FileSystemFileHandle> {
  const parts = path.split('/');
  let folder = root;
  for (const part of parts.slice(0, -1)) folder = await folder.getDirectoryHandle(part, { create });
  return folder.getFileHandle(parts.at(-1)!, { create });
}
async function write(root: Directory, path: string, data: string | ArrayBuffer) {
  // The browser writes to one side and swaps the file in on close, so a page that dies leaves the old one whole.
  const out = await (await fileAt(root, path, true)).createWritable();
  try {
    await out.write(data);
  } catch (e) {
    await out.abort();
    throw e;
  }
  await out.close();
}
async function list(root: Directory) {
  const paths: string[] = [];
  const walk = async (folder: Directory, at: string, depth: number) => {
    for await (const entry of entriesOf(folder)) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      if (entry.kind === 'file') paths.push((at + entry.name).normalize('NFC'));
      else if (depth < 16) await walk(entry, `${at}${entry.name}/`, depth + 1);
      if (paths.length > PROJECT_LIMITS.files * 2) throw new ProjectError('That folder holds too many files to be a project. Choose the project’s own folder.');
    }
  };
  await walk(root, '', 0);
  return paths;
}
export async function holdsProject(root: Directory) {
  try {
    await root.getFileHandle(PROJECT_FILE);
    return true;
  } catch {
    return false;
  }
}

/** Read a project folder. Files moved, edited or deleted with other tools are taken as they are now, and noted. */
export async function readProjectFolder(root: Directory, options: { kinds?: ProjectKinds } = {}): Promise<ProjectContents> {
  if (!(await holdsProject(root))) throw new ProjectError(`There is no project in “${root.name}”: it has no “${PROJECT_FILE}”.`);
  return readProjectFiles(
    {
      paths: await list(root),
      async bytes(path, limit) {
        const file = await (await fileAt(root, path)).getFile();
        if (file.size > limit) throw new ProjectError(`“${path}” is ${Math.ceil(file.size / (1 << 20))} MB. The most is ${limit >> 20} MB.`);
        return file.arrayBuffer();
      },
    },
    { ...options, strict: false },
  );
}
/**
 * Write a project into a folder: what differs from `before`, what the folder held last, then the manifest. Files that
 * were part of the project and no longer are go. Any other file is left alone.
 */
export async function writeProjectFolder(root: Directory, contents: ProjectContents, before?: ProjectManifest) {
  const { manifest } = contents;
  const now = { ...manifest.documents, ...manifest.assets };
  const was: Record<string, { path: string; hash: string }> = before ? { ...before.documents, ...before.assets } : {};
  const kept = new Set(Object.values(now).map((e) => e.path));
  const keys = new Set([...kept].map(pathKey));
  const remove = async (path: string) => {
    const slash = path.lastIndexOf('/');
    try {
      let folder = root;
      for (const part of path.slice(0, Math.max(0, slash)).split('/').filter(Boolean)) folder = await folder.getDirectoryHandle(part);
      await folder.removeEntry(path.slice(slash + 1));
    } catch {
      // Already gone.
    }
  };
  const old = Object.values(was).map((e) => e.path).filter((path) => !kept.has(path));
  // “harbour” and “Harbour” are one file on a Mac or on Windows. Removed afterwards, the new one would go with the old.
  for (const path of old) if (keys.has(pathKey(path))) await remove(path);
  for (const [id, e] of Object.entries(now)) {
    if (Object.hasOwn(was, id) && was[id].path === e.path && was[id].hash === e.hash) continue;
    await write(root, e.path, 'bytes' in e ? await contents.asset(id) : await documentText(contents, id));
  }
  await write(root, PROJECT_FILE, writeProjectManifest(manifest));
  for (const path of old) if (!keys.has(pathKey(path))) await remove(path);
}

/** A folder inside `root` for the project, when `root` is already used for something else. */
export async function folderForProject(root: Directory, name: string): Promise<Directory> {
  if (await holdsProject(root)) return root;
  for await (const entry of entriesOf(root)) if (!entry.name.startsWith('.')) return root.getDirectoryHandle(fileNameFor(name), { create: true });
  return root;
}

/**
 * Bring an open project and its folder in step. What was changed in the folder since `before` (what it held last time,
 * if this device knows) is merged into the project first, then the result is written back. A document changed on both
 * sides is kept twice.
 */
export async function syncProjectFolder(project: GameProject, root: Directory, before?: ProjectManifest): Promise<Pick<ProjectSave, 'conflicts' | 'notes'> & { manifest: ProjectManifest }> {
  let result: Pick<ProjectSave, 'conflicts' | 'notes'> = { conflicts: [], notes: [] };
  let held = before;
  if (await holdsProject(root)) {
    const id = readProjectManifest(await (await (await root.getFileHandle(PROJECT_FILE)).getFile()).text());
    if (id.id !== project.id) throw new ProjectError(`That folder holds another project, “${id.name}”. Choose an empty folder.`);
    const theirs = await readProjectFolder(root, { kinds: project.store.kinds });
    held = theirs.held ?? theirs.manifest;
    if (!before || !sameJson(before, theirs.manifest)) {
      const saved = await project.mergeIn(before ?? (await projectBase(project, theirs)), theirs, 'Took over changes from the folder');
      result = { conflicts: saved.conflicts, notes: [...(theirs.notes ?? []), ...saved.notes] };
    } else if (theirs.held) result.notes = theirs.notes ?? [];
  } else held = undefined;
  const contents = project.contents();
  await writeProjectFolder(root, contents, held);
  return { ...result, manifest: contents.manifest };
}
