import { nodeAssets, validateAssetList, type AssetEntry } from '../../src/experimental/worldAssets';
import { encodeScene } from '../../src/experimental/scene';
import type { GroupStamp } from './worldAuthoring';

export interface Prefab {
  id: string;
  name: string;
  group: GroupStamp;
  assets: AssetEntry[];
}
export function validatePrefab(p: Prefab) {
  if (!p.name.trim() || p.name.length > 64 || !p.group.items.length) throw Error('Name and select a group first');
  const nodes = p.group.items.flatMap((item) => item.tree);
  encodeScene({ version: 1, nodes });
  for (const { tree, dx, dz, clear } of p.group.items) {
    if (!tree.length || ![dx, dz, clear].every(Number.isFinite)) throw Error('Invalid prefab position');
    const seen = new Set<string>();
    for (const n of tree) {
      if (seen.size ? n.parent === null || !seen.has(n.parent) : n.parent !== null)
        throw Error('Invalid prefab tree');
      seen.add(n.id);
    }
  }
  validateAssetList(p.assets);
  if (
    nodeAssets(nodes).join() !==
    p.assets
      .map((a) => a.id)
      .sort()
      .join()
  )
    throw Error('Missing prefab models');
  return p;
}

/** A separate database has the lifetime of the library, independent of source worlds.
 * A transaction covers both tables, including deletion of the last reference to a model. */
async function access<T>(
  mode: IDBTransactionMode,
  start: (entries: IDBObjectStore, models: IDBObjectStore) => () => T,
) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('fresnel-studio-prefabs', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('entries', { keyPath: 'id' });
      request.result.createObjectStore('models');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(['entries', 'models'], mode);
      tx.onabort = () => reject(tx.error ?? Error('Prefab storage unavailable'));
      try {
        const finish = start(tx.objectStore('entries'), tx.objectStore('models'));
        tx.oncomplete = () => {
          try {
            resolve(finish());
          } catch (e) {
            reject(e);
          }
        };
      } catch (e) {
        tx.abort();
        reject(e);
      }
    });
  } finally {
    db.close();
  }
}
export function savePrefab(p: Prefab, glbs: Map<string, ArrayBuffer>) {
  validatePrefab(p);
  return access('readwrite', (entries, models) => {
    for (const a of p.assets) {
      const glb = glbs.get(a.id);
      if (!glb || glb.byteLength !== a.bytes) throw Error('Missing model ' + a.name);
      models.put(glb, a.id);
    }
    entries.add(p);
    return () => {};
  });
}
export function listPrefabs() {
  return access('readonly', (entries) => {
    const all = entries.getAll();
    return () => (all.result as Prefab[]).sort((a, b) => a.name.localeCompare(b.name));
  });
}
export function prefabModels(p: Prefab) {
  validatePrefab(p);
  return access('readonly', (_, models) => {
    const requests = p.assets.map((a) => models.get(a.id));
    return () =>
      requests.map((r, i) => {
        if (!(r.result instanceof ArrayBuffer) || r.result.byteLength !== p.assets[i].bytes)
          throw Error('Missing prefab model ' + p.assets[i].name);
        return r.result as ArrayBuffer;
      });
  });
}
export function deletePrefab(id: string) {
  return access('readwrite', (entries, models) => {
    const request = entries.getAll();
    request.onsuccess = () => {
      const all = request.result as Prefab[];
      const keep = new Set(all.filter((p) => p.id !== id).flatMap((p) => p.assets.map((a) => a.id)));
      for (const a of all.find((p) => p.id === id)?.assets ?? []) if (!keep.has(a.id)) models.delete(a.id);
      entries.delete(id);
    };
    return () => {};
  });
}
