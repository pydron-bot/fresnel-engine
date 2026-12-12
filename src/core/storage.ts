/**
 * Versioned Persistence Store (`SaveStore`) for Fresnel Engine:
 *  - Safely wraps `localStorage` with automatic in-memory fallback for Node/SSR/private browsing
 *  - Merges saved payloads with defaults and resets cleanly on schema version bumps
 */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

class MemoryStorage implements StorageLike {
  private readonly map = new Map<string, string>();
  getItem(k: string): string | null { return this.map.get(k) ?? null; }
  setItem(k: string, v: string): void { this.map.set(k, v); }
  removeItem(k: string): void { this.map.delete(k); }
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

export class SaveStore<T extends Record<string, unknown>> {
  private readonly store: StorageLike;
  private cached: T;

  constructor(
    private readonly key: string,
    private readonly version: number,
    private readonly defaults: T,
    storage?: StorageLike,
  ) {
    this.store = storage ?? defaultStorage();
    this.cached = this.load();
  }

  load(): T {
    try {
      const raw = this.store.getItem(this.key);
      if (!raw) return { ...this.defaults };
      const parsed = JSON.parse(raw) as { v?: number; data?: Partial<T> };
      if (parsed.v !== this.version || !parsed.data || typeof parsed.data !== 'object') {
        return { ...this.defaults };
      }
      this.cached = { ...this.defaults, ...parsed.data };
      return { ...this.cached };
    } catch {
      return { ...this.defaults };
    }
  }

  get data(): T {
    return { ...this.cached };
  }

  save(patch: Partial<T>): T {
    this.cached = { ...this.cached, ...patch };
    try {
      this.store.setItem(this.key, JSON.stringify({ v: this.version, data: this.cached }));
    } catch {
      // Ignore quota errors cleanly
    }
    return { ...this.cached };
  }

  reset(): T {
    this.cached = { ...this.defaults };
    try {
      this.store.removeItem(this.key);
    } catch {
      // Ignore
    }
    return { ...this.cached };
  }
}
