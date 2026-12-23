/**
 * Allocation-free 2D spatial hash (`SpatialHash2D`) for neighbour queries among many agents
 * (pedestrian separation, local avoidance). Rebuild once per frame in O(n); each radius query only
 * visits the 3x3 cells around the point, so crowd separation stays O(n) instead of O(n^2).
 */
import { steerSeparation, type Vec2 } from './steering';

export class SpatialHash2D<T extends Vec2 = Vec2> {
  private head = new Int32Array(0);
  private next = new Int32Array(0);
  private mask = 0;
  private items: readonly T[] = [];
  private readonly buckets = new Int32Array(9);
  private readonly scratch: T[] = [];

  /** `cellSize` should be >= the largest query radius. */
  constructor(readonly cellSize: number) {}

  private hash(ix: number, iz: number): number {
    return (Math.imul(ix, 73856093) ^ Math.imul(iz, 19349663)) & this.mask;
  }

  /** Re-index `items` (only those passing `include`, if given). Call once per frame before querying. */
  rebuild(items: readonly T[], include?: (item: T, index: number) => boolean): void {
    this.items = items;
    const n = items.length;
    let size = 16;
    while (size < n * 2) size <<= 1;
    if (this.head.length !== size) this.head = new Int32Array(size);
    if (this.next.length < n) this.next = new Int32Array(Math.max(n, 16));
    this.mask = size - 1;
    this.head.fill(-1);
    const inv = 1 / this.cellSize;
    for (let i = 0; i < n; i++) {
      const it = items[i];
      if (include && !include(it, i)) continue;
      const h = this.hash(Math.floor(it.x * inv), Math.floor(it.z * inv));
      this.next[i] = this.head[h];
      this.head[h] = i;
    }
  }

  /** Collects every indexed item within `radius` of `(x, z)` (except `exclude`) into `out` (cleared first). */
  queryInto(x: number, z: number, radius: number, out: T[], exclude?: T): T[] {
    out.length = this.gather(x, z, radius, out, exclude);
    return out;
  }

  /**
   * `queryInto` for a loop that asks for every agent every step: writes them to the front of `out` and returns how
   * many. What else is in `out` is left there, since emptying an array gives its memory back and filling it asks again.
   */
  gather(x: number, z: number, radius: number, out: T[], exclude?: T): number {
    if (this.mask === 0) return 0;
    let n = 0;
    const inv = 1 / this.cellSize;
    const cx = Math.floor(x * inv);
    const cz = Math.floor(z * inv);
    const r2 = radius * radius;
    let nb = 0;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const h = this.hash(cx + dx, cz + dz);
        // Two neighbouring cells may collide into one bucket: walk each bucket only once.
        let dup = false;
        for (let k = 0; k < nb; k++) if (this.buckets[k] === h) { dup = true; break; }
        if (dup) continue;
        this.buckets[nb++] = h;
        for (let i = this.head[h]; i >= 0; i = this.next[i]) {
          const it = this.items[i];
          if (it === exclude) continue;
          const ox = it.x - x;
          const oz = it.z - z;
          if (ox * ox + oz * oz <= r2) out[n++] = it;
        }
      }
    }
    return n;
  }

  /**
   * `steerSeparation` against indexed neighbours of `self` within `radius` (self excluded).
   * Returns a repulsion velocity `{x, z}` (zero when nobody is close).
   */
  separation(self: T, radius: number, strength: number): Vec2 {
    const near = this.queryInto(self.x, self.z, radius, this.scratch, self);
    if (near.length === 0) return { x: 0, z: 0 };
    return steerSeparation(self.x, self.z, near, radius, strength);
  }
}
