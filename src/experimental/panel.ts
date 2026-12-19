import { CollisionWorld } from '../physics/collision';
import { detached, outline, route, type Fragment, type Portal } from './spatial';
import type { Triple } from './scene';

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

/** Static, axis-aligned panel. Commit a batch of impacts once per simulation tick. */
export class BreakablePanel {
  private readonly pieces: PanelPiece[];
  private readonly removed = new Set<string>();
  private lastTick = -1;
  constructor(
    private readonly world: CollisionWorld,
    pieces: PanelPiece[],
    saved?: { tick: number; removed: string[] },
  ) {
    this.pieces = structuredClone(pieces);
    const ids = new Set(pieces.map((p) => p.id));
    for (const p of pieces) {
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
    }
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
      const p = this.pieces.find((p) => p.id === id);
      if (!p || !Number.isFinite(force) || force < 0) throw Error('Invalid impact');
      if (!this.removed.has(id) && force >= p.threshold) broken.add(id);
    }
    for (const id of detached(this.pieces, new Set([...this.removed, ...broken]))) broken.add(id);
    for (const id of broken) {
      this.world.remove(id);
      this.removed.add(id);
    }
    this.lastTick = tick;
    return [...broken].sort();
  }
  snapshot() {
    return { tick: this.lastTick, removed: [...this.removed].sort() };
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
