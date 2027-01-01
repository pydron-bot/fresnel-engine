/** Retained local checkpoints. The project owns each file once, even across branches of its undo history. */
import { hashText } from './canonicalJson';
import { sha256Hex } from './worldAssets';
import { ProjectError, readProjectManifest, type ProjectManifest } from './projectManifest';
import { headKey, textKey, assetKey, lockName, UNDO_STEPS, type Head } from './projectRecords';
import type { GameProject, ProjectBackend, ProjectContents } from './projectStore';

const versionId = () => crypto.getRandomValues(new Uint32Array(4)).join('-');
export const versionKey = (id: string) => 'versions:' + id;
export const versionHour = 3600000;
export const versionLimit = 50 * 1024 * 1024;
export type Reason = 'Play' | 'Export' | 'Hour' | 'Manual';
export interface Version {
  id: string;
  at: number;
  reason: Reason;
  hash: string;
  name?: string;
  picture: string;
  changes: string;
}
interface Index {
  commit: string;
  items: Version[];
  files: Record<string, { bytes: number; uses: number }>;
}
const size = (s: string) => new TextEncoder().encode(s).length;
const used = (index: Index) =>
  size(JSON.stringify(index)) + Object.values(index.files).reduce((sum, f) => sum + f.bytes, 0);
const changed = () => new ProjectError('This project changed in another tab. Review it before continuing.');
const gone = () => new ProjectError('This version is no longer available. Refresh the list.');
const missing = () =>
  new ProjectError('A file in this version is missing or damaged. Your current project is unchanged.');
export function quotaError(e: unknown) {
  return e instanceof Error && (e.name === 'QuotaExceededError' || e.message.includes('no room left for the project'));
}
async function lookup(db: ProjectBackend, id: string) {
  return (await db.get(versionKey(id))) as Index | undefined;
}
export async function retainedFiles(db: ProjectBackend, id: string) {
  return Object.keys((await lookup(db, id))?.files ?? {});
}
function keys(id: string, hash: string, m: ProjectManifest) {
  return new Set([
    textKey(id, hash),
    ...Object.values(m.documents).map((d) => textKey(id, d.hash)),
    ...Object.values(m.assets).map((a) => assetKey(id, a.hash)),
  ]);
}
async function read(db: ProjectBackend, id: string, hash: string) {
  const s = await db.get(textKey(id, hash));
  if (typeof s !== 'string' || (await hashText(s)) !== hash) throw missing();
  return s;
}
async function contents(db: ProjectBackend, id: string, hash: string): Promise<ProjectContents> {
  const manifest = readProjectManifest(await read(db, id, hash));
  if (manifest.id !== id) throw missing();
  return {
    manifest,
    text: (doc) => read(db, id, manifest.documents[doc].hash),
    asset: async (file) => {
      const a = manifest.assets[file];
      const b = await db.get(assetKey(id, a.hash));
      if (!(b instanceof ArrayBuffer) || b.byteLength !== a.bytes || (await sha256Hex(b)) !== a.hash) throw missing();
      return b;
    },
  };
}
async function drop(db: ProjectBackend, id: string, index: Index, v: Version) {
  const { manifest } = await contents(db, id, v.hash);
  for (const key of keys(id, v.hash, manifest)) if (--index.files[key].uses === 0) delete index.files[key];
  index.items.splice(index.items.indexOf(v), 1);
}
async function update(db: ProjectBackend, id: string, index: Index, put: [string, unknown][] = []) {
  const key = versionKey(id);
  const expect = { key, commit: index.commit || null };
  index.commit = versionId();
  if (
    !(await db.write({
      expect,
      put: index.items.length ? [...put, [key, index]] : put,
      delete: index.items.length ? [] : [key],
    }))
  )
    throw changed();
}
/** Called under the same lock as normal collection. Keep all named versions. */
export async function releaseAutomatic(db: ProjectBackend, id: string) {
  const index = await lookup(db, id);
  if (!index) return false;
  const autos = index.items.filter((v) => !v.name);
  if (!autos.length) return false;
  if (autos.length === index.items.length) index.items = [];
  else for (const item of autos) await drop(db, id, index, item);
  await update(db, id, index);
  return true;
}
export async function listVersions(p: GameProject) {
  const index = await lookup(p.store.backend, p.id);
  return { items: index?.items ?? [], bytes: index ? used(index) : 0 };
}
async function headOf(p: GameProject, expected: string) {
  const h = (await p.store.backend.get(headKey(p.id))) as Head | undefined;
  if (!h || h.deleted !== undefined || h.commit !== expected) throw changed();
  return h;
}
export type Illustrate = (
  current: ProjectContents,
  previous?: ProjectContents,
) => Promise<{ changes: string; picture: string }>;
export async function keepVersion(p: GameProject, reason: Reason, illustrate: Illustrate, at = Date.now()) {
  const db = p.store.backend,
    id = p.id,
    expected = p.commitId;
  let trimmed = false;
  const item = await db.exclusive(lockName(id), async () => {
    const head = await headOf(p, expected);
    const index: Index = (await lookup(db, id)) ?? { commit: '', items: [], files: {} };
    const last = index.items[0];
    if (reason === 'Hour' && last && at - last.at < versionHour) return;
    const hash = await hashText(head.manifest);
    if (reason === 'Hour' && last?.hash === hash) return;
    const manifest = readProjectManifest(head.manifest);
    const before = last && last.hash !== hash ? await contents(db, id, last.hash) : undefined;
    const illustrated =
      last?.hash === hash
        ? { changes: 'No changes since the last version', picture: last.picture }
        : await illustrate(p.contents(), before);
    const entry: Version = {
      id: versionId(),
      at,
      reason,
      hash,
      picture: illustrated.picture,
      changes: illustrated.changes.slice(0, 300),
    };
    const files = index.files;
    const known = new Map(Object.values(manifest.assets).map((a) => [assetKey(id, a.hash), a.bytes]));
    for (const key of keys(id, hash, manifest)) {
      const held = files[key];
      if (held) {
        held.uses++;
        continue;
      }
      let bytes = known.get(key);
      if (bytes === undefined) {
        const data = key === textKey(id, hash) ? head.manifest : await db.get(key);
        if (typeof data !== 'string') throw missing();
        bytes = size(data);
      }
      files[key] = { bytes, uses: 1 };
    }
    index.items.unshift(entry);
    while (index.items.length > 30 || used(index) > versionLimit) {
      const oldest = index.items
        .slice(1)
        .reverse()
        .find((v) => !v.name);
      if (!oldest)
        throw new ProjectError(
          'No room in Versions. Export a copy or unpin an older version. Your current work is saved.',
        );
      await drop(db, id, index, oldest);
      trimmed = true;
    }
    await headOf(p, expected);
    await update(db, id, index, last?.hash === hash ? [] : [[textKey(id, hash), head.manifest]]);
    return entry;
  });
  if (trimmed) await p.store.reclaim(id);
  return item;
}
export async function nameVersion(p: GameProject, version: string, name: string) {
  const db = p.store.backend;
  return db.exclusive(lockName(p.id), async () => {
    const index = await lookup(db, p.id);
    const entry = index?.items.find((v) => v.id === version);
    if (!index || !entry) throw gone();
    if (name.trim()) entry.name = name.trim().slice(0, 64);
    else delete entry.name;
    if (used(index) > versionLimit) throw new ProjectError('No room in Versions for that name.');
    await update(db, p.id, index);
  });
}
async function find(p: GameProject, version: string) {
  const index = await lookup(p.store.backend, p.id);
  const entry = index?.items.find((v) => v.id === version);
  if (!entry) throw gone();
  return contents(p.store.backend, p.id, entry.hash);
}
/** Keep the snapshot pinned while a preview/export reads its files. */
export function inspectVersion<T>(p: GameProject, version: string, fn: (snapshot: ProjectContents) => Promise<T>) {
  return p.store.backend.exclusive(lockName(p.id), async () => fn(await find(p, version)));
}
export async function bringBack(p: GameProject, version: string, expected = p.commitId) {
  const db = p.store.backend,
    id = p.id;
  const moved = await db.exclusive(lockName(id), async () => {
    const head = await headOf(p, expected);
    const snapshot = await find(p, version);
    const index = await lookup(db, id);
    const entry = index?.items.find((v) => v.id === version);
    if (!entry) throw gone();
    // Only the pointer changes. Validate first. No partial replace, even if a tab
    // without Web Locks saves in the time it takes to verify the last asset.
    for (const doc of Object.keys(snapshot.manifest.documents)) await snapshot.text(doc);
    for (const file of Object.keys(snapshot.manifest.assets)) await snapshot.asset(file);
    const prior = await hashText(head.manifest);
    if (entry.hash === prior) return false;
    const at = Date.now();
    const next: Head = {
      ...head,
      revision: head.revision + 1,
      at,
      commit: versionId(),
      manifest: await read(db, id, entry.hash),
      past: [...head.past, { label: 'Bring back ' + (entry.name ?? entry.reason), at, manifest: prior }].slice(
        -UNDO_STEPS,
      ),
      future: [],
    };
    if (
      !(await db.write({
        expect: { key: headKey(id), commit: expected },
        put: [
          [textKey(id, prior), head.manifest],
          [headKey(id), next],
        ],
      }))
    )
      throw changed();
    return true;
  });
  if (moved) {
    await p.refresh();
    db.announce?.(id);
  }
  return moved;
}
