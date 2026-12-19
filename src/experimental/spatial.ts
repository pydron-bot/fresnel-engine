import { colliderMinY, colliderMaxY, type Collider } from '../physics/collision';
/** World-space debug footprint. Match CollisionWorld's local-to-world yaw. */
export function outline(c: Collider) {
  const y = [colliderMinY(c), colliderMaxY(c)];
  if (c.kind === 'circle')
    return {
      y,
      points: Array.from({ length: 32 }, (_, i) => [
        c.x + c.radius * Math.cos((i * Math.PI) / 16),
        c.z + c.radius * Math.sin((i * Math.PI) / 16),
      ]),
    };
  const [x, z, w, d, cos, sin] =
    c.kind === 'box'
      ? [(c.maxX + c.minX) / 2, (c.maxZ + c.minZ) / 2, (c.maxX - c.minX) / 2, (c.maxZ - c.minZ) / 2, 1, 0]
      : [c.cx, c.cz, c.halfW, c.halfD, c.cos, c.sin];
  return {
    y,
    points: [
      [-w, -d],
      [w, -d],
      [w, d],
      [-w, d],
    ].map(([a, b]) => [x + a * cos + b * sin, z - a * sin + b * cos]),
  };
}
/** Square load window with one extra cell of eviction hysteresis. */
export function planCells(
  x: number,
  z: number,
  size: number,
  radius: number,
  resident: ReadonlySet<string>,
  budget: number,
) {
  if (
    ![x, z, size].every(Number.isFinite) ||
    size <= 0 ||
    !Number.isInteger(radius) ||
    radius < 0 ||
    radius > 128 ||
    !Number.isSafeInteger(budget) ||
    budget < 0
  )
    throw RangeError('Invalid window');
  const cx = Math.floor(x / size),
    cz = Math.floor(z / size);
  if (![cx, cz].every((n) => Number.isSafeInteger(n) && Math.abs(n) < Number.MAX_SAFE_INTEGER - 130))
    throw RangeError('Cell out of range');
  const keep = new Set<string>(),
    pending: { id: string; distance: number }[] = [];
  for (let i = -radius - 1; i <= radius + 1; i++)
    for (let j = -radius - 1; j <= radius + 1; j++) {
      const id = cx + i + ',' + (cz + j);
      keep.add(id);
      if (!resident.has(id) && Math.max(Math.abs(i), Math.abs(j)) <= radius)
        pending.push({ id, distance: i * i + j * j });
    }
  return {
    load: pending
      .sort((a, b) => a.distance - b.distance)
      .slice(0, budget)
      .map((p) => p.id),
    evict: [...resident].filter((k) => !keep.has(k)).sort(),
  };
}
export interface Fragment {
  id: string;
  anchored: boolean;
  neighbors: string[];
}
/** Edges point from each support to the pieces it holds up. */
export function detached(pieces: Fragment[], broken: ReadonlySet<string>) {
  const byId = new Map(pieces.map((p) => [p.id, p]));
  if (byId.size !== pieces.length) throw Error('Duplicate fragment');
  const stack = pieces.filter((p) => p.anchored).map((p) => p.id),
    supported = new Set<string>();
  while (stack.length) {
    const id = stack.pop()!;
    if (supported.has(id) || broken.has(id)) continue;
    const piece = byId.get(id);
    if (!piece) throw Error('Unknown fragment');
    supported.add(id);
    stack.push(...piece.neighbors);
  }
  return pieces
    .filter((p) => !broken.has(p.id) && !supported.has(p.id))
    .map((p) => p.id)
    .sort();
}
export interface Portal {
  to: string;
  cost: number;
  width: number;
}
/** Dijkstra over loaded polygon adjacency. Missing destinations are unloaded. */
export function route(graph: ReadonlyMap<string, Portal[]>, start: string, end: string, diameter: number) {
  if (!Number.isFinite(diameter) || diameter < 0) throw RangeError('Invalid diameter');
  if (!graph.has(start) || !graph.has(end)) return null;
  const distance = new Map([[start, 0]]),
    prev = new Map<string, string>(),
    open = new Set([start]);
  while (open.size) {
    let id = [...open].reduce((a, b) => (distance.get(a)! <= distance.get(b)! ? a : b));
    open.delete(id);
    if (id === end) {
      const path = [id];
      while (prev.has(id)) {
        id = prev.get(id)!;
        path.push(id);
      }
      return path.reverse();
    }
    for (const e of graph.get(id)!) {
      if (!Number.isFinite(e.cost) || e.cost < 0 || !Number.isFinite(e.width)) throw RangeError('Invalid portal');
      if (!graph.has(e.to) || e.width < diameter) continue;
      const d = distance.get(id)! + e.cost;
      if (d < (distance.get(e.to) ?? Infinity)) {
        distance.set(e.to, d);
        prev.set(e.to, id);
        open.add(e.to);
      }
    }
  }
  return null;
}
