import { CollisionWorld, type Collider } from '../physics/collision';
import { detached, outline, route, routeBounded, type Fragment, type Portal } from './spatial';
import type { Triple } from './scene';
import type { DebrisPool } from './debris';

/** Snapshot query results without retaining the mutable collider or ray scratch data. */
export function traceRay(world: CollisionWorld, origin: Triple, direction: Triple, range: number) {
  const hit = world.raycast3D(...origin, ...direction, range);
  return {
    origin: [...origin],
    direction: [...direction],
    range,
    hit: hit && {
      id: hit.hitId,
      distance: hit.dist,
      point: [hit.x, hit.y, hit.z],
      normal: [hit.normalX, hit.normalY, hit.normalZ],
      bounds: outline(hit.collider),
    },
  };
}

export interface PanelPiece extends Fragment {
  center: Triple;
  size: Triple;
  threshold: number;
}

export interface BreakablePanelOptions {
  debris?: DebrisPool;
  shardsPerPiece?: number;
  debrisLifetime?: number;
  debrisSeed?: number;
}

/** Static, axis-aligned panel. Commit a batch of impacts once per simulation tick. */
export class BreakablePanel {
  private readonly pieces: PanelPiece[];
  private readonly piecesById = new Map<string, PanelPiece>();
  private readonly removed = new Set<string>();
  private readonly debris?: DebrisPool;
  private readonly shardsPerPiece?: number;
  private readonly debrisLifetime?: number;
  private readonly debrisSeed: number;
  private lastTick = -1;
  constructor(
    private readonly world: CollisionWorld,
    pieces: PanelPiece[],
    saved?: { tick: number; removed: string[] },
    options?: BreakablePanelOptions,
  ) {
    this.pieces = structuredClone(pieces);
    const ids = new Set(pieces.map((p) => p.id));
    for (const p of this.pieces) {
      if (
        !p.id ||
        world.get(p.id) ||
        p.neighbors.some((id) => !ids.has(id)) ||
        !p.center.every((v) => Number.isFinite(v) && Math.abs(v) < 1e7) ||
        !p.size.every((v) => v > 0 && v <= 256) ||
        !Number.isFinite(p.threshold) ||
        p.threshold <= 0
      )
        throw Error('Invalid panel piece');
      this.piecesById.set(p.id, p);
    }
    if (options?.shardsPerPiece !== undefined && (!Number.isSafeInteger(options.shardsPerPiece) || options.shardsPerPiece < 0))
      throw RangeError('Invalid shardsPerPiece');
    if (options?.debrisLifetime !== undefined && (!Number.isFinite(options.debrisLifetime) || options.debrisLifetime <= 0))
      throw RangeError('Invalid debrisLifetime');
    this.debris = options?.debris;
    this.shardsPerPiece = options?.shardsPerPiece;
    this.debrisLifetime = options?.debrisLifetime;
    this.debrisSeed = options?.debrisSeed ?? 0;
    if (saved) {
      if (!Number.isSafeInteger(saved.tick) || saved.tick < -1 || saved.removed.some((id) => !ids.has(id)))
        throw Error('Invalid panel checkpoint');
      this.lastTick = saved.tick;
      for (const id of saved.removed) this.removed.add(id);
    }
    if (detached(pieces, this.removed).length) throw Error('Unsupported panel');
    for (const p of pieces)
      if (!this.removed.has(p.id)) {
        const [x, y, z] = p.center,
          [w, h, d] = p.size;
        world.addBoxCenter(p.id, x, z, w, d, 'panel', h, y - h / 2);
      }
  }
  commit(tick: number, impacts: readonly { id: string; force: number }[]) {
    if (!Number.isSafeInteger(tick) || tick <= this.lastTick) throw Error('Stale panel tick');
    const broken = new Set<string>();
    for (const { id, force } of impacts) {
      const p = this.piecesById.get(id);
      if (!p || !Number.isFinite(force) || force < 0) throw Error('Invalid impact');
      if (!this.removed.has(id) && force >= p.threshold) broken.add(id);
    }
    for (const id of detached(this.pieces, new Set([...this.removed, ...broken]))) broken.add(id);
    const ordered = [...broken].sort();
    for (const id of ordered) {
      this.world.remove(id);
      this.removed.add(id);
      if (this.debris && tick >= 0) {
        const p = this.piecesById.get(id)!;
        this.debris.emit({
          sourceId: id,
          tick,
          center: p.center,
          size: p.size,
          count: this.shardsPerPiece,
          lifetime: this.debrisLifetime,
          seed: this.debrisSeed,
        });
      }
    }
    this.lastTick = tick;
    return ordered;
  }
  snapshot() {
    return { tick: this.lastTick, removed: [...this.removed].sort() };
  }
  debrisStats() {
    return this.debris?.stats() ?? null;
  }
  dispose() {
    for (const p of this.pieces) if (!this.removed.has(p.id)) this.world.remove(p.id);
  }
}

export interface NavTile {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}
export interface Gate {
  a: string;
  b: string;
  blockers: string[];
}
/** Authored rectangular floor tiles. Gates span their common edge. Recompute after structural changes. */
export function tileRoute(
  tiles: NavTile[],
  gates: Gate[],
  world: CollisionWorld,
  start: string,
  end: string,
  diameter: number,
) {
  const loaded = new Map<string, NavTile>(),
    graph = new Map<string, Portal[]>();
  for (const t of tiles) {
    if (
      loaded.has(t.id) ||
      ![t.minX, t.maxX, t.minZ, t.maxZ].every(Number.isFinite) ||
      t.maxX <= t.minX ||
      t.maxZ <= t.minZ
    )
      throw Error('Invalid tile');
    loaded.set(t.id, t);
    if (Math.min(t.maxX - t.minX, t.maxZ - t.minZ) >= diameter) graph.set(t.id, []);
  }
  for (const gate of gates) {
    const a = loaded.get(gate.a),
      b = loaded.get(gate.b);
    if (!a || !b || gate.blockers.some((id) => world.get(id))) continue;
    const x = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX),
      z = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ);
    if (Math.min(x, z) !== 0 || Math.max(x, z) <= 0) throw Error('Tiles need a shared edge');
    const width = Math.max(x, z),
      cost = Math.hypot(a.minX + a.maxX - b.minX - b.maxX, a.minZ + a.maxZ - b.minZ) / 2;
    graph.get(a.id)?.push({ to: b.id, width, cost });
    graph.get(b.id)?.push({ to: a.id, width, cost });
  }
  return route(graph, start, end, diameter);
}

export type Point2D = [number, number];

export type TileWaypointBlockedReason =
  | 'none'
  | 'unloaded'
  | 'no-path'
  | 'budget-exhausted'
  | 'blocked-start'
  | 'blocked-end'
  | 'blocked-segment';

export interface TileWaypointOptions {
  startPos?: Point2D;
  endPos?: Point2D;
  maxExpansions?: number;
  clearanceSamples?: number;
  tags?: readonly string[];
}

export interface TileWaypointResult {
  tiles: string[] | null;
  waypoints: Point2D[] | null;
  expanded: number;
  limit: number;
  exhausted: boolean;
  blockedReason: TileWaypointBlockedReason;
  checkedSamples: number;
}

const CLEARANCE_EPS = 1e-6;
const DEFAULT_MAX_EXPANSIONS = 1024;
const DEFAULT_MAX_CLEARANCE_SAMPLES = 16;
const MAX_CLEARANCE_SAMPLES = 256;
const SEGMENT_CHUNK_LENGTH = 16;
const MAX_BROADPHASE_RADIUS = 256;

function signedDistanceToColliderXZ(c: Collider, x: number, z: number): number {
  if (c.kind === 'circle') {
    return Math.hypot(x - c.x, z - c.z) - c.radius;
  }
  if (c.kind === 'box') {
    const dx = Math.max(c.minX - x, 0, x - c.maxX);
    const dz = Math.max(c.minZ - z, 0, z - c.maxZ);
    if (dx > 0 || dz > 0) return Math.hypot(dx, dz);
    return -Math.min(x - c.minX, c.maxX - x, z - c.minZ, c.maxZ - z);
  }
  const dx = x - c.cx;
  const dz = z - c.cz;
  const lx = dx * c.cos - dz * c.sin;
  const lz = dx * c.sin + dz * c.cos;
  const ox = Math.max(-c.halfW - lx, 0, lx - c.halfW);
  const oz = Math.max(-c.halfD - lz, 0, lz - c.halfD);
  if (ox > 0 || oz > 0) return Math.hypot(ox, oz);
  return -Math.min(c.halfW - Math.abs(lx), c.halfD - Math.abs(lz));
}

function isPointClearXZ(
  world: CollisionWorld,
  x: number,
  z: number,
  radius: number,
  scratch: Collider[],
  tags?: readonly string[],
): boolean {
  const queryRadius = Math.max(CLEARANCE_EPS, radius);
  const hits = world.queryRadius(x, z, queryRadius, tags, scratch);
  const limit = radius - CLEARANCE_EPS;
  for (let i = 0; i < hits.length; i++) {
    if (signedDistanceToColliderXZ(hits[i], x, z) < limit) return false;
  }
  return true;
}

function checkSegmentClearXZ(
  world: CollisionWorld,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  radius: number,
  maxSamples: number,
  scratch: Collider[],
  tags?: readonly string[],
): { clear: boolean; samples: number } {
  // Exact continuous check: the swept disc (segment ⊕ radius) is tested against each candidate
  // collider analytically, so thin obstacles between sample points cannot be missed. The broad
  // phase walks the segment in at most `maxSamples` chunks, each queried with a conservative
  // bounding circle. `samples` counts broad-phase queries.
  const len = Math.hypot(bx - ax, bz - az);
  if (!Number.isFinite(len)) return { clear: false, samples: 0 };
  const limit = radius - CLEARANCE_EPS;
  const chunks = Math.max(1, Math.min(maxSamples, Math.ceil(len / SEGMENT_CHUNK_LENGTH)));
  const chunkLen = len / chunks;
  const queryRadius = chunkLen / 2 + Math.max(radius, CLEARANCE_EPS) + CLEARANCE_EPS;
  // Fail closed on extreme inputs instead of issuing enormous broad-phase queries.
  if (queryRadius > MAX_BROADPHASE_RADIUS) return { clear: false, samples: 0 };
  for (let i = 0; i < chunks; i++) {
    const t0 = i / chunks;
    const t1 = (i + 1) / chunks;
    const sx = ax + (bx - ax) * t0;
    const sz = az + (bz - az) * t0;
    const ex = i === chunks - 1 ? bx : ax + (bx - ax) * t1;
    const ez = i === chunks - 1 ? bz : az + (bz - az) * t1;
    const hits = world.queryRadius((sx + ex) / 2, (sz + ez) / 2, queryRadius, tags, scratch);
    for (let h = 0; h < hits.length; h++) {
      if (segmentBlockedByCollider(hits[h], sx, sz, ex, ez, limit)) return { clear: false, samples: i + 1 };
    }
  }
  return { clear: true, samples: chunks };
}

function pointSegmentDistance(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const d2 = dx * dx + dz * dz;
  const t = d2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / d2)) : 0;
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

/**
 * Whether a segment (in the rectangle's local frame, rectangle = [-hw,hw]x[-hd,hd]) comes closer than
 * `limit` to the rectangle, using the same signed-distance convention as `signedDistanceToColliderXZ`.
 */
function segmentBlockedByRect(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  hw: number,
  hd: number,
  limit: number,
): boolean {
  // Slab clip of the segment against the rectangle.
  let t0 = 0;
  let t1 = 1;
  let inside = true;
  const dx = bx - ax;
  const dz = bz - az;
  const axes: [number, number, number][] = [
    [ax, dx, hw],
    [az, dz, hd],
  ];
  for (const [o, d, h] of axes) {
    if (Math.abs(d) < 1e-12) {
      if (Math.abs(o) > h) inside = false;
    } else {
      let u0 = (-h - o) / d;
      let u1 = (h - o) / d;
      if (u0 > u1) [u0, u1] = [u1, u0];
      t0 = Math.max(t0, u0);
      t1 = Math.min(t1, u1);
    }
  }
  if (inside && t0 <= t1) {
    if (limit > 0) return true;
    // Deepest penetration: maximize min of four linear functions over [t0, t1].
    const lin: [number, number][] = [
      [hw - ax, -dx],
      [hw + ax, dx],
      [hd - az, -dz],
      [hd + az, dz],
    ];
    const eval_ = (t: number) => Math.min(...lin.map(([c0, c1]) => c0 + c1 * t));
    let depth = Math.max(eval_(t0), eval_(t1));
    for (let i = 0; i < 4; i++) {
      for (let j = i + 1; j < 4; j++) {
        const g1 = lin[i][1] - lin[j][1];
        if (Math.abs(g1) < 1e-12) continue;
        const t = (lin[j][0] - lin[i][0]) / g1;
        if (t >= t0 && t <= t1) depth = Math.max(depth, eval_(t));
      }
    }
    return depth > -limit;
  }
  if (limit <= 0) return false;
  // Disjoint convex shapes: closest pair involves a segment endpoint or a rectangle corner.
  const rd = (px: number, pz: number) => Math.hypot(Math.max(-hw - px, 0, px - hw), Math.max(-hd - pz, 0, pz - hd));
  let best = Math.min(rd(ax, az), rd(bx, bz));
  for (const sx of [-hw, hw]) {
    for (const sz of [-hd, hd]) best = Math.min(best, pointSegmentDistance(sx, sz, ax, az, bx, bz));
  }
  return best < limit;
}

function segmentBlockedByCollider(c: Collider, ax: number, az: number, bx: number, bz: number, limit: number): boolean {
  if (c.kind === 'circle') return pointSegmentDistance(c.x, c.z, ax, az, bx, bz) < c.radius + limit;
  if (c.kind === 'box') {
    const cx = (c.minX + c.maxX) / 2;
    const cz = (c.minZ + c.maxZ) / 2;
    return segmentBlockedByRect(ax - cx, az - cz, bx - cx, bz - cz, (c.maxX - c.minX) / 2, (c.maxZ - c.minZ) / 2, limit);
  }
  const toLocal = (x: number, z: number): [number, number] => {
    const dx = x - c.cx;
    const dz = z - c.cz;
    return [dx * c.cos - dz * c.sin, dx * c.sin + dz * c.cos];
  };
  const [lax, laz] = toLocal(ax, az);
  const [lbx, lbz] = toLocal(bx, bz);
  return segmentBlockedByRect(lax, laz, lbx, lbz, c.halfW, c.halfD, limit);
}

function tileCenter(t: NavTile): Point2D {
  return [(t.minX + t.maxX) / 2, (t.minZ + t.maxZ) / 2];
}

function isInsideTile(t: NavTile, p: Point2D): boolean {
  return p[0] >= t.minX - CLEARANCE_EPS && p[0] <= t.maxX + CLEARANCE_EPS && p[1] >= t.minZ - CLEARANCE_EPS && p[1] <= t.maxZ + CLEARANCE_EPS;
}

/**
 * Compute deterministic, clearance-checked world waypoints through rectangular tile gates.
 *
 * Checks:
 * - Tile validity and minimum tile width >= `diameter`
 * - Gate blocker IDs in `world` and shared-edge portal width >= `diameter`
 * - Unlisted obstacle clearance at each portal midpoint (within `diameter / 2`)
 * - Bounded graph search via `routeBounded` (`maxExpansions`)
 * - Exact swept-disc segment clearance along every consecutive waypoint pair; `clearanceSamples` caps
 *   the broad-phase queries per segment (extreme segment/diameter sizes fail closed as `blocked-segment`)
 */
export function tileWaypoints(
  tiles: NavTile[],
  gates: Gate[],
  world: CollisionWorld,
  start: string,
  end: string,
  diameter: number,
  options: TileWaypointOptions = {},
): TileWaypointResult {
  if (!Number.isFinite(diameter) || diameter < 0) throw RangeError('Invalid diameter');
  const limit = options.maxExpansions ?? DEFAULT_MAX_EXPANSIONS;
  const maxSamples = options.clearanceSamples ?? DEFAULT_MAX_CLEARANCE_SAMPLES;
  if (!Number.isSafeInteger(limit) || limit < 0) throw RangeError('Invalid expansion budget');
  if (!Number.isSafeInteger(maxSamples) || maxSamples < 2 || maxSamples > MAX_CLEARANCE_SAMPLES) {
    throw RangeError('Invalid clearanceSamples');
  }

  const radius = diameter / 2;
  const loaded = new Map<string, NavTile>();
  const graph = new Map<string, Portal[]>();
  const portals = new Map<string, { midpoint: Point2D; width: number }>();
  const scratch: Collider[] = [];

  for (const t of tiles) {
    if (
      loaded.has(t.id) ||
      ![t.minX, t.maxX, t.minZ, t.maxZ].every(Number.isFinite) ||
      t.maxX <= t.minX ||
      t.maxZ <= t.minZ
    )
      throw Error('Invalid tile');
    loaded.set(t.id, t);
    if (Math.min(t.maxX - t.minX, t.maxZ - t.minZ) >= diameter - CLEARANCE_EPS) {
      graph.set(t.id, []);
    }
  }

  const startTile = loaded.get(start);
  const endTile = loaded.get(end);
  if (options.startPos) {
    if (!options.startPos.every(Number.isFinite)) throw RangeError('Invalid startPos');
    if (startTile && !isInsideTile(startTile, options.startPos)) throw Error('startPos outside start tile');
  }
  if (options.endPos) {
    if (!options.endPos.every(Number.isFinite)) throw RangeError('Invalid endPos');
    if (endTile && !isInsideTile(endTile, options.endPos)) throw Error('endPos outside end tile');
  }

  if (!startTile || !endTile || !graph.has(start) || !graph.has(end)) {
    return {
      tiles: null,
      waypoints: null,
      expanded: 0,
      limit,
      exhausted: false,
      blockedReason: 'unloaded',
      checkedSamples: 0,
    };
  }

  const edgeKey = (a: string, b: string) => (a < b ? `${a}\0${b}` : `${b}\0${a}`);

  for (const gate of gates) {
    const a = loaded.get(gate.a);
    const b = loaded.get(gate.b);
    if (!a || !b || gate.blockers.some((id) => world.get(id))) continue;
    const minX = Math.max(a.minX, b.minX);
    const maxX = Math.min(a.maxX, b.maxX);
    const minZ = Math.max(a.minZ, b.minZ);
    const maxZ = Math.min(a.maxZ, b.maxZ);
    const spanX = maxX - minX;
    const spanZ = maxZ - minZ;
    if (Math.min(spanX, spanZ) !== 0 || Math.max(spanX, spanZ) <= 0) {
      throw Error('Tiles need a shared edge');
    }
    const width = Math.max(spanX, spanZ);
    if (width < diameter - CLEARANCE_EPS) continue;
    if (!graph.has(a.id) || !graph.has(b.id)) continue;

    const midpoint: Point2D = [(minX + maxX) / 2, (minZ + maxZ) / 2];
    if (!isPointClearXZ(world, midpoint[0], midpoint[1], radius, scratch, options.tags)) {
      continue;
    }

    const ca = tileCenter(a);
    const cb = tileCenter(b);
    const cost = Math.hypot(ca[0] - cb[0], ca[1] - cb[1]);
    graph.get(a.id)!.push({ to: b.id, width, cost });
    graph.get(b.id)!.push({ to: a.id, width, cost });

    const key = edgeKey(a.id, b.id);
    const existing = portals.get(key);
    if (
      !existing ||
      width > existing.width ||
      (width === existing.width &&
        (midpoint[0] < existing.midpoint[0] ||
          (midpoint[0] === existing.midpoint[0] && midpoint[1] < existing.midpoint[1])))
    ) {
      portals.set(key, { midpoint, width });
    }
  }

  const startWp: Point2D = options.startPos ? [options.startPos[0], options.startPos[1]] : tileCenter(startTile);
  const endWp: Point2D = options.endPos ? [options.endPos[0], options.endPos[1]] : tileCenter(endTile);

  let checkedSamples = 1;
  if (!isPointClearXZ(world, startWp[0], startWp[1], radius, scratch, options.tags)) {
    return {
      tiles: null,
      waypoints: null,
      expanded: 0,
      limit,
      exhausted: false,
      blockedReason: 'blocked-start',
      checkedSamples,
    };
  }
  checkedSamples++;
  if (!isPointClearXZ(world, endWp[0], endWp[1], radius, scratch, options.tags)) {
    return {
      tiles: null,
      waypoints: null,
      expanded: 0,
      limit,
      exhausted: false,
      blockedReason: 'blocked-end',
      checkedSamples,
    };
  }

  const routed = routeBounded(graph, start, end, diameter, limit);
  if (!routed.path) {
    return {
      tiles: null,
      waypoints: null,
      expanded: routed.expanded,
      limit: routed.limit,
      exhausted: routed.exhausted,
      blockedReason: routed.exhausted ? 'budget-exhausted' : 'no-path',
      checkedSamples,
    };
  }

  const waypoints: Point2D[] = [startWp];
  for (let i = 0; i < routed.path.length - 1; i++) {
    const portal = portals.get(edgeKey(routed.path[i], routed.path[i + 1]))!;
    waypoints.push([portal.midpoint[0], portal.midpoint[1]]);
  }
  if (routed.path.length > 1 || Math.hypot(endWp[0] - startWp[0], endWp[1] - startWp[1]) > CLEARANCE_EPS) {
    waypoints.push(endWp);
  }

  for (let i = 0; i < waypoints.length - 1; i++) {
    const a = waypoints[i];
    const b = waypoints[i + 1];
    const check = checkSegmentClearXZ(world, a[0], a[1], b[0], b[1], radius, maxSamples, scratch, options.tags);
    checkedSamples += check.samples;
    if (!check.clear) {
      return {
        tiles: routed.path,
        waypoints: null,
        expanded: routed.expanded,
        limit: routed.limit,
        exhausted: false,
        blockedReason: 'blocked-segment',
        checkedSamples,
      };
    }
  }

  return {
    tiles: routed.path,
    waypoints,
    expanded: routed.expanded,
    limit: routed.limit,
    exhausted: false,
    blockedReason: 'none',
    checkedSamples,
  };
}
