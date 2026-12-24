/**
 * Directed Road Network, Traffic Signal Controller & A* Router (`RoadGraph`) for Fresnel Engine:
 *  - Supports procedural city grids (`RoadGraph.createGrid`) or custom road graphs
 *  - Synchronized North-South / East-West intersection signal cycles ('green' | 'yellow' | 'red')
 *  - Fast A* shortest-path route solver for GPS navigation, AI traffic & pursuit vehicles
 */
import { hypot2 } from '../core/math2d';

export type SignalState = 'green' | 'yellow' | 'red';

export interface RoadNode {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly hasSignal: boolean;
  readonly phaseOffset: number;
  /** True for intermediate curve-sampling nodes (never a junction, signal, crossing, corner or spawn). */
  readonly shape?: boolean;
  /** The road is shut here: whoever drives up to it has to turn round (`RoadGraph.shut` goes on from it). */
  readonly closed?: boolean;
  /** A dead end only on this map: the road goes on to another. */
  readonly onward?: boolean;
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
  /** Optional road style tag from the map file (e.g. `'causeway'`, `'highway'`, `'gravel'`, `'dirt'`). */
  readonly style?: string;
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
  shape?: boolean;
  /** A dead end with a barrier across the road just short of it. One with a `link` has none: it goes on to another map. */
  barrier?: boolean;
  link?: string;
}

export interface NetworkEdgeInput {
  a: string;
  b: string;
  width?: number;
  major?: boolean;
  style?: string;
  /** Who may use it: anyone (`'open'`, or left out), nobody (`'closed'`) or people on foot (`'pedestrian'`). */
  access?: string;
  via?: ReadonlyArray<readonly [number, number] | { readonly x: number; readonly z: number }>;
}

/** The road up to a dead end's barrier is driven to this far short of the dead end, m: clear of the barrier (6 m) and its barrels. */
export const BARRIER_ROAD_END = 10;

/** Spacing between inserted shape nodes along curved `via` roads, m. */
export const CURVE_SHAPE_STEP = 16;

function catmullRom2(
  p0: { x: number; z: number },
  p1: { x: number; z: number },
  p2: { x: number; z: number },
  p3: { x: number; z: number },
  t: number,
): { x: number; z: number } {
  const d = (a: { x: number; z: number }, b: { x: number; z: number }) =>
    Math.max(1e-4, Math.sqrt(hypot2(b.x - a.x, b.z - a.z)));
  const t0 = 0;
  const t1 = t0 + d(p0, p1);
  const t2 = t1 + d(p1, p2);
  const t3 = t2 + d(p2, p3);
  const u = t1 + (t2 - t1) * t;
  const lerp = (a: { x: number; z: number }, b: { x: number; z: number }, ta: number, tb: number) => {
    const w = (u - ta) / (tb - ta);
    return { x: a.x + (b.x - a.x) * w, z: a.z + (b.z - a.z) * w };
  };
  const a1 = lerp(p0, p1, t0, t1);
  const a2 = lerp(p1, p2, t1, t2);
  const a3 = lerp(p2, p3, t2, t3);
  const b1 = lerp(a1, a2, t0, t2);
  const b2 = lerp(a2, a3, t1, t3);
  return lerp(b1, b2, t1, t2);
}

/** Sample a centripetal Catmull-Rom curve through `pts` into interior shape points every ~`shapeStep` m. */
function sampleCurveShapePoints(pts: ReadonlyArray<{ x: number; z: number }>, shapeStep: number): Array<{ x: number; z: number }> {
  const fineStep = 2;
  const xs: number[] = [pts[0].x];
  const zs: number[] = [pts[0].z];
  const ext = (a: { x: number; z: number }, b: { x: number; z: number }) => ({ x: 2 * a.x - b.x, z: 2 * a.z - b.z });
  const P = [ext(pts[0], pts[1]), ...pts, ext(pts[pts.length - 1], pts[pts.length - 2])];
  for (let i = 1; i < P.length - 2; i++) {
    const p0 = P[i - 1], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2];
    const l = hypot2(p2.x - p1.x, p2.z - p1.z);
    const n = Math.max(1, Math.ceil(l / fineStep));
    for (let k = 1; k <= n; k++) {
      const p = catmullRom2(p0, p1, p2, p3, k / n);
      xs.push(p.x);
      zs.push(p.z);
    }
  }
  const cum: number[] = [0];
  for (let i = 1; i < xs.length; i++) {
    cum.push(cum[i - 1] + hypot2(xs[i] - xs[i - 1], zs[i] - zs[i - 1]));
  }
  const total = cum[cum.length - 1];
  const steps = Math.max(1, Math.round(total / shapeStep));
  const out: Array<{ x: number; z: number }> = [];
  let cursor = 0;
  for (let k = 1; k < steps; k++) {
    const target = (total * k) / steps;
    while (cursor + 1 < cum.length - 1 && cum[cursor + 1] < target) cursor++;
    const segLen = Math.max(1e-6, cum[cursor + 1] - cum[cursor]);
    const frac = Math.max(0, Math.min(1, (target - cum[cursor]) / segLen));
    out.push({
      x: xs[cursor] + (xs[cursor + 1] - xs[cursor]) * frac,
      z: zs[cursor] + (zs[cursor + 1] - zs[cursor]) * frac,
    });
  }
  return out;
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

const EDGE_CELL = 48;

/** Which edges pass through each square of the map: row by row, square `i`'s are `ids[start[i]]` up to `ids[start[i + 1]]`. */
class EdgeGrid {
  minX = Infinity;
  minZ = Infinity;
  readonly w: number;
  readonly h: number;
  readonly start: Int32Array;
  readonly ids: Int32Array;
  /** The last query that came across each edge, so one in several squares is given once. */
  readonly seen: Int32Array;
  query = 0;

  constructor(graph: { readonly nodes: readonly RoadNode[]; readonly edges: readonly RoadEdge[] }) {
    const { nodes, edges } = graph;
    let maxX = -Infinity;
    let maxZ = -Infinity;
    for (const n of nodes) {
      this.minX = Math.min(this.minX, n.x);
      this.minZ = Math.min(this.minZ, n.z);
      maxX = Math.max(maxX, n.x);
      maxZ = Math.max(maxZ, n.z);
    }
    this.w = nodes.length ? Math.floor((maxX - this.minX) / EDGE_CELL) + 1 : 0;
    this.h = nodes.length ? Math.floor((maxZ - this.minZ) / EDGE_CELL) + 1 : 0;
    this.start = new Int32Array(this.w * this.h + 1);
    this.seen = new Int32Array(edges.length);
    const counts = this.start;
    this.eachSquare(nodes, edges, (cell) => counts[cell + 1]++);
    for (let i = 0; i < this.w * this.h; i++) counts[i + 1] += counts[i];
    this.ids = new Int32Array(counts[this.w * this.h]);
    const fill = counts.slice();
    this.eachSquare(nodes, edges, (cell, id) => (this.ids[fill[cell]++] = id));
  }

  /** The squares each edge's straight line passes through. */
  private eachSquare(nodes: readonly RoadNode[], edges: readonly RoadEdge[], visit: (cell: number, id: number) => void): void {
    for (const e of edges) {
      const a = nodes[e.from];
      const b = nodes[e.to];
      const z0 = Math.floor((Math.min(a.z, b.z) - this.minZ) / EDGE_CELL);
      const z1 = Math.floor((Math.max(a.z, b.z) - this.minZ) / EDGE_CELL);
      for (let cz = z0; cz <= z1; cz++) {
        // The stretch of it inside this row, a metre over at each end, and the squares that stretch covers.
        const lo = this.minZ + cz * EDGE_CELL - 1;
        const hi = lo + EDGE_CELL + 2;
        const flat = Math.abs(b.z - a.z) < 1e-9;
        const t0 = flat ? 0 : Math.min(1, Math.max(0, ((b.z > a.z ? lo : hi) - a.z) / (b.z - a.z)));
        const t1 = flat ? 1 : Math.min(1, Math.max(0, ((b.z > a.z ? hi : lo) - a.z) / (b.z - a.z)));
        const xa = a.x + (b.x - a.x) * t0;
        const xb = a.x + (b.x - a.x) * t1;
        const x0 = Math.max(0, Math.floor((Math.min(xa, xb) - this.minX) / EDGE_CELL));
        const x1 = Math.min(this.w - 1, Math.floor((Math.max(xa, xb) - this.minX) / EDGE_CELL));
        for (let cx = x0; cx <= x1; cx++) visit(cz * this.w + cx, e.id);
      }
    }
  }
}

export class RoadGraph {
  readonly nodes: RoadNode[] = [];
  readonly edges: RoadEdge[] = [];
  readonly outgoing = new Map<number, RoadEdge[]>();
  /**
   * Roads there are and nobody drives on: closed, for people on foot, or behind a barrier. In no other list, so no
   * route, lane, parking spot or spawn is on one; what draws or walks the streets reads them too. Their `id` is -1.
   */
  readonly shut: RoadEdge[] = [];
  /** Nodes nothing but a shut road reaches. */
  private readonly behind = new Set<number>();
  signalCycleSec = 14.0;

  /** Lazily built uniform grid over node positions for `nearestNode` (rebuilt after `addNode`). */
  private nodeGrid: { minX: number; minZ: number; cell: number; w: number; h: number; cells: number[][] } | null = null;

  /** Lazily built grid of which edges pass through each square, for `edgesNear` (rebuilt after `addEdge`). */
  private edgeGrid: EdgeGrid | null = null;
  private readonly nearby: RoadEdge[] = [];

  addNode(x: number, z: number, hasSignal = true, phaseOffset = 0, shape = false): RoadNode {
    const node: RoadNode = shape
      ? { id: this.nodes.length, x, z, hasSignal: false, phaseOffset: 0, shape: true }
      : { id: this.nodes.length, x, z, hasSignal, phaseOffset };
    this.nodes.push(node);
    this.outgoing.set(node.id, []);
    this.nodeGrid = null;
    return node;
  }

  /** Non-shape (real junction / endpoint) nodes only, without those only a shut road leads to. */
  realNodes(): RoadNode[] {
    return this.nodes.filter((n) => !n.shape && !this.behind.has(n.id));
  }

  /** The opposite-direction twin of `edge` (`to -> from`), if the road is two-way. */
  reverseOf(edge: RoadEdge): RoadEdge | null {
    for (const e of this.outgoing.get(edge.to) ?? []) {
      if (e.to === edge.from) return e;
    }
    return null;
  }

  addEdge(from: number, to: number, speedLimit = 13.5, roadWidth = 11, style?: string): RoadEdge {
    const a = this.nodes[from];
    const b = this.nodes[to];
    if (!a || !b) throw new Error(`RoadGraph.addEdge: invalid node ${from} -> ${to}`);
    const vx = b.x - a.x;
    const vz = b.z - a.z;
    const length = Math.max(0.01, hypot2(vx, vz));
    const edge: RoadEdge = {
      id: this.edges.length,
      from,
      to,
      length,
      dx: vx / length,
      dz: vz / length,
      speedLimit,
      roadWidth,
      ...(style ? { style } : {}),
    };
    this.edges.push(edge);
    this.edgeGrid = null;
    this.outgoing.get(from)!.push(edge);
    return edge;
  }

  /** A road nobody drives on, both ways (`shut`). */
  private addShut(a: number, b: number, roadWidth: number, style?: string): void {
    const na = this.nodes[a], nb = this.nodes[b];
    const length = Math.max(0.01, hypot2(nb.x - na.x, nb.z - na.z));
    const dx = (nb.x - na.x) / length, dz = (nb.z - na.z) / length;
    const road = { id: -1, length, speedLimit: 0, roadWidth, ...(style ? { style } : {}) };
    this.shut.push({ ...road, from: a, to: b, dx, dz }, { ...road, from: b, to: a, dx: -dx, dz: -dz });
  }

  addBidirectional(a: number, b: number, speedLimit = 13.5, roadWidth = 11, style?: string): [RoadEdge, RoadEdge] {
    return [this.addEdge(a, b, speedLimit, roadWidth, style), this.addEdge(b, a, speedLimit, roadWidth, style)];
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
    const arms = new Map<string, number>();
    const open = new Map<string, number>();
    for (const e of edges) {
      for (const id of [e.a, e.b]) {
        arms.set(id, (arms.get(id) ?? 0) + 1);
        if (!e.access || e.access === 'open') open.set(id, (open.get(id) ?? 0) + 1);
      }
    }
    const barred = (n: NetworkNodeInput): boolean => !!n.barrier && !n.link && arms.get(n.id) === 1;
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const isShape = Boolean(n.shape);
      const hasSig = !isShape && n.control === 'signal';
      const phase = ((Math.round(n.x / 64) + Math.round(n.z / 64)) & 1) * (g.signalCycleSec * 0.5);
      const added = g.addNode(n.x, n.z, hasSig, phase, isShape);
      idMap.set(n.id, added.id);
      const mark = added as { closed?: boolean; onward?: boolean };
      if (open.get(n.id) === 1 && arms.get(n.id)! > 1) mark.closed = true;
      else if (n.link && arms.get(n.id) === 1) mark.onward = true;
    }
    /** The road from node to node of `chain`: driven, but for what lies behind a barrier at either end. */
    const lay = (chain: number[], e: NetworkEdgeInput, spd: number, w: number, barA: boolean, barB: boolean): void => {
      if (e.access && e.access !== 'open') {
        for (let k = 0; k + 1 < chain.length; k++) g.addShut(chain[k], chain[k + 1], w, e.style);
        return;
      }
      for (const cut of [barB, barA]) {
        // Cut off its last metres, from the far end: twice round leaves the road the way it was laid.
        chain.reverse();
        if (!cut) continue;
        let k = 0;
        let left = BARRIER_ROAD_END;
        const gap = (i: number) => hypot2(g.nodes[chain[i + 1]].x - g.nodes[chain[i]].x, g.nodes[chain[i + 1]].z - g.nodes[chain[i]].z);
        while (k + 2 < chain.length && gap(k) < left + 4) left = Math.max(0.5, left - gap(k++));
        const a = g.nodes[chain[k]], b = g.nodes[chain[k + 1]];
        const f = Math.min(0.5, left / gap(k));
        const end = g.addNode(a.x + (b.x - a.x) * f, a.z + (b.z - a.z) * f, false);
        (end as { closed?: boolean }).closed = true;
        chain.splice(k + 1, 0, end.id);
        for (let i = 0; i <= k; i++) g.addShut(chain[i], chain[i + 1], w, e.style);
        chain.splice(0, k + 1);
      }
      for (let k = 0; k + 1 < chain.length; k++) g.addBidirectional(chain[k], chain[k + 1], spd, w, e.style);
    };
    const barriers = new Set(nodes.filter(barred).map((n) => n.id));
    for (let i = 0; i < edges.length; i++) {
      const e = edges[i];
      const ia = idMap.get(e.a);
      const ib = idMap.get(e.b);
      if (ia === undefined || ib === undefined || ia === ib) continue;
      const spd = e.major ? 16.5 : 13.0;
      const w = e.width ?? 16;
      if (e.via && e.via.length > 0) {
        const na = g.nodes[ia];
        const nb = g.nodes[ib];
        const pts: Array<{ x: number; z: number }> = [
          { x: na.x, z: na.z },
          ...e.via.map((p) => ('x' in p ? { x: p.x, z: p.z } : { x: p[0], z: p[1] })),
          { x: nb.x, z: nb.z },
        ];
        const shapePts = sampleCurveShapePoints(pts, e.style === 'causeway' ? 24 : CURVE_SHAPE_STEP);
        const chain: number[] = [ia];
        for (const sp of shapePts) {
          chain.push(g.addNode(sp.x, sp.z, false, 0, true).id);
        }
        chain.push(ib);
        lay(chain, e, spd, w, barriers.has(e.a), barriers.has(e.b));
      } else {
        lay([ia, ib], e, spd, w, barriers.has(e.a), barriers.has(e.b));
      }
    }
    for (const e of g.shut) if (g.outgoing.get(e.from)!.length === 0) g.behind.add(e.from);
    return g;
  }

  /**
   * Right-hand lane world position along an edge for progress `t` in [0, 1].
   * Right normal of (dx, dz) in Three.js XZ plane is (-dz, dx). Pass `out` to have it written there.
   */
  lanePosition(edge: RoadEdge, t: number, laneOffset = 2.6, out: { x: number; z: number } = { x: 0, z: 0 }): { x: number; z: number } {
    const a = this.nodes[edge.from];
    const b = this.nodes[edge.to];
    const rx = -edge.dz;
    const rz = edge.dx;
    out.x = a.x + (b.x - a.x) * t + rx * laneOffset;
    out.z = a.z + (b.z - a.z) * t + rz * laneOffset;
    return out;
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
      if (this.behind.has(n.id)) continue;
      const cx = Math.min(w - 1, Math.floor((n.x - minX) / cell));
      const cz = Math.min(h - 1, Math.floor((n.z - minZ) / cell));
      cells[cz * w + cx].push(n.id);
    }
    return { minX, minZ, cell, w, h, cells };
  }

  /** Nearest node to `(x, z)` that can be driven to (ties -> lowest id, identical to a linear scan) via an expanding ring grid search. */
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
    const startF = hypot2(goal.x - this.nodes[startId].x, goal.z - this.nodes[startId].z);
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
          const f = tentative + hypot2(goal.x - n.x, goal.z - n.z);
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

  /**
   * Every edge that passes within `range` m of (x, z), and perhaps a few that do not quite, written to the front of
   * `out` in no particular order. Returns how many; anything `out` held past that is left there.
   */
  edgesNear(x: number, z: number, range: number, out: RoadEdge[]): number {
    const g = (this.edgeGrid ??= new EdgeGrid(this));
    const x0 = Math.max(0, Math.floor((x - range - g.minX) / EDGE_CELL));
    const x1 = Math.min(g.w - 1, Math.floor((x + range - g.minX) / EDGE_CELL));
    const z0 = Math.max(0, Math.floor((z - range - g.minZ) / EDGE_CELL));
    const z1 = Math.min(g.h - 1, Math.floor((z + range - g.minZ) / EDGE_CELL));
    const query = ++g.query;
    let n = 0;
    for (let cz = z0; cz <= z1; cz++) {
      for (let k = g.start[cz * g.w + x0], end = x1 < x0 ? k : g.start[cz * g.w + x1 + 1]; k < end; k++) {
        const id = g.ids[k];
        if (g.seen[id] === query) continue;
        g.seen[id] = query;
        out[n++] = this.edges[id];
      }
    }
    return n;
  }

  /**
   * The point of the road nearest (x, z), on the carriageway whose side it lies on: the edge, how far along (0..1),
   * and `side`, metres to the driving side of the centre line (a lane is at about 2.6). Null with nothing in `maxOff` m.
   */
  nearestLane(x: number, z: number, maxOff = 30): { edge: RoadEdge; t: number; side: number } | null {
    let best: RoadEdge | null = null;
    let bestScore = maxOff;
    let bestAlong = 0;
    let bestSide = 0;
    const count = this.edgesNear(x, z, maxOff + 1, this.nearby);
    for (let i = 0; i < count; i++) {
      const edge = this.nearby[i];
      const a = this.nodes[edge.from];
      const rx = x - a.x, rz = z - a.z;
      const along = rx * edge.dx + rz * edge.dz;
      const over = Math.max(0, -along, along - edge.length);
      const side = -rx * edge.dz + rz * edge.dx;
      // Of a road's two directions, the one on this side of it (and of two as good, the first).
      const score = hypot2(over, side) + (side < 0 ? 0.01 : 0);
      if (score > bestScore || (score === bestScore && !(best && edge.id < best.id))) continue;
      best = edge;
      bestScore = score;
      bestAlong = along;
      bestSide = side;
    }
    if (!best) return null;
    return { edge: best, t: Math.min(1, Math.max(0, bestAlong / Math.max(1e-6, best.length))), side: bestSide };
  }

  /** The roads to drive from the end of `from` to `to`, both included, or null (none, or only by turning round on the spot). */
  roadsBetween(from: RoadEdge, to: RoadEdge): RoadEdge[] | null {
    if (from === to) return [from];
    const nodes = this.findPath(from.to, to.from);
    if (nodes.length === 0 || nodes[1] === from.from || nodes[nodes.length - 2] === to.to) return null;
    if (nodes.length === 1 && to.to === from.from) return null;
    const roads = [from];
    for (let i = 1; i < nodes.length; i++) {
      const road = this.outgoing.get(nodes[i - 1])?.find((e) => e.to === nodes[i]);
      if (!road) return null;
      roads.push(road);
    }
    roads.push(to);
    return roads;
  }

  /** Route world points between arbitrary `(sx, sz)` and `(gx, gz)` coordinates. */
  findRoutePoints(sx: number, sz: number, gx: number, gz: number): { x: number; z: number }[] {
    const a = this.nearestNode(sx, sz);
    const b = this.nearestNode(gx, gz);
    if (!a || !b) return [];
    return this.findPath(a.id, b.id).map((id) => ({ x: this.nodes[id].x, z: this.nodes[id].z }));
  }
}
