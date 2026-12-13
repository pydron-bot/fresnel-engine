/**
 * Directed Road Network, Traffic Signal Controller & A* Router (`RoadGraph`) for Fresnel Engine:
 *  - Supports procedural city grids (`RoadGraph.createGrid`) or custom road graphs
 *  - Synchronized North-South / East-West intersection signal cycles ('green' | 'yellow' | 'red')
 *  - Fast A* shortest-path route solver for GPS navigation, AI traffic & pursuit vehicles
 */
export type SignalState = 'green' | 'yellow' | 'red';

export interface RoadNode {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly hasSignal: boolean;
  readonly phaseOffset: number;
}

export interface RoadEdge {
  readonly id: number;
  readonly from: number;
  readonly to: number;
  readonly length: number;
  readonly dx: number; // unit direction X
  readonly dz: number; // unit direction Z
  readonly speedLimit: number;
  readonly roadWidth: number;
}

export interface GridRoadOptions {
  cols?: number;       // number of north-south avenues (default 5)
  rows?: number;       // number of east-west streets (default 5)
  spacing?: number;    // block pitch in meters (default 44)
  roadWidth?: number;  // full asphalt width in meters (default 11)
  speedLimit?: number; // m/s (default 13.5)
}

export interface NetworkNodeInput {
  id: string;
  x: number;
  z: number;
  control?: string;
}

export interface NetworkEdgeInput {
  a: string;
  b: string;
  width?: number;
  major?: boolean;
}

/**
 * Binary min-heap of A* open-set entries ordered by `(f, seq)`. `seq` is the order in which a node
 * (re-)entered the open set, which reproduces the exact tie-breaking of the original linear scan over
 * an insertion-ordered `Set` (first-inserted node wins among equal `f`).
 */
class OpenHeap {
  private readonly ids: number[] = [];
  private readonly fs: number[] = [];
  private readonly seqs: number[] = [];

  get size(): number {
    return this.ids.length;
  }

  private less(i: number, j: number): boolean {
    return this.fs[i] < this.fs[j] || (this.fs[i] === this.fs[j] && this.seqs[i] < this.seqs[j]);
  }

  private swap(i: number, j: number): void {
    const id = this.ids[i], f = this.fs[i], sq = this.seqs[i];
    this.ids[i] = this.ids[j]; this.fs[i] = this.fs[j]; this.seqs[i] = this.seqs[j];
    this.ids[j] = id; this.fs[j] = f; this.seqs[j] = sq;
  }

  push(id: number, f: number, seq: number): void {
    this.ids.push(id);
    this.fs.push(f);
    this.seqs.push(seq);
    let i = this.ids.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!this.less(i, parent)) break;
      this.swap(i, parent);
      i = parent;
    }
  }

  /** Pops the minimum entry into `out` (`[id, f]`). */
  pop(out: [number, number]): void {
    out[0] = this.ids[0];
    out[1] = this.fs[0];
    const last = this.ids.length - 1;
    this.swap(0, last);
    this.ids.pop();
    this.fs.pop();
    this.seqs.pop();
    let i = 0;
    const n = this.ids.length;
    for (;;) {
      const l = i * 2 + 1;
      const r = l + 1;
      let m = i;
      if (l < n && this.less(l, m)) m = l;
      if (r < n && this.less(r, m)) m = r;
      if (m === i) break;
      this.swap(i, m);
      i = m;
    }
  }
}

export class RoadGraph {
  readonly nodes: RoadNode[] = [];
  readonly edges: RoadEdge[] = [];
  readonly outgoing = new Map<number, RoadEdge[]>();
  signalCycleSec = 14.0;

  /** Lazily built uniform grid over node positions for `nearestNode` (rebuilt after `addNode`). */
  private nodeGrid: { minX: number; minZ: number; cell: number; w: number; h: number; cells: number[][] } | null = null;

  addNode(x: number, z: number, hasSignal = true, phaseOffset = 0): RoadNode {
    const node: RoadNode = { id: this.nodes.length, x, z, hasSignal, phaseOffset };
    this.nodes.push(node);
    this.outgoing.set(node.id, []);
    this.nodeGrid = null;
    return node;
  }

  /** The opposite-direction twin of `edge` (`to -> from`), if the road is two-way. */
  reverseOf(edge: RoadEdge): RoadEdge | null {
    for (const e of this.outgoing.get(edge.to) ?? []) {
      if (e.to === edge.from) return e;
    }
    return null;
  }

  addEdge(from: number, to: number, speedLimit = 13.5, roadWidth = 11): RoadEdge {
    const a = this.nodes[from];
    const b = this.nodes[to];
    if (!a || !b) throw new Error(`RoadGraph.addEdge: invalid node ${from} -> ${to}`);
    const vx = b.x - a.x;
    const vz = b.z - a.z;
    const length = Math.max(0.01, Math.hypot(vx, vz));
    const edge: RoadEdge = {
      id: this.edges.length,
      from,
      to,
      length,
      dx: vx / length,
      dz: vz / length,
      speedLimit,
      roadWidth,
    };
    this.edges.push(edge);
    this.outgoing.get(from)!.push(edge);
    return edge;
  }

  addBidirectional(a: number, b: number, speedLimit = 13.5, roadWidth = 11): [RoadEdge, RoadEdge] {
    return [this.addEdge(a, b, speedLimit, roadWidth), this.addEdge(b, a, speedLimit, roadWidth)];
  }

  /** Build a centered rectangular city avenue grid with staggered traffic signal phases. */
  static createGrid(opts: GridRoadOptions = {}): RoadGraph {
    const cols = Math.max(2, opts.cols ?? 5);
    const rows = Math.max(2, opts.rows ?? 5);
    const spacing = opts.spacing ?? 44;
    const roadWidth = opts.roadWidth ?? 11;
    const speedLimit = opts.speedLimit ?? 13.5;

    const g = new RoadGraph();
    const ox = -((cols - 1) * spacing) * 0.5;
    const oz = -((rows - 1) * spacing) * 0.5;

    const gridIds: number[][] = [];
    for (let r = 0; r < rows; r++) {
      const rowIds: number[] = [];
      for (let c = 0; c < cols; c++) {
        const interior = r > 0 && r < rows - 1 && c > 0 && c < cols - 1;
        const phase = ((r + c) % 2) * (g.signalCycleSec * 0.5);
        rowIds.push(g.addNode(ox + c * spacing, oz + r * spacing, interior || (r + c) % 2 === 0, phase).id);
      }
      gridIds.push(rowIds);
    }

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (c + 1 < cols) g.addBidirectional(gridIds[r][c], gridIds[r][c + 1], speedLimit, roadWidth);
        if (r + 1 < rows) g.addBidirectional(gridIds[r][c], gridIds[r + 1][c], speedLimit, roadWidth);
      }
    }
    return g;
  }

  /** Build a RoadGraph from an arbitrary map file's string-keyed nodes and undirected/bidirectional edges. */
  static fromNetwork(nodes: readonly NetworkNodeInput[], edges: readonly NetworkEdgeInput[]): RoadGraph {
    const g = new RoadGraph();
    const idMap = new Map<string, number>();
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const hasSig = n.control === 'signal';
      const phase = ((Math.round(n.x / 64) + Math.round(n.z / 64)) & 1) * (g.signalCycleSec * 0.5);
      const added = g.addNode(n.x, n.z, hasSig, phase);
      idMap.set(n.id, added.id);
    }
    for (let i = 0; i < edges.length; i++) {
      const e = edges[i];
      const ia = idMap.get(e.a);
      const ib = idMap.get(e.b);
      if (ia === undefined || ib === undefined || ia === ib) continue;
      const spd = e.major ? 16.5 : 13.0;
      const w = e.width ?? 16;
      g.addBidirectional(ia, ib, spd, w);
    }
    return g;
  }

  /**
   * Right-hand lane world position along an edge for progress `t` in [0, 1].
   * Right normal of (dx, dz) in Three.js XZ plane is (-dz, dx).
   */
  lanePosition(edge: RoadEdge, t: number, laneOffset = 2.6): { x: number; z: number } {
    const a = this.nodes[edge.from];
    const b = this.nodes[edge.to];
    const rx = -edge.dz;
    const rz = edge.dx;
    return {
      x: a.x + (b.x - a.x) * t + rx * laneOffset,
      z: a.z + (b.z - a.z) * t + rz * laneOffset,
    };
  }

  /**
   * Traffic signal state at `nodeId` for an incoming vehicle traveling along `(dx, dz)`.
   */
  getSignalState(nodeId: number, dx: number, dz: number, simTime: number): SignalState {
    const node = this.nodes[nodeId];
    if (!node || !node.hasSignal) return 'green';
    const cycle = this.signalCycleSec;
    const half = cycle * 0.5;
    const yellow = 1.6;
    const t = ((simTime + node.phaseOffset) % cycle + cycle) % cycle;
    const nsAxis = Math.abs(dz) >= Math.abs(dx);
    if (nsAxis) {
      if (t < half - yellow) return 'green';
      if (t < half) return 'yellow';
      return 'red';
    }
    if (t < half) return 'red';
    if (t < cycle - yellow) return 'green';
    return 'yellow';
  }

  private buildNodeGrid(): NonNullable<RoadGraph['nodeGrid']> {
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (const n of this.nodes) {
      if (n.x < minX) minX = n.x;
      if (n.x > maxX) maxX = n.x;
      if (n.z < minZ) minZ = n.z;
      if (n.z > maxZ) maxZ = n.z;
    }
    const spanX = Math.max(1e-3, maxX - minX);
    const spanZ = Math.max(1e-3, maxZ - minZ);
    // ~2 nodes per cell on average, capped so tiny or degenerate graphs stay a single cell.
    const cell = Math.max(1e-3, Math.sqrt((spanX * spanZ * 2) / Math.max(1, this.nodes.length)), Math.max(spanX, spanZ) / 256);
    const w = Math.max(1, Math.ceil(spanX / cell) + 1);
    const h = Math.max(1, Math.ceil(spanZ / cell) + 1);
    const cells: number[][] = Array.from({ length: w * h }, () => []);
    for (const n of this.nodes) {
      const cx = Math.min(w - 1, Math.floor((n.x - minX) / cell));
      const cz = Math.min(h - 1, Math.floor((n.z - minZ) / cell));
      cells[cz * w + cx].push(n.id);
    }
    return { minX, minZ, cell, w, h, cells };
  }

  /** Nearest node to `(x, z)` (ties -> lowest id, identical to a linear scan) via an expanding ring grid search. */
  nearestNode(x: number, z: number): RoadNode | null {
    if (this.nodes.length === 0) return null;
    const grid = (this.nodeGrid ??= this.buildNodeGrid());
    const { minX, minZ, cell, w, h, cells } = grid;
    const qx = Math.min(w - 1, Math.max(0, Math.floor((x - minX) / cell)));
    const qz = Math.min(h - 1, Math.max(0, Math.floor((z - minZ) / cell)));
    let best = -1;
    let bestD2 = Infinity;
    const maxRing = Math.max(w, h);
    for (let ring = 0; ring <= maxRing; ring++) {
      const x0 = qx - ring, x1 = qx + ring, z0 = qz - ring, z1 = qz + ring;
      for (let cz = z0; cz <= z1; cz++) {
        if (cz < 0 || cz >= h) continue;
        const edgeRow = cz === z0 || cz === z1;
        for (let cx = x0; cx <= x1; cx += edgeRow ? 1 : x1 - x0 || 1) {
          if (cx < 0 || cx >= w) continue;
          for (const id of cells[cz * w + cx]) {
            const n = this.nodes[id];
            const dx = n.x - x;
            const dz = n.z - z;
            const d2 = dx * dx + dz * dz;
            if (d2 < bestD2 || (d2 === bestD2 && id < best)) {
              bestD2 = d2;
              best = id;
            }
          }
        }
      }
      // Any node in ring r+1 or beyond is at least `ring * cell` away from the query point.
      if (best >= 0 && Math.sqrt(bestD2) < ring * cell) break;
    }
    return best >= 0 ? this.nodes[best] : null;
  }

  /**
   * Exact A* shortest path returning ordered node IDs from `startId` to `goalId`.
   * Binary-heap open set (O((V + E) log V)); results and tie-breaking match the original linear-scan version.
   */
  findPath(startId: number, goalId: number): number[] {
    if (startId === goalId) return [startId];
    const goal = this.nodes[goalId];
    if (!this.nodes[startId] || !goal) return [];

    const cameFrom = new Map<number, number>();
    const gScore = new Map<number, number>([[startId, 0]]);
    const fScore = new Map<number, number>();
    /** Nodes currently in the open set -> their insertion sequence number. */
    const openSeq = new Map<number, number>();
    const heap = new OpenHeap();
    let seq = 0;
    const startF = Math.hypot(goal.x - this.nodes[startId].x, goal.z - this.nodes[startId].z);
    fScore.set(startId, startF);
    openSeq.set(startId, seq);
    heap.push(startId, startF, seq++);
    const top: [number, number] = [0, 0];

    while (heap.size > 0) {
      heap.pop(top);
      const current = top[0];
      // Lazy deletion: skip entries for closed nodes or superseded (stale) f values.
      if (!openSeq.has(current) || top[1] !== fScore.get(current)) continue;
      if (current === goalId) {
        const path: number[] = [current];
        let cur = current;
        while (cameFrom.has(cur)) {
          cur = cameFrom.get(cur)!;
          path.push(cur);
        }
        return path.reverse();
      }
      openSeq.delete(current);
      const curG = gScore.get(current) ?? Infinity;
      for (const edge of this.outgoing.get(current) ?? []) {
        const tentative = curG + edge.length;
        if (tentative < (gScore.get(edge.to) ?? Infinity)) {
          cameFrom.set(edge.to, current);
          gScore.set(edge.to, tentative);
          const n = this.nodes[edge.to];
          const f = tentative + Math.hypot(goal.x - n.x, goal.z - n.z);
          fScore.set(edge.to, f);
          let sq = openSeq.get(edge.to);
          if (sq === undefined) {
            sq = seq++;
            openSeq.set(edge.to, sq);
          }
          heap.push(edge.to, f, sq);
        }
      }
    }
    return [];
  }

  /** Route world points between arbitrary `(sx, sz)` and `(gx, gz)` coordinates. */
  findRoutePoints(sx: number, sz: number, gx: number, gz: number): { x: number; z: number }[] {
    const a = this.nearestNode(sx, sz);
    const b = this.nearestNode(gx, gz);
    if (!a || !b) return [];
    return this.findPath(a.id, b.id).map((id) => ({ x: this.nodes[id].x, z: this.nodes[id].z }));
  }
}
