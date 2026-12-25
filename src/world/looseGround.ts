/**
 * Loose ground and snow under a vehicle (`src/world/looseGround.ts`) — v6.2.0, a 1:1 port of Original Curbside's
 * `world/looseGround.ts` (Northridge's *Loose ground*), plus the parts of the world it reads: the country's ground
 * field (`world/islandField.ts` `bakeIslandField` / `ruralAt`, rural part), the lawns and road verges stamped into it
 * at load (`world/countryGround.ts` `stampCountryGround`) and the road graph's nearest-road lookup
 * (`world/roadGraph.ts` `nearest`, `heightAt`, junction discs).
 *
 * What a car's tyres are on: the road's style (paved, gravel or dirt) where it's on a road, else the country's ground
 * under it (forest floor, meadow, a gravel yard, a dirt track), and the grip and top speed each gives (mud in the wet,
 * less again under snow). What it runs on matters too (`GroundRide`): tyres; a quad's knobblies, at home off the
 * tarmac; a snowmobile's skis and track, best on snow anywhere, slow on bare ground and worse on tarmac. The
 * `GroundGrip` goes straight into `stepVehicle`'s `ground` argument (`src/physics/arcadeVehicle.ts`).
 *
 * A map with no country ground has no sampler (`surfaceSampler` returns null) and drives as it always has.
 * Pure: no three.js.
 */

export const SURFACE = { paved: 0, gravel: 1, dirt: 2, forest: 3, meadow: 4 } as const;
export type Surface = (typeof SURFACE)[keyof typeof SURFACE];

/** Grip (lateral grip, cornering, a share of traction and braking) and top speed, as shares of the tarmac's. */
export interface GroundGrip {
  readonly grip: number;
  readonly top: number;
}

/** Per surface: tarmac; gravel, rally-loose; dirt; the forest floor, slow going; meadow grass. */
export const GROUND_GRIP: readonly GroundGrip[] = [
  { grip: 1, top: 1 },
  { grip: 0.8, top: 0.92 },
  { grip: 0.75, top: 0.85 },
  { grip: 0.7, top: 0.55 },
  { grip: 0.85, top: 0.8 },
];
/** Dirt and the forest floor once the rain has soaked them. */
export const MUD: GroundGrip = { grip: 0.6, top: 0.6 };
/** Wetness (0..1) past which dirt and forest floor are mud. */
export const MUD_WETNESS = 0.45;

/** Snow lying (cover, 0..1) past which it's a dusting / packed snow. */
export const SNOW_DUST = 0.25;
export const SNOW_DEEP = 0.6;
/** Grip and top speed under a dusting and under packed snow, as shares of the bare surface's. */
export const DUST_TAKE: GroundGrip = { grip: 0.82, top: 0.95 };
export const DEEP_TAKE: GroundGrip = { grip: 0.66, top: 0.86 };
const under = (take: GroundGrip) => GROUND_GRIP.map((g) => ({ grip: g.grip * take.grip, top: g.top * take.top }));
/** Per surface, under a dusting and under packed snow (made once: no allocation per car per step). */
export const SNOW_GRIP: readonly (readonly GroundGrip[])[] = [under(DUST_TAKE), under(DEEP_TAKE)];

/** The grip a surface gives tyres at this wetness and snow cover (0: none, the city's always). */
export function gripOf(surface: Surface, wetness: number, snow = 0): GroundGrip {
  if (snow > SNOW_DUST) return SNOW_GRIP[snow > SNOW_DEEP ? 1 : 0][surface];
  if (wetness > MUD_WETNESS && (surface === SURFACE.dirt || surface === SURFACE.forest)) return MUD;
  return GROUND_GRIP[surface];
}

/**
 * What a vehicle runs on (the original's `Ride`): tyres, a quad's knobblies (at home off the tarmac) or a
 * snowmobile's skis and track (best on snow, anywhere; slow on bare ground and worse on tarmac).
 */
export type GroundRide = 'tyres' | 'quad' | 'sled';

const QUAD_GRIP: readonly GroundGrip[] = [
  { grip: 1, top: 1 },
  { grip: 0.92, top: 1 },
  { grip: 0.9, top: 1 },
  { grip: 0.85, top: 0.85 },
  { grip: 0.95, top: 1 },
];
const QUAD_MUD: GroundGrip = { grip: 0.8, top: 0.85 };
const QUAD_SNOW: readonly (readonly GroundGrip[])[] = [DUST_TAKE, DEEP_TAKE].map((t) => QUAD_GRIP.map((g) => ({ grip: g.grip * t.grip, top: g.top * t.top })));
/** A snowmobile on bare ground: tarmac grinds its skis, grass and dirt let it slide along. */
const SLED_BARE: readonly GroundGrip[] = [
  { grip: 0.7, top: 0.5 },
  { grip: 0.75, top: 0.65 },
  { grip: 0.8, top: 0.75 },
  { grip: 0.75, top: 0.65 },
  { grip: 0.85, top: 0.8 },
];
/** On snow, wherever: the forest floor and the meadows as good as a road. */
const SLED_SNOW: GroundGrip = { grip: 1, top: 1 };

/** The grip a surface gives this ride at this wetness and snow cover (tyres: `gripOf`'s). */
export function rideGrip(ride: GroundRide, surface: Surface, wetness: number, snow = 0): GroundGrip {
  if (ride === 'tyres') return gripOf(surface, wetness, snow);
  if (ride === 'sled') return snow > SNOW_DUST ? SLED_SNOW : SLED_BARE[surface];
  if (snow > SNOW_DUST) return QUAD_SNOW[snow > SNOW_DEEP ? 1 : 0][surface];
  if (wetness > MUD_WETNESS && (surface === SURFACE.dirt || surface === SURFACE.forest)) return QUAD_MUD;
  return QUAD_GRIP[surface];
}

/** Is it loose (dust when dry, brown ruts, the crunch)? */
export function isLoose(surface: Surface): boolean {
  return surface === SURFACE.gravel || surface === SURFACE.dirt;
}

/** How loud the tyres crunch on it (the tyre voice's gravel band), 0..1. */
export function crunchOf(surface: Surface): number {
  return surface === SURFACE.gravel ? 1 : surface === SURFACE.dirt ? 0.55 : surface === SURFACE.forest ? 0.4 : surface === SURFACE.meadow ? 0.15 : 0;
}

// --- The country's ground field (original `world/islandField.ts`, rural part) ---------------------------------

/**
 * The country's ground per cell (`RuralField.rural`): forest floor (the base land), then `RURAL_GROUNDS` in order,
 * lawn (round the homes, stamped at load: `stampCountryGround`), and the reliefs under the skirt.
 */
export const RURAL = { forest: 0, woods: 1, meadow: 2, gravel: 3, dirt: 4, lawn: 5, mountain: 6, gorge: 7 } as const;
/** The map grounds that are country (original `mapFile.ts`), in their field order. */
export const RURAL_GROUNDS: readonly string[] = ['woods', 'meadow', 'gravel', 'dirt'];
export const RELIEFS: readonly string[] = ['mountain', 'gorge'];
/** A map with country grounds bakes its field at this cell size (2 km across), m. */
export const RURAL_CELL = 4;

export const isRuralKind = (k: string): boolean => RURAL_GROUNDS.includes(k) || RELIEFS.includes(k);
/** Everything but sand and water raises land (original `lowKey.ts` `landKind`). */
export const isLandKind = (k: string): boolean => k !== 'sand' && k !== 'water';

/** A rural ground's (or relief's) number in the field. */
export function ruralCode(k: string): number {
  const g = RURAL_GROUNDS.indexOf(k);
  if (g >= 0) return g + 1;
  const r = RELIEFS.indexOf(k);
  return r >= 0 ? RURAL.mountain + r : RURAL.forest;
}

/** A map ground shape: its kind and outline `[x0, z0, x1, z1, …]`, painted in order. */
export interface GroundShape {
  readonly kind: string;
  readonly poly: ArrayLike<number>;
}

/** The country's ground on a grid of `cell` m squares from (`minX`, `minZ`). */
export interface RuralField {
  readonly minX: number;
  readonly minZ: number;
  readonly cell: number;
  readonly cols: number;
  readonly rows: number;
  /** Per cell, the country's ground (`RURAL`). */
  readonly rural: Uint8Array;
}

/** Calls `run(from, to)` for each run of cells whose centres are inside the polygon (even-odd scanline fill; original `islandField.ts` `fill`). */
function eachRun(poly: ArrayLike<number>, minX: number, minZ: number, cell: number, cols: number, rows: number, run: (from: number, to: number) => void): void {
  const n = poly.length / 2;
  const xs: number[] = [];
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < n; i++) {
    lo = Math.min(lo, poly[i * 2 + 1]);
    hi = Math.max(hi, poly[i * 2 + 1]);
  }
  // Only the rows it reaches.
  const first = Math.max(0, Math.floor((lo - minZ) / cell) - 1), last = Math.min(rows - 1, Math.ceil((hi - minZ) / cell) + 1);
  for (let r = first; r <= last; r++) {
    const z = minZ + (r + 0.5) * cell;
    xs.length = 0;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const zi = poly[i * 2 + 1], zj = poly[j * 2 + 1];
      if (zi > z !== zj > z) {
        const xi = poly[i * 2], xj = poly[j * 2];
        xs.push(xi + ((z - zi) * (xj - xi)) / (zj - zi));
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const c0 = Math.max(0, Math.ceil((xs[k] - minX) / cell - 0.5));
      const c1 = Math.min(cols - 1, Math.floor((xs[k + 1] - minX) / cell - 0.5));
      if (c0 <= c1) run(r * cols + c0, r * cols + c1 + 1);
    }
  }
}

/** 1 for cells whose centre is inside the polygon. */
export function fillPolygon(poly: ArrayLike<number>, minX: number, minZ: number, cell: number, cols: number, rows: number): Uint8Array {
  const out = new Uint8Array(cols * rows);
  eachRun(poly, minX, minZ, cell, cols, rows, (from, to) => out.fill(1, from, to));
  return out;
}

/**
 * Bake the country's ground from a map's shapes, in order (original `bakeIslandField`'s rural layer): a land shape
 * paints its rural code (a plain `land` the forest floor), sand and water leave it. Null for a map with no country
 * ground (no rural kind among its shapes).
 */
export function bakeRuralField(
  shapes: readonly GroundShape[],
  bounds: { minX: number; minZ: number; maxX: number; maxZ: number },
  cell = RURAL_CELL,
): RuralField | null {
  if (!shapes.some((s) => isRuralKind(s.kind))) return null;
  const cols = Math.ceil((bounds.maxX - bounds.minX) / cell);
  const rows = Math.ceil((bounds.maxZ - bounds.minZ) / cell);
  const rural = new Uint8Array(cols * rows);
  for (const s of shapes) {
    if (!isLandKind(s.kind)) continue;
    const code = ruralCode(s.kind);
    eachRun(s.poly, bounds.minX, bounds.minZ, cell, cols, rows, (from, to) => rural.fill(code, from, to));
  }
  return { minX: bounds.minX, minZ: bounds.minZ, cell, cols, rows, rural };
}

/** The country's ground at (x, z) (`RURAL`), or −1 off the field. */
export function ruralAt(f: RuralField, x: number, z: number): number {
  const c = Math.floor((x - f.minX) / f.cell);
  const r = Math.floor((z - f.minZ) / f.cell);
  return c >= 0 && r >= 0 && c < f.cols && r < f.rows ? f.rural[r * f.cols + c] : -1;
}

/** A lawn reaches this far past a lot's walls (more in front, toward its road), m. */
export const LAWN_SIDE = 7;
export const LAWN_FRONT = 12;
/** A road's grass verge, past its edge, m. */
export const VERGE = 4.5;

/** A lot as the lawns read it: centre, rotation (its front faces +z rotated by `rot`), width and depth. */
export interface LawnLot {
  readonly x: number;
  readonly z: number;
  readonly rot: number;
  readonly w: number;
  readonly d: number;
}

/**
 * The country's ground round what people made (original `world/countryGround.ts`): a lawn round every home and
 * business, and a grassy verge along every road (its centreline samples), stamped over the forest floor and open
 * woods only (a lawn over a meadow too), so a gravel yard or a meadow keeps its own.
 */
export function stampCountryGround(
  field: RuralField,
  lots: readonly LawnLot[],
  roads: readonly { readonly width: number; readonly xs: ArrayLike<number>; readonly zs: ArrayLike<number> }[],
): void {
  const u = field.rural;
  const { cols, rows, cell, minX, minZ } = field;
  const set = (c: number, r: number, code: number) => {
    if (c < 0 || r < 0 || c >= cols || r >= rows) return;
    const i = r * cols + c;
    if (u[i] === RURAL.forest || u[i] === RURAL.woods || (code === RURAL.lawn && u[i] === RURAL.meadow)) u[i] = code;
  };
  for (const l of lots) {
    const fx = Math.sin(l.rot), fz = Math.cos(l.rot);
    const tx = fz, tz = -fx;
    const hw = l.w / 2 + LAWN_SIDE;
    // Local z from the back (−) to the front (+), the lawn reaching further toward the road.
    const back = -l.d / 2 - LAWN_SIDE, front = l.d / 2 + LAWN_FRONT;
    const reach = Math.hypot(hw, Math.max(-back, front));
    const c0 = Math.floor((l.x - reach - minX) / cell), c1 = Math.floor((l.x + reach - minX) / cell);
    const r0 = Math.floor((l.z - reach - minZ) / cell), r1 = Math.floor((l.z + reach - minZ) / cell);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const dx = minX + (c + 0.5) * cell - l.x, dz = minZ + (r + 0.5) * cell - l.z;
        const a = dx * tx + dz * tz, b = dx * fx + dz * fz;
        if (Math.abs(a) <= hw && b >= back && b <= front) set(c, r, RURAL.lawn);
      }
    }
  }
  for (const E of roads) {
    const reach = E.width / 2 + VERGE;
    const span = Math.ceil(reach / cell);
    for (let i = 0; i < E.xs.length; i++) {
      const pc = Math.floor((E.xs[i] - minX) / cell), pr = Math.floor((E.zs[i] - minZ) / cell);
      for (let r = pr - span; r <= pr + span; r++) {
        for (let c = pc - span; c <= pc + span; c++) {
          const dx = minX + (c + 0.5) * cell - E.xs[i], dz = minZ + (r + 0.5) * cell - E.zs[i];
          if (dx * dx + dz * dz <= reach * reach) set(c, r, RURAL.meadow);
        }
      }
    }
  }
}

// --- The roads' nearest-road lookup (original `world/roadGraph.ts`) ------------------------------------------

/** A lookup at one height sees road within this much of it, m (a ramp's foot is ground; a deck's middle isn't). */
export const LEVEL_SLACK = 2.5;
/** Spatial hash cell for nearest-road lookups, m. */
const ROAD_CELL = 24;

/** A raised road: `height` m up in the middle, ramps of `rampA` / `rampB` m from the junction discs at its ends. */
export interface SurfaceDeck {
  readonly height: number;
  readonly rampA: number;
  readonly rampB: number;
}

/** A road for the surface lookup: its junctions, style, kerb-to-kerb width and centreline samples a→b. */
export interface SurfaceRoadSpec {
  readonly a: number;
  readonly b: number;
  /** The road's style (`'gravel'` and `'dirt'` are loose; anything else is paved). */
  readonly kind: string;
  readonly width: number;
  /** Centreline samples a→b, m (stored as Float32, as the original's are). */
  readonly xs: ArrayLike<number>;
  readonly zs: ArrayLike<number>;
  readonly deck?: SurfaceDeck | null;
}

/** The road nearest a point (original `RoadHit`). */
export interface SurfaceRoadHit {
  edge: number;
  /** Distance along the edge a→b. */
  s: number;
  /** Signed distance from the centreline, + to the right of a→b. */
  lateral: number;
  /** Distance from the centreline (0 inside a junction disc). */
  dist: number;
  /** The junction disc the point is in, or −1. */
  node: number;
  /** The road's height there (0 unless it's on a deck), m. */
  height?: number;
}

interface SurfaceEdge {
  readonly a: number;
  readonly b: number;
  readonly kind: string;
  readonly width: number;
  readonly deck: SurfaceDeck | null;
  readonly xs: Float32Array;
  readonly zs: Float32Array;
  readonly cum: Float32Array;
  readonly length: number;
}

const hyp = (x: number, z: number) => Math.sqrt(x * x + z * z);

/**
 * A map's roads as the surface lookup reads them: the original `RoadGraph`'s nearest-road query (spatial hash of
 * the centreline segments, ground or deck level, junction discs as wide as the widest road meeting there plus 2 m,
 * none at a dead end) and nothing else.
 */
export class SurfaceRoads {
  readonly nodes: { readonly x: number; readonly z: number; readonly edges: number[]; radius: number }[];
  readonly edges: SurfaceEdge[] = [];
  private cellMinX = 0;
  private cellMinZ = 0;
  private cellCols = 0;
  private cellRows = 0;
  private cellLists: Array<Int32Array | null> = [];

  constructor(nodes: readonly { readonly x: number; readonly z: number }[], edges: readonly SurfaceRoadSpec[]) {
    this.nodes = nodes.map((n) => ({ x: n.x, z: n.z, edges: [], radius: 0 }));
    for (const e of edges) {
      const n = e.xs.length;
      const xs = Float32Array.from(e.xs as ArrayLike<number>);
      const zs = Float32Array.from(e.zs as ArrayLike<number>);
      const cum = new Float32Array(n);
      for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + hyp(xs[i] - xs[i - 1], zs[i] - zs[i - 1]);
      const id = this.edges.length;
      this.edges.push({ a: e.a, b: e.b, kind: e.kind, width: e.width, deck: e.deck && e.deck.height > 0 ? { ...e.deck } : null, xs, zs, cum, length: cum[n - 1] });
      this.nodes[e.a].edges.push(id);
      if (e.b !== e.a) this.nodes[e.b].edges.push(id);
    }
    for (const n of this.nodes) {
      let r = 0;
      for (const id of n.edges) r = Math.max(r, this.edges[id].width / 2);
      // A dead end needs no disc; a junction is as wide as its widest road plus room to turn.
      n.radius = n.edges.length > 1 ? r + 2 : 0;
    }
    this.index();
  }

  private index(): void {
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (const E of this.edges) {
      const pad = E.width / 2;
      for (let i = 0; i < E.xs.length; i++) {
        const x = E.xs[i], z = E.zs[i];
        if (x - pad < minX) minX = x - pad;
        if (x + pad > maxX) maxX = x + pad;
        if (z - pad < minZ) minZ = z - pad;
        if (z + pad > maxZ) maxZ = z + pad;
      }
    }
    if (!Number.isFinite(minX)) return;
    const minCx = (this.cellMinX = Math.floor(minX / ROAD_CELL));
    const minCz = (this.cellMinZ = Math.floor(minZ / ROAD_CELL));
    const cols = (this.cellCols = Math.floor(maxX / ROAD_CELL) - minCx + 1);
    const rows = (this.cellRows = Math.floor(maxZ / ROAD_CELL) - minCz + 1);
    const buckets: Array<number[] | null> = new Array(cols * rows).fill(null);
    for (let e = 0; e < this.edges.length; e++) {
      const E = this.edges[e];
      const pad = E.width / 2;
      const eHi = e << 16;
      for (let i = 0; i < E.xs.length - 1; i++) {
        const ax = E.xs[i], bx = E.xs[i + 1];
        const az = E.zs[i], bz = E.zs[i + 1];
        const c0 = Math.floor((Math.min(ax, bx) - pad) / ROAD_CELL) - minCx;
        const c1 = Math.floor((Math.max(ax, bx) + pad) / ROAD_CELL) - minCx;
        const r0 = Math.floor((Math.min(az, bz) - pad) / ROAD_CELL) - minCz;
        const r1 = Math.floor((Math.max(az, bz) + pad) / ROAD_CELL) - minCz;
        const code = eHi | i;
        for (let c = c0; c <= c1; c++) {
          for (let r = r0; r <= r1; r++) {
            const idx = c * rows + r;
            (buckets[idx] ??= []).push(code);
          }
        }
      }
    }
    this.cellLists = buckets.map((b) => (b ? Int32Array.from(b) : null));
  }

  /**
   * The centreline's point and unit tangent `s` m along edge a→b (original `RoadGraph.centre`; ends clamped), into
   * `out` (v6.3.0: the stinger squares itself across the road with it).
   */
  centre(edge: number, s: number, out: { x: number; z: number; tx: number; tz: number }): { x: number; z: number; tx: number; tz: number } {
    const E = this.edges[edge];
    const cum = E.cum;
    const n = cum.length;
    const seg = (i: number, t: number) => {
      const ax = E.xs[i], az = E.zs[i];
      const dx = E.xs[i + 1] - ax, dz = E.zs[i + 1] - az;
      const l = hyp(dx, dz) || 1;
      out.x = ax + dx * t;
      out.z = az + dz * t;
      out.tx = dx / l;
      out.tz = dz / l;
      return out;
    };
    if (s <= 0) return seg(0, 0);
    if (s >= E.length) return seg(n - 2, 1);
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= s) lo = mid;
      else hi = mid;
    }
    const segLen = cum[hi] - cum[lo] || 1;
    return seg(lo, (s - cum[lo]) / segLen);
  }

  /** The road's height `s` m along edge a→b: 0 on the ground; on a deck, eased up its ramps (original `heightAt`). */
  heightAt(edge: number, s: number): number {
    const E = this.edges[edge];
    const D = E.deck;
    if (!D) return 0;
    const up = (s - this.nodes[E.a].radius) / D.rampA;
    const down = (E.length - this.nodes[E.b].radius - s) / D.rampB;
    const k = up < down ? up : down;
    if (k <= 0) return 0;
    if (k >= 1) return D.height;
    return D.height * k * k * (3 - 2 * k);
  }

  /**
   * The road nearest (x, z) within `maxDist` of its centreline, or null. Inside a junction disc `node` is set and
   * `dist` is 0. Only road within `LEVEL_SLACK` of height `y` counts (the ground's unless given).
   */
  nearest(x: number, z: number, maxDist: number, out: SurfaceRoadHit, y = 0): SurfaceRoadHit | null {
    const cols = this.cellCols;
    if (cols === 0) return null;
    let best = maxDist * maxDist;
    let bestE = -1;
    let bestI = 0;
    let bestT = 0;
    let bestH = 0;
    const r = Math.ceil(maxDist / ROAD_CELL);
    const cx0 = Math.floor(x / ROAD_CELL) - this.cellMinX;
    const cz0 = Math.floor(z / ROAD_CELL) - this.cellMinZ;
    const cMin = Math.max(0, cx0 - r);
    const cMax = Math.min(cols - 1, cx0 + r);
    const rows = this.cellRows;
    const rMin = Math.max(0, cz0 - r);
    const rMax = Math.min(rows - 1, cz0 + r);
    const lists = this.cellLists;
    const edges = this.edges;
    const groundOk = y <= LEVEL_SLACK && y >= -LEVEL_SLACK;
    for (let cx = cMin; cx <= cMax; cx++) {
      const colOff = cx * rows;
      for (let rz = rMin; rz <= rMax; rz++) {
        const list = lists[colOff + rz];
        if (!list) continue;
        for (let k = 0; k < list.length; k++) {
          const code = list[k];
          const e = code >>> 16;
          const E = edges[e];
          if (!E.deck && !groundOk) continue;
          const i = code & 0xffff;
          const ax = E.xs[i], az = E.zs[i];
          const dx = E.xs[i + 1] - ax, dz = E.zs[i + 1] - az;
          const l2 = dx * dx + dz * dz || 1;
          let t = ((x - ax) * dx + (z - az) * dz) / l2;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const px = ax + dx * t - x;
          const pz = az + dz * t - z;
          const d2 = px * px + pz * pz;
          if (d2 < best) {
            let h = 0;
            if (E.deck) {
              h = this.heightAt(e, E.cum[i] + t * Math.sqrt(l2));
              if (h - y > LEVEL_SLACK || y - h > LEVEL_SLACK) continue;
            }
            best = d2;
            bestE = e;
            bestI = i;
            bestT = t;
            bestH = h;
          }
        }
      }
    }
    if (bestE < 0) return null;
    const E = edges[bestE];
    const ax = E.xs[bestI], az = E.zs[bestI];
    const dx = E.xs[bestI + 1] - ax, dz = E.zs[bestI + 1] - az;
    const segL = Math.sqrt(dx * dx + dz * dz) || 1;
    out.edge = bestE;
    out.s = E.cum[bestI] + bestT * segL;
    out.height = bestH;
    // + to the right of a→b: right of (dx, dz) is (−dz, dx).
    out.lateral = ((x - ax) * -dz + (z - az) * dx) / segL;
    out.dist = Math.sqrt(best);
    out.node = -1;
    const Na = this.nodes[E.a];
    if (Na.radius > 0 && hyp(x - Na.x, z - Na.z) < Na.radius) {
      out.node = E.a;
      out.dist = 0;
    }
    const Nb = this.nodes[E.b];
    if (Nb.radius > 0 && hyp(x - Nb.x, z - Nb.z) < Nb.radius) {
      out.node = E.b;
      out.dist = 0;
    }
    return out;
  }
}

/** The country ground's codes (`RURAL`) as surfaces: forest, woods, meadow, gravel, dirt, lawn, mountain, gorge. */
const OF_RURAL: readonly Surface[] = [SURFACE.forest, SURFACE.forest, SURFACE.meadow, SURFACE.gravel, SURFACE.dirt, SURFACE.meadow, SURFACE.forest, SURFACE.forest];

/** How far from a road's centreline it's looked for, m (wider than any road's half). */
const REACH = 12;

/** What the surface at a point is: `(x, z, y?) => Surface` (y: the floor's height; a bridge's deck is its road's). */
export type SurfaceSampler = (x: number, z: number, y?: number) => Surface;

/**
 * The surface at (x, z) (at height y: a bridge's deck is its road's), or null for a map without country ground
 * (its every road is paved and its grass drives like tarmac, as before). A junction is gravel or dirt only if every
 * road meeting there is (gravel if any is gravel), else paved; a road is its own style kerb to kerb; off the road,
 * up on a deck is paved and on the ground the country's ground there (paved off the field or on a relief past the
 * gorge).
 */
export function surfaceSampler(roads: SurfaceRoads, field: RuralField | null): SurfaceSampler | null {
  if (!field) return null;
  const hit: SurfaceRoadHit = { edge: -1, s: 0, lateral: 0, dist: 0, node: -1 };
  const junction = new Uint8Array(roads.nodes.length);
  roads.nodes.forEach((n, i) => {
    let style: Surface = SURFACE.dirt;
    for (const e of n.edges) {
      const k = roads.edges[e].kind;
      if (k !== 'gravel' && k !== 'dirt') {
        style = SURFACE.paved;
        break;
      }
      if (k === 'gravel') style = SURFACE.gravel;
    }
    junction[i] = style;
  });
  return (x, z, y = 0) => {
    const h = roads.nearest(x, z, REACH, hit, y);
    if (h) {
      if (h.node >= 0) return junction[h.node] as Surface;
      const E = roads.edges[h.edge];
      if (h.dist <= E.width / 2) return E.kind === 'gravel' ? SURFACE.gravel : E.kind === 'dirt' ? SURFACE.dirt : SURFACE.paved;
    }
    if (y > 0.5) return SURFACE.paved;
    const code = ruralAt(field, x, z);
    return code < 0 || code > RURAL.gorge ? SURFACE.paved : OF_RURAL[code];
  };
}
