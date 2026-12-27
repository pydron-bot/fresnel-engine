import { emptyContent } from '../curbside-city/workshop/mapContent';
import { MAP_FORMAT, MAP_VERSION, type MapFile, type Pt } from '../curbside-city/workshop/mapFile';

export function newCurbsideTown(label: string, taken: (id: string) => boolean): MapFile {
  const name = label.trim().slice(0, 30);
  if (!name) throw Error('Give the town a name.');
  const base =
    'town-' +
    (name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'coast');
  let id = base;
  for (let i = 2; taken(id); i++) id = base + '-' + i;
  const coast: Pt[] = [
    [-135, -95],
    [135, -95],
    [135, 64],
    [40, 76],
    [-48, 57],
    [-135, 69],
  ];
  return {
    id,
    name,
    format: MAP_FORMAT,
    version: MAP_VERSION,
    author: '',
    seed: 42,
    surfaces: [{ id: 'shore', kind: 'land', poly: coast }],
    areas: [{ id: 'centre', name, style: 'residential', poly: structuredClone(coast) }],
    roads: {
      nodes: [
        { id: 'west', x: -95, z: 0 },
        { id: 'east', x: 95, z: 0 },
      ],
      edges: [{ id: 'front', style: 'street', width: 16, lanes: [1, 1], a: 'west', b: 'east' }],
    },
    places: { spawn: { x: -75, z: 3.5, heading: Math.PI / 2 } },
    lots: [],
    props: [],
    parking: [],
    pads: [],
    piers: [],
    boats: [],
    slips: [],
    fountains: [],
    sprinklers: [],
    content: emptyContent(),
  };
}

import type { MapEdge, MapNode } from '../curbside-city/workshop/mapFile';
export type Point = { x: number; z: number };
export const asPt = (p: Point): Pt => [p.x, p.z];
export const xy = ([x, z]: Pt) => ({ x, z });
export const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
export function uniqueId(list: { id: string }[], prefix: string) {
  let n = 1;
  while (list.some((p) => p.id === prefix + n)) n++;
  return prefix + n;
}
export function centreLine(m: MapFile, e: MapEdge): Point[] {
  const node = (id: string) => m.roads.nodes.find((n) => n.id === id)!;
  return [node(e.a), ...(e.via ?? []).map(xy), node(e.b)].map(({ x, z }) => ({ x, z }));
}
export function closest(points: Point[], p: Point) {
  let best = { point: points[0], dist: Infinity, i: 0 };
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i],
      x = b.x - a.x,
      z = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * x + (p.z - a.z) * z) / (x * x + z * z || 1)));
    const point = { x: a.x + x * t, z: a.z + z * t },
      dist = gap(point, p);
    if (dist < best.dist) best = { point, dist, i };
  }
  return best;
}
function bends(points: Point[], edge: MapEdge) {
  if (points.length > 2) edge.via = points.slice(1, -1).map(asPt);
  else delete edge.via;
}
export function snapToStreet(m: MapFile, p: Point, radius: number) {
  const node = m.roads.nodes.filter((n) => gap(n, p) <= radius).sort((a, b) => gap(a, p) - gap(b, p))[0];
  if (node) return { point: node, node };
  let hit: { point: Point; edge: MapEdge; i: number } | undefined;
  for (const e of m.roads.edges) {
    if (e.deck) continue;
    const q = closest(centreLine(m, e), p);
    if (q.dist < radius) {
      radius = q.dist;
      hit = { point: q.point, edge: e, i: q.i };
    }
  }
  return hit ?? { point: p };
}
/** Splitting at an endpoint makes a T junction in the game's graph. A deck is never split underneath. */
function junction(m: MapFile, p: Point, radius: number): MapNode {
  const hit = snapToStreet(m, p, radius);
  if ('node' in hit && hit.node) return hit.node;
  const { nodes, edges } = m.roads;
  const node = { id: uniqueId(nodes, 'junction'), x: hit.point.x, z: hit.point.z };
  nodes.push(node);
  if ('edge' in hit) {
    const { edge, i } = hit,
      points = centreLine(m, edge);
    const other = { ...edge, a: node.id, id: uniqueId(edges, 'street') };
    edge.b = node.id;
    bends([...points.slice(0, i).filter((q) => gap(q, node) > 0.1), node], edge);
    bends([node, ...points.slice(i).filter((q) => gap(q, node) > 0.1)], other);
    edges.push(other);
  }
  return node;
}
export function applyStreet(m: MapFile, points: Point[], profile: MapEdge, snap: number) {
  if (points.length < 2) throw Error('Draw at least two points.');
  const { nodes, edges } = m.roads;
  let edge = edges.find((e) => e.id === profile.id);
  if (!edge) {
    const a = junction(m, points[0], snap),
      b = junction(m, points.at(-1)!, snap);
    if (a === b || gap(a, b) < 8) throw Error('Leave 8 m between junctions.');
    if (edges.some((e) => [e.a, e.b].includes(a.id) && [e.a, e.b].includes(b.id)))
      throw Error('Those junctions already share a road.');
    edge = { ...profile, id: uniqueId(edges, 'street'), a: a.id, b: b.id };
    edges.push(edge);
  } else {
    Object.assign(edge, profile);
    if (!profile.deck) delete edge.deck;
    if (!profile.access) delete edge.access;
    for (const [id, q] of [
      [edge.a, points[0]],
      [edge.b, points.at(-1)!],
    ] as const) {
      if (nodes.some((n) => n.id !== id && gap(n, q) < 8)) throw Error('Leave 8 m between junctions.');
      Object.assign(
        nodes.find((n) => n.id === id)!,
        q,
      );
    }
  }
  bends(points, edge);
  return edge.id;
}
export function removeStreet(m: MapFile, id: string) {
  const { edges, nodes } = m.roads;
  if (edges.length === 1) throw Error('Keep one road for the start.');
  const i = edges.findIndex((e) => e.id === id);
  if (i < 0) throw Error('Choose a road first.');
  const e = edges.splice(i, 1)[0];
  m.roads.nodes = nodes.filter(
    (n) => ![e.a, e.b].includes(n.id) || edges.some((r) => r.a === n.id || r.b === n.id),
  );
}

export function polygon(points: Point[]) {
  const pts = points.slice();
  if (pts.length > 3 && gap(pts[0], pts.at(-1)!) < 2) pts.pop();
  const cross = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z);
  const n = pts.length;
  if (n < 3) throw Error('Mark at least three corners.');
  let area = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[i],
      b = pts[(i + 1) % n];
    area += a.x * b.z - b.x * a.z;
    if (gap(a, b) < 0.1) throw Error('Move the corners apart.');
    for (let j = i + 2; j < n; j++) {
      if (!i && j === n - 1) continue;
      const c = pts[j],
        d = pts[(j + 1) % n];
      if (
        cross(a, b, c) * cross(a, b, d) <= 0 &&
        cross(c, d, a) * cross(c, d, b) <= 0 &&
        Math.min(a.x, b.x) <= Math.max(c.x, d.x) &&
        Math.min(c.x, d.x) <= Math.max(a.x, b.x) &&
        Math.min(a.z, b.z) <= Math.max(c.z, d.z) &&
        Math.min(c.z, d.z) <= Math.max(a.z, b.z)
      )
        throw Error('The outline crosses itself. Move a corner.');
    }
  }
  if (Math.abs(area) < 8) throw Error('Draw a larger area.');
  return pts.map(asPt);
}

import type { MapLot } from '../curbside-city/workshop/mapFile';
export const lotKinds = [
  'house',
  'trailer',
  'shop',
  'motel',
  'boathouse',
  'lighthouse',
  'police',
  'fire',
  'hospital',
  'building',
] as const;
export function placeLot(m: MapFile, p: Point, source?: MapLot) {
  const base = source
    ? structuredClone(source)
    : { kind: 'house' as const, w: 12, d: 9, h: 5, rot: 0, wall: 0, roof: 0, seed: 0.4 };
  m.lots.push({ ...base, id: uniqueId(m.lots, 'lot'), ...p });
}
export function setLotKind(l: MapLot, kind: MapLot['kind']) {
  l.kind = kind;
  if (kind === 'building') {
    l.style ??= 'residential';
    l.rot = Math.round(l.rot / (Math.PI / 2)) * (Math.PI / 2);
    delete l.sign;
  } else {
    delete l.style;
    delete l.box;
    l.wall ??= 0;
    l.roof ??= 0;
  }
}
