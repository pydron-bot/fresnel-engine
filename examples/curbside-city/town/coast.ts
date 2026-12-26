/**
 * What Curbside's sea knows of its coast (`SeaCoast`): depth, shelter, the foam round piles and rocks, and calm water
 * under low bridges. Plain numbers from the map, its field and its hills, without three.js: a worker can do it.
 */
import type { CityMapFile } from '../../../src/kits/urban/index';
import { seaCoastSteps, type SeaCoast } from '../../../src/webgpu/water/seaCoast';
import { gridHeight, type LiftGrid } from '../../../src/world/liftGrid';
import type { Steps } from '../../../src/core/steps';
import type { Foot } from '../causewayPlan';
import { coastDistance, sandDistance, type IslandField } from '../island/islandField';
import { islandBounds } from '../island/mapField';
import type { RoadGraph } from '../island/roadGraph';
import { coastDepth } from '../seaDepth';

/** Fixed pier pilings & bridge piles so `StormSea`'s waterline collar clings to them at zero draw cost. */
/** What the sea foams round, if it stands in it. */
export const standsInWater = (kind?: string): boolean => !!kind && /rock|boulder|pile|stack/i.test(kind);

export interface WaterCollar {
  x: number;
  z: number;
  r: number;
}

export function planWaterCollars(
  map: Pick<CityMapFile, 'piers' | 'props'>,
  field: IslandField,
  /** The bridges' (`causewayPlan.ts`). */
  feet: readonly Foot[] = [],
): WaterCollar[] {
  const collars: WaterCollar[] = [];
  for (const p of (map.piers ?? []) as readonly { x: number; z: number; rot: number; length: number; width: number }[]) {
    const sx = Math.sin(p.rot), cz = Math.cos(p.rot);
    const rx = cz, rz = -sx;
    const hw = Math.max(0.8, p.width * 0.5 - 0.3);
    const steps = Math.max(2, Math.round(p.length / 10));
    for (let i = 1; i <= steps; i++) {
      const d = (i / steps) * p.length;
      const px = p.x + sx * d, pz = p.z + cz * d;
      for (const side of [-1, 1]) {
        const cx = px + rx * hw * side, czp = pz + rz * hw * side;
        if (coastDistance(field, cx, czp) < 0.2) collars.push({ x: cx, z: czp, r: 1.6 });
      }
    }
  }
  collars.push(...feet);
  for (const prop of (map.props ?? []) as readonly { kind?: string; x: number; z: number }[]) {
    if (standsInWater(prop.kind) && coastDistance(field, prop.x, prop.z) < 0.5) {
      collars.push({ x: prop.x, z: prop.z, r: 1.9 });
    }
  }
  return collars;
}

/** Spatial grid around water collars returning `0..1` piling foam without lifting the seabed depth under deep piers. */
function collarLookup(collars: readonly WaterCollar[]): ((x: number, z: number) => number) | null {
  if (collars.length === 0) return null;
  const cell = 16;
  const buckets = new Map<number, WaterCollar[]>();
  const keyOf = (cx: number, cz: number) => (cx + 32768) * 65536 + (cz + 32768);
  for (const c of collars) {
    const pad = c.r + 3.2;
    const x0 = Math.floor((c.x - pad) / cell), x1 = Math.floor((c.x + pad) / cell);
    const z0 = Math.floor((c.z - pad) / cell), z1 = Math.floor((c.z + pad) / cell);
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        const k = keyOf(cx, cz);
        let list = buckets.get(k);
        if (!list) {
          list = [];
          buckets.set(k, list);
        }
        list.push(c);
      }
    }
  }
  return (x, z) => {
    const list = buckets.get(keyOf(Math.floor(x / cell), Math.floor(z / cell)));
    if (!list) return 0;
    let best = 0;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      const dist = Math.hypot(x - c.x, z - c.z) - c.r;
      if (dist < 3.0) {
        const t = Math.max(0, Math.min(1, 1 - dist / 3.0));
        best = Math.max(best, t * t * (3 - 2 * t));
      }
    }
    return best;
  };
}

/** Spatial grid of low over-water road segments so waves flatten strictly beneath causeways (`y ≈ 0.04 m`). */
function causewayDeckMask(graph: RoadGraph, field: IslandField, over: (x: number, z: number) => number): ((x: number, z: number) => number) | null {
  interface Seg { ax: number; az: number; bx: number; bz: number; hw: number }
  const cell = 32;
  const buckets = new Map<number, Seg[]>();
  const pad = 16;
  const keyOf = (cx: number, cz: number) => (cx + 32768) * 65536 + (cz + 32768);
  let added = 0;
  for (let e = 0; e < graph.edges.length; e++) {
    const E = graph.edges[e];
    if (E.deck && E.deck.height >= 1.8) continue;
    const hw = E.width * 0.5;
    for (let i = 0; i < E.xs.length - 1; i++) {
      const ax = E.xs[i], az = E.zs[i], bx = E.xs[i + 1], bz = E.zs[i + 1];
      const mx = (ax + bx) * 0.5, mz = (az + bz) * 0.5;
      // Waves go under a high bridge.
      if (over(mx, mz) >= 1.8) continue;
      if (coastDistance(field, mx, mz) > 6 && coastDistance(field, ax, az) > 6 && coastDistance(field, bx, bz) > 6) continue;
      const seg: Seg = { ax, az, bx, bz, hw };
      const x0 = Math.floor((Math.min(ax, bx) - hw - pad) / cell);
      const x1 = Math.floor((Math.max(ax, bx) + hw + pad) / cell);
      const z0 = Math.floor((Math.min(az, bz) - hw - pad) / cell);
      const z1 = Math.floor((Math.max(az, bz) + hw + pad) / cell);
      for (let cz = z0; cz <= z1; cz++) {
        for (let cx = x0; cx <= x1; cx++) {
          const k = keyOf(cx, cz);
          let list = buckets.get(k);
          if (!list) buckets.set(k, (list = []));
          list.push(seg);
        }
      }
      added++;
    }
  }
  if (added === 0) return null;
  const inner = 4.5, outer = 14.0;
  return (x, z) => {
    const list = buckets.get(keyOf(Math.floor(x / cell), Math.floor(z / cell)));
    if (!list) return 1;
    let best = Infinity;
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      const dx = s.bx - s.ax, dz = s.bz - s.az;
      const len2 = dx * dx + dz * dz;
      const t = len2 > 1e-6 ? Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / len2)) : 0;
      const dist = Math.hypot(x - (s.ax + dx * t), z - (s.az + dz * t)) - s.hw;
      if (dist < best) best = dist;
    }
    if (best <= inner) return 0;
    if (best >= outer) return 1;
    const u = (best - inner) / (outer - inner);
    return u * u * (3 - 2 * u);
  };
}

export interface CoastInput {
  map: Pick<CityMapFile, 'surfaces' | 'piers' | 'props'>;
  field: IslandField;
  /** The hills, on a map that has some. */
  hills: LiftGrid | null;
  /** What stands in the water under the bridges. */
  feet: readonly Foot[];
  /** Cells along the square, by tier. */
  resolution: number;
  quay: boolean;
  /** The same shelter everywhere, if the place says so. */
  shelter: number | null;
}
export function* curbsideCoastSteps(o: CoastInput, graph: RoadGraph): Steps<SeaCoast> {
  const { field, hills, map } = o, b = islandBounds(map as CityMapFile, graph);
  const far = Math.max(Math.abs(b.minX), Math.abs(b.maxX), Math.abs(b.minZ), Math.abs(b.maxZ));
  const { depthAt, shelterAt } = coastDepth({ shoreAt: (x, z) => coastDistance(field, x, z), sandAt: (x, z) => sandDistance(field, x, z), quay: o.quay });
  const collarAt = collarLookup(planWaterCollars(map, field, o.feet));
  const deckMaskAt = causewayDeckMask(graph, field, (x, z) => (hills ? gridHeight(hills, hills.heights, x, z) - gridHeight(hills, hills.ground ?? hills.heights, x, z) : 0));
  yield 'the sea: piles and bridges';
  return yield* seaCoastSteps({
    size: Math.min(2048, Math.max(960, Math.ceil(((far + 180) * 2) / 64) * 64)),
    resolution: o.resolution,
    depthAt,
    shelterAt: (x, z) => o.shelter ?? shelterAt(x, z),
    ...(collarAt && { collarAt }),
    ...(deckMaskAt && { deckMaskAt }),
  });
}
