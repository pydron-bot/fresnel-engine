/**
 * Which models are in GPU memory for a world. Every shown tile is a user that holds the models
 * its objects reference; the editor's model strip and the Play view are users too. A model loads
 * when its first user appears and is released, with its geometry, materials, textures and bytes,
 * once no user holds it. Release waits for the current task to finish, so an object moving from
 * one tile to another never reloads its model.
 */
export interface ModelHost {
  has(id: string): boolean;
  add(id: string, asset: { name: string; data: ArrayBuffer }): Promise<unknown>;
  remove(id: string): void;
}
export type ModelState = 'ready' | 'loading' | 'failed' | 'absent';
export interface ResidencyStats {
  loads: number;
  releases: number;
  failures: number;
  /** Most models resident at once. */
  peak: number;
}

export class ModelResidency {
  private readonly users = new Map<string, ReadonlySet<string>>();
  private readonly counts = new Map<string, number>();
  private readonly loading = new Map<string, Promise<void>>();
  /** Why a model could not be shown, by ID. Its objects show a placeholder meanwhile. */
  readonly failed = new Map<string, string>();
  readonly stats: ResidencyStats = { loads: 0, releases: 0, failures: 0, peak: 0 };
  private readonly listeners = new Set<(id: string, state: ModelState) => void>();
  private sweepQueued = false;
  private disposed = false;
  private active = 0;
  private readonly queue: (() => void)[] = [];
  constructor(
    private readonly host: ModelHost,
    private readonly fetch: (id: string) => Promise<{ name: string; data: ArrayBuffer }>,
    private readonly concurrency = 2,
  ) {}
  /** Called when a model becomes ready or fails, so views can swap placeholders. */
  subscribe(fn: (id: string, state: ModelState) => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  state(id: string): ModelState {
    if (this.host.has(id)) return 'ready';
    if (this.failed.has(id)) return 'failed';
    return this.loading.has(id) ? 'loading' : 'absent';
  }
  /** Models held by at least one user. */
  get held() {
    return [...this.counts.keys()];
  }
  get resident() {
    return this.held.filter((id) => this.host.has(id)).length;
  }
  /** Replace what `user` holds. An empty list lets go of everything. */
  use(user: string, ids: Iterable<string>) {
    if (this.disposed) return;
    const next = new Set(ids);
    for (const id of next) this.seen.add(id);
    const prev = this.users.get(user) ?? new Set<string>();
    if (next.size) this.users.set(user, next);
    else this.users.delete(user);
    for (const id of next)
      if (!prev.has(id)) {
        this.counts.set(id, (this.counts.get(id) ?? 0) + 1);
        this.load(id);
      }
    let dropped = false;
    for (const id of prev)
      if (!next.has(id)) {
        const n = (this.counts.get(id) ?? 1) - 1;
        if (n > 0) this.counts.set(id, n);
        else {
          this.counts.delete(id);
          dropped = true;
        }
      }
    if (dropped && !this.sweepQueued) {
      this.sweepQueued = true;
      queueMicrotask(() => this.sweep());
    }
  }
  /** Forget a failure and load again if the model is still needed, e.g. after a re-import. */
  retry(id: string) {
    this.failed.delete(id);
    if (this.counts.has(id)) this.load(id);
  }
  /** Resolves when no load is pending. */
  async settled() {
    while (this.loading.size || this.queue.length) await Promise.allSettled([...this.loading.values()]);
  }
  private load(id: string) {
    if (this.host.has(id) || this.loading.has(id) || this.failed.has(id)) return;
    const job = new Promise<void>((resolve) => this.queue.push(resolve))
      .then(async () => {
        if (this.disposed || !this.counts.has(id) || this.host.has(id)) return;
        const asset = await this.fetch(id);
        // Even a cache hit must leave the mounting task before parsing a GLB and rebuilding
        // its tiles. Let the stand-in render and cancel work if the user has moved on.
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        if (this.disposed || !this.counts.has(id) || this.host.has(id)) return;
        await this.host.add(id, asset);
        this.stats.loads++;
        if (this.disposed || !this.counts.has(id)) {
          // Released while it was loading: free it at once.
          this.host.remove(id);
          this.stats.releases++;
          return;
        }
        this.stats.peak = Math.max(this.stats.peak, this.resident);
        this.emit(id, 'ready');
      })
      .catch((e: unknown) => {
        if (this.disposed) return;
        this.stats.failures++;
        this.failed.set(id, (e as Error)?.message ?? String(e));
        this.emit(id, 'failed');
      })
      .finally(() => {
        this.loading.delete(id);
        this.active--;
        this.pump();
      });
    this.loading.set(id, job);
    this.pump();
  }
  private pump() {
    while (this.active < this.concurrency && this.queue.length) {
      this.active++;
      this.queue.shift()!();
    }
  }
  private emit(id: string, state: ModelState) {
    for (const fn of this.listeners) fn(id, state);
  }
  private sweep() {
    this.sweepQueued = false;
    for (const id of [...this.failed.keys()]) if (!this.counts.has(id)) this.failed.delete(id);
    if (this.disposed) return;
    // Anything loaded but unheld goes; models still loading are freed when they arrive.
    for (const id of this.knownResident())
      if (!this.counts.has(id)) {
        this.host.remove(id);
        this.stats.releases++;
      }
  }
  /** Every model a user has asked for since it was last released. */
  private readonly seen = new Set<string>();
  private knownResident() {
    const out = [...this.seen].filter((id) => this.host.has(id));
    for (const id of [...this.seen]) if (!this.counts.has(id) && !this.loading.has(id)) this.seen.delete(id);
    return out;
  }
  /** Release everything. Views must have removed their instances. */
  dispose() {
    this.disposed = true;
    for (const id of this.knownResident()) this.host.remove(id);
    this.users.clear();
    this.counts.clear();
    this.failed.clear();
    for (const run of this.queue.splice(0)) run();
  }
}
