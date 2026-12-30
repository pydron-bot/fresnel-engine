import { flatPatch, span, stride, segments } from './landscape';
import { kinds, limits } from './buildings/parcel';
import { sample } from './buildings/layout';
import {
  gradeRoads,
  layoutRoads,
  roadGround,
  roadStation,
  roadStyles,
  type RoadDesign,
  type RoadPoint,
} from './worldRoads';
import type { StudioTile } from './worldTiles';
import { beside } from './townTraffic';
import { shapeTownLand, paintTownLand, type TownLand } from './townLand';

export const townKinds = ['cottage', 'warehouse', ...kinds] as const;
export type TownKind = (typeof townKinds)[number];
export interface TownHouse extends RoadPoint {
  id: string;
  kind: TownKind;
  width: number;
  depth: number;
  turn: number;
  seed: number;
  palette: number;
}
export interface RoadFront {
  road: string;
  side: -1 | 0 | 1;
  kinds: TownKind[];
  setback: number;
  lamps: number;
  signs: number;
  trees: number;
}
export interface TownSettings {
  cars: number;
  people: number;
  fronts: RoadFront[];
  pinned: TownHouse[];
  woods: { x: number; z: number; radius: number; spacing: number; boundary?: { x: number; z: number }[] }[];
  water: number | null;
  land?: TownLand;
}
export interface TownDocument {
  roads: RoadDesign[];
  town: TownSettings;
}
export interface TownProp extends RoadPoint {
  kind: 'lamp' | 'sign' | 'tree';
  turn: number;
  seed: number;
}
/** What one town holds. The length is measured along the drawn points, in metres. */
export const townLimits = { roads: 32, length: 2000, houses: 40, woods: 16 } as const;
const drawn = (roads: RoadDesign[]) =>
  roads.reduce(
    (sum, r) =>
      r.points.reduce((s, p, i) => s + (i ? Math.hypot(p.x - r.points[i - 1].x, p.z - r.points[i - 1].z) : 0), sum),
    0,
  );
/**
 * Refuse more or longer roads than a phone can draw, before any of them is laid out. With `before`, roads that were
 * already over a limit may stay and shrink, only not grow.
 */
export function checkTownRoads(roads: RoadDesign[], before: RoadDesign[] = []) {
  if (roads.length > Math.max(townLimits.roads, before.length))
    throw Error('This town has room for ' + townLimits.roads + ' roads.');
  if (drawn(roads) > Math.max(townLimits.length, drawn(before)))
    throw Error('This town has room for ' + townLimits.length + ' m of road. Draw a shorter one or delete another.');
}
export const emptyTown = (): TownSettings => ({
  cars: 8,
  people: 10,
  fronts: [],
  pinned: [],
  woods: [],
  water: null,
});
export const streetFrontage = (road: string): RoadFront => ({
  road,
  side: 0,
  kinds: ['keys', 'shop'],
  setback: 2,
  lamps: 14,
  signs: 30,
  trees: 12,
});

export function harbourTown(): TownDocument {
  const street = (id: string, p: number[][]): RoadDesign => ({
    id,
    style: { ...roadStyles.Street, threshold: 1.5 },
    points: p.map(([x, z]) => ({ x, z, y: 0 })),
  });
  return {
    roads: [
      street('Quay', [
        [-55, 27],
        [-31, 23],
        [0, 23],
        [23, 23],
        [55, 25],
      ]),
      street('Market', [
        [-16, 33],
        [-16, 23],
        [-16, -13],
        [-16, -53],
      ]),
      street('Orchard', [
        [-55, -13],
        [-16, -13],
        [17, -13],
        [53, -20],
      ]),
    ],
    town: {
      ...emptyTown(),
      water: -1.3,
      cars: 11,
      people: 16,
      fronts: [
        { ...streetFrontage('Quay'), side: -1, setback: 3.25, kinds: ['shop', 'keys', 'shop', 'shop', 'brick'] },
        { ...streetFrontage('Market'), setback: 5.5, kinds: ['keys', 'keys', 'shop'] },
        { ...streetFrontage('Orchard'), setback: 5.25, kinds: ['brick', 'keys', 'keys', 'shop'] },
      ],
      woods: [{ x: 28, z: -41, radius: 17, spacing: 4.1 }],
    },
  };
}
export function docksideTown(): TownDocument {
  const d = harbourTown();
  d.roads = [
    ['Freight', 21],
    ['Iron', -21],
  ].map(([id, z]) => ({
    id: String(id),
    style: { ...roadStyles.Avenue, threshold: 1.5 },
    points: [-56, 0, 56].map((x) => ({ x, y: 0, z: Number(z) })),
  }));
  d.roads.push({
    id: 'Canal',
    style: { ...roadStyles.Street },
    points: [32, -48].map((z) => ({ x: 11, y: 0, z })),
  });
  d.town.fronts = d.roads
    .slice(0, 2)
    .map((r) => ({
      ...streetFrontage(r.id),
      side: -1,
      lamps: 13,
      trees: 0,
      setback: 4,
      kinds: r.id === 'Freight' ? ['factory', 'warehouse', 'warehouse'] : ['warehouse'],
    }));
  d.town.woods = [];
  return d;
}
export function harbourTerrain(): StudioTile[] {
  const tiles: StudioTile[] = [];
  for (let tz = -1; tz <= 1; tz++)
    for (let tx = -1; tx <= 1; tx++) {
      const terrain = flatPatch();
      for (let a = 0; a < stride; a++)
        for (let b = 0; b < stride; b++) {
          const x = span * (tx + b / segments - 0.5),
            z = span * (tz + a / segments - 0.5);
          const coast = Math.min(
            36 - z + 3 * Math.sin(x * 0.14) + 22 * Math.exp(-(((x + 16) / 12) ** 2)),
            Math.hypot(x - 26, (z - 34) * 0.55) - 10,
          );
          const k = a * stride + b;
          terrain.heights[k] =
            Math.max(-4, Math.min(-0.12, coast * 0.58)) +
            Math.max(0, -z - 26) * (0.055 + 0.025 * Math.cos(x * 0.18));
          terrain.paint[k] = coast < 3 ? 0xd8b885 : z < -26 ? 0x618652 : 0x83a861;
        }
      tiles.push({ x: tx, z: tz, terrain, nodes: [] });
    }
  return tiles;
}
function within(value: number, min: number, max: number) {
  if (!Number.isFinite(value) || value < min || value > max)
    throw Error('Town value outside ' + min + ' to ' + max);
}
function sizes(kind: TownKind) {
  if (kind === 'warehouse') return [17, 14];
  return kind === 'cottage' ? [7.6, 6] : [limits(kind).width[0], limits(kind).depth[0]];
}
/** A river on dry terrain adds water only while the channel exists. */
export function townWater(t: TownSettings) {
  return t.water ?? (t.land?.shapes.some((s) => s.tool === 'river' || s.tool === 'coast') ? -1 : null);
}
function validateTown(t: TownSettings) {
  for (const n of [t.cars, t.people]) {
    within(n, 0, 48);
    if (!Number.isInteger(n)) throw Error('Use a whole number of travellers');
  }
  if (t.water !== null) within(t.water, -12, 12);
  within(t.fronts.length, 0, 64);
  if (t.woods.length > townLimits.woods) throw Error('This town has room for ' + townLimits.woods + ' woods.');
  if (t.pinned.length > townLimits.houses)
    throw Error('This town has room for ' + townLimits.houses + ' buildings.');
  for (const f of t.fronts) {
    if (![-1, 0, 1].includes(f.side) || !Array.isArray(f.kinds) || !f.kinds.every((k) => townKinds.includes(k)))
      throw Error('Unknown frontage');
    within(f.setback, 0, 12);
    for (const n of [f.lamps, f.signs, f.trees]) if (n !== 0) within(n, 4, 100);
  }
  for (const p of t.pinned) {
    if (!townKinds.includes(p.kind) || typeof p.id !== 'string') throw Error('Unknown house');
    within(p.seed, 0, 4294967295);
    within(p.palette, 0, 5);
    if (!Number.isInteger(p.seed) || !Number.isInteger(p.palette))
      throw Error('Use whole numbers for house seed and colour.');
    within(p.x, -60, 60);
    within(p.z, -60, 60);
    within(p.turn, -100, 100);
    within(p.y, -12, 12);
    const [w, d] = sizes(p.kind);
    if (p.width !== w || p.depth !== d) throw Error('House size does not match kind');
  }
  for (const a of t.woods) {
    if (a.boundary) {
      if (!Array.isArray(a.boundary) || a.boundary.length < 3 || a.boundary.length > 128)
        throw Error('Draw a closed area for the wood.');
      for (const p of a.boundary) {
        within(p.x, -60, 60);
        within(p.z, -60, 60);
      }
    }
    within(a.spacing, 3, 20);
    within(a.radius, 1, 60);
    within(a.x, -60, 60);
    within(a.z, -60, 60);
  }
}
function axes(h: TownHouse) {
  const c = Math.cos(h.turn),
    s = Math.sin(h.turn);
  return [
    { x: c, z: -s, w: h.width / 2 },
    { x: s, z: c, w: h.depth / 2 },
  ];
}
function near(h: TownHouse, p: Pick<RoadPoint, 'x' | 'z'>, pad: number) {
  return axes(h).every((a) => Math.abs((h.x - p.x) * a.x + (h.z - p.z) * a.z) < a.w + pad);
}
export function housesOverlap(a: TownHouse, b: TownHouse) {
  const x = axes(a),
    z = axes(b);
  return [...x, ...z].every(
    (v) =>
      Math.abs(v.x * (b.x - a.x) + v.z * (b.z - a.z)) <
      [...x, ...z].reduce((w, q) => w + q.w * Math.abs(q.x * v.x + q.z * v.z), 1.1),
  );
}
export function resizeTownHouse(h: TownHouse, kind: TownKind) {
  const [width, depth] = sizes(kind);
  return { ...h, kind, width, depth };
}
function insideWood(points: { x: number; z: number }[], x: number, z: number) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i],
      b = points[j];
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}
/** Recompute from source, reserving manual lots before filling in road order. */
export function planTown(source: StudioTile[], doc: TownDocument) {
  const { town: t } = doc;
  validateTown(t);
  const ground = t.land ? shapeTownLand(source, t.land, t.water) : source;
  const layout = layoutRoads(ground, doc.roads);
  const graded = gradeRoads(ground, layout.roads);
  const tiles = t.land ? paintTownLand(graded, t.land) : graded;
  const houses: TownHouse[] = [],
    props: TownProp[] = [];
  const floor = (x: number, z: number) => {
    if (
      !Number.isFinite(x + z) ||
      !tiles.some((q) => Math.max(Math.abs(q.x * span - x), Math.abs(q.z * span - z)) <= span / 2)
    )
      return -Infinity;
    return roadGround(tiles, x, z);
  };
  const water = townWater(t);
  const dry = (y: number) => Number.isFinite(y) && (water === null || y > water + 0.12);
  /** Set once a lot stayed empty only because the town has all its buildings. */
  let full = false;
  function place(h: TownHouse) {
    if (full || houses.some((q) => housesOverlap(q, h) || q.id === h.id)) return false;
    if (layout.roads.some((r) => r.line.some((p) => near(h, p, r.style.width / 2 + r.style.sidewalk + 0.45))))
      return false;
    const [u, v] = axes(h);
    let low = Infinity,
      high = -Infinity;
    for (let j = 0; j <= Math.ceil(h.depth); j++)
      for (let i = 0; i <= Math.ceil(h.width); i++) {
        const x = (i / Math.ceil(h.width)) * h.width - u.w,
          z = (j / Math.ceil(h.depth)) * h.depth - v.w;
        const y = floor(h.x + x * u.x + z * v.x, h.z + x * u.z + z * v.z);
        if (!dry(y)) return false;
        low = Math.min(low, y);
        high = Math.max(high, y);
      }
    if (high - low > 2.5) return false;
    if (houses.length >= townLimits.houses) {
      full = true;
      return false;
    }
    // A pinned house keeps its place, not its height: the ground below it may have been shaped since.
    houses.push({ ...h, y: high + 0.015 });
    return true;
  }
  for (const h of t.pinned)
    if (!place(h)) throw Error('Move the pinned house clear of roads, water and neighbours first.');
  const pinned = new Set(t.pinned.map((h) => h.id));
  const lines = t.fronts.flatMap((f) => {
    const r = layout.roads.find((q) => q.id === f.road);
    return !r ? [] : (f.side ? [f.side] : [-1, 1]).map((side) => ({ f, r, side, end: r.line.at(-1)!.s }));
  });
  for (const { f, r, side, end } of lines) {
    if (!f.kinds.length) continue;
    for (let s = 1, i = 0; s < end; i++) {
      const id = r.id + '/' + side + '/' + i;
      const kind = f.kinds[i % f.kinds.length],
        [width, depth] = sizes(kind);
      const p = roadStation(r, s + width / 2);
      s += width + 2.6;
      if (pinned.has(id) || p.section !== 'cut' || p.s + width / 2 > end) continue;
      const q = beside(p, side * (r.style.width / 2 + r.style.sidewalk + Math.max(0.7, f.setback) + depth / 2));
      let seed = 123;
      for (const c of id) seed = (Math.imul(seed, 31) + c.charCodeAt(0)) >>> 0;
      place({
        id,
        x: q.x,
        y: q.y,
        z: q.z,
        kind,
        width,
        depth,
        seed,
        palette: seed % 6,
        turn: Math.atan2(side * p.dz, -side * p.dx),
      });
    }
  }
  function prop(kind: TownProp['kind'], x: number, z: number, turn: number, seed: number) {
    const y = floor(x, z),
      gap = kind === 'tree' ? 1.4 : 0.25;
    if (
      !dry(y) ||
      houses.some((h) => near(h, { x, z }, gap)) ||
      props.some((p) => Math.hypot(p.x - x, p.z - z) < gap + (p.kind === 'tree' ? 1.45 : 0.55))
    )
      return;
    if (
      layout.roads.some((r) =>
        r.line.some((p) => Math.hypot(p.x - x, p.z - z) < r.style.width / 2 + r.style.sidewalk + gap - 0.08),
      )
    )
      return;
    props.push({ x, y, z, seed, turn, kind });
  }
  for (const { f, r, side, end } of lines) {
    for (const [kind, step] of [
      ['lamp', f.lamps],
      ['sign', f.signs],
      ['tree', f.trees],
    ] as const) {
      if (!step) continue;
      for (let s = kind === 'sign' ? 3 : kind === 'lamp' ? 6 : 10; s < end; s += step) {
        const p = roadStation(r, s);
        if (
          p.section !== 'cut' ||
          layout.crossings.some((c) => c.arms.some((a) => a.id === r.id && Math.abs(s - a.s) < a.reach + 1))
        )
          continue;
        const q = beside(p, side * (r.style.width / 2 + r.style.sidewalk + (kind === 'tree' ? 1.6 : 0.37)));
        prop(kind, q.x, q.z, Math.atan2(side * p.dz, -side * p.dx), Math.round(s * 53));
      }
    }
  }
  for (const a of t.woods) {
    const n = Math.ceil(a.radius / a.spacing);
    for (let j = -n; j <= n; j++)
      for (let i = -n; i <= n; i++) {
        const seed = (i + n) * 97 + j + n,
          x = (i + sample(seed, 1) * 0.6) * a.spacing,
          z = (j + sample(seed, 2) * 0.6) * a.spacing;
        if (
          (a.boundary ? insideWood(a.boundary, x + a.x, z + a.z) : Math.hypot(x, z) <= a.radius) &&
          props.length < 500
        )
          prop('tree', x + a.x, z + a.z, 0, seed);
      }
  }
  return { tiles, layout, houses, props, full };
}
