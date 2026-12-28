import { pointInPolygon } from '../../src/world/cityMap';
import type { MapFile } from '../curbside-city/workshop/mapFile';
import { centreLine, closest, xy, type Point } from './curbsideMaker';
import { gateName, stepPoint, type Group } from './curbsideTasks';

export interface MapWarning {
  text: string;
  point: Point;
  road?: string;
  activity?: { group: Group; index: number; gate: number };
}
/** What an edit brought: warnings the map had before it, as it ships, are nobody's to mend. */
export function newWarnings(m: MapFile, before?: MapFile): MapWarning[] {
  const id = (w: MapWarning) => [w.text, w.point.x, w.point.z].join();
  const known = new Set(before && checkTown(before).map(id));
  return checkTown(m).filter((w) => !known.has(id(w)));
}
/** Ground a car can drive on beside the roads. */
const DRIVABLE = new Set(['carpark', 'gravel', 'dirt']);
/** How far off the carriageway a race gate may stand and still be driven through from it (the game counts 6.4 m), m. */
const GATE_REACH = 3;

/** Advice about the actual directed graph. A dead end with room to turn back is legal. */
export function checkTown(m: MapFile): MapWarning[] {
  const warnings: MapWarning[] = [];
  const spawn = m.places.spawn;
  const roads = m.roads.edges
    .filter((e) => !e.access || String(e.access) === 'open')
    .map((e) => ({ e, line: centreLine(m, e) }));
  const nearest = (p: Point) => {
    let road: (typeof roads)[number] | undefined,
      distance = Infinity;
    for (const r of roads) {
      const d = closest(r.line, p).dist - r.e.width / 2;
      if (d < distance) {
        road = r;
        distance = d;
      }
    }
    return { road, distance };
  };
  const start = nearest(spawn);
  const reached = new Set<string>();
  if (start.road) {
    const { a, b, lanes } = start.road.e;
    if (lanes[0]) reached.add(b);
    if (lanes[1]) reached.add(a);
  }
  let before = -1;
  while (before !== reached.size) {
    before = reached.size;
    for (const {
      e: { a, b, lanes },
    } of roads) {
      if (lanes[0] && reached.has(a)) reached.add(b);
      if (lanes[1] && reached.has(b)) reached.add(a);
    }
  }
  const reachable = (r: (typeof roads)[number]) =>
    r === start.road || !!((r.e.lanes[0] && reached.has(r.e.a)) || (r.e.lanes[1] && reached.has(r.e.b)));
  const inBuilding = (p: Point) =>
    m.lots.some((l) => {
      const dx = p.x - l.x,
        dz = p.z - l.z,
        c = Math.cos(l.rot),
        s = Math.sin(l.rot);
      return Math.abs(dx * c - dz * s) < l.w / 2 && Math.abs(dx * s + dz * c) < l.d / 2;
    });
  /** The ground there: of two that overlap, the later one lies on top. */
  const ground = (p: Point) => m.surfaces.filter((s) => pointInPolygon(s.poly, p.x, p.z)).at(-1)?.kind;
  function blocked(p: Point) {
    if (inBuilding(p)) return 'inside a building';
    const { road, distance } = nearest(p);
    if (!road) return 'no open road';
    if (!(road.e.deck && distance <= 0)) {
      const kind = ground(p);
      if (!kind || kind === 'water' || kind === 'mountain') return 'off land';
    }
    if (!reachable(road)) return 'no route from the start';
    if (distance > 24) return 'far from a drivable road';
  }
  /** Why no car gets through a race gate. A marker for a job may stand in a park, a gate has to be driven through. */
  function shut(p: Point) {
    if (inBuilding(p)) return 'inside a building, where no car can drive';
    const near = roads.filter((r) => closest(r.line, p).dist - r.e.width / 2 <= GATE_REACH);
    if (near.some(reachable)) return;
    if (near.length) return 'on a road that is not joined to the start';
    const kind = ground(p);
    if (kind === 'water') return 'in the water, where no car can drive';
    if (kind === 'mountain') return 'on a mountain, where no car can drive';
    if (!kind) return 'off the land, where no car can drive';
    if (!DRIVABLE.has(kind)) return 'off the road, where no car can drive';
    return blocked(p);
  }
  const first = blocked(spawn);
  if (first) warnings.push({ text: 'Start · ' + first, point: spawn });
  const c = m.content;
  function target(group: Group, index: number, gate: number, name: string, p: Point, why = blocked(p)) {
    if (why) warnings.push({ text: name + ' · ' + why, point: p, activity: { group, index, gate } });
  }
  c?.jobs?.forEach((j, i) =>
    j.steps.forEach((s, k) => {
      const p = stepPoint(c, s);
      if (p) target('jobs', i, k, j.title + ' step ' + (k + 1), xy(p));
      if (Array.isArray(s.points))
        for (const pt of s.points)
          target('jobs', i, k, j.title + ' step ' + (k + 1), xy(pt), s.kind === 'race' ? shut(xy(pt)) : blocked(xy(pt)));
    }),
  );
  c?.races?.forEach((r, i) =>
    r.points.forEach((p, k) => target('races', i, k, r.name + ' ' + gateName(k, r.points.length).toLowerCase(), xy(p), shut(xy(p)))),
  );
  for (const group of ['payphones', 'frenzies'] as const)
    c?.[group]?.forEach((p, i) => target(group, i, 0, p.id, p));
  for (const r of roads) {
    if (!reachable(r)) warnings.push({ text: r.e.id + ' · disconnected road', road: r.e.id, point: r.line[0] });
    else if (!r.e.lanes[0] || !r.e.lanes[1]) {
      const end = r.e.lanes[0] ? r.e.b : r.e.a;
      if (!roads.some(({ e }) => (e.a === end && e.lanes[0]) || (e.b === end && e.lanes[1])))
        warnings.push({
          text: r.e.id + ' · no way out',
          road: r.e.id,
          point: r.e.lanes[0] ? r.line[r.line.length - 1] : r.line[0],
        });
    }
  }
  // A local density flag, not a prediction of frame time or geometry after batching.
  const cells = new Map<string, number>();
  for (const p of [...m.props, ...m.lots]) {
    const key = Math.floor(p.x / 80) + ',' + Math.floor(p.z / 80);
    const count = (cells.get(key) ?? 0) + 1;
    cells.set(key, count);
    if (count === 151) warnings.push({ text: 'Over 150 objects in one block · check phone speed', point: p });
  }
  return warnings;
}
