/**
 * Generic asynchronous tile streaming (7.55).
 *
 * Engine-side and asset-agnostic: the caller supplies `load`, `mount` and
 * `unmount`; this class decides what to load, when to mount and what to drop.
 * Call `update()` once per frame with the currently wanted tiles, highest
 * priority first. Loads are asynchronous, but `mount` / `unmount` only ever run
 * synchronously inside `update()` (or `dispose()`), never from a promise
 * callback, so a finished load can never mount a tile the caller no longer wants.
 */

export interface TileRequest {
  readonly id: string;
  readonly lod: number;
}

export interface TileStreamOptions<T> {
  /** Fetch/decode a tile. Must honour `signal` where it can; results of aborted loads are discarded regardless. */
  readonly load: (id: string, signal: AbortSignal) => Promise<T>;
  /** Add the tile to the scene at `lod`. Called synchronously from `update()`. */
  readonly mount: (id: string, data: T, lod: number) => void;
  /** Remove the tile from the scene. Called synchronously from `update()` / `dispose()`. */
  readonly unmount: (id: string) => void;
  /** Maximum simultaneous in-flight loads. Default 4, minimum 1. */
  readonly concurrency?: number;
  /** Maximum simultaneously mounted tiles. Default 256, minimum 1. */
  readonly capacity?: number;
}

interface MountedTile<T> {
  readonly data: T;
  lod: number;
  rank: number;
}

interface LoadingTile {
  readonly controller: AbortController;
}

interface FailedTile {
  failures: number;
  retryAt: number;
}

const DEFAULT_CONCURRENCY = 4;
const DEFAULT_CAPACITY = 256;
const MAX_BACKOFF_EXPONENT = 6;

function sanitizeLimit(value: number | undefined, fallback: number): number {
  if (value === undefined || Number.isNaN(value)) return fallback;
  if (value === Infinity) return Infinity;
  return Math.max(1, Math.floor(value));
}

function sanitizeBudget(value: number): number {
  if (Number.isNaN(value) || value <= 0) return 0;
  return value === Infinity ? Infinity : Math.floor(value);
}

export class TileStream<T> {
  private readonly loadFn: (id: string, signal: AbortSignal) => Promise<T>;
  private readonly mountFn: (id: string, data: T, lod: number) => void;
  private readonly unmountFn: (id: string) => void;
  private readonly concurrency: number;
  private readonly capacity: number;

  private readonly mounted = new Map<string, MountedTile<T>>();
  private readonly loading = new Map<string, LoadingTile>();
  private readonly ready = new Map<string, T>();
  private readonly failed = new Map<string, FailedTile>();
  private tick = 0;
  private disposed = false;

  constructor(options: TileStreamOptions<T>) {
    this.loadFn = options.load;
    this.mountFn = options.mount;
    this.unmountFn = options.unmount;
    this.concurrency = sanitizeLimit(options.concurrency, DEFAULT_CONCURRENCY);
    this.capacity = sanitizeLimit(options.capacity, DEFAULT_CAPACITY);
  }

  /** Number of currently mounted tiles. */
  get count(): number {
    return this.mounted.size;
  }

  /**
   * Reconcile with the wanted set. `wanted` is ordered by priority (earlier = more important);
   * the first occurrence of a duplicate id wins and entries with a non-finite `lod` are ignored.
   * At most `budget` tiles are mounted (or re-mounted for a LOD change) during this call.
   *
   * - Tiles missing from `wanted` are unmounted immediately and their loads aborted.
   * - Only the first `capacity` wanted tiles are loaded; the tail is ignored until it moves up.
   * - A mounted tile is evicted for a higher-priority ready tile only when the mount cap is
   *   reached, lowest priority (most distant) first.
   * - Failed loads are retried with exponential backoff (counted in `update` calls) while the
   *   tile stays wanted; a tile that leaves `wanted` forgets its failure history.
   */
  update(wanted: ReadonlyArray<TileRequest>, budget: number): void {
    if (this.disposed) return;
    this.tick++;
    const errors: unknown[] = [];
    let mountsLeft = sanitizeBudget(budget);

    const items: TileRequest[] = [];
    const ranks = new Map<string, number>();
    for (const w of wanted) {
      if (ranks.has(w.id) || !Number.isFinite(w.lod)) continue;
      ranks.set(w.id, items.length);
      items.push(w);
    }
    const inCut = (id: string): boolean => {
      const rank = ranks.get(id);
      return rank !== undefined && rank < this.capacity;
    };

    // Drop everything that is no longer wanted.
    for (const id of [...this.mounted.keys()]) {
      const rank = ranks.get(id);
      const tile = this.mounted.get(id);
      if (rank === undefined || tile === undefined) this.unmountTile(id, errors);
      else tile.rank = rank;
    }
    for (const [id, tile] of [...this.loading]) {
      if (!inCut(id)) {
        this.loading.delete(id);
        tile.controller.abort();
      }
    }
    for (const id of [...this.ready.keys()]) if (!inCut(id)) this.ready.delete(id);
    for (const id of [...this.failed.keys()]) if (!ranks.has(id)) this.failed.delete(id);

    // Walk the wanted set in priority order.
    const limit = Math.min(items.length, this.capacity);
    for (let i = 0; i < limit; i++) {
      const item = items[i];
      if (item === undefined) continue;
      const { id, lod } = item;

      const current = this.mounted.get(id);
      if (current !== undefined) {
        if (current.lod !== lod && mountsLeft > 0) {
          const data = current.data;
          this.unmountTile(id, errors);
          this.mountTile(id, data, lod, i);
          mountsLeft--;
        }
        continue;
      }

      if (this.ready.has(id)) {
        if (mountsLeft <= 0) continue;
        if (this.mounted.size >= this.capacity && !this.evictBelow(i, errors)) continue;
        const data = this.ready.get(id) as T;
        this.ready.delete(id);
        this.mountTile(id, data, lod, i);
        mountsLeft--;
        continue;
      }

      if (this.loading.has(id)) continue;
      const failure = this.failed.get(id);
      if (failure !== undefined && failure.retryAt > this.tick) continue;
      if (this.loading.size >= this.concurrency) continue;
      this.startLoad(id);
    }

    if (errors.length > 0) throw errors[0];
  }

  /** Abort all loads, unmount everything and ignore further updates. Idempotent. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const errors: unknown[] = [];
    for (const tile of this.loading.values()) tile.controller.abort();
    this.loading.clear();
    this.ready.clear();
    this.failed.clear();
    for (const id of [...this.mounted.keys()]) this.unmountTile(id, errors);
    if (errors.length > 0) throw errors[0];
  }

  private startLoad(id: string): void {
    const controller = new AbortController();
    const record: LoadingTile = { controller };
    this.loading.set(id, record);
    // `new Promise` also converts a synchronous throw from `load` into a rejection.
    new Promise<T>((resolve) => resolve(this.loadFn(id, controller.signal))).then(
      (data) => {
        if (this.disposed || this.loading.get(id) !== record) return; // aborted or superseded: discard
        this.loading.delete(id);
        this.failed.delete(id);
        this.ready.set(id, data);
      },
      () => {
        if (this.disposed || this.loading.get(id) !== record) return;
        this.loading.delete(id);
        const failures = (this.failed.get(id)?.failures ?? 0) + 1;
        this.failed.set(id, { failures, retryAt: this.tick + 2 ** Math.min(failures, MAX_BACKOFF_EXPONENT) });
      },
    );
  }

  private mountTile(id: string, data: T, lod: number, rank: number): void {
    try {
      this.mountFn(id, data, lod);
    } catch {
      // A tile that cannot mount is treated like a failed load: dropped, retried with backoff.
      const failures = (this.failed.get(id)?.failures ?? 0) + 1;
      this.failed.set(id, { failures, retryAt: this.tick + 2 ** Math.min(failures, MAX_BACKOFF_EXPONENT) });
      return;
    }
    this.mounted.set(id, { data, lod, rank });
  }

  private unmountTile(id: string, errors: unknown[]): void {
    this.mounted.delete(id);
    try {
      this.unmountFn(id);
    } catch (error) {
      errors.push(error);
    }
  }

  /** Unmount the lowest-priority mounted tile ranked strictly below `rank`. Returns false if none. */
  private evictBelow(rank: number, errors: unknown[]): boolean {
    let victim: string | undefined;
    let worst = rank;
    for (const [id, tile] of this.mounted) {
      if (tile.rank > worst) {
        worst = tile.rank;
        victim = id;
      }
    }
    if (victim === undefined) return false;
    this.unmountTile(victim, errors);
    return true;
  }
}
