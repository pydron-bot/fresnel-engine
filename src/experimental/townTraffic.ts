import { buildNavTile, type NavGeometry } from '../ai/navigation/build';
import { NavMesh } from '../ai/navigation/mesh';
import { roadStation, type RoadAlignment, type RoadStation, type layoutRoads } from './worldRoads';

// The urban kit owns RoadGraph. Callers supply its constructor so consumers
// of terrain, navigation and town files need no dependency on the kit.
interface StreetGraph {
  readonly nodes: readonly { x: number; z: number }[];
  addNode(x: number, z: number, signal: boolean, phase?: number, shape?: boolean): { id: number };
  addEdge(from: number, to: number, speed: number, width: number): unknown;
  getSignalState(node: number, dx: number, dz: number, time: number): 'green' | 'yellow' | 'red';
}
type Layout = ReturnType<typeof layoutRoads>;
export function beside(p: RoadStation, offset: number) {
  return { ...p, x: p.x - p.dz * offset, z: p.z + p.dx * offset };
}
const extent = (r: RoadAlignment) => r.line.at(-1)!.s;
const walk = (r: RoadAlignment) => (r.style.width + r.style.sidewalk) * 0.5;
function link(graph: StreetGraph, a: number, b: number, width: number) {
  if (a === b) return;
  graph.addEdge(a, b, 10, width);
  graph.addEdge(b, a, 10, width);
}
/** The centreline and footpaths are separate routing graphs. An overpass has no shared node. */
export function townRoutes<G extends StreetGraph>(layout: Layout, RoadGraph: new () => G) {
  const streets = new RoadGraph(),
    paths = new RoadGraph();
  const signals = layout.crossings.map((c) => streets.addNode(c.x, c.z, true));
  const corners = signals.map(() => [] as number[]);
  for (const r of layout.roads) {
    const arms = layout.crossings.flatMap((c, i) => c.arms.filter((a) => a.id === r.id).map((a) => ({ ...a, i })));
    const stops = [...r.line.map((p) => ({ s: p.s, i: -1 })), ...arms].sort((a, b) => a.s - b.s || b.i - a.i);
    let previous = -1;
    for (const { s, i } of stops) {
      if (i < 0 && arms.some((a) => Math.abs(a.s - s) < 0.01)) continue;
      const p = roadStation(r, s);
      const id = i < 0 ? streets.addNode(p.x, p.z, false, 0, s > 0 && s < extent(r)).id : signals[i].id;
      if (previous >= 0) link(streets, previous, id, r.style.width);
      previous = id;
    }
    if (!r.style.sidewalk) continue;
    for (const side of [-1, 1]) {
      let last = -1;
      const cornersAt = arms.flatMap((a) =>
        [a.s - a.reach, a.s + a.reach].filter((s) => s >= 0 && s <= extent(r)).map((s) => ({ s, i: a.i })),
      );
      for (const { s, i } of [...r.line.map((p) => ({ s: p.s, i: -1 })), ...cornersAt].sort((a, b) => a.s - b.s)) {
        if (i < 0 && arms.some((a) => Math.abs(s - a.s) <= a.reach + 0.01)) continue;
        const p = beside(roadStation(r, s), side * walk(r));
        const id = paths.addNode(p.x, p.z, false, 0, i < 0 && s > 0 && s < extent(r)).id;
        if (i >= 0) corners[i].push(id);
        if (last >= 0) link(paths, last, id, r.style.sidewalk);
        last = id;
      }
    }
  }
  corners.forEach((ids, i) => {
    const c = layout.crossings[i];
    const angle = (id: number) => Math.atan2(paths.nodes[id].z - c.z, paths.nodes[id].x - c.x);
    ids.sort((a, b) => angle(a) - angle(b));
    for (let j = 0; j < ids.length; j++) link(paths, ids[j], ids[(j + 1) % ids.length], 1);
  });
  function signal(i: number, id: string, time: number) {
    // Opposite phases even for a pair of diagonal roads in the same compass sector.
    const major = layout.crossings[i].arms[0].id === id;
    return streets.getSignalState(signals[i].id, major ? 0 : 1, major ? 1 : 0, time);
  }
  return { streets, paths, signals, signal };
}

/** Tessellate the pavement on both sides of the carriageway, including raised decks. */
export function townNavigation({ roads }: Layout) {
  const settings = { cell: 0.5, cells: 40, radius: 0.2 };
  const mesh = new NavMesh(settings),
    buckets = new Map<string, { x: number; z: number; parts: NavGeometry[] }>();
  for (const r of roads) {
    const half = r.style.width / 2,
      edge = half + r.style.sidewalk;
    for (let i = 1; i < r.line.length; i++) {
      const a = r.line[i - 1],
        b = r.line[i];
      const vertices: number[] = [],
        indices: number[] = [];
      for (const [lo, hi, y] of [
        [-edge, -half, 0.16],
        [-half, half, 0.04],
        [half, edge, 0.16],
      ]) {
        if (hi <= lo) continue;
        const start = vertices.length / 3;
        for (const p of [beside(a, lo), beside(a, hi), beside(b, hi), beside(b, lo)])
          vertices.push(p.x, p.y + y, p.z);
        indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
      }
      const pad = edge + 2;
      for (
        let x = Math.floor((Math.min(a.x, b.x) - pad) / 20);
        x <= Math.floor((Math.max(a.x, b.x) + pad) / 20);
        x++
      )
        for (
          let z = Math.floor((Math.min(a.z, b.z) - pad) / 20);
          z <= Math.floor((Math.max(a.z, b.z) + pad) / 20);
          z++
        ) {
          const key = x + ',' + z;
          if (!buckets.has(key)) buckets.set(key, { x, z, parts: [] });
          buckets.get(key)!.parts.push({ vertices, indices });
        }
    }
  }
  for (const { x, z, parts } of buckets.values()) mesh.mount(buildNavTile(settings, x, z, parts));
  return mesh;
}

type Bend = {
  target: RoadAlignment;
  direction: number;
  end: number;
  progress: number;
  length: number;
  start: RoadStation;
  finish: RoadStation;
  handle: number;
};
export interface TownTraveller {
  bend?: Bend;
  turns?: number;

  road: RoadAlignment;
  s: number;
  direction: number;
  side: number;
  speed: number;
  stopped: boolean;
}
export class TownTraffic<G extends StreetGraph> {
  readonly routes;
  readonly cars: TownTraveller[] = [];
  readonly people: TownTraveller[] = [];
  /** Preserve vehicle slots for rendering when a player takes a car off its route. */
  readonly detached = new Set<TownTraveller>();
  /** Remaining clear distance along the current tangent to a player or parked vehicle, in metres. */
  yieldDistance?: (p: RoadStation, foot: boolean) => number;
  time = 0;
  private carry = 0;
  constructor(
    readonly layout: Layout,
    cars: number,
    people: number,
    RoadGraph: new () => G,
  ) {
    this.routes = townRoutes(layout, RoadGraph);
    const spawn = (list: TownTraveller[], count: number, onFoot: boolean) => {
      const eligible = layout.roads.filter((r) => extent(r) > 8 && (!onFoot || r.style.sidewalk > 0));
      const slots = eligible.map((r) => Math.max(1, Math.floor(extent(r) / (onFoot ? 3 : 11))));
      for (let i = 0; list.length < count && i < Math.max(0, ...slots); i++)
        for (const [j, r] of eligible.entries()) {
          if (i >= slots[j] || list.length >= count) continue;
          const direction = (i + j) % 2 === 0 ? 1 : -1;
          const s = ((i + 0.5) * extent(r)) / slots[j];
          if (layout.crossings.some((c) => c.arms.some((a) => a.id === r.id && Math.abs(s - a.s) < a.reach + 2)))
            continue;
          list.push({ road: r, s, direction, side: direction, speed: onFoot ? 1.35 : 6, stopped: false });
        }
    };
    spawn(this.cars, cars, false);
    spawn(this.people, people, true);
  }
  pose(m: TownTraveller, foot: boolean): RoadStation {
    if (m.bend && !foot) {
      const { start: a, finish: b, progress: t, handle: k } = m.bend,
        u = 1 - t;
      const x = a.x + a.dx * k,
        z = a.z + a.dz * k,
        X = b.x - b.dx * k,
        Z = b.z - b.dz * k;
      const dx = u * u * (x - a.x) + 2 * t * u * (X - x) + t * t * (b.x - X);
      const dz = u * u * (z - a.z) + 2 * t * u * (Z - z) + t * t * (b.z - Z);
      const length = Math.hypot(dx, dz) || 1;
      return {
        ...a,
        x: a.x * u ** 3 + 3 * x * u * u * t + 3 * X * u * t * t + b.x * t ** 3,
        z: a.z * u ** 3 + 3 * z * u * u * t + 3 * Z * u * t * t + b.z * t ** 3,
        y: a.y * u + b.y * t,
        dx: dx / length,
        dz: dz / length,
      };
    }
    const w = m.road.style.width;
    const offset = foot ? walk(m.road) * m.side : Math.min(1.8, w / 4) * m.direction;
    const p = beside(roadStation(m.road, m.s), offset);
    return { ...p, dx: p.dx * m.direction, dz: p.dz * m.direction, y: p.y + (foot ? 0.18 : 0.055) };
  }
  advance(dt: number) {
    if (!Number.isFinite(dt) || dt < 0) return;
    this.carry += Math.min(dt, 0.5);
    while (this.carry >= 1 / 30) {
      this.carry -= 1 / 30;
      this.time += 1 / 30;
      for (const m of this.cars) if (!this.detached.has(m)) this.step(m, false);
      for (const m of this.people) this.step(m, true);
    }
  }
  private beginBend(m: TownTraveller, target: RoadAlignment, direction: number, end: number, around = false) {
    const start = this.pose(m, false);
    const finish = this.pose({ ...m, road: target, direction, s: end }, false);
    const length = Math.hypot(start.x - finish.x, start.z - finish.z);
    m.bend = {
      start,
      finish,
      target,
      direction,
      end,
      progress: 0,
      length: Math.max(1, length * (around ? 1.57 : 1.11)),
      handle: length * (around ? 2 / 3 : 0.39),
    };
  }
  private steer(m: TownTraveller, from: number) {
    for (const c of this.layout.crossings) {
      const arm = c.arms.find((a) => a.id === m.road.id);
      if (!arm) continue;
      const entry = arm.s - m.direction * arm.reach;
      if ((from - entry) * m.direction >= 0 || (m.s - entry) * m.direction < 0) continue;
      const choices = c.arms.flatMap((a) => {
        const r = this.layout.roads.find((q) => q.id === a.id)!;
        if (r === m.road) return [];
        return [-1, 1].flatMap((dir) => {
          const s = a.s + dir * a.reach;
          return s > 3 && s < extent(r) - 3 ? [{ r, dir, s }] : [];
        });
      });
      const index = ((m.turns ?? 0) + this.cars.indexOf(m)) % (choices.length + 1);
      m.turns = (m.turns ?? 0) + 1;
      if (!index) return;
      const { r, dir, s } = choices[index - 1];
      // Oncoming traffic keeps to the other side. A car does not turn through a crossing it is in, and goes straight on.
      const here = roadStation(m.road, arm.s),
        there = roadStation(r, s);
      const across = (here.dx * there.dz - here.dz * there.dx) * dir * m.direction < 0;
      if (
        this.cars.some(
          (car) =>
            car !== m &&
            !this.detached.has(car) &&
            ((across &&
              car.road === m.road &&
              car.direction !== m.direction &&
              !car.bend &&
              Math.abs(car.s - arm.s) < arm.reach + 3.2) ||
              (car.road === r && Math.abs(car.s - s) < 6) ||
              (car.bend?.target === r && Math.abs(car.bend.end - s) < 6)),
        )
      )
        return;
      this.beginBend(m, r, dir, s);
      return;
    }
    // A full-width turnaround tangent to both lanes. Begin before the
    // end cap so the nose stays on the paved area through the turn.
    const last = extent(m.road);
    const inset = Math.min(3.1, last * 0.27);
    if (m.direction > 0 ? m.s >= last - inset : m.s <= inset) {
      m.s = m.direction > 0 ? last - inset : inset;
      this.beginBend(m, m.road, -m.direction, m.s, true);
    }
  }
  private step(m: TownTraveller, foot: boolean) {
    let room = Math.max(0, this.yieldDistance?.(this.pose(m, foot), foot) ?? Infinity);
    if (m.bend) {
      const curve = m.bend;
      m.speed = Math.min(curve.target === m.road ? 2.7 : 4.8, Math.sqrt(8 * room), room * 30);
      m.stopped = m.speed < 0.01;
      curve.progress = Math.min(1, curve.progress + m.speed / 30 / curve.length);
      if (curve.progress === 1) {
        m.road = curve.target;
        m.direction = m.side = curve.direction;
        m.s = curve.end;
        delete m.bend;
      }
      return;
    }
    const bumper = foot ? 0.3 : 2;
    for (const [i, c] of this.layout.crossings.entries()) {
      const a = c.arms.find((a) => a.id === m.road.id);
      if (!a) continue;
      const distance = (a.s - m.s) * m.direction;
      const gap = distance - a.reach - (foot ? 0 : 1.25) - bumper;
      if (gap < -0.001) continue;
      const occupied = this.cars.some(
        (other) =>
          !this.detached.has(other) &&
          other !== m &&
          (other.road !== m.road || (!!other.bend && other.bend.target !== m.road)) &&
          c.arms.some((h) => h.id === other.road.id && Math.abs(other.s - h.s) < h.reach + 2),
      );
      if (occupied || this.routes.signal(i, m.road.id, this.time) !== 'green') room = Math.min(room, gap);
    }
    if (!foot)
      for (const other of this.cars) {
        const ahead = (other.s - m.s) * m.direction;
        if (!this.detached.has(other) && other.road === m.road && other.direction === m.direction && ahead > 0)
          room = Math.min(room, ahead - 5);
      }
    const speed = foot ? 1.35 : 8;
    m.speed = Math.min(speed, m.speed + 3 / 30, Math.sqrt(8 * Math.max(0, room)), 30 * Math.max(0, room));
    m.stopped = m.speed < 0.01;
    const from = m.s;
    m.s += (m.direction * m.speed) / 30;
    if (!foot) {
      if (m.s !== from) this.steer(m, from);
      return;
    }
    const end = extent(m.road);
    if (m.s > end || m.s < 0) {
      m.s = Math.max(0, Math.min(end, m.s));
      m.direction *= -1;
      m.speed = 0;
    }
  }
}
