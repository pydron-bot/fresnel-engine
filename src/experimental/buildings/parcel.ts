import { fittings, uses, type Use } from './uses';
import { ageing, details, validateHistory, type Historic } from './history';
import { measured, metricLimits, type Spacing } from './metric';
import { sample, type Point, type BuildingBox } from './layout';
import { buildingBudgets } from './surface';
import { recess } from './reveals';

export const kinds = ['keys', 'shop', 'tower', 'brick', 'apartments', 'factory', 'stone', 'motel', 'fuel', 'diner', 'hotel', 'row', 'church', 'cabin', 'garage'] as const;
export type Kind = (typeof kinds)[number];
export const footprints = ['straight', 'L', 'corner', 'U'] as const;
export interface Design extends Spacing, Historic {
  kind: Kind;
  use?: Use;
  seed: number;
  footprint: (typeof footprints)[number];
  width: number;
  depth: number;
  floors: number;
  storey: number;
  bays: number;
  palette: number;
  wear: number;
  porch: number;
  pitch: number;
  awning: number;
  sign: string;
  setbacks: number;
  glass: number;
  machines: number;
  base: number;
  docks: number;
  tanks: number;
  chimneys: number;
  yard: number;
  shed: number;
  office: number;
  hall: number;
}
export const ranges = {
  seed: [0, 4294967295, 1],
  width: [8, 14, 0.5],
  depth: [7, 13, 0.5],
  floors: [2, 3, 1],
  storey: [3, 4, 0.1],
  bays: [3, 5, 1],
  palette: [0, 5, 1],
  wear: [0, 1, 0.05],
  porch: [1.2, 2.5, 0.1],
  pitch: [1, 2.5, 0.1],
  awning: [0.6, 1.8, 0.1],
  setbacks: [0, 3, 1],
  glass: [0.35, 0.95, 0.05],
  machines: [0, 4, 1],
  base: [1, 4, 1],
  docks: [1, 5, 1],
  tanks: [0, 3, 1],
  chimneys: [1, 2, 1],
  yard: [0, 8, 1],
  shed: [-4, 4, 0.5],
  office: [-4, 4, 0.5],
  hall: [-2, 2, 0.5],
} as const;
export function limits(kind: Kind): Record<keyof typeof ranges, readonly [number, number, number]> {
  if (kind === 'motel') return { ...ranges, ...metricLimits(kind), floors: [1, 3, 1] };
  if (kind === 'fuel') return { ...ranges, ...metricLimits(kind), floors: [1, 1, 1] };
  if (kind === 'diner') return { ...ranges, ...metricLimits(kind), floors: [1, 1, 1] };
  if (kind === 'hotel') return { ...ranges, ...metricLimits(kind), floors: [3, 6, 1] };
  if (kind === 'row') return { ...ranges, ...metricLimits(kind), floors: [2, 4, 1] };
  if (kind === 'church') return { ...ranges, ...metricLimits(kind), floors: [1, 1, 1] };
  if (kind === 'cabin') return { ...ranges, ...metricLimits(kind), floors: [1, 2, 1] };
  if (kind === 'garage')
    return { ...ranges, width: [34, 44, 0.5], depth: [36, 48, 0.5], floors: [2, 6, 1], bays: [5, 9, 1] };
  if (kind === 'factory') return { ...ranges, width: [30, 46, 0.5], depth: [20, 32, 0.5], bays: [3, 6, 1] };
  if (kind === 'brick')
    return { ...ranges, width: [11, 18, 0.5], depth: [9, 16, 0.5], floors: [3, 6, 1], bays: [4, 6, 1] };
  if (kind === 'apartments')
    return { ...ranges, width: [18, 28, 0.5], depth: [12, 18, 0.5], floors: [5, 12, 1], bays: [5, 9, 1] };
  if (kind === 'stone')
    return {
      ...ranges,
      width: [22, 36, 0.5],
      depth: [22, 34, 0.5],
      floors: [12, 40, 1],
      bays: [8, 13, 1],
      setbacks: [1, 3, 1],
      glass: [0.35, 0.7, 0.05],
    };
  if (kind === 'tower')
    return { ...ranges, width: [22, 40, 0.5], depth: [22, 40, 0.5], floors: [20, 60, 1], bays: [8, 16, 1] };
  return ranges;
}
export function authorLimits(kind: Kind): ReturnType<typeof limits> {
  return { ...limits(kind), ...metricLimits(kind), machines: [0, 8, 1], docks: [1, 12, 1] };
}
export function design(input: Partial<Design> = {}): Design {
  if (input.history !== undefined) validateHistory(input.history);
  const r: Design = {
    kind: 'keys',
    seed: 17,
    footprint: 'straight',
    width: 10,
    depth: 9,
    storey: 3.4,
    floors: 2,
    bays: 3,
    palette: 0,
    wear: 0.1,
    porch: 2,
    pitch: 1.8,
    awning: 1.3,
    sign: 'SALT & PINE',
    setbacks: 2,
    glass: 0.8,
    machines: 2,
    base: 2,
    docks: 3,
    tanks: 2,
    chimneys: 1,
    yard: 5,
    shed: 0,
    office: 0,
    hall: 0,
    ...(input.kind === 'motel' ? { width: 28, depth: 9, bays: 6, sign: 'MOTEL', palette: 1 } : {}),
    ...(input.kind === 'fuel' ? { width: 18, depth: 10, bays: 6, floors: 1, sign: 'FUEL + MARKET', palette: 2 } : {}),
    ...(input.kind === 'diner' ? { width: 18, depth: 8, bays: 7, floors: 1, sign: 'DINER', palette: 0 } : {}),
    ...(input.kind === 'hotel' ? { width: 21, depth: 15, bays: 7, floors: 4, sign: 'HOTEL', palette: 3 } : {}),
    ...(input.kind === 'row' ? { width: 6.5, depth: 12, bays: 3, floors: 3, palette: 4 } : {}),
    ...(input.kind === 'church' ? { width: 10, depth: 20, bays: 3, floors: 1, pitch: 2.5, palette: 3, storey: 4 } : {}),
    ...(input.kind === 'cabin' ? { width: 9, depth: 8, bays: 3, floors: 2, pitch: 2.5, porch: 1.8, palette: 3 } : {}),
    ...(input.kind === 'garage' ? { width: 36, depth: 40, floors: 4, bays: 6 } : {}),
    ...(input.kind === 'factory' ? { width: 36, depth: 24, bays: 5, pitch: 2.5 } : {}),
    ...(input.kind === 'stone'
      ? { floors: 23, width: 28, depth: 26, bays: 10, glass: 0.55, setbacks: 3, base: 3 }
      : {}),
    ...(input.kind === 'tower' ? { floors: 42, width: 32, depth: 26, bays: 12 } : {}),
    ...(input.kind === 'brick' ? { floors: 5, width: 14, depth: 12, bays: 5 } : {}),
    ...(input.kind === 'apartments' ? { floors: 8, width: 24, depth: 16, bays: 7 } : {}),
    ...input,
  };
  if (
    !kinds.includes(r.kind) ||
    (r.use !== undefined && (!Object.hasOwn(uses,r.use) || uses[r.use][1].kind !== r.kind)) ||
    !footprints.includes(r.footprint) ||
    typeof r.sign !== 'string' ||
    !r.sign.trim() ||
    r.sign.length > 24
  )
    throw Error('Invalid design');
  for (const v of [r.spacing, r.dockSpacing, r.equipmentSpacing])
    if (v !== undefined && (!Number.isFinite(v) || v <= 0)) throw Error('Invalid spacing');
  for (const [name, [lo, hi, step]] of Object.entries(r.spacing ? authorLimits(r.kind) : limits(r.kind))) {
    const value = r[name as keyof typeof ranges];
    if (!Number.isFinite(value) || value < lo || value > hi || (step === 1 && !Number.isInteger(value)))
      throw Error('Invalid ' + name);
  }
  return r.spacing ? measured(r) : r;
}
export function rollDesign(r: Design, locks: ReadonlySet<keyof Design>, dice: number) {
  const next = { ...r };
  for (const [i, key] of (Object.keys(ranges) as (keyof typeof ranges)[]).entries()) {
    if (locks.has(key)) continue;
    const [a, b, step] = limits(r.kind)[key];
    next[key] = Number((a + step * Math.floor(sample(dice, i) * (1 + Math.round((b - a) / step)))).toFixed(2));
  }
  if (!locks.has('footprint')) next.footprint = footprints[Math.floor(sample(dice, 777) * 3)];
  if (!locks.has('sign'))
    next.sign = ['SALT & PINE', 'HARBOR BOOKS', 'BAY COFFEE', 'LIMES', 'CORAL MARKET'][
      Math.floor(sample(dice, 998) * 5)
    ];
  if (!r.spacing) return design(next);
  // Dice choose fresh counts for all unlocked features, including the roof and loading docks.
  delete next.equipmentSpacing;
  delete next.dockSpacing;
  return design(measured(next, locks, 'bays'));
}
export type Local = (x: number, y: number, z: number) => Point;
export const xyz: Local = (x, y, z) => [x, y, z];
export interface Face {
  p: Point[];
  color: number;
  tile?: number;
  uv?: number[];
  pane?: [number, number];
}
export interface Wall {
  width: number;
  height: number;
  bays: number;
  front: boolean;
  party: boolean;
  finish?: 'brick' | 'apartments' | 'works' | 'shed' | 'landmark' | 'sign';
}
export interface Parcel {
  recipe: Design;
  floors: BuildingBox[];
  walls: BuildingBox[];
  facades: Wall[];
  levels: Face[][];
  counts: number[];
  width: number;
  height: number;
}
export function box(a: Point, b: Point): BuildingBox {
  return { min: a.map((v, i) => Math.min(v, b[i])) as Point, max: a.map((v, i) => Math.max(v, b[i])) as Point };
}
export const tone = (rgb: number, k: number) =>
  [16, 8, 0].reduce((n, b) => n * 256 + Math.max(0, Math.min(255, Math.round(((rgb >> b) & 255) * k))), 0);
export class Parts {
  faces: Face[] = [];
  constructor(
    readonly level: number,
    public at: Local = xyz,
  ) {}
  face(color: number, p: Point[], tile?: number, uv?: number[]) {
    this.faces.push({
      color,
      p: p.map(([x, y, z]) => this.at(x, y, z).map((v) => Math.round(v * 1e5) / 1e5) as Point),
      tile,
      uv,
    });
  }
  panel(c: number, l: number, b: number, r: number, t: number, z: number, tile?: number, uv?: number[]) {
    this.face(
      c,
      [
        [l, b, z],
        [r, b, z],
        [r, t, z],
        [l, t, z],
      ],
      tile,
      uv,
    );
  }
  block(c: number, x: number, y: number, z: number, w: number, h: number, d: number) {
    const l = x - w / 2,
      r = x + w / 2,
      b = y - h / 2,
      t = y + h / 2,
      a = z - d / 2,
      f = z + d / 2;
    this.panel(c, l, b, r, t, f);
    this.panel(tone(c, 0.74), r, b, l, t, a);
    for (const side of [l, r])
      this.face(tone(c, side === l ? 0.84 : 0.65), [
        [side, b, a],
        [side, b, f],
        [side, t, f],
        [side, t, a],
      ]);
    for (const v of [b, t])
      this.face(tone(c, v === b ? 0.51 : 1.16), [
        [l, v, a],
        [l, v, f],
        [r, v, f],
        [r, v, a],
      ]);
  }
}
// Clockwise in map coordinates. Split off a corner without overlapping
// any roof, collision or floor surfaces. The first edge always has the entrance.
export function outline(r: Design) {
  const x = r.width / 2,
    z = r.depth / 2,
    a = x * 0.23,
    b = z * 0.13;
  if (r.footprint === 'U') {
    // The entrance stays on the continuous street wall. Three disjoint
    // slabs leave a rear court open from the yard through to the sky.
    const inner = x * 0.35;
    const path = [[-x,z],[x,z],[x,-z],[inner,-z],[inner,b],[-inner,b],[-inner,-z],[-x,-z]];
    const floor = [box([-x,-.18,b],[x,0,z]),box([-x,-.18,-z],[-inner,0,b]),box([inner,-.18,-z],[x,0,b])];
    return {path, floor};
  }
  const front = r.footprint === 'corner',
    back = r.footprint === 'L';
  const path = front
    ? [
        [-x, z],
        [a, z],
        [a, b],
        [x, b],
        [x, -z],
        [-x, -z],
      ]
    : back
      ? [
          [-x, z],
          [x, z],
          [x, b],
          [a, b],
          [a, -z],
          [-x, -z],
        ]
      : [
          [-x, z],
          [x, z],
          [x, -z],
          [-x, -z],
        ];
  const floor = [box([-x, -0.18, -z], [front || back ? a : x, 0, z])];
  if (front || back) floor.push(box([a, -0.18, front ? -z : b], [x, 0, front ? b : z]));
  return { path, floor };
}
export function parcel(recipe: Design, build: (m: Parts, site: Parcel) => void) {
  const site: Parcel = { recipe, floors: [], walls: [], facades: [], levels: [], counts: [], height: 0, width: 0 };
  for (let i = 0; i < 3; i++) {
    const m = new Parts(i);
    build(m, site);
    if (!i) m.faces = m.faces.flatMap((f) => recess(f, site));
    if(recipe.use){
      const trim = new Parts(i);
      fittings(trim, recipe, recipe.use);
      const limit = buildingBudgets[i]-m.faces.reduce((n,f)=>n+f.p.length-2,0);
      const cost = (faces:Face[])=>faces.reduce((n,f)=>n+f.p.length-2,0);
      if(cost(trim.faces)<=limit) m.faces.push(...trim.faces);
      else if(i<2) {
        const simpler = new Parts(i+1);
        fittings(simpler, recipe, recipe.use);
        if(cost(simpler.faces)<=limit)m.faces.push(...simpler.faces);
      }
    }
    if(recipe.history) {
      const h=recipe.history;
      const { shade } = ageing(h);
      for (const face of m.faces) face.color=tone(face.color,shade);
      const budget = buildingBudgets[i]-m.faces.reduce((n,f)=>n+f.p.length-2,0);
      m.at=xyz;
      details(h,recipe.seed,i,budget,m.faces.map(f=>f.p),(p,_,k,c)=>m.face(tone(c,k),p));
    }
    const count = m.faces.reduce((n, f) => n + f.p.length - 2, 0);
    if (count > buildingBudgets[i]) throw Error(recipe.kind + ' detail ' + i + ' costs ' + count);
    site.levels.push(m.faces);
    site.counts.push(count);
    for (const f of m.faces)
      for (const [x, y, z] of f.p) {
        site.height = Math.max(site.height, y);
        site.width = Math.max(site.width, 2 * Math.hypot(x, z));
      }
  }
  site.counts.push(2);
  return site;
}
