import { planCells } from './spatial';

export type WorldLevel = 0 | 1 | 2;
export interface WorldCost {
  readonly bytes: number;
  readonly triangles: number;
}
export interface WorldTile {
  readonly id: string;
  /** Absolute integer grid coordinates, unaffected by origin changes. */
  readonly x: number;
  readonly z: number;
  readonly level: WorldLevel;
}
export interface WorldLodLimits extends WorldCost {
  readonly size: number;
  readonly radius: number;
  readonly near: number;
  readonly middle: number;
  readonly tiles: number;
  readonly builds: number;
  readonly releases: number;
}
export interface WorldLodSource<T> {
  /** Conservative resident costs, finest first. Include every per-tile allocation. */
  costs: readonly [WorldCost, WorldCost, WorldCost];
  /** Create resources synchronously. On failure release partial allocations before throwing. */
  build(tile: WorldTile): T;
  release(resource: T, tile: WorldTile): void;
  onError?(error: unknown, tile: WorldTile): void;
}
type Entry<T> = { tile: WorldTile; resource: T };
const empty = new Set<string>();

/**
 * Nearest-first procedural world residency. Reserve coarse coverage before upgrading
 * individual tiles. Replacement releases the old level before allocating the next.
 * Budgeting uses declared costs, so the host must keep each tile within its envelope.
 */
export class WorldLod<T> {
  readonly limits: Readonly<WorldLodLimits>;
  private readonly costs: WorldCost[];
  private live = new Map<string, Entry<T>>();
  private wanted = new Map<string, WorldTile>();
  private retry = new Map<string, number>();
  private bytes = 0;
  private triangles = 0;
  private cx = NaN;
  private cz = NaN;
  private frame = 0;
  private closed = false;
  private builds = 0;
  private releases = 0;
  private levels = [0, 0, 0];
  constructor(
    private source: WorldLodSource<T>,
    limits: WorldLodLimits,
  ) {
    this.limits = Object.freeze({ ...limits });
    this.costs = source.costs.map((c) => ({ ...c }));
    const { size, radius, near, middle, bytes, triangles, tiles, builds, releases } = limits;
    planCells(0, 0, size, radius, empty, 0);
    if (
      ![bytes, triangles, tiles, builds, releases].every((n) => Number.isSafeInteger(n) && n > 0) ||
      ![near, middle].every((n) => Number.isSafeInteger(n) && n >= 0) ||
      near > middle ||
      middle > radius
    )
      throw RangeError('Invalid world limits');
    let lastBytes = Infinity,
      lastTriangles = Infinity;
    if (this.costs.length !== 3) throw RangeError('Expected three world levels');
    for (const c of this.costs) {
      if (
        ![c.bytes, c.triangles].every((n) => Number.isSafeInteger(n) && n > 0) ||
        c.bytes > lastBytes ||
        c.triangles > lastTriangles
      )
        throw RangeError('Invalid world cost order');
      lastBytes = c.bytes;
      lastTriangles = c.triangles;
    }
    if (lastBytes > bytes || lastTriangles > triangles) throw RangeError('World budget cannot fit a coarse tile');
  }
  get stats() {
    const size = this.limits.size;
    return {
      originX: this.frame ? this.cx * size : 0,
      originZ: this.frame ? this.cz * size : 0,
      wanted: this.wanted.size,
      resident: this.live.size,
      bytes: this.bytes,
      triangles: this.triangles,
      levels: [...this.levels],
      builds: this.builds,
      releases: this.releases,
      failed: this.retry.size,
    };
  }
  /** Position resources relative to the current origin. Stale tiles awaiting release must be hidden. */
  visit(fn: (resource: T, tile: WorldTile, x: number, z: number, visible: boolean) => void) {
    for (const { tile, resource } of this.live.values())
      fn(
        resource,
        tile,
        (tile.x - this.cx) * this.limits.size,
        (tile.z - this.cz) * this.limits.size,
        this.wanted.has(tile.id),
      );
  }
  private plan(x: number, z: number) {
    const { size, radius, near, middle, tiles } = this.limits;
    const cx = Math.floor(x / size),
      cz = Math.floor(z / size);
    if (cx === this.cx && cz === this.cz) return;
    const base = this.costs[2];
    const capacity = Math.min(
      tiles,
      Math.floor(this.limits.bytes / base.bytes),
      Math.floor(this.limits.triangles / base.triangles),
    );
    const ids = planCells(x, z, size, radius, empty, capacity).load;
    this.cx = cx;
    this.cz = cz;
    let bytes = this.limits.bytes - base.bytes * ids.length,
      triangles = this.limits.triangles - base.triangles * ids.length;
    this.wanted.clear();
    for (const id of ids) {
      const [ix, iz] = id.split(',').map(Number);
      const distance = Math.max(Math.abs(ix - cx), Math.abs(iz - cz));
      let level: WorldLevel = distance <= near ? 0 : distance <= middle ? 1 : 2;
      while (
        level < 2 &&
        (this.costs[level].bytes - base.bytes > bytes || this.costs[level].triangles - base.triangles > triangles)
      )
        level = level === 0 ? 1 : 2;
      bytes -= this.costs[level].bytes - base.bytes;
      triangles -= this.costs[level].triangles - base.triangles;
      this.wanted.set(id, Object.freeze({ id, x: ix, z: iz, level }));
    }
    for (const id of this.retry.keys()) if (!this.wanted.has(id)) this.retry.delete(id);
  }
  private drop({ tile, resource }: Entry<T>) {
    this.live.delete(tile.id);
    this.releases++;
    this.bytes -= this.costs[tile.level].bytes;
    this.triangles -= this.costs[tile.level].triangles;
    this.levels[tile.level]--;
    this.source.release(resource, tile);
  }
  tick(x: number, z: number) {
    if (this.closed) throw Error('World already disposed');
    this.plan(x, z);
    this.frame++;
    this.builds = this.releases = 0;
    const limits = this.limits;
    for (const [id, entry] of this.live) {
      if (this.releases >= limits.releases) break;
      if (!this.wanted.has(id)) this.drop(entry);
    }
    for (const tile of this.wanted.values()) {
      if (this.builds >= limits.builds) break;
      const old = this.live.get(tile.id);
      if (old?.tile.level === tile.level || (this.retry.get(tile.id) ?? 0) > this.frame) continue;
      const next = this.costs[tile.level];
      const oldCost = old && this.costs[old.tile.level];
      // A pending downgrade or stale release may need to free space first.
      if (
        this.bytes - (oldCost?.bytes ?? 0) + next.bytes > limits.bytes ||
        this.triangles - (oldCost?.triangles ?? 0) + next.triangles > limits.triangles ||
        (!old && this.live.size >= limits.tiles)
      )
        continue;
      if (old) {
        if (this.releases >= limits.releases) continue;
        this.drop(old);
      }
      this.builds++;
      try {
        const resource = this.source.build(tile);
        this.live.set(tile.id, { tile, resource });
        this.bytes += next.bytes;
        this.triangles += next.triangles;
        this.levels[tile.level]++;
        this.retry.delete(tile.id);
      } catch (error) {
        this.retry.set(tile.id, this.frame + 30);
        if (!this.source.onError) throw error;
        this.source.onError(error, tile);
      }
    }
    return this.stats;
  }
  dispose() {
    if (this.closed) return;
    this.closed = true;
    this.wanted.clear();
    this.retry.clear();
    const failures: unknown[] = [];
    for (const entry of this.live.values()) {
      try {
        this.drop(entry);
      } catch (error) {
        failures.push(error);
      }
    }
    if (failures.length) throw new AggregateError(failures, 'World release failed');
  }
}
