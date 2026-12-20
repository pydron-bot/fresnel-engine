import { MathUtils } from 'three/webgpu';
import type { Project } from '../../src/experimental/project';
import { encodeScene } from '../../src/experimental/scene';

let db: Promise<IDBDatabase> | undefined;
async function open() {
  if (!db) {
    db = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('fresnel-studio', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('drafts');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        request.result.onversionchange = () => {
          request.result.close();
          db = undefined;
        };
        resolve(request.result);
      };
    }).catch((error) => {
      db = undefined;
      throw error;
    });
  }
  return db;
}

/** Shared projects retain their original string keys. Array keys cannot collide with
 * those legacy slots. Reading the small index never has to clone large GLB buffers. */
export interface DraftInfo {
  id: string;
  version: string;
  saved: number;
  name: string;
  nodes: number;
  bytes: number;
}
interface Index {
  main?: DraftInfo;
  copies: DraftInfo[];
}
const row = (slot: string, id: string): IDBValidKey => (id === 'main' ? slot : ['copy', slot, id]);
const uuid = () => MathUtils.generateUUID();
function describe(project: Project, id: string): DraftInfo {
  let bytes = 0;
  for (const model of project.models.values()) bytes += model.data.byteLength;
  return {
    id,
    version: uuid(),
    saved: Date.now(),
    name: project.scene.nodes[0]?.name || project.scene.nodes[0]?.id || 'Empty scene',
    nodes: project.scene.nodes.length,
    bytes,
  };
}

type Finish<T> = (value: T) => void;
type Fail = (error: unknown) => void;
type Action<T> = (index: Index, store: IDBObjectStore, finish: Finish<T>, fail: Fail) => void;

/** All reads that determine a write run under the same transaction as the write.
 * Wait for commit, including deferred quota errors, before reporting success. */
async function transact<T>(slot: string, mode: IDBTransactionMode, action: Action<T>): Promise<T> {
  const database = await open();
  return new Promise<T>((resolve, reject) => {
    const tx = database.transaction('drafts', mode);
    const store = tx.objectStore('drafts');
    const key = ['index', slot];
    let result: T;
    let failure: unknown;
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(failure ?? tx.error ?? Error('Local storage unavailable'));
    const fail = (error: unknown) => {
      failure = error;
      tx.abort();
    };
    const start = (index: Index) => {
      const finish = (value: T) => {
        result = value;
        if (mode === 'readwrite') store.put(index, key);
      };
      try {
        action(index, store, finish, fail);
      } catch (error) {
        fail(error);
      }
    };
    const req = store.get(key);
    req.onsuccess = () => {
      if (req.result) {
        start(req.result);
        return;
      }
      const legacy = store.getKey(slot);
      legacy.onsuccess = () =>
        start(
          legacy.result === undefined
            ? { copies: [] }
            : {
                copies: [],
                main: { id: 'main', version: 'legacy', saved: 0, name: 'Earlier autosave', nodes: 0, bytes: 0 },
              },
        );
    };
  });
}

export const listDrafts = (slot: string) => transact<Index>(slot, 'readonly', (index, _, done) => done(index));

function checked(index: Index, id: string, version?: string) {
  const info = id === 'main' ? index.main : index.copies.find((entry) => entry.id === id);
  if (version && info?.version !== version)
    throw Error('That draft changed. Refresh to review the latest version.');
  return info;
}

export function readDraft(slot: string, id = 'main', version?: string) {
  return transact<{ project: Project; info: DraftInfo } | undefined>(
    slot,
    'readonly',
    (index, store, done, fail) => {
      const info = checked(index, id, version);
      if (!info) return done(undefined);
      const req = store.get(row(slot, id));
      req.onsuccess = () => {
        try {
          const project = req.result as Project;
          encodeScene(project.scene);
          done({ project, info });
        } catch (error) {
          fail(error);
        }
      };
    },
  );
}

/** Bay's explicit preview hand-off stays separate from automatic recovery. */
export async function saveBayPreview(project: Project) {
  return transact<void>('bay-preview', 'readwrite', (index, store, done) => {
    store.put(project, 'bay-preview');
    index.main = describe(project, 'main');
    done();
  });
}
export async function loadDraft(slot = 'latest') {
  return (await readDraft(slot))?.project;
}

export function removeCopy(slot: string, copy: DraftInfo) {
  return transact<void>(slot, 'readwrite', (index, store, done) => {
    if (copy.id === 'main') throw Error('Cannot delete the main draft');
    checked(index, copy.id, copy.version);
    store.delete(row(slot, copy.id));
    index.copies = index.copies.filter((i) => i.id !== copy.id);
    done();
  });
}

/** Promote exactly the revision displayed in the dialog. Keep the previous main
 * as a new independent recovery copy, including its embedded models. */
export function promoteCopy(slot: string, copy: DraftInfo, expectedMain: string) {
  return transact<DraftInfo>(slot, 'readwrite', (index, store, done, fail) => {
    if (copy.id === 'main') throw Error('Already the main draft');
    const main = checked(index, 'main', expectedMain)!;
    const chosen = checked(index, copy.id, copy.version)!;
    const previous = store.get(slot);
    const next = store.get(row(slot, chosen.id));
    next.onsuccess = () => {
      try {
        if (!previous.result || !next.result) throw Error('Missing draft data');
        encodeScene(next.result.scene);
        const backup = { ...main, id: uuid() };
        store.put(previous.result, row(slot, backup.id));
        store.put(next.result, slot);
        store.delete(row(slot, chosen.id));
        index.copies = index.copies.filter((c) => c.id !== chosen.id);
        index.copies.unshift(backup);
        index.main = { ...chosen, id: 'main', version: uuid() };
        done(index.main);
      } catch (error) {
        fail(error);
      }
    };
  });
}

/** Only an explicit restore or a successful write authorizes the next main save.
 * A fresh tab starts with no base. An unseen pre-existing main is protected too. */
export class DraftWriter {
  private readonly copyId = uuid();
  private tail: Promise<unknown> = Promise.resolve();
  last?: DraftInfo;
  constructor(
    private readonly slot: string,
    private base?: string,
  ) {}
  save(project: Project) {
    const queued = this.tail.then(async () => {
      const info = await transact<DraftInfo>(this.slot, 'readwrite', (index, store, done) => {
        const shared = index.main?.version === this.base;
        const summary = describe(project, shared ? 'main' : this.copyId);
        store.put(project, row(this.slot, summary.id));
        if (shared) index.main = summary;
        else {
          index.copies = index.copies.filter((c) => c.id !== this.copyId);
          index.copies.unshift(summary);
        }
        done(summary);
      });
      if (info.id === 'main') this.base = info.version;
      this.last = info;
      return info;
    });
    this.tail = queued.catch(() => undefined);
    return queued;
  }
}
