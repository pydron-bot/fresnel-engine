/**
 * Fast 2D Grid Flow-Field Pathfinding (`FlowFieldGrid`) for Fresnel Engine (`v2.8.0`):
 *  - Routes dozens/hundreds of RTS units or arena bots around arbitrary walls, buildings, and cover
 *    with O(1) bilinear direction sampling per agent!
 *  - Supports direct obstacle rasterization from `CollisionWorld` or manual box/circle blockers,
 *    plus soft wall-repulsion margins so agents steer cleanly around corners without scraping.
 */
import type { CollisionWorld } from '../physics/collision';

export interface FlowFieldOptions {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
  cellSize?: number;
}

const DX_DIRS = [1, -1, 0, 0, 1, -1, 1, -1] as const;
const DZ_DIRS = [0, 0, 1, -1, 1, 1, -1, -1] as const;
const W_DIRS = [10, 10, 10, 10, 14, 14, 14, 14] as const;

export class FlowFieldGrid {
  readonly cols: number;
  readonly rows: number;
  readonly cellSize: number;
  readonly minX: number;
  readonly minZ: number;

  private readonly cost: Uint8Array;
  private readonly dist: Int32Array;
  private readonly dirX: Float32Array;
  private readonly dirZ: Float32Array;
  private readonly queue: Int32Array;
  private readonly inQueue: Uint8Array;

  constructor(opts: FlowFieldOptions) {
    this.cellSize = Math.max(0.5, opts.cellSize ?? 3.0);
    this.minX = opts.minX;
    this.minZ = opts.minZ;
    this.cols = Math.max(4, Math.ceil((opts.maxX - opts.minX) / this.cellSize));
    this.rows = Math.max(4, Math.ceil((opts.maxZ - opts.minZ) / this.cellSize));
    const n = this.cols * this.rows;
    this.cost = new Uint8Array(n);
    this.dist = new Int32Array(n);
    this.dirX = new Float32Array(n);
    this.dirZ = new Float32Array(n);
    this.queue = new Int32Array(n);
    this.inQueue = new Uint8Array(n);
    this.clearObstacles();
  }

  clearObstacles(): void {
    this.cost.fill(1);
  }

  worldToCell(x: number, z: number): { cx: number; cz: number } {
    const cx = Math.max(0, Math.min(this.cols - 1, Math.floor((x - this.minX) / this.cellSize)));
    const cz = Math.max(0, Math.min(this.rows - 1, Math.floor((z - this.minZ) / this.cellSize)));
    return { cx, cz };
  }

  /** Rasterize an impassable circular obstacle (plus soft 1-cell clearance ring). */
  addCircleObstacle(x: number, z: number, radius: number): void {
    const rPad = radius + this.cellSize * 0.55;
    const c0 = Math.max(0, Math.floor((x - rPad - this.minX) / this.cellSize));
    const c1 = Math.min(this.cols - 1, Math.floor((x + rPad - this.minX) / this.cellSize));
    const r0 = Math.max(0, Math.floor((z - rPad - this.minZ) / this.cellSize));
    const r1 = Math.min(this.rows - 1, Math.floor((z + rPad - this.minZ) / this.cellSize));
    for (let cz = r0; cz <= r1; cz++) {
      const wz = this.minZ + (cz + 0.5) * this.cellSize;
      for (let cx = c0; cx <= c1; cx++) {
        const wx = this.minX + (cx + 0.5) * this.cellSize;
        const d = Math.hypot(wx - x, wz - z);
        const idx = cz * this.cols + cx;
        if (d <= radius) this.cost[idx] = 255;
        else if (d <= rPad && this.cost[idx] < 255) this.cost[idx] = Math.max(this.cost[idx], 4);
      }
    }
  }

  /** Rasterize an axis-aligned box obstacle (plus soft margin). */
  addBoxObstacle(minX: number, minZ: number, maxX: number, maxZ: number, margin = 0.6): void {
    const c0 = Math.max(0, Math.floor((minX - margin - this.minX) / this.cellSize));
    const c1 = Math.min(this.cols - 1, Math.floor((maxX + margin - this.minX) / this.cellSize));
    const r0 = Math.max(0, Math.floor((minZ - margin - this.minZ) / this.cellSize));
    const r1 = Math.min(this.rows - 1, Math.floor((maxZ + margin - this.minZ) / this.cellSize));
    for (let cz = r0; cz <= r1; cz++) {
      const wz = this.minZ + (cz + 0.5) * this.cellSize;
      for (let cx = c0; cx <= c1; cx++) {
        const wx = this.minX + (cx + 0.5) * this.cellSize;
        const inside = wx >= minX && wx <= maxX && wz >= minZ && wz <= maxZ;
        const idx = cz * this.cols + cx;
        if (inside) this.cost[idx] = 255;
        else if (this.cost[idx] < 255) this.cost[idx] = Math.max(this.cost[idx], 4);
      }
    }
  }

  /** Rasterize every obstacle from a `CollisionWorld` automatically using cell-center radius queries. */
  bakeFromCollision(collision: CollisionWorld, agentRadius = 0.65, tags?: readonly string[]): void {
    this.clearObstacles();
    for (let cz = 0; cz < this.rows; cz++) {
      const wz = this.minZ + (cz + 0.5) * this.cellSize;
      for (let cx = 0; cx < this.cols; cx++) {
        const wx = this.minX + (cx + 0.5) * this.cellSize;
        const hits = collision.queryRadius(wx, wz, agentRadius, tags);
        if (hits.length > 0) {
          this.cost[cz * this.cols + cx] = 255;
        }
      }
    }
  }

  /** Build the integration distance field & 8-neighbor flow vectors pointing toward `(goalX, goalZ)`. */
  computeField(goalX: number, goalZ: number): void {
    const n = this.cols * this.rows;
    const INF = 1e9 | 0;
    this.dist.fill(INF);
    this.inQueue.fill(0);

    const g = this.worldToCell(goalX, goalZ);
    const startIdx = g.cz * this.cols + g.cx;
    this.dist[startIdx] = 0;

    // Circular SPFA ring buffer + inQueue flag: weighted soft margins (cost=4) can relax cells
    // more than once without ever overflowing the queue or dropping reachable cells.
    let head = 0;
    let tail = 0;
    let count = 0;
    this.queue[tail] = startIdx;
    tail = (tail + 1) % n;
    count++;
    this.inQueue[startIdx] = 1;

    while (count > 0) {
      const idx = this.queue[head++];
      if (head === n) head = 0;
      count--;
      this.inQueue[idx] = 0;
      const cz = (idx / this.cols) | 0;
      const cx = idx - cz * this.cols;
      const baseD = this.dist[idx];

      for (let k = 0; k < 8; k++) {
        const nx = cx + DX_DIRS[k];
        const nz = cz + DZ_DIRS[k];
        if (nx < 0 || nx >= this.cols || nz < 0 || nz >= this.rows) continue;
        const nIdx = nz * this.cols + nx;
        const c = this.cost[nIdx];
        if (c >= 255) continue;
        // Prevent diagonal corner cutting through impassable walls
        if (k >= 4) {
          if (this.cost[cz * this.cols + nx] >= 255 || this.cost[nz * this.cols + cx] >= 255) continue;
        }
        const nd = baseD + W_DIRS[k] * c;
        if (nd < this.dist[nIdx]) {
          this.dist[nIdx] = nd;
          if (!this.inQueue[nIdx]) {
            this.queue[tail++] = nIdx;
            if (tail === n) tail = 0;
            count++;
            this.inQueue[nIdx] = 1;
          }
        }
      }
    }

    // Derive unit flow vectors from lowest-cost neighbor (gradient descent)
    for (let cz = 0; cz < this.rows; cz++) {
      for (let cx = 0; cx < this.cols; cx++) {
        const idx = cz * this.cols + cx;
        if (this.dist[idx] >= INF) {
          this.dirX[idx] = 0;
          this.dirZ[idx] = 0;
          continue;
        }
        let bestD = this.dist[idx];
        let bx = 0;
        let bz = 0;
        for (let k = 0; k < 8; k++) {
          const nx = cx + DX_DIRS[k];
          const nz = cz + DZ_DIRS[k];
          if (nx < 0 || nx >= this.cols || nz < 0 || nz >= this.rows) continue;
          const nd = this.dist[nz * this.cols + nx];
          if (nd < bestD) {
            bestD = nd;
            bx = DX_DIRS[k];
            bz = DZ_DIRS[k];
          }
        }
        const len = Math.hypot(bx, bz);
        this.dirX[idx] = len > 0 ? bx / len : 0;
        this.dirZ[idx] = len > 0 ? bz / len : 0;
      }
    }
  }

  /** Sample smooth unit movement direction at world `(x, z)` in O(1) time. */
  sample(x: number, z: number): { x: number; z: number } {
    const fx = (x - this.minX) / this.cellSize - 0.5;
    const fz = (z - this.minZ) / this.cellSize - 0.5;
    const x0 = Math.max(0, Math.min(this.cols - 1, Math.floor(fx)));
    const z0 = Math.max(0, Math.min(this.rows - 1, Math.floor(fz)));
    const x1 = Math.min(this.cols - 1, x0 + 1);
    const z1 = Math.min(this.rows - 1, z0 + 1);
    const tx = Math.max(0, Math.min(1, fx - x0));
    const tz = Math.max(0, Math.min(1, fz - z0));

    const i00 = z0 * this.cols + x0;
    const i10 = z0 * this.cols + x1;
    const i01 = z1 * this.cols + x0;
    const i11 = z1 * this.cols + x1;

    const vx =
      (this.dirX[i00] * (1 - tx) + this.dirX[i10] * tx) * (1 - tz) +
      (this.dirX[i01] * (1 - tx) + this.dirX[i11] * tx) * tz;
    const vz =
      (this.dirZ[i00] * (1 - tx) + this.dirZ[i10] * tx) * (1 - tz) +
      (this.dirZ[i01] * (1 - tx) + this.dirZ[i11] * tx) * tz;

    const len = Math.hypot(vx, vz);
    if (len < 1e-4) {
      const c = this.worldToCell(x, z);
      const ci = c.cz * this.cols + c.cx;
      return { x: this.dirX[ci], z: this.dirZ[ci] };
    }
    return { x: vx / len, z: vz / len };
  }

  /** Returns `true` if cell `(x, z)` is marked impassable. */
  isBlocked(x: number, z: number): boolean {
    const c = this.worldToCell(x, z);
    return this.cost[c.cz * this.cols + c.cx] >= 255;
  }

  /** Weighted integration distance at world `(x, z)` (`Infinity` if blocked or unreachable from last goal). */
  distanceAt(x: number, z: number): number {
    const c = this.worldToCell(x, z);
    const d = this.dist[c.cz * this.cols + c.cx];
    return d >= (1e9 | 0) ? Infinity : d;
  }

  /** Returns `true` if world `(x, z)` can reach the last `computeField` goal. */
  isReachable(x: number, z: number): boolean {
    return Number.isFinite(this.distanceAt(x, z));
  }
}
