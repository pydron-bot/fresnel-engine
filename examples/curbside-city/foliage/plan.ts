/**
 * What grows where on a map. A place says it in its definition (`places/<id>.ts`, `foliage`); `planFoliage` turns that
 * and the map into plants and their trunks. Pure, and the same every time for the same map: tests pin it.
 */
import { FOLIAGE_KINDS, type FoliageKindId, type FoliagePlant, type FoliageSeason } from '../../../src/webgpu/index';
import { allAtOnce, type Steps } from '../../../src/core/steps';
import type { CityMapFile, MapPropDef } from '../../../src/kits/urban/index';
import { FOREST_KINDS, TREE_TRUNKS, UNDER_KINDS, keyedStream, type Forest, type ForestSolid } from '../island/forest';
import { RURAL, coastDistance, ruralAt, sandDistance, type IslandField } from '../island/islandField';
import type { RoadGraph, RoadHit, RoadKind } from '../island/roadGraph';

/** Kinds and how often each comes up. */
export type FoliageMix = readonly (readonly [FoliageKindId, number])[];

/** What stands for one kind of a map file's plants, and how tall it is (metres, for a prop at scale 1). */
export interface FoliageStandIn {
  mix: FoliageMix;
  tall: readonly [number, number];
  /** Hedges: metres along and across. */
  run?: readonly [number, number];
  tints?: readonly number[];
}

/**
 * The ground under a point: a country map's own (`forest`, `woods`, `meadow`, `gravel`, `dirt`, `lawn`, `mountain`,
 * `gorge`), a city's (`park`, `plaza`, `carpark`, `paved`), or an island's `land`, `sand` and `sea`.
 */
export type FoliageGround = string;
export type FoliageOutline = readonly (readonly [number, number])[];
/** Everywhere on some grounds, inside outlines in metres, or on some of the map's surfaces by their ids (they move with them in the Studio). */
export type FoliageArea = { on: readonly FoliageGround[] } | { inside: readonly FoliageOutline[] } | { surfaces: readonly string[] };

export interface FoliageWood {
  where: FoliageArea;
  /** Metres between trees, before the gaps. */
  every: number;
  /** The share of spots that stay empty, and how far that follows clearings (0 even, 1 in clumps). */
  gaps?: number;
  clumps?: number;
  mix: FoliageMix;
  tall?: readonly [number, number];
  /** Metres from the kerb and from a wall (4 and 3). */
  road?: number;
  wall?: number;
  /** On hills: nothing roots where the land is steeper than this (metres a metre), or higher than `below` m. */
  slope?: number;
  below?: number;
  /** Between the trees: ferns, shrubs, boulders, fallen logs, stumps. */
  under?: { every: number; gaps?: number; mix: FoliageMix };
}

export interface FoliageRow {
  /** Along these roads, both sides. */
  roads: readonly RoadKind[];
  /** Only inside these outlines. */
  inside?: readonly FoliageOutline[];
  every: number;
  /** Metres from the kerb out; negative for a line down the median. */
  back: number;
  share?: number;
  mix: FoliageMix;
  tall?: readonly [number, number];
}

/** A flower bed, or any planted outline, with a clipped hedge round it. */
export interface FoliageBed {
  outline: FoliageOutline;
  every: number;
  mix: FoliageMix;
  tints?: readonly number[];
  /** Metres high. */
  hedge?: number;
}

/** Planting along the walls of some lots, clear of the door. */
export interface FoliageGardens {
  lots: readonly string[];
  every: number;
  share: number;
  mix: FoliageMix;
}

/** Grass, ferns and flowers: too many to keep, so grown as they come near. */
export interface FoliageCover {
  where: FoliageArea;
  /** Plants to a square metre, on a high tier. */
  density: number;
  mix: FoliageMix;
  /** 1 grows in patches with bare ground between. */
  patches?: number;
}

export interface BladeGrassSpec {
  /** Mown lawn blade height range around houses & medians (metres). Default [0.05, 0.08]. */
  lawnHeight?: readonly [number, number];
  /** Verge & open meadow blade height range (metres). Default [0.20, 0.40]. */
  meadowHeight?: readonly [number, number];
  /** Distance outside each house lot that counts as mown lawn (metres). Default 10. */
  lawnMargin?: number;
  /** Clearance inset from roads, sidewalks, walls, pads, and trails (metres). Default 0.45. */
  inset?: number;
  /** Clearance inset from beach sand and water (metres). Default 2.2. */
  shoreInset?: number;
  /** Whether boulevard grass medians also get mown blades. Default true. */
  medianGrass?: boolean;
  /** Optional wildflower cover multiplier when blade grass replaces card grass (keeps `?grass=old` unchanged). */
  flowerBoost?: number;
}

export interface PlaceFoliage {
  season: FoliageSeason;
  /** Leaf brightness, colour strength and wood brightness, to sit in the place's palette (the game's own, 1.3, 0.9, 1.25, when left out). */
  tone?: readonly [number, number, number];
  /** What stands for the plants in the map file and in `island/forest.ts`' woods. Those not named keep their models. */
  standIns: Readonly<Record<string, FoliageStandIn>>;
  /** What grows in the map's planters, `raise` m off the ground, where the place's kit draws the tubs. Left out, planters keep their model. */
  tubs?: FoliageStandIn & { raise: number };
  woods?: readonly FoliageWood[];
  rows?: readonly FoliageRow[];
  beds?: readonly FoliageBed[];
  gardens?: readonly FoliageGardens[];
  cover?: readonly FoliageCover[];
  /** Real curved opaque blade grass replacing `grass`/`tallGrass` cover cards (opt-in per place; `?grass=old` reverts). */
  bladeGrass?: BladeGrassSpec;
  /** How many times the ground cover a computer that can take it (high, ultra) grows. Default 1. */
  lush?: number;
  /** Its woods stand on the map's own grounds, so they are kept, and follow, when the map is edited. */
  wild?: boolean;
}

export interface FoliageSite {
  map: Pick<CityMapFile, 'lots' | 'pads' | 'surfaces' | 'seed'> & Partial<Pick<CityMapFile, 'places' | 'content' | 'terrain'>> & { parking?: readonly { x: number; z: number }[] };
  /** Every prop placed, the map file's and the ones the game adds. */
  props: readonly MapPropDef[];
  graph: RoadGraph;
  field: IslandField;
  /** The country's woods (`scatterForest`). */
  forest?: Forest | null;
  /** The land of a map in relief (`WorldLift`). */
  land?: { height(x: number, z: number): number } | null;
  /** What the place itself built (`PlaceKit`): where it stands, what it paved, and any land it laid over the map's. */
  own?: { stands?: readonly { x: number; z: number; w: number; d: number; rot: number }[]; paved?(x: number, z: number): boolean; over?(x: number, z: number): number } | null;
}

export interface FoliagePlan {
  plants: FoliagePlant[];
  /** Trunks, boulders, logs and hedges this plan adds. Stand-ins keep the colliders of what they stand for. */
  solids: ForestSolid[];
  /** Kinds only the cover grows. */
  coverKinds: FoliageKindId[];
  cover: ((x: number, z: number, side: number, density: number) => FoliagePlant[]) | undefined;
}

const RURAL_NAMES = Object.entries(RURAL).reduce<string[]>((a, [name, i]) => { a[i] = name; return a; }, []);
/** The sidewalk a road has unless it is a country one. */
const WALK = 3;
const TAU = Math.PI * 2;

/**
 * What a place grows on a map someone edited: its plants for the map's own, and its ground cover. The rest is laid out
 * for the published streets, and would put trees where the map's author put none. Woods that go by the map's own
 * grounds (`wild`) stay: they follow the edit.
 */
export const editedFoliage = ({ rows: _rows, beds: _beds, gardens: _gardens, woods, ...rest }: PlaceFoliage): PlaceFoliage => (rest.wild ? { ...rest, woods } : rest);

/** Every spot the map's data names under `o`: where people wake, park, answer a phone or do a job. */
function spots(o: unknown, out: { x: number; z: number }[] = []): { x: number; z: number }[] {
  if (!o || typeof o !== 'object') return out;
  const p = o as { x?: unknown; z?: unknown };
  if (typeof p.x === 'number' && typeof p.z === 'number') out.push({ x: p.x, z: p.z });
  for (const v of Object.values(o)) spots(v, out);
  return out;
}

/** The middle lines of a map's footpaths: its surfaces called `trail-…`, each drawn as one side out and the other back. */
export const trailLines = (surfaces: readonly { id?: string; poly: readonly (readonly number[])[] }[]): (readonly [number, number])[][] =>
  surfaces.filter((s) => s.id?.startsWith('trail-')).map(({ poly }) => poly.slice(0, poly.length >> 1).map(([x, z], i) => { const [bx, bz] = poly[poly.length - 1 - i]; return [(x + bx) / 2, (z + bz) / 2] as const; }));

/** The place's plant for a prop's kind, if it has one. */
export const standsIn = (f: PlaceFoliage | undefined, kind: string): boolean => !!f && (kind in f.standIns || (kind === 'planter' && !!f.tubs));

export function groundAt(site: Pick<FoliageSite, 'map' | 'field'>, x: number, z: number): FoliageGround {
  const f = site.field;
  if (coastDistance(f, x, z) < 0.6) return 'sea';
  if (sandDistance(f, x, z) > -0.6) return 'sand';
  const country = ruralAt(f, x, z);
  if (country >= 0) return RURAL_NAMES[country];
  if (f.urban) {
    const c = Math.floor((x - f.minX) / f.cell), r = Math.floor((z - f.minZ) / f.cell);
    const at = c >= 0 && r >= 0 && c < f.cols && r < f.rows ? f.urban[r * f.cols + c] : 0;
    if (at > 0) return site.map.surfaces[at - 1].kind;
  }
  return 'land';
}

function inOutline(p: FoliageOutline, x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [ax, az] = p[i], [bx, bz] = p[j];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
  }
  return inside;
}
/** An area's outlines, if it has them. */
const outlines = (site: FoliageSite, a: FoliageArea): readonly FoliageOutline[] | null =>
  'on' in a ? null : 'inside' in a ? a.inside : site.map.surfaces.filter((s) => a.surfaces.includes((s as { id?: string }).id ?? '')).map((s) => s.poly);
const within = (site: FoliageSite, a: FoliageArea, x: number, z: number): boolean => {
  if ('on' in a) return a.on.includes(groundAt(site, x, z)) && !site.own?.paved?.(x, z);
  if (!outlines(site, a)!.some((o) => inOutline(o, x, z))) return false;
  if ('inside' in a) return true;
  // Not in the water that cuts through a wood, nor on its paths.
  const on = groundAt(site, x, z);
  return on !== 'sea' && (on !== 'dirt' || site.map.surfaces.some((s) => s.kind === 'dirt' && a.surfaces.includes((s as { id?: string }).id ?? '')));
};

/** A 0..1 swell across the land, for clearings and patches. */
const swell = (x: number, z: number, size: number): number =>
  0.5 + 0.28 * Math.sin((x + z * 0.6) / size + 1.7) * Math.sin((z - x * 0.35) / (size * 0.83) - 0.6) + 0.22 * Math.sin((x - z) / (size * 0.41) + 3.1) * Math.sin((x * 0.7 + z) / (size * 0.53));

function pick<T>(mix: readonly (readonly [T, number])[], roll: number): T {
  let sum = 0;
  for (const m of mix) sum += m[1];
  let at = roll * sum;
  for (const m of mix) if ((at -= m[1]) <= 0) return m[0];
  return mix[mix.length - 1][0];
}

/** What is in the way: roads and their sidewalks, lots, pads, props, parked cars, places to be, and what has been planted. */
export class Clearings {
  private readonly boxes = new Map<number, { x: number; z: number; hx: number; hz: number; c: number; s: number }[]>();
  private readonly discs = new Map<number, { x: number; z: number; r: number }[]>();
  private readonly hit: RoadHit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };
  private readonly country: (kind: RoadKind) => boolean;
  constructor(private readonly site: FoliageSite) {
    this.country = (k) => k === 'highway' || k === 'gravel' || k === 'dirt' || k === 'causeway';
    for (const b of [...site.map.lots, ...(site.map.pads ?? []), ...(site.map.terrain?.yards ?? []), ...(site.own?.stands ?? [])]) {
      const reach = Math.hypot(b.w, b.d) / 2 + 6;
      const box = { x: b.x, z: b.z, hx: b.w / 2, hz: b.d / 2, c: Math.cos(b.rot), s: Math.sin(b.rot) };
      this.each(b.x - reach, b.z - reach, b.x + reach, b.z + reach, (k) => { const l = this.boxes.get(k); if (l) l.push(box); else this.boxes.set(k, [box]); });
    }
    for (const p of site.props) this.stand(p.x, p.z, p.kind === 'hedge' ? 1 : p.kind === 'streetlamp' || p.kind === 'hydrant' ? 0.5 : 0.8);
    for (const t of trailLines(site.map.surfaces as readonly { id?: string; poly: readonly (readonly number[])[] }[])) {
      for (let i = 1; i < t.length; i++) for (let k = 0; k < 1; k += 0.125) this.stand(t[i - 1][0] + (t[i][0] - t[i - 1][0]) * k, t[i - 1][1] + (t[i][1] - t[i - 1][1]) * k, 1.2);
    }
    // Room for a car, a fire engine's too.
    for (const p of [...spots(site.map.places), ...spots(site.map.parking), ...spots(site.map.content)]) this.stand(p.x, p.z, 2.6);
  }
  private each(x0: number, z0: number, x1: number, z1: number, f: (key: number) => void): void {
    for (let x = Math.floor(x0 / 16); x <= Math.floor(x1 / 16); x++) for (let z = Math.floor(z0 / 16); z <= Math.floor(z1 / 16); z++) f(x * 4096 + z);
  }
  /** Something stands here now. */
  stand(x: number, z: number, r: number): void {
    const k = Math.floor(x / 16) * 4096 + Math.floor(z / 16), l = this.discs.get(k);
    if (l) l.push({ x, z, r }); else this.discs.set(k, [{ x, z, r }]);
  }
  /** Metres to the nearest kerb (or the sidewalk's back, with `walk`), up to `most`. */
  road(x: number, z: number, most: number, walk = true): number {
    const h = this.site.graph.nearest(x, z, most + 16, this.hit);
    if (!h) return most;
    const E = this.site.graph.edges[h.edge];
    const node = h.node >= 0 ? this.site.graph.nodes[h.node] : null;
    if (node && Math.hypot(node.x - x, node.z - z) < node.radius) return 0;
    return h.dist - E.width / 2 - (walk && !this.country(E.kind) ? WALK : 0);
  }
  /** Is there room for a disc of `r`, `wall` metres off the lots and `props` off everything standing? */
  free(x: number, z: number, wall: number, props: number): boolean {
    for (const b of this.boxes.get(Math.floor(x / 16) * 4096 + Math.floor(z / 16)) ?? []) {
      const dx = x - b.x, dz = z - b.z;
      if (Math.abs(dx * b.c - dz * b.s) < b.hx + wall && Math.abs(dx * b.s + dz * b.c) < b.hz + wall) return false;
    }
    if (props <= 0) return true;
    let clear = true;
    this.each(x - props - 3, z - props - 3, x + props + 3, z + props + 3, (k) => {
      for (const d of this.discs.get(k) ?? []) if ((d.x - x) ** 2 + (d.z - z) ** 2 < (d.r + props) ** 2) clear = false;
    });
    return clear;
  }
}

/** The City's parks have a gravel ring, two crossing paths, a round bed and some a court (`cityLotPark`): lawn only. */
function parkLawn(site: FoliageSite, x: number, z: number, room: number): boolean {
  for (const s of site.map.surfaces) {
    if (s.kind !== 'park' || !inOutline(s.poly, x, z)) continue;
    const xs = s.poly.map((p) => p[0]), zs = s.poly.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    const lx = x - (x0 + x1) / 2, lz = z - (z0 + z1) / 2, edge = Math.max(Math.abs(lx) - (x1 - x0) / 2, Math.abs(lz) - (z1 - z0) / 2);
    if (edge > -3.4 - room || Math.abs(Math.abs(lx) - Math.abs(lz)) < 1.1 + room * 1.3 || Math.hypot(lx, lz) < 5.6 + room) return false;
    const seed = (s as { seed?: number }).seed ?? 0.5;
    if ((seed * 7.13) % 1 < 0.22) {
      const c = lz - ((seed * 3.31) % 1 < 0.5 ? 15 : -15);
      if (Math.abs(lx) < 13 + room && Math.abs(c) < 8 + room) return false;
    }
    return true;
  }
  return true;
}

export const planFoliage = (spec: PlaceFoliage, site: FoliageSite): FoliagePlan => allAtOnce(foliagePlanSteps(spec, site));

/** {@link planFoliage} in small steps. */
export function* foliagePlanSteps(spec: PlaceFoliage, site: FoliageSite): Steps<FoliagePlan> {
  const plants: FoliagePlant[] = [], solids: ForestSolid[] = [];
  const clear = new Clearings(site), seed = site.map.seed | 0;
  yield 'plants: what stands in the way';

  const laid = (x: number, z: number): number => site.own?.over?.(x, z) ?? 0;
  /** Plant one, and stand its trunk in the way. */
  const plant = (kind: FoliageKindId, x: number, z: number, y: number, turn: number, tall: number, roll: number, solid: boolean, tint?: number) => {
    const k = FOLIAGE_KINDS[kind], scale = tall / k.height;
    plants.push({ kind, x, y, z, turn, scale: scale * (0.92 + 0.16 * ((roll * 5.3) % 1)), tall: scale, seed: roll, ...(tint === undefined ? {} : { tint }) });
    if (!solid || k.trunk <= 0) return;
    if (kind === 'fallenLog') solids.push({ shape: 'box', x, z, hx: k.trunk * scale, hz: k.radius * scale, heading: turn, h: k.height * scale });
    else solids.push({ shape: 'circle', x, z, r: k.trunk * scale, h: Math.min(8, k.height * scale) });
    clear.stand(x, z, k.trunk * scale);
  };
  const range = (r: readonly [number, number] | undefined, kind: FoliageKindId, roll: number) => (r ? r[0] + (r[1] - r[0]) * roll : FOLIAGE_KINDS[kind].height * (0.78 + 0.44 * roll));

  // 1. The map's own plants, as this place grows them.
  for (const [i, p] of site.props.entries()) {
    if (i % 128 === 127) yield "plants: the map's own";
    const tub = p.kind === 'planter' ? spec.tubs : undefined, s = tub ?? spec.standIns[p.kind];
    if (!s) continue;
    const rand = keyedStream(seed, 0x51a7, i, Math.round(p.x * 8)), kind = pick(s.mix, rand()), roll = rand(), k = FOLIAGE_KINDS[kind], size = p.scale ?? 1;
    const tall = range(s.tall, kind, roll) * size, tint = s.tints && s.tints[Math.floor(rand() * s.tints.length)];
    if (s.run) plants.push({ kind, x: p.x, y: 0, z: p.z, turn: p.heading ?? 0, scale: s.run[0] * size, tall: tall / k.height, deep: s.run[1] * size, seed: roll, ...(tint === undefined ? {} : { tint }) });
    else plant(kind, p.x, p.z, tub?.raise ?? 0, p.heading ?? rand() * TAU, tall, roll, false, tint);
  }

  // 2. The country's woods: each stand as its own trees, on the trunks its colliders have.
  if (site.forest) {
    for (const [scatter, names] of [[site.forest.trees, FOREST_KINDS], [site.forest.under, UNDER_KINDS]] as const) {
      for (let i = 0; i < scatter.count; i++) {
        if (i % 128 === 127) yield 'plants: the woods';
        const name = names[scatter.kind[i]], s = spec.standIns[name];
        if (!s) continue;
        const trunks = name.endsWith('_stand') ? TREE_TRUNKS[name]! : ONE;
        const c = Math.cos(scatter.heading[i]), sn = Math.sin(scatter.heading[i]), size = scatter.scale[i];
        const rand = keyedStream(seed, 0x7ee5, i, scatter.kind[i]);
        for (const [lx, lz] of trunks) {
          const kind = pick(s.mix, rand()), roll = rand();
          plant(kind, scatter.x[i] + (lx * c + lz * sn) * size, scatter.z[i] + (-lx * sn + lz * c) * size, scatter.y[i], trunks === ONE ? scatter.heading[i] : rand() * TAU, range(s.tall, kind, roll) * scatter.height[i], roll, false, s.tints && s.tints[Math.floor(rand() * s.tints.length)]);
        }
      }
    }
  }

  const b = site.field;
  const maxX = b.minX + b.cols * b.cell, maxZ = b.minZ + b.rows * b.cell;
  /** Every spot of a jittered grid over an area. */
  const over = function* (where: FoliageArea, every: number, salt: number, f: (x: number, z: number, rand: () => number) => void): Steps<void> {
    let x0 = b.minX, z0 = b.minZ, x1 = maxX, z1 = maxZ;
    const all = outlines(site, where)?.flat();
    if (all) {
      if (!all.length) return;
      x0 = Math.min(...all.map((p) => p[0])); x1 = Math.max(...all.map((p) => p[0]));
      z0 = Math.min(...all.map((p) => p[1])); z1 = Math.max(...all.map((p) => p[1]));
    }
    for (let gz = Math.floor(z0 / every); gz <= z1 / every; gz++) {
      yield 'plants: woods and beds';
      for (let gx = Math.floor(x0 / every); gx <= x1 / every; gx++) {
        const rand = keyedStream(seed, salt, gx, gz), x = (gx + rand()) * every, z = (gz + rand()) * every;
        if (within(site, where, x, z)) f(x, z, rand);
      }
    }
  };

  // 3. Rows along the kerbs, before the woods that keep clear of them.
  for (const [n, row] of (spec.rows ?? []).entries()) {
    const at = { x: 0, z: 0, tx: 0, tz: 1 };
    for (const [e, E] of site.graph.edges.entries()) {
      if (!row.roads.includes(E.kind) || E.deck || E.access === 'closed') continue;
      yield 'plants: rows along the streets';
      const A = site.graph.nodes[E.a], B = site.graph.nodes[E.b];
      const from = A.radius + 7, to = E.length - B.radius - 7, count = Math.floor((to - from) / row.every);
      for (const side of row.back < 0 ? [0] : [-1, 1]) {
        if (row.back < 0 && E.median < 1.5) continue;
        for (let i = 0; i <= count; i++) {
          const rand = keyedStream(seed, 0xc0b + n, e * 4 + side + 1, i);
          if (rand() > (row.share ?? 1)) continue;
          const kind = pick(row.mix, rand()), roll = rand(), out = side * (E.width / 2 + row.back);
          // A lamp or a hydrant in the way: a little further along.
          for (const nudge of [0, 1.6, -1.6, 3, -3]) {
            site.graph.centre(e, from + (to - from - count * row.every) / 2 + i * row.every + nudge, at);
            const x = at.x - at.tz * out, z = at.z + at.tx * out;
            if (row.inside && !row.inside.some((o) => inOutline(o, x, z))) break;
            if (groundAt(site, x, z) === 'sea' || (row.back >= 0 && clear.road(x, z, 4, false) < row.back - 0.4) || !clear.free(x, z, 1.4, 1.7)) continue;
            plant(kind, x, z, 0, rand() * TAU, range(row.tall, kind, roll), roll, true);
            break;
          }
        }
      }
    }
  }

  // 4. Beds and their hedges, and what grows along the walls.
  for (const [n, bed] of (spec.beds ?? []).entries()) {
    yield* over({ inside: [bed.outline] }, bed.every, 0xbed + n * 7, (x, z, rand) => {
      const kind = pick(bed.mix, rand()), roll = rand();
      plant(kind, x, z, 0, rand() * TAU, range(undefined, kind, roll), roll, false, bed.tints && bed.tints[Math.floor(rand() * bed.tints.length)]);
    });
    if (bed.hedge) {
      bed.outline.forEach(([ax, az], i) => {
        const [bx, bz] = bed.outline[(i + 1) % bed.outline.length], run = Math.hypot(bx - ax, bz - az), pieces = Math.max(1, Math.round(run / 1.8)), turn = Math.atan2(-(bz - az), bx - ax);
        for (let k = 0; k < pieces; k++) {
          const t = (k + 0.5) / pieces;
          plants.push({ kind: 'hedge', x: ax + (bx - ax) * t, y: 0, z: az + (bz - az) * t, turn, scale: run / pieces, tall: bed.hedge!, deep: 0.6, seed: (i * 0.37 + k * 0.21) % 1 });
        }
        solids.push({ shape: 'box', x: (ax + bx) / 2, z: (az + bz) / 2, hx: run / 2, hz: 0.3, heading: turn, h: bed.hedge! });
      });
    }
  }
  for (const [n, g] of (spec.gardens ?? []).entries()) {
    for (const [i, l] of site.map.lots.entries()) {
      if (!g.lots.includes(l.kind)) continue;
      yield 'plants: gardens';
      const rand = keyedStream(seed, 0x6a2d + n, i, 0), c = Math.cos(l.rot), s = Math.sin(l.rot);
      for (const [front, half, depth] of [[1, l.w / 2, l.d / 2], [-1, l.w / 2, l.d / 2], [2, l.d / 2, l.w / 2], [-2, l.d / 2, l.w / 2]] as const) {
        const count = Math.floor((half * 2) / g.every);
        for (let k = 0; k < count; k++) {
          const roll = rand(), share = rand(), kindRoll = rand(), along = -half + ((k + 0.5) * half * 2) / count + (roll - 0.5) * 0.7;
          if (share > g.share || (front === 1 && Math.abs(along) < 2)) continue;
          const off = Math.sign(front) * (depth + 0.95), lx = Math.abs(front) === 1 ? along : off, lz = Math.abs(front) === 1 ? off : along;
          const x = l.x + lx * c + lz * s, z = l.z - lx * s + lz * c;
          const kind = pick(g.mix, kindRoll);
          if (clear.road(x, z, 3) < 0.6 || !clear.free(x, z, 0.5, 0.7) || groundAt(site, x, z) === 'sea') continue;
          plant(kind, x, z, 0, rand() * TAU, range(undefined, kind, roll), roll, false);
          clear.stand(x, z, 0.4);
        }
      }
    }
  }

  // 5. Woods.
  for (const [n, w] of (spec.woods ?? []).entries()) {
    const open = (x: number, z: number, gaps: number, roll: number) => roll < gaps * (1 - (w.clumps ?? 0)) + gaps * (w.clumps ?? 0) * 2 * swell(x, z, 21);
    /** Can a tree hold on here? */
    const roots = (x: number, z: number): boolean => {
      const land = site.land;
      // (A hill laid over the land has its own lie.)
      if (!land || (w.slope === undefined && w.below === undefined) || laid(x, z) > 0.4) return true;
      if (land.height(x, z) > (w.below ?? Infinity) + (swell(x, z, 60) - 0.5) * 60) return false;
      return Math.hypot(land.height(x + 3, z) - land.height(x - 3, z), land.height(x, z + 3) - land.height(x, z - 3)) / 6 <= (w.slope ?? Infinity);
    };
    yield* over(w.where, w.every, 0x300d + n * 11, (x, z, rand) => {
      const kind = pick(w.mix, rand()), roll = rand();
      if (!roots(x, z) || open(x, z, w.gaps ?? 0, rand()) || clear.road(x, z, 12) < (w.road ?? 4) || !clear.free(x, z, w.wall ?? 3, w.every * 0.42) || !parkLawn(site, x, z, 0.5)) return;
      // On a hill laid over a tunnel, not in the tunnel; low scrub only right over the road.
      const y = laid(x, z);
      if (y > 0.4 && clear.road(x, z, 12) < 9) return;
      plant(kind, x, z, y, rand() * TAU, range(w.tall, kind, roll), roll, true);
    });
    const u = w.under;
    if (u) {
      yield* over(w.where, u.every, 0x3011 + n * 11, (x, z, rand) => {
        const kind = pick(u.mix, rand()), roll = rand(), reach = kind === 'fallenLog' ? 3 : 0.7;
        if (rand() < (u.gaps ?? 0) || !roots(x, z) || clear.road(x, z, 8) < 2 + reach || !clear.free(x, z, 1 + reach, reach) || !parkLawn(site, x, z, 0.3)) return;
        // Skip horizontal fallen logs on steep hillsides so neither end sticks out into thin air.
        if (kind === 'fallenLog' && site.land && Math.hypot(site.land.height(x + 1, z) - site.land.height(x - 1, z), site.land.height(x, z + 1) - site.land.height(x, z - 1)) * 0.5 > 0.2) return;
        plant(kind, x, z, laid(x, z), rand() * TAU, range(undefined, kind, roll), roll, FOLIAGE_KINDS[kind].trunk * FOLIAGE_KINDS[kind].height > 0.25);
      });
    }
  }

  // 6. The cover: grown by the cell, never kept.
  const covers = spec.cover ?? [];
  const cover = covers.length ? (x0: number, z0: number, side: number, density: number): FoliagePlant[] => {
    const out: FoliagePlant[] = [];
    covers.forEach((c, n) => {
      const rand = keyedStream(seed, 0xc03e + n, Math.round(x0 / side), Math.round(z0 / side)), count = Math.round(side * side * c.density * density);
      for (let i = 0; i < count; i++) {
        const x = x0 + rand() * side, z = z0 + rand() * side, kindRoll = rand(), roll = rand(), turn = rand() * TAU, tall = rand();
        if (c.patches && swell(x, z, 5.5) < 0.25 + 0.35 * c.patches * tall) continue;
        if (!within(site, c.where, x, z) || clear.road(x, z, 3) < 0.35 || !clear.free(x, z, 0.35, 0) || !parkLawn(site, x, z, 0.1)) continue;
        const kind = pick(c.mix, kindRoll), k = FOLIAGE_KINDS[kind], scale = (range(undefined, kind, tall)) / k.height;
        out.push({ kind, x, y: laid(x, z), z, turn, scale, seed: roll });
      }
    });
    return out;
  } : undefined;
  return { plants, solids, cover, coverKinds: [...new Set(covers.flatMap((c) => c.mix.map((m) => m[0])))] };
}
const ONE: ReadonlyArray<readonly [number, number, number]> = [[0, 0, 0]];
