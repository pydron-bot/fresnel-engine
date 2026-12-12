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

export class RoadGraph {
  readonly nodes: RoadNode[] = [];
  readonly edges: RoadEdge[] = [];
  readonly outgoing = new Map<number, RoadEdge[]>();
  signalCycleSec = 14.0;

  addNode(x: number, z: number, hasSignal = true, phaseOffset = 0): RoadNode {
    const node: RoadNode = { id: this.nodes.length, x, z, hasSignal, phaseOffset };
    this.nodes.push(node);
    this.outgoing.set(node.id, []);
    return node;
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

  nearestNode(x: number, z: number): RoadNode | null {
    let best: RoadNode | null = null;
    let bestD2 = Infinity;
    for (const n of this.nodes) {
      const dx = n.x - x;
      const dz = n.z - z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = n;
      }
    }
    return best;
  }

  /** Exact A* shortest path returning ordered node IDs from `startId` to `goalId`. */
  findPath(startId: number, goalId: number): number[] {
    if (startId === goalId) return [startId];
    const goal = this.nodes[goalId];
    if (!this.nodes[startId] || !goal) return [];

    const open = new Set<number>([startId]);
    const cameFrom = new Map<number, number>();
    const gScore = new Map<number, number>([[startId, 0]]);
    const fScore = new Map<number, number>([
      [startId, Math.hypot(goal.x - this.nodes[startId].x, goal.z - this.nodes[startId].z)],
    ]);

    while (open.size > 0) {
      let current = -1;
      let bestF = Infinity;
      for (const id of open) {
        const f = fScore.get(id) ?? Infinity;
        if (f < bestF) {
          bestF = f;
          current = id;
        }
      }
      if (current === goalId) {
        const path: number[] = [current];
        let cur = current;
        while (cameFrom.has(cur)) {
          cur = cameFrom.get(cur)!;
          path.push(cur);
        }
        return path.reverse();
      }
      open.delete(current);
      const curG = gScore.get(current) ?? Infinity;
      for (const edge of this.outgoing.get(current) ?? []) {
        const tentative = curG + edge.length;
        if (tentative < (gScore.get(edge.to) ?? Infinity)) {
          cameFrom.set(edge.to, current);
          gScore.set(edge.to, tentative);
          const n = this.nodes[edge.to];
          fScore.set(edge.to, tentative + Math.hypot(goal.x - n.x, goal.z - n.z));
          open.add(edge.to);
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
