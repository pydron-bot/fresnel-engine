/**
 * What stands along the country's highways (Northridge's Route 9 and Ridge Road), after an Ozark interstate: a concrete
 * shoulder and a strip of dry tan grass past the pavement, galvanised guard rail and cable barrier, and limestone cuts
 * where the road goes through a rise, with the forest carried up on top of them.
 *
 * The port's own, over the original's map: the road graph, the paving's geometry, the ground's field and the map's
 * props stay as they are (`tests/mapIslandLook1to1.test.ts` pins them). `planHighway` is pure and the same every load.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { attribute, Discard, float, Fn, fract, fwidth, If, max, mix, normalWorld, positionWorld, smoothstep, vec2, vec4 } = TSL as any;
import { allAtOnce, type Steps } from '../../../src/core/steps';
import { addWorldLight, type CityMapFile, type MapTerrainSpan } from '../../../src/kits/urban/index';
import { FOREST_KINDS, type Forest, type ForestSolid, type Scatter } from './forest';
import { reliefInside, type Relief } from './relief';
import type { Pose, RoadGraph, RoadHit } from './roadGraph';
import { islandEnv, srgb, ubCloudShade, ubHash, ubLine, ubMist, ubMistColour, ubNoise, type N } from './ubTsl';

/** Metres out from the pavement's edge: the concrete shoulder's end, the barriers' line, a cut's toe and its far side. */
export const SHOULDER_OUT = 1;
export const BARRIER_OUT = 2.7;
export const CUT_TOE = 3;
export const CUT_FAR = 21;
const VERGE_OUT = 7.5;
/** Where a cut's face ends and its top begins. */
const CUT_TOP = 6;
/** Sampling along the road, m. */
const STEP = 2;
const CUT_MIN = 44;
const CUT_MAX = 150;
/** Of the places a cut fits, how many get one. */
const CUT_SHARE = 0.7;
/** A cut rises to its full height over this from each end, m. */
const CUT_TAPER = 16;
const BARRIER_MIN = 20;
const BARRIER_MAX = 76;
/** Open verge left between barriers, to drive off the road through, m. */
const BARRIER_GAP = 18;
const SOLID_STEP = 4;

/** A stretch of one side of a road: `side` +1 is right of a→b, `s0`..`s1` metres along it. */
export interface RoadsideRun { edge: number; side: 1 | -1; s0: number; s1: number }
export interface BarrierRun extends RoadsideRun { type: 'rail' | 'cable' }
export interface CutRun extends RoadsideRun { height: number; seed: number }
export interface HighwayPlan {
  /** The highways on the ground (not their bridges), by edge. */
  roads: number[];
  barriers: BarrierRun[];
  cuts: CutRun[];
}

const hash = (a: number, b: number): number => {
  const v = Math.sin(a * 12.9898 + b * 78.233 + 4.1) * 43758.5453;
  return v - Math.floor(v);
};
const ease = (t: number): number => {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
};

/** Every place the map's story, races and pickups name: `{x, z}` and `[x, z]` anywhere in its content. */
function contentPoints(value: unknown, out: Array<[number, number]>): void {
  if (Array.isArray(value)) {
    if (value.length === 2 && typeof value[0] === 'number' && typeof value[1] === 'number') out.push([value[0], value[1]]);
    else for (const v of value) contentPoints(v, out);
  } else if (value && typeof value === 'object') {
    const p = value as { x?: unknown; z?: unknown };
    if (typeof p.x === 'number' && typeof p.z === 'number') out.push([p.x, p.z]);
    for (const v of Object.values(value)) contentPoints(v, out);
  }
}

/** Where the barriers and cuts go: only on verge that is free of lots, driveways, side roads, props and story places. */
export const planHighway = (map: CityMapFile, graph: RoadGraph, relief: Relief | null): HighwayPlan => allAtOnce(highwayPlanSteps(map, graph, relief));

/** {@link planHighway} in small steps. */
export function* highwayPlanSteps(map: CityMapFile, graph: RoadGraph, relief: Relief | null): Steps<HighwayPlan> {
  const spans = map.terrain?.spans ?? [];
  const plan: HighwayPlan = { roads: [], barriers: [], cuts: [] };
  graph.edges.forEach((E, e) => {
    if (E.kind === 'highway' && !E.deck && E.access === 'open') plan.roads.push(e);
  });
  if (!plan.roads.length) return plan;

  // What the verge must stay clear of, by 32 m square.
  const CELL = 32, REACH = 14;
  type Near = (x: number, z: number, own: number, gap: number) => boolean;
  const squares = new Map<number, Near[]>();
  const key = (cx: number, cz: number) => cx * 65536 + cz;
  const put = (x: number, z: number, r: number, test: Near) => {
    const f = (v: number) => Math.floor(v / CELL);
    for (let cx = f(x - r - REACH); cx <= f(x + r + REACH); cx++) {
      for (let cz = f(z - r - REACH); cz <= f(z + r + REACH); cz++) {
        const list = squares.get(key(cx, cz));
        if (list) list.push(test);
        else squares.set(key(cx, cz), [test]);
      }
    }
  };
  for (const l of [...map.lots, ...(map.pads ?? [])]) {
    const c = Math.cos(l.rot), sn = Math.sin(l.rot);
    put(l.x, l.z, Math.hypot(l.w, l.d) / 2, (x, z, _own, gap) => {
      const dx = x - l.x, dz = z - l.z;
      return Math.abs(dx * c - dz * sn) < l.w / 2 + gap && Math.abs(dx * sn + dz * c) < l.d / 2 + gap;
    });
  }
  const points: Array<[number, number]> = [];
  contentPoints((map as unknown as { content?: unknown }).content, points);
  contentPoints(map.places, points);
  contentPoints((map as unknown as { parking?: unknown }).parking, points);
  // The marker posts stand between the shoulder and the barriers: in nothing's way.
  for (const p of map.props ?? []) if (p.kind !== 'delineator') points.push([p.x, p.z]);
  for (const [px, pz] of points) put(px, pz, 0, (x, z, _own, gap) => (px - x) ** 2 + (pz - z) ** 2 < gap * gap);
  graph.edges.forEach((E, e) => {
    for (let i = 0; i < E.xs.length; i++) {
      const px = E.xs[i], pz = E.zs[i], hw = E.width / 2;
      put(px, pz, hw, (x, z, own, gap) => own !== e && (px - x) ** 2 + (pz - z) ** 2 < (hw + gap) ** 2);
    }
  });
  yield 'highways: what is in the way';
  const taken = (x: number, z: number, own: number, gap: number) =>
    squares.get(key(Math.floor(x / CELL), Math.floor(z / CELL)))?.some((test) => test(x, z, own, gap)) ?? false;

  const P: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
  const Q: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
  for (const e of plan.roads) {
    const E = graph.edges[e];
    const hw = E.width / 2;
    const n = Math.floor(E.length / STEP);
    for (const side of [1, -1] as const) {
      const rail: boolean[] = [], cut: boolean[] = [];
      for (let i = 0; i <= n; i++) {
        if (i % 128 === 0) yield 'highways: barriers and cuts';
        const s = i * STEP;
        graph.centre(e, s, P);
        const at = (out: number): [number, number] => [P.x - P.tz * (hw + out) * side, P.z + P.tx * (hw + out) * side];
        const [bx, bz] = at(BARRIER_OUT);
        const inEnds = s > graph.nodes[E.a].radius + 8 && s < E.length - graph.nodes[E.b].radius - 8;
        rail.push(inEnds && !taken(bx, bz, e, 3.5) && !onSpan(spans, P.x, P.z));
        // Bent toward this side, the far edge of a cut would fold over itself.
        graph.centre(e, Math.min(E.length, s + 6), Q);
        const turn = (Q.tz * P.tx - Q.tx * P.tz) * side;
        let ok = rail[i] && turn / 6 < 1 / (hw + CUT_FAR + 8);
        for (let out = CUT_TOE; ok && out <= CUT_FAR; out += 3) {
          const [x, z] = at(out);
          ok = !taken(x, z, e, 4) && !(relief && reliefInside(relief, x, z) > -3);
        }
        cut.push(ok);
      }
      const runs = (free: boolean[], min: number, most: number, gap: number, add: (s0: number, s1: number, k: number) => void) => {
        let from = -1, k = 0;
        for (let i = 0; i <= n + 1; i++) {
          if (i <= n && free[i]) {
            if (from < 0) from = i;
            if ((i - from) * STEP < most) continue;
          }
          if (from >= 0 && (i - 1 - from) * STEP >= min) {
            add(from * STEP, (i - 1) * STEP, k++);
            for (let j = i; j < i + gap / STEP && j <= n; j++) free[j] = false;
          }
          from = -1;
        }
      };
      runs(cut, CUT_MIN, CUT_MAX, 40, (s0, s1, k) => {
        const h = hash(e * 7 + k, side);
        // Some rises are left alone, for the view across the valley.
        if (hash(e * 3 + k, side * 11) > CUT_SHARE) return;
        plan.cuts.push({ edge: e, side, s0, s1, height: 4 + 2.6 * h, seed: h * 100 });
        for (let i = Math.max(0, Math.floor(s0 / STEP) - 3); i <= Math.min(n, Math.ceil(s1 / STEP) + 3); i++) rail[i] = false;
      });
      runs(rail, BARRIER_MIN, BARRIER_MAX, BARRIER_GAP, (s0, s1, k) => {
        plan.barriers.push({ edge: e, side, s0, s1, type: hash(e * 5 + k, side * 3) < 0.62 ? 'rail' : 'cable' });
      });
    }
  }
  return plan;
}

/** A cut's height `s` along its road and `out` metres from the pavement's edge, m. */
export function cutHeight(c: CutRun, s: number, out: number): number {
  const along = ease(Math.min(s - c.s0, c.s1 - s) / CUT_TAPER);
  if (along <= 0 || out <= CUT_TOE || out >= CUT_FAR) return 0;
  const top = c.height * along * (0.86 + 0.14 * Math.sin(s * 0.11 + c.seed));
  // Rubble at the toe, the face in three benches, then the wooded top, falling away behind.
  const at = [CUT_TOE, 0, CUT_TOE + 1, 0.1, CUT_TOE + 1.15, 0.36, CUT_TOE + 1.6, 0.38, CUT_TOE + 1.75, 0.66, CUT_TOE + 2.2, 0.68, CUT_TOE + 2.35, 0.94, CUT_TOP, 1, 12, 1.06, 16, 0.6, CUT_FAR, 0];
  for (let i = 2; i < at.length; i += 2) {
    if (out <= at[i]) return top * (at[i - 1] + ((at[i + 1] - at[i - 1]) * (out - at[i - 2])) / (at[i] - at[i - 2]));
  }
  return 0;
}

const HIT: RoadHit = { edge: 0, s: 0, lateral: 0, dist: 0, node: -1 };
/** The cut at (x, z), if any: its height there and how far out from the pavement. */
export function cutAt(plan: HighwayPlan, graph: RoadGraph, x: number, z: number): { height: number; out: number } | null {
  for (const c of plan.cuts) {
    const E = graph.edges[c.edge];
    const i = Math.round(((c.s0 + c.s1) / 2 / E.length) * (E.xs.length - 1));
    if (Math.hypot(E.xs[i] - x, E.zs[i] - z) > (c.s1 - c.s0) / 2 + E.width / 2 + CUT_FAR + 4) continue;
    nearestOn(graph, c.edge, x, z, HIT);
    const out = HIT.lateral * c.side - E.width / 2;
    const height = cutHeight(c, HIT.s, out);
    if (height > 0) return { height, out };
  }
  return null;
}

/** Where (x, z) is along and across edge `e` itself, however near another road is. */
function nearestOn(graph: RoadGraph, e: number, x: number, z: number, hit: RoadHit): void {
  const E = graph.edges[e];
  let best = Infinity;
  for (let i = 0; i + 1 < E.xs.length; i++) {
    const dx = E.xs[i + 1] - E.xs[i], dz = E.zs[i + 1] - E.zs[i];
    const l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - E.xs[i]) * dx + (z - E.zs[i]) * dz) / l2));
    const px = x - E.xs[i] - dx * t, pz = z - E.zs[i] - dz * t;
    const d = px * px + pz * pz;
    if (d >= best) continue;
    best = d;
    hit.s = E.cum[i] + t * Math.sqrt(l2);
    hit.lateral = Math.sqrt(d) * (px * -dz + pz * dx < 0 ? -1 : 1);
  }
}

/** The forest over the cuts: what stood on a face goes, what stands behind it is lifted onto the top. */
export const liftForest = (forest: Forest, plan: HighwayPlan, graph: RoadGraph): void => allAtOnce(liftForestSteps(forest, plan, graph));

/** {@link liftForest} in small steps. */
export function* liftForestSteps(forest: Forest, plan: HighwayPlan, graph: RoadGraph): Steps<void> {
  const lift = function* (s: Scatter): Steps<void> {
    let n = 0;
    for (let i = 0; i < s.count; i++) {
      if (i % 512 === 511) yield 'highways: woods over the cuts';
      const c = cutAt(plan, graph, s.x[i], s.z[i]);
      if (c && c.out < CUT_TOP + 0.8) continue;
      s.y[n] = s.y[i] + (c ? c.height - 0.25 : 0);
      if (n !== i) for (const k of ['x', 'z', 'heading', 'scale', 'height', 'kind'] as const) s[k][n] = s[k][i];
      n++;
    }
    s.count = n;
  };
  yield* lift(forest.trees);
  yield* lift(forest.under);
  // Cedars along the brink, thick as they grow on limestone.
  const t = forest.trees;
  const P: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
  for (const c of plan.cuts) {
    for (let s = c.s0 + 9, k = 0; s < c.s1 - 9; k++) {
      const h = hash(c.seed + k, c.edge);
      const out = CUT_TOP + 1.2 + 5 * hash(k, c.seed);
      graph.centre(c.edge, s, P);
      const lat = (graph.edges[c.edge].width / 2 + out) * c.side;
      const i = t.count;
      if (i < t.x.length) {
        t.x[i] = P.x - P.tz * lat;
        t.z[i] = P.z + P.tx * lat;
        t.y[i] = cutHeight(c, s, out) - 0.25;
        t.heading[i] = h * Math.PI * 2;
        t.scale[i] = 0.6 + 0.35 * h;
        t.height[i] = t.scale[i] * (0.85 + 0.3 * hash(k, 9));
        t.kind[i] = FOREST_KINDS.indexOf(h < 0.5 ? 'fir_young' : h < 0.93 ? 'spruce' : 'snag');
        t.count++;
      }
      s += 3 + 4 * h;
    }
  }
}

/** The barriers and cuts as boxes for the collision grid. */
export function highwaySolids(plan: HighwayPlan, graph: RoadGraph): ForestSolid[] {
  const out: ForestSolid[] = [];
  const P: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
  const box = (r: RoadsideRun, s: number, len: number, from: number, to: number, h: number) => {
    graph.centre(r.edge, s, P);
    const lat = (graph.edges[r.edge].width / 2 + (from + to) / 2) * r.side;
    out.push({ shape: 'box', x: P.x - P.tz * lat, z: P.z + P.tx * lat, hx: (to - from) / 2, hz: len / 2 + 0.15, heading: Math.atan2(P.tx, P.tz), h });
  };
  const each = (r: RoadsideRun, f: (s: number, len: number) => void) => {
    const n = Math.max(1, Math.round((r.s1 - r.s0) / SOLID_STEP));
    const len = (r.s1 - r.s0) / n;
    for (let i = 0; i < n; i++) f(r.s0 + (i + 0.5) * len, len);
  };
  for (const b of plan.barriers) each(b, (s, len) => box(b, s, len, BARRIER_OUT - 0.12, BARRIER_OUT + 0.12, 0.85));
  for (const c of plan.cuts) {
    each(c, (s, len) => {
      const h = cutHeight(c, s, CUT_TOP);
      if (h > 0.6) box(c, s, len, CUT_TOE + 0.6, 18, h);
    });
  }
  return out;
}

/** Triangles with a flat normal and a colour each. */
class Mesher {
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  readonly col: number[] = [];
  tri(a: readonly number[], b: readonly number[], c: readonly number[], up: readonly number[], colour: THREE.Color): void {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-7) return;
    const flip = nx * up[0] + ny * up[1] + nz * up[2] < 0;
    const k = (flip ? -1 : 1) / l;
    nx *= k; ny *= k; nz *= k;
    for (const p of flip ? [a, c, b] : [a, b, c]) {
      this.pos.push(p[0], p[1], p[2]);
      this.nrm.push(nx, ny, nz);
      this.col.push(colour.r, colour.g, colour.b);
    }
  }
  quad(a: readonly number[], b: readonly number[], c: readonly number[], d: readonly number[], up: readonly number[], colour: THREE.Color): void {
    this.tri(a, b, c, up, colour);
    this.tri(a, c, d, up, colour);
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    return g;
  }
}

/** A barrier's steel: a W-beam on I-posts, or four cables through round posts. */
function buildBarrier(m: Mesher, graph: RoadGraph, r: BarrierRun): void {
  const steel = new THREE.Color(0x9ba6a5), dark = new THREE.Color(0x7d8887), post = new THREE.Color(0x737c7a), wire = new THREE.Color(0x8d9694);
  const amber = new THREE.Color(0xe39a1c), black = new THREE.Color(0x24262a);
  const hw = graph.edges[r.edge].width / 2;
  const P: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
  const place = (s: number) => {
    graph.centre(r.edge, s, P);
    const { x, z, tx, tz } = P;
    // out: away from the road; up; on: along it.
    return (out: number, up: number, on = 0): number[] => [x - tz * r.side * (hw + BARRIER_OUT + out) + tx * on, up, z + tx * r.side * (hw + BARRIER_OUT + out) + tz * on];
  };
  const dirs = () => {
    const o = [-P.tz * r.side, 0, P.tx * r.side], a = [P.tx, 0, P.tz];
    return { out: o, inn: [-o[0], 0, -o[2]], on: a, back: [-a[0], 0, -a[2]] };
  };
  const box = (s: number, half: number, deep: number, y0: number, y1: number, off: number, c: THREE.Color) => {
    const at = place(s);
    const d = dirs();
    const p = (o: number, y: number, a: number) => at(off + o * deep, y, a * half);
    m.quad(p(-1, y0, -1), p(-1, y0, 1), p(-1, y1, 1), p(-1, y1, -1), d.inn, c);
    m.quad(p(1, y0, -1), p(1, y0, 1), p(1, y1, 1), p(1, y1, -1), d.out, c);
    m.quad(p(-1, y0, 1), p(1, y0, 1), p(1, y1, 1), p(-1, y1, 1), d.on, c);
    m.quad(p(-1, y0, -1), p(1, y0, -1), p(1, y1, -1), p(-1, y1, -1), d.back, c);
    m.quad(p(-1, y1, -1), p(1, y1, -1), p(1, y1, 1), p(-1, y1, 1), [0, 1, 0], c);
  };
  const L = r.s1 - r.s0;
  if (r.type === 'rail') {
    // The W: across (toward the road is −) and up.
    const W = [[0.02, 0.44], [-0.08, 0.5], [-0.08, 0.56], [0, 0.62], [-0.08, 0.68], [-0.08, 0.74], [0.02, 0.8]];
    const n = Math.max(2, Math.round(L / 3));
    let prev = place(r.s0);
    for (let i = 1; i <= n; i++) {
      const next = place(r.s0 + (L * i) / n);
      const d = dirs();
      for (let k = 1; k < W.length; k++) {
        const [o0, y0] = W[k - 1], [o1, y1] = W[k];
        const c = k === 3 || k === 4 ? dark : steel;
        m.quad(prev(o0, y0), next(o0, y0), next(o1, y1), prev(o1, y1), d.inn, c);
      }
      m.quad(prev(0.03, 0.44), next(0.03, 0.44), next(0.03, 0.8), prev(0.03, 0.8), d.out, dark);
      prev = next;
    }
    const posts = Math.max(2, Math.round(L / 2.6));
    for (let i = 0; i <= posts; i++) box(r.s0 + (L * i) / posts, 0.05, 0.08, 0, 0.72, 0.12, post);
    // The striped plate on each end.
    for (const s of [r.s0, r.s1]) {
      for (let k = 0; k < 4; k++) box(s, 0.06, 0.24, 0.4 + k * 0.115, 0.4 + (k + 1) * 0.115, 0, k % 2 ? black : amber);
    }
  } else {
    const n = Math.max(2, Math.round(L / 5));
    for (let i = 0; i <= n; i++) box(r.s0 + (L * i) / n, 0.04, 0.04, 0, 0.95, 0, post);
    let prev = place(r.s0);
    for (let i = 1; i <= n; i++) {
      const next = place(r.s0 + (L * i) / n);
      const d = dirs();
      for (const y of [0.42, 0.56, 0.7, 0.84]) {
        m.quad(prev(-0.05, y), next(-0.05, y), next(-0.05, y + 0.028), prev(-0.05, y + 0.028), d.inn, wire);
        m.quad(prev(-0.05, y), next(-0.05, y), next(-0.05, y + 0.028), prev(-0.05, y + 0.028), d.out, wire);
      }
      prev = next;
    }
  }
}

/** A cut's rock: blocky beds of limestone up the face, dry grass over the top. */
function buildCut(m: Mesher, graph: RoadGraph, c: CutRun): void {
  const hw = graph.edges[c.edge].width / 2;
  // The profile's corners; the face's in pairs, the foot and brink of each bench.
  const OUT = [CUT_TOE, CUT_TOE + 1, CUT_TOE + 1.15, CUT_TOE + 1.6, CUT_TOE + 1.75, CUT_TOE + 2.2, CUT_TOE + 2.35, CUT_TOP, 9, 12, 16, CUT_FAR];
  const ROCK = 7;
  const n = Math.max(4, Math.round((c.s1 - c.s0) / 2.2));
  const P: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
  const pale = new THREE.Color(0xc9bda3), tan = new THREE.Color(0xb09c7c), grey = new THREE.Color(0x918b80), rubble = new THREE.Color(0xa79a82);
  const grass = new THREE.Color(0xa58b5e), litter = new THREE.Color(0x7c6a48);
  const colour = new THREE.Color();
  let prev: number[][] = [];
  for (let i = 0; i <= n; i++) {
    const s = c.s0 + ((c.s1 - c.s0) * i) / n;
    graph.centre(c.edge, s, P);
    const row = OUT.map((out, k) => {
      const h = cutHeight(c, s, out);
      // Each bench breaks off in blocks, its foot and brink together, so the face stays upright.
      const bench = Math.floor((k + 1) / 2);
      const rough = k > 0 && k < ROCK ? (hash(Math.floor((i + bench) / 2) * 3.1 + c.seed, bench) - 0.5) * 0.85 + (hash(i, k + c.seed) - 0.5) * 0.12 : 0;
      const lat = (hw + out + rough) * c.side;
      return [P.x - P.tz * lat, h + (k > ROCK && k < OUT.length - 1 ? hash(i, k + c.seed) * 0.4 * Math.min(1, h) : 0), P.z + P.tx * lat];
    });
    const inward = [P.tz * c.side, 0.6, -P.tx * c.side];
    if (i > 0) {
      for (let k = 1; k < OUT.length; k++) {
        const v = hash(i + c.seed, k * 1.7);
        if (k === 1) colour.copy(rubble).lerp(pale, v * 0.5);
        else if (k <= ROCK) colour.copy(k % 2 ? tan : pale).lerp(grey, v * 0.35);
        else colour.copy(grass).lerp(litter, v * 0.7);
        m.quad(prev[k - 1], row[k - 1], row[k], prev[k], k <= ROCK ? inward : [0, 1, 0], colour);
      }
    }
    prev = row;
  }
}

/** Is (x, z), on a road, over or in one of the land's spans? */
function onSpan(spans: readonly MapTerrainSpan[], x: number, z: number): boolean {
  return spans.some(({ from: [ax, az], to: [bx, bz], width }) => {
    const dx = bx - ax, dz = bz - az, long = dx * dx + dz * dz, k = ((x - ax) * dx + (z - az) * dz) / long;
    return k > 0 && k < 1 && Math.abs((x - ax) * dz - (z - az) * dx) < (width / 2) * Math.sqrt(long);
  });
}

/** The shoulder and dry verge along both sides of the highways: u metres out from the pavement's edge, v along. */
function buildVerge(graph: RoadGraph, plan: HighwayPlan, spans: readonly MapTerrainSpan[]): THREE.BufferGeometry {
  const pos: number[] = [], at: number[] = [], idx: number[] = [];
  const P: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
  for (const e of plan.roads) {
    const E = graph.edges[e];
    const n = Math.max(1, Math.round(E.length / 4));
    for (const side of [1, -1]) {
      let off = false;
      for (let i = 0; i <= n; i++) {
        const s = (E.length * i) / n;
        graph.centre(e, s, P);
        // From under the pavement's edge out.
        for (const out of [-0.4, VERGE_OUT]) {
          const lat = (E.width / 2 + out) * side;
          pos.push(P.x - P.tz * lat, 0.055, P.z + P.tx * lat);
          at.push(out, s);
        }
        const v = pos.length / 3 - 4, was = off;
        off = onSpan(spans, P.x, P.z);
        if (i > 0 && !was && !off) idx.push(...(side > 0 ? [v, v + 1, v + 2, v + 1, v + 3, v + 2] : [v, v + 2, v + 1, v + 1, v + 2, v + 3]));
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('aVerge', new THREE.Float32BufferAttribute(at, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

function vergeMaterial(): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0 });
  mat.name = 'curbside-highway-verge';
  // As the paving: over the ground, which has written the depth, and under the paving drawn after it.
  mat.depthWrite = false;
  mat.colorNode = Fn(() => {
    const a = attribute('aVerge', 'vec2') as N;
    const u = a.x.toVar();
    const w = positionWorld.xz.toVar();
    const dw = fwidth(w);
    const px = max(dw.x, dw.y).toVar();
    // Ragged where it gives way to the ground's own grass.
    const rag = ubNoise(w.mul(0.35)).mul(2.6).add(ubNoise(w.mul(1.9)).mul(1.1)).add(ubNoise(w.mul(7)).mul(0.5));
    Discard(u.greaterThan(float(VERGE_OUT).sub(rag)));
    const fine = float(1).sub(smoothstep(0.04, 0.16, px)).toVar();
    const blades = ubNoise(vec2(w.x.mul(5).add(w.y.mul(2)), w.y.mul(5).sub(w.x.mul(2)))).toVar();
    const c = mix(srgb(0.6, 0.49, 0.34), srgb(0.71, 0.6, 0.42), ubNoise(w.mul(0.3))).toVar();
    c.assign(mix(c, srgb(0.52, 0.5, 0.3), smoothstep(0.55, 0.8, ubNoise(w.mul(0.13).add(5))).mul(0.55)));
    c.mulAssign(mix(1, blades.mul(0.5).add(0.75), fine));
    // Gravel spilt along the shoulder.
    const spill = float(1).sub(smoothstep(SHOULDER_OUT, SHOULDER_OUT + 0.8, u.add(ubNoise(w.mul(1.4)).sub(0.5).mul(0.7))));
    c.assign(mix(c, srgb(0.62, 0.58, 0.51).mul(ubNoise(w.mul(9)).mul(0.4).add(0.78)), spill));
    const edge = float(1).sub(smoothstep(px.negate(), px, u.sub(SHOULDER_OUT)));
    c.assign(mix(c, concrete(w, a.y, px), edge));
    c.mulAssign(float(1).sub(islandEnv.wetness.mul(0.25)));
    If(islandEnv.snow.greaterThan(0), () => {
      const s = ubNoise(w.mul(0.17).add(9)).mul(0.9).add(0.55).mul(islandEnv.snow).mul(1.4).sub(0.25).clamp(0, 0.95);
      c.assign(mix(c, srgb(0.8, 0.82, 0.86), s));
    });
    c.assign(mix(c, ubMistColour(), ubMist(w, float(0), 0.9).mul(0.55)));
    return vec4(c.mul(ubCloudShade(w)), 1);
  })();
  addWorldLight(mat, { sirens: true, blasts: true });
  return mat;
}

/** The highway's concrete shoulder at `along` metres, its slabs 4.5 m long (the paving draws its inner strip with this too). */
export function concrete(w: N, along: N, px: N): N {
  const slab = along.div(4.5);
  const joint = ubLine(fract(slab).sub(0.5), 0.494, max(fwidth(slab), 0.004)).oneMinus();
  return srgb(0.7, 0.67, 0.61)
    .mul(ubNoise(w.mul(0.5)).mul(0.14).add(ubHash(w.mul(14).floor()).mul(0.07).mul(float(1).sub(smoothstep(0.03, 0.1, px)))).add(0.86))
    .mul(joint.mul(-0.3).add(1));
}

/** Snow on what faces up, the valley's mist over the feet: for the painted rock and steel. */
function paintedMaterial(name: string, roughness: number, metalness: number, beds: boolean): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness, metalness });
  mat.name = name;
  mat.colorNode = Fn(() => {
    const p = positionWorld;
    const c = (attribute('color', 'vec3') as N).toVar();
    if (beds) {
      const px = max(fwidth(p.y), 0.004);
      const steep = float(1).sub(smoothstep(0.35, 0.7, normalWorld.y)).toVar();
      // Level beds, some thick, some thin, dark where one overhangs the next; stained down from the top.
      const y = p.y.add(ubNoise(p.xz.mul(0.12)).mul(0.5)).toVar();
      const thick = ubLine(fract(y.div(0.95)).sub(0.5), 0.45, px).oneMinus();
      const thin = ubLine(fract(y.div(0.31).add(0.3)).sub(0.5), 0.44, px.mul(3)).oneMinus();
      const along = p.x.add(p.z).mul(0.8);
      const crack = smoothstep(0.7, 0.86, ubNoise(vec2(along.mul(1.6), y.div(0.95).floor().mul(7))));
      c.mulAssign(float(1).sub(max(max(thick.mul(0.5), thin.mul(0.26)), crack.mul(0.26)).mul(steep)));
      const stain = smoothstep(0.45, 0.85, ubNoise(vec2(along.mul(0.5), p.y.mul(0.22))));
      c.assign(mix(c, c.mul(vec4(0.66, 0.62, 0.58, 1).xyz), stain.mul(steep).mul(0.7)));
      c.mulAssign(ubNoise(p.xz.mul(1.3).add(p.y)).mul(0.24).add(0.88));
    }
    c.mulAssign(float(1).sub(islandEnv.wetness.mul(0.22)));
    const s = islandEnv.snow.mul(smoothstep(0.45, 0.8, normalWorld.y)).mul(0.9);
    c.assign(mix(c, srgb(0.82, 0.84, 0.88), s));
    c.assign(mix(c, ubMistColour(), ubMist(p.xz, p.y, 0.9).mul(0.5)));
    return vec4(c.mul(ubCloudShade(p.xz)), 1);
  })();
  addWorldLight(mat, { sirens: true, blasts: true });
  return mat;
}

/** The highways' roadside, ready to add to the island's group. */
export interface HighwayDressing { group: THREE.Group; dispose(): void }
export const createHighwayDressing = (graph: RoadGraph, plan: HighwayPlan, castShadow: boolean, spans: readonly MapTerrainSpan[] = []): HighwayDressing => allAtOnce(highwayDressingSteps(graph, plan, castShadow, spans));

/** {@link createHighwayDressing} in small steps. */
export function* highwayDressingSteps(graph: RoadGraph, plan: HighwayPlan, castShadow: boolean, spans: readonly MapTerrainSpan[] = []): Steps<HighwayDressing> {
  const group = new THREE.Group();
  group.name = 'highway-dressing';
  const verge = vergeMaterial();
  const steel = paintedMaterial('curbside-highway-steel', 0.5, 0.35, false);
  const rock = paintedMaterial('curbside-highway-cut', 0.95, 0, true);
  const add = (name: string, geometry: THREE.BufferGeometry, material: THREE.Material, casts: boolean) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.receiveShadow = true;
    mesh.castShadow = casts && castShadow;
    group.add(mesh);
    return mesh;
  };
  // After the ground (0), before the paving (1): side roads and driveways run over it.
  add('highway-verge', buildVerge(graph, plan, spans), verge, false).renderOrder = 0.5;
  // A mesh a road, so those out of sight aren't drawn.
  for (const e of plan.roads) {
    const m = new Mesher(), r = new Mesher();
    for (const b of plan.barriers) {
      if (b.edge !== e) continue;
      yield 'highways: barriers';
      buildBarrier(m, graph, b);
    }
    for (const c of plan.cuts) {
      if (c.edge !== e) continue;
      yield 'highways: cuts';
      buildCut(r, graph, c);
    }
    yield 'highways: cuts';
    if (m.pos.length) add('highway-barrier', m.build(), steel, false);
    if (r.pos.length) add('highway-cut', r.build(), rock, true);
  }
  return {
    group,
    dispose() {
      group.removeFromParent();
      for (const o of group.children) (o as THREE.Mesh).geometry.dispose();
      verge.dispose();
      steel.dispose();
      rock.dispose();
    },
  };
}
