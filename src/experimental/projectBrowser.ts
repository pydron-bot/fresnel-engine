/** Projects in this browser's IndexedDB, shared by every tab of this address. */
import type { ProjectBackend, ProjectWrite } from './projectStore';

const TABLE = 'kv';
const range = (prefix: string) => IDBKeyRange.bound(prefix, prefix + '\uffff', false, true);

export class IndexedProjectBackend implements ProjectBackend {
  private db?: Promise<IDBDatabase>;
  private readonly channel?: BroadcastChannel;
  private readonly queues = new Map<string, Promise<unknown>>();
  constructor(readonly name = 'fresnel-projects') {
    if (typeof BroadcastChannel !== 'undefined') this.channel = new BroadcastChannel(name);
  }
  private open() {
    this.db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(this.name, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(TABLE);
      request.onerror = () =>
        reject(request.error?.name === 'VersionError' ? Error('The projects here were saved by a newer Fresnel. Update Fresnel to open them.') : request.error);
      request.onsuccess = () => {
        request.result.onversionchange = () => {
          request.result.close();
          this.db = undefined;
        };
        // The browser may close it by itself, for example when site data is cleared. The next use opens it again.
        request.result.onclose = () => (this.db = undefined);
        resolve(request.result);
      };
    }).catch((e) => {
      this.db = undefined;
      throw e;
    });
    return this.db;
  }
  private async run<T>(mode: IDBTransactionMode, work: (table: IDBObjectStore) => () => T, durability: IDBTransactionDurability = 'default'): Promise<T> {
    const db = await this.open();
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction(TABLE, mode, { durability });
      let result: () => T;
      // On commit, not on success: a full disk is only reported at the end.
      tx.oncomplete = () => resolve(result());
      tx.onabort = () =>
        reject(tx.error?.name === 'QuotaExceededError' ? Error('This browser has no room left for the project. Export it, free some space and try again.') : (tx.error ?? Error('This browser could not save.')));
      try {
        result = work(tx.objectStore(TABLE));
      } catch (e) {
        tx.abort();
        reject(e);
      }
    });
  }
  get(key: string) {
    return this.run<unknown>('readonly', (t) => {
      const r = t.get(key);
      return () => r.result;
    });
  }
  keys(prefix: string) {
    return this.run<string[]>('readonly', (t) => {
      const r = t.getAllKeys(range(prefix));
      return () => r.result as string[];
    });
  }
  write({ expect, put = [], delete: gone = [] }: ProjectWrite) {
    return this.run<boolean>(
      'readwrite',
      (t) => {
        let done = true;
        const write = () => {
          for (const [k, v] of put) t.put(v, k);
          for (const k of gone) t.delete(k);
        };
        if (!expect) write();
        else {
          // The check and the write are one transaction, so no other tab gets in between, with or without locks.
          const r = t.get(expect.key);
          r.onsuccess = () => {
            if (((r.result as { commit: string } | undefined)?.commit ?? null) === expect.commit) write();
            else done = false;
          };
        }
        return () => done;
      },
      expect ? 'strict' : 'default',
    );
  }
  /** Absent on a page that isn't served securely. Then only the check in `write` protects a save. */
  readonly sharedLock = typeof navigator !== 'undefined' && !!navigator.locks;
  exclusive<T>(name: string, fn: () => Promise<T>): Promise<T> {
    if (this.sharedLock) return navigator.locks.request(name, fn) as Promise<T>;
    const next = (this.queues.get(name) ?? Promise.resolve()).then(fn, fn);
    this.queues.set(name, next.catch(() => {}));
    return next;
  }
  announce(project: string) {
    this.channel?.postMessage(project);
  }
  listen(changed: (project: string) => void) {
    const hear = (e: MessageEvent) => changed(String(e.data));
    this.channel?.addEventListener('message', hear);
    return () => this.channel?.removeEventListener('message', hear);
  }
}
