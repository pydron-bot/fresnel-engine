/**
 * Curbside stunt-ramp placement (`examples/curbside-city/ramps.ts`) — v6.1.0: 1:1 port of where Original
 * Curbside puts its ramps and kickers (`world/islandExtras.ts`, run on every map, the City included), on the
 * original's own road centrelines (`world/roadGraph.ts`: centripetal Catmull–Rom through each edge's `via`
 * points, sampled every 2 m into Float32 arrays; junction discs; decks as `world/mapFile.ts` reads them).
 *
 * Maps with hills came later, with bridges and tunnels of another kind (`terrain.spans`) and palms down the middle of
 * their boulevards: no ramp goes near the ones or between the others.
 *
 * The rule: six ramps then six kickers on stretches of open, ground-level road straight for 20 m back and 24 m
 * on (within 0.06 rad), with 24 m clear of each junction disc, 35 m from any deck's raised part, 40 m from the
 * spawn and 120 m (ramps) / 70 m (kickers) from each other, either way along the road (seeded,
 * `mulberry32(seed ^ 0x1e7a)`); then the map's own `ramp` / `kicker` props (Northridge's quarry); then one off
 * the end of the longest pier at least 3 m wide and 25 m long (`id: 'pier-ramp'`, drawn as the wooden
 * `pier_ramp` model). The City's 64 m blocks leave no stretch long enough: it has none, as in the original.
 *
 * Pure (no three.js): the same ramps every game. The physics is the engine's (`src/physics/ramps.ts`).
 */
import { type MapPropDef } from '../../src/kits/urban/index';
import { RAMP_SIZES, type Ramp, type RampKind } from '../../src/kits/vehicles/index';

/** What the placement reads of a Curbside map file (`maps/*.json`, the original's format). */
export interface RampMapSource {
  seed: number;
  places: { spawn?: { x: number; z: number } };
  roads: {
    nodes: readonly { id: string; x: number; z: number }[];
    edges: readonly {
      a: string;
      b: string;
      style?: string;
      width: number;
      access?: string;
      via?: readonly (readonly [number, number])[];
      deck?: { height?: number; ramp?: number | readonly number[] };
    }[];
  };
  props?: readonly { kind: string; x: number; z: number; heading?: number }[];
  piers?: readonly { x: number; z: number; rot: number; length: number; width: number }[];
  /** Bridges and tunnels of a map with hills (`terrain.ts`): it has no `deck`s. */
  terrain?: { spans?: readonly { from: readonly [number, number]; to: readonly [number, number]; width: number }[] };
}

/** Six ramps and six kickers, this far apart at least (m). */
const RAMPS = 6;
const KICKERS = 6;
const RAMP_SPACING = 120;
const KICKER_SPACING = 70;
/** A stretch of road straight enough for a ramp: its heading this far back and on within this of the ramp's, m, rad. */
const STRAIGHT_BACK = 20;
const STRAIGHT_ON = 24;
const STRAIGHT_SLACK = 0.06;
/** A ramp's clear run before and after (no junction), m. */
const RAMP_CLEAR = 24;
/** Ramps and kickers this far from a deck's raised part at least, m. */
const RAMP_DECK_CLEAR = 35;
/** Centreline sample spacing (`roadGraph.ts` `STEP`), m. */
const STEP = 2;
/** `mapFile.ts`: deck height range, default ramp length per m of height, steepest ramp (1 in N). */
const DECK_MIN_HEIGHT = 1;
const DECK_MAX_HEIGHT = 12;
const DECK_RAMP_PER_M = 7;
const DECK_STEEPEST = 4;

interface Pt {
  x: number;
  z: number;
}
interface Pose extends Pt {
  tx: number;
  tz: number;
}
interface Deck {
  height: number;
  rampA: number;
  rampB: number;
}
interface Edge {
  a: number;
  b: number;
  kind: string;
  width: number;
  access: string;
  deck: Deck | null;
  xs: Float32Array;
  zs: Float32Array;
  cum: Float32Array;
  length: number;
}

/** The original's small seeded PRNG (`world/random.ts`). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hyp = (x: number, z: number) => Math.sqrt(x * x + z * z);

function catmullRom(p0: Pt, p1: Pt, p2: Pt, p3: Pt, t: number): Pt {
  // Centripetal parameterisation (alpha 0.5): no cusps or loops between close points.
  const d = (a: Pt, b: Pt) => Math.max(1e-4, Math.sqrt(hyp(b.x - a.x, b.z - a.z)));
  const t0 = 0;
  const t1 = t0 + d(p0, p1);
  const t2 = t1 + d(p1, p2);
  const t3 = t2 + d(p2, p3);
  const u = t1 + (t2 - t1) * t;
  const lerp = (a: Pt, b: Pt, ta: number, tb: number) => {
    const w = (u - ta) / (tb - ta);
    return { x: a.x + (b.x - a.x) * w, z: a.z + (b.z - a.z) * w };
  };
  const a1 = lerp(p0, p1, t0, t1);
  const a2 = lerp(p1, p2, t1, t2);
  const a3 = lerp(p2, p3, t2, t3);
  const b1 = lerp(a1, a2, t0, t2);
  const b2 = lerp(a2, a3, t1, t3);
  return lerp(b1, b2, t1, t2);
}

/** A centripetal Catmull–Rom curve through `pts` (ends extended straight) about every `step` m: [x0, z0, x1, z1, …]. */
export function sampleCurve(pts: readonly Pt[], step: number): number[] {
  const out: number[] = [pts[0].x, pts[0].z];
  if (pts.length === 2) {
    const l = hyp(pts[1].x - pts[0].x, pts[1].z - pts[0].z);
    const n = Math.max(1, Math.ceil(l / step));
    for (let i = 1; i <= n; i++) out.push(pts[0].x + ((pts[1].x - pts[0].x) * i) / n, pts[0].z + ((pts[1].z - pts[0].z) * i) / n);
    return out;
  }
  const ext = (a: Pt, b: Pt) => ({ x: 2 * a.x - b.x, z: 2 * a.z - b.z });
  const P = [ext(pts[0], pts[1]), ...pts, ext(pts[pts.length - 1], pts[pts.length - 2])];
  for (let i = 1; i < P.length - 2; i++) {
    const p0 = P[i - 1], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2];
    const l = hyp(p2.x - p1.x, p2.z - p1.z);
    const n = Math.max(1, Math.ceil(l / step));
    for (let k = 1; k <= n; k++) {
      const p = catmullRom(p0, p1, p2, p3, k / n);
      out.push(p.x, p.z);
    }
  }
  return out;
}

/** A deck as `mapFile.ts` reads it (null: left on the ground). */
function readDeck(v: RampMapSource['roads']['edges'][number]['deck']): [number, number, number] | null {
  if (!v || typeof v.height !== 'number' || !Number.isFinite(v.height)) return null;
  const h = v.height;
  if (h < DECK_MIN_HEIGHT || h > DECK_MAX_HEIGHT) return null;
  const r = v.ramp;
  const ramp: [number, number] | null =
    r === undefined ? [h * DECK_RAMP_PER_M, h * DECK_RAMP_PER_M] : typeof r === 'number' ? [r, r] : Array.isArray(r) && r.length === 2 ? [r[0], r[1]] : null;
  if (!ramp || Math.min(ramp[0], ramp[1]) < h * DECK_STEEPEST) return null;
  return [h, ramp[0], ramp[1]];
}

/** The original's road graph, as much of it as ramp placement reads. */
export class Centrelines {
  readonly radius: number[];
  readonly edges: Edge[] = [];
  readonly raised: number[] = [];

  constructor(map: RampMapSource) {
    const nodeIndex = new Map(map.roads.nodes.map((n, i) => [n.id, i]));
    const nodes = map.roads.nodes;
    const at = (id: string) => nodes[nodeIndex.get(id)!];
    // A deck's ramps must fit between its junctions' discs (`mapFile.ts`, from the straight-line length).
    const disc = new Map<string, number>();
    const degree = new Map<string, number>();
    for (const e of map.roads.edges) {
      for (const n of [e.a, e.b]) {
        degree.set(n, (degree.get(n) ?? 0) + 1);
        disc.set(n, Math.max(disc.get(n) ?? 0, e.width / 2));
      }
    }
    const fileRadius = (n: string) => ((degree.get(n) ?? 0) > 1 ? (disc.get(n) ?? 0) + 2 : 0);
    const nodeEdges: number[][] = nodes.map(() => []);
    for (const e of map.roads.edges) {
      const A = at(e.a);
      const B = at(e.b);
      let deck: Deck | null = null;
      const d = readDeck(e.deck);
      if (d) {
        const pts: [number, number][] = [[A.x, A.z], ...(e.via ?? []).map(([x, z]) => [x, z] as [number, number]), [B.x, B.z]];
        let len = 0;
        for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
        if (d[1] + d[2] <= len - fileRadius(e.a) - fileRadius(e.b) && d[0] > 0) deck = { height: d[0], rampA: d[1], rampB: d[2] };
      }
      const ctrl: Pt[] = [{ x: A.x, z: A.z }, ...(e.via ?? []).map(([x, z]) => ({ x, z })), { x: B.x, z: B.z }];
      const pts = sampleCurve(ctrl, STEP);
      const n = pts.length / 2;
      const xs = new Float32Array(n);
      const zs = new Float32Array(n);
      const cum = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        xs[i] = pts[i * 2];
        zs[i] = pts[i * 2 + 1];
        if (i > 0) cum[i] = cum[i - 1] + hyp(xs[i] - xs[i - 1], zs[i] - zs[i - 1]);
      }
      const id = this.edges.length;
      const ia = nodeIndex.get(e.a)!;
      const ib = nodeIndex.get(e.b)!;
      this.edges.push({ a: ia, b: ib, kind: e.style ?? 'street', width: e.width, access: e.access === 'closed' || e.access === 'pedestrian' ? e.access : 'open', deck, xs, zs, cum, length: cum[n - 1] });
      nodeEdges[ia].push(id);
      if (ib !== ia) nodeEdges[ib].push(id);
      if (deck) this.raised.push(id);
    }
    // A dead end needs no disc; a junction is as wide as its widest road plus room to turn.
    this.radius = nodeEdges.map((ids) => {
      let r = 0;
      for (const id of ids) r = Math.max(r, this.edges[id].width / 2);
      return ids.length > 1 ? r + 2 : 0;
    });
  }

  /** Point and tangent on the centreline `s` m along edge a→b (clamped). */
  centre(edge: number, s: number, out: Pose): Pose {
    const E = this.edges[edge];
    const cum = E.cum;
    const n = cum.length;
    if (s <= 0) return segPose(E, 0, 0, out);
    if (s >= E.length) return segPose(E, n - 2, 1, out);
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= s) lo = mid;
      else hi = mid;
    }
    const segLen = cum[hi] - cum[lo] || 1;
    return segPose(E, lo, (s - cum[lo]) / segLen, out);
  }

  /** The road's height `s` m along a deck edge (eased up its ramps), 0 on the ground. */
  heightAt(edge: number, s: number): number {
    const E = this.edges[edge];
    const D = E.deck;
    if (!D) return 0;
    const up = (s - this.radius[E.a]) / D.rampA;
    const down = (E.length - this.radius[E.b] - s) / D.rampB;
    const k = up < down ? up : down;
    if (k <= 0) return 0;
    if (k >= 1) return D.height;
    return D.height * k * k * (3 - 2 * k);
  }

  /** Is (x, z) under (or on) a deck's raised part, within `pad` m of its sides? */
  underDeck(x: number, z: number, pad = 0, minHeight = 0.5): boolean {
    for (const e of this.raised) {
      const E = this.edges[e];
      const reach = E.width / 2 + pad;
      for (let i = 0; i < E.xs.length - 1; i++) {
        const ax = E.xs[i], az = E.zs[i];
        const dx = E.xs[i + 1] - ax, dz = E.zs[i + 1] - az;
        const l2 = dx * dx + dz * dz || 1;
        let t = ((x - ax) * dx + (z - az) * dz) / l2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const px = ax + dx * t - x, pz = az + dz * t - z;
        if (px * px + pz * pz > reach * reach) continue;
        if (this.heightAt(e, E.cum[i] + t * Math.sqrt(l2)) >= minHeight) return true;
      }
    }
    return false;
  }
}

function segPose(E: Edge, i: number, t: number, out: Pose): Pose {
  const ax = E.xs[i], az = E.zs[i];
  const dx = E.xs[i + 1] - ax, dz = E.zs[i + 1] - az;
  const l = hyp(dx, dz) || 1;
  out.x = ax + dx * t;
  out.z = az + dz * t;
  out.tx = dx / l;
  out.tz = dz / l;
  return out;
}

function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

function shuffle<T>(a: T[], rand: () => number): void {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
}

/** Is (x, z) on one of the map's bridges, in one of its tunnels, or within `pad` m of either? */
export function nearSpan(map: Pick<RampMapSource, 'terrain'>, x: number, z: number, pad: number): boolean {
  return (map.terrain?.spans ?? []).some(({ from: [ax, az], to: [bx, bz], width }) => {
    const dx = bx - ax, dz = bz - az, l = hyp(dx, dz) || 1;
    const along = ((x - ax) * dx + (z - az) * dz) / l, side = Math.abs((x - ax) * dz - (z - az) * dx) / l;
    return hyp(Math.max(0, -along, along - l), Math.max(0, side - width / 2)) < pad;
  });
}

/** Every ramp and kicker on a Curbside map, as the original places them (see the module docs). */
export function placeCurbsideRamps(map: RampMapSource): Ramp[] {
  const rand = mulberry32(map.seed ^ 0x1e7a);
  const g = new Centrelines(map);
  const P: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
  const spawn = map.places.spawn ?? { x: 0, z: 0 };
  const ramps: Ramp[] = [];
  const spots: Array<{ x: number; z: number; heading: number }> = [];
  for (let e = 0; e < g.edges.length; e++) {
    const E = g.edges[e];
    // Not where no car gets (a closed road behind its barriers, a pedestrian street).
    if (E.kind === 'causeway' || E.deck || E.access !== 'open') continue;
    // Nor on a planted median.
    if (map.terrain && E.kind === 'boulevard') continue;
    for (let s = g.radius[E.a] + RAMP_CLEAR; s < E.length - g.radius[E.b] - RAMP_CLEAR; s += 8) {
      g.centre(e, Math.max(0, s - STRAIGHT_BACK), P);
      const back = Math.atan2(P.tx, P.tz);
      g.centre(e, Math.min(E.length, s + STRAIGHT_ON), P);
      const on = Math.atan2(P.tx, P.tz);
      g.centre(e, s, P);
      const ang = Math.atan2(P.tx, P.tz);
      if (Math.abs(wrap(back - ang)) > STRAIGHT_SLACK || Math.abs(wrap(on - ang)) > STRAIGHT_SLACK) continue;
      // Not where a jump would fly into a bridge or an overpass.
      if (g.underDeck(P.x, P.z, RAMP_DECK_CLEAR) || nearSpan(map, P.x, P.z, RAMP_DECK_CLEAR)) continue;
      // Either way along it.
      spots.push({ x: P.x, z: P.z, heading: rand() < 0.5 ? ang : wrap(ang + Math.PI) });
    }
  }
  shuffle(spots, rand);
  const far = (x: number, z: number, d: number) => Math.hypot(x - spawn.x, z - spawn.z) > 40 && ramps.every((r) => Math.hypot(r.x - x, r.z - z) > d);
  for (const [kind, count, spacing] of [['ramp', RAMPS, RAMP_SPACING], ['kicker', KICKERS, KICKER_SPACING]] as Array<[RampKind, number, number]>) {
    let n = 0;
    for (const p of spots) {
      if (n >= count) break;
      if (!far(p.x, p.z, spacing)) continue;
      ramps.push({ kind, x: p.x, z: p.z, heading: p.heading, ...RAMP_SIZES[kind] });
      n++;
    }
  }
  // The map's own (Northridge's quarry), where it set them down.
  for (const p of map.props ?? []) {
    if (p.kind === 'ramp' || p.kind === 'kicker') ramps.push({ kind: p.kind, x: p.x, z: p.z, heading: p.heading ?? 0, ...RAMP_SIZES[p.kind] });
  }
  // Off the end of the longest pier wide enough to take a car: into the sea.
  const pier = (map.piers ?? []).filter((p) => p.width >= 3 && p.length >= 25).sort((a, b) => b.length - a.length)[0];
  if (pier) {
    const along = pier.length - RAMP_SIZES.ramp.length / 2 - 1;
    ramps.push({ id: 'pier-ramp', kind: 'ramp', x: pier.x + Math.sin(pier.rot) * along, z: pier.z + Math.cos(pier.rot) * along, heading: pier.rot, ...RAMP_SIZES.ramp });
  }
  return ramps;
}

/** A drawn road as a straight chord between its two junctions (Fresnel's `RoadGraph` edges: `from`/`to` nodes). */
export interface DrawnRoad {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  /** Kerb to kerb, m. */
  width: number;
}

/** A generated ramp this far at most from a drawn road's centreline, this close to parallel (rad), is fitted onto it. */
const FIT_REACH = 8;
const FIT_ANGLE = 0.2;

/**
 * Fresnel adaptation (not in the original): Fresnel draws a map's roads as straight chords between junctions (it
 * doesn't follow the original's curved `via` centrelines), so the original's spots, picked on straight stretches of
 * the curves, land up to a few metres off the drawn centreline, where lane traffic would clip their edges. Each
 * placed ramp (not the map's own, not the pier jump: `fitted` = how many from the start of the list) moves onto the
 * nearest drawn centreline it runs along, squared to it, keeping its direction of travel. Returns a new list.
 */
export function fitRampsToRoads(ramps: readonly Ramp[], roads: readonly DrawnRoad[], fitted = ramps.length): Ramp[] {
  return ramps.map((r, i) => {
    if (i >= fitted) return { ...r };
    let best: { d: number; x: number; z: number; h: number } | null = null;
    for (const e of roads) {
      const dx = e.bx - e.ax, dz = e.bz - e.az;
      const l2 = dx * dx + dz * dz;
      if (l2 < 1e-6) continue;
      const t = Math.min(1, Math.max(0, ((r.x - e.ax) * dx + (r.z - e.az) * dz) / l2));
      const x = e.ax + dx * t, z = e.az + dz * t;
      const d = hyp(r.x - x, r.z - z);
      if (d > Math.min(FIT_REACH, e.width / 2 + 2) || (best && d >= best.d)) continue;
      // Along the road, whichever way the ramp faces.
      let h = Math.atan2(dx, dz);
      if (Math.abs(wrap(h - r.heading)) > Math.PI / 2) h = wrap(h + Math.PI);
      if (Math.abs(wrap(h - r.heading)) > FIT_ANGLE) continue;
      best = { d, x, z, h };
    }
    return best ? { ...r, x: best.x, z: best.z, heading: best.h } : { ...r };
  });
}

/** A map's roads as Fresnel draws them (`RoadGraph.fromNetwork`: straight from junction to junction). */
export function drawnRoadsOf(map: RampMapSource): DrawnRoad[] {
  const at = new Map(map.roads.nodes.map((n) => [n.id, n]));
  return map.roads.edges.map((e) => {
    const a = at.get(e.a)!;
    const b = at.get(e.b)!;
    return { ax: a.x, az: a.z, bx: b.x, bz: b.z, width: e.width };
  });
}

/** The ramps on a Curbside map in Fresnel: the original's placement, the placed ones fitted to the drawn roads. */
export function curbsideRampsFor(map: RampMapSource): Ramp[] {
  const placed = placeCurbsideRamps(map);
  return fitRampsToRoads(placed, drawnRoadsOf(map), placedRampCount(placed, map));
}

/** How many of `placeCurbsideRamps`' ramps were placed by the rules (the first ones: the map's own and the pier's follow). */
export function placedRampCount(ramps: readonly Ramp[], map: RampMapSource): number {
  const own = (map.props ?? []).filter((p) => p.kind === 'ramp' || p.kind === 'kicker').length;
  return ramps.length - own - (ramps.some((r) => r.id === 'pier-ramp') ? 1 : 0);
}

/** Is this map prop one of the ramps (`placeCurbsideRamps` draws those; the street props must not)? */
export function isRampProp(kind: string): boolean {
  return kind === 'ramp' || kind === 'kicker' || kind === 'pier_ramp';
}

/** The ramps as props.glb props (`ramp` / `kicker`, the pier's jump the wooden `pier_ramp`), for the prop instancer. */
export function rampProps(ramps: readonly Ramp[]): MapPropDef[] {
  return ramps.map((r) => ({ kind: r.id === 'pier-ramp' ? 'pier_ramp' : r.kind, x: r.x, z: r.z, heading: r.heading }));
}
