/**
 * A lane as a driver sees it (v0.99.25): on through the bends. The islands' and the valley's roads are drawn in short
 * straight pieces, 16 m or so each; between two junctions they are one road.
 */
import type { RoadEdge, RoadGraph, TrafficAgent } from '../../src/kits/urban/index';
import { OFF_ROAD } from '../../src/ai/traffic';

/** Off the road, on the verge or in the gutter: out of the way of whoever comes past, m from the middle of the road. */
export const VERGE = 5.3;
/** A piece this long has room for others to go round something stood in the lane, m. */
export const ROOM_TO_PASS = 44;
const LANE = 2.6;

/** The piece `e` goes on into, when it only goes on: null at a junction, a dead end or a sharp corner. */
export function onward(graph: RoadGraph, e: RoadEdge): RoadEdge | null {
  let next: RoadEdge | null = null;
  for (const o of graph.outgoing.get(e.to) ?? []) {
    if (o.to === e.from) continue;
    if (next) return null;
    next = o;
  }
  return next && next.dx * e.dx + next.dz * e.dz > 0.8 ? next : null;
}

/** The piece `e` goes straight on into, junction or not: null where there is only left and right. */
export function straightOn(graph: RoadGraph, e: RoadEdge): RoadEdge | null {
  let next: RoadEdge | null = null;
  let best = 0.86;
  for (const o of graph.outgoing.get(e.to) ?? []) {
    const straight = o.dx * e.dx + o.dz * e.dz;
    if (o.to === e.from || straight <= best) continue;
    best = straight;
    next = o;
  }
  return next ?? onward(graph, e);
}

/** Road from `t` on `e` to the next junction, up to `max` m. */
export function roadLeft(graph: RoadGraph, e: RoadEdge, t: number, max: number): number {
  let left = (1 - t) * e.length;
  for (let o = onward(graph, e); o && left < max; o = onward(graph, o)) left += o.length;
  return Math.min(left, max);
}

/** How far along the road `b` is ahead of `a`, m; -1 when it isn't, within `max`. */
export function gapTo(graph: RoadGraph, a: TrafficAgent, b: TrafficAgent, max: number, next = onward): number {
  let from = -a.t * a.edge.length;
  for (let e: RoadEdge | null = a.edge; e && from < max; e = next(graph, e)) {
    const at = from + b.t * e.length;
    if (b.edge === e && at > 0) return at <= max ? at : -1;
    from += e.length;
  }
  return -1;
}

/** The place `ahead` m on from `t` on `e`, `offset` m from the middle; null past a junction. */
export function pointAhead(graph: RoadGraph, e: RoadEdge, t: number, ahead: number, offset = LANE): { x: number; z: number; edge: RoadEdge; t: number } | null {
  let at = t * e.length + ahead;
  let o: RoadEdge | null = e;
  while (o && at > o.length) {
    at -= o.length;
    o = onward(graph, o);
  }
  if (!o) return null;
  return { ...graph.lanePosition(o, at / o.length, offset), edge: o, t: at / o.length };
}

/** Drive `c` on along its lane at `v` m/s for `dt`, round the bends (and wherever `then` goes on to), easing over to `offset` m from the middle. */
export function driveOn(graph: RoadGraph, c: TrafficAgent, v: number, dt: number, offset = c.laneOffset, then = onward): void {
  c.speed = Math.max(0, v);
  const step = c.speed * dt;
  c.t += step / Math.max(1, c.edge.length);
  while (c.t > 1) {
    const next = then(graph, c.edge);
    if (!next) {
      c.t = 1;
      break;
    }
    c.t = ((c.t - 1) * c.edge.length) / Math.max(1, next.length);
    c.edge = next;
    c.nextEdge = null;
  }
  // Sideways only as fast as it is going forward allows.
  const over = Math.max(-step * 0.55, Math.min(step * 0.55, offset - c.laneOffset));
  c.laneOffset += over;
  c.offRoad = c.speed < 0.3 && c.laneOffset > OFF_ROAD;
  const want = graph.lanePosition(c.edge, c.t, c.laneOffset);
  const x = c.x + Math.sin(c.yaw) * step;
  const z = c.z + Math.cos(c.yaw) * step;
  const off = Math.hypot(want.x - x, want.z - z);
  const k = off > 0 ? Math.min(1, (step * 0.6) / off) : 0;
  c.x = x + (want.x - x) * k;
  c.z = z + (want.z - z) * k;
  const heading = Math.atan2(c.edge.dx, c.edge.dz) - (step > 0 ? Math.atan2(over, step) : 0);
  const turn = Math.atan2(Math.sin(heading - c.yaw), Math.cos(heading - c.yaw));
  c.yaw += Math.max(-step * 0.2, Math.min(step * 0.2, turn));
}
