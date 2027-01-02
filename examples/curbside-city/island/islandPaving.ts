/**
 * The original's paving (`render/island/islandPaving.ts`), ported 1:1 for every Curbside map: the roads as ribbons
 * along their curved centrelines (asphalt, edge lines, the double yellow, lane dashes, the boulevard's planted median,
 * one-way roads' lanes kerb to kerb, pedestrian streets' slabs, stop lines and people's crossings at the junctions),
 * junction discs, sidewalks along both kerbs with rounded corners, the car parks (white bays) and driveways; on the
 * country's roads the highway's shoulders, gravel and dirt tracks; on city streets (a map with city lots) the grid
 * City's asphalt with its arrows and words (`STOP`, `BUS`…) before the junctions and crossings in their district's
 * colours. One mesh, one draw: each vertex carries what it is and its road coordinates, and the fragment shader
 * (the original's GLSL in TSL) paints from those.
 *
 * The geometry code is the original's own (`Builder`, `ribbonStations`, `laneLegend`, `cityJunction`,
 * `convexHull`), over this folder's copy of its road graph. The original draws its layers by a stencil, first
 * triangle wins; here the mesh writes no depth and its triangles are emitted bottom layer first, so within the one
 * draw each layer paints over the last (the GPU keeps primitive order), over the ground drawn before it.
 *
 * Decks (bridges, overpasses: `islandDecks.ts`) are drawn by the same program, flat on the ground: the port's cars
 * drive the map at ground level, so the deck's road, its parapets and their concrete lie where they drive.
 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
// TSL's typings fight a shader this size (int/float/bool unions): checked by building it on both backends.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const {
  abs, attribute, cameraPosition, clamp, diffuseColor, exp, float, floor, Fn, fract, fwidth, If, int, ivec2, length, max, min, mix, mod,
  normalWorld, positionWorld, property, select, sign, smoothstep, step, texture, textureLoad, vec2, vec3, vec4,
} = TSL as any;
import {
  evalPuddleWetNode,
  puddleOverlayNode,
  type PuddleUniforms,
} from '../../../src/index';
import { hotRoadShimmerNode } from '../../../src/webgpu/materials/roadExtras';
import type { ReactingGround } from '../../../src/webgpu/terrain/reactingGround';
import { applyReactGroundToRoadSnow } from './reactGroundHook';
import {
  addWorldLight,
  blastFlash,
  headlightWash,
  headlightWetStreak,
  lampGlints,
  sirenWash,
  snowSparkle,
  streetLight,
  streetWear,
  worldLight,
  type KerbLine,
  type KerbPoint,
} from '../../../src/kits/urban/index';
import { allAtOnce, type Steps } from '../../../src/core/steps';
import { fx } from '../../../src/webgpu/core/shaderfx';
import { laneOf, ruralRoad, type Pose, type RoadGraph, type RoadKind } from './roadGraph';
import { CITY_CROSSWALK_HALF, CROSSWALK_HALF, crosswalkS, stopLineBack } from './crosswalks';
import { armOf, junctionArms, kerbIn, outerCorner, roundPoint, walkFrom, type Arm } from './junctionShape';
import { islandGrass, snowSparkleOn } from './grassTsl';
import { concrete } from './highwayDressing';
import { deckAt, getPuddleSkyHook, islandEnv, srgb, ubBand, ubCloudShade, ubFbm, ubHash, ubLine, ubMist, ubMistColour, ubNoise, type N } from './ubTsl';
import { pavingNativeFns } from './pavingNative';
import { roadSurfaceDetailFns } from './roadSurfaceDetail';

/** The sidewalks' width (original `world/lowKey.ts` SIDEWALK_W), m. */
export const SIDEWALK_W = 3;

/** Road flags (aRoad.w, a bit field). */
const ROAD_CAUSEWAY = 1;
const ROAD_ONE_WAY = 2;
const ROAD_PEDESTRIAN = 4;
/** The country's road styles (8 × 1 highway, 2 gravel, 3 dirt): no sidewalk, no zebras. */
const ROAD_STYLE = 8;
const STYLE_OF: Partial<Record<RoadKind, number>> = { highway: 1, gravel: 2, dirt: 3 };
/** A junction's surface: asphalt if any paved road meets there, else gravel if any gravel one does, else dirt. */
function junctionStyle(g: RoadGraph, n: number): number {
  let style = 3;
  for (const e of g.nodes[n].edges) {
    const k = g.edges[e].kind;
    if (!ruralRoad(k) || k === 'highway') return 0;
    if (k === 'gravel') style = 2;
  }
  return style;
}

/** Surface kinds (aKind). */
export const K_ROAD = 0;
const K_JUNCTION = 1;
const K_WALK = 2;
const K_PARK = 3;
const K_DRIVE = 4;
/** Bare concrete: the decks' parapets and sides; u, v in metres, aSurf.w a shade. */
export const K_CONCRETE = 5;

/** Height over the ground, m (over the port's flat map surfaces, which sit up to 5 cm up). */
export const Y_PAVE = 0.07;
/** Light lying on the streets (the neon's streaks): over every layer of the paving, which writes depth and hides what is under it. */
export const Y_STREET_LIGHT = 0.11;
/** The soft shadows under people and cars: over the paving too (its bridges are the highest, 0.097), and under that light. */
export const Y_STREET_SHADOW = 0.104;

/** Draw order, bottom up: the city's sidewalk filler round junctions, sidewalks, car parks and driveways, roads, junctions, decks. */
const L_FILL = 0;
const L_WALK = 1;
const L_PAD = 2;
const L_ROAD_OTHER = 3;
const L_ROAD = 4;
const L_JUNCTION = 5;
const L_DECK = 6;

const BEND_STEP = 0.02;
const ROUND_STEPS = 6;
const NO_ARROW = 5;
const ARROW_SHARE = 0.72;
const LEGEND_REACH = 27 - 8;

/** Words a lane can carry (`roadMarksGlsl.ts` ROAD_WORDS) and the arrows' kinds. */
export const ROAD_WORDS = ['STOP', 'SLOW', 'BUS', 'ONLY', 'XING'] as const;
export const ARROW = { straight: 0, left: 1, right: 2, straightLeft: 3, straightRight: 4 } as const;

export class Builder {
  pos: number[] = [];
  nrm: number[] = [];
  a0: number[] = [];
  a1: number[] = [];
  a2: number[] = [];
  a3: number[] = [];
  marks: readonly number[] = NONE;
  layers: number[][] = [[], [], [], [], [], [], []];
  idx: number[] = this.layers[L_WALK];

  on(layer: number): void {
    this.idx = this.layers[layer];
  }

  vert(x: number, y: number, z: number, kind: number, u: number, v: number, p1: readonly number[], p2: readonly number[], nx = 0, ny = 1, nz = 0, shade = 0): number {
    this.pos.push(x, y, z);
    this.nrm.push(nx, ny, nz);
    this.a0.push(kind, u, v, shade);
    this.a1.push(...p1);
    this.a2.push(...p2);
    this.a3.push(...this.marks);
    return this.pos.length / 3 - 1;
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.idx.push(a, b, c, a, c, d);
  }

  tri(a: number, b: number, c: number): void {
    const p = this.pos;
    const cross = (p[b * 3] - p[a * 3]) * (p[c * 3 + 2] - p[a * 3 + 2]) - (p[b * 3 + 2] - p[a * 3 + 2]) * (p[c * 3] - p[a * 3]);
    if (cross < 0) this.idx.push(a, b, c);
    else if (cross > 0) this.idx.push(a, c, b);
  }

  /** The geometry in one go: see {@link steps}. */
  build(painted = false): THREE.BufferGeometry {
    return allAtOnce(this.steps(painted));
  }

  /** {@link build} in small steps. */
  /**
   * The geometry in small steps: layers top down, each a hair over the next, for `depthWrite`: every pixel is shaded
   * once. `painted`: bottom up, for a material that writes no depth: each road paints over the last. For hills, where two
   * layers cut to follow the land part by up to 3 cm (`WorldLift.drape`), and where roads lie over one another at one
   * height: depth would show the wrong one in places.
   */
  *steps(painted = false): Steps<THREE.BufferGeometry> {
    const g = new THREE.BufferGeometry();
    for (const [name, values, size] of [['position', this.pos, 3], ['normal', this.nrm, 3], ['aSurf', this.a0, 4], ['aRoad', this.a1, 4], ['aStops', this.a2, 4], ['aMarks', this.a3, 4]] as const) {
      const arr = new Float32Array(values);
      // Tiny per-kind Y steps so `depthWrite: true` + `LessDepth` keeps junctions > roads > pads > walks, while staying
      // strictly between decks (0.08) and city zones (0.058) / highway verges (0.055).
      if (name === 'position' && !painted) {
        const yOff = [0.002, 0.016, -0.004, 0, 0, 0]; // K_ROAD, K_JUNCTION, K_WALK, K_PARK, K_DRIVE, K_CONCRETE
        for (let v = 0, n = arr.length / 3; v < n; v++) {
          const k = this.a0[v * 4] | 0;
          if (k >= 0 && k < 5) arr[v * 3 + 1] += yOff[k];
        }
      }
      g.setAttribute(name, new THREE.BufferAttribute(arr, size));
      yield 'the paving: its mesh';
    }
    const idx = (painted ? this.layers : [...this.layers].reverse()).flat();
    g.setIndex(this.pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
    yield 'the paving: its mesh';
    g.computeBoundingSphere();
    return g;
  }

  /**
   * The draw groups of {@link steps}, top down (bottom up when `painted`), by material (`pavingMaterials`):
   * - `[2]` decks (layer 6),
   * - `[1]` primary roads + junctions (layers 5, 4),
   * - `[2]` non-city roads (layer 3),
   * - `[0]` pads, walks + fills (layers 2, 1, 0).
   */
  splitGroups(g: THREE.BufferGeometry, painted = false): void {
    const deckCount = this.layers[L_DECK].length;
    const roadCount = this.layers[L_JUNCTION].length + this.layers[L_ROAD].length;
    const otherCount = this.layers[L_ROAD_OTHER].length;
    const walkCount = this.layers[L_PAD].length + this.layers[L_WALK].length + this.layers[L_FILL].length;
    const groups = [[deckCount, 2], [roadCount, 1], [otherCount, 2], [walkCount, 0]];
    g.clearGroups();
    let off = 0;
    for (const [count, material] of painted ? groups.reverse() : groups) {
      if (count > 0) g.addGroup(off, count, material);
      off += count;
    }
  }
}
const NONE = [0, 0, 0, 0] as const;

/** Where along edge `e`, from `s0` to `s1`, to put a row of vertices (`ribbonStations`). */
export function ribbonStations(g: RoadGraph, e: number, s0: number, s1: number, out: number[] = []): number[] {
  out.length = 0;
  if (s1 - s0 < 1e-3) return out;
  const n = Math.max(2, Math.ceil((s1 - s0) / 2) + 1);
  out.push(s0);
  let kept = heading(g, e, s0);
  for (let i = 1; i < n - 1; i++) {
    const next = heading(g, e, s0 + ((s1 - s0) * (i + 1)) / (n - 1));
    if (Math.abs(angleDiff(next, kept)) <= BEND_STEP) continue;
    const s = s0 + ((s1 - s0) * i) / (n - 1);
    out.push(s);
    kept = heading(g, e, s);
  }
  out.push(s1);
  return out;
}
const HP: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
const heading = (g: RoadGraph, e: number, s: number): number => (g.centre(e, s, HP), Math.atan2(HP.tz, HP.tx));
const angleDiff = (a: number, b: number): number => {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
};

/** The legend painted on the lanes arriving at node `n` along edge `e` (`laneLegend`). */
export function laneLegend(g: RoadGraph, e: number, n: number, reach: number): number {
  const E = g.edges[e];
  const lane = laneOf(e, E.b === n ? 0 : 1);
  if (E.oneway !== 0 || E.median > 0.1 || E.access === 'pedestrian' || E.kind === 'causeway' || E.deck || !g.drivable(lane)) return NO_ARROW;
  if (E.length / 2 < reach + LEGEND_REACH) return NO_ARROW;
  let straight = false, left = false, right = false;
  for (const out of g.lanesFrom(n, OUT_LANES)) {
    if (out >> 1 === e) continue;
    const k = g.turnKind(lane, out);
    if (k === 'straight') straight = true;
    else if (k === 'left') left = true;
    else if (k === 'right') right = true;
  }
  const kinds: number[] = [];
  if (straight) kinds.push(ARROW.straight);
  if (left) kinds.push(ARROW.left);
  if (right) kinds.push(ARROW.right);
  if (straight && left) kinds.push(ARROW.straightLeft);
  if (straight && right) kinds.push(ARROW.straightRight);
  const h = hash(e * 2 + (E.b === n ? 0 : 1));
  const arrow = h < ARROW_SHARE && kinds.length ? kinds[Math.floor(hash(h * 977 + 3) * kinds.length)] : NO_ARROW;
  let word = -1;
  if (hash(h * 613 + 7) < 0.5) {
    const turnOnly = arrow === ARROW.left || arrow === ARROW.right;
    word = turnOnly ? ROAD_WORDS.indexOf('ONLY') : [0, 1, 2, 4][Math.floor(hash(h * 389 + 11) * 4)];
  }
  return arrow + 6 * (word + 1);
}
const OUT_LANES: number[] = [];
const hash = (v: number): number => {
  const x = Math.sin(v * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
};

/** A map's pads (car parks with bays, driveways). */
export interface PavingPad { x: number; z: number; rot: number; w: number; d: number; bays?: boolean }

/** The paving's geometry (`createIslandPaving`'s), for a graph, its pads, and whether its streets are the City's. */
/** How far each pad lies over the ones before it that it covers, m: a hair, as depth can't tell two at one height apart. */
export function padRises(pads: readonly PavingPad[]): number[] {
  const axes = pads.map((p) => [Math.cos(p.rot), -Math.sin(p.rot), Math.sin(p.rot), Math.cos(p.rot)]);
  const reach = (i: number, x: number, z: number): number =>
    (Math.abs(axes[i][0] * x + axes[i][1] * z) * pads[i].w + Math.abs(axes[i][2] * x + axes[i][3] * z) * pads[i].d) / 2;
  const apart = (i: number, j: number, x: number, z: number): boolean =>
    Math.abs((pads[i].x - pads[j].x) * x + (pads[i].z - pads[j].z) * z) >= reach(i, x, z) + reach(j, x, z);
  const rank: number[] = [];
  for (let i = 0; i < pads.length; i++) {
    rank[i] = 0;
    for (let j = 0; j < i; j++) {
      if (rank[j] >= rank[i] && ![axes[i], axes[j]].some((a) => apart(i, j, a[0], a[1]) || apart(i, j, a[2], a[3]))) rank[i] = rank[j] + 1;
    }
  }
  return rank.map((r) => r * 0.0005);
}

export const buildPavingGeometry = (g: RoadGraph, pads: readonly PavingPad[], city: boolean): Builder => allAtOnce(pavingSteps(g, pads, city));

/** {@link buildPavingGeometry} in small steps. */
export function* pavingSteps(g: RoadGraph, pads: readonly PavingPad[], city: boolean): Steps<Builder> {
  const b = new Builder();
  const P: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
  const none = NONE;
  const stations: number[] = [];

  for (let e = 0; e < g.edges.length; e++) {
    if (e % 8 === 7) yield 'the paving: roads';
    const E = g.edges[e];
    // A bridge or an overpass is drawn on its deck (`buildDecks`).
    if (E.deck) continue;
    const ra = g.nodes[E.a].radius;
    const rb = g.nodes[E.b].radius;
    const armA = city ? armOf(g, e, E.a) : null;
    const armB = city ? armOf(g, e, E.b) : null;
    const s0 = armA ? Math.min(kerbIn(armA, 'right'), kerbIn(armA, 'left')) : Math.max(0, ra - 1);
    const s1 = E.length - (armB ? Math.min(kerbIn(armB, 'right'), kerbIn(armB, 'left')) : Math.max(0, rb - 1));
    const hw = E.width / 2;
    const flags = (E.kind === 'causeway' ? ROAD_CAUSEWAY : 0) | (E.oneway !== 0 ? ROAD_ONE_WAY : 0) | (E.access === 'pedestrian' ? ROAD_PEDESTRIAN : 0) | ((STYLE_OF[E.kind] ?? 0) * ROAD_STYLE);
    const p1 = [hw, E.median, E.lanes, flags];
    const stopA = ra > 0 && g.drivable(e * 2 + 1) ? ra + stopLineBack(g, e * 2 + 1) : -1;
    const stopB = rb > 0 && g.drivable(e * 2) ? E.length - rb - stopLineBack(g, e * 2) : -1;
    const p2 = [stopA, stopB, crosswalkS(g, e, E.a), crosswalkS(g, e, E.b)];
    if (city) {
      const legendA = armA ? laneLegend(g, e, E.a, armA.reach) : NO_ARROW;
      const legendB = armB ? laneLegend(g, e, E.b, armB.reach) : NO_ARROW;
      b.marks = [armA ? armA.reach : -1, armB ? E.length - armB.reach : -1, legendA + 64 * legendB, e % 4096];
    }
    const isCityStreet = city && E.median < 0.1 && E.kind !== 'causeway' && E.access !== 'pedestrian';
    b.on(city && !isCityStreet ? L_ROAD_OTHER : L_ROAD);
    let prevL = -1, prevR = -1;
    for (const s of ribbonStations(g, e, s0, s1, stations)) {
      g.centre(e, s, P);
      const rx = -P.tz, rz = P.tx;
      const L = b.vert(P.x - rx * hw, Y_PAVE, P.z - rz * hw, K_ROAD, -hw, s, p1, p2);
      const R = b.vert(P.x + rx * hw, Y_PAVE, P.z + rz * hw, K_ROAD, hw, s, p1, p2);
      if (prevL >= 0) b.quad(prevL, prevR, R, L);
      prevL = L;
      prevR = R;
    }
    b.marks = NONE;
    if (E.kind === 'causeway' || ruralRoad(E.kind)) continue;
    b.on(L_WALK);
    for (const side of [-1, 1]) {
      const w0 = armA ? walkFrom(armA, side > 0 ? 'right' : 'left') : s0;
      const w1 = E.length - (armB ? walkFrom(armB, side > 0 ? 'left' : 'right') : E.length - s1);
      let prevIn = -1, prevOut = -1;
      for (const s of ribbonStations(g, e, w0, w1, stations)) {
        g.centre(e, s, P);
        const rx = -P.tz * side, rz = P.tx * side;
        const kerb = b.vert(P.x + rx * hw, Y_PAVE, P.z + rz * hw, K_WALK, 0, s, none, none);
        const out = b.vert(P.x + rx * (hw + SIDEWALK_W), Y_PAVE, P.z + rz * (hw + SIDEWALK_W), K_WALK, SIDEWALK_W, s, none, none);
        if (prevIn >= 0) {
          b.tri(prevIn, kerb, out);
          b.tri(prevIn, out, prevOut);
        }
        prevIn = kerb;
        prevOut = out;
      }
    }
  }

  yield 'the paving: roads';
  const arms = city ? junctionArms(g) : null;
  for (let n = 0; n < g.nodes.length; n++) {
    if (n % 8 === 0) yield 'the paving: junctions';
    const N = g.nodes[n];
    if (N.radius <= 0) continue;
    const causeway = N.edges.some((e) => g.edges[e].kind === 'causeway');
    const road: number[] = [];
    const walk: number[] = [];
    for (const e of N.edges) {
      const E = g.edges[e];
      const d = Math.min(N.radius, E.length / 2);
      g.centre(e, E.a === n ? d : E.length - d, P);
      const hw = E.width / 2;
      const ww = E.deck || ruralRoad(E.kind) ? hw : hw + SIDEWALK_W;
      for (const side of [-1, 1]) {
        road.push(P.x - P.tz * hw * side, P.z + P.tx * hw * side);
        walk.push(P.x - P.tz * ww * side, P.z + P.tx * ww * side);
      }
    }
    const jp1 = [0, 0, 0, junctionStyle(g, n) * ROAD_STYLE];
    const fan = (pts: number[], kind: number, u: number) => {
      const hull = convexHull(pts);
      const p1 = kind === K_JUNCTION ? jp1 : none;
      const c = b.vert(N.x, Y_PAVE, N.z, kind, u, 0, p1, none);
      const ring = [];
      for (let k = 0; k < hull.length; k += 2) ring.push(b.vert(hull[k], Y_PAVE, hull[k + 1], kind, u, k, p1, none));
      for (let k = 0; k < ring.length; k++) b.idx.push(c, ring[(k + 1) % ring.length], ring[k]);
    };
    const junction = arms?.[n];
    if (junction && !causeway) {
      b.on(L_FILL);
      fan(walk, K_WALK, SIDEWALK_W);
      cityJunction(b, g, n, junction);
      continue;
    }
    b.on(L_WALK);
    if (!causeway) fan(walk, K_WALK, SIDEWALK_W);
    b.on(L_JUNCTION);
    fan(road, K_JUNCTION, 0);
  }

  b.on(L_PAD);
  const rises = padRises(pads);
  for (const [i, p] of pads.entries()) {
    const s = Math.sin(p.rot), c = Math.cos(p.rot);
    const kind = p.bays ? K_PARK : K_DRIVE;
    const pr = [p.w / 2, p.d / 2, 0, 0];
    const corner = (u: number, v: number) => b.vert(p.x + c * u + s * v, Y_PAVE + rises[i], p.z - s * u + c * v, kind, u, v, pr, none);
    const v0 = corner(-p.w / 2, -p.d / 2);
    const v1 = corner(p.w / 2, -p.d / 2);
    const v2 = corner(p.w / 2, p.d / 2);
    const v3 = corner(-p.w / 2, p.d / 2);
    b.idx.push(v0, v2, v1, v0, v3, v2);
  }
  yield 'the paving: pads';
  return b;
}

/**
 * Mark the junction discs whose paved roads are all highways, so they are drawn in the highway's pavement and not the
 * town's asphalt: `aStops.x` 1, which nothing else reads on a junction. After the geometry, which is the original's.
 */
export function markHighwayJunctions(b: Builder, g: RoadGraph): void {
  const highway = new Map<string, boolean>();
  for (const n of g.nodes) {
    const paved = n.edges.map((e) => g.edges[e].kind).filter((k) => k !== 'gravel' && k !== 'dirt');
    highway.set(Math.fround(n.x) + ',' + Math.fround(n.z), paved.length > 0 && paved.every((k) => k === 'highway'));
  }
  // Each disc is a fan: its middle (on the node), then its rim.
  let on = false;
  for (let i = 0; i < b.pos.length / 3; i++) {
    if (b.a0[i * 4] !== K_JUNCTION) continue;
    on = highway.get(Math.fround(b.pos[i * 3]) + ',' + Math.fround(b.pos[i * 3 + 2])) ?? on;
    if (on) b.a2[i * 4] = 1;
  }
}

/**
 * The map's kerbs, for the engine's kerb stones (`createKerbs`): both sides of every street in town, round the City's
 * corners and along the boulevards' medians, flush at crossings and driveways, broken where another road runs over.
 * `stretch`: the longest straight between two points, m, so that on hills they follow the land.
 */
export const pavingKerbs = (g: RoadGraph, pads: readonly PavingPad[], city: boolean, painted?: (x: number, z: number) => boolean, stretch = Infinity): KerbLine[] => allAtOnce(pavingKerbSteps(g, pads, city, painted, stretch));

/** {@link pavingKerbs} in small steps. */
export function* pavingKerbSteps(g: RoadGraph, pads: readonly PavingPad[], city: boolean, painted: (x: number, z: number) => boolean = () => false, stretch = Infinity): Steps<KerbLine[]> {
  const lines: KerbLine[] = [];
  const P: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
  const CELL = 16;
  const cellOf = (i: number, j: number): number => i * 0x100000 + j;
  const roads = new Map<number, number[]>();
  for (const [e, E] of g.edges.entries()) {
    if (E.deck) continue;
    if (e % 16 === 15) yield 'kerb lines';
    for (let s = 0; s <= E.length; s += 2) {
      g.centre(e, s, P);
      const key = cellOf(Math.floor(P.x / CELL), Math.floor(P.z / CELL));
      const list = roads.get(key);
      if (list) list.push(P.x, P.z, e);
      else roads.set(key, [P.x, P.z, e]);
    }
  }
  const onRoad = (x: number, z: number, own: number): boolean => {
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let i = cx - 1; i <= cx + 1; i++) {
      for (let j = cz - 1; j <= cz + 1; j++) {
        const list = roads.get(cellOf(i, j));
        if (!list) continue;
        for (let k = 0; k < list.length; k += 3) {
          if (list[k + 2] === own) continue;
          const reach = g.edges[list[k + 2]].width / 2 - 0.15;
          if ((list[k] - x) ** 2 + (list[k + 1] - z) ** 2 < reach * reach) return true;
        }
      }
    }
    return false;
  };
  const drives = pads.map((p) => ({ x: p.x, z: p.z, s: Math.sin(p.rot), c: Math.cos(p.rot), w: p.w / 2, d: p.d / 2 }));
  const atDrive = (x: number, z: number): number => {
    let drop = 0;
    for (const p of drives) {
      const dx = x - p.x, dz = z - p.z;
      const out = Math.max(Math.abs(p.c * dx - p.s * dz) - p.w, Math.abs(p.s * dx + p.c * dz) - p.d);
      drop = Math.max(drop, Math.min(1, 1 - (out - 0.2) / 0.7));
    }
    return drop;
  };
  const half = city ? CITY_CROSSWALK_HALF : CROSSWALK_HALF;

  for (let e = 0; e < g.edges.length; e++) {
    const E = g.edges[e];
    if (E.deck || E.kind === 'causeway' || ruralRoad(E.kind)) continue;
    yield 'kerb lines';
    const armA = city ? armOf(g, e, E.a) : null;
    const armB = city ? armOf(g, e, E.b) : null;
    const crossings = [crosswalkS(g, e, E.a), crosswalkS(g, e, E.b)].filter((s) => s > 0);
    const lay = (side: 1 | -1, offset: number, inward: boolean, s0: number, s1: number, taperA: boolean, taperB: boolean) => {
      let points: KerbPoint[] = [];
      // The heading and paint where the last kept point was laid.
      let hx = 0, hz = 0, paint = false;
      const flush = () => {
        if (points.length > 1) lines.push({ points, side: (inward ? -side : side) as 1 | -1 });
        points = [];
      };
      const n = Math.max(1, Math.round((s1 - s0) / 0.5));
      for (let i = 0; i <= n; i++) {
        const s = s0 + ((s1 - s0) * i) / n;
        g.centre(e, s, P);
        const x = P.x - P.tz * offset * side, z = P.z + P.tx * offset * side;
        if (onRoad(x, z, e)) {
          flush();
          continue;
        }
        let drop = atDrive(x, z);
        for (const c of crossings) drop = Math.max(drop, Math.min(1, 1 - (Math.abs(s - c) - half) / 0.8));
        if (taperA) drop = Math.max(drop, 1 - (s - s0) / 0.8);
        if (taperB) drop = Math.max(drop, 1 - (s1 - s) / 0.8);
        drop = Math.max(0, drop);
        // A point only where the height, the heading or the paint turns.
        const red = painted(x, z);
        const last = points.length;
        const bent = P.tx * hx + P.tz * hz < 0.9985 || red !== paint;
        if (last > 1 && !bent && points[last - 1].drop === drop && points[last - 2].drop === drop && Math.hypot(points[last - 2].x - x, points[last - 2].z - z) <= stretch) points[last - 1] = { x, z, drop };
        else {
          points.push({ x, z, drop });
          if (bent) {
            hx = P.tx;
            hz = P.tz;
            paint = red;
          }
        }
      }
      flush();
    };
    if (E.length < 3) continue;
    for (const side of [-1, 1] as const) {
      const s0 = armA ? walkFrom(armA, side > 0 ? 'right' : 'left') : Math.max(0, g.nodes[E.a].radius - 1);
      const s1 = E.length - (armB ? walkFrom(armB, side > 0 ? 'left' : 'right') : Math.max(0, g.nodes[E.b].radius - 1));
      if (s1 - s0 > 1) lay(side, E.width / 2, false, s0, s1, !armA, !armB);
      if (E.median > 0.1 && E.oneway === 0 && s1 - s0 > 4) lay(side, E.median / 2, true, s0 + 1, s1 - 1, true, true);
    }
  }
  if (!city) return lines;
  const q = { x: 0, z: 0 };
  junctionArms(g).forEach((arms, n) => {
    if (!arms || g.nodes[n].edges.some((e) => g.edges[e].kind === 'causeway')) return;
    for (const a of arms) {
      const c = a.right;
      if (!c || c.r <= 0) continue;
      const points: KerbPoint[] = [];
      for (let k = 0; k <= ROUND_STEPS; k++) {
        roundPoint(c, k / ROUND_STEPS, q);
        points.push({ x: q.x, z: q.z, drop: Math.max(0, atDrive(q.x, q.z)) });
      }
      const o = outerCorner(c, SIDEWALK_W, { x: 0, z: 0 });
      const m = points[ROUND_STEPS / 2], f = points[0], l = points[ROUND_STEPS];
      const right = -(l.z - f.z) * (o.x - m.x) + (l.x - f.x) * (o.z - m.z);
      lines.push({ points, side: right > 0 ? 1 : -1 });
    }
  });
  return lines;
}

/** A city junction: the box, the asphalt out to each corner's round, the sidewalk round it (`cityJunction`). */
function cityJunction(b: Builder, g: RoadGraph, n: number, arms: readonly Arm[]): void {
  const N = g.nodes[n];
  const none = NONE;
  const ring: number[] = [];
  for (const a of arms) {
    for (const side of ['left', 'right'] as const) {
      const c = side === 'right' ? a.right : a.left;
      const s = side === 'right' ? 1 : -1;
      const x = c ? c.cx : N.x + a.dx * a.reach - a.dz * a.hw * s;
      const z = c ? c.cz : N.z + a.dz * a.reach + a.dx * a.hw * s;
      ring.push(b.vert(x, Y_PAVE, z, K_JUNCTION, 0, 0, none, none));
    }
  }
  b.on(L_JUNCTION);
  const mid = b.vert(N.x, Y_PAVE, N.z, K_JUNCTION, 0, 0, none, none);
  for (let k = 0; k < ring.length; k++) b.tri(mid, ring[k], ring[(k + 1) % ring.length]);
  const p = { x: 0, z: 0 };
  for (const a of arms) {
    const c = a.right;
    if (!c || c.r <= 0) continue;
    b.on(L_JUNCTION);
    const apex = b.vert(c.cx, Y_PAVE, c.cz, K_JUNCTION, 0, 0, none, none);
    const round: number[] = [];
    for (let k = 0; k <= ROUND_STEPS; k++) {
      roundPoint(c, k / ROUND_STEPS, p);
      round.push(b.vert(p.x, Y_PAVE, p.z, K_JUNCTION, 0, 0, none, none));
    }
    for (let k = 0; k < ROUND_STEPS; k++) b.tri(apex, round[k], round[k + 1]);
    b.on(L_WALK);
    const q = outerCorner(c, SIDEWALK_W, { x: 0, z: 0 });
    const arc = (c.r * (Math.PI - c.phi)) / ROUND_STEPS;
    let prev = -1, prevX = 0, prevZ = 0;
    for (let k = 0; k <= ROUND_STEPS; k++) {
      roundPoint(c, k / ROUND_STEPS, p);
      const kerb = b.vert(p.x, Y_PAVE, p.z, K_WALK, 0, k * arc, none, none);
      if (prev >= 0) {
        const u = Math.hypot(q.x - (p.x + prevX) / 2, q.z - (p.z + prevZ) / 2);
        const corner = b.vert(q.x, Y_PAVE, q.z, K_WALK, u, (k - 0.5) * arc, none, none);
        b.tri(corner, prev, kerb);
      }
      prev = kerb;
      prevX = p.x;
      prevZ = p.z;
    }
  }
}

/** Convex hull of points (x0, z0, x1, z1, ...), anticlockwise in (x, z) (Andrew's monotone chain). */
export function convexHull(pts: readonly number[]): number[] {
  const idx: number[] = [];
  for (let i = 0; i < pts.length / 2; i++) idx.push(i);
  idx.sort((a, b) => pts[a * 2] - pts[b * 2] || pts[a * 2 + 1] - pts[b * 2 + 1]);
  const cross = (o: number, a: number, b: number) =>
    (pts[a * 2] - pts[o * 2]) * (pts[b * 2 + 1] - pts[o * 2 + 1]) - (pts[a * 2 + 1] - pts[o * 2 + 1]) * (pts[b * 2] - pts[o * 2]);
  const lower: number[] = [];
  for (const i of idx) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], i) <= 0) lower.pop();
    lower.push(i);
  }
  const upper: number[] = [];
  for (let k = idx.length - 1; k >= 0; k--) {
    const i = idx[k];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], i) <= 0) upper.pop();
    upper.push(i);
  }
  const out: number[] = [];
  for (const i of [...lower.slice(0, -1), ...upper.slice(0, -1)]) out.push(pts[i * 2], pts[i * 2 + 1]);
  return out;
}

// ---- Decks, flat (islandDecks.ts) ----

/** The parapets' width and height, m (`world/decks.ts`). */
const PARAPET_W = 0.5;
const PARAPET_H = 0.9;
const SHADE_TOP = 1.08;
const SHADE_INNER = 0.95;
const SHADE_FASCIA = 0.62;

/** The decks' roads and parapets into `b` (the original's `createIslandDecks`, at ground level). */
export function buildDecks(b: Builder, g: RoadGraph): void {
  if (g.raised.length === 0) return;
  b.on(g.cityStreets ? L_DECK : L_JUNCTION);
  const P: Pose = { x: 0, z: 0, tx: 0, tz: 1 };
  const none = [0, 0, 0, 0];
  const STEP = 2;
  for (const e of g.raised) {
    const E = g.edges[e];
    const ra = g.nodes[E.a].radius;
    const rb = g.nodes[E.b].radius;
    const s0 = Math.max(0, ra - 1);
    const s1 = E.length - Math.max(0, rb - 1);
    const hw = E.width / 2;
    const p1 = [hw, E.median, E.lanes, E.oneway !== 0 ? 2 : 0];
    const stopA = ra > 0 && g.drivable(e * 2 + 1) ? ra + stopLineBack(g, e * 2 + 1) : -1;
    const stopB = rb > 0 && g.drivable(e * 2) ? E.length - rb - stopLineBack(g, e * 2) : -1;
    const p2 = [stopA, stopB, crosswalkS(g, e, E.a), crosswalkS(g, e, E.b)];
    const n = Math.max(2, Math.ceil((s1 - s0) / STEP) + 1);
    let prev: number[] | null = null;
    for (let i = 0; i < n; i++) {
      const s = s0 + ((s1 - s0) * i) / (n - 1);
      g.centre(e, s, P);
      const y = Y_PAVE + 0.025;
      // Parapets where the deck is up (flat here: they stand where the original's stand over its gap).
      const lift = Math.min(1, Math.max(0, (g.heightAt(e, s) - 0.6) / 1.2));
      const top = y + PARAPET_H * lift * Math.min(1, Math.max(0, Math.min(s - ra, E.length - rb - s) / 1.5));
      const rx = -P.tz, rz = P.tx;
      const at = (off: number) => [P.x + rx * off, P.z + rz * off] as const;
      const [lx, lz] = at(-hw);
      const [qx, qz] = at(hw);
      const cur: number[] = [b.vert(lx, y, lz, K_ROAD, -hw, s, p1, p2), b.vert(qx, y, qz, K_ROAD, hw, s, p1, p2)];
      for (const side of [-1, 1]) {
        const [ix, iz] = at(side * hw);
        const [ox, oz] = at(side * (hw + PARAPET_W));
        const inX = -rx * side, inZ = -rz * side;
        cur.push(
          b.vert(ix, y, iz, K_CONCRETE, 0, s, none, none, inX, 0, inZ, SHADE_INNER),
          b.vert(ix, top, iz, K_CONCRETE, PARAPET_H, s, none, none, inX, 0, inZ, SHADE_INNER),
          b.vert(ix, top, iz, K_CONCRETE, 0, s, none, none, 0, 1, 0, SHADE_TOP),
          b.vert(ox, top, oz, K_CONCRETE, PARAPET_W, s, none, none, 0, 1, 0, SHADE_TOP),
          b.vert(ox, top, oz, K_CONCRETE, top, s, none, none, -inX, 0, -inZ, SHADE_FASCIA),
          b.vert(ox, 0, oz, K_CONCRETE, 0, s, none, none, -inX, 0, -inZ, SHADE_FASCIA),
        );
      }
      if (prev) {
        const p = prev;
        facing(b, p[0], p[1], cur[1], cur[0]);
        for (let o = 2; o < cur.length; o += 2) facing(b, p[o], p[o + 1], cur[o + 1], cur[o]);
      }
      prev = cur;
    }
  }
}

function facing(B: Builder, a: number, b: number, c: number, d: number): void {
  const p = B.pos;
  const ux = p[b * 3] - p[a * 3], uy = p[b * 3 + 1] - p[a * 3 + 1], uz = p[b * 3 + 2] - p[a * 3 + 2];
  const vx = p[c * 3] - p[a * 3], vy = p[c * 3 + 1] - p[a * 3 + 1], vz = p[c * 3 + 2] - p[a * 3 + 2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const dot = nx * B.nrm[a * 3] + ny * B.nrm[a * 3 + 1] + nz * B.nrm[a * 3 + 2];
  if (dot >= 0) B.quad(a, b, c, d);
  else B.quad(a, d, c, b);
}

// ---- The material: the original's PAVING_GLSL, CITY_STREETS_GLSL and ROAD_MARKS_GLSL in TSL ----

/** The road words' 5×7 pixels (`pixelFont.ts`), a texel per pixel: word w's rows at y = w·7 + row, x = column. */
function wordInkTexture(glyph: (ch: string) => readonly number[]): THREE.DataTexture {
  const W = 24, H = ROAD_WORDS.length * 7;
  const data = new Uint8Array(W * H * 4);
  ROAD_WORDS.forEach((word, wi) => {
    for (let li = 0; li < word.length; li++) {
      const rows = glyph(word[li]);
      for (let row = 0; row < 7; row++) {
        for (let bit = 0; bit < 5; bit++) {
          if ((rows[row] >> (4 - bit)) & 1) data[((wi * 7 + row) * W + li * 6 + bit) * 4] = 255;
        }
      }
    }
  });
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.minFilter = tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/** Per-cell district facts for the city's sidewalks (`urbanCells`): R the paving style (PAVINGS), G the district (DISTRICTS). */
export interface PavingZones {
  tex: THREE.DataTexture;
  minX: number;
  minZ: number;
  cell: number;
  cols: number;
  rows: number;
  /** The buildings' contact shadows over the square (minX, minZ, side), or null. */
  ao: THREE.DataTexture | null;
  aoInfo: [number, number, number];
}

export interface PavingOptions {
  /** Port Sterling uses its driveway pads as loading aprons. */
  quay?: boolean;
  /** City streets (a map with city lots): the grid City's markings. */
  city: boolean;
  /** Country roads present (Northridge). */
  country: boolean;
  /** The city's district paving and contact shadows (city maps only). */
  zones: PavingZones | null;
  /** A glyph's 7 rows of 5 bits (`pixelFont.ts`). */
  glyph: (ch: string) => readonly number[];
  /** Active renderer backend: enables zero-AST native WGSL/GLSL pure-math helpers for fast shader builds. */
  backend?: 'webgpu' | 'webgl';
  /** Whether the map has any road with a planted median (`E.median > 0.1`): skips `islandGrass` in road/deck shaders when false. */
  hasMedian?: boolean;
  /** Phone and low: snow glitters in one layer instead of two. */
  phone?: boolean;
  /** Painted layer over layer, with no depth of its own (`Builder.steps`). */
  painted?: boolean;
  /** Per-town reacting ground map: carves tire/boot tracks through fresh snow on paved roads only (dry roads untouched). */
  reactGround?: ReactingGround | null;
  /**
   * Tell the reflections (`pipeline.setSsr`) how the wet asphalt mirrors: `userData.reflectivity` and `ssrRoughness`, from
   * the same puddles as the paint. Only a pre-pass with the reflections in it reads them: no other level's shaders change.
   */
  wetSsr?: boolean;
}

/** Paving depth test: `LessEqualDepth` on desktop tiers (matches `prePass` depth) and `painted`; `LessDepth` on Phone/Low. */
export function pavingDepthFunc(painted: boolean, phone: boolean): THREE.DepthModes {
  return painted || !phone ? THREE.LessEqualDepth : THREE.LessDepth;
}

/** Re-apply paving `depthFunc` on a tier swap, bumping `version` only when it changes so Phone stays untouched. */
export function applyPavingDepthFunc(materials: readonly THREE.Material[], painted: boolean, phone: boolean): boolean {
  const next = pavingDepthFunc(painted, phone);
  let changed = false;
  for (const mat of materials) {
    if (mat.depthFunc !== next) {
      mat.depthFunc = next;
      mat.needsUpdate = true;
      changed = true;
    }
  }
  return changed;
}

/** The paving's material (`pavingMaterial`), painted from each vertex's kind and road coordinates. */
export function pavingMaterial(opts: PavingOptions): THREE.MeshStandardNodeMaterial {
  return buildPavingMaterial(opts, 'all');
}

/**
 * Split paving materials for multi-material rendering (`Builder.splitGroups`):
 * - `[0]` sidewalks, junction fills, car parks and driveways (`curbside-paving-walks`),
 * - `[1]` primary roads & junctions (`curbside-paving-streets` on city maps, `curbside-paving-roads` elsewhere),
 * - `[2]` causeways, boulevards, pedestrian streets & decks (`curbside-paving-decks`, city maps only).
 * Keeps exact bottom-up layer order while splitting the monolithic shader into small fast-compiling materials.
 */
export function pavingMaterials(opts: PavingOptions): THREE.MeshStandardNodeMaterial[] {
  if (opts.city) {
    return [
      buildPavingMaterial(opts, 'walks'),
      buildPavingMaterial(opts, 'streets'),
      buildPavingMaterial(opts, 'decks'),
    ];
  }
  return [buildPavingMaterial(opts, 'walks'), buildPavingMaterial(opts, 'roads')];
}

const gArrowFn = Fn(([u, v, kind, px]: [N, N, N, N]) => {
  const straight = kind.equal(0).or(kind.greaterThanEqual(3));
  const s = select(kind.equal(1).or(kind.equal(3)), float(-1), float(1));
  const shaftTop = select(straight, float(3), float(1.95));
  const cover = ubBand(u, -0.15, 0.15, px).mul(ubBand(v, 0, shaftTop, px)).toVar();
  If(straight, () => {
    cover.assign(max(cover, ubBand(v, 3, 4.5, px).mul(ubBand(abs(u).sub(float(4.5).sub(v).mul(0.45)), -9, 0, px))));
  });
  If(kind.notEqual(0), () => {
    const su = u.mul(s);
    cover.assign(max(cover, ubBand(su, -0.15, 0.75, px).mul(ubBand(v, 1.65, 1.95, px))));
    cover.assign(max(cover, ubBand(su, 0.75, 1.75, px).mul(ubBand(abs(v.sub(1.8)).sub(float(1.75).sub(su).mul(0.62)), -9, 0, px))));
  });
  return cover;
}).setLayout({
  name: 'islArrow',
  type: 'float',
  inputs: [
    { name: 'u', type: 'float' },
    { name: 'v', type: 'float' },
    { name: 'kind', type: 'float' },
    { name: 'px', type: 'float' },
  ],
});

/** DISTRICTS: downtown 0, oldtown 1, arts 2, industrial 3, residential 4. */
const gStyledCrossingFn = Fn(([district, k, zebra, inBox, white, wear]: [N, N, N, N, N, N]) => {
  const fade = min(wear.mul(0.62), 1);
  const m6 = mod(k, 6);
  const m2 = mod(k, 2);
  const rainbow = select(m6.lessThan(0.5), srgb(0.95, 0.22, 0.45), select(m6.lessThan(1.5), srgb(1, 0.55, 0.15), select(m6.lessThan(2.5), srgb(1, 0.85, 0.2),
    select(m6.lessThan(3.5), srgb(0.3, 0.8, 0.4), select(m6.lessThan(4.5), srgb(0.2, 0.7, 0.95), srgb(0.6, 0.35, 0.9))))));
  const col = select(abs(district.sub(2)).lessThan(0.5), rainbow,
    select(abs(district.sub(3)).lessThan(0.5), select(m2.lessThan(0.5), srgb(0.95, 0.75, 0.1), white),
      select(abs(district.sub(1)).lessThan(0.5), mix(srgb(0.6, 0.22, 0.16), srgb(0.9, 0.84, 0.7), zebra),
        select(abs(district).lessThan(0.5), select(m2.lessThan(0.5), white, srgb(0.2, 0.85, 0.95)), select(m2.lessThan(0.5), white, srgb(0.55, 0.75, 0.95))))));
  const cover = select(abs(district.sub(1)).lessThan(0.5), inBox, zebra);
  return vec4(mix(col, white, 0.3), cover.mul(fade));
}).setLayout({
  name: 'islStyledCrossing',
  type: 'vec4',
  inputs: [
    { name: 'district', type: 'float' },
    { name: 'k', type: 'float' },
    { name: 'zebra', type: 'float' },
    { name: 'inBox', type: 'float' },
    { name: 'white', type: 'vec3' },
    { name: 'wear', type: 'float' },
  ],
});

/** Laid-out pure-math helper for `asphalt` road patches, wheel tracks, manhole and trench. */
const asphaltPatchAndManholeFn = Fn(([cIn, absA, absB, b, laneB, px, fineFade, segId, mid]: [N, N, N, N, N, N, N, N, N]) => {
  const c = vec3(cIn).toVar();
  const h = ubHash(vec2(segId, 3)).toVar();
  const lane = sign(ubHash(vec2(segId, 5)).sub(0.5)).mul(laneB);
  const pa = absA.sub(h.mul(12).add(14));
  const pd = abs(vec2(pa, b.sub(lane))).sub(vec2(h.mul(2).add(1.8), 1.4));
  const edge = max(pd.x, pd.y).toVar();
  const has = step(h, 0.7).toVar();
  const repair = float(1).sub(smoothstep(px.negate(), px, edge)).mul(has);
  const seam = float(1).sub(smoothstep(0, px.add(0.03), abs(edge))).mul(has);
  c.assign(mix(c, c.mul(select(h.greaterThan(0.35), float(0.88), float(1.09))), repair));
  c.mulAssign(float(1).sub(seam.mul(0.16)));
  const wheel = ubLine(abs(absB.sub(laneB)).sub(0.82), 0.32, 0.25);
  c.mulAssign(float(1).sub(wheel.mul(0.07)));
  const mh = vec2(absA.sub(ubHash(vec2(segId, 11)).mul(10).add(18)), b.add(select(h.greaterThan(0.5), laneB, laneB.negate())));
  const md = length(mh).toVar();
  const cover = float(1).sub(smoothstep(float(0.36).sub(px), px.add(0.36), md));
  const rim = ubLine(md.sub(0.36), 0.04, px);
  const grooves = ubLine(fract(md.mul(9)).sub(0.5), 0.18, 0.2).mul(fineFade);
  c.assign(mix(c, srgb(0.27, 0.27, 0.28).mul(float(1).sub(grooves.mul(0.2))), cover));
  c.mulAssign(float(1).sub(rim.mul(0.35)));
  const th = ubHash(vec2(segId, 23)).toVar();
  const across = laneB.mul(2).sub(0.4).toVar();
  If(th.lessThan(0.4), () => {
    const ta = absA.sub(th.mul(40).add(13.5)).toVar();
    const trench = ubBand(ta, -0.45, 0.45, px).mul(step(absB, across));
    c.assign(mix(c, srgb(0.2, 0.21, 0.22).mul(mid.mul(0.1).add(0.95)), trench));
    c.mulAssign(float(1).sub(ubLine(abs(ta).sub(0.45), 0.025, px).mul(step(absB, across)).mul(0.2)));
  });
  return c;
}).setLayout({
  name: 'islAsphaltDetail',
  type: 'vec3',
  inputs: [
    { name: 'cIn', type: 'vec3' },
    { name: 'absA', type: 'float' },
    { name: 'absB', type: 'float' },
    { name: 'b', type: 'float' },
    { name: 'laneB', type: 'float' },
    { name: 'px', type: 'float' },
    { name: 'fineFade', type: 'float' },
    { name: 'segId', type: 'float' },
    { name: 'mid', type: 'float' },
  ],
});

/** Laid-out pure-math helper for `cityStreet` approach coordinates: returns vec4(a, aa, stopAA, lineFrom). */
const cityStreetCoordsFn = Fn(([v, aMarks, aStops]: [N, N, N]) => {
  const aaA = select(aMarks.x.greaterThanEqual(0), v.sub(aMarks.x).add(8), float(1e4)).toVar();
  const aaB = select(aMarks.y.greaterThanEqual(0), aMarks.y.sub(v).add(8), float(1e4)).toVar();
  const nearA = aaA.lessThanEqual(aaB).toVar();
  const aa = min(aaA, aaB).toVar();
  const a = select(nearA, aa, aa.negate());
  const hasCrossing = step(0, select(nearA, aStops.z, aStops.w));
  const stopV = select(nearA, aStops.x, aStops.y).toVar();
  const stopAA = select(stopV.greaterThan(0), select(nearA, stopV.sub(aMarks.x).add(8), aMarks.y.sub(stopV).add(8)), float(-1)).toVar();
  const lineFrom = max(select(hasCrossing.greaterThan(0.5), float(12.4), float(8.4)), stopAA.add(0.5));
  return vec4(a, aa, stopAA, lineFrom);
}).setLayout({
  name: 'islCityStreetCoords',
  type: 'vec4',
  inputs: [
    { name: 'v', type: 'float' },
    { name: 'aMarks', type: 'vec4' },
    { name: 'aStops', type: 'vec4' },
  ],
});

/** Laid-out pure-math helper for `cityStreet` centre lines, dashes, stop bar, and zebra stripes. */
const cityStreetLinesFn = Fn(([u, v, b, hw, lanes, oneWay, aa, av, px, edgeIn, hasCrossing, stopAA, lineFrom, incoming]: [N, N, N, N, N, N, N, N, N, N, N, N, N, N]) => {
  const laneW = hw.div(lanes).mul(oneWay.add(1)).toVar();
  const centre = float(0).toVar();
  const dashes = float(0).toVar();
  If(oneWay.greaterThan(0.5), () => {
    const k = fract(u.add(hw).div(laneW).add(0.5)).sub(0.5).mul(laneW);
    const acrossL = u.add(hw).div(laneW);
    dashes.assign(ubLine(k, 0.07, px).mul(step(0.5, acrossL)).mul(step(acrossL, lanes.sub(0.5))));
  }).Else(() => {
    centre.assign(ubLine(b.sub(0.13), 0.065, px).add(ubLine(b.add(0.13), 0.065, px)).mul(step(lineFrom, aa)));
    dashes.assign(select(lanes.greaterThan(1.5), ubLine(abs(b).sub(laneW), 0.07, px).mul(step(abs(b), hw.sub(laneW.mul(0.5)))), float(0)));
  });
  dashes.mulAssign(step(0.55, fract(v.div(7))).mul(step(lineFrom, aa)));
  const stop = select(
    stopAA.greaterThan(0),
    ubLine(aa.sub(stopAA), 0.2, av).mul(select(oneWay.greaterThan(0.5), ubBand(b, edgeIn.negate(), edgeIn, px), ubBand(abs(b), 0.35, edgeIn, px))).mul(incoming),
    float(0),
  );
  const inBox = hasCrossing.mul(ubBand(aa, 8.8, 11.3, av)).mul(ubBand(abs(b), 0, edgeIn, px));
  const zebra = inBox.mul(ubLine(fract(b.add(edgeIn).div(1.2)).sub(0.27), 0.27, px.div(1.2)));
  return vec4(centre, dashes, stop, zebra);
}).setLayout({
  name: 'islCityStreetLines',
  type: 'vec4',
  inputs: [
    { name: 'u', type: 'float' },
    { name: 'v', type: 'float' },
    { name: 'b', type: 'float' },
    { name: 'hw', type: 'float' },
    { name: 'lanes', type: 'float' },
    { name: 'oneWay', type: 'float' },
    { name: 'aa', type: 'float' },
    { name: 'av', type: 'float' },
    { name: 'px', type: 'float' },
    { name: 'edgeIn', type: 'float' },
    { name: 'hasCrossing', type: 'float' },
    { name: 'stopAA', type: 'float' },
    { name: 'lineFrom', type: 'float' },
    { name: 'incoming', type: 'float' },
  ],
});

function buildPavingMaterial(opts: PavingOptions, mode: 'all' | 'walks' | 'roads' | 'streets' | 'decks'): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0 });
  mat.name = mode === 'all' ? 'curbside-island-paving' : `curbside-paving-${mode}`;
  mat.userData.prePassSkipColor = true;
  mat.depthWrite = !opts.painted;
  // `LessEqualDepth` on desktop tiers lets `scenePass` reuse `prePass`'s depth (`feat/depth-once-2`).
  // Phone/Low (and callers omitting `phone`) keep `LessDepth` for shader-book parity (`157/535`).
  mat.depthFunc = opts.painted || opts.phone === false ? THREE.LessEqualDepth : THREE.LessDepth;
  const wantCityStreet = opts.city && (mode === 'all' || mode === 'roads' || mode === 'streets');
  const wantNonCityRoads = mode === 'all' || mode === 'roads' || mode === 'decks';
  const wantRoads = mode !== 'walks';
  const ink = wantCityStreet ? wordInkTexture(opts.glyph) : null;
  const nat = pavingNativeFns(opts.backend);
  const rd = roadSurfaceDetailFns(opts.backend);
  const zones = opts.zones;
  const aSurf = attribute('aSurf', 'vec4') as N;
  const aRoad = attribute('aRoad', 'vec4') as N;
  const aStops = attribute('aStops', 'vec4') as N;
  const aMarks = attribute('aMarks', 'vec4') as N;
  const night = worldLight.night;
  const time = worldLight.time;
  const snowFree = opts.country ? float(1).sub(islandEnv.snow) : float(1);
  const camDelta = cameraPosition.sub(positionWorld);
  const camDist = length(camDelta);
  const viewDotN = clamp(camDelta.y.div(max(camDist, float(0.01))), float(0), float(1));
  /** The city streets' gloss at night (`pSheen`) and their puddles / markings / reflectors' light (`pGlow`). */
  const pSheen = property('float', mode === 'all' ? 'curbPaveSheen' : `curbPaveSheen_${mode}`);
  const pGlow = property('vec3', mode === 'all' ? 'curbPaveGlow' : `curbPaveGlow_${mode}`);
  /** Tire-track mask (0..1) on street lanes so tracks dry first and wet last with zero extra textures. */
  const pTire = float(0).toVar('curbPaveTire');
  /** Shade hint (0..1) from kerb walls for patchy drying (reuses existing geometry values). */
  const pShade = float(0).toVar('curbPaveShade');

  // --- roadMarksGlsl.ts ---
  const asphalt = (w: N, a: N, b: N, roadAxis: boolean, incoming: N, laneB: N, px: N, segId: N): N => {
    const big = ubNoise(w.mul(0.09));
    const mid = ubNoise(w.mul(0.7).add(13)).toVar();
    const fine = ubHash(floor(w.mul(9))).sub(0.5);
    const fineFade = float(1).sub(smoothstep(0.03, 0.09, px)).toVar();
    const c = srgb(0.3, 0.31, 0.33).mul(float(0.9).add(big.mul(0.16)).add(mid.mul(0.08)).add(fine.mul(0.09).mul(fineFade))).toVar();
    if (roadAxis) {
      const absA = abs(a).toVar();
      const absB = abs(b).toVar();
      c.assign((nat ? nat.asphaltDetail : asphaltPatchAndManholeFn)(c, absA, absB, b, laneB, px, fineFade, segId, mid));
      const wait = smoothstep(24, 13, absA).mul(ubLine(absB.sub(laneB), 0.55, 0.4)).mul(incoming);
      const drip = smoothstep(0.66, 0.9, ubNoise(vec2(a.mul(0.9), b.mul(2.2)).add(7))).mul(wait);
      c.mulAssign(float(1).sub(drip.mul(0.3)));
      const streak = ubLine(absB.sub(laneB), 0.35, 0.3).mul(smoothstep(0.45, 0.75, ubNoise(vec2(a.mul(0.18), b).add(segId))));
      c.mulAssign(float(1).sub(streak.mul(0.1)));
      If(ubHash(vec2(segId, 29)).lessThan(0.33), () => {
        const sn = ubNoise(w.mul(0.3).add(segId)).sub(0.5);
        const snake = float(1).sub(smoothstep(0.012, px.mul(0.4).add(0.024), abs(sn))).mul(smoothstep(0.55, 0.75, ubNoise(w.mul(0.12).add(50))));
        c.assign(mix(c, srgb(0.1, 0.1, 0.11), snake.mul(0.8)));
      });
    }
    const crackMask = smoothstep(0.7, 0.9, ubNoise(w.mul(0.05).add(3))).mul(float(1).sub(smoothstep(0.025, 0.055, px)));
    const n = ubNoise(w.mul(0.42).add(31)).sub(0.5);
    const crack = float(1).sub(smoothstep(0, px.mul(0.5).add(0.008), abs(n)));
    c.mulAssign(float(1).sub(crack.mul(crackMask).mul(0.25)));
    return c;
  };

  const WORD_LEN = ROAD_WORDS.map((w) => w.length);
  const gWord = (u: N, v: N, word: N, px: N): N => {
    const CW = 0.17, CH = 0.36;
    const len = select(word.equal(2), float(WORD_LEN[2]), float(4));
    const cols = len.mul(6).sub(1);
    const x = u.add(cols.mul(CW * 0.5)).div(CW).toVar();
    const inside = x.greaterThanEqual(0).and(v.greaterThanEqual(0)).and(x.lessThan(cols)).and(v.lessThan(7 * CH));
    const row = int(6).sub(int(v.div(CH)));
    const texel = ivec2(int(clamp(x, 0, 23)), int(word).mul(7).add(clamp(row, int(0), int(6))));
    const inked = (textureLoad(ink, texel) as N).r;
    return select(inside, mix(inked, 0.45, smoothstep(0.05, 0.14, px)), float(0));
  };

  const gArrow = (u: N, v: N, kind: N, px: N): N => (nat ? nat.arrow : gArrowFn)(float(u), float(v), float(kind), float(px));

  /** DISTRICTS: downtown 0, oldtown 1, arts 2, industrial 3, residential 4. */
  const gStyledCrossing = (district: N, k: N, zebra: N, inBox: N, white: N, wear: N): N =>
    (nat ? nat.styledCrossing : gStyledCrossingFn)(float(district), float(k), float(zebra), float(inBox), vec3(white), float(wear));

  // --- zones ---
  const zoneAt = (w: N): N => {
    if (!zones) return vec4(-1);
    const c = floor(w.sub(vec2(zones.minX, zones.minZ)).div(zones.cell));
    const inside = c.x.greaterThanEqual(0).and(c.y.greaterThanEqual(0)).and(c.x.lessThan(zones.cols)).and(c.y.lessThan(zones.rows));
    const t = (textureLoad(zones.tex, ivec2(clamp(c, vec2(0), vec2(zones.cols - 1, zones.rows - 1)))) as N).mul(255);
    return select(inside, vec4(t.r, t.g, 1, 0), vec4(-1, -1, 0, 0));
  };
  const pAo = (w: N): N => (zones?.ao ? texture(zones.ao, w.sub(vec2(zones.aoInfo[0], zones.aoInfo[1])).div(zones.aoInfo[2])).r : float(1));

  // --- cityLotGlsl.ts cityPaving (the district's sidewalk) ---
  const cityPaving = (w: N, p: N, style: N, d: N, px: N): N => {
    const jointFade = float(1).sub(smoothstep(0.025, 0.08, px)).toVar();
    const c = vec3(0).toVar();
    If(style.lessThan(0.5), () => {
      const cell = floor(p.div(vec2(1.8, 0.9)));
      const fr = fract(p.div(vec2(1.8, 0.9)));
      const slab = ubLine(fr.x.sub(0.5), 0.49, px.div(1.8)).mul(ubLine(fr.y.sub(0.5), 0.48, px.div(0.9)));
      c.assign(srgb(0.62, 0.61, 0.58).mul(ubHash(cell).mul(0.1).add(0.93)).mul(float(1).sub(float(1).sub(slab).mul(0.32).mul(jointFade))));
    }).ElseIf(style.lessThan(1.5), () => {
      const bp = p.div(vec2(0.42, 0.21)).toVar();
      bp.x.addAssign(mod(floor(bp.y), 2).mul(0.5));
      const fr = fract(bp);
      const brick = ubLine(fr.x.sub(0.5), 0.45, px.div(0.42)).mul(ubLine(fr.y.sub(0.5), 0.42, px.div(0.21)));
      const cb = srgb(0.55, 0.32, 0.25).mul(ubHash(floor(bp)).mul(0.24).add(0.86));
      c.assign(mix(srgb(0.5, 0.37, 0.31), cb, brick.mul(jointFade).add(float(1).sub(jointFade).mul(0.85))));
    }).ElseIf(style.lessThan(2.5), () => {
      const cell = floor(p).toVar();
      const fr = fract(p);
      const tile = ubLine(fr.x.sub(0.5), 0.47, px).mul(ubLine(fr.y.sub(0.5), 0.47, px));
      const h = ubHash(cell.add(7)).toVar();
      const base = select(mod(cell.x.add(cell.y), 2).lessThan(0.5), srgb(0.68, 0.66, 0.62), srgb(0.56, 0.54, 0.52));
      const acc = select(h.greaterThan(0.988), srgb(0.66, 0.3, 0.36), select(h.greaterThan(0.976), srgb(0.24, 0.5, 0.52), srgb(0.74, 0.6, 0.28)));
      c.assign(select(h.greaterThan(0.965), acc, base).mul(float(1).sub(float(1).sub(tile).mul(0.3).mul(jointFade))));
    }).ElseIf(style.lessThan(3.5), () => {
      const fr = fract(p.div(3));
      const slab = ubLine(fr.x.sub(0.5), 0.495, px.div(3)).mul(ubLine(fr.y.sub(0.5), 0.495, px.div(3)));
      c.assign(srgb(0.55, 0.54, 0.51).mul(ubNoise(w.mul(0.6)).mul(0.12).add(0.92)).mul(float(1).sub(float(1).sub(slab).mul(0.35).mul(jointFade))));
    }).Else(() => {
      const fr = fract(p.div(1.5));
      const slab = ubLine(fr.x.sub(0.5), 0.49, px.div(1.5)).mul(ubLine(fr.y.sub(0.5), 0.49, px.div(1.5)));
      c.assign(srgb(0.62, 0.61, 0.57).mul(ubHash(floor(p.div(1.5))).mul(0.06).add(0.95)).mul(float(1).sub(float(1).sub(slab).mul(0.25).mul(jointFade))));
      const verge = ubBand(d.negate(), 0.32, 1.3, px);
      If(verge.greaterThan(0.001), () => {
        c.assign(mix(c, islandGrass(w, float(-100)).mul(vec3(0.95, 0.98, 0.9)), verge));
      });
    });
    return c.mul(ubNoise(w.mul(0.35).add(9)).mul(0.12).add(0.92));
  };

  // --- PAVING_GLSL asphaltAt ---
  const asphaltAt = (w: N): N => {
    const big = ubNoise(w.mul(0.05));
    const mid = ubNoise(w.mul(0.4));
    const fine = ubHash(floor(w.mul(9)));
    const c = srgb(0.31, 0.32, 0.35).mul(float(0.88).add(big.mul(0.16)).add(mid.mul(0.08)).add(fine.mul(0.07)));
    const patch = smoothstep(0.72, 0.76, ubNoise(w.mul(0.07).add(13)));
    return mix(c, srgb(0.27, 0.27, 0.29), patch.mul(0.4));
  };

  /** The country highways' pavement: worn asphalt gone pale, its pinkish stone showing. */
  const aggregate = (w: N, px: N): N => {
    const near = float(1).sub(smoothstep(0.03, 0.1, px)).toVar();
    const stone = ubHash(floor(w.mul(15))).sub(0.5).mul(0.2).mul(near).add(ubNoise(w.mul(5)).sub(0.5).mul(0.1));
    return mix(srgb(0.5, 0.48, 0.47), srgb(0.57, 0.53, 0.51), ubNoise(w.mul(0.06))).mul(stone.add(ubNoise(w.mul(0.5)).mul(0.08)).add(0.96));
  };

  /**
   * Night damp: a darker road with glossy patches, most along the gutters (kerb: m in from the kerb). The gloss
   * (`pSheen`) takes a share of the lamps' light and their heads' streaks in the emission (see the end).
   */
  const pDamp = (w: N, c: N, kerb: N): N => {
    If(night.greaterThan(0.01), () => {
      const damp = smoothstep(0.42, 0.78, ubFbm(w.mul(0.22).add(7)));
      const gutterBias = float(1).sub(smoothstep(0.8, 4, kerb).mul(0.5));
      pSheen.assign(night.mul(damp.mul(0.7).add(0.3)).mul(gutterBias));
    });
    return c.mul(float(1).sub(night.mul(0.2)));
  };
  /**
   * Rain (`src/world/puddles.ts` with the world's hash and fBm, the original's `pWet`): everything darker, puddles
   * most along the gutters (gutter 1), their Fresnel sky / lamp / sun reflection and the rain's Lagarde ripple rings
   * in them, into `pGlow`.
   */
  const puddleSky = getPuddleSkyHook();
  const pWet = (w: N, c: N, gutter: N): N => {
    const out = vec3(c).toVar();
    If(islandEnv.wetness.greaterThan(0), () => {
      const o = puddleOverlayNode(
        w,
        cameraPosition.sub(positionWorld),
        out,
        gutter,
        PUDDLES,
        { hash: ubHash, fbm: ubFbm },
        puddleSky,
        { tire: pTire, shade: pShade, enabled: islandEnv.patchyDryOn },
      );
      out.assign(o.color);
      pGlow.addAssign(o.emissive);
    });
    return out;
  };

  const cityStreet = (w: N, u: N, v: N, hw: N, lanes: N, oneWay: N, px: N, pDampKerb: N, pWetGutter: N, baseC?: N, midIn?: N, fineFadeIn?: N, nMacroIn?: N, nMidIn?: N): N => {
    const av = max(fwidth(v), 0.01).toVar();
    const coords = (nat ? nat.cityStreetCoords : cityStreetCoordsFn)(v, aMarks, aStops).toVar();
    const a = coords.x;
    const aa = coords.y;
    const stopAA = coords.z;
    const lineFrom = coords.w;
    const nearA = a.greaterThanEqual(0).toVar();
    const b = u;
    const seg = floor(aMarks.w.add(0.5)).toVar();
    const marks = floor(aMarks.z.add(0.5)).toVar();
    const laneW = hw.div(lanes).mul(oneWay.add(1)).toVar();
    const laneB = hw.mul(0.5).toVar();
    const incoming = select(oneWay.greaterThan(0.5), float(1), step(a.mul(b), 0)).toVar();
    let c: N;
    if (baseC && midIn && fineFadeIn) {
      c = vec3(baseC).toVar();
      const absA = abs(a).toVar();
      const absB = abs(b).toVar();
      c.assign((nat ? nat.asphaltDetail : asphaltPatchAndManholeFn)(c, absA, absB, b, laneB, px, fineFadeIn, seg, midIn));
      const wait = smoothstep(24, 13, absA).mul(ubLine(absB.sub(laneB), 0.55, 0.4)).mul(incoming);
      const drip = smoothstep(0.66, 0.9, ubNoise(vec2(a.mul(0.9), b.mul(2.2)).add(7))).mul(wait);
      c.mulAssign(float(1).sub(drip.mul(0.3)));
      const streak = ubLine(absB.sub(laneB), 0.35, 0.3).mul(smoothstep(0.45, 0.75, ubNoise(vec2(a.mul(0.18), b).add(seg))));
      c.mulAssign(float(1).sub(streak.mul(0.1)));
      If(ubHash(vec2(seg, 29)).lessThan(0.33), () => {
        const sn = ubNoise(w.mul(0.3).add(seg)).sub(0.5);
        const snake = float(1).sub(smoothstep(0.012, px.mul(0.4).add(0.024), abs(sn))).mul(smoothstep(0.55, 0.75, ubNoise(w.mul(0.12).add(50))));
        c.assign(mix(c, srgb(0.1, 0.1, 0.11), snake.mul(0.8)));
      });
    } else {
      c = asphalt(w, a, b, true, incoming, laneB, px, seg).toVar();
    }
    c.assign(streetWear(c, { at: w, along: v, kerb: hw.sub(abs(b)), lane: abs(b).sub(laneB), seed: seg, pixel: px }));
    const nMacroR = nMacroIn ?? ubNoise(w.mul(0.14).add(vec2(11.3, 4.7)));
    const nMidR = nMidIn ?? ubNoise(w.mul(0.46).add(vec2(23.1, 9.2)));
    const det = rd.asphaltDetail(c, w, nMacroR, nMidR, px, snowFree);
    c.assign(det.rgb);
    if (wantCityStreet) {
      pSheen.assign(max(pSheen, det.a.mul(night).mul(0.28)));
    }
    const kerb = hw.sub(abs(u)).toVar();
    c.assign(rd.shoulderDust(c, kerb, nMacroR, nMidR, snowFree));
    const white = srgb(0.86, 0.85, 0.8);
    const yellow = srgb(0.88, 0.66, 0.16);
    const edgeIn = hw.sub(0.4).toVar();
    const hasCrossing = step(0, select(nearA, aStops.z, aStops.w)).toVar();
    const lines = (nat ? nat.cityStreetLines : cityStreetLinesFn)(u, v, b, hw, lanes, oneWay, aa, av, px, edgeIn, hasCrossing, stopAA, lineFrom, incoming).toVar();
    const centre = lines.x;
    const dashes = lines.y;
    const stop = lines.z;
    const zebra = lines.w;
    const inBox = hasCrossing.mul(ubBand(aa, 8.8, 11.3, av)).mul(ubBand(abs(b), 0, edgeIn, px)).toVar();
    const legend = float(0).toVar();
    If(incoming.greaterThan(0.5).and(aa.greaterThan(13.5)).and(aa.lessThan(27)).and(abs(b).greaterThan(1)), () => {
      const code = select(nearA, mod(marks, 64), floor(marks.div(64))).toVar();
      const kind = floor(mod(code, 6).add(0.5)).toVar();
      const word = floor(floor(code.div(6)).add(0.5)).sub(1).toVar();
      const lu = fract(abs(b).div(laneW)).sub(0.5).mul(laneW).toVar();
      If(kind.lessThan(5), () => {
        legend.assign(gArrow(lu, float(18.8).sub(aa), kind, px));
      });
      If(word.greaterThanEqual(0), () => {
        legend.assign(max(legend, gWord(lu, float(25.6).sub(aa), word, px)));
      });
    });
    const rawWhite = max(max(max(stop, zebra), legend.mul(0.9)), dashes).toVar();
    If(rawWhite.greaterThan(0.001).or(centre.greaterThan(0.001)).or(inBox.greaterThan(0)), () => {
      const wear = ubNoise(w.mul(2.3).add(5)).mul(0.28).add(0.72).toVar();
      const whiteCover = rawWhite.mul(wear).toVar();
      const yellowCover = centre.mul(wear).toVar();
      const paint = vec4(select(whiteCover.greaterThanEqual(yellowCover), white, yellow), max(whiteCover, yellowCover)).toVar();
      If(inBox.greaterThan(0).and(stop.lessThan(0.5)).and(yellowCover.lessThan(0.5)).and(ubHash(vec2(seg, sign(a).mul(3).add(17))).lessThan(0.26)), () => {
        const district = zoneAt(w).y.toVar();
        If(district.greaterThanEqual(0), () => {
          paint.assign(gStyledCrossing(district, floor(b.add(edgeIn).div(1.2)), zebra, inBox, white, wear));
        });
      });
      c.assign(mix(c, paint.rgb, paint.a));
      pGlow.addAssign(rd.laneReflect(whiteCover, yellowCover, night, islandEnv.wetness, viewDotN, nMidR).mul(snowFree));
    });
    const stud = rd.reflectors(u, v, hw, float(0), lanes, float(9), oneWay, night.mul(snowFree), camDist, viewDotN, px);
    c.assign(mix(c, srgb(0.45, 0.44, 0.41), stud.a.mul(0.48)));
    pGlow.addAssign(stud.rgb);
    c.mulAssign(smoothstep(0, 0.45, kerb).mul(0.28).add(0.72));
    pDampKerb.assign(kerb);
    pWetGutter.assign(mix(0.45, 1, float(1).sub(smoothstep(0.6, 3, kerb))));
    // Wheel-track mask per lane (two ruts ±0.8 m from lane centre) for patchy drying (dries first, wets last).
    const rutPos = fract(abs(u).div(max(laneW, 0.5))).mul(max(laneW, 0.5));
    const rutOff = abs(abs(rutPos.sub(laneW.mul(0.5))).sub(0.8));
    pTire.assign(float(1).sub(smoothstep(0.26, 0.68, rutOff)));
    pShade.assign(float(1).sub(smoothstep(0.4, 2.8, kerb)).mul(0.58));
    return c;
  };

  const countryRoad = (w: N, u: N, v: N, hw: N, style: N, wpx: N, aa: N): N => {
    const au = abs(u).toVar();
    const edgeWob = ubNoise(w.mul(0.8)).sub(0.5).mul(0.9).add(ubNoise(w.mul(3.1)).sub(0.5).mul(0.3)).toVar();
    const c = vec3(0).toVar();
    const crownMix = float(0).toVar();
    const vergeMix = float(0).toVar();
    If(style.lessThan(1.5), () => {
      c.assign(aggregate(w, wpx));
      const nMacroH = ubNoise(w.mul(0.14).add(vec2(11.3, 4.7)));
      const nMidH = ubNoise(w.mul(0.46).add(vec2(23.1, 9.2)));
      const detH = rd.asphaltDetail(c, w, nMacroH, nMidH, wpx, float(0.72).mul(snowFree));
      c.assign(detH.rgb);
      const line = hw.sub(1.45).toVar();
      const lane = au.sub(line.mul(0.5));
      // The wheels' paths polished a shade darker, oil between them.
      c.mulAssign(float(1).sub(ubLine(abs(lane).sub(0.85), 0.28, 0.3).mul(0.08)).sub(ubLine(lane, 0.2, 0.35).mul(0.06)));
      // The joint between the two lanes' pours, sealed in long dark patches; a sealed crack across now and then.
      const joint = u.sub(0.52).add(ubNoise(vec2(v.mul(0.4), 1)).sub(0.5).mul(0.05)).toVar();
      c.mulAssign(float(1).sub(ubLine(joint, 0.02, aa).mul(0.4)));
      const run = v.div(11).toVar();
      const patch = ubLine(joint, 0.17, aa).mul(ubBand(fract(run), 0.1, ubHash(vec2(floor(run), 3)).mul(0.4).add(0.3), max(fwidth(run), 0.002)))
        .mul(step(0.35, ubHash(vec2(floor(run), 7))));
      const across = v.div(37).toVar();
      const seal = ubLine(fract(across).sub(0.5).mul(37).add(ubNoise(vec2(u.mul(0.7), floor(across))).mul(0.9)), 0.035, max(fwidth(v), 0.01));
      c.assign(mix(c, srgb(0.31, 0.33, 0.34), max(patch.mul(0.85), seal.mul(0.6))));
      // Past the edge line: a strip of new asphalt, then the concrete shoulder.
      c.assign(mix(c, srgb(0.33, 0.33, 0.34).mul(ubNoise(w.mul(6)).mul(0.14).add(0.92)), smoothstep(aa.negate(), aa, au.sub(line.add(0.22)))));
      c.assign(mix(c, concrete(w, v, wpx), smoothstep(aa.negate(), aa, au.sub(line.add(0.85)))));
      const fresh = ubNoise(w.mul(1.3)).mul(0.22).add(0.78).toVar();
      const edgeLine = ubLine(au.sub(line), 0.075, aa).mul(fresh);
      c.assign(mix(c, srgb(0.9, 0.9, 0.87), edgeLine));
      // The double yellow, one side of it broken where passing is allowed.
      const pass = step(0.6, ubNoise(vec2(v.mul(0.004), 3)));
      const y = max(ubLine(u.sub(0.17), 0.075, aa), ubLine(u.add(0.17), 0.075, aa).mul(mix(1, step(0.5, fract(v.div(9))), pass))).mul(fresh);
      c.assign(mix(c, srgb(0.94, 0.63, 0.13), y));
      // Retroreflective lane paint + regularly spaced raised highway reflectors (cat's eyes).
      pGlow.addAssign(rd.laneReflect(edgeLine, y, night, islandEnv.wetness, viewDotN, nMidH).mul(snowFree));
      const hStud = rd.reflectors(u, v, hw, float(0), float(2), float(12), float(0), night.mul(snowFree), camDist, viewDotN, wpx);
      c.assign(mix(c, srgb(0.45, 0.44, 0.41), hStud.a.mul(0.45)));
      pGlow.addAssign(hStud.rgb);
      // Rumble strips milled through the yellow and along the edge line: a groove every 0.3 m, a flat shade far off.
      const av = fwidth(v).div(0.3).toVar();
      const groove = mix(smoothstep(0.25, 0.4, abs(fract(v.div(0.3)).sub(0.5))), 0.45, smoothstep(0.3, 0.8, av));
      const milled = max(ubLine(u, 0.3, aa), ubLine(au.sub(line.add(0.1)), 0.17, aa));
      c.mulAssign(float(1).sub(groove.mul(milled).mul(0.22)));
      c.mulAssign(float(1).sub(islandEnv.wetness.mul(0.3)));
      // Feather the outermost highway shoulder into terrain grass/earth so it avoids a hard polygon seam.
      vergeMix.assign(smoothstep(hw.sub(0.52), hw, au.add(edgeWob.mul(0.45))));
    }).Else(() => {
      const lane = hw.mul(0.5);
      const t1 = abs(au.sub(lane.sub(0.8)));
      const t2 = abs(au.sub(lane.add(0.8)));
      const track = float(1).sub(smoothstep(0.25, 0.65, min(t1, t2))).toVar();
      If(style.lessThan(2.5), () => {
        c.assign(mix(srgb(0.52, 0.49, 0.43), srgb(0.6, 0.56, 0.48), ubNoise(w.mul(0.45))));
        const fine = float(1).sub(smoothstep(0.04, 0.18, wpx));
        c.mulAssign(mix(1, ubNoise(w.mul(11)).mul(0.6).add(ubNoise(w.mul(23)).mul(0.4)).mul(0.45).add(0.78), fine.mul(float(1).sub(track.mul(0.6)))));
        c.assign(mix(c, srgb(0.45, 0.42, 0.37), track.mul(0.45)));
        c.assign(mix(c, c.mul(0.7), islandEnv.wetness.mul(0.5)));
        const loose = smoothstep(hw.sub(1.6), hw.sub(0.1), au.add(edgeWob));
        vergeMix.assign(loose.mul(smoothstep(0.4, 0.6, ubNoise(w.mul(2.2))).mul(0.45).add(0.55)).mul(step(0.001, loose)));
      }).Else(() => {
        c.assign(mix(srgb(0.42, 0.32, 0.21), srgb(0.5, 0.39, 0.26), ubNoise(w.mul(0.5))));
        c.mulAssign(ubNoise(w.mul(4.1)).mul(0.2).add(0.9));
        c.assign(mix(c, srgb(0.32, 0.24, 0.16), track.mul(0.5)));
        const wet = islandEnv.wetness;
        c.assign(mix(c, srgb(0.2, 0.15, 0.1), wet.mul(track.mul(0.4).add(0.35))));
        const puddle = wet.mul(track).mul(smoothstep(0.55, 0.7, ubNoise(w.mul(0.35).add(vec2(0, 4)))));
        c.assign(mix(c, srgb(0.12, 0.13, 0.15), puddle.mul(0.8)));
        If(au.lessThan(1.3), () => {
          const crown = float(1).sub(smoothstep(0.35, 0.9, au.add(ubNoise(w.mul(1.7)).sub(0.5).mul(0.5)))).mul(step(au, 50));
          crownMix.assign(crown.mul(0.8));
        });
        vergeMix.assign(smoothstep(hw.sub(1.2), hw, au.add(edgeWob)));
      });
    });
    If(crownMix.greaterThan(0.001).or(vergeMix.greaterThan(0.001)), () => {
      const verge = islandGrass(w, float(-100)).mul(vec3(0.95, 1, 0.8)).toVar();
      If(crownMix.greaterThan(0.001), () => {
        c.assign(mix(c, verge.mul(0.85), crownMix));
      });
      If(vergeMix.greaterThan(0.001), () => {
        c.assign(mix(c, verge, vergeMix));
      });
    });
    return c;
  };

  const shimmerOn = wantRoads && islandEnv.roadShimmerOn.value > 0.5;
  const paving = Fn(() => {
    if (wantCityStreet) pSheen.assign(0);
    if (opts.city || wantRoads) pGlow.assign(vec3(0));
    const kind = aSurf.x.toVar();
    const u = aSurf.y.toVar();
    const v = aSurf.z.toVar();
    const w = positionWorld.xz.toVar();
    const dw = fwidth(w);
    const wpx = max(dw.x, dw.y).toVar();
    const out = vec3(0).toVar();
    const done = float(0).toVar();
    const pDampKerb = float(-1).toVar();
    const pWetGutter = float(-1).toVar();
    if (wantRoads && opts.country) {
      const cs = floor(floor(aRoad.w.add(0.5)).div(8)).toVar();
      const road = kind.lessThan(0.5);
      If(road.not().and(kind.greaterThan(1.5).or(cs.lessThan(1.5))), () => {
        cs.assign(0);
      });
      const caa = max(fwidth(u), 0.01);
      If(cs.greaterThan(0.5), () => {
        const r = select(road, vec4(u, v, aRoad.x, caa), vec4(100, 0, 200, 0.01));
        out.assign(countryRoad(w, r.x, r.y, r.z, cs, wpx, r.w));
        done.assign(1);
      });
    }
    const emitWalks = () => {
      const white = srgb(0.9, 0.9, 0.86);
      If(kind.lessThan(2.5), () => {
        const c = vec3(0).toVar();
        const zone = zoneAt(w).toVar();
        If(zone.x.greaterThanEqual(0).and(zone.z.greaterThan(0.5)), () => {
          c.assign(cityPaving(w, vec2(v, u), zone.x, u.negate(), max(fwidth(v), 0.01)));
        }).Else(() => {
          c.assign(srgb(0.74, 0.73, 0.69).mul(float(0.92).add(ubNoise(w.mul(0.9)).mul(0.1)).add(ubHash(floor(w.mul(5))).mul(0.04))));
          const joint = ubLine(fract(v.div(1.5)).sub(0.5), 0.47, max(fwidth(v.div(1.5)), 0.01));
          c.mulAssign(float(1).sub(float(1).sub(joint).mul(0.12)));
        });
        const kerb = float(1).sub(smoothstep(0.18, 0.28, u));
        c.assign(mix(c, srgb(0.86, 0.85, 0.8), kerb));
        if (opts.city) {
          c.mulAssign(mix(0.5, 1, pAo(w)));
          pWetGutter.assign(0.2);
        }
        out.assign(c);
      }).ElseIf(kind.lessThan(3.5), () => {
        const hu = aRoad.x;
        const hv = aRoad.y;
        const c = asphaltAt(w).mul(1.04);
        const aa = max(fwidth(u), 0.01);
        const bay = ubLine(fract(u.add(hu).div(2.7)).mul(2.7).sub(1.35), 0.06, aa).mul(step(hv.negate().add(1), v)).mul(step(v, hv.sub(3.5)));
        const back = ubLine(v.sub(hv.sub(3.5)), 0.06, aa).mul(step(abs(u), hu.sub(0.3)));
        out.assign(mix(c, white, max(bay, back).mul(0.85)));
      }).Else(() => {
        if (opts.quay) {
          // Saw cuts, salt and rubber scuffs in the existing pavement draw.
          const cell = w.div(5).toVar();
          const slab = ubHash(floor(cell)).toVar();
          const edge = abs(fract(cell).sub(.5));
          const seam = smoothstep(.482, .499, max(edge.x,edge.y));
          const grit = ubNoise(w.mul(1.1)).toVar();
          const stain = ubNoise(w.mul(.29)).toVar();
          const base = mix(srgb(.4,.42,.43),srgb(.6,.57,.5),slab.mul(.5).add(stain.mul(.5)));
          const dust = grit.mul(.19).add(.88).sub(seam.mul(.32));
          const track = abs(abs(w.y).sub(78).add(stain.mul(1.4)).sub(.7));
          const rubber = float(1).sub(smoothstep(.13,.43,abs(track.sub(.9))));
          const used = rubber.mul(grit).mul(.43).add(smoothstep(.71,.93,stain).mul(.26));
          // Broken amber safety stripe parallel to the coping, inset on each apron.
          const stripe = ubLine(abs(w.y).sub(53.25), .16, .06).mul(smoothstep(.2,.47,grit));
          out.assign(mix(base.mul(dust.sub(used)),srgb(.96,.68,.22),stripe));
          return;
        }
        const c = srgb(0.7, 0.69, 0.65).mul(ubNoise(w.mul(1.1)).mul(0.12).add(0.9));
        const crack = ubLine(fract(v.div(3)).sub(0.5), 0.48, 0.02);
        out.assign(c.mul(crack.mul(0.1).add(0.9)));
      });
    };
    const emitRoads = () => {
      const white = srgb(0.9, 0.9, 0.86);
      const yellow = srgb(0.93, 0.72, 0.2);
      If(kind.lessThan(0.5), () => {
        const hw = aRoad.x.toVar();
        const med = aRoad.y.toVar();
        const lanes = aRoad.z.toVar();
        const flags = floor(aRoad.w.add(0.5)).toVar();
        const causeway = mod(flags, 2).toVar();
        const oneWay = mod(floor(flags.mul(0.5)), 2).toVar();
        const au = abs(u).toVar();
        const aa = max(fwidth(u), 0.01).toVar();
        const av = max(fwidth(v), 0.01).toVar();
        If(mod(flags, 8).greaterThan(3.5), () => {
          const c = srgb(0.76, 0.75, 0.71).mul(float(0.92).add(ubNoise(w.mul(0.9)).mul(0.1)).add(ubHash(floor(w.mul(5))).mul(0.04)));
          const jv = ubLine(fract(v.div(1.5)).sub(0.5), 0.47, max(fwidth(v.div(1.5)), 0.01));
          const ju = ubLine(fract(u.div(1.5)).sub(0.5), 0.47, max(fwidth(u.div(1.5)), 0.01));
          out.assign(c.mul(float(1).sub(float(1).sub(jv.mul(ju)).mul(0.12))));
          done.assign(1);
        });
        med.assign(select(oneWay.greaterThan(0.5), float(0), med));
        if (opts.city) {
          If(done.lessThan(0.5).and(med.lessThan(0.1)).and(causeway.lessThan(0.5)), () => {
            out.assign(cityStreet(w, u, v, hw, lanes, oneWay, wpx, pDampKerb, pWetGutter));
            done.assign(1);
          });
        }
        If(done.lessThan(0.5), () => {
          const zebra = float(0).toVar();
          If(aStops.z.greaterThan(0), () => {
            zebra.assign(max(zebra, float(1).sub(smoothstep(float(CROSSWALK_HALF).sub(av), av.add(CROSSWALK_HALF), abs(v.sub(aStops.z))))));
          });
          If(aStops.w.greaterThan(0), () => {
            zebra.assign(max(zebra, float(1).sub(smoothstep(float(CROSSWALK_HALF).sub(av), av.add(CROSSWALK_HALF), abs(v.sub(aStops.w))))));
          });
          const deck = select(causeway.greaterThan(0.5), deckAt(w), w).toVar();
          const c = asphaltAt(deck).toVar();
          const laneW = hw.sub(med.mul(0.5)).div(lanes).mul(oneWay.add(1)).toVar();
          const acrossL = select(oneWay.greaterThan(0.5), u.add(hw).div(laneW), au.sub(med.mul(0.5)).div(laneW)).toVar();
          const inLane = fract(acrossL);
          c.mulAssign(float(1)
            .sub(float(1).sub(smoothstep(0.08, 0.16, abs(inLane.sub(0.27)))).mul(0.06))
            .sub(float(1).sub(smoothstep(0.08, 0.16, abs(inLane.sub(0.73)))).mul(0.06)));
          // Streets in town, not the causeways' decks or the country's highways.
          const nMacroR = ubNoise(deck.mul(0.14).add(vec2(11.3, 4.7)));
          const nMidR = ubNoise(deck.mul(0.46).add(vec2(23.1, 9.2)));
          If(flags.lessThan(7.5).and(causeway.lessThan(0.5)), () => {
            c.assign(streetWear(c, { at: w, along: v, kerb: hw.sub(au), lane: inLane.sub(0.5).mul(laneW), seed: hw, pixel: wpx }));
            c.assign(rd.shoulderDust(c, hw.sub(au), nMacroR, nMidR, snowFree));
          });
          c.assign(rd.asphaltDetail(c, deck, nMacroR, nMidR, wpx, snowFree.mul(select(causeway.greaterThan(0.5), float(0.55), float(1)))).rgb);
          const paint = ubLine(au.sub(hw.sub(0.45)), 0.08, aa).toVar();
          const whiteMask = paint.toVar();
          const yellowMask = float(0).toVar();
          const inkC = white.toVar();
          const medianDone = float(0).toVar();
          if (opts.hasMedian !== false) {
            If(med.greaterThan(0.1), () => {
              If(au.lessThan(med.mul(0.5)), () => {
                const kerb = smoothstep(med.mul(0.5).sub(0.35), med.mul(0.5).sub(0.25), au);
                If(zebra.greaterThan(0), () => {
                  out.assign(mix(srgb(0.74, 0.73, 0.69).mul(ubNoise(w.mul(0.9)).mul(0.1).add(0.92)), srgb(0.86, 0.85, 0.8), kerb));
                }).Else(() => {
                  out.assign(mix(islandGrass(w, float(-100)), srgb(0.78, 0.77, 0.72), kerb));
                });
                medianDone.assign(1);
              });
              const y = ubLine(au.sub(med.mul(0.5).add(0.35)), 0.07, aa);
              inkC.assign(mix(inkC, yellow, y));
              yellowMask.assign(max(yellowMask, y));
              paint.assign(max(paint, y));
            }).ElseIf(oneWay.greaterThan(0.5), () => {
              const k = fract(acrossL.add(0.5)).sub(0.5).mul(laneW);
              const d = ubLine(k, 0.07, aa).mul(step(0.5, acrossL)).mul(step(acrossL, lanes.sub(0.5))).mul(step(0.55, fract(v.div(7))));
              whiteMask.assign(max(whiteMask, d));
              paint.assign(max(paint, d));
            }).ElseIf(causeway.lessThan(0.5), () => {
              const y = max(ubLine(u.sub(0.17), 0.065, aa), ubLine(u.add(0.17), 0.065, aa));
              inkC.assign(mix(inkC, yellow, y));
              yellowMask.assign(max(yellowMask, y));
              paint.assign(max(paint, y));
            }).Else(() => {
              const y = ubLine(u, 0.08, aa).mul(step(0.5, fract(v.div(6))));
              inkC.assign(mix(inkC, yellow, y));
              yellowMask.assign(max(yellowMask, y));
              paint.assign(max(paint, y));
            });
          } else {
            If(oneWay.greaterThan(0.5), () => {
              const k = fract(acrossL.add(0.5)).sub(0.5).mul(laneW);
              const d = ubLine(k, 0.07, aa).mul(step(0.5, acrossL)).mul(step(acrossL, lanes.sub(0.5))).mul(step(0.55, fract(v.div(7))));
              whiteMask.assign(max(whiteMask, d));
              paint.assign(max(paint, d));
            }).ElseIf(causeway.lessThan(0.5), () => {
              const y = max(ubLine(u.sub(0.17), 0.065, aa), ubLine(u.add(0.17), 0.065, aa));
              inkC.assign(mix(inkC, yellow, y));
              yellowMask.assign(max(yellowMask, y));
              paint.assign(max(paint, y));
            }).Else(() => {
              const y = ubLine(u, 0.08, aa).mul(step(0.5, fract(v.div(6))));
              inkC.assign(mix(inkC, yellow, y));
              yellowMask.assign(max(yellowMask, y));
              paint.assign(max(paint, y));
            });
          }
          If(medianDone.lessThan(0.5), () => {
            If(lanes.greaterThan(1.5).and(oneWay.lessThan(0.5)), () => {
              const d = ubLine(au.sub(med.mul(0.5).add(laneW)), 0.07, aa).mul(step(0.55, fract(v.div(7))));
              whiteMask.assign(max(whiteMask, d));
              paint.assign(max(paint, d));
            });
            If(aStops.x.greaterThan(0).and(u.lessThan(med.mul(-0.5)).or(oneWay.greaterThan(0.5))), () => {
              const sb = ubLine(v.sub(aStops.x), 0.22, av);
              whiteMask.assign(max(whiteMask, sb));
              paint.assign(max(paint, sb));
            });
            If(aStops.y.greaterThan(0).and(u.greaterThan(med.mul(0.5)).or(oneWay.greaterThan(0.5))), () => {
              const sb = ubLine(v.sub(aStops.y), 0.22, av);
              whiteMask.assign(max(whiteMask, sb));
              paint.assign(max(paint, sb));
            });
            If(zebra.greaterThan(0), () => {
              const bar = ubLine(fract(u.div(1.2)).sub(0.5), 0.25, max(fwidth(u.div(1.2)), 0.01)).mul(step(med.mul(0.5).add(0.3), au)).mul(step(au, hw.sub(0.3)));
              whiteMask.assign(mix(whiteMask, bar, zebra));
              paint.assign(mix(paint, bar, zebra));
            });
            const pWear = ubNoise(w.mul(1.3)).mul(0.25).add(0.75);
            paint.mulAssign(pWear);
            out.assign(mix(c, inkC, paint.mul(0.9)));
            pGlow.addAssign(rd.laneReflect(whiteMask.mul(pWear), yellowMask.mul(pWear), night, islandEnv.wetness, viewDotN, nMidR).mul(snowFree));
            const rMode = select(med.greaterThan(0.1).or(oneWay.greaterThan(0.5)), float(1), float(0));
            const rStud = rd.reflectors(u, v, hw, med, lanes, float(9), rMode, night.mul(snowFree), camDist, viewDotN, wpx);
            out.assign(mix(out, srgb(0.45, 0.44, 0.41), rStud.a.mul(0.45)));
            pGlow.addAssign(rStud.rgb);
          });
          done.assign(1);
        });
      }).ElseIf(kind.lessThan(1.5), () => {
        if (opts.city) {
          out.assign(asphalt(w, float(0), float(0), false, float(0), float(4), wpx, float(0)));
          pDampKerb.assign(4);
          pWetGutter.assign(0.45);
        } else if (opts.country) {
          out.assign(select(aStops.x.greaterThan(0.5), aggregate(w, wpx).mul(float(1).sub(islandEnv.wetness.mul(0.3))), asphaltAt(w)));
        } else out.assign(asphaltAt(w));
        const nMacroJ = ubNoise(w.mul(0.14).add(vec2(11.3, 4.7)));
        const nMidJ = ubNoise(w.mul(0.46).add(vec2(23.1, 9.2)));
        out.assign(rd.asphaltDetail(out, w, nMacroJ, nMidJ, wpx, snowFree.mul(0.75)).rgb);
      }).Else(() => {
        const c = srgb(0.67, 0.66, 0.62).mul(float(0.9).add(ubNoise(vec2(v.mul(0.6), u.mul(1.7)).add(w.mul(0.05))).mul(0.08)).add(ubHash(floor(vec2(v, u).mul(6))).mul(0.03)));
        const joint = ubLine(fract(v.div(6)).sub(0.5), 0.49, max(fwidth(v.div(6)), 0.004));
        const shade = select(aSurf.w.greaterThan(0), aSurf.w, float(1));
        out.assign(c.mul(shade).mul(float(1).sub(float(1).sub(joint).mul(0.2))));
      });
    };
    const emitCityStreets = () => {
      // Single shared base asphalt + crack for both K_ROAD and K_JUNCTION (avoids compiling `asphalt` twice).
      const big = ubNoise(w.mul(0.09));
      const mid = ubNoise(w.mul(0.7).add(13)).toVar();
      const fine = ubHash(floor(w.mul(9))).sub(0.5);
      const fineFade = float(1).sub(smoothstep(0.03, 0.09, wpx)).toVar();
      const baseC = srgb(0.3, 0.31, 0.33).mul(float(0.9).add(big.mul(0.16)).add(mid.mul(0.08)).add(fine.mul(0.09).mul(fineFade))).toVar();
      const nMacroR = ubNoise(w.mul(0.14).add(vec2(11.3, 4.7))).toVar();
      const nMidR = ubNoise(w.mul(0.46).add(vec2(23.1, 9.2))).toVar();
      If(kind.lessThan(0.5), () => {
        const hw = aRoad.x.toVar();
        const lanes = aRoad.z.toVar();
        const flags = floor(aRoad.w.add(0.5)).toVar();
        const oneWay = mod(floor(flags.mul(0.5)), 2).toVar();
        out.assign(cityStreet(w, u, v, hw, lanes, oneWay, wpx, pDampKerb, pWetGutter, baseC, mid, fineFade, nMacroR, nMidR));
      }).Else(() => {
        const detJ = rd.asphaltDetail(baseC, w, nMacroR, nMidR, wpx, float(0.75));
        out.assign(detJ.rgb);
        pSheen.assign(max(pSheen, detJ.a.mul(night).mul(0.28)));
        pDampKerb.assign(4);
        pWetGutter.assign(0.45);
      });
      const crackMask = smoothstep(0.7, 0.9, ubNoise(w.mul(0.05).add(3))).mul(float(1).sub(smoothstep(0.025, 0.055, wpx)));
      const cn = ubNoise(w.mul(0.42).add(31)).sub(0.5);
      const crack = float(1).sub(smoothstep(0, wpx.mul(0.5).add(0.008), abs(cn)));
      out.mulAssign(float(1).sub(crack.mul(crackMask).mul(0.25)));
    };
    const emitDecksAndOtherRoads = () => {
      const white = srgb(0.9, 0.9, 0.86);
      const yellow = srgb(0.93, 0.72, 0.2);
      If(kind.lessThan(0.5), () => {
        const hw = aRoad.x.toVar();
        const med = aRoad.y.toVar();
        const lanes = aRoad.z.toVar();
        const flags = floor(aRoad.w.add(0.5)).toVar();
        const causeway = mod(flags, 2).toVar();
        const oneWay = mod(floor(flags.mul(0.5)), 2).toVar();
        const au = abs(u).toVar();
        const aa = max(fwidth(u), 0.01).toVar();
        const av = max(fwidth(v), 0.01).toVar();
        If(mod(flags, 8).greaterThan(3.5), () => {
          const c = srgb(0.76, 0.75, 0.71).mul(float(0.92).add(ubNoise(w.mul(0.9)).mul(0.1)).add(ubHash(floor(w.mul(5))).mul(0.04)));
          const jv = ubLine(fract(v.div(1.5)).sub(0.5), 0.47, max(fwidth(v.div(1.5)), 0.01));
          const ju = ubLine(fract(u.div(1.5)).sub(0.5), 0.47, max(fwidth(u.div(1.5)), 0.01));
          out.assign(c.mul(float(1).sub(float(1).sub(jv.mul(ju)).mul(0.12))));
          done.assign(1);
        });
        med.assign(select(oneWay.greaterThan(0.5), float(0), med));
        If(done.lessThan(0.5), () => {
          const zebra = float(0).toVar();
          If(aStops.z.greaterThan(0), () => {
            zebra.assign(max(zebra, float(1).sub(smoothstep(float(CROSSWALK_HALF).sub(av), av.add(CROSSWALK_HALF), abs(v.sub(aStops.z))))));
          });
          If(aStops.w.greaterThan(0), () => {
            zebra.assign(max(zebra, float(1).sub(smoothstep(float(CROSSWALK_HALF).sub(av), av.add(CROSSWALK_HALF), abs(v.sub(aStops.w))))));
          });
          const deck = select(causeway.greaterThan(0.5), deckAt(w), w).toVar();
          const c = asphaltAt(deck).toVar();
          const laneW = hw.sub(med.mul(0.5)).div(lanes).mul(oneWay.add(1)).toVar();
          const acrossL = select(oneWay.greaterThan(0.5), u.add(hw).div(laneW), au.sub(med.mul(0.5)).div(laneW)).toVar();
          const inLane = fract(acrossL);
          c.mulAssign(float(1)
            .sub(float(1).sub(smoothstep(0.08, 0.16, abs(inLane.sub(0.27)))).mul(0.06))
            .sub(float(1).sub(smoothstep(0.08, 0.16, abs(inLane.sub(0.73)))).mul(0.06)));
          // Streets in town, not the causeways' decks or the country's highways.
          const nMacroD = ubNoise(deck.mul(0.14).add(vec2(11.3, 4.7)));
          const nMidD = ubNoise(deck.mul(0.46).add(vec2(23.1, 9.2)));
          If(flags.lessThan(7.5).and(causeway.lessThan(0.5)), () => {
            c.assign(streetWear(c, { at: w, along: v, kerb: hw.sub(au), lane: inLane.sub(0.5).mul(laneW), seed: hw, pixel: wpx }));
            c.assign(rd.shoulderDust(c, hw.sub(au), nMacroD, nMidD, snowFree));
          });
          c.assign(rd.asphaltDetail(c, deck, nMacroD, nMidD, wpx, snowFree.mul(select(causeway.greaterThan(0.5), float(0.55), float(1)))).rgb);
          const paint = ubLine(au.sub(hw.sub(0.45)), 0.08, aa).toVar();
          const whiteMask = paint.toVar();
          const yellowMask = float(0).toVar();
          const inkC = white.toVar();
          const medianDone = float(0).toVar();
          if (opts.hasMedian !== false) {
            If(med.greaterThan(0.1), () => {
              If(au.lessThan(med.mul(0.5)), () => {
                const kerb = smoothstep(med.mul(0.5).sub(0.35), med.mul(0.5).sub(0.25), au);
                If(zebra.greaterThan(0), () => {
                  out.assign(mix(srgb(0.74, 0.73, 0.69).mul(ubNoise(w.mul(0.9)).mul(0.1).add(0.92)), srgb(0.86, 0.85, 0.8), kerb));
                }).Else(() => {
                  out.assign(mix(islandGrass(w, float(-100)), srgb(0.78, 0.77, 0.72), kerb));
                });
                medianDone.assign(1);
              });
              const y = ubLine(au.sub(med.mul(0.5).add(0.35)), 0.07, aa);
              inkC.assign(mix(inkC, yellow, y));
              yellowMask.assign(max(yellowMask, y));
              paint.assign(max(paint, y));
            }).ElseIf(oneWay.greaterThan(0.5), () => {
              const k = fract(acrossL.add(0.5)).sub(0.5).mul(laneW);
              const d = ubLine(k, 0.07, aa).mul(step(0.5, acrossL)).mul(step(acrossL, lanes.sub(0.5))).mul(step(0.55, fract(v.div(7))));
              whiteMask.assign(max(whiteMask, d));
              paint.assign(max(paint, d));
            }).ElseIf(causeway.lessThan(0.5), () => {
              const y = max(ubLine(u.sub(0.17), 0.065, aa), ubLine(u.add(0.17), 0.065, aa));
              inkC.assign(mix(inkC, yellow, y));
              yellowMask.assign(max(yellowMask, y));
              paint.assign(max(paint, y));
            }).Else(() => {
              const y = ubLine(u, 0.08, aa).mul(step(0.5, fract(v.div(6))));
              inkC.assign(mix(inkC, yellow, y));
              yellowMask.assign(max(yellowMask, y));
              paint.assign(max(paint, y));
            });
          } else {
            If(oneWay.greaterThan(0.5), () => {
              const k = fract(acrossL.add(0.5)).sub(0.5).mul(laneW);
              const d = ubLine(k, 0.07, aa).mul(step(0.5, acrossL)).mul(step(acrossL, lanes.sub(0.5))).mul(step(0.55, fract(v.div(7))));
              whiteMask.assign(max(whiteMask, d));
              paint.assign(max(paint, d));
            }).ElseIf(causeway.lessThan(0.5), () => {
              const y = max(ubLine(u.sub(0.17), 0.065, aa), ubLine(u.add(0.17), 0.065, aa));
              inkC.assign(mix(inkC, yellow, y));
              yellowMask.assign(max(yellowMask, y));
              paint.assign(max(paint, y));
            }).Else(() => {
              const y = ubLine(u, 0.08, aa).mul(step(0.5, fract(v.div(6))));
              inkC.assign(mix(inkC, yellow, y));
              yellowMask.assign(max(yellowMask, y));
              paint.assign(max(paint, y));
            });
          }
          If(medianDone.lessThan(0.5), () => {
            If(lanes.greaterThan(1.5).and(oneWay.lessThan(0.5)), () => {
              const d = ubLine(au.sub(med.mul(0.5).add(laneW)), 0.07, aa).mul(step(0.55, fract(v.div(7))));
              whiteMask.assign(max(whiteMask, d));
              paint.assign(max(paint, d));
            });
            If(aStops.x.greaterThan(0).and(u.lessThan(med.mul(-0.5)).or(oneWay.greaterThan(0.5))), () => {
              const sb = ubLine(v.sub(aStops.x), 0.22, av);
              whiteMask.assign(max(whiteMask, sb));
              paint.assign(max(paint, sb));
            });
            If(aStops.y.greaterThan(0).and(u.greaterThan(med.mul(0.5)).or(oneWay.greaterThan(0.5))), () => {
              const sb = ubLine(v.sub(aStops.y), 0.22, av);
              whiteMask.assign(max(whiteMask, sb));
              paint.assign(max(paint, sb));
            });
            If(zebra.greaterThan(0), () => {
              const bar = ubLine(fract(u.div(1.2)).sub(0.5), 0.25, max(fwidth(u.div(1.2)), 0.01)).mul(step(med.mul(0.5).add(0.3), au)).mul(step(au, hw.sub(0.3)));
              whiteMask.assign(mix(whiteMask, bar, zebra));
              paint.assign(mix(paint, bar, zebra));
            });
            const pWearD = ubNoise(w.mul(1.3)).mul(0.25).add(0.75);
            paint.mulAssign(pWearD);
            out.assign(mix(c, inkC, paint.mul(0.9)));
            pGlow.addAssign(rd.laneReflect(whiteMask.mul(pWearD), yellowMask.mul(pWearD), night, islandEnv.wetness, viewDotN, nMidD).mul(snowFree));
            const rModeD = select(med.greaterThan(0.1).or(oneWay.greaterThan(0.5)), float(1), float(0));
            const rStudD = rd.reflectors(u, v, hw, med, lanes, float(9), rModeD, night.mul(snowFree), camDist, viewDotN, wpx);
            out.assign(mix(out, srgb(0.45, 0.44, 0.41), rStudD.a.mul(0.45)));
            pGlow.addAssign(rStudD.rgb);
          });
          done.assign(1);
        });
      }).Else(() => {
        const c = srgb(0.67, 0.66, 0.62).mul(float(0.9).add(ubNoise(vec2(v.mul(0.6), u.mul(1.7)).add(w.mul(0.05))).mul(0.08)).add(ubHash(floor(vec2(v, u).mul(6))).mul(0.03)));
        const joint = ubLine(fract(v.div(6)).sub(0.5), 0.49, max(fwidth(v.div(6)), 0.004));
        const shade = select(aSurf.w.greaterThan(0), aSurf.w, float(1));
        out.assign(c.mul(shade).mul(float(1).sub(float(1).sub(joint).mul(0.2))));
      });
    };
    if (mode === 'walks') {
      emitWalks();
    } else if (mode === 'streets') {
      emitCityStreets();
    } else if (mode === 'decks') {
      emitDecksAndOtherRoads();
    } else if (mode === 'roads') {
      If(done.lessThan(0.5), () => {
        emitRoads();
      });
    } else {
      If(done.lessThan(0.5), () => {
        If(kind.lessThan(1.5).or(kind.greaterThan(4.5)), () => {
          emitRoads();
        }).Else(() => {
          emitWalks();
        });
      });
    }
    if (opts.city && mode !== 'decks') {
      if (wantCityStreet) {
        If(pDampKerb.greaterThanEqual(0), () => {
          out.assign(pDamp(w, out, pDampKerb));
        });
      }
      If(pWetGutter.greaterThanEqual(0), () => {
        out.assign(pWet(w, out, pWetGutter));
      });
    }
    if (opts.country) {
      // pSnow: snow lying on the paving (the wheels keep two tracks open on a road).
      const snowAmt = islandEnv.snow;
      If(snowAmt.greaterThan(0), () => {
        const s = ubFbm(w.mul(0.11).add(9)).mul(0.9).add(0.55).mul(snowAmt).mul(1.4).sub(0.25).clamp(0, 0.95).toVar();
        const snow = srgb(0.8, 0.82, 0.86).mul(ubNoise(w.mul(2.3)).mul(0.08).add(0.94)).toVar();
        if (wantRoads) {
          If(kind.lessThan(0.5), () => {
            const style = floor(floor(aRoad.w.add(0.5)).div(8));
            const paved = step(style, 1.5);
            const au = abs(u);
            const hw = aRoad.x;
            const lane = hw.mul(0.5);
            const track = float(1).sub(smoothstep(0.3, 0.85, min(abs(au.sub(lane.sub(0.8))), abs(au.sub(lane.add(0.8)))))).mul(ubNoise(w.mul(0.6)).mul(0.2).add(0.8));
            const onRoad = float(1).sub(smoothstep(hw.sub(1.4), hw.sub(0.5), au));
            s.mulAssign(mix(1, mix(mix(1, 0.35, track), mix(0.6, 0.06, track), paved), onRoad));
            snow.assign(mix(snow, srgb(0.58, 0.59, 0.61), onRoad.mul(mix(0.25, 0.5, paved))));
          }).ElseIf(kind.lessThan(1.5), () => {
            s.mulAssign(0.5);
            snow.assign(mix(snow, srgb(0.58, 0.59, 0.61), 0.45));
          }).ElseIf(kind.greaterThan(4.5), () => {
            s.mulAssign(0.3);
          });
        }
        if (opts.reactGround) {
          s.assign(applyReactGroundToRoadSnow(opts.reactGround, s, w, snowAmt));
        }
        out.assign(mix(out, snow, s));
        out.addAssign(snowSparkle({
          worldXZ: w,
          toCamera: cameraPosition.sub(positionWorld),
          lightDir: islandEnv.lightDir,
          snowMask: s,
          night: worldLight.night,
          enabled: snowSparkleOn,
          intensity: 1.25,
          maxDist: 56,
          compact: opts.phone,
        }));
      });
      // pFog: the valley's dawn fog.
      out.assign(mix(out, ubMistColour(), ubMist(w, float(0), 0.9).mul(0.55)));
    }
    if (shimmerOn) {
      const cloudShade = ubCloudShade(w).toVar();
      const isAsphalt = opts.country
        ? kind.lessThan(1.5).and(step(floor(floor(aRoad.w.add(0.5)).div(ROAD_STYLE)), float(1.5)).greaterThan(0.5))
        : kind.lessThan(1.5);
      const shimmer = hotRoadShimmerNode(
        positionWorld,
        cameraPosition,
        {
          uHeat: islandEnv.roadHeat.mul(snowFree),
          uTime: worldLight.time,
          uSkyHorizon: worldLight.skyTint,
          uReflPos: islandEnv.miragePos,
          uReflCol: islandEnv.mirageCol,
        },
        { normalY: normalWorld.y, strength: 0.96 },
      );
      If(isAsphalt.and(shimmer.amount.greaterThan(0.001)), () => {
        out.assign(mix(out, shimmer.color, shimmer.amount.mul(0.94)));
        pGlow.addAssign(shimmer.color.mul(shimmer.amount.mul(0.18)));
      });
      return vec4(out.mul(cloudShade), 1);
    }
    return vec4(out.mul(ubCloudShade(w)), 1);
  });

  mat.colorNode = paving();
  if (opts.wetSsr && wantRoads) {
    // Share the exact same puddle mask & gutter geometry with `puddleOverlayNode` so colour and SSR never drift.
    // Early-out on `wetness <= 0.005` so dry streets skip fbm/hash/noise math in `prePass` (0.00 ms dry cost).
    const wXZ = positionWorld.xz;
    const sKind = aSurf.x;
    const sU = aSurf.y;
    const sHw = aRoad.x;
    const evalWetSurface = Fn(() => {
      const refl = float(0).toVar('wsRefl');
      const rough = float(0.45).toVar('wsRough');
      // Snow lies on the wet road and shines no more than the neon's streaks do there (`cityNeon.ts`).
      const wet = islandEnv.wetness.mul(snowFree).toVar();
      If(wet.greaterThan(0.005), () => {
        const flags = floor(aRoad.w.add(0.5)).toVar();
        const style = floor(flags.div(ROAD_STYLE)).toVar();
        // A boulevard's green middle strip, and the grass a highway's shoulder runs out into.
        const strip = select(mod(floor(flags.mul(0.5)), 2).greaterThan(0.5), float(0), aRoad.y.mul(0.5));
        const paved = step(strip, abs(sU)).mul(float(1).sub(step(float(0.5), style).mul(smoothstep(sHw.sub(0.7), sHw.sub(0.1), abs(sU)))));
        const onStreet = step(sKind, float(0.5)).mul(paved);
        const onJunc = step(float(0.5), sKind).mul(step(sKind, float(1.45)));
        // Asphalt only: gravel and dirt soak it up.
        const onAsphalt = clamp(onStreet.add(onJunc), float(0), float(1)).mul(step(style, float(1.5)));
        If(onAsphalt.greaterThan(0.01), () => {
          const kerbDist = max(sHw.sub(abs(sU)), float(0));
          const streetGutter = mix(float(0.45), float(1), float(1).sub(smoothstep(0.6, 3.0, kerbDist)));
          const ssrGutter = streetGutter.mul(onStreet).add(float(0.45).mul(onJunc));
          const ssrLaneW = max(sHw.div(max(aRoad.z, float(1))).mul(mod(floor(flags.mul(0.5)), 2).add(1)), float(0.5));
          const ssrRutPos = fract(abs(sU).div(ssrLaneW)).mul(ssrLaneW);
          const ssrTire = float(1).sub(smoothstep(0.26, 0.68, abs(abs(ssrRutPos.sub(ssrLaneW.mul(0.5))).sub(0.8)))).mul(onStreet);
          const ssrShade = float(1).sub(smoothstep(0.4, 2.8, kerbDist)).mul(0.58).mul(onStreet);
          const ssrState = evalPuddleWetNode(
            wXZ,
            ssrGutter,
            PUDDLES,
            { hash: ubHash, fbm: ubFbm },
            { tire: ssrTire, shade: ssrShade, enabled: islandEnv.patchyDryOn },
          );
          const ssrPuddle = ssrState.puddle;
          const ssrWet = ssrState.localWet;
          // Lagarde rain-ring ripple breakup inside puddles (zero extra textures — reuses ubHash).
          const rRing = float(0).toVar('wsRing');
          If(islandEnv.rain.greaterThan(0.02), () => {
            const rCell = floor(wXZ.div(0.9));
            const rAt = rCell.add(0.25).add(vec2(ubHash(rCell), ubHash(rCell.add(7.0))).mul(0.5)).mul(0.9);
            const rT = fract(time.mul(0.9).add(ubHash(rCell.add(3.0))));
            const rDist = length(wXZ.sub(rAt)).add(1e-4);
            const rBand = float(1.0).sub(smoothstep(0.0, 0.045, abs(rDist.sub(rT.mul(0.42)))));
            rRing.assign(rBand.mul(float(1.0).sub(rT)).mul(step(ubHash(rCell.add(11.0)), islandEnv.rain)));
          });
          // Wet asphalt gets torn long reflections (0.28..0.44); pooled puddles get mirror-clear reflections (0.045) broken by rain rings.
          const asphaltRough = float(0.36).add(ubNoise(wXZ.mul(0.85)).sub(0.5).mul(0.14));
          refl.assign(clamp(ssrWet.mul(0.42).add(ssrPuddle.mul(snowFree).mul(0.62)), 0, 0.94).mul(onAsphalt));
          rough.assign(clamp(mix(asphaltRough, float(0.045), ssrPuddle).add(rRing.mul(0.24)), 0.03, 0.52));
        });
      });
      return vec2(refl, rough);
    })();
    mat.userData.reflectivity = evalWetSurface.x;
    mat.userData.ssrRoughness = evalWetSurface.y;
    mat.userData.ssrReplace = true;
  }
  if (wantCityStreet) addWetStreetLight(mat, pSheen, pGlow);
  else if (wantRoads || (opts.city && mode === 'walks')) addWalkPuddleLight(mat, pGlow);
  else addWorldLight(mat, { sirens: true, blasts: true });
  void exp;
  void time;
  void ink;
  void wantNonCityRoads;
  return mat;
}

/** Sidewalks & pads on city maps: world light plus puddles' `pGlow` (no road sheen or lamp streaks). */
function addWalkPuddleLight(mat: THREE.MeshStandardNodeMaterial, pGlow: N): void {
  mat.userData.worldLight = true;
  fx(mat).add({
    id: 'world-light',
    slots: {
      emissive: (prev: N) => Fn(() => {
        const wp = positionWorld;
        const n = normalWorld;
        const light = streetLight(wp, n).add(headlightWash(wp, n)).add(sirenWash(wp, n)).add(blastFlash(wp, n));
        return vec3(prev).add(pGlow).add((diffuseColor as N).rgb.mul(light));
      })(),
    },
  });
}

/** The puddles' uniforms: the island's wetness, rain and sun, the world's night, clock, sky and lamp colour. */
const PUDDLES = {
  uWetness: islandEnv.wetness,
  uRain: islandEnv.rain,
  uNight: worldLight.night,
  uTime: worldLight.time,
  uSunDir: islandEnv.sunDir,
  uSkyTint: worldLight.skyTint,
  uLampColor: worldLight.lampColor,
} as unknown as PuddleUniforms;

/**
 * The city streets' light (the original's `CITY_STREETS` emission): the lamps, light bars and blasts on the paving
 * (`addWorldLight`'s `albedo × light`), plus the damp road's share: the puddles' glow, a glossy 0.3 of the lamps'
 * light and 0.25 of the bars' and blasts', and the lamp heads' streaks (`lampGlints`) where it's glossy, brighter
 * wet (0.55 + 0.6 × wetness). All 0 by day and dry: no draw of its own.
 */
function addWetStreetLight(mat: THREE.MeshStandardNodeMaterial, pSheen: N, pGlow: N): void {
  mat.userData.worldLight = true;
  fx(mat).add({
    id: 'world-light',
    slots: {
      emissive: (prev: N) => Fn(() => {
        const wp = positionWorld;
        const n = normalWorld;
        const lamp = streetLight(wp, n).toVar();
        const flash = sirenWash(wp, n).add(blastFlash(wp, n)).add(headlightWash(wp, n)).toVar();
        const sheen = pSheen.toVar();
        const e = vec3(prev).add(pGlow).add((diffuseColor as N).rgb.mul(lamp)).add(lamp.mul(sheen.mul(0.3)))
          .add((diffuseColor as N).rgb.add(sheen.mul(0.25)).mul(flash)).toVar();
        If(sheen.greaterThan(0), () => {
          e.addAssign(worldLight.lampColor.mul(lampGlints(wp.xz).mul(sheen).mul(islandEnv.wetness.mul(0.6).add(0.55))));
          e.addAssign(headlightWetStreak(wp, cameraPosition).mul(sheen).mul(islandEnv.wetness.mul(0.55).add(0.35)));
        });
        return e;
      })(),
    },
  });
}
