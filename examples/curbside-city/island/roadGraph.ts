/**
 * A road network of any shape: junctions (nodes) joined by roads (edges)
 * whose centrelines are smooth curves, sampled into polylines: every map
 * (The City, Low Key) is built on this.
 *
 * Conventions: world x/z, traffic drives on the right, the right of travel
 * along unit tangent (tx, tz) is (-tz, tx).
 *
 * A *lane* is a direction along an edge: `lane = edge * 2 + back`, where
 * `back` is 0 for a→b and 1 for b→a. A lane's distance `s` runs from 0 at
 * its start node to the edge's length at its end node; the junction discs
 * cover the first and last `node.radius` metres. Hot-path queries write into
 * caller storage and allocate nothing.
 *
 * Levels: an edge can be raised on a deck (`deck`: a bridge or an
 * overpass), ramping up from its junctions' discs to `height` and back
 * down. `heightAt` is the road's height along it; `nearest`, `onRoad` and
 * `floorAt` take the height of whoever's asking (0, the ground, unless
 * given) and only see road within LEVEL_SLACK of it, so where two roads
 * cross in plan a car on the deck gets the deck and one underneath the
 * road below.
 */
import { len2 } from './len';

export type RoadKind = 'boulevard' | 'street' | 'lane' | 'causeway' | RuralRoad;
/** Country roads (Northridge): a two-lane highway with gravel shoulders, gravel and dirt roads; no sidewalks (walkers keep to the verges), no crossings. */
export type RuralRoad = 'highway' | 'gravel' | 'dirt';
/** Is this a country road (no sidewalk, no crossing, loose ground under a gravel or dirt one)? */
export const ruralRoad = (k: RoadKind): k is RuralRoad => k === 'highway' || k === 'gravel' || k === 'dirt';

export interface NodeSpec {
  x: number;
  z: number;
  /** Traffic lights at this junction. */
  signal?: boolean;
  /** Stop signs: drivers arriving off a minor road stop at the line, then give way. */
  stop?: boolean;
  /** A dead end with a barrier across the road just short of it (a causeway whose bridge is out). */
  barrier?: boolean;
  /** A barrier dead end that goes on to another map (game/crossing.ts): no barrier; its road runs on past the crossing, out of sight. */
  linked?: boolean;
}

/** Who may use a road: everyone, nobody (closed: barriers across both ends), or people on foot. */
export type RoadAccess = 'open' | 'closed' | 'pedestrian';

export interface EdgeSpec {
  a: number;
  b: number;
  /** Points the centreline passes through between the two nodes, in order a→b. */
  via?: ReadonlyArray<{ x: number; z: number }>;
  kind: RoadKind;
  /** Kerb to kerb, m (the median included). */
  width: number;
  /** Planted median down the middle, m (0 for none). */
  median?: number;
  /** Lanes each way (the open way, on a one-way road). */
  lanes?: number;
  /** One way only: 1 a→b, -1 b→a. */
  oneway?: 1 | -1;
  access?: RoadAccess;
  /** A main road: drivers on the others give way to its traffic at plain junctions. */
  major?: boolean;
  /** Speed limit, m/s. */
  speed?: number;
  /** Raised on a deck (a bridge or an overpass); nodes stay on the ground. */
  deck?: DeckSpec;
}

/** A raised road: `height` m up in the middle, ramps of `rampA` / `rampB` m from the junction discs at its a and b ends. */
export interface DeckSpec {
  height: number;
  rampA: number;
  rampB: number;
}

/** A lookup at one height sees road within this much of it, m (a ramp's foot is ground; a deck's middle isn't). */
export const LEVEL_SLACK = 2.5;
/** Things whose floors differ by more than this are on different levels (they pass over and under each other), m. */
export const LEVEL_GAP = 2;
/** A deck holds a car this far past its kerb lines (the parapet's foot), m. */
export const DECK_LIP = 0.6;

export interface GraphNode {
  readonly x: number;
  readonly z: number;
  readonly signal: boolean;
  readonly stop: boolean;
  readonly barrier: boolean;
  /** Goes on to another map (NodeSpec.linked). */
  readonly linked: boolean;
  /** Edges meeting here. */
  readonly edges: number[];
  /** The junction disc: lanes start and stop this far from the node, m. */
  radius: number;
}

export interface GraphEdge {
  readonly a: number;
  readonly b: number;
  readonly kind: RoadKind;
  readonly width: number;
  readonly median: number;
  /** Lanes each way (the open way, on a one-way road). */
  readonly lanes: number;
  /** 0 both ways; 1 a→b only; -1 b→a only. */
  readonly oneway: 0 | 1 | -1;
  readonly access: RoadAccess;
  readonly major: boolean;
  readonly speed: number;
  /** Raised on a deck, or null (on the ground). */
  readonly deck: DeckSpec | null;
  /** Centreline samples a→b, and the distance along at each. */
  readonly xs: Float32Array;
  readonly zs: Float32Array;
  readonly cum: Float32Array;
  readonly length: number;
}

export interface Pose {
  x: number;
  z: number;
  /** Unit direction of travel. */
  tx: number;
  tz: number;
}

export interface RoadHit {
  edge: number;
  /** Distance along the edge a→b. */
  s: number;
  /** Signed distance from the centreline, + to the right of a→b. */
  lateral: number;
  /** Distance from the centreline (0 inside a junction disc). */
  dist: number;
  /** The junction disc the point is in, or -1. */
  node: number;
  /** The road's height there (0 unless it's on a deck), m. */
  height?: number;
}

export type TurnKind = 'straight' | 'left' | 'right' | 'uturn';

/** Spacing of the centreline samples, m. */
const STEP = 2;
/** Spatial hash cell for nearest-road lookups, m. */
const CELL = 24;
/** Headings within this of straight on count as straight, rad. */
const STRAIGHT = 0.55;

export const laneOf = (edge: number, back: 0 | 1): number => edge * 2 + back;
export const laneEdge = (lane: number): number => lane >> 1;
export const laneBack = (lane: number): 0 | 1 => (lane & 1) as 0 | 1;

export class RoadGraph {
  readonly nodes: GraphNode[] = [];
  readonly edges: GraphEdge[] = [];
  /** Bounds of everything (centrelines plus half widths), m. */
  minX = Infinity;
  minZ = Infinity;
  maxX = -Infinity;
  maxZ = -Infinity;
  /** The specs the edges were built from (their via points: map files write these, not the samples). */
  readonly specs: readonly EdgeSpec[];
  /** The edges on decks. */
  readonly raised: number[] = [];
  /** Drawn and crossed as the City's streets: square junctions with round kerbs, crossings just off them (world/junctionShape.ts). A map with city lots. */
  cityStreets = false;
  /** Flat 2D spatial grid for nearest-road lookups (clamped to [0..cellCols-1] × [0..cellRows-1]). */
  private cellMinX = 0;
  private cellMinZ = 0;
  private cellCols = 0;
  private cellRows = 0;
  private cellLists: Array<Int32Array | null> = [];
  private distCache = new Map<number, Float32Array>();

  constructor(nodes: readonly NodeSpec[], edges: readonly EdgeSpec[]) {
    this.specs = edges;
    for (const n of nodes) this.nodes.push({ x: n.x, z: n.z, signal: !!n.signal, stop: !!n.stop, barrier: !!n.barrier, linked: !!n.linked, edges: [], radius: 0 });
    for (const e of edges) this.addEdge(e);
    for (const n of this.nodes) {
      let r = 0;
      for (const id of n.edges) r = Math.max(r, this.edges[id].width / 2);
      // A dead end needs no disc; a junction is as wide as its widest road plus room to turn.
      n.radius = n.edges.length > 1 ? r + 2 : 0;
    }
    this.index();
  }

  private addEdge(spec: EdgeSpec): void {
    const A = this.nodes[spec.a];
    const B = this.nodes[spec.b];
    const ctrl = [{ x: A.x, z: A.z }, ...(spec.via ?? []), { x: B.x, z: B.z }];
    const pts = sampleCurve(ctrl, STEP);
    const n = pts.length / 2;
    const xs = new Float32Array(n);
    const zs = new Float32Array(n);
    const cum = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      xs[i] = pts[i * 2];
      zs[i] = pts[i * 2 + 1];
      if (i > 0) cum[i] = cum[i - 1] + len2(xs[i] - xs[i - 1], zs[i] - zs[i - 1]);
    }
    const id = this.edges.length;
    this.edges.push({
      a: spec.a,
      b: spec.b,
      kind: spec.kind,
      width: spec.width,
      median: spec.median ?? 0,
      lanes: spec.lanes ?? 1,
      oneway: spec.oneway ?? 0,
      access: spec.access ?? 'open',
      major: !!spec.major,
      speed: spec.speed ?? (spec.kind === 'boulevard' || spec.kind === 'causeway' || spec.kind === 'highway' ? 17 : spec.kind === 'dirt' ? 10 : 12),
      deck: spec.deck && spec.deck.height > 0 ? { ...spec.deck } : null,
      xs,
      zs,
      cum,
      length: cum[n - 1],
    });
    A.edges.push(id);
    if (spec.b !== spec.a) B.edges.push(id);
    if (this.edges[id].deck) this.raised.push(id);
  }

  private index(): void {
    // First pass: find bounds across all padded segments.
    for (let e = 0; e < this.edges.length; e++) {
      const E = this.edges[e];
      const pad = E.width / 2;
      for (let i = 0; i < E.xs.length; i++) {
        const x = E.xs[i], z = E.zs[i];
        if (x - pad < this.minX) this.minX = x - pad;
        if (x + pad > this.maxX) this.maxX = x + pad;
        if (z - pad < this.minZ) this.minZ = z - pad;
        if (z + pad > this.maxZ) this.maxZ = z + pad;
      }
    }
    if (!Number.isFinite(this.minX)) return;
    const minCx = (this.cellMinX = Math.floor(this.minX / CELL));
    const minCz = (this.cellMinZ = Math.floor(this.minZ / CELL));
    const cols = (this.cellCols = Math.floor(this.maxX / CELL) - minCx + 1);
    const rows = (this.cellRows = Math.floor(this.maxZ / CELL) - minCz + 1);
    const buckets: Array<number[] | null> = new Array(cols * rows).fill(null);
    for (let e = 0; e < this.edges.length; e++) {
      const E = this.edges[e];
      const pad = E.width / 2;
      const eHi = e << 16;
      for (let i = 0; i < E.xs.length - 1; i++) {
        const ax = E.xs[i], bx = E.xs[i + 1];
        const az = E.zs[i], bz = E.zs[i + 1];
        const c0 = Math.floor((Math.min(ax, bx) - pad) / CELL) - minCx;
        const c1 = Math.floor((Math.max(ax, bx) + pad) / CELL) - minCx;
        const r0 = Math.floor((Math.min(az, bz) - pad) / CELL) - minCz;
        const r1 = Math.floor((Math.max(az, bz) + pad) / CELL) - minCz;
        const code = eHi | i;
        for (let c = c0; c <= c1; c++) {
          const colOff = c * rows;
          for (let r = r0; r <= r1; r++) {
            const idx = colOff + r;
            let list = buckets[idx];
            if (!list) buckets[idx] = list = [];
            list.push(code);
          }
        }
      }
    }
    this.cellLists = buckets.map((b) => (b ? Int32Array.from(b) : null));
  }

  /** Point and tangent on the centreline `s` metres along edge a→b (clamped). */
  centre(edge: number, s: number, out: Pose): Pose {
    const E = this.edges[edge];
    const cum = E.cum;
    const n = cum.length;
    if (s <= 0) return segPose(E, 0, 0, out);
    if (s >= E.length) return segPose(E, n - 2, 1, out);
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= s) lo = mid;
      else hi = mid;
    }
    const segLen = cum[hi] - cum[lo] || 1;
    return segPose(E, lo, (s - cum[lo]) / segLen, out);
  }

  /**
   * The road's height `s` m along edge a→b: 0 on the ground and in the
   * junction discs; on a deck, eased up its ramp from the disc's edge to
   * the deck's height and back down the other end.
   */
  heightAt(edge: number, s: number): number {
    const E = this.edges[edge];
    const D = E.deck;
    if (!D) return 0;
    const up = (s - this.nodes[E.a].radius) / D.rampA;
    const down = (E.length - this.nodes[E.b].radius - s) / D.rampB;
    const k = up < down ? up : down;
    if (k <= 0) return 0;
    if (k >= 1) return D.height;
    // Eased at both ends of the ramp: no kink at its foot or its top.
    return D.height * k * k * (3 - 2 * k);
  }

  /** Slope of the road a→b at `s` along edge (rise per metre; + climbing toward b). */
  slopeAt(edge: number, s: number): number {
    if (!this.edges[edge].deck) return 0;
    return this.heightAt(edge, s + 0.5) - this.heightAt(edge, s - 0.5);
  }

  /**
   * The height of the road surface under someone at (x, z) whose feet (or
   * wheels) are at `y`: a deck's height where they're on one (kerb to kerb
   * and a little over, DECK_LIP), else 0 (the ground, or a road on it).
   */
  floorAt(x: number, z: number, y = 0): number {
    if (this.raised.length === 0) return 0;
    const h = this.nearest(x, z, 20, HIT, y);
    if (!h || h.node >= 0) return 0;
    const E = this.edges[h.edge];
    if (!E.deck || h.dist > E.width / 2 + DECK_LIP) return 0;
    return h.height ?? 0;
  }

  /**
   * Is (x, z) under (or on) a deck's raised part, within `pad` m of its
   * sides? For placing tall things (trees, poles) at load; not a hot path.
   */
  underDeck(x: number, z: number, pad = 0, minHeight = 0.5): boolean {
    for (const e of this.raised) {
      const E = this.edges[e];
      const reach = E.width / 2 + pad;
      for (let i = 0; i < E.xs.length - 1; i++) {
        const ax = E.xs[i], az = E.zs[i];
        const dx = E.xs[i + 1] - ax, dz = E.zs[i + 1] - az;
        const l2 = dx * dx + dz * dz || 1;
        let t = ((x - ax) * dx + (z - az) * dz) / l2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const px = ax + dx * t - x, pz = az + dz * t - z;
        if (px * px + pz * pz > reach * reach) continue;
        if (this.heightAt(e, E.cum[i] + t * Math.sqrt(l2)) >= minHeight) return true;
      }
    }
    return false;
  }

  /**
   * Lateral offset of lane `k` (0 = nearest the middle; on a one-way road,
   * the left-hand lane) from the centreline, m, to the right of travel.
   */
  laneOffset(edge: number, k = 0): number {
    const E = this.edges[edge];
    if (E.oneway !== 0) {
      const w = E.width / E.lanes;
      return -E.width / 2 + w * (k + 0.5);
    }
    const laneW = (E.width - E.median) / (2 * E.lanes);
    return E.median / 2 + laneW * (k + 0.5);
  }

  /** Can traffic drive `lane` (its road open, and going that way on a one-way road)? */
  drivable(lane: number): boolean {
    const E = this.edges[laneEdge(lane)];
    if (E.access !== 'open') return false;
    return E.oneway === 0 || (E.oneway === 1) === (laneBack(lane) === 0);
  }

  /**
   * Point on `lane`, `s` metres from its start node, shifted `off` metres to
   * the right of travel from the centreline; the tangent is the direction
   * of travel.
   */
  lanePose(lane: number, s: number, off: number, out: Pose): Pose {
    const edge = laneEdge(lane);
    const E = this.edges[edge];
    if (laneBack(lane) === 0) this.centre(edge, s, out);
    else {
      this.centre(edge, E.length - s, out);
      out.tx = -out.tx;
      out.tz = -out.tz;
    }
    out.x += -out.tz * off;
    out.z += out.tx * off;
    return out;
  }

  laneLength(lane: number): number {
    return this.edges[laneEdge(lane)].length;
  }

  /** The node a lane starts at / heads to. */
  laneFrom(lane: number): number {
    const E = this.edges[laneEdge(lane)];
    return laneBack(lane) === 0 ? E.a : E.b;
  }

  laneTo(lane: number): number {
    const E = this.edges[laneEdge(lane)];
    return laneBack(lane) === 0 ? E.b : E.a;
  }

  /** Where a lane's drivable stretch starts and ends (clear of the junction discs), m along it. */
  laneStart(lane: number): number {
    return this.nodes[this.laneFrom(lane)].radius;
  }

  laneEnd(lane: number): number {
    return this.laneLength(lane) - this.nodes[this.laneTo(lane)].radius;
  }

  /** Lanes traffic can take out of node `n` (one per edge end; a loop edge gives both; none onto a closed road or the wrong way up a one-way one). */
  lanesFrom(n: number, out: number[] = []): number[] {
    out.length = 0;
    for (const e of this.nodes[n].edges) {
      const E = this.edges[e];
      if (E.a === n && this.drivable(laneOf(e, 0))) out.push(laneOf(e, 0));
      if (E.b === n && this.drivable(laneOf(e, 1))) out.push(laneOf(e, 1));
    }
    return out;
  }

  /** How arriving on `from` and leaving on `to` turns at their shared node. */
  turnKind(from: number, to: number): TurnKind {
    if (laneEdge(from) === laneEdge(to)) return 'uturn';
    const a = this.lanePose(from, this.laneLength(from), 0, TMP_A);
    const ax = a.tx;
    const az = a.tz;
    const b = this.lanePose(to, 0, 0, TMP_B);
    const dot = ax * b.tx + az * b.tz;
    const cross = ax * b.tz - az * b.tx;
    const ang = Math.atan2(cross, dot);
    if (Math.abs(ang) < STRAIGHT) return 'straight';
    if (Math.abs(ang) > Math.PI - 0.35) return 'uturn';
    // Heading north (0,-1) and turning east (1,0) gives cross > 0: a right turn.
    return ang > 0 ? 'right' : 'left';
  }

  /**
   * A point on the path through a junction from the end of lane `from`
   * (right lane) to the start of lane `to`, u in 0..1: a quadratic Bézier
   * whose control point is where the two lane lines meet (or the node, when
   * they're near parallel).
   */
  turnPose(from: number, to: number, u: number, out: Pose): Pose {
    const p0 = this.lanePose(from, this.laneEnd(from), this.laneOffset(laneEdge(from)), TMP_A);
    const p2 = this.lanePose(to, this.laneStart(to), this.laneOffset(laneEdge(to)), TMP_B);
    const x0 = p0.x, z0 = p0.z, t0x = p0.tx, t0z = p0.tz;
    const x2 = p2.x, z2 = p2.z, t2x = p2.tx, t2z = p2.tz;
    // Meet the lines p0 + a·t0 and p2 − b·t2.
    const den = t0x * t2z - t0z * t2x;
    let cx: number;
    let cz: number;
    const a = den !== 0 ? ((x2 - x0) * t2z - (z2 - z0) * t2x) / den : -1;
    const gap = len2(x2 - x0, z2 - z0);
    if (Math.abs(den) > 0.15 && a > 0 && a < gap * 1.5) {
      cx = x0 + t0x * a;
      cz = z0 + t0z * a;
    } else {
      cx = (x0 + x2) / 2 + (t0x - t2x) * gap * 0.1;
      cz = (z0 + z2) / 2 + (t0z - t2z) * gap * 0.1;
    }
    const v = 1 - u;
    out.x = v * v * x0 + 2 * v * u * cx + u * u * x2;
    out.z = v * v * z0 + 2 * v * u * cz + u * u * z2;
    let dx = 2 * v * (cx - x0) + 2 * u * (x2 - cx);
    let dz = 2 * v * (cz - z0) + 2 * u * (z2 - cz);
    const l = len2(dx, dz);
    if (l > 1e-6) {
      dx /= l;
      dz /= l;
    } else {
      dx = t0x;
      dz = t0z;
    }
    out.tx = dx;
    out.tz = dz;
    return out;
  }

  /**
   * The road nearest (x, z) within `maxDist` of its centreline, or null.
   * Inside a junction disc `node` is set and `dist` is 0. Only road within
   * LEVEL_SLACK of height `y` counts (the ground's unless given): on a deck
   * pass the deck's height.
   */
  nearest(x: number, z: number, maxDist: number, out: RoadHit, y = 0): RoadHit | null {
    const cols = this.cellCols;
    if (cols === 0) return null;
    let best = maxDist * maxDist;
    let bestE = -1;
    let bestI = 0;
    let bestT = 0;
    let bestH = 0;
    const r = Math.ceil(maxDist / CELL);
    const cx0 = Math.floor(x / CELL) - this.cellMinX;
    const cz0 = Math.floor(z / CELL) - this.cellMinZ;
    const cMin = Math.max(0, cx0 - r);
    const cMax = Math.min(cols - 1, cx0 + r);
    const rows = this.cellRows;
    const rMin = Math.max(0, cz0 - r);
    const rMax = Math.min(rows - 1, cz0 + r);
    const lists = this.cellLists;
    const edges = this.edges;
    const groundOk = y <= LEVEL_SLACK && y >= -LEVEL_SLACK;
    // Column-major (cx outer, rz inner) preserves exact tie-breaking with the original hash grid.
    for (let cx = cMin; cx <= cMax; cx++) {
      const colOff = cx * rows;
      for (let rz = rMin; rz <= rMax; rz++) {
        const list = lists[colOff + rz];
        if (!list) continue;
        for (let k = 0; k < list.length; k++) {
          const code = list[k];
          const e = code >>> 16;
          const E = edges[e];
          if (!E.deck && !groundOk) continue;
          const i = code & 0xffff;
          const ax = E.xs[i], az = E.zs[i];
          const dx = E.xs[i + 1] - ax, dz = E.zs[i + 1] - az;
          const l2 = dx * dx + dz * dz || 1;
          let t = ((x - ax) * dx + (z - az) * dz) / l2;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const px = ax + dx * t - x;
          const pz = az + dz * t - z;
          const d2 = px * px + pz * pz;
          if (d2 < best) {
            let h = 0;
            if (E.deck) {
              h = this.heightAt(e, E.cum[i] + t * Math.sqrt(l2));
              if (h - y > LEVEL_SLACK || y - h > LEVEL_SLACK) continue;
            }
            best = d2;
            bestE = e;
            bestI = i;
            bestT = t;
            bestH = h;
          }
        }
      }
    }
    if (bestE < 0) return null;
    const E = edges[bestE];
    const ax = E.xs[bestI], az = E.zs[bestI];
    const dx = E.xs[bestI + 1] - ax, dz = E.zs[bestI + 1] - az;
    const segL = Math.sqrt(dx * dx + dz * dz) || 1;
    out.edge = bestE;
    out.s = E.cum[bestI] + bestT * segL;
    out.height = bestH;
    // + to the right of a→b: right of (dx, dz) is (−dz, dx).
    out.lateral = ((x - ax) * -dz + (z - az) * dx) / segL;
    out.dist = Math.sqrt(best);
    out.node = -1;
    const Na = this.nodes[E.a];
    if (Na.radius > 0 && len2(x - Na.x, z - Na.z) < Na.radius) {
      out.node = E.a;
      out.dist = 0;
    }
    const Nb = this.nodes[E.b];
    if (Nb.radius > 0 && len2(x - Nb.x, z - Nb.z) < Nb.radius) {
      out.node = E.b;
      out.dist = 0;
    }
    return out;
  }

  /** Is (x, z) on the carriageway (kerb to kerb, junctions included), at height `y` (the ground unless given)? */
  onRoad(x: number, z: number, y = 0): boolean {
    const h = this.nearest(x, z, 20, HIT, y);
    if (!h) return false;
    if (h.node >= 0) return true;
    return h.dist <= this.edges[h.edge].width / 2;
  }

  /**
   * Road distance from every node to node `goal` (Dijkstra over the
   * edges' lengths, the ways traffic may drive them), cached per goal.
   * Routers step to the neighbour that's nearest the goal.
   */
  distancesTo(goal: number): Float32Array {
    const hit = this.distCache.get(goal);
    if (hit) {
      // Refresh LRU position without allocating.
      this.distCache.delete(goal);
      this.distCache.set(goal, hit);
      return hit;
    }
    const n = this.nodes.length;
    const dist = new Float32Array(n).fill(Infinity);
    dist[goal] = 0;
    // Binary min-heap Dijkstra: O((V + E) log V) instead of O(V²).
    const heapN: number[] = [goal];
    const heapD: number[] = [0];
    while (heapN.length > 0) {
      const u = heapN[0];
      const du = heapD[0];
      const lastN = heapN.pop()!;
      const lastD = heapD.pop()!;
      if (heapN.length > 0) {
        let idx = 0;
        const len = heapN.length;
        while (true) {
          let s = idx;
          const l = (idx << 1) + 1;
          const r = l + 1;
          if (l < len && heapD[l] < lastD) s = l;
          if (r < len && heapD[r] < (s === idx ? lastD : heapD[s])) s = r;
          if (s === idx) break;
          heapN[idx] = heapN[s];
          heapD[idx] = heapD[s];
          idx = s;
        }
        heapN[idx] = lastN;
        heapD[idx] = lastD;
      }
      if (du > dist[u]) continue;
      for (const e of this.nodes[u].edges) {
        const E = this.edges[e];
        // From the far end v to u: the lane a→b arrives at b, b→a at a.
        let v = -1;
        if (E.b === u && this.drivable(laneOf(e, 0))) v = E.a;
        else if (E.a === u && this.drivable(laneOf(e, 1))) v = E.b;
        if (v >= 0) {
          const nd = Math.fround(du + E.length);
          if (nd < dist[v]) {
            dist[v] = nd;
            let idx = heapN.length;
            heapN.push(v);
            heapD.push(nd);
            while (idx > 0) {
              const p = (idx - 1) >> 1;
              if (heapD[p] <= nd) break;
              heapN[idx] = heapN[p];
              heapD[idx] = heapD[p];
              idx = p;
            }
            heapN[idx] = v;
            heapD[idx] = nd;
          }
        }
        // Self-loop edge: check both directions when E.a === E.b === u.
        if (E.a === u && E.b === u && this.drivable(laneOf(e, 1))) {
          const nd = du + E.length;
          if (nd < dist[u]) dist[u] = nd;
        }
      }
    }
    if (this.distCache.size >= 64) {
      const oldest = this.distCache.keys().next().value;
      if (oldest !== undefined) this.distCache.delete(oldest);
    }
    this.distCache.set(goal, dist);
    return dist;
  }

  /** The node nearest (x, z) as the crow flies. */
  nearestNode(x: number, z: number): number {
    let best = -1;
    let bd = Infinity;
    for (let i = 0; i < this.nodes.length; i++) {
      const d = len2(this.nodes[i].x - x, this.nodes[i].z - z);
      if (d < bd) ((bd = d), (best = i));
    }
    return best;
  }

  /** Arriving at node `at` on lane `from`, the lane out that leads nearest node `goal` (no U-turn unless it's a dead end). */
  stepToward(from: number, goal: number): number {
    const at = this.laneTo(from);
    const dist = this.distancesTo(goal);
    let best = -1;
    let bd = Infinity;
    for (const lane of this.lanesFrom(at, LANES)) {
      if (laneEdge(lane) === laneEdge(from) && this.nodes[at].edges.length > 1) continue;
      const d = this.laneLength(lane) + dist[this.laneTo(lane)];
      if (d < bd) ((bd = d), (best = lane));
    }
    return best >= 0 ? best : from ^ 1;
  }

  /**
   * Arriving at node `at` on lane `from`, the lane out that leads nearest a
   * point on edge `edge`, `s` m along it from its a end: by either end of
   * that road, or straight onto it (no U-turn unless it's a dead end).
   */
  stepTowardPoint(from: number, edge: number, s: number): number {
    const at = this.laneTo(from);
    const E = this.edges[edge];
    const da = this.distancesTo(E.a);
    const db = this.distancesTo(E.b);
    // In at the end traffic may drive it from (either, if it's open both ways or not at all).
    const fromA = this.drivable(laneOf(edge, 0)) || !this.drivable(laneOf(edge, 1));
    const fromB = this.drivable(laneOf(edge, 1)) || !fromA;
    let best = -1;
    let bd = Infinity;
    for (const lane of this.lanesFrom(at, LANES)) {
      const e = laneEdge(lane);
      if (e === laneEdge(from) && this.nodes[at].edges.length > 1) continue;
      let d: number;
      if (e === edge) d = laneBack(lane) === 0 ? s : E.length - s;
      else {
        const n = this.laneTo(lane);
        d = this.laneLength(lane) + Math.min(fromA ? da[n] + s : Infinity, fromB ? db[n] + E.length - s : Infinity);
      }
      if (d < bd) ((bd = d), (best = lane));
    }
    return best >= 0 ? best : from ^ 1;
  }

  /**
   * Arriving on `from`, a lane out that does NOT lead toward node `goal`
   * (a driver lost in smoke): a uniform pick among the others, never a
   * U-turn unless there's nothing else.
   */
  stepAway(from: number, goal: number, rand: () => number): number {
    const right = this.stepToward(from, goal);
    const outs = this.lanesFrom(this.laneTo(from), LANES);
    let pick = right;
    let n = 0;
    for (const lane of outs) {
      if (lane === right || laneEdge(lane) === laneEdge(from)) continue;
      n++;
      if (rand() * n < 1) pick = lane;
    }
    if (n === 0 && right !== (from ^ 1) && outs.includes(from ^ 1)) return from ^ 1;
    return pick;
  }

  /** Pick a lane out at the end of `from`, weighted toward straight on; never a U-turn unless it's a dead end. */
  chooseNext(from: number, rand: () => number): number {
    const at = this.laneTo(from);
    const outs = this.lanesFrom(at, LANES);
    let total = 0;
    for (let i = 0; i < outs.length; i++) total += this.turnWeight(from, outs[i]);
    if (total <= 0) return from ^ 1;
    let r = rand() * total;
    for (let i = 0; i < outs.length; i++) {
      r -= this.turnWeight(from, outs[i]);
      if (r <= 0) return outs[i];
    }
    return outs[outs.length - 1];
  }

  private turnWeight(from: number, to: number): number {
    const k = this.turnKind(from, to);
    return k === 'straight' ? 0.6 : k === 'uturn' ? 0 : 0.2;
  }
}

const TMP_A: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
const TMP_B: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
const HIT: RoadHit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };
const LANES: number[] = [];

function segPose(E: GraphEdge, i: number, t: number, out: Pose): Pose {
  const ax = E.xs[i], az = E.zs[i];
  const dx = E.xs[i + 1] - ax, dz = E.zs[i + 1] - az;
  const l = len2(dx, dz) || 1;
  out.x = ax + dx * t;
  out.z = az + dz * t;
  out.tx = dx / l;
  out.tz = dz / l;
  return out;
}

/**
 * Sample a centripetal Catmull–Rom curve through `pts` (ends extended
 * straight) about every `step` metres. Returns [x0, z0, x1, z1, …], the
 * first and last points exactly the ends.
 */
export function sampleCurve(pts: ReadonlyArray<{ x: number; z: number }>, step: number): number[] {
  const out: number[] = [pts[0].x, pts[0].z];
  if (pts.length === 2) {
    const l = len2(pts[1].x - pts[0].x, pts[1].z - pts[0].z);
    const n = Math.max(1, Math.ceil(l / step));
    for (let i = 1; i <= n; i++) out.push(pts[0].x + ((pts[1].x - pts[0].x) * i) / n, pts[0].z + ((pts[1].z - pts[0].z) * i) / n);
    return out;
  }
  const ext = (a: { x: number; z: number }, b: { x: number; z: number }) => ({ x: 2 * a.x - b.x, z: 2 * a.z - b.z });
  const P = [ext(pts[0], pts[1]), ...pts, ext(pts[pts.length - 1], pts[pts.length - 2])];
  for (let i = 1; i < P.length - 2; i++) {
    const p0 = P[i - 1], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2];
    const l = len2(p2.x - p1.x, p2.z - p1.z);
    const n = Math.max(1, Math.ceil(l / step));
    for (let k = 1; k <= n; k++) {
      const p = catmullRom(p0, p1, p2, p3, k / n);
      out.push(p.x, p.z);
    }
  }
  return out;
}

function catmullRom(
  p0: { x: number; z: number },
  p1: { x: number; z: number },
  p2: { x: number; z: number },
  p3: { x: number; z: number },
  t: number,
): { x: number; z: number } {
  // Centripetal parameterisation (alpha 0.5): no cusps or loops between close points.
  const d = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.max(1e-4, Math.sqrt(len2(b.x - a.x, b.z - a.z)));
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
