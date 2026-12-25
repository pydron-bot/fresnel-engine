/**
 * Low Key's flame trees (6.8.0, look parity; original `islandDressing.ts`): the island's red-orange poincianas. One
 * yard tree in three by a house (a round or tall tree within half the house's size + 10 m of it), and every other palm
 * down a boulevard's median, become props.glb's `flame_tree` (the port drew them all as the map file's tree kinds, so
 * Low Key read as a pine wood beside the palms). Pure: the map's props in, a new list out, in the original's order.
 */
import { Centrelines, type RampMapSource } from './ramps';

export interface FlameTreeProp {
  kind: string;
  x: number;
  z: number;
  scale?: number;
}

/** The map's props with the original's flame trees swapped in. */
export function withFlameTrees<P extends FlameTreeProp>(map: RampMapSource & { lots: ReadonlyArray<{ kind: string; x: number; z: number; w: number; d: number }> }, props: readonly P[]): P[] {
  const houses = map.lots.filter((l) => l.kind === 'house');
  const lines = new Centrelines({ ...map, roads: { ...map.roads, edges: map.roads.edges } });
  /** The nearest road within 4 m (`RoadGraph.nearest`): its kind and the distance off its centreline. */
  const nearest = (x: number, z: number): { kind: string; off: number } | null => {
    let best: { kind: string; off: number } | null = null;
    for (const e of lines.edges) {
      for (let i = 0; i + 1 < e.xs.length; i++) {
        const ax = e.xs[i], az = e.zs[i], dx = e.xs[i + 1] - ax, dz = e.zs[i + 1] - az;
        // (Most roads are nowhere near.)
        if (x < Math.min(ax, ax + dx) - 4.01 || x > Math.max(ax, ax + dx) + 4.01 || z < Math.min(az, az + dz) - 4.01 || z > Math.max(az, az + dz) + 4.01) continue;
        const l2 = dx * dx + dz * dz;
        const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
        const off = Math.hypot(ax + dx * t - x, az + dz * t - z);
        if (off <= 4 && (!best || off < best.off)) best = { kind: e.kind, off };
      }
    }
    return best;
  };
  let yard = 0;
  let median = 0;
  return props.map((p) => {
    if (p.kind === 'tree_round' || p.kind === 'tree_tall') {
      if (!houses.some((h) => Math.hypot(h.x - p.x, h.z - p.z) < Math.max(h.w, h.d) / 2 + 10)) return p;
      if (yard++ % 3 !== 0) return p;
      const s = p.scale ?? 1;
      return { ...p, kind: 'flame_tree', scale: 0.85 + (s - 0.85) * 0.5 };
    }
    if (p.kind === 'palm') {
      const h = nearest(p.x, p.z);
      if (!h || h.kind !== 'boulevard' || h.off > 1) return p;
      if (median++ % 2 !== 1) return p;
      return { ...p, kind: 'flame_tree', scale: 0.9 };
    }
    return p;
  });
}
