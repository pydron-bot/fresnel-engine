import { groundAt, segments, span, stride } from './landscape';
import type { StudioTile } from './worldTiles';

export interface RoadPoint {
  x: number;
  y: number;
  z: number;
}
export interface RoadStyle {
  width: number;
  lanes: number;
  sidewalk: number;
  curb: boolean;
  rails: boolean;
  /** Vertical separation from the original terrain, in metres. */
  threshold: number;
}
export interface RoadDesign {
  id: string;
  points: RoadPoint[];
  style: RoadStyle;
}
export interface RoadStation extends RoadPoint {
  s: number;
  dx: number;
  dz: number;
  section: 'cut' | 'bridge' | 'tunnel';
}
export interface RoadAlignment extends RoadDesign {
  line: RoadStation[];
}
export interface RoadCrossing extends RoadPoint {
  approach: number;
  arms: { id: string; s: number; reach: number }[];
}
export const roadStyles: Record<string, RoadStyle> = {
  Street: { width: 7, lanes: 2, sidewalk: 1.5, curb: true, rails: false, threshold: 3 },
  Lane: { width: 4, lanes: 1, sidewalk: 0, curb: false, rails: false, threshold: 3 },
  Avenue: { width: 12, lanes: 4, sidewalk: 2, curb: true, rails: false, threshold: 3 },
  Ridge: { width: 6, lanes: 2, sidewalk: 0, curb: false, rails: true, threshold: 2 },
};
function tileAt(tiles: StudioTile[], x: number, z: number) {
  return tiles.find((t) => Math.max(Math.abs(t.x * span - x), Math.abs(t.z * span - z)) <= span / 2);
}
export function roadGround(tiles: StudioTile[], x: number, z: number) {
  const t = tileAt(tiles, x, z);
  if (!t) throw Error('Point outside the world');
  return groundAt(t.terrain, x - t.x * span, z - t.z * span);
}
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const distance = (a: RoadPoint, b: RoadPoint) => Math.hypot(a.x - b.x, a.z - b.z);
function interpolate(a: RoadPoint, b: RoadPoint, t: number) {
  return { x: mix(a.x, b.x, t), y: mix(a.y, b.y, t), z: mix(a.z, b.z, t) };
}
// Cubic Hermite with bounded handles, so a short segment next to a long one cannot loop.
function alignment(road: RoadDesign) {
  const p = road.points,
    line: RoadStation[] = [];
  const tangent = (i: number) => {
    const a = p[Math.max(0, i - 1)],
      b = p[Math.min(i + 1, p.length - 1)],
      div = Math.max(1e-6, distance(a, p[i]) + distance(p[i], b));
    return { x: (b.x - a.x) / div, y: (b.y - a.y) / div, z: (b.z - a.z) / div };
  };
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1],
      b = p[i],
      u = tangent(i - 1),
      v = tangent(i),
      d = distance(a, b);
    if (d < 1) throw Error('Keep points at least 1 m apart');
    const n = Math.ceil(d * 1.5);
    for (let j = i === 1 ? 0 : 1; j <= n; j++) {
      const t = j / n,
        q = interpolate(a, b, t * t * (3 - 2 * t));
      for (const k of ['x', 'y', 'z'] as const) q[k] += d * t * (1 - t) * ((1 - t) * u[k] - t * v[k]);
      const last = line.at(-1);
      line.push({ ...q, s: last ? last.s + distance(last, q) : 0, dx: 0, dz: 0, section: 'cut' });
    }
  }
  for (const [i, q] of line.entries()) {
    const a = line[i - 1] ?? q,
      b = line[i + 1] ?? q;
    const d = distance(a, b);
    if (d < 1e-6) throw Error('Give the turn more room');
    q.dx = (b.x - a.x) / d;
    q.dz = (b.z - a.z) / d;
  }
  return { ...road, line };
}
export function roadStation(road: RoadAlignment, s: number): RoadStation {
  const l = road.line;
  let lo = 0,
    hi = l.length - 1;
  while (hi > lo + 1) {
    const m = (hi + lo) >> 1;
    if (l[m].s < s) lo = m;
    else hi = m;
  }
  const a = l[lo],
    b = l[hi],
    t = clamp((s - a.s) / (b.s - a.s)),
    dx = mix(a.dx, b.dx, t),
    dz = mix(a.dz, b.dz, t),
    d = Math.hypot(dx, dz) || 1;
  return {
    ...interpolate(a, b, t),
    s: mix(a.s, b.s, t),
    dx: dx / d,
    dz: dz / d,
    section: t < 0.5 ? a.section : b.section,
  };
}
function meet(tiles: StudioTile[], a: RoadAlignment, b: RoadAlignment, out: RoadCrossing[]) {
  for (let i = 1; i < a.line.length; i++)
    for (let j = 1; j < b.line.length; j++) {
      const p = a.line[i - 1],
        q = a.line[i],
        r = b.line[j - 1],
        t = b.line[j];
      const ax = q.x - p.x,
        az = q.z - p.z,
        bx = t.x - r.x,
        bz = t.z - r.z;
      const det = ax * bz - az * bx;
      if (Math.abs(det) < 1e-9) continue;
      const x = r.x - p.x,
        z = r.z - p.z,
        u = (x * bz - z * bx) / det,
        v = (x * az - z * ax) / det;
      if (Math.min(u, v) < -1e-7 || Math.max(u, v) > 1.0000001) continue;
      const pt = interpolate(p, q, u),
        y = mix(r.y, t.y, v),
        gap = Math.abs(pt.y - y),
        ground = roadGround(tiles, pt.x, pt.z);
      if (
        (gap > 1.3 && (Math.abs(pt.y - ground) > a.style.threshold || Math.abs(y - ground) > b.style.threshold)) ||
        out.some(
          (c) => distance(c, pt) < 1 && c.arms.some((h) => h.id === a.id) && c.arms.some((h) => h.id === b.id),
        )
      )
        continue;
      const sin = Math.max(0.45, Math.abs(det) / (distance(p, q) * distance(r, t)));
      const reach = (r: RoadAlignment) => (r.style.width / 2 + r.style.sidewalk + 1.6) / sin;
      out.push({
        ...pt,
        y: (pt.y + y) / 2,
        approach: Math.max(6, gap * 5),
        arms: [
          { id: a.id, s: mix(p.s, q.s, u), reach: reach(b) },
          { id: b.id, s: mix(r.s, t.s, v), reach: reach(a) },
        ],
      });
    }
}
export function layoutRoads(tiles: StudioTile[], designs: RoadDesign[]) {
  const ids = new Set<string>();
  const roads = designs.map((d) => {
    const h = d.style;
    if (
      !d.id ||
      typeof d.id !== 'string' ||
      ids.has(d.id) ||
      d.points.length < 2 ||
      d.points.length > 128 ||
      !Number.isInteger(h.lanes) ||
      h.lanes < 1 ||
      h.lanes > 4 ||
      !(
        h.width >= 3 &&
        h.width <= 16 &&
        h.sidewalk >= 0 &&
        h.sidewalk <= 3 &&
        h.threshold >= 1 &&
        h.threshold <= 8
      ) ||
      typeof h.rails !== 'boolean' ||
      typeof h.curb !== 'boolean' ||
      d.points.some((p) => ![p.x, p.y, p.z].every(Number.isFinite) || Math.abs(p.y) > 10)
    )
      throw Error('Invalid road design');
    ids.add(d.id);
    for (const p of d.points) roadGround(tiles, p.x, p.z);
    const road = alignment(d);
    for (const p of road.line) {
      if (!tileAt(tiles, p.x, p.z))
        throw Error('The curve leaves the world. Undo the last point and keep corners further inside.');
    }
    return road;
  });
  const crossings: RoadCrossing[] = [];
  roads.forEach((a, i) => roads.slice(i + 1).forEach((b) => meet(tiles, a, b, crossings)));
  for (const r of roads)
    for (const p of r.line) {
      // Flatten the actual junction and ease into its approaches.
      for (const c of crossings)
        for (const arm of c.arms)
          if (arm.id === r.id) {
            const t = clamp((Math.abs(p.s - arm.s) - arm.reach) / c.approach);
            p.y = mix(c.y, p.y, t * t * (3 - 2 * t));
          }
      const delta = p.y - roadGround(tiles, p.x, p.z);
      p.section = delta > r.style.threshold ? 'bridge' : delta < -r.style.threshold ? 'tunnel' : 'cut';
    }
  return { roads, crossings };
}

// Each vertex, including both copies of a seam, competes for the nearest road bed.
// Rebuild from the source tiles on every edit. Outside the shoulder no value changes.
export function gradeRoads(source: StudioTile[], roads: RoadAlignment[]) {
  const step = span / segments;
  return source.map((tile) => {
    const ox = tile.x * span - span / 2,
      oz = tile.z * span - span / 2;
    const { paint, heights } = tile.terrain,
      result = heights.slice(),
      weight = new Float64Array(result.length);
    const best = new Float64Array(result.length),
      bed = new Float64Array(result.length);
    for (const r of roads) {
      best.fill(0);
      const edge = r.style.width / 2 + r.style.sidewalk,
        radius = edge + 3;
      for (let j = 1; j < r.line.length; j++) {
        const a = r.line[j - 1],
          b = r.line[j];
        if (a.section === 'bridge' && b.section === 'bridge') continue;
        const minX = Math.max(0, Math.ceil((Math.min(a.x, b.x) - radius - ox) / step)),
          maxX = Math.min(segments, Math.floor((Math.max(a.x, b.x) + radius - ox) / step));
        const minZ = Math.max(0, Math.ceil((Math.min(a.z, b.z) - radius - oz) / step)),
          maxZ = Math.min(segments, Math.floor((Math.max(a.z, b.z) + radius - oz) / step));
        if (minX > maxX || minZ > maxZ) continue;
        const dx = b.x - a.x,
          dz = b.z - a.z;
        for (let row = minZ; row <= maxZ; row++)
          for (let col = minX; col <= maxX; col++) {
            const x = ox + col * step - a.x,
              z = oz + row * step - a.z;
            const t = clamp((x * dx + z * dz) / (dx * dx + dz * dz));
            const d = Math.hypot(x - dx * t, z - dz * t);
            if (d >= radius) continue;
            const i = row * stride + col,
              y = mix(a.y, b.y, t);
            // A shallow approach must not cut back into the roof of its own bore.
            const cost = radius - d;
            if (cost <= best[i]) continue;
            best[i] = cost;
            bed[i] = a.section === 'tunnel' && b.section === 'tunnel' && heights[i] > y + 3.6 ? NaN : y;
          }
      }
      // The roof is still available for a different road at ground level.
      for (let i = 0; i < best.length; i++) {
        const cost = best[i];
        if (cost <= weight[i] || !Number.isFinite(bed[i])) continue;
        weight[i] = cost;
        const f = clamp(cost / 2.4);
        result[i] = f === 1 ? bed[i] - 0.09 : mix(heights[i], bed[i] - 0.09, f * f * (3 - 2 * f));
      }
    }
    return { ...tile, terrain: { heights: result, paint } };
  });
}

/** A solid segment on each side of a deck. Bounds use the same longitudinal and
 * lateral coordinates as the road mesh, so a fast sweep can't miss a thin rail. */
export interface RoadBarrier {
  from: number;
  to: number;
  offset: number;
  kind: 'rail' | 'wall';
}
export function roadBarriers(road: RoadAlignment, crossings: RoadCrossing[]) {
  const out: RoadBarrier[] = [];
  const { line, style } = road;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1],
      b = line[i];
    const wall = a.section === 'tunnel' || b.section === 'tunnel';
    const deck = a.section === 'bridge' || b.section === 'bridge';
    if (!wall && !deck && !style.rails) continue;
    if (crossings.some((c) => c.arms.some((h) => h.id === road.id && Math.abs(h.s - (a.s + b.s) * 0.5) < h.reach)))
      continue;
    for (const side of [-1, 1])
      out.push({
        from: a.s,
        to: b.s,
        offset: side * (style.width / 2 + style.sidewalk),
        kind: wall ? 'wall' : 'rail',
      });
  }
  return out;
}
/** Sweep a road-following vehicle's rectangular footprint in station space.
 * Its nose and tail count even if both centre samples miss the entire bridge. */
export function driveRoad(
  road: RoadAlignment,
  barriers: RoadBarrier[],
  start: { s: number; offset: number },
  travel: number,
  lateral: number,
  halfWidth = 0.9,
  halfLength = 1.9,
) {
  const s = Math.max(0, Math.min(road.line.at(-1)!.s, start.s + travel));
  const lo = Math.min(start.s, s) - halfLength,
    hi = Math.max(start.s, s) + halfLength;
  const desired = start.offset + lateral;
  let offset = desired;
  for (const b of barriers) {
    if (b.to < lo || b.from > hi) continue;
    const limit = Math.max(0, Math.abs(b.offset) - 0.16 - halfWidth);
    offset = b.offset > 0 ? Math.min(offset, limit) : Math.max(offset, -limit);
  }
  const pose = roadStation(road, s);
  return { ...pose, x: pose.x - pose.dz * offset, z: pose.z + pose.dx * offset, offset, hit: offset !== desired };
}
