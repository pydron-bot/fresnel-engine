import { planCells } from './spatial';

export interface CellSource<T> {
  /** Prepare detached data. Each successful load transfers ownership to the stream. */
  load(id: string, signal: AbortSignal): Promise<T>;
  /** Commit to the world on a tick. Return a matching unmount callback. */
  mount(id: string, data: T): () => void;
  /** Release detached data, including late responses after cancellation. */
  release(data: T): void;
  has?(id: string): boolean;
  onError?(id: string, error: unknown): void;
}

export interface StreamLimits {
  size: number;
  radius: number;
  /** Separate limits per tick for starts, mounts, and evictions. */
  budget: number;
  concurrency: number;
  retryTicks: number;
}
interface Request<T> {
  controller: AbortController;
  ready?: { value: T };
}

/** The extra ring retains resident cells only. No renderer changes happen in promise callbacks. */
export class CellStream<T> {
  private readonly live = new Map<string, { data: T; unmount: () => void }>();
  private readonly requests = new Map<string, Request<T>>();
  private readonly failures = new Map<string, number>();
  private clock = 0;
  private active = 0;
  private closed = false;
  private retiring = 0;
  // Canceled, prepared cells share the release budget with mounted cells.
  private readonly discarded: T[] = [];
  private readonly limits: StreamLimits;
  constructor(
    private readonly source: CellSource<T>,
    limits: StreamLimits,
  ) {
    this.limits = { ...limits };
    if (![limits.budget, limits.concurrency, limits.retryTicks].every((v) => Number.isSafeInteger(v) && v > 0))
      throw new RangeError('Invalid stream limits');
    planCells(0, 0, limits.size, limits.radius, new Set(), 0);
  }
  get stats() {
    return {
      retiring: this.retiring,
      resident: this.live.size,
      pending: this.requests.size,
      inFlight: this.active,
      failed: this.failures.size,
    };
  }
  has(id: string) {
    return this.live.has(id);
  }
  private fail(id: string, error: unknown) {
    this.failures.set(id, this.clock + this.limits.retryTicks);
    this.source.onError?.(id, error);
  }
  private cancel(id: string, request: Request<T>) {
    this.requests.delete(id);
    request.controller.abort();
    if (request.ready) this.discarded.push(request.ready.value);
  }
  private evict(id: string) {
    const item = this.live.get(id)!;
    this.live.delete(id);
    try {
      item.unmount();
    } finally {
      this.source.release(item.data);
    }
  }
  private async start(id: string) {
    const req: Request<T> = { controller: new AbortController() };
    this.requests.set(id, req);
    this.active++;
    try {
      const data = await this.source.load(id, req.controller.signal);
      if (this.requests.get(id) === req) req.ready = { value: data };
      else this.source.release(data);
    } catch (error) {
      if (this.requests.get(id) === req) {
        this.requests.delete(id);
        this.fail(id, error);
      }
    } finally {
      this.active--;
    }
  }
  tick(x: number, z: number) {
    if (this.closed) return;
    const { size, radius, budget, concurrency } = this.limits;
    const { load, evict } = planCells(x, z, size, radius, new Set(this.live.keys()), (radius * 2 + 1) ** 2);
    this.clock++;
    const wanted = new Set(load);
    for (const [id, r] of this.requests) if (!wanted.has(id)) this.cancel(id, r);
    for (const [id, retry] of this.failures) if (!wanted.has(id) || retry <= this.clock) this.failures.delete(id);
    let remaining = budget;
    while (remaining > 0 && this.discarded.length) {
      this.source.release(this.discarded.pop()!);
      remaining--;
    }
    for (const id of evict.slice(0, remaining)) this.evict(id);
    this.retiring = this.discarded.length + Math.max(0, evict.length - remaining);
    // Drain distant residents before admitting more. This bounds memory across repeated teleports.
    let mounts = this.retiring ? 0 : budget,
      starts = this.retiring ? 0 : budget;
    for (const id of load) {
      const r = this.requests.get(id);
      if (r?.ready && mounts > 0) {
        mounts--;
        this.requests.delete(id);
        const data = r.ready.value;
        try {
          this.live.set(id, { data, unmount: this.source.mount(id, data) });
        } catch (error) {
          this.source.release(data);
          this.fail(id, error);
        }
      } else if (
        !r &&
        starts > 0 &&
        this.active < concurrency &&
        this.requests.size < concurrency &&
        !this.failures.has(id) &&
        (!this.source.has || this.source.has(id))
      ) {
        starts--;
        void this.start(id);
      }
    }
  }
  invalidate(id: string) {
    const req = this.requests.get(id);
    if (req) this.cancel(id, req);
    if (this.live.has(id)) this.evict(id);
    this.failures.delete(id);
  }
  dispose() {
    this.retiring = 0;
    if (this.closed) return;
    this.closed = true;
    for (const [id, req] of this.requests) this.cancel(id, req);
    while (this.discarded.length) this.source.release(this.discarded.pop()!);
    for (const id of this.live.keys()) this.evict(id);
    this.failures.clear();
  }
}
