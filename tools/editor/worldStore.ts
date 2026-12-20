import type { WorldStore } from '../../src/experimental/worldTiles';

/** One IndexedDB database for every world. Keys are [world slot, key], so worlds never mix
 * and never touch the single-scene draft database (`fresnel-studio`). */
let db: Promise<IDBDatabase> | undefined;
function open() {
  db ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('fresnel-worlds', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      req.result.onversionchange = () => {
        req.result.close();
        db = undefined;
      };
      resolve(req.result);
    };
  }).catch((e) => {
    db = undefined;
    throw e;
  });
  return db;
}
function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) {
  return open().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const tx = d.transaction('kv', mode);
        const req = fn(tx.objectStore('kv'));
        // Resolve on commit so a quota error after the request still rejects the write.
        tx.oncomplete = () => resolve(req.result);
        tx.onabort = tx.onerror = () => reject(tx.error ?? req.error ?? Error('Local storage unavailable'));
      }),
  );
}
export class IndexedWorldStore implements WorldStore {
  /** Debug hook: reject the nth put from now, as a closed tab or a crash would. */
  failAfter?: number;
  constructor(readonly slot: string) {}
  get(key: string) {
    return run<string | undefined>('readonly', (s) => s.get([this.slot, key]));
  }
  async put(key: string, value: string) {
    if (this.failAfter !== undefined && this.failAfter-- <= 0) {
      this.failAfter = undefined;
      throw Error('Simulated interruption');
    }
    await run('readwrite', (s) => s.put(value, [this.slot, key]));
  }
  /** One transaction for all tile blobs. The failure hook still counts each entry. */
  async putAll(entries: [string, string][]) {
    if (this.failAfter !== undefined) {
      if (this.failAfter < entries.length) {
        const ok = entries.slice(0, this.failAfter);
        this.failAfter = undefined;
        if (ok.length) await this.putAll(ok);
        throw Error('Simulated interruption');
      }
      this.failAfter -= entries.length;
    }
    const d = await open();
    await new Promise<void>((resolve, reject) => {
      const tx = d.transaction('kv', 'readwrite');
      const s = tx.objectStore('kv');
      for (const [k, v] of entries) s.put(v, [this.slot, k]);
      tx.oncomplete = () => resolve();
      tx.onabort = tx.onerror = () => reject(tx.error ?? Error('Local storage unavailable'));
    });
  }
  async delete(key: string) {
    await run('readwrite', (s) => s.delete([this.slot, key]));
  }
  async keys(prefix: string) {
    const range = IDBKeyRange.bound([this.slot, prefix], [this.slot, prefix + '\uffff']);
    const keys = await run<IDBValidKey[]>('readonly', (s) => s.getAllKeys(range));
    return keys.map((k) => (k as [string, string])[1]);
  }
}
