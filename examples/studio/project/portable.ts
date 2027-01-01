/** Projects in and out of this browser: one file, or a folder where the browser can open one. */
import {
  folderForProject,
  projectBase,
  readProjectArchive,
  readProjectFolder,
  syncProjectFolder,
  writeProjectArchive,
  type GameProject,
  type ProjectContents,
  type ProjectManifest,
  type ProjectStore,
} from 'fresnel-engine/experimental';
import { checkpoint } from './versions';
import { choose, download } from './sheet';

export async function exportFile(project: GameProject) {
  await checkpoint(project, 'Export');
  const { blob, fileName } = await writeProjectArchive({ ...project.contents(), earlier: await project.earlier() });
  download(blob, fileName);
  return fileName;
}
export interface Arrival {
  project: GameProject;
  notes: string[];
}
/** Keep a project that was read from a file or a folder. When it is here already, somebody says what that means. */
async function keep(store: ProjectStore, contents: ProjectContents): Promise<Arrival | undefined> {
  const { id, name } = contents.manifest;
  const notes = contents.notes ?? [];
  if (!(await store.has(id))) return { project: await store.add(contents, 'Imported'), notes };
  const { project } = await store.open(id);
  const binned = (await store.list()).some((p) => p.id === id && p.deleted !== undefined);
  const which = binned ? 'It is under Deleted projects. Bringing the changes together, or replacing it, brings it back.' : project.manifest.name === name ? 'This is another copy of it.' : `The one here is called “${project.manifest.name}”.`;
  const how = await choose(`“${name}” is already here`, which, [
    { label: 'Bring the changes together', note: 'Whatever both changed is kept twice', value: 'merge' },
    { label: 'Add it as a separate copy', value: 'copy' },
    { label: 'Replace what is here', note: 'You can undo it', value: 'replace' },
  ]);
  if (!how) return undefined;
  if (how === 'copy') return { project: await store.copy(contents), notes };
  await store.restore(id);
  if (how === 'replace') {
    await project.replace(contents, 'Replaced from a file');
    return { project, notes };
  }
  const merged = await project.mergeIn(await projectBase(project, contents), contents, 'Brought in changes from a file');
  const twice = merged.conflicts.map((c) => `“${c.name}” was changed in both. Both versions are in the project now.`);
  return { project, notes: [...notes, ...merged.notes, ...twice, ...(merged.changed ? [] : ['There was nothing new in it.'])] };
}
export const importFile = async (store: ProjectStore, file: Blob) => keep(store, await readProjectArchive(file, { kinds: store.kinds }));

// ---- folders ---------------------------------------------------------------------------------
type Picker = (options: { mode: 'readwrite'; id: string }) => Promise<FileSystemDirectoryHandle>;
const picker = () => (window as unknown as { showDirectoryPicker?: Picker }).showDirectoryPicker;
export const canUseFolders = () => !!picker();
interface FolderLink {
  handle: FileSystemDirectoryHandle;
  /** What the folder held when the two last agreed. */
  held?: ProjectManifest;
}
const key = (id: string) => 'folder:' + id;
export const folderOf = async (project: GameProject) => (await project.store.backend.get(key(project.id))) as FolderLink | undefined;
async function pick() {
  try {
    return await picker()!({ mode: 'readwrite', id: 'fresnel-project' });
  } catch (e) {
    if ((e as Error).name === 'AbortError') return undefined;
    throw e;
  }
}
/** Bring the project and its folder in step, both ways. */
export async function saveFolder(project: GameProject, another = false): Promise<Arrival & { folder: string } | undefined> {
  let link = another ? undefined : await folderOf(project);
  if (link) {
    const permission = (link.handle as unknown as { requestPermission(o: { mode: 'readwrite' }): Promise<PermissionState> }).requestPermission({ mode: 'readwrite' });
    if ((await permission) !== 'granted') throw Error('The browser was not allowed to use that folder.');
  } else {
    const picked = await pick();
    if (!picked) return undefined;
    link = { handle: await folderForProject(picked, project.manifest.name) };
  }
  await checkpoint(project, 'Export');
  const { manifest, notes, conflicts } = await syncProjectFolder(project, link.handle, link.held);
  await project.store.backend.write({ put: [[key(project.id), { handle: link.handle, held: manifest } satisfies FolderLink]] });
  return { project, folder: link.handle.name, notes: [...notes, ...conflicts.map((c) => `“${c.name}” was changed here and in the folder. Both versions are in the project now.`)] };
}
export async function openFolder(store: ProjectStore): Promise<Arrival | undefined> {
  const handle = await pick();
  if (!handle) return undefined;
  const contents = await readProjectFolder(handle, { kinds: store.kinds });
  const { id } = contents.manifest;
  if (await store.has(id)) {
    // The same project: whatever changed on either side goes both ways.
    await store.restore(id);
    const { project } = await store.open(id);
    const held = (await folderOf(project))?.held;
    await store.backend.write({ put: [[key(id), { handle, held } satisfies FolderLink]] });
    return saveFolder(project);
  }
  const project = await store.add(contents, 'Opened from a folder');
  await store.backend.write({ put: [[key(id), { handle, held: contents.held ?? contents.manifest } satisfies FolderLink]] });
  return { project, notes: contents.notes ?? [] };
}
