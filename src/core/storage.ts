/**
 * Versioned Persistence Store (`SaveStore`) for Fresnel Engine:
 *  - Wraps `localStorage` with an automatic in-memory fallback for Node/SSR/private browsing.
 *  - Never shares mutable state with callers or with `defaults` (deep copies in and out), so
 *    `store.data.list.push(x)` can't silently corrupt the defaults or the cache.
 *  - Validates loaded fields against the shape of `defaults` (wrong type → default for that field),
 *    so a corrupted or hand-edited save degrades per-field instead of crashing the game.
 *  - Schema upgrades: pass `migrate(oldData, oldVersion)` to carry saves across version bumps;
 *    without it (or if it returns null) an old-version save resets to defaults as before.
 *  - A save this build can't use as it is (another version's, or damaged) is copied to `<key>.v<version>` or
 *    `<key>.corrupt` before anything is written over it, and a version's own copy is picked up again when that version
 *    returns. So a rollback, and the update after it, costs nobody their progress.
 *  - Write failures (quota, private mode) are reported via `lastError` / the `save()` result
 *    instead of being swallowed.
 */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * Keep something this build can't read before anything is written over it: copies `raw` to `<key>.<label>`, or
 * `<key>.<label>.2` and so on when that name already holds something else, and returns the name. Throws when storage
 * has no room, so the caller doesn't go on to overwrite the only copy.
 */
export function keepOriginal(storage: Pick<StorageLike, 'getItem' | 'setItem'>, key: string, raw: string, label = 'unreadable'): string {
  for (let n = 1; ; n++) {
    const name = `${key}.${label}${n > 1 ? `.${n}` : ''}`;
    const held = storage.getItem(name);
    if (held === null) storage.setItem(name, raw);
    if (held === null || held === raw) return name;
  }
}

export interface SaveStoreOptions<T> {
  storage?: StorageLike;
  /** Upgrade data saved under an older (or newer) schema version. Return null to reset to defaults. */
  migrate?: (data: Record<string, unknown>, fromVersion: number) => Partial<T> | null;
}

class MemoryStorage implements StorageLike {
  private readonly map = new Map<string, string>();
  getItem(k: string): string | null {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.map.set(k, v);
  }
  removeItem(k: string): void {
    this.map.delete(k);
  }
}

function defaultStorage(): StorageLike {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const k = '__fe_probe__';
      window.localStorage.setItem(k, '1');
      window.localStorage.removeItem(k);
      return window.localStorage;
    }
  } catch {
    // Private browsing or quota restricted
  }
  return new MemoryStorage();
}

const clone = <V>(v: V): V => (v === null || typeof v !== 'object' ? v : (JSON.parse(JSON.stringify(v)) as V));

/** True when `value` is acceptable where `template` is the default (same JSON kind; arrays stay arrays). */
function sameKind(template: unknown, value: unknown): boolean {
  if (template === null || template === undefined) return true;
  if (Array.isArray(template)) return Array.isArray(value);
  if (typeof template === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (typeof template === 'object') return value !== null && typeof value === 'object' && !Array.isArray(value);
  return typeof value === typeof template;
}

export class SaveStore<T extends Record<string, unknown>> {
  private readonly store: StorageLike;
  private readonly migrate?: SaveStoreOptions<T>['migrate'];
  private cached: T;
  /**
   * What is in storage that this build can't use whole and mustn't destroy: set aside before the next write, as
   * `<key>.v<version>`, or as `<key>.corrupt` when it has no version or fields of the wrong kind.
   */
  private displaced: { version: number | null; raw: string } | null = null;
  /** The last storage write/read error, or null. */
  lastError: unknown = null;

  /**
   * @param key storage key
   * @param version schema version; bump when the shape of `T` changes incompatibly
   * @param defaults default values (also the validation template)
   * @param storageOrOptions a `StorageLike`, or options `{ storage, migrate }`
   */
  constructor(
    private readonly key: string,
    private readonly version: number,
    private readonly defaults: T,
    storageOrOptions?: StorageLike | SaveStoreOptions<T>,
  ) {
    const opts: SaveStoreOptions<T> =
      storageOrOptions && typeof (storageOrOptions as StorageLike).getItem === 'function'
        ? { storage: storageOrOptions as StorageLike }
        : ((storageOrOptions as SaveStoreOptions<T> | undefined) ?? {});
    this.store = opts.storage ?? defaultStorage();
    this.migrate = opts.migrate;
    this.cached = clone(defaults);
    this.load();
  }

  /** Re-read from storage (e.g. after another tab wrote) and return a copy of the data. */
  load(): T {
    let next: T = clone(this.defaults);
    this.displaced = null;
    try {
      const raw = this.store.getItem(this.key);
      if (raw) {
        // Until it proves to be this version's.
        this.displaced = { version: null, raw };
        const parsed = JSON.parse(raw) as { v?: unknown; data?: unknown };
        const data = parsed && typeof parsed.data === 'object' && parsed.data !== null && !Array.isArray(parsed.data)
          ? (parsed.data as Record<string, unknown>)
          : null;
        if (data) {
          if (typeof parsed.v === 'number') this.displaced = { version: parsed.v, raw };
          const own = parsed.v === this.version ? null : this.ownCopy();
          if (parsed.v === this.version) {
            this.displaced = this.fits(data) ? null : { version: null, raw };
            next = this.sanitize(data);
          } else if (own) {
            next = this.sanitize(own);
            this.cached = next;
            this.write();
            if (this.persisted && this.fits(own)) this.store.removeItem(`${this.key}.v${this.version}`);
          } else if (this.migrate && typeof parsed.v === 'number') {
            const migrated = this.migrate(clone(data), parsed.v);
            if (migrated) {
              next = this.sanitize(migrated as Record<string, unknown>);
              this.cached = next;
              this.write();
            }
          }
        }
      }
    } catch (e) {
      this.lastError = e;
    }
    this.cached = next;
    return clone(next);
  }

  /** A deep copy of the current data. */
  get data(): T {
    return clone(this.cached);
  }

  /** The current data itself, not a copy: for a look every frame. Never change it or keep it ({@link save} replaces it). */
  peek(): Readonly<T> {
    return this.cached;
  }

  /** Merge `patch` into the data and persist. Returns a copy of the new data. */
  save(patch: Partial<T>): T {
    this.cached = this.sanitize({ ...this.cached, ...clone(patch) });
    this.write();
    return clone(this.cached);
  }

  /** True if the last write reached storage. */
  get persisted(): boolean {
    return this.lastError === null;
  }

  reset(): T {
    this.cached = clone(this.defaults);
    try {
      this.setAside();
      this.store.removeItem(this.key);
      this.lastError = null;
    } catch (e) {
      this.lastError = e;
    }
    return clone(this.cached);
  }

  /** This version's save, set aside while another version was in use. */
  private ownCopy(): Record<string, unknown> | null {
    const raw = this.store.getItem(`${this.key}.v${this.version}`);
    if (!raw) return null;
    try {
      const { v, data } = JSON.parse(raw) as { v?: unknown; data?: unknown };
      return v === this.version && data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }

  /** If there's no room to keep it, this throws and the original stays where it is. */
  private setAside(): void {
    if (!this.displaced) return;
    const { version, raw } = this.displaced;
    if (version === null) keepOriginal(this.store, this.key, raw, 'corrupt');
    else this.store.setItem(`${this.key}.v${version}`, raw);
    this.displaced = null;
  }

  private write(): void {
    try {
      this.setAside();
      this.store.setItem(this.key, JSON.stringify({ v: this.version, data: this.cached }));
      this.lastError = null;
    } catch (e) {
      this.lastError = e;
    }
  }

  /** Whether every known field has the right kind, so {@link sanitize} loses nothing. */
  private fits(data: Record<string, unknown>): boolean {
    return Object.entries(data).every(([k, v]) => !(k in this.defaults) || sameKind(this.defaults[k], v));
  }

  /** Keep known fields of the right kind; unknown extra fields are preserved for forward compatibility. */
  private sanitize(data: Record<string, unknown>): T {
    const out: Record<string, unknown> = clone(this.defaults);
    for (const [k, v] of Object.entries(data)) {
      if (!(k in this.defaults) || sameKind(this.defaults[k], v)) out[k] = clone(v);
    }
    return out as T;
  }
}
