/**
 * Sidewalk/Crosswalk Graph, District Crowd Mood & Reactive Pedestrian Combat AI (`src/ai/sidewalks.ts`):
 *  - `buildSidewalkNetwork`: Builds `1.5 m`-inset pavement `Walk` polylines along both sides of roads,
 *    rounds open corners (`roundCorner`), places signalized/unsignalized `Crossing` zebras (with median
 *    refuge islands on wide roads), and links every corner (`CornerLinks`) so walkers never cut diagonally
 *    through intersections.
 *  - `CityMood`: District crowd densities by hour of day (day vs. night density blended by a nightlife
 *    curve) and rain (`RAIN_THIN = 0.45`, `RAIN_HURRY = 0.5`). District kinds and their densities are
 *    game data, injected through a `CrowdDensityProfile`.
 *  - `SidewalkCrowdSim`: Clustered `2–4` off-screen pedestrian spawns (`75%` heading toward player), kerb & median
 *    signal waiting, bold jaywalkers, shopfront pauses, speeding-car dodge leaps, `100 HP` stagger / knockdown /
 *    `GetUp` / `8 s` KO / injured / burning / smoke-cough / gunfire-cower states, and data-driven
 *    `calm / fighter / armed` combat tempers (punching & shooting back + collectible weapon/cash drops).
 */
import { hypot2 } from '../core/math2d';
import type { CollisionWorld, ResolveResult } from '../physics/collision';
import type { CarBody } from '../physics/arcadeVehicle';
import { collidePedVehicle, PED_RADIUS } from '../physics/vehicleContacts';
import type { CullBounds } from '../assets/characterBatch';
import type { RoadEdge, RoadGraph } from './roadGraph';
import { SpatialHash2D } from './spatialHash';

// ============================================================================
// 1. CityMood — District Crowd Density by Hour & Rain
// ============================================================================

/** Free-form district kind id chosen by the game (e.g. `'downtown'`, `'harbour'`). */
export type CrowdDistrictKind = string;

/** Per-district crowd densities (data supplied by the game). */
export interface CrowdDensityProfile {
  /** Every district kind, in a stable order. The first entry is the fallback for unknown kinds. */
  readonly districts: readonly CrowdDistrictKind[];
  /** Relative pedestrian density per district in daytime. */
  readonly dayDensity: Readonly<Record<CrowdDistrictKind, number>>;
  /** Relative pedestrian density per district at night (blended in by `nightlifeFactor`). */
  readonly nightDensity: Readonly<Record<CrowdDistrictKind, number>>;
  /** Nightlife intensity per district in `[0, 1]` (scaled by `nightlifeFactor`). */
  readonly nightlife: Readonly<Record<CrowdDistrictKind, number>>;
}

/** Cumulative temper roll thresholds: `roll < armedBelow` → armed, `roll < fighterBelow` → fighter, else calm. */
export interface PedTemperOdds {
  readonly armedBelow: number;
  readonly fighterBelow: number;
}

/** What a knocked-out armed pedestrian (or gang member) drops. */
export interface PedLootTable {
  /** Weapon id dropped by armed civilians. */
  readonly armedWeapon: string;
  /** Weapon id dropped by gang members (`gangId !== null`). */
  readonly gangWeapon: string;
  /** Cash dropped: `cashMin + floor(rand * cashSpread)`. */
  readonly cashMin: number;
  readonly cashSpread: number;
}

/** Complete crowd behaviour profile for `SidewalkCrowdSim`. */
export interface CrowdProfile extends CrowdDensityProfile {
  readonly temper: PedTemperOdds;
  readonly loot: PedLootTable;
}

/** Neutral single-district profile: uniform density that halves at night, everyone calm. */
export const DEFAULT_CROWD_PROFILE: CrowdProfile = {
  districts: ['default'],
  dayDensity: { default: 1.0 },
  nightDensity: { default: 0.5 },
  nightlife: { default: 0 },
  temper: { armedBelow: 0, fighterBelow: 0 },
  loot: { armedWeapon: 'pistol', gangWeapon: 'smg', cashMin: 20, cashSpread: 45 },
};

export const RAIN_THIN = 0.45;
export const RAIN_HURRY = 0.5;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smooth01(t: number): number {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
}

export function nightlifeFactor(hour: number): number {
  const h = ((hour % 24) + 24) % 24;
  if (h >= 18 && h < 22) return smooth01((h - 18) / 4);
  if (h >= 22 || h < 3) return 1;
  if (h < 6) return 1 - smooth01((h - 3) / 3);
  return 0;
}

function profileDistrict(profile: CrowdDensityProfile, district: CrowdDistrictKind): CrowdDistrictKind {
  return district in profile.dayDensity ? district : profile.districts[0];
}

export function densityForDistrict(
  district: CrowdDistrictKind,
  hour: number,
  rain: number,
  profile: CrowdDensityProfile = DEFAULT_CROWD_PROFILE,
): number {
  const k = profileDistrict(profile, district);
  const n = nightlifeFactor(hour);
  const day = profile.dayDensity[k];
  const d = day + (profile.nightDensity[k] - day) * n;
  const wet = 1 - RAIN_THIN * clamp01(rain);
  return Math.max(0.15, Math.min(1.4, d * wet));
}

export function rainPace(pace: number, rain: number): number {
  return Math.min(1, pace * (1 + RAIN_HURRY * clamp01(rain)));
}

export class CityMood {
  hour = 17;
  rain = 0;
  nightlife = 0;
  private readonly densities: Float32Array;
  private readonly districtIndex = new Map<CrowdDistrictKind, number>();
  private peak = 1;
  private ready = false;

  constructor(
    private readonly districtLookup?: (x: number, z: number) => CrowdDistrictKind,
    hour = 17,
    rain = 0,
    readonly profile: CrowdDensityProfile = DEFAULT_CROWD_PROFILE,
  ) {
    this.densities = new Float32Array(profile.districts.length);
    profile.districts.forEach((d, i) => this.districtIndex.set(d, i));
    this.set(hour, rain);
  }

  set(hour: number, rain: number): void {
    if (hour === this.hour && rain === this.rain && this.ready) return;
    this.ready = true;
    this.hour = hour;
    this.rain = rain;
    this.nightlife = nightlifeFactor(hour);
    let peak = 0.15;
    const districts = this.profile.districts;
    for (let i = 0; i < districts.length; i++) {
      const d = densityForDistrict(districts[i], hour, rain, this.profile);
      this.densities[i] = d;
      if (d > peak) peak = d;
    }
    this.peak = peak;
  }

  get raining(): boolean {
    return this.rain > 0.2;
  }

  private kindAt(x: number, z: number): CrowdDistrictKind {
    return this.districtLookup ? this.districtLookup(x, z) : this.profile.districts[0];
  }

  densityAt(x: number, z: number): number {
    return this.densities[this.districtIndex.get(this.kindAt(x, z)) ?? 0];
  }

  nightlifeAt(x: number, z: number): number {
    return this.profile.nightlife[profileDistrict(this.profile, this.kindAt(x, z))] * this.nightlife;
  }

  weightAt(x: number, z: number): number {
    return this.densityAt(x, z) / this.peak;
  }
}

// ============================================================================
// 2. Sidewalk Walks, Signalized Crosswalks & CornerLinks (`sidewalks.ts`, `crosswalks.ts`)
// ============================================================================

export interface SidewalkSegment {
  a: number;
  b: number;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  dx: number;
  dz: number;
  length: number;
  width: number;
  median: number;
  forwardEdgeId: number;
  reverseEdgeId: number;
}

export interface WalkPolyline {
  xs: Float32Array;
  zs: Float32Array;
  a: number;
  b: number;
  segIdx: number;
  side: 1 | -1;
}

export interface WalkPlace {
  walk: number;
  i: number;
  dir: 1 | -1;
  cross: number;
  from: number;
  leg: number;
}

export interface Crossing {
  id: number;
  node: number;
  segIdx: number;
  x: number;
  z: number;
  /** Across the road toward segment's +1 right-hand side (`-dz, dx`). */
  ax: number;
  az: number;
  /** Outward along the arm away from `node`. */
  ox: number;
  oz: number;
  half: number;
  median: number;
  radius: number;
  band: number;
  out: number;
  hasSignal: boolean;
}

export interface CornerLinks {
  round: Int32Array;
  cross: Int32Array;
  from: Int8Array;
  land: Int32Array;
}

export interface SidewalkNetwork {
  segments: SidewalkSegment[];
  walks: WalkPolyline[];
  endsByNode: Array<Array<{ walk: number; end: 0 | 1 }>>;
  crossings: Crossing[];
  /** Lookup crossing index at the `to` end of a directed `RoadEdge.id`, or `-1`. */
  crossingAtDirectedEdgeEnd: Int32Array;
  links: CornerLinks;
}

const WALK_STEP = 6.0;
const SIDEWALK_INSET_DEFAULT = 1.5;
const CROSSWALK_BAND = 1.35;
const MIN_CLEAR_BOTH = 20;
const MIN_CLEAR_ONE = 10;
export const KERB_IN = 0.6;
const REFUGE_IN = 0.7;
const ON_CROSSING = 3.2;
const CROSSING_LOOK = 40;
const CORNER_REACH = 14;

export interface CrossingVehicleView {
  x: number;
  z: number;
  vx: number;
  vz: number;
  halfWidth?: number;
  halfLength?: number;
  /**
   * 6.6.1: the vehicle's heading and collision body (its circles: `CarBody`). With them people are struck by, and
   * pushed out of, its real footprint (a bus's whole length; 1:1 original `touchesCar` / `collidePedVehicle`)
   * instead of the `halfWidth` × `halfLength` box round its middle.
   */
  heading?: number;
  body?: CarBody;
}

/** 1:1 original `touchesCar`: is someone at (px, pz) within a person's reach (+0.1 m) of any of the body's circles? */
function touchesBody(px: number, pz: number, x: number, z: number, heading: number, body: CarBody): boolean {
  const reach = body.radius + PED_RADIUS + 0.1;
  const fx = Math.sin(heading);
  const fz = Math.cos(heading);
  for (let i = 0; i < body.offsets.length; i++) {
    const dx = x + fx * body.offsets[i] - px;
    const dz = z + fz * body.offsets[i] - pz;
    if (dx * dx + dz * dz < reach * reach) return true;
  }
  return false;
}

/** Road styles without pavements. */
const COUNTRY_ROADS: ReadonlySet<string> = new Set(['highway', 'gravel', 'dirt']);

export function buildSidewalkNetwork(
  graph: RoadGraph,
  opts: {
    inset?: number;
    blocked?: (x: number, z: number) => boolean;
    rural?: (seg: SidewalkSegment) => boolean;
  } = {},
): SidewalkNetwork {
  const inset = opts.inset ?? SIDEWALK_INSET_DEFAULT;
  const blocked = opts.blocked ?? (() => false);

  // 1. Canonical undirected road segments from directed RoadGraph edges
  const segMap = new Map<string, SidewalkSegment>();
  const nodeSegs: number[][] = graph.nodes.map(() => []);
  const segments: SidewalkSegment[] = [];

  for (const e of [...graph.edges, ...graph.shut]) {
    // Causeways carry no sidewalks or crosswalks (original Curbside keeps pedestrians off bridges).
    if (e.style === 'causeway') continue;
    // Shut to cars, a street is still walked; a country road has no pavement to walk on past its barrier.
    if (e.id < 0 && COUNTRY_ROADS.has(e.style ?? '')) continue;
    const lo = Math.min(e.from, e.to);
    const hi = Math.max(e.from, e.to);
    const key = `${lo}:${hi}`;
    const existing = segMap.get(key);
    if (existing) {
      if (e.from === existing.b && e.to === existing.a) existing.reverseEdgeId = e.id;
      continue;
    }
    const na = graph.nodes[lo];
    const nb = graph.nodes[hi];
    const vx = nb.x - na.x;
    const vz = nb.z - na.z;
    const length = Math.max(0.1, hypot2(vx, vz));
    const segIdx = segments.length;
    const seg: SidewalkSegment = {
      a: lo,
      b: hi,
      x0: na.x,
      z0: na.z,
      x1: nb.x,
      z1: nb.z,
      dx: vx / length,
      dz: vz / length,
      length,
      width: e.roadWidth,
      median: e.roadWidth >= 20 ? 2.4 : 0,
      forwardEdgeId: e.from === lo ? e.id : -1,
      reverseEdgeId: e.from === hi ? e.id : -1,
    };
    segMap.set(key, seg);
    segments.push(seg);
    nodeSegs[lo].push(segIdx);
    nodeSegs[hi].push(segIdx);
  }

  // Node junction disc radius from widest connected road (0 for curve shape nodes so sidewalks stay continuous)
  const nodeRadii = graph.nodes.map((n, nid) => {
    if (n.shape) return 0;
    let maxHalf = 4.5;
    for (const si of nodeSegs[nid]) maxHalf = Math.max(maxHalf, segments[si].width * 0.5);
    return maxHalf;
  });

  // 2. Build Walk polylines down both sides (+1 and -1) of every road segment
  const walks: WalkPolyline[] = [];
  const endsByNode: Array<Array<{ walk: number; end: 0 | 1 }>> = graph.nodes.map(() => []);

  for (let si = 0; si < segments.length; si++) {
    const seg = segments[si];
    const s0 = graph.nodes[seg.a]?.shape ? 0 : Math.min(seg.length * 0.48, nodeRadii[seg.a] + 1.2);
    const s1 = graph.nodes[seg.b]?.shape ? seg.length : Math.max(seg.length * 0.52, seg.length - nodeRadii[seg.b] - 1.2);
    const nPts = Math.max(2, Math.ceil((s1 - s0) / WALK_STEP) + 1);
    for (const side of [1, -1] as const) {
      const xs: number[] = [];
      const zs: number[] = [];
      const off = (seg.width * 0.5 + inset) * side;
      for (let k = 0; k < nPts; k++) {
        const s = s0 + ((s1 - s0) * k) / (nPts - 1);
        const cx = seg.x0 + seg.dx * s;
        const cz = seg.z0 + seg.dz * s;
        // +1 right of a->b in XZ is (-dz, dx)
        const wx = cx - seg.dz * off;
        const wz = cz + seg.dx * off;
        if (blocked(wx, wz)) continue;
        xs.push(wx);
        zs.push(wz);
      }
      if (xs.length < 2) continue;
      const wIdx = walks.length;
      walks.push({
        xs: Float32Array.from(xs),
        zs: Float32Array.from(zs),
        a: seg.a,
        b: seg.b,
        segIdx: si,
        side,
      });
      endsByNode[seg.a].push({ walk: wIdx, end: 0 });
      endsByNode[seg.b].push({ walk: wIdx, end: 1 });
    }
  }

  // 3. Build Crosswalks at junction arms
  const crossings: Crossing[] = [];
  const crossingAtDirectedEdgeEnd = new Int32Array(graph.edges.length).fill(-1);
  const crossingByNodeSeg = new Map<string, number>();

  for (let nid = 0; nid < graph.nodes.length; nid++) {
    const arms = nodeSegs[nid];
    if (arms.length < 2) continue;
    const node = graph.nodes[nid];
    // Curve shape nodes are never crossings (prevents phantom crossings on curves and bridges), nor is a barrier's spot.
    if (node.shape || (node.closed && arms.length === 2)) continue;
    for (let ai = 0; ai < arms.length; ai++) {
      const si = arms[ai];
      if (arms.length === 2 && ai !== 0) continue; // 2-arm bend gets 1 crossing
      const seg = segments[si];
      if (opts.rural?.(seg)) continue;
      const clear = seg.length - nodeRadii[seg.a] - nodeRadii[seg.b];
      if (clear < MIN_CLEAR_ONE) continue;
      if (clear < MIN_CLEAR_BOTH) {
        const degA = nodeSegs[seg.a].length;
        const degB = nodeSegs[seg.b].length;
        if (nid !== (degB > degA ? seg.b : seg.a)) continue;
      }
      const radius = nodeRadii[nid];
      const outDist = radius + 0.8 + CROSSWALK_BAND;
      const outSign = seg.a === nid ? 1 : -1;
      const ox = seg.dx * outSign;
      const oz = seg.dz * outSign;
      const cx = node.x + ox * outDist;
      const cz = node.z + oz * outDist;
      const cid = crossings.length;
      crossings.push({
        id: cid,
        node: nid,
        segIdx: si,
        x: cx,
        z: cz,
        ax: -seg.dz,
        az: seg.dx,
        ox,
        oz,
        half: seg.width * 0.5,
        median: seg.median,
        radius,
        band: CROSSWALK_BAND,
        out: outDist,
        hasSignal: node.hasSignal,
      });
      crossingByNodeSeg.set(`${nid}:${si}`, cid);
      const arrivingEdgeId = seg.b === nid ? seg.forwardEdgeId : seg.reverseEdgeId;
      if (arrivingEdgeId >= 0) crossingAtDirectedEdgeEnd[arrivingEdgeId] = cid;
    }
  }

  // 4. Link corners & round open T-junction bends so walkers follow the pavement around corners
  const totalEnds = walks.length * 2;
  const links: CornerLinks = {
    round: new Int32Array(totalEnds).fill(-1),
    cross: new Int32Array(totalEnds * 2).fill(-1),
    from: new Int8Array(totalEnds * 2),
    land: new Int32Array(totalEnds * 4).fill(-1),
  };

  for (let nid = 0; nid < graph.nodes.length; nid++) {
    const node = graph.nodes[nid];
    const armIds = nodeSegs[nid];
    const m = armIds.length;
    if (m === 0) continue;

    const sorted = armIds
      .map((si) => {
        const seg = segments[si];
        const outSign = seg.a === nid ? 1 : -1;
        const px = node.x + seg.dx * outSign * Math.min(nodeRadii[nid] + 1, seg.length * 0.5);
        const pz = node.z + seg.dz * outSign * Math.min(nodeRadii[nid] + 1, seg.length * 0.5);
        return { si, angle: Math.atan2(pz - node.z, px - node.x) };
      })
      .sort((p, q) => p.angle - q.angle);

    const arms = sorted.map((s) => s.si);
    const corner = new Int32Array(m * 2).fill(-1);

    for (const { walk, end } of endsByNode[nid]) {
      const k = walks[walk];
      const armPos = arms.indexOf(k.segIdx);
      if (armPos < 0 || k.a === k.b) continue;
      const ptIdx = end === 0 ? 0 : k.xs.length - 1;
      const reach = (node.shape ? Math.max(nodeRadii[nid], segments[k.segIdx].width * 0.5 + inset) : nodeRadii[nid]) + CORNER_REACH;
      if (hypot2(k.xs[ptIdx] - node.x, k.zs[ptIdx] - node.z) > reach) continue;
      const rel = end === 0 ? k.side : -k.side;
      if (rel > 0) corner[armPos * 2] = walk * 2 + end;
      else corner[((armPos - 1 + m) % m) * 2 + 1] = walk * 2 + end;
    }

    if (m > 1 && !node.shape) {
      for (let c = 0; c < m; c++) {
        roundOpenCorner(
          walks,
          segments,
          node.x,
          node.z,
          nodeRadii[nid],
          inset,
          corner[c * 2],
          corner[c * 2 + 1],
          sorted[c],
          sorted[(c + 1) % m],
        );
      }
    }

    const sideOfSeg = (si: number, r: number) => (segments[si].a === nid ? r : -r);
    for (let c = 0; c < m; c++) {
      const prev = (c - 1 + m) % m;
      const next = (c + 1) % m;
      for (let slot = 0; slot < 2; slot++) {
        const id = corner[c * 2 + slot];
        if (id < 0) continue;
        links.round[id] = corner[c * 2 + 1 - slot];
        const ownSi = arms[slot === 0 ? c : next];
        const otherSi = arms[slot === 0 ? next : c];

        const x0 = crossingByNodeSeg.get(`${nid}:${ownSi}`) ?? -1;
        if (x0 >= 0) {
          links.cross[id * 2] = x0;
          links.from[id * 2] = sideOfSeg(ownSi, slot === 0 ? 1 : -1);
          links.land[id * 4] = slot === 0 ? corner[prev * 2] : corner[next * 2 + 1];
          links.land[id * 4 + 1] = slot === 0 ? corner[prev * 2 + 1] : corner[next * 2];
        }
        const x1 = crossingByNodeSeg.get(`${nid}:${otherSi}`) ?? -1;
        if (x1 >= 0) {
          links.cross[id * 2 + 1] = x1;
          links.from[id * 2 + 1] = sideOfSeg(otherSi, slot === 0 ? -1 : 1);
          links.land[id * 4 + 2] = slot === 0 ? corner[next * 2 + 1] : corner[prev * 2];
          links.land[id * 4 + 3] = slot === 0 ? corner[next * 2] : corner[prev * 2 + 1];
        }
      }
    }
  }

  return {
    segments,
    walks,
    endsByNode,
    crossings,
    crossingAtDirectedEdgeEnd,
    links,
  };
}

function extendWalkEnd(k: WalkPolyline, end: number, x: number, z: number): void {
  const n = k.xs.length;
  const xs = new Float32Array(n + 1);
  const zs = new Float32Array(n + 1);
  xs.set(k.xs, end === 0 ? 1 : 0);
  zs.set(k.zs, end === 0 ? 1 : 0);
  xs[end === 0 ? 0 : n] = x;
  zs[end === 0 ? 0 : n] = z;
  k.xs = xs;
  k.zs = zs;
}

function roundOpenCorner(
  walks: WalkPolyline[],
  segments: SidewalkSegment[],
  nx: number,
  nz: number,
  nodeRadius: number,
  inset: number,
  e0: number,
  e1: number,
  a0: { si: number; angle: number },
  a1: { si: number; angle: number },
): void {
  if (e0 < 0 || e1 < 0) return;
  const k0 = walks[e0 >> 1];
  const k1 = walks[e1 >> 1];
  const i0 = e0 & 1 ? k0.xs.length - 1 : 0;
  const i1 = e1 & 1 ? k1.xs.length - 1 : 0;
  const x0 = k0.xs[i0], z0 = k0.zs[i0];
  const x1 = k1.xs[i1], z1 = k1.zs[i1];
  const hw0 = segments[a0.si].width * 0.5;
  const hw1 = segments[a1.si].width * 0.5;
  let worst = Infinity;
  for (let t = 0.05; t < 1; t += 0.05) {
    worst = Math.min(worst, hypot2(x0 + (x1 - x0) * t - nx, z0 + (z1 - z0) * t - nz));
  }
  if (worst > Math.min(hw0, hw1) + 1) return;
  let span = a1.angle - a0.angle;
  if (span <= 0) span += Math.PI * 2;
  const mid = a0.angle + span * 0.5;
  const out = Math.min(nodeRadius + 6, ((hw0 + hw1) * 0.5 + inset) / Math.max(0.2, Math.sin(span * 0.5)));
  const vx = nx + Math.cos(mid) * out;
  const vz = nz + Math.sin(mid) * out;
  extendWalkEnd(k0, e0 & 1, vx, vz);
  extendWalkEnd(k1, e1 & 1, vx, vz);
}

export function hasRefuge(c: Crossing): boolean {
  return c.median > 1.5;
}

export function crossingPoint(
  c: Crossing,
  side: number,
  q: number,
  refuge: boolean,
  out: { x: number; z: number },
): { x: number; z: number } {
  const lat = refuge ? Math.max(0, c.median * 0.5 - REFUGE_IN) : c.half + KERB_IN;
  out.x = c.x + c.ax * lat * side + c.ox * q;
  out.z = c.z + c.az * lat * side + c.oz * q;
  return out;
}

/** Remaining walk-signal seconds on `c` (pedestrians walk while vehicle traffic on `c`'s arm has RED!). `-1` if unsignalized. */
export function walkSignalSecondsLeft(graph: RoadGraph, c: Crossing, simTime: number): number {
  const node = graph.nodes[c.node];
  if (!node || !node.hasSignal) return -1;
  const cycle = graph.signalCycleSec;
  const half = cycle * 0.5;
  const yellow = 1.6;
  const t = (((simTime + node.phaseOffset) % cycle) + cycle) % cycle;
  // Incoming vehicle along `c`'s arm travels along (-ox, -oz)
  const armIsNs = Math.abs(c.oz) >= Math.abs(c.ox);
  if (armIsNs) {
    // NS vehicles have RED during [half, cycle), while EW parallel traffic has green/yellow
    if (t >= half && t < cycle - yellow) return cycle - yellow - t;
    return 0;
  }
  // EW vehicles have RED during [0, half), while NS parallel traffic has green/yellow
  if (t < half - yellow) return half - yellow - t;
  return 0;
}

export function crossingClear(
  c: Crossing,
  vehicles: readonly CrossingVehicleView[],
  half: number,
  needSeconds: number,
): boolean {
  const reach = c.half + 1.5;
  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    const rx = v.x - c.x;
    const rz = v.z - c.z;
    const along = rx * c.ox + rz * c.oz;
    if (along > CROSSING_LOOK || along < -CROSSING_LOOK) continue;
    const lat = rx * c.ax + rz * c.az;
    const nx = rx + c.ox * c.out;
    const nz = rz + c.oz * c.out;
    const inJunction =
      along < 0 &&
      nx * nx + nz * nz < (c.radius + 2.0) * (c.radius + 2.0) &&
      v.vx * c.ox + v.vz * c.oz > 0.5;
    const mine = half === 0 ? Math.abs(lat) : lat * half;
    if (!inJunction && (mine > reach || (half !== 0 && mine < -1.5))) continue;
    if (!inJunction && along < ON_CROSSING && along > -ON_CROSSING) return false;
    const vel = v.vx * c.ox + v.vz * c.oz;
    const closing = inJunction ? hypot2(v.vx, v.vz) : along * vel < 0 ? Math.abs(vel) : 0;
    if (closing > 0.5 && Math.abs(along) - ON_CROSSING < closing * needSeconds) return false;
  }
  return true;
}

export function nearestWalkPlace(
  net: SidewalkNetwork,
  x: number,
  z: number,
  reach: number,
  rand: () => number,
  out: WalkPlace,
): WalkPlace | null {
  let best = reach * reach;
  let found = false;
  for (let j = 0; j < net.walks.length; j++) {
    const k = net.walks[j];
    for (let i = 0; i < k.xs.length; i++) {
      const dx = k.xs[i] - x;
      const dz = k.zs[i] - z;
      const d = dx * dx + dz * dz;
      if (d < best) {
        best = d;
        out.walk = j;
        out.i = i;
        found = true;
      }
    }
  }
  if (!found) return null;
  out.dir = rand() < 0.5 ? 1 : -1;
  out.cross = -1;
  out.from = 0;
  out.leg = 0;
  return out;
}

export function faceWalkAlong(net: SidewalkNetwork, p: WalkPlace, heading: number): void {
  const k = net.walks[p.walk];
  if (!k) return;
  const i0 = Math.max(0, p.i - 1);
  const i1 = Math.min(k.xs.length - 1, p.i + 1);
  const along = (k.xs[i1] - k.xs[i0]) * Math.sin(heading) + (k.zs[i1] - k.zs[i0]) * Math.cos(heading);
  p.dir = along >= 0 ? 1 : -1;
}

const W_ROUND = 1.1;
const W_ON = [1.0, 0.35] as const;
const W_BACK = [0.45, 0.25] as const;

export function chooseWalkAtEnd(net: SidewalkNetwork, p: WalkPlace, rand: () => number): number {
  const L = net.links;
  const id = p.walk * 2 + (p.dir > 0 ? 1 : 0);
  let total = 0;
  let pick = -1;
  let via = -1;
  const offer = (end: number, crossSlot: number, weight: number) => {
    if (end < 0) return;
    total += weight;
    if (rand() * total < weight) {
      pick = end;
      via = crossSlot;
    }
  };
  offer(L.round[id], -1, W_ROUND);
  for (let k = 0; k < 2; k++) {
    if (L.cross[id * 2 + k] < 0) continue;
    const wts = k === 1 ? W_ON : W_BACK;
    offer(L.land[id * 4 + k * 2], k, wts[0]);
    offer(L.land[id * 4 + k * 2 + 1], k, wts[1]);
  }
  p.cross = -1;
  if (pick < 0) {
    const wk = net.walks[p.walk];
    p.dir = p.dir > 0 ? -1 : 1;
    p.i = Math.max(0, Math.min(wk.xs.length - 1, p.i + p.dir));
    return -1;
  }
  const walk = pick >> 1;
  const end = pick & 1;
  p.walk = walk;
  p.dir = end === 0 ? 1 : -1;
  p.i = end === 0 ? 0 : net.walks[walk].xs.length - 1;
  if (via < 0) return -1;
  p.cross = L.cross[id * 2 + via];
  p.from = L.from[id * 2 + via];
  p.leg = 0;
  return p.cross;
}

// ============================================================================
// 3. SidewalkPed & SidewalkCrowdSim — Pedestrian Population
// ============================================================================

export type PedMode = 'walk' | 'flee' | 'down' | 'fight' | 'shoot';
export type PedTemper = 'calm' | 'fighter' | 'armed';
export type PedHurtResult = 'none' | 'hit' | 'down' | 'ko';

export const PED_HP = 100;
export const PED_STAGGER_SECONDS = 0.3;
export const PED_KNOCKDOWN_SECONDS = 2.5;
export const PED_KO_SECONDS = 8.0;
const KO_RECOVER_HP = 50;
const INJURED_HOLD = 3.0;
const WALK_SPEED = 2.2;
const RUN_SPEED = 5.2;
const FIGHTER_SPEED = 4.6;
export const PED_PUNCH_REACH = 1.35;
const PUNCH_EVERY = 1.0;
const SHOOT_EVERY = 1.1;
export const PED_SHOOT_RANGE = 22.0;
const HOSTILE_SECONDS = 15.0;
const GIVE_UP_DISTANCE = 40.0;
const GREEN_TO_START = 4.0;
const GAP_SECONDS = 4.5;
const GREEN_GAP_SECONDS = 1.5;
const CROSS_PACE = 0.72;
const BOLD_THRESHOLD = 0.8;
const MEDIAN_ON = 1.0;
const PAUSE_RATE = 0.015;
/** Personal-space radius & push speed for pedestrian-pedestrian separation (spatial-hash, O(n)). */
const PED_SEPARATION_RADIUS = 1.0;
const PED_SEPARATION_STRENGTH = 1.6;
/** Most the personal-space push adds to a walker's velocity, m/s. */
const PED_SEPARATION_MAX = 1.8;
/** Walking at someone coming the other way: step aside (keep to their own right) this hard, of the push. */
const PED_SIDESTEP = 0.7;
/**
 * v6.6.1: people never stand inside one another: after every step, any two closer than this (centre to centre, m)
 * are pushed apart (each half the overlap; someone lying down or held by a scene doesn't move).
 */
export const PED_BODY_GAP = 0.62;
/** …and nobody stands inside the player on foot (centre to centre, m): they're pushed out, the player isn't moved. */
export const PED_PLAYER_GAP = 0.78;
/** At the kerb: close enough to their waiting spot to stand (m); once standing they stay until pushed this far off. */
const KERB_SETTLE = 0.35;
const KERB_HOLD = 0.6;
const KERB_UNSETTLE = 2.2;
/** Walking up behind someone already standing there, within this of the spot, they stop behind them (m). */
const KERB_QUEUE = 1.2;
/** Walking up to the kerb they slow down over the last this-many metres (no overshoot, no shuffle). */
const KERB_SLOW = 1.2;

export interface SidewalkPed {
  id: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  speed: number;
  baseSpeed: number;
  pace: number;
  mode: PedMode;
  temper: PedTemper;
  hp: number;
  timer: number;
  stagger: number;
  ko: boolean;
  injured: boolean;
  burning: number;
  cower: number;
  cough: number;
  provoked: boolean;
  attackCooldown: number;
  punchStep: number;
  fleeX: number;
  fleeZ: number;
  walk: WalkPlace;
  kerb: boolean;
  kerbWait: number;
  kerbGo: number;
  /** v6.6.1: standing at their spot on the kerb (stays put until pushed well off it: no shuffling while they wait). */
  kerbSettled?: boolean;
  crossing: boolean;
  pauseTimer: number;
  /** Seconds remaining of a sideways car-dodge leap (`> 0` while leaping out of a speeding car's path). */
  dodge: number;
  panicTimer?: number;
  /** Optional persistent citizen id assigned by the game (`-1` if generic). */
  citizenId: number;
  /** Optional street gang ID assigned by the game (`null` for ordinary civilians). */
  gangId: string | null;
  /** Borrowed by a scripted game scene so upkeep won't recycle them mid-scene. */
  sceneLocked: boolean;
  /**
   * v6.6.2: put away by {@link SidewalkCrowdSim.setDensity} (a lower quality tier's crowd): off the world, held like a
   * scene's ped (`sceneLocked`) so nothing borrows or recycles it, until the density rises again.
   */
  dormant?: boolean;
  /** True if fleeing a street crime (mugger / shoplifter / suspect) — tackling them doesn't add heat! */
  suspect: boolean;
  /** Whether this ped already dropped their weapon/cash on KO during this life. */
  droppedLoot: boolean;
  /** Compatibility fields read by game-side systems (e.g. wanted-level or weapon directors). */
  edge?: RoadEdge;
  t?: number;
  side?: 1 | -1;
  phase?: number;
  shirtHex: number;
  pantsHex: number;
  skinHex: number;
  hairHex: number;
  hiddenByLod: boolean;
}

export type CrowdCombatEvent =
  | { kind: 'punch'; ped: SidewalkPed; step: number }
  | { kind: 'shoot'; ped: SidewalkPed; fromX: number; fromZ: number; dirX: number; dirZ: number }
  | { kind: 'struckByCar'; ped: SidewalkPed; carIndex: number; speed: number; ko: boolean }
  | { kind: 'weaponDrop'; ped: SidewalkPed; x: number; z: number; weapon: string; cash: number };

export interface CrowdPlayerTarget {
  x: number;
  z: number;
  inCar: boolean;
  alive: boolean;
  /** v6.6.1: the player on foot is solid to the crowd (default true: on foot and alive). */
  solid?: boolean;
}

function wrapAngleRad(a: number): number {
  let r = (a + Math.PI) % (Math.PI * 2);
  if (r < 0) r += Math.PI * 2;
  return r - Math.PI;
}

function pedTrait(p: SidewalkPed, prime: number): number {
  const v = p.pace * prime;
  return v - Math.floor(v);
}

export function rollPedTemper(rand: () => number, odds: PedTemperOdds = DEFAULT_CROWD_PROFILE.temper): PedTemper {
  const r = rand();
  return r < odds.armedBelow ? 'armed' : r < odds.fighterBelow ? 'fighter' : 'calm';
}

/** What one step of the crowd is about, held while its people take their turns. */
class CrowdStep {
  dt = 0.5;
  simTime = 0.5;
  rain = 0.5;
  target!: CrowdPlayerTarget;
  vehicles: readonly CrossingVehicleView[] = [];
  collision: CollisionWorld | undefined = undefined;
  events: CrowdCombatEvent[] = [];
}

/** How far apart `spread` puts people, m. */
const SPREAD_APART = 3.2;

export class SidewalkCrowdSim {
  readonly pedestrians: SidewalkPed[] = [];
  readonly network: SidewalkNetwork;
  readonly mood: CityMood;
  readonly profile: CrowdProfile;
  private rngState: number;
  private spawnCooldown = 0;
  private readonly externalRng: (() => number) | null;
  private readonly sepGrid = new SpatialHash2D<SidewalkPed>(PED_SEPARATION_RADIUS);
  private readonly sepScratch: SidewalkPed[] = [];
  private readonly sepOut = { x: 0.5, z: 0.5 };
  private readonly now = new CrowdStep();
  private readonly goal = { x: 0.5, z: 0.5 };
  private readonly kerbSpot = { x: 0.5, z: 0.5 };
  private readonly pushed: ResolveResult = { x: 0.5, z: 0.5, hit: false, normalX: 0.5, normalZ: 0.5, penetration: 0.5, hitId: null, hitTag: null };
  private readonly roll = () => this.rand();
  /** This step's vehicles going fast enough to knock someone down or make them jump (3 m/s): place, and which one. */
  private fastX = new Float64Array(0);
  private fastZ = new Float64Array(0);
  private fastId = new Int32Array(0);
  private fastCount = 0;
  /** This step's vehicles with a body to be pushed out of: place, how near someone must be to touch it, and which one. */
  private solidX = new Float64Array(0);
  private solidZ = new Float64Array(0);
  private solidReach = new Float64Array(0);
  private solidId = new Int32Array(0);
  private solidCount = 0;
  /** Pedestrian-pedestrian separation (personal space). Disable for scripted crowd tableaux. */
  separationEnabled = true;

  constructor(
    private readonly graph: RoadGraph,
    count: number,
    opts: {
      seed?: number;
      inset?: number;
      blocked?: (x: number, z: number) => boolean;
      districtLookup?: (x: number, z: number) => CrowdDistrictKind;
      /** District densities, temper odds & loot (defaults to the neutral `DEFAULT_CROWD_PROFILE`). */
      profile?: CrowdProfile;
      /** Keep the first people 3 m apart and off the walk's middle line. */
      spread?: boolean;
      /** Injectable RNG (e.g. `() => seeded.next()`); defaults to the internal LCG seeded by `seed`. */
      rng?: () => number;
    } = {},
  ) {
    this.externalRng = opts.rng ?? null;
    this.rngState = ((opts.seed ?? 1337) >>> 0) || 1337;
    this.network = buildSidewalkNetwork(graph, { inset: opts.inset ?? 1.5, blocked: opts.blocked });
    this.profile = opts.profile ?? DEFAULT_CROWD_PROFILE;
    this.mood = new CityMood(opts.districtLookup, 17, 0, this.profile);

    const n = Math.max(1, count);
    for (let i = 0; i < n; i++) {
      let at = this.somewhere();
      let { x, z } = at;
      if (opts.spread && at.wk) {
        // Not where somebody stands already, and not all on the walk's middle line.
        for (let tries = 0; tries < 8 && this.pedestrians.some((o) => Math.hypot(o.x - at.x, o.z - at.z) < SPREAD_APART); tries++) at = this.somewhere();
        const { xs, zs } = at.wk!, a = Math.max(0, at.ptIdx - 1), b = Math.min(xs.length - 1, at.ptIdx + 1), tx = xs[b] - xs[a], tz = zs[b] - zs[a];
        const aside = ((this.rand() - 0.5) * 0.85) / (Math.hypot(tx, tz) || 1);
        x = at.x - tz * aside;
        z = at.z + tx * aside;
      }
      const { wIdx, ptIdx } = at;
      const dir: 1 | -1 = this.rand() < 0.5 ? 1 : -1;
      const pace = 0.45 + this.rand() * 0.28;
      this.pedestrians.push({
        id: i,
        x,
        z,
        vx: 0,
        vz: 0,
        yaw: this.rand() * Math.PI * 2,
        speed: 0,
        baseSpeed: WALK_SPEED * pace,
        pace,
        mode: 'walk',
        temper: rollPedTemper(this.roll, this.profile.temper),
        hp: PED_HP,
        timer: 0,
        stagger: 0,
        ko: false,
        injured: false,
        burning: 0,
        cower: 0,
        cough: 0,
        provoked: false,
        attackCooldown: 0,
        punchStep: 0,
        fleeX: 0,
        fleeZ: 1,
        walk: { walk: wIdx, i: ptIdx, dir, cross: -1, from: 0, leg: 0 },
        kerb: false,
        kerbWait: 0,
        kerbGo: -1,
        crossing: false,
        pauseTimer: 0,
        dodge: 0,
        citizenId: -1,
        gangId: null,
        sceneLocked: false,
        suspect: false,
        droppedLoot: false,
        edge: graph.edges[0],
        t: 0.5,
        side: 1,
        phase: i * 0.7,
        shirtHex: 0x4f7cc9,
        pantsHex: 0x2e3a5c,
        skinHex: 0xe0ac84,
        hairHex: 0x281c16,
        hiddenByLod: false,
      });
    }
  }

  /** v6.6.2: walkers in the world (of `pedestrians.length`, the pool); see {@link setDensity}. */
  get density(): number {
    let n = 0;
    for (const p of this.pedestrians) if (!p.dormant) n++;
    return n;
  }

  /**
   * v6.6.2: how many of the pool's walkers are in the world (a quality tier's crowd). Walkers spread evenly over the
   * pool are put away (`dormant`: far off the world and `sceneLocked`, so no scene borrows them) or let back, where the
   * off-screen recycling brings them in round the player within a second or two. A walker a scene holds stays.
   */
  setDensity(n: number): void {
    const total = this.pedestrians.length;
    const want = Math.max(0, Math.min(total, Math.round(n)));
    for (let k = 0; k < total; k++) {
      const p = this.pedestrians[k];
      const on = Math.floor(((k + 1) * want) / total) > Math.floor((k * want) / total);
      if (!on && !p.dormant) {
        if (p.sceneLocked) continue;
        p.dormant = true;
        p.sceneLocked = true;
        p.mode = 'walk';
        p.gangId = null;
        p.x = p.z = 1e6;
        p.vx = p.vz = p.speed = 0;
      } else if (on && p.dormant) {
        // Still far off the world: the recycling (> 82 m, out of view) places it.
        p.dormant = false;
        p.sceneLocked = false;
      }
    }
  }

  private rand(): number {
    if (this.externalRng) return this.externalRng();
    this.rngState = (Math.imul(this.rngState, 1664525) + 1013904223) >>> 0;
    return this.rngState / 4294967296;
  }

  /** Any point of any walk. */
  private somewhere() {
    const { walks } = this.network;
    const wIdx = walks.length > 0 ? Math.floor(this.rand() * walks.length) : 0, wk = walks[wIdx] as (typeof walks)[number] | undefined;
    const ptIdx = wk ? Math.floor(this.rand() * wk.xs.length) : 0;
    return { wk, wIdx, ptIdx, x: wk ? wk.xs[ptIdx] : 0, z: wk ? wk.zs[ptIdx] : 0 };
  }

  /** Seed initial clusters of 2–4 walkers around `(cx, cz)` at `[16, 62] m`. */
  seedAround(cx: number, cz: number, onRespawn?: (ped: SidewalkPed) => void): void {
    for (const _ of this.seedAroundSteps(cx, cz, onRespawn)) {
      // run synchronously
    }
  }

  /** Step-by-step version of {@link seedAround}, yielding after each cluster. */
  *seedAroundSteps(cx: number, cz: number, onRespawn?: (ped: SidewalkPed) => void): Generator<string, void> {
    let idx = 0;
    while (idx < this.pedestrians.length) {
      const clusterSize = Math.min(this.pedestrians.length - idx, 2 + Math.floor(this.rand() * 3));
      this.spawnCluster(idx, clusterSize, cx, cz, 14, 64, null, onRespawn);
      idx += clusterSize;
      yield 'people';
    }
  }

  private spawnCluster(
    startIdx: number,
    clusterSize: number,
    cx: number,
    cz: number,
    minR: number,
    maxR: number,
    view: CullBounds | null,
    onRespawn?: (ped: SidewalkPed) => void,
  ): boolean {
    const walks = this.network.walks;
    if (walks.length === 0) return false;
    const minR2 = minR * minR;
    const maxR2 = maxR * maxR;

    for (let attempt = 0; attempt < 28; attempt++) {
      const wIdx = Math.floor(this.rand() * walks.length);
      const wk = walks[wIdx];
      const ptIdx = Math.floor(this.rand() * wk.xs.length);
      const wx = wk.xs[ptIdx];
      const wz = wk.zs[ptIdx];
      const dx = wx - cx;
      const dz = wz - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < minR2 || d2 > maxR2) continue;
      if (
        view &&
        wx >= view.minX - 4 &&
        wx <= view.maxX + 4 &&
        wz >= view.minZ - 4 &&
        wz <= view.maxZ + 4
      ) {
        continue;
      }
      if (this.rand() > this.mood.weightAt(wx, wz)) continue;

      // 75% `TOWARD_PLAYER_SHARE`: orient cluster along the sidewalk toward the player!
      const towardYaw = Math.atan2(cx - wx, cz - wz);
      for (let k = 0; k < clusterSize; k++) {
        const p = this.pedestrians[startIdx + k];
        const jx = (k - (clusterSize - 1) * 0.5) * 0.82;
        const jz = ((k & 1) - 0.5) * 0.55;
        p.x = wx + jx;
        p.z = wz + jz;
        p.vx = 0;
        p.vz = 0;
        p.speed = 0;
        p.pace = 0.45 + this.rand() * 0.28;
        p.baseSpeed = WALK_SPEED * p.pace;
        p.mode = 'walk';
        p.temper = rollPedTemper(this.roll, this.profile.temper);
        p.hp = PED_HP;
        p.timer = 0;
        p.stagger = 0;
        p.ko = false;
        p.injured = false;
        p.burning = 0;
        p.cower = 0;
        p.cough = 0;
        p.provoked = false;
        p.attackCooldown = 0;
        p.kerb = false;
        p.kerbWait = 0;
        p.kerbGo = -1;
        p.crossing = false;
        p.pauseTimer = 0;
        p.gangId = null;
        p.suspect = false;
        p.droppedLoot = false;
        p.walk.walk = wIdx;
        p.walk.i = ptIdx;
        p.walk.cross = -1;
        p.walk.from = 0;
        p.walk.leg = 0;
        if (this.rand() < 0.75) {
          faceWalkAlong(this.network, p.walk, towardYaw);
        } else {
          p.walk.dir = this.rand() < 0.5 ? 1 : -1;
        }
        const i1 = Math.max(0, Math.min(wk.xs.length - 1, ptIdx + p.walk.dir));
        p.yaw = Math.atan2(wk.xs[i1] - wx, wk.zs[i1] - wz);
        onRespawn?.(p);
      }
      return true;
    }
    return false;
  }

  /** Damage a pedestrian (`PED_HP = 100`), applying `0.3 s` stagger, `2.5 s` knockdown, or `8 s` KO! */
  hurtPed(
    p: SidewalkPed,
    damage: number,
    fromX: number,
    fromZ: number,
    knockPush = 0,
    eventsOut?: CrowdCombatEvent[],
  ): PedHurtResult {
    if (p.mode === 'down' || damage <= 0) return 'none';
    p.hp = Math.max(0, p.hp - damage);
    p.cower = 0;
    p.pauseTimer = 0;
    if (p.hp <= 0) {
      this.knockDown(p, fromX, fromZ, Math.max(3.2, knockPush), PED_KO_SECONDS);
      p.ko = true;
      p.injured = true;
      p.provoked = false;
      p.stagger = 0;
      if (!p.droppedLoot && (p.temper === 'armed' || p.gangId !== null)) {
        p.droppedLoot = true;
        eventsOut?.push({
          kind: 'weaponDrop',
          ped: p,
          x: p.x,
          z: p.z,
          weapon: p.gangId ? this.profile.loot.gangWeapon : this.profile.loot.armedWeapon,
          cash: this.profile.loot.cashMin + Math.floor(this.rand() * this.profile.loot.cashSpread),
        });
      }
      return 'ko';
    }
    if (knockPush > 0) {
      this.knockDown(p, fromX, fromZ, knockPush, PED_KNOCKDOWN_SECONDS);
      p.stagger = 0;
      return 'down';
    }
    p.stagger = PED_STAGGER_SECONDS;
    p.attackCooldown += PED_STAGGER_SECONDS;
    const dx = p.x - fromX;
    const dz = p.z - fromZ;
    const d = hypot2(dx, dz) || 1;
    p.vx = (dx / d) * 1.8;
    p.vz = (dz / d) * 1.8;
    return 'hit';
  }

  /** Provoke a pedestrian (calm ones flee, `fighter`s punch-chase, `armed` ones draw and shoot — per their temper). */
  provoke(p: SidewalkPed, fromX: number, fromZ: number): void {
    if (p.mode === 'down') {
      p.provoked = true;
      return;
    }
    p.cower = 0;
    p.pauseTimer = 0;
    p.kerb = false;
    p.crossing = false;
    if (p.temper === 'fighter') {
      p.mode = 'fight';
      p.timer = HOSTILE_SECONDS;
    } else if (p.temper === 'armed') {
      p.mode = 'shoot';
      p.timer = HOSTILE_SECONDS;
      p.attackCooldown = Math.max(p.attackCooldown, 0.55);
    } else {
      this.scare(p, fromX, fromZ, 4.5);
    }
  }

  knockDown(p: SidewalkPed, fromX: number, fromZ: number, push = 3.0, seconds = PED_KNOCKDOWN_SECONDS): void {
    const dx = p.x - fromX;
    const dz = p.z - fromZ;
    const d = hypot2(dx, dz) || 1;
    if (p.mode !== 'down') p.yaw = Math.atan2(-dx, -dz);
    p.mode = 'down';
    p.timer = seconds;
    p.cower = 0;
    p.kerb = false;
    p.crossing = false;
    p.vx = (dx / d) * push;
    p.vz = (dz / d) * push;
  }

  scare(p: SidewalkPed, fromX: number, fromZ: number, seconds = 4.2): void {
    if (p.mode === 'down' || p.mode === 'fight' || p.mode === 'shoot') return;
    const dx = p.x - fromX;
    const dz = p.z - fromZ;
    const d = hypot2(dx, dz) || 1;
    p.mode = 'flee';
    p.timer = Math.max(p.timer, seconds);
    p.fleeX = dx / d;
    p.fleeZ = dz / d;
    p.kerb = false;
    p.crossing = false;
    p.pauseTimer = 0;
  }

  cowerNear(x: number, z: number, cowerRadius = 11, panicRadius = 30): void {
    const cr2 = cowerRadius * cowerRadius;
    const pr2 = panicRadius * panicRadius;
    for (let i = 0; i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      if (p.mode === 'down' || p.mode === 'fight' || p.mode === 'shoot' || p.burning > 0) continue;
      const dx = p.x - x;
      const dz = p.z - z;
      const d2 = dx * dx + dz * dz;
      if (d2 <= cr2 && p.temper === 'calm') {
        this.scare(p, x, z, 4.8);
        p.cower = Math.max(p.cower, 1.4 + this.rand() * 1.1);
      } else if (d2 <= pr2) {
        if (p.gangId && d2 <= 22 * 22) {
          this.provoke(p, x, z);
        } else {
          this.scare(p, x, z, 4.5);
        }
      }
    }
  }

  triggerPanic(x: number, z: number, radius = 28): void {
    this.cowerNear(x, z, Math.min(11, radius * 0.38), radius);
  }

  setAlightInRadius(x: number, z: number, radius: number, seconds = 4.5): void {
    const r2 = radius * radius;
    for (const p of this.pedestrians) {
      if (p.mode === 'down') continue;
      const dx = p.x - x, dz = p.z - z;
      if (dx * dx + dz * dz <= r2) {
        p.burning = Math.max(p.burning, seconds);
        p.cower = 0;
      }
    }
  }

  applySmokeCheck(inSmoke: (x: number, z: number) => boolean): void {
    for (const p of this.pedestrians) {
      if (p.mode === 'down') continue;
      if (inSmoke(p.x, p.z)) p.cough = Math.max(p.cough, 1.2);
    }
  }

  /** True if any pedestrian is actively crossing at the zebra at the end of directed `edgeId` (so traffic yields!). */
  isEdgeCrossingBusy(directedEdgeId: number): boolean {
    const cid = this.network.crossingAtDirectedEdgeEnd[directedEdgeId] ?? -1;
    if (cid < 0) return false;
    const c = this.network.crossings[cid];
    const half = c.half + 0.4;
    const band = c.band + 0.6;
    for (let i = 0; i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      if (!p.crossing && p.mode !== 'flee') continue;
      const rx = p.x - c.x;
      const rz = p.z - c.z;
      const along = rx * c.ox + rz * c.oz;
      if (along < -band || along > band) continue;
      const lat = Math.abs(rx * c.ax + rz * c.az);
      if (lat < half) return true;
    }
    return false;
  }

  /**
   * Immediately recycle `p` onto the sidewalk point nearest `(x, z)` (e.g. an ambulance carrying a revived
   * patient away), resetting it to a fresh walking pedestrian. Releases any scripted-scene lock.
   */
  recycleFarFrom(p: SidewalkPed, x: number, z: number, onRespawn?: (ped: SidewalkPed) => void): void {
    const walks = this.network.walks;
    let bestW = -1;
    let bestI = 0;
    let bestD2 = Infinity;
    for (let w = 0; w < walks.length; w++) {
      const wk = walks[w];
      for (let i = 0; i < wk.xs.length; i++) {
        const dx = wk.xs[i] - x;
        const dz = wk.zs[i] - z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestD2) {
          bestD2 = d2;
          bestW = w;
          bestI = i;
        }
      }
    }
    if (bestW >= 0) {
      p.x = walks[bestW].xs[bestI];
      p.z = walks[bestW].zs[bestI];
      p.walk.walk = bestW;
      p.walk.i = bestI;
    } else {
      p.x = x;
      p.z = z;
    }
    p.walk.cross = -1;
    p.walk.from = 0;
    p.walk.leg = 0;
    p.walk.dir = this.rand() < 0.5 ? 1 : -1;
    p.vx = p.vz = p.speed = 0;
    p.pace = 0.45 + this.rand() * 0.28;
    p.baseSpeed = WALK_SPEED * p.pace;
    p.mode = 'walk';
    p.temper = rollPedTemper(this.roll, this.profile.temper);
    p.hp = PED_HP;
    p.timer = p.stagger = p.burning = p.cower = p.cough = p.dodge = 0;
    p.ko = p.injured = p.provoked = p.kerb = p.crossing = p.suspect = p.droppedLoot = p.sceneLocked = false;
    p.pauseTimer = 0;
    p.gangId = null;
    onRespawn?.(p);
  }

  update(
    dt: number,
    simTime: number,
    hour: number,
    rain: number,
    target: CrowdPlayerTarget,
    vehicles: readonly CrossingVehicleView[],
    view: CullBounds | null,
    collision?: CollisionWorld,
    onRespawn?: (ped: SidewalkPed) => void,
  ): CrowdCombatEvent[] {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    this.mood.set(hour, rain);
    const events: CrowdCombatEvent[] = [];
    if (this.separationEnabled) this.sepGrid.rebuild(this.pedestrians);

    this.spawnCooldown -= safeDt;
    if (this.spawnCooldown <= 0) {
      this.spawnCooldown = 0.25;
      this.recycle(target, view, onRespawn);
    }

    const now = this.now;
    now.dt = safeDt;
    now.simTime = simTime;
    now.rain = rain;
    now.target = target;
    now.vehicles = vehicles;
    now.collision = collision;
    now.events = events;
    this.lookAtVehicles(vehicles);
    for (let i = 0; i < this.pedestrians.length; i++) this.stepPed(this.pedestrians[i]);

    if (this.separationEnabled) this.resolveOverlaps(target, collision);
    if (this.solidCount > 0) this.keepOutOfVehicles(vehicles);
    return events;
  }

  /** Off-screen clustered recycling (`[20, 62] m` spawn ring, `82 m` despawn, `2–4` cluster size). */
  private recycle(target: CrowdPlayerTarget, view: CullBounds | null, onRespawn?: (ped: SidewalkPed) => void): void {
    const recyclable: number[] = [];
    for (let i = 0; i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      if (p.sceneLocked) continue;
      const d2 = (p.x - target.x) * (p.x - target.x) + (p.z - target.z) * (p.z - target.z);
      if (d2 > 82 * 82) {
        const inView =
          view &&
          p.x >= view.minX - 6 &&
          p.x <= view.maxX + 6 &&
          p.z >= view.minZ - 6 &&
          p.z <= view.maxZ + 6;
        if (!inView) recyclable.push(i);
      }
    }
    if (recyclable.length >= 2) {
      const cSize = Math.min(recyclable.length, 2 + Math.floor(this.rand() * 3));
      // Only contiguous or individual? Spawn at same sidewalk spot for each recycled ped!
      const walks = this.network.walks;
      if (walks.length > 0) {
        for (let attempt = 0; attempt < 24; attempt++) {
          const wIdx = Math.floor(this.rand() * walks.length);
          const wk = walks[wIdx];
          const ptIdx = Math.floor(this.rand() * wk.xs.length);
          const wx = wk.xs[ptIdx];
          const wz = wk.zs[ptIdx];
          const d2 = (wx - target.x) * (wx - target.x) + (wz - target.z) * (wz - target.z);
          if (d2 < 22 * 22 || d2 > 62 * 62) continue;
          if (view && wx >= view.minX - 5 && wx <= view.maxX + 5 && wz >= view.minZ - 5 && wz <= view.maxZ + 5) continue;
          if (this.rand() > this.mood.weightAt(wx, wz)) continue;
          const towardYaw = Math.atan2(target.x - wx, target.z - wz);
          for (let k = 0; k < cSize; k++) {
            const p = this.pedestrians[recyclable[k]];
            p.x = wx + (k - (cSize - 1) * 0.5) * 0.8;
            p.z = wz + ((k & 1) - 0.5) * 0.55;
            p.vx = p.vz = p.speed = 0;
            p.pace = 0.45 + this.rand() * 0.28;
            p.baseSpeed = WALK_SPEED * p.pace;
            p.mode = 'walk';
            p.temper = rollPedTemper(this.roll, this.profile.temper);
            p.hp = PED_HP;
            p.timer = p.stagger = p.burning = p.cower = p.cough = 0;
            p.ko = p.injured = p.provoked = p.kerb = p.crossing = p.suspect = p.droppedLoot = false;
            p.pauseTimer = 0;
            p.dodge = 0;
            p.gangId = null;
            p.walk.walk = wIdx;
            p.walk.i = ptIdx;
            p.walk.cross = -1;
            p.walk.from = 0;
            p.walk.leg = 0;
            if (this.rand() < 0.75) faceWalkAlong(this.network, p.walk, towardYaw);
            else p.walk.dir = this.rand() < 0.5 ? 1 : -1;
            onRespawn?.(p);
          }
          break;
        }
      }
    }
  }

  /** Which of this step's vehicles are quick enough to mind, and which have a body to stay out of. */
  private lookAtVehicles(vehicles: readonly CrossingVehicleView[]): void {
    if (this.fastX.length < vehicles.length) {
      const n = vehicles.length + 32;
      this.fastX = new Float64Array(n);
      this.fastZ = new Float64Array(n);
      this.fastId = new Int32Array(n);
      this.solidX = new Float64Array(n);
      this.solidZ = new Float64Array(n);
      this.solidReach = new Float64Array(n);
      this.solidId = new Int32Array(n);
    }
    let fast = 0;
    let solid = 0;
    for (let i = 0; i < vehicles.length; i++) {
      const v = vehicles[i];
      if (!(v.vx * v.vx + v.vz * v.vz < 9)) {
        this.fastX[fast] = v.x;
        this.fastZ[fast] = v.z;
        this.fastId[fast++] = i;
      }
      if (v.body && v.heading !== undefined) {
        this.solidX[solid] = v.x;
        this.solidZ[solid] = v.z;
        this.solidReach[solid] = v.body.reach + PED_RADIUS;
        this.solidId[solid++] = i;
      }
    }
    this.fastCount = fast;
    this.solidCount = solid;
  }

  /**
   * 6.6.1 (1:1 original `collidePedVehicle`): nobody on their feet stands inside a vehicle's body (parked, moving,
   * a wreck); they're pushed out of its circles. Only vehicles that carry their body (`CrossingVehicleView.body`).
   */
  private keepOutOfVehicles(vehicles: readonly CrossingVehicleView[]): void {
    for (let i = 0; i < this.pedestrians.length; i++) {
      const p = this.pedestrians[i];
      if (p.mode === 'down') continue;
      for (let k = 0; k < this.solidCount; k++) {
        const reach = this.solidReach[k];
        if (Math.abs(p.x - this.solidX[k]) > reach || Math.abs(p.z - this.solidZ[k]) > reach) continue;
        collidePedVehicle(p, vehicles[this.solidId[k]] as { x: number; z: number; heading: number; body: CarBody }, PED_RADIUS);
      }
    }
  }

  private stepPed(p: SidewalkPed): void {
    const { dt: safeDt, target, events } = this.now;
    p.attackCooldown = Math.max(0, p.attackCooldown - safeDt);
    p.dodge = Math.max(0, p.dodge - safeDt);

    if (p.mode !== 'down' && this.fastCount > 0) this.mindCars(p);

    // 2. Down / KO / Injured state (`Fall` -> `Down` -> `GetUp`)
    if (p.mode === 'down') {
      p.burning = Math.max(0, p.burning - safeDt);
      if (p.injured && p.timer < INJURED_HOLD) {
        // Injured peds stay down for a bit so ambulances can rescue them, then eventually recover if far/unclaimed
        if (hypot2(p.x - target.x, p.z - target.z) > 65) p.injured = false;
      }
      const drag = Math.exp(-4.2 * safeDt);
      p.vx *= drag;
      p.vz *= drag;
      this.movePedWithCollision(p, p.vx * safeDt, p.vz * safeDt);
      p.speed = hypot2(p.vx, p.vz);
      p.timer -= safeDt;
      if (p.timer <= 0) {
        if (p.ko) {
          p.ko = false;
          p.injured = false;
          p.hp = KO_RECOVER_HP;
          p.provoked = false;
        }
        p.mode = 'flee';
        p.timer = 3.2;
        const away = Math.atan2(p.x - target.x, p.z - target.z);
        p.fleeX = Math.sin(away);
        p.fleeZ = Math.cos(away);
        if (p.provoked && target.alive) {
          p.provoked = false;
          this.provoke(p, target.x, target.z);
        }
      }
      return;
    }

    // 3. Hit Stagger (`0.3 s` reel)
    if (p.stagger > 0) {
      p.stagger = Math.max(0, p.stagger - safeDt);
      const drag = Math.exp(-8 * safeDt);
      p.vx *= drag;
      p.vz *= drag;
      this.movePedWithCollision(p, p.vx * safeDt, p.vz * safeDt);
      p.speed = hypot2(p.vx, p.vz);
      return;
    }

    // 4. Burning (Molotov fire panic + 24 DPS)
    if (p.burning > 0) {
      p.burning = Math.max(0, p.burning - safeDt);
      p.hp -= 24 * safeDt;
      if (p.hp <= 0) {
        p.hp = 1;
        this.hurtPed(p, 5, p.x - p.vx, p.z - p.vz, 3.0, events);
        return;
      }
      if (p.mode !== 'flee' || this.rand() < safeDt * 3) {
        const a = this.rand() * Math.PI * 2;
        p.mode = 'flee';
        p.fleeX = Math.sin(a);
        p.fleeZ = Math.cos(a);
      }
      p.timer = Math.max(p.timer, 1.2);
      this.steerVelocity(p, p.fleeX * RUN_SPEED, p.fleeZ * RUN_SPEED);
      return;
    }

    // 5. Coughing in Smoke Cloud
    if (p.cough > 0) {
      p.cough = Math.max(0, p.cough - safeDt);
      if (p.mode === 'flee') {
        this.steerVelocity(p, p.fleeX * WALK_SPEED, p.fleeZ * WALK_SPEED);
      } else {
        this.steerVelocity(p, 0, 0);
      }
      return;
    }

    // 6. Hostile Combat Tempers (`fighter` punches, `armed` draws pistol & shoots!)
    if (p.mode === 'fight' || p.mode === 'shoot') {
      p.timer -= safeDt;
      const dx = target.x - p.x;
      const dz = target.z - p.z;
      const d = hypot2(dx, dz);
      if (!target.alive || p.timer <= 0 || d > GIVE_UP_DISTANCE || (p.mode === 'fight' && target.inCar)) {
        this.resumeWalking(p);
        return;
      }
      const ux = dx / (d || 1);
      const uz = dz / (d || 1);
      if (p.mode === 'fight') {
        if (d > PED_PUNCH_REACH) {
          this.steerVelocity(p, ux * FIGHTER_SPEED, uz * FIGHTER_SPEED);
        } else {
          this.steerVelocity(p, 0, 0);
          p.yaw = Math.atan2(ux, uz);
          if (p.attackCooldown <= 0) {
            p.attackCooldown = PUNCH_EVERY;
            const step = p.punchStep % 3;
            p.punchStep++;
            events.push({ kind: 'punch', ped: p, step });
          }
        }
      } else {
        // Armed civilian / gang shooter: maintain 6..12 m firing range, face target, fire!
        if (d > 12) this.steerVelocity(p, ux * WALK_SPEED * 0.9, uz * WALK_SPEED * 0.9);
        else if (d < 6) this.steerVelocity(p, -ux * WALK_SPEED * 0.65, -uz * WALK_SPEED * 0.65);
        else this.steerVelocity(p, 0, 0);
        p.yaw = Math.atan2(ux, uz);
        if (p.attackCooldown <= 0 && d <= PED_SHOOT_RANGE) {
          p.attackCooldown = SHOOT_EVERY;
          events.push({ kind: 'shoot', ped: p, fromX: p.x, fromZ: p.z, dirX: ux, dirZ: uz });
        }
      }
      return;
    }

    // 7. Gunfire Cower (`Cower` crouch hands-over-head before fleeing!) & Flee Sprint
    if (p.mode === 'flee') {
      if (p.cower > 0) {
        p.cower = Math.max(0, p.cower - safeDt);
        this.steerVelocity(p, 0, 0);
        return;
      }
      this.steerVelocity(p, p.fleeX * RUN_SPEED, p.fleeZ * RUN_SPEED);
      p.timer -= safeDt;
      if (p.timer <= 0) this.resumeWalking(p);
      return;
    }

    // If borrowed by a scripted scene in 'walk' mode, the scene controller drives position while sceneLocked
    if (p.sceneLocked) {
      p.speed = hypot2(p.vx, p.vz);
      return;
    }

    this.walkOn(p);
  }

  /** 1. A speeding car's impact, and the leap sideways out of its way (`dodge`). */
  private mindCars(p: SidewalkPed): void {
    const { vehicles, events } = this.now;
    for (let k = 0; k < this.fastCount; k++) {
      if (Math.abs(this.fastX[k] - p.x) > 17 || Math.abs(this.fastZ[k] - p.z) > 17) continue;
      const vi = this.fastId[k];
      const v = vehicles[vi];
      const sp2 = v.vx * v.vx + v.vz * v.vz;
      const sp = Math.sqrt(sp2);
      const fx = v.vx / sp;
      const fz = v.vz / sp;
      const rx = p.x - v.x;
      const rz = p.z - v.z;
      const along = rx * fx + rz * fz;
      const lat = rx * fz - rz * fx;
      const hw = (v.halfWidth ?? 1.0) + 0.36;
      const hl = (v.halfLength ?? 2.2) + 0.36;
      if (sp > 4.2 && (v.body && v.heading !== undefined ? touchesBody(p.x, p.z, v.x, v.z, v.heading, v.body) : Math.abs(along) < hl && Math.abs(lat) < hw)) {
        p.mode = 'down';
        p.cower = 0;
        p.kerb = false;
        p.crossing = false;
        p.yaw = Math.atan2(-v.vx, -v.vz);
        p.vx = v.vx * 0.58;
        p.vz = v.vz * 0.58;
        p.stagger = 0;
        p.hp = Math.max(0, p.hp - sp * 5.2);
        p.timer = p.hp <= 0 ? PED_KO_SECONDS : 3.0;
        if (p.hp <= 0) {
          p.ko = true;
          p.injured = true;
          p.provoked = false;
          if (!p.droppedLoot && (p.temper === 'armed' || p.gangId !== null)) {
            p.droppedLoot = true;
            events.push({
              kind: 'weaponDrop',
              ped: p,
              x: p.x,
              z: p.z,
              weapon: p.gangId ? this.profile.loot.gangWeapon : this.profile.loot.armedWeapon,
              cash: this.profile.loot.cashMin + Math.floor(this.rand() * this.profile.loot.cashSpread),
            });
          }
        }
        events.push({ kind: 'struckByCar', ped: p, carIndex: vi, speed: sp, ko: p.ko });
        break;
      }
      if (sp > 7.0 && p.mode !== 'fight' && p.mode !== 'shoot' && along > 0 && along < 16 && Math.abs(lat) < 3.0) {
        const side = lat >= 0 ? 1 : -1;
        p.cower = 0;
        p.kerb = false;
        p.pauseTimer = 0;
        p.mode = 'flee';
        p.timer = 1.5;
        p.dodge = 1.5;
        p.fleeX = fz * side;
        p.fleeZ = -fx * side;
      }
    }
  }

  /** 8. Sidewalk & Signalized Crosswalk Navigation */
  private walkOn(p: SidewalkPed): void {
    const { dt: safeDt, simTime, rain, vehicles } = this.now;
    const goal = this.goal;
    const over = p.walk.cross >= 0 ? this.network.crossings[p.walk.cross] : null;
    if (over && p.kerb) {
      this.stepAtCrossing(p, over);
      return;
    }

    if (p.pauseTimer > 0) {
      p.pauseTimer = Math.max(0, p.pauseTimer - safeDt);
      this.steerVelocity(p, 0, 0);
      return;
    }

    let activePace = rainPace(p.pace, rain);
    if (p.crossing) activePace = Math.max(activePace * 1.2, CROSS_PACE);

    if (over && p.crossing) {
      const crossQ = (pedTrait(p, 3301.7) - 0.5) * (over.band - 0.35) * 2;
      if (hasRefuge(over) && p.walk.leg === 0) crossingPoint(over, p.walk.from, crossQ, true, goal);
      else crossingPoint(over, -p.walk.from, crossQ, false, goal);
    } else {
      const wk = this.network.walks[p.walk.walk];
      if (!wk) {
        this.steerVelocity(p, 0, 0);
        return;
      }
      goal.x = wk.xs[p.walk.i];
      goal.z = wk.zs[p.walk.i];
    }

    const dx = goal.x - p.x;
    const dz = goal.z - p.z;
    const dist = hypot2(dx, dz);
    if (dist < 0.85) {
      if (over && p.crossing) {
        p.crossing = false;
        if (hasRefuge(over) && p.walk.leg === 0) {
          p.walk.leg = 1;
          const left = walkSignalSecondsLeft(this.graph, over, simTime);
          if ((left < 0 || left > MEDIAN_ON) && crossingClear(over, vehicles, -p.walk.from, GREEN_GAP_SECONDS)) {
            p.crossing = true;
          } else {
            p.kerb = true;
            p.kerbWait = 0;
            p.kerbGo = -1;
          }
        } else {
          p.walk.cross = -1;
        }
        return;
      }
      p.crossing = false;
      const wk = this.network.walks[p.walk.walk];
      const nextIdx = p.walk.i + p.walk.dir;
      if (wk && nextIdx >= 0 && nextIdx < wk.xs.length) {
        p.walk.i = nextIdx;
      } else if (chooseWalkAtEnd(this.network, p.walk, this.roll) >= 0) {
        p.kerb = true;
        p.kerbWait = 0;
        p.kerbGo = -1;
      }
      return;
    }

    if (!p.crossing && dist > 3.0 && this.rand() < safeDt * PAUSE_RATE) {
      p.pauseTimer = 2.0 + this.rand() * 5.0;
      return;
    }

    const spd = WALK_SPEED * activePace;
    this.steerVelocity(p, (dx / dist) * spd, (dz / dist) * spd);
  }

  private stepAtCrossing(p: SidewalkPed, c: Crossing): void {
    const { dt, simTime, vehicles } = this.now;
    const onMedian = p.walk.leg === 1;
    const crossQ = (pedTrait(p, 3301.7) - 0.5) * (c.band - 0.35) * 2;
    const kerbPt = crossingPoint(c, p.walk.from, crossQ, onMedian, this.kerbSpot);
    const dx = kerbPt.x - p.x;
    const dz = kerbPt.z - p.z;
    const d = hypot2(dx, dz);
    // v6.6.1: walk up slowing down, stand once there and stay standing (facing over) until pushed well off the spot.
    // Those waiting together keep apart by the body push alone (resolveOverlaps), which moves nobody's velocity or
    // heading: no stepping back and forth, no turning to and fro while the queue waits.
    if (p.kerbSettled) {
      // Stay put while at the spot or queued behind someone; walk up again once the queue in front has gone.
      if (d > KERB_UNSETTLE || (d > KERB_HOLD && !this.queuedNear(p, 0.35))) p.kerbSettled = false;
    } else if (d <= KERB_SETTLE || (d <= KERB_QUEUE && this.queuedNear(p, 0.12))) p.kerbSettled = true;
    if (!p.kerbSettled) {
      const spd = WALK_SPEED * p.pace * Math.min(1, Math.max(0.35, d / KERB_SLOW));
      this.steerVelocity(p, (dx / d) * spd, (dz / d) * spd);
    } else {
      p.kerbSettled = true;
      this.steerVelocity(p, 0, 0, false);
      const wantYaw = Math.atan2(-c.ax * p.walk.from, -c.az * p.walk.from);
      const turn = wrapAngleRad(wantYaw - p.yaw);
      p.yaw = wrapAngleRad(p.yaw + Math.max(-dt * 5, Math.min(dt * 5, turn)));
    }
    p.kerbWait += dt;
    if (d > 1.25) return;

    const half = hasRefuge(c) ? (onMedian ? -p.walk.from : p.walk.from) : 0;
    const left = walkSignalSecondsLeft(this.graph, c, simTime);
    let go = false;
    if (left >= 0) {
      go = left > GREEN_TO_START && crossingClear(c, vehicles, half, GREEN_GAP_SECONDS);
      const bold = pedTrait(p, 9137.31) > BOLD_THRESHOLD;
      const pat = 6 + pedTrait(p, 5521.93) * 18;
      if (!go && left === 0 && bold && p.kerbWait > pat) {
        go = crossingClear(c, vehicles, half, GAP_SECONDS);
      }
    } else {
      go = crossingClear(c, vehicles, half, GAP_SECONDS);
    }

    if (!go) {
      p.kerbGo = -1;
      const pat = 6 + pedTrait(p, 5521.93) * 18;
      if (!onMedian && p.kerbWait > pat * 2 + 25) {
        p.kerb = false;
        p.walk.cross = -1;
        nearestWalkPlace(this.network, p.x, p.z, 40, () => 0.5, p.walk);
      }
      return;
    }

    if (p.kerbGo < 0) p.kerbGo = 0.3 + pedTrait(p, 7919.17) * 1.1;
    p.kerbGo -= dt;
    if (p.kerbGo > 0) return;
    p.kerb = false;
    p.kerbSettled = false;
    p.crossing = true;
  }

  resumeWalking(p: SidewalkPed): void {
    p.mode = 'walk';
    p.cower = 0;
    p.kerb = false;
    p.crossing = false;
    p.pauseTimer = 0;
    p.walk.cross = -1;
    if (nearestWalkPlace(this.network, p.x, p.z, 180, () => 0.5, p.walk)) {
      faceWalkAlong(this.network, p.walk, p.yaw);
    }
  }

  private steerVelocity(p: SidewalkPed, wantVx: number, wantVz: number, personalSpace = true): void {
    const dt = this.now.dt;
    const maxAccel = 11.0;
    if (this.separationEnabled && personalSpace && !p.ko) {
      const sep = this.personalSpace(p, wantVx, wantVz);
      wantVx += sep.x;
      wantVz += sep.z;
    }
    const dvx = wantVx - p.vx;
    const dvz = wantVz - p.vz;
    const dvl = hypot2(dvx, dvz);
    if (dvl > 1e-4) {
      const step = Math.min(dvl, maxAccel * dt);
      p.vx += (dvx / dvl) * step;
      p.vz += (dvz / dvl) * step;
    }
    this.movePedWithCollision(p, p.vx * dt, p.vz * dt);
    p.speed = hypot2(p.vx, p.vz);
    if (p.speed > 0.16) {
      const wantYaw = Math.atan2(p.vx, p.vz);
      const diff = wrapAngleRad(wantYaw - p.yaw);
      const maxTurn = 6.5 * dt;
      p.yaw = wrapAngleRad(p.yaw + Math.max(-maxTurn, Math.min(maxTurn, diff * Math.min(1, dt * 10))));
    }
  }

  /** v6.6.1: someone already standing waiting at the kerb right next to them (they stop behind, not push in). */
  private queuedNear(p: SidewalkPed, slack: number): boolean {
    const near = this.sepScratch;
    const n = this.sepGrid.gather(p.x, p.z, PED_BODY_GAP + slack, near, p);
    for (let k = 0; k < n; k++) if (near[k].kerb && near[k].kerbSettled) return true;
    return false;
  }

  /**
   * v6.6.1: the push away from everyone within PED_SEPARATION_RADIUS (summed, not averaged: a crowd pushes harder
   * than one), capped at PED_SEPARATION_MAX, plus a sidestep to their own right from anyone ahead in the way they
   * want to go (two walking at each other pass, instead of stopping nose to nose).
   */
  private personalSpace(p: SidewalkPed, wantVx: number, wantVz: number): { x: number; z: number } {
    const out = this.sepOut;
    out.x = out.z = 0;
    const near = this.sepScratch;
    const n = this.sepGrid.gather(p.x, p.z, PED_SEPARATION_RADIUS, near, p);
    if (n === 0) return out;
    const want = hypot2(wantVx, wantVz);
    const fx = want > 0.3 ? wantVx / want : 0;
    const fz = want > 0.3 ? wantVz / want : 0;
    for (let k = 0; k < n; k++) {
      const q = near[k];
      const dx = p.x - q.x;
      const dz = p.z - q.z;
      const d = hypot2(dx, dz);
      if (d < 1e-4 || d >= PED_SEPARATION_RADIUS) continue;
      const w = 1 - d / PED_SEPARATION_RADIUS;
      out.x += (dx / d) * w;
      out.z += (dz / d) * w;
      // Ahead of them (within ±60°): step to their own right of the way they're going.
      const ahead = -(dx * fx + dz * fz) / d;
      if (ahead > 0.5) {
        out.x += fz * w * PED_SIDESTEP * ahead;
        out.z -= fx * w * PED_SIDESTEP * ahead;
      }
    }
    out.x *= PED_SEPARATION_STRENGTH;
    out.z *= PED_SEPARATION_STRENGTH;
    const m = hypot2(out.x, out.z);
    if (m > PED_SEPARATION_MAX) {
      out.x *= PED_SEPARATION_MAX / m;
      out.z *= PED_SEPARATION_MAX / m;
    }
    return out;
  }

  /**
   * v6.6.1: nobody stands inside anybody: every pair closer than PED_BODY_GAP is pushed apart (half each; someone
   * lying down or held by a scene stays put and the other takes it all), and everyone out of the player on foot
   * (PED_PLAYER_GAP; the player isn't moved). Positions only: velocities and headings are left alone, so a queue
   * at the kerb stands still instead of shuffling. One pass over the spatial hash (O(n)), run after every step.
   */
  private resolveOverlaps(target: CrowdPlayerTarget, collision?: CollisionWorld): void {
    const peds = this.pedestrians;
    this.sepGrid.rebuild(peds);
    const near = this.sepScratch;
    const solidPlayer = (target.solid ?? true) && target.alive && !target.inCar;
    for (let i = 0; i < peds.length; i++) {
      const p = peds[i];
      const pFixed = p.mode === 'down' || p.sceneLocked;
      let moved = false;
      if (!pFixed && solidPlayer) {
        const dx = p.x - target.x;
        const dz = p.z - target.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < PED_PLAYER_GAP * PED_PLAYER_GAP) {
          const d = Math.sqrt(d2);
          const nx = d > 1e-4 ? dx / d : Math.sin(p.yaw + Math.PI);
          const nz = d > 1e-4 ? dz / d : Math.cos(p.yaw + Math.PI);
          p.x = target.x + nx * PED_PLAYER_GAP;
          p.z = target.z + nz * PED_PLAYER_GAP;
          moved = true;
        }
      }
      const n = this.sepGrid.gather(p.x, p.z, PED_BODY_GAP, near, p);
      for (let k = 0; k < n; k++) {
        const q = near[k];
        // Each pair once (the lower index handles it), unless only this one can move.
        const qFixed = q.mode === 'down' || q.sceneLocked;
        if (pFixed && qFixed) continue;
        if (q.id < p.id && !qFixed && !pFixed) continue;
        let dx = q.x - p.x;
        let dz = q.z - p.z;
        let d = hypot2(dx, dz);
        if (d >= PED_BODY_GAP) continue;
        if (d < 1e-4) {
          // Exactly on top of each other: part them across their headings.
          dx = Math.cos(p.yaw);
          dz = -Math.sin(p.yaw);
          d = 1;
        } else {
          dx /= d;
          dz /= d;
        }
        const over = PED_BODY_GAP - Math.min(d, PED_BODY_GAP);
        const pShare = pFixed ? 0 : qFixed ? 1 : 0.5;
        const qShare = 1 - pShare;
        if (pShare > 0) {
          p.x -= dx * over * pShare;
          p.z -= dz * over * pShare;
          moved = true;
        }
        if (qShare > 0) {
          q.x += dx * over * qShare;
          q.z += dz * over * qShare;
          if (collision) {
            const r = collision.resolveCircle(q.x, q.z, 0.34, undefined, this.pushed);
            q.x = r.x;
            q.z = r.z;
          }
        }
      }
      if (moved && collision) {
        const r = collision.resolveCircle(p.x, p.z, 0.34, undefined, this.pushed);
        p.x = r.x;
        p.z = r.z;
      }
    }
  }

  private movePedWithCollision(p: SidewalkPed, dx: number, dz: number): void {
    const collision = this.now.collision;
    const nx = p.x + dx;
    const nz = p.z + dz;
    if (collision) {
      const res = collision.resolveCircle(nx, nz, 0.34, undefined, this.pushed);
      p.x = res.x;
      p.z = res.z;
      if (res.hit) {
        const vn = p.vx * res.normalX + p.vz * res.normalZ;
        if (vn < 0) {
          p.vx -= res.normalX * vn;
          p.vz -= res.normalZ * vn;
        }
      }
    } else {
      p.x = nx;
      p.z = nz;
    }
  }
}
