import {
  manifestState,
  sameManifestState,
  type ManifestState,
  type WorldManifest,
  type WorldStore,
} from '../../src/experimental/worldTiles';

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
const slotRange = (slot: string) => IDBKeyRange.bound([slot, ''], [slot, '\uffff']);
const locks = (): LockManager | undefined => (typeof navigator !== 'undefined' ? navigator.locks : undefined);
/** Held by any session that saves, recovers, imports into or deletes a slot. */
const journalLock = (slot: string) => 'fresnel-world:' + slot;
/** Shared lock held by every tab that has a slot open in the editor. */
const openLock = (slot: string) => 'fresnel-world-open:' + slot;
const sessionLock = (session: string) => 'fresnel-session:' + session;
/** Hold a lock until the page goes away. Resolves once granted. */
function hold(name: string, mode: LockMode) {
  const l = locks();
  if (!l) return Promise.resolve();
  return new Promise<void>((granted) => {
    void l.request(name, { mode }, () => {
      granted();
      return new Promise<void>(() => {});
    });
  });
}
async function heldNames() {
  const l = locks();
  if (!l?.query) return undefined;
  return ((await l.query()).held ?? []).map((h) => h.name ?? '');
}

export class IndexedWorldStore implements WorldStore {
  /** Debug hook: delay every batch write, so a test can interrupt an import part-way. */
  static writeDelayMs = 0;
  /** Debug hook: reject the nth write from now, as a closed tab or a crash would. */
  failAfter?: number;
  private opened = false;
  private mutex: Promise<unknown> = Promise.resolve();
  constructor(readonly slot: string) {}
  private fail() {
    if (this.failAfter !== undefined && this.failAfter-- <= 0) {
      this.failAfter = undefined;
      throw Error('Simulated interruption');
    }
  }
  get(key: string) {
    return run<string | undefined>('readonly', (s) => s.get([this.slot, key]));
  }
  /** Many reads in one transaction. */
  async getAll(keys: string[]) {
    if (!keys.length) return [];
    const d = await open();
    return new Promise<(string | undefined)[]>((resolve, reject) => {
      const tx = d.transaction('kv', 'readonly');
      const s = tx.objectStore('kv');
      const reqs = keys.map((k) => s.get([this.slot, k]));
      tx.oncomplete = () => resolve(reqs.map((r) => r.result as string | undefined));
      tx.onabort = tx.onerror = () => reject(tx.error ?? Error('Local storage unavailable'));
    });
  }
  async put(key: string, value: string) {
    this.fail();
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
    if (IndexedWorldStore.writeDelayMs) await new Promise((r) => setTimeout(r, IndexedWorldStore.writeDelayMs));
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
  // A second writer can install a new journal between a read and a delete without Web Locks.
  async clearPending(text: string) {
    const d = await open();
    await new Promise<void>((resolve, reject) => {
      const tx = d.transaction('kv', 'readwrite');
      const s = tx.objectStore('kv');
      const key = [this.slot, 'pending'];
      const req = s.get(key);
      req.onsuccess = () => {
        if (req.result === text) s.delete(key);
      };
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? Error('Journal cleanup failed'));
    });
  }
  async keys(prefix: string) {
    const range = IDBKeyRange.bound([this.slot, prefix], [this.slot, prefix + '\uffff']);
    const keys = await run<IDBValidKey[]>('readonly', (s) => s.getAllKeys(range));
    return keys.map((k) => (k as [string, string])[1]);
  }
  /** Read, compare and write the manifest in one readwrite transaction. IndexedDB runs
   * overlapping readwrite transactions one after another, so no other tab can commit between
   * the check and the write, with or without Web Locks. */
  async commitManifest(text: string, expected: ManifestState | null) {
    this.fail();
    const d = await open();
    return new Promise<true | ManifestState | null>((resolve, reject) => {
      const tx = d.transaction('kv', 'readwrite');
      const s = tx.objectStore('kv');
      let result: true | ManifestState | null = null;
      const req = s.get([this.slot, 'manifest']);
      req.onsuccess = () => {
        const stored = req.result as string | undefined;
        const current = stored === undefined ? null : manifestState(JSON.parse(stored) as WorldManifest);
        if (!sameManifestState(current, expected)) result = current;
        else {
          s.put(text, [this.slot, 'manifest']);
          result = true;
        }
      };
      tx.oncomplete = () => resolve(result);
      tx.onabort = tx.onerror = () => reject(tx.error ?? Error('Local storage unavailable'));
    });
  }
  readonly sharedLock = !!locks();
  /** Web Locks span tabs, and a crashed tab's locks are released with it. Without them only
   * this tab is serialized and the manifest compare-and-set alone protects commits. */
  exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const l = locks();
    if (l) return l.request(journalLock(this.slot), fn) as Promise<T>;
    const next = this.mutex.then(fn, fn);
    this.mutex = next.catch(() => {});
    return next;
  }
  async mayCollect() {
    const names = await heldNames();
    // Without a liveness check we cannot distinguish old blobs from an active writer's
    // uncommitted tiles or a stale tab's export. Leave them for a later locked open.
    if (!names) return false;
    return names.filter((n) => n === openLock(this.slot)).length <= (this.opened ? 1 : 0);
  }
  /** Mark this world open in this tab until the page goes away. */
  async holdOpen() {
    await hold(openLock(this.slot), 'shared');
    this.opened = true;
  }
}

/** A lock that names this tab while it lives, so a stash can tell a closed tab from a busy one. */
export const holdSession = (session: string) => hold(sessionLock(session), 'exclusive');
/** Sessions with a live tab, or undefined when the browser cannot tell. */
export async function liveSessions() {
  const names = await heldNames();
  return names && new Set(names.filter((n) => n.startsWith('fresnel-session:')).map((n) => n.slice(16)));
}
/** How many other tabs have `slot` open, or undefined when the browser cannot tell. */
export async function openElsewhere(slot: string, self: boolean) {
  const names = await heldNames();
  return names && names.filter((n) => n === openLock(slot)).length - (self ? 1 : 0);
}

export interface WorldListing {
  slot: string;
  name: string;
  tiles: number;
  generation: number;
}
/** Every slot with a committed manifest, and slots that hold data but no manifest. */
export async function listWorlds() {
  const keys = (await run<IDBValidKey[]>('readonly', (s) => s.getAllKeys())) as [string, string][];
  const slots = new Set(keys.map((k) => k[0]));
  const committed = new Set(keys.filter((k) => k[1] === 'manifest').map((k) => k[0]));
  const worlds: WorldListing[] = [];
  for (const slot of committed) {
    try {
      const m = JSON.parse((await new IndexedWorldStore(slot).get('manifest'))!) as WorldManifest;
      worlds.push({ slot, name: m.name, tiles: m.tiles.length, generation: m.generation });
    } catch {
      // Opening the slot reports the problem.
    }
  }
  return { worlds, abandoned: [...slots].filter((s) => !committed.has(s)) };
}
/** Remove slots left without a manifest by an import or a copy that never finished. A slot
 * whose journal lock is held belongs to an import still running in some tab and is skipped. */
export async function sweepAbandoned() {
  const l = locks();
  if (!l) return 0; // A partial slot may still be receiving batches from another tab.
  const { abandoned } = await listWorlds();
  let swept = 0;
  for (const slot of abandoned) {
    if (!slot.startsWith('w-')) continue; // Built-in slots recover from their own journals.
    const remove = async () => {
      if ((await new IndexedWorldStore(slot).get('manifest')) !== undefined) return;
      await run('readwrite', (s) => s.delete(slotRange(slot)));
      swept++;
    };
    await l.request(journalLock(slot), { ifAvailable: true }, async (lock) => (lock ? remove() : undefined));
  }
  return swept;
}
/** Delete a world. Refused while another tab has it open, since that tab may still need it. */
export async function deleteWorld(store: IndexedWorldStore) {
  return store.exclusive(async () => {
    if (await openElsewhere(store.slot, true)) throw Error('Close the other tabs that have this world open first');
    await run('readwrite', (s) => s.delete(slotRange(store.slot)));
  });
}
