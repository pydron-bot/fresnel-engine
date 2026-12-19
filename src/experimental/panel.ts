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
  const len = Math.hypot(bx - ax, bz - az);
  if (len <= CLEARANCE_EPS) {
    return { clear: isPointClearXZ(world, ax, az, radius, scratch, tags), samples: 1 };
  }
  const stepHint = Math.max(0.1, radius > 0 ? radius * 0.5 : 0.25);
  const steps = Math.max(2, Math.min(maxSamples, Math.ceil(len / stepHint) + 1));
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1);
    const x = ax + (bx - ax) * t;
    const z = az + (bz - az) * t;
    if (!isPointClearXZ(world, x, z, radius, scratch, tags)) {
      return { clear: false, samples: i + 1 };
    }
  }
  return { clear: true, samples: steps };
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
 * - Bounded segment clearance sampling along every consecutive waypoint pair (`clearanceSamples`)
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
